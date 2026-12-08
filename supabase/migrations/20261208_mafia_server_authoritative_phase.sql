-- Server-authoritative phase advancement: any active room participant can request it after deadline.
-- Row locks serialize concurrent requests; the database deadline remains authoritative.
CREATE OR REPLACE FUNCTION public.resolve_mafia_phase(
  p_user_id uuid, p_code text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE
  v_room public.rooms%rowtype;
  v_game public.mafia_game_state%rowtype;
  v_phase text;
  v_kill uuid;
  v_save uuid;
  v_sniper uuid;
  v_vote uuid;
  v_winner text;
  v_mafia integer;
  v_town integer;
  v_now timestamptz := now();
  v_dead_names text;
BEGIN
  SELECT * INTO v_room FROM public.rooms
   WHERE code=upper(trim(p_code)) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'اتاق پیدا نشد'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.room_players WHERE room_id=v_room.id AND user_id=p_user_id AND status='joined') THEN RAISE EXCEPTION 'شما عضو فعال این اتاق نیستید'; END IF;
  IF v_room.capacity<>6 OR v_room.entry_fee<>0 THEN RAISE EXCEPTION 'این موتور فقط برای اتاق رایگان ۶ نفره است'; END IF;
  SELECT * INTO v_game FROM public.mafia_game_state
   WHERE room_id=v_room.id FOR UPDATE;
  IF NOT FOUND OR v_game.winner IS NOT NULL OR v_game.phase IN ('ended','finished') THEN
    RETURN jsonb_build_object('ok',true,'finished',true);
  END IF;
  IF v_now < v_game.phase_ends_at THEN
    RETURN jsonb_build_object('ok',true,'waiting',true,'phase',v_game.phase,'phase_ends_at',v_game.phase_ends_at);
  END IF;
  v_phase := v_game.phase;

  IF v_phase='night' THEN
    -- One team kill: plurality among mafia votes. Ties result in no kill.
    WITH counts AS (
      SELECT target_user_id,count(*) AS n
      FROM public.mafia_game_actions
      WHERE room_id=v_room.id AND round_number=v_game.round_number
        AND phase='night' AND action_type='mafia_kill'
      GROUP BY target_user_id
    ), top_targets AS (
      SELECT target_user_id FROM counts WHERE n=(SELECT max(n) FROM counts)
    )
    SELECT CASE WHEN count(*)=1 THEN (array_agg(target_user_id))[1] ELSE NULL END
      INTO v_kill FROM top_targets;
    IF v_kill IS NOT NULL THEN
      SELECT target_user_id INTO v_save
      FROM public.mafia_game_actions
      WHERE room_id=v_room.id AND round_number=v_game.round_number
        AND phase='night' AND action_type='doctor_save'
      ORDER BY created_at DESC LIMIT 1;
      IF v_kill IS DISTINCT FROM v_save THEN
        UPDATE public.room_players SET is_alive=false, eliminated_at=v_now
        WHERE room_id=v_room.id AND user_id=v_kill AND is_alive=true;
      ELSE
        v_kill := NULL;
      END IF;
    ELSE
      v_kill := NULL;
    END IF;

    -- Sniper shot is independent of the doctor's save.
    SELECT target_user_id INTO v_sniper
    FROM public.mafia_game_actions
    WHERE room_id=v_room.id AND round_number=v_game.round_number
      AND phase='night' AND action_type='sniper_shoot'
    ORDER BY created_at LIMIT 1;
    IF v_sniper IS NOT NULL THEN
      UPDATE public.room_players SET is_alive=false, eliminated_at=v_now
      WHERE room_id=v_room.id AND user_id=v_sniper AND is_alive=true;
    END IF;

    INSERT INTO public.mafia_game_events(room_id,round_number,event_type,message,visibility)
    VALUES(v_room.id,v_game.round_number,'night_result',
      CASE WHEN v_kill IS NULL AND v_sniper IS NULL THEN 'شب آرامی گذشت؛ کسی حذف نشد.'
           WHEN v_kill IS NULL THEN 'در اتفاقات شب یک بازیکن حذف شد.'
           ELSE 'نتیجه شب اعلام شد؛ یک بازیکن حذف شد.' END,'public');

    SELECT count(*) FILTER (WHERE team='mafia' AND is_alive),
           count(*) FILTER (WHERE team<>'mafia' AND is_alive)
      INTO v_mafia,v_town FROM public.room_players WHERE room_id=v_room.id;
    IF v_mafia=0 THEN v_winner:='town';
    ELSIF v_mafia>=v_town THEN v_winner:='mafia';
    END IF;

    IF v_winner IS NOT NULL THEN
      UPDATE public.mafia_game_state SET phase='ended',winner=v_winner,updated_at=v_now WHERE room_id=v_room.id;
      UPDATE public.rooms SET finished_at=v_now WHERE id=v_room.id;
      INSERT INTO public.game_results(room_id,winning_team,prize_pool,management_fee,result_data)
      VALUES(v_room.id,v_winner,0,0,jsonb_build_object('round',v_game.round_number))
      ON CONFLICT(room_id) DO NOTHING;
      IF FOUND THEN
        UPDATE public.users u SET
          games_played=u.games_played+1,
          wins=u.wins+CASE WHEN rp.team=v_winner THEN 1 ELSE 0 END,
          losses=u.losses+CASE WHEN rp.team<>v_winner THEN 1 ELSE 0 END,
          xp=u.xp+CASE WHEN rp.team=v_winner THEN 50 ELSE 15 END
        FROM public.room_players rp
        WHERE rp.room_id=v_room.id AND rp.user_id=u.id;
      END IF;
      INSERT INTO public.mafia_game_events(room_id,round_number,event_type,message,visibility)
      VALUES(v_room.id,v_game.round_number,'game_ended',
        CASE WHEN v_winner='mafia' THEN 'مافیا پیروز شد!' ELSE 'شهروندان پیروز شدند!' END,'public');
      RETURN jsonb_build_object('ok',true,'finished',true,'winner',v_winner);
    END IF;

    UPDATE public.mafia_game_state SET phase='day',phase_started_at=v_now,
      phase_ends_at=v_now+interval '45 seconds',updated_at=v_now WHERE room_id=v_room.id;
    UPDATE public.rooms SET phase='day',phase_ends_at=v_now+interval '45 seconds' WHERE id=v_room.id;

  ELSIF v_phase='day' THEN
    UPDATE public.mafia_game_state SET phase='voting',phase_started_at=v_now,
      phase_ends_at=v_now+interval '45 seconds',updated_at=v_now WHERE room_id=v_room.id;
    UPDATE public.rooms SET phase='voting',phase_ends_at=v_now+interval '45 seconds' WHERE id=v_room.id;
    INSERT INTO public.mafia_game_events(room_id,round_number,event_type,message,visibility)
    VALUES(v_room.id,v_game.round_number,'voting_started','زمان رأی‌گیری آغاز شد.','public');

  ELSIF v_phase='voting' THEN
    WITH counts AS (
      SELECT target_user_id,count(*) AS n
      FROM public.mafia_game_actions
      WHERE room_id=v_room.id AND round_number=v_game.round_number
        AND phase='voting' AND action_type='vote'
      GROUP BY target_user_id
    ), top_targets AS (
      SELECT target_user_id FROM counts WHERE n=(SELECT max(n) FROM counts)
    )
    SELECT CASE WHEN count(*)=1 THEN (array_agg(target_user_id))[1] ELSE NULL END
      INTO v_vote FROM top_targets;
    IF v_vote IS NOT NULL THEN
      UPDATE public.room_players SET is_alive=false,eliminated_at=v_now
      WHERE room_id=v_room.id AND user_id=v_vote AND is_alive=true;
    ELSE
      v_vote:=NULL;
    END IF;

    SELECT count(*) FILTER (WHERE team='mafia' AND is_alive),
           count(*) FILTER (WHERE team<>'mafia' AND is_alive)
      INTO v_mafia,v_town FROM public.room_players WHERE room_id=v_room.id;
    IF v_mafia=0 THEN v_winner:='town';
    ELSIF v_mafia>=v_town THEN v_winner:='mafia';
    END IF;

    IF v_winner IS NOT NULL THEN
      UPDATE public.mafia_game_state SET phase='ended',winner=v_winner,updated_at=v_now WHERE room_id=v_room.id;
      UPDATE public.rooms SET finished_at=v_now WHERE id=v_room.id;
      INSERT INTO public.game_results(room_id,winning_team,prize_pool,management_fee,result_data)
      VALUES(v_room.id,v_winner,0,0,jsonb_build_object('round',v_game.round_number))
      ON CONFLICT(room_id) DO NOTHING;
      IF FOUND THEN
        UPDATE public.users u SET
          games_played=u.games_played+1,
          wins=u.wins+CASE WHEN rp.team=v_winner THEN 1 ELSE 0 END,
          losses=u.losses+CASE WHEN rp.team<>v_winner THEN 1 ELSE 0 END,
          xp=u.xp+CASE WHEN rp.team=v_winner THEN 50 ELSE 15 END
        FROM public.room_players rp
        WHERE rp.room_id=v_room.id AND rp.user_id=u.id;
      END IF;
      INSERT INTO public.mafia_game_events(room_id,round_number,event_type,message,visibility)
      VALUES(v_room.id,v_game.round_number,'game_ended',
        CASE WHEN v_winner='mafia' THEN 'مافیا پیروز شد!' ELSE 'شهروندان پیروز شدند!' END,'public');
      RETURN jsonb_build_object('ok',true,'finished',true,'winner',v_winner);
    END IF;

    UPDATE public.mafia_game_state SET phase='night',round_number=round_number+1,
      phase_started_at=v_now,phase_ends_at=v_now+interval '75 seconds',
      updated_at=v_now WHERE room_id=v_room.id;
    UPDATE public.rooms SET phase='night',round_number=round_number+1,
      phase_ends_at=v_now+interval '75 seconds' WHERE id=v_room.id;
    INSERT INTO public.mafia_game_events(room_id,round_number,event_type,message,visibility)
    VALUES(v_room.id,v_game.round_number+1,'night_started','شب جدید آغاز شد.','public');
  ELSE
    RAISE EXCEPTION 'فاز بازی ناشناخته است';
  END IF;

  RETURN jsonb_build_object('ok',true,'advanced',true,'previous_phase',v_phase);
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_mafia_phase(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_mafia_phase(uuid,text) TO service_role;
