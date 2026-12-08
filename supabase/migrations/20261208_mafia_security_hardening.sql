-- Tighten function execution and make helper resolution deterministic.
-- Trigger functions do not need client EXECUTE privileges.
REVOKE ALL ON FUNCTION public.guard_started_mafia_room() FROM PUBLIC, anon, authenticated;

-- Avoid role-controlled search_path resolution in this immutable helper.
ALTER FUNCTION public.calculate_level(bigint) SET search_path = public, pg_temp;
