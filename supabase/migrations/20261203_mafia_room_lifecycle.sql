-- Mafia Pro room lifecycle management (additive migration)
-- Uses only columns/tables/enums confirmed in the user's Supabase schema report.
-- No room/player/game history is physically deleted.

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid;

UPDATE public.rooms
SET last_activity_at = COALESCE(started_at, created_at, now())
WHERE last_activity_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rooms_active_visibility_activity
  ON public.rooms (status, visibility, last_activity_at)
  WHERE archived_at IS NULL;

-- Keep activity timestamp current when people join/change readiness or game actions/events occur.
CREATE OR REPLACE FUNCTION public.mafia_touch_room_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE v_room_id uuid;
BEGIN
  v_room_id := NEW.room_id;
  UPDATE public.rooms SET last_activity_at = now() WHERE id = v_room_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mafia_room_players_activity ON public.room_players;
CREATE TRIGGER trg_mafia_room_players_activity
AFTER INSERT OR UPDATE ON public.room_players
FOR EACH ROW EXECUTE FUNCTION public.mafia_touch_room_activity();

DROP TRIGGER IF EXISTS trg_mafia_actions_activity ON public.mafia_game_actions;
CREATE TRIGGER trg_mafia_actions_activity
AFTER INSERT ON public.mafia_game_actions
FOR EACH ROW EXECUTE FUNCTION public.mafia_touch_room_activity();

DROP TRIGGER IF EXISTS trg_mafia_events_activity ON public.mafia_game_events;
CREATE TRIGGER trg_mafia_events_activity
AFTER INSERT ON public.mafia_game_events
FOR EACH ROW EXECUTE FUNCTION public.mafia_touch_room_activity();

-- The game-loop migration wrote 'ended' into a text column, while the app/schema use 'finished'.
CREATE OR REPLACE FUNCTION public.mafia_normalize_game_phase()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  IF NEW.phase = 'ended' THEN NEW.phase := 'finished'; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mafia_normalize_game_phase ON public.mafia_game_state;
CREATE TRIGGER trg_mafia_normalize_game_phase
BEFORE INSERT OR UPDATE ON public.mafia_game_state
FOR EACH ROW EXECUTE FUNCTION public.mafia_normalize_game_phase();

-- Synchronize completed games to the rooms enum/status and keep the activity timestamp.
CREATE OR REPLACE FUNCTION public.mafia_sync_finished_game_to_room()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  UPDATE public.rooms
  SET status = 'finished', phase = 'finished',
      finished_at = COALESCE(finished_at, now()), last_activity_at = now()
  WHERE id = NEW.room_id AND NEW.phase = 'finished' AND status = 'playing';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mafia_sync_finished_game_to_room ON public.mafia_game_state;
CREATE TRIGGER trg_mafia_sync_finished_game_to_room
AFTER INSERT OR UPDATE ON public.mafia_game_state
FOR EACH ROW WHEN (NEW.phase = 'finished')
EXECUTE FUNCTION public.mafia_sync_finished_game_to_room();

-- Keep the player enum in sync with the boolean used by the game engine.
CREATE OR REPLACE FUNCTION public.mafia_sync_player_death_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  IF OLD.is_alive = true AND NEW.is_alive = false AND NEW.status = 'alive' THEN
    NEW.status := 'dead';
    NEW.eliminated_at := COALESCE(NEW.eliminated_at, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mafia_sync_player_death_status ON public.room_players;
CREATE TRIGGER trg_mafia_sync_player_death_status
BEFORE UPDATE OF is_alive ON public.room_players
FOR EACH ROW EXECUTE FUNCTION public.mafia_sync_player_death_status();

-- Host-only lifecycle actions: cancel a waiting room, terminate a live match,
-- or archive a finished/cancelled room. No physical DELETE is performed.
CREATE OR REPLACE FUNCTION public.host_manage_mafia_room(
  p_user_id uuid, p_code text, p_action text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE v_room public.rooms%rowtype;
BEGIN
  SELECT * INTO v_room
  FROM public.rooms
  WHERE code = upper(trim(p_code))
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'اتاق پیدا نشد'; END IF;
  IF v_room.host_user_id <> p_user_id THEN
    RAISE EXCEPTION 'فقط میزبان اتاق اجازه این عملیات را دارد';
  END IF;

  IF p_action = 'cancel' THEN
    IF v_room.status <> 'waiting' THEN
      RAISE EXCEPTION 'فقط اتاق در انتظار قابل لغو است';
    END IF;
    UPDATE public.rooms
    SET status = 'cancelled', phase = 'finished',
        finished_at = COALESCE(finished_at, now()), last_activity_at = now()
    WHERE id = v_room.id;
    UPDATE public.room_players
    SET status = 'left', is_alive = false, ready = false, is_ready = false
    WHERE room_id = v_room.id;
    RETURN jsonb_build_object('ok', true, 'action', 'cancel', 'status', 'cancelled');

  ELSIF p_action = 'terminate' THEN
    IF v_room.status <> 'playing' THEN
      RAISE EXCEPTION 'فقط بازی در حال اجرا قابل خاتمه است';
    END IF;
    UPDATE public.rooms
    SET status = 'cancelled', phase = 'finished',
        finished_at = COALESCE(finished_at, now()), last_activity_at = now()
    WHERE id = v_room.id;
    UPDATE public.mafia_game_state
    SET phase = 'finished', winner = NULL, updated_at = now()
    WHERE room_id = v_room.id;
    INSERT INTO public.mafia_game_events(room_id, round_number, event_type, message, visibility)
    VALUES (v_room.id, COALESCE(v_room.round_number, 0), 'game_cancelled',
            'بازی توسط میزبان خاتمه داده شد.', 'public');
    RETURN jsonb_build_object('ok', true, 'action', 'terminate', 'status', 'cancelled');

  ELSIF p_action = 'archive' THEN
    IF v_room.status NOT IN ('finished','cancelled') THEN
      RAISE EXCEPTION 'فقط اتاق پایان‌یافته یا لغوشده قابل آرشیو است';
    END IF;
    UPDATE public.rooms
    SET archived_at = COALESCE(archived_at, now()), archived_by = p_user_id,
        last_activity_at = now()
    WHERE id = v_room.id;
    RETURN jsonb_build_object('ok', true, 'action', 'archive', 'status', v_room.status);

  ELSE
    RAISE EXCEPTION 'عملیات اتاق نامعتبر است';
  END IF;
END;
$$;

-- Lazy cleanup runs when the public room list is requested.
-- Waiting rooms inactive for 24h are cancelled and archived.
-- Playing rooms inactive for 24h are cancelled but retained for host review.
-- Finished/cancelled rooms are auto-archived after 7 days.
CREATE OR REPLACE FUNCTION public.cleanup_stale_mafia_rooms(p_inactive_hours integer DEFAULT 24)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE v_waiting integer := 0; v_playing integer := 0; v_archived integer := 0;
BEGIN
  IF p_inactive_hours IS NULL OR p_inactive_hours < 1 OR p_inactive_hours > 168 THEN
    RAISE EXCEPTION 'بازه پاک‌سازی نامعتبر است';
  END IF;

  WITH stale AS (
    UPDATE public.rooms
    SET status = 'cancelled', phase = 'finished',
        finished_at = COALESCE(finished_at, now()), archived_at = now(),
        last_activity_at = now()
    WHERE status = 'waiting' AND archived_at IS NULL
      AND last_activity_at < now() - make_interval(hours => p_inactive_hours)
    RETURNING id
  ) SELECT count(*) INTO v_waiting FROM stale;

  UPDATE public.room_players rp
  SET status = 'left', is_alive = false, ready = false, is_ready = false
  WHERE rp.room_id IN (
    SELECT id FROM public.rooms
    WHERE status = 'cancelled' AND archived_at IS NOT NULL
      AND finished_at >= now() - interval '1 minute'
  );

  WITH stale AS (
    UPDATE public.rooms
    SET status = 'cancelled', phase = 'finished',
        finished_at = COALESCE(finished_at, now()), last_activity_at = now()
    WHERE status = 'playing' AND archived_at IS NULL
      AND last_activity_at < now() - make_interval(hours => p_inactive_hours)
    RETURNING id, round_number
  ) SELECT count(*) INTO v_playing FROM stale;

  UPDATE public.mafia_game_state gs
  SET phase = 'finished', winner = NULL, updated_at = now()
  WHERE gs.room_id IN (
    SELECT id FROM public.rooms
    WHERE status = 'cancelled' AND archived_at IS NULL
      AND finished_at >= now() - interval '1 minute'
  ) AND gs.phase <> 'finished';

  INSERT INTO public.mafia_game_events(room_id, round_number, event_type, message, visibility)
  SELECT r.id, COALESCE(r.round_number, 0), 'game_auto_cancelled',
         'بازی به دلیل غیرفعال بودن اتاق به‌صورت خودکار خاتمه یافت.', 'public'
  FROM public.rooms r
  WHERE r.status = 'cancelled' AND r.archived_at IS NULL
    AND r.finished_at >= now() - interval '1 minute'
    AND EXISTS (SELECT 1 FROM public.mafia_game_state gs WHERE gs.room_id = r.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.mafia_game_events e
      WHERE e.room_id = r.id AND e.event_type = 'game_auto_cancelled'
    );

  WITH old_done AS (
    UPDATE public.rooms
    SET archived_at = now(), last_activity_at = now()
    WHERE status IN ('finished','cancelled') AND archived_at IS NULL
      AND finished_at < now() - interval '7 days'
    RETURNING id
  ) SELECT count(*) INTO v_archived FROM old_done;

  RETURN jsonb_build_object(
    'ok', true, 'cancelled_waiting', v_waiting,
    'cancelled_playing', v_playing, 'archived_old', v_archived
  );
END;
$$;

REVOKE ALL ON FUNCTION public.host_manage_mafia_room(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.host_manage_mafia_room(uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.cleanup_stale_mafia_rooms(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_mafia_rooms(integer) TO service_role;

REVOKE ALL ON FUNCTION public.mafia_touch_room_activity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mafia_sync_finished_game_to_room() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mafia_normalize_game_phase() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mafia_sync_player_death_status() FROM PUBLIC, anon, authenticated;
