-- =============================================================================
-- MASAAR arena: a limit on wrong recovery codes. After 10 wrong tries from one
-- connection in 15 minutes, that connection waits. A password may now have 6
-- characters, as in Supabase's own setting.
--
-- Run AFTER 20261231_arena_commitment.sql, and after the site that understands an
-- empty answer is live. It removes no rows. Safe to run more than once.
-- =============================================================================
BEGIN;

DO $$
BEGIN
    IF to_regclass('private.arena_recovery') IS NULL THEN
        RAISE EXCEPTION 'Run 20261229_arena_recovery_kits.sql first. Nothing was changed.';
    END IF;
END $$;

-- Rows live for 15 minutes. The connection is kept as a hash, never as an address.
CREATE TABLE IF NOT EXISTS private.arena_wrong_codes (
    connection TEXT NOT NULL,
    tried_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arena_wrong_codes_recent ON private.arena_wrong_codes (connection, tried_at);
ALTER TABLE private.arena_wrong_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arena_wrong_codes FROM PUBLIC, anon, authenticated;

-- Cloudflare writes the first header itself, so a visitor cannot choose it.
CREATE OR REPLACE FUNCTION private.arena_connection() RETURNS TEXT
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT encode(sha256(convert_to(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-forwarded-for', 'unknown'), 'UTF8')), 'hex')
    FROM (SELECT coalesce(nullif(current_setting('request.headers', TRUE), ''), '{}')::jsonb AS h) AS given
$$;

-- Same as before, except for the length and that a wrong code returns NULL. An exception would also undo the count.
CREATE OR REPLACE FUNCTION public.arena_recover(p_email TEXT, p_code TEXT, p_password TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    person UUID;
    visitor TEXT := private.arena_connection();
BEGIN
    IF p_password IS NULL OR length(p_password) < 6 OR octet_length(p_password) > 72 THEN RAISE EXCEPTION 'BAD_PASSWORD'; END IF;
    -- One at a time for each connection, so tries sent together are all counted.
    PERFORM pg_advisory_xact_lock(hashtextextended(visitor, 0));
    IF (SELECT count(*) FROM private.arena_wrong_codes WHERE connection = visitor AND tried_at > now() - INTERVAL '15 minutes') >= 10 THEN
        RAISE EXCEPTION 'TOO_MANY_TRIES';
    END IF;
    SELECT u.id INTO person
    FROM auth.users u JOIN private.arena_recovery r ON r.user_id = u.id
    WHERE lower(u.email) = lower(btrim(p_email)) AND r.code_hash = private.arena_recovery_hash(u.id, p_code)
      AND NOT EXISTS (SELECT 1 FROM private.app_owner o WHERE o.user_id = u.id)
    FOR UPDATE OF r;
    IF person IS NULL THEN
        DELETE FROM private.arena_wrong_codes WHERE tried_at <= now() - INTERVAL '15 minutes';
        INSERT INTO private.arena_wrong_codes (connection) VALUES (visitor);
        RETURN NULL;
    END IF;
    UPDATE auth.users SET encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
    WHERE id = person;
    DELETE FROM auth.sessions WHERE user_id = person;
    RETURN private.arena_issue_recovery(person);
END $$;

REVOKE ALL ON FUNCTION private.arena_connection() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.arena_recover(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.arena_recover(TEXT, TEXT, TEXT) TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected result: zero rows. Any function listed here is open to visitors and should not be.
SELECT p.oid::regprocedure AS still_open_to_visitors
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'arena\_%'
  AND p.proname NOT IN ('arena_code_ok', 'arena_invite_from', 'arena_recover')
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
