-- Day chat for active, living participants. Messages are stored as game events.
ALTER TABLE public.mafia_game_events
  ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_mafia_game_events_chat_rate
  ON public.mafia_game_events (room_id, actor_user_id, created_at DESC)
  WHERE event_type = 'chat_message';

CREATE OR REPLACE FUNCTION public.send_mafia_chat(
  p_user_id uuid, p_code text, p_message text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE
  v_room public.rooms%rowtype;
  v_game public.mafia_game_state%rowtype;
  v_name text;
  v_message text;
  v_event_id uuid;
BEGIN
  v_message := btrim(regexp_replace(COALESCE(p_message,''), '[[:cntrl:]]', ' ', 'g'));
  IF v_message = '' OR char_length(v_message) > 500 THEN
    RAISE EXCEPTION 'پیام باید بین ۱ تا ۵۰۰ نویسه باشد';
  END IF;
  SELECT * INTO v_room FROM public.rooms
  WHERE code = upper(trim(p_code)) FOR UPDATE;
  IF NOT FOUND OR v_room.status <> 'playing' THEN
    RAISE EXCEPTION 'بازی فعالی با این کد پیدا نشد';
  END IF;
  SELECT * INTO v_game FROM public.mafia_game_state
  WHERE room_id = v_room.id FOR UPDATE;
  IF NOT FOUND OR v_game.phase <> 'day' OR now() >= v_game.phase_ends_at THEN
    RAISE EXCEPTION 'گفتگو فقط در مرحله روز فعال است';
  END IF;
  SELECT u.full_name INTO v_name
  FROM public.room_players rp JOIN public.users u ON u.id = rp.user_id
  WHERE rp.room_id = v_room.id AND rp.user_id = p_user_id
    AND rp.status <> 'left' AND rp.is_alive = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'فقط بازیکنان زنده این اتاق می‌توانند گفتگو کنند';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.mafia_game_events
    WHERE room_id = v_room.id AND actor_user_id = p_user_id
      AND event_type = 'chat_message'
      AND created_at > now() - interval '2 seconds'
  ) THEN
    RAISE EXCEPTION 'برای ارسال پیام بعدی کمی صبر کن';
  END IF;
  INSERT INTO public.mafia_game_events(
    room_id, round_number, event_type, message, visibility, actor_user_id
  ) VALUES (
    v_room.id, v_game.round_number, 'chat_message',
    COALESCE(v_name, 'بازیکن') || ': ' || v_message, 'public', p_user_id
  ) RETURNING id INTO v_event_id;
  RETURN jsonb_build_object('ok', true, 'event_id', v_event_id);
END;
$$;
REVOKE ALL ON FUNCTION public.send_mafia_chat(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_mafia_chat(uuid,text,text) TO service_role;
