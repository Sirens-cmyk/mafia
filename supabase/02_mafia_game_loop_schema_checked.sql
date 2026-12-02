-- Mafia Pro: transactional game loop for free six-player rooms.
-- Schema-checked against the supplied Supabase preflight export. Free six-player rooms only. No payment/wallet logic is touched.

CREATE OR REPLACE FUNCTION public.submit_mafia_action(
  p_user_id uuid, p_code text, p_action text, p_target_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE
  v_room public.rooms%rowtype;
  v_game public.mafia_game_state%rowtype;
  v_actor public.room_players%rowtype;
  v_target public.room_players%rowtype;
  v_allowed text[];
  v_phase text;
BEGIN
  SELECT * INTO v_room FROM public.rooms
   WHERE code=upper(trim(p_code)) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'اتاق پیدا نشد'; END IF;
  IF v_room.capacity<>6 OR v_room.entry_fee<>0 THEN
    RAISE EXCEPTION 'این موتور فعلاً فقط برای اتاق رایگان ۶ نفره است';
  END IF;
  SELECT * INTO v_game FROM public.mafia_game_state
   WHERE room_id=v_room.id FOR UPDATE;
  IF NOT FOUND OR v_game.winner IS NOT NULL OR v_game.phase='finished' THEN
    RAISE EXCEPTION 'بازی فعال نیست';
  END IF;
  IF now() >= v_game.phase_ends_at THEN
    RAISE EXCEPTION 'زمان این مرحله تمام شده است';
  END IF;
  SELECT * INTO v_actor FROM public.room_players
   WHERE room_id=v_room.id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR NOT v_actor.is_alive THEN RAISE EXCEPTION 'بازیکن زنده و عضو اتاق نیستید'; END IF;
  SELECT * INTO v_target FROM public.room_players
   WHERE room_id=v_room.id AND user_id=p_target_user_id;
  IF NOT FOUND OR NOT v_target.is_alive THEN RAISE EXCEPTION 'هدف انتخاب‌شده زنده نیست'; END IF;
  IF p_target_user_id=p_user_id AND NOT (v_game.phase='night' AND v_actor.role='doctor') THEN
    RAISE EXCEPTION 'نمی‌توانید خودتان را انتخاب کنید';
  END IF;

  IF v_game.phase='night' THEN
    v_allowed := CASE v_actor.role
      WHEN 'godfather' THEN ARRAY['mafia_kill']
      WHEN 'mafia' THEN ARRAY['mafia_kill']
      WHEN 'doctor' THEN ARRAY['doctor_save']
      WHEN 'detective' THEN ARRAY['detective_check']
      WHEN 'sniper' THEN ARRAY['sniper_shoot']
      ELSE ARRAY[]::text[] END;
    IF p_action <> ALL(v_allowed) OR cardinality(v_allowed)=0 THEN
      RAISE EXCEPTION 'این اقدام برای نقش شما مجاز نیست';
    END IF;
    IF p_action='mafia_kill' AND v_target.team='mafia' THEN
      RAISE EXCEPTION 'مافیا نمی‌تواند هم‌تیمی خود را هدف بگیرد';
    END IF;
    IF p_action='sniper_shoot' AND NOT v_actor.sniper_bullet_left THEN
      RAISE EXCEPTION 'تیر تک‌تیرانداز قبلاً استفاده شده است';
    END IF;
    IF p_action='doctor_save' AND p_target_user_id=p_user_id AND v_actor.doctor_self_heal_used THEN
      RAISE EXCEPTION 'امکان نجات خود قبلاً استفاده شده است';
    END IF;
  ELSIF v_game.phase='voting' THEN
    IF p_action<>'vote' THEN RAISE EXCEPTION 'در این مرحله فقط رأی مجاز است'; END IF;
  ELSE
    RAISE EXCEPTION 'در این مرحله ثبت اقدام مجاز نیست';
  END IF;

  INSERT INTO public.mafia_game_actions(room_id,round_number,phase,actor_user_id,target_user_id,action_type)
  VALUES(v_room.id,v_game.round_number,v_game.phase,p_user_id,p_target_user_id,p_action)
  ON CONFLICT (room_id,round_number,phase,actor_user_id,action_type) DO NOTHING;

  IF NOT FOUND THEN RAISE EXCEPTION 'اقدام این مرحله قبلاً ثبت شده است'; END IF;

  IF p_action='sniper_shoot' THEN
    UPDATE public.room_players SET sniper_bullet_left=false
     WHERE room_id=v_room.id AND user_id=p_user_id;
  ELSIF p_action='doctor_save' AND p_target_user_id=p_user_id THEN
    UPDATE public.room_players SET doctor_self_heal_used=true
     WHERE room_id=v_room.id AND user_id=p_user_id;
  ELSIF p_action='detective_check' THEN
    INSERT INTO public.mafia_game_events(room_id,round_number,event_type,message,visibility,recipient_user_id)
    VALUES(v_room.id,v_game.round_number,'detective_result',
      CASE WHEN v_target.role='godfather' THEN 'نتیجه بررسی: شهروند' 
           WHEN v_target.team='mafia' THEN 'نتیجه بررسی: مافیا'
           ELSE 'نتیجه بررسی: شهروند' END,
      'private',p_user_id);
  END IF;

  RETURN jsonb_build_object('ok',true,'phase',v_game.phase,'action',p_action);
END;
$$;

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
  IF v_room.host_user_id<>p_user_id THEN RAISE EXCEPTION 'فقط میزبان می‌تواند مرحله بازی را جلو ببرد'; END IF;
  IF v_room.capacity<>6 OR v_room.entry_fee<>0 THEN RAISE EXCEPTION 'این موتور فقط برای اتاق رایگان ۶ نفره است'; END IF;
  SELECT * INTO v_game FROM public.mafia_game_state
   WHERE room_id=v_room.id FOR UPDATE;
  IF NOT FOUND OR v_game.winner IS NOT NULL OR v_game.phase='finished' THEN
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
        UPDATE public.room_players SET is_alive=false, status='dead', eliminated_at=v_now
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
      UPDATE public.room_players SET is_alive=false, status='dead', eliminated_at=v_now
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
      UPDATE public.mafia_game_state SET phase='finished',winner=v_winner,updated_at=v_now WHERE room_id=v_room.id;
      UPDATE public.rooms SET phase='finished',status='finished',finished_at=v_now,phase_ends_at=NULL WHERE id=v_room.id;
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
      UPDATE public.room_players SET is_alive=false,status='dead',eliminated_at=v_now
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
      UPDATE public.mafia_game_state SET phase='finished',winner=v_winner,updated_at=v_now WHERE room_id=v_room.id;
      UPDATE public.rooms SET phase='finished',status='finished',finished_at=v_now,phase_ends_at=NULL WHERE id=v_room.id;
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

REVOKE ALL ON FUNCTION public.submit_mafia_action(uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_mafia_phase(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_mafia_action(uuid,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_mafia_phase(uuid,text) TO service_role;


CREATE OR REPLACE FUNCTION public.get_mafia_game_state(p_user_id uuid, p_code text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE
  v_room public.rooms%rowtype;
  v_game public.mafia_game_state%rowtype;
  v_role text; v_team text;
  v_players jsonb; v_teammates jsonb; v_events jsonb; v_my_actions jsonb;
BEGIN
  SELECT * INTO v_room FROM public.rooms WHERE code=upper(trim(p_code));
  IF NOT FOUND THEN RAISE EXCEPTION 'اتاق پیدا نشد'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.room_players WHERE room_id=v_room.id AND user_id=p_user_id) THEN
    RAISE EXCEPTION 'شما عضو این اتاق نیستید';
  END IF;
  SELECT * INTO v_game FROM public.mafia_game_state WHERE room_id=v_room.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'بازی هنوز شروع نشده است'; END IF;
  SELECT role,team INTO v_role,v_team FROM public.room_players WHERE room_id=v_room.id AND user_id=p_user_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id',rp.user_id,'seat_number',rp.seat_number,'full_name',COALESCE(u.full_name,'بازیکن'),
    'is_alive',rp.is_alive,'is_me',rp.user_id=p_user_id
  ) ORDER BY rp.seat_number),'[]'::jsonb) INTO v_players
  FROM public.room_players rp JOIN public.users u ON u.id=rp.user_id WHERE rp.room_id=v_room.id;
  IF v_team='mafia' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'user_id',rp.user_id,'seat_number',rp.seat_number,'full_name',COALESCE(u.full_name,'بازیکن'),'role',rp.role
    ) ORDER BY rp.seat_number),'[]'::jsonb) INTO v_teammates
    FROM public.room_players rp JOIN public.users u ON u.id=rp.user_id
    WHERE rp.room_id=v_room.id AND rp.team='mafia';
  ELSE v_teammates:='[]'::jsonb; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'event_type',event_type,'message',message,'created_at',created_at
  ) ORDER BY created_at),'[]'::jsonb) INTO v_events
  FROM public.mafia_game_events WHERE room_id=v_room.id
    AND (visibility='public' OR (visibility='private' AND recipient_user_id=p_user_id));
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'action_type',action_type,'target_user_id',target_user_id,'phase',phase,'round_number',round_number
  ) ORDER BY created_at),'[]'::jsonb) INTO v_my_actions
  FROM public.mafia_game_actions WHERE room_id=v_room.id AND actor_user_id=p_user_id;
  RETURN jsonb_build_object(
    'ok',true,
    'room',jsonb_build_object('code',v_room.code,'name',COALESCE(v_room.settings->>'name','میز مافیا'),'is_host',v_room.host_user_id=p_user_id),
    'game',jsonb_build_object('phase',v_game.phase,'round_number',v_game.round_number,
      'phase_started_at',v_game.phase_started_at,'phase_ends_at',v_game.phase_ends_at,'winner',v_game.winner),
    'me',jsonb_build_object('role',v_role,'team',v_team),
    'mafia_teammates',v_teammates,'players',v_players,'events',v_events,'my_actions',v_my_actions
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_mafia_game_state(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_mafia_game_state(uuid,text) TO service_role;
