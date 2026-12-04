-- Mafia Pro: READ-ONLY preflight. Safe to run in Supabase SQL Editor.
-- It does not modify tables, data, functions, policies, or permissions.

-- 1) Required columns and their actual types.
SELECT table_name, column_name, data_type, udt_name, is_nullable
FROM information_schema.columns
WHERE table_schema='public'
  AND table_name IN (
    'rooms','room_players','mafia_game_state','mafia_game_actions',
    'mafia_game_events','mafia_bot_profiles','game_results','users'
  )
ORDER BY table_name, ordinal_position;

-- 2) Actual enum labels (especially public.room_phase and public.player_status).
SELECT t.typname AS enum_name, e.enumsortorder, e.enumlabel
FROM pg_type t
JOIN pg_enum e ON e.enumtypid=t.oid
JOIN pg_namespace n ON n.oid=t.typnamespace
WHERE n.nspname='public'
  AND t.typname IN ('room_phase','room_status','room_visibility','player_status')
ORDER BY t.typname,e.enumsortorder;

-- 3) Unique constraints/indexes required by ON CONFLICT clauses.
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname='public'
  AND tablename IN ('game_results','mafia_game_actions','room_players','users')
ORDER BY tablename,indexname;

-- 4) Existing RPC signatures (confirm names/arguments before replacing).
SELECT p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_function_result(p.oid) AS return_type,
       p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN (
    'get_mafia_game_state','start_mafia_game','fill_free_room_with_bots',
    'submit_mafia_action','resolve_mafia_phase'
  )
ORDER BY p.proname;

-- 5) Confirm bot ID sequence exists without reading or changing its value.
SELECT to_regclass('public.mafia_bot_tg_id_seq') AS bot_id_sequence;
