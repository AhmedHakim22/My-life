-- =============================================================================
-- MASAAR arena: a person deletes their own account and everything saved with it.
-- It asks for the password again, and the owner's account can never be deleted here.
--
-- Run AFTER 20270101_arena_recovery_limit.sql and before the site that has the button.
-- Running it deletes nobody. Safe to run more than once.
-- =============================================================================
BEGIN;

DO $$
BEGIN
    IF to_regclass('private.arena_wrong_codes') IS NULL THEN
        RAISE EXCEPTION 'Run 20270101_arena_recovery_limit.sql first. Nothing was changed.';
    END IF;
    IF NOT has_table_privilege('auth.users', 'DELETE') THEN
        RAISE EXCEPTION 'This role cannot delete accounts, so the button would not work. Nothing was changed.';
    END IF;
END $$;

-- Remembers that a person had a friend, after that friend's account is gone.
ALTER TABLE private.arena_members ADD COLUMN IF NOT EXISTS had_friend BOOLEAN NOT NULL DEFAULT FALSE;

-- TRUE from a person's first friend on, whatever happens to that friend later.
CREATE OR REPLACE FUNCTION private.arena_started(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM private.arena_friends WHERE p_user IN (inviter, invited))
        OR EXISTS (SELECT 1 FROM private.arena_participants WHERE user_id = p_user AND opened)
        OR EXISTS (SELECT 1 FROM private.arena_members WHERE user_id = p_user AND had_friend)
$$;

-- TRUE when the account is gone, FALSE for a wrong password. An exception would also undo the count of wrong tries.
-- People the owner removed can use it too: the data is still theirs.
CREATE OR REPLACE FUNCTION public.arena_delete_account(p_password TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    me UUID := auth.uid();
    saved TEXT;
    tries TEXT;
BEGIN
    IF me IS NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF private.is_owner() THEN RAISE EXCEPTION 'OWNER_ACCOUNT'; END IF;
    tries := encode(sha256(convert_to('delete ' || me, 'UTF8')), 'hex');
    -- One at a time for each account, so tries sent together are all counted.
    PERFORM pg_advisory_xact_lock(hashtextextended(tries, 0));
    SELECT encrypted_password INTO saved FROM auth.users WHERE id = me;
    -- The answer to an earlier request was lost on the way.
    IF NOT FOUND THEN RETURN TRUE; END IF;
    IF (SELECT count(*) FROM private.arena_wrong_codes WHERE connection = tries AND tried_at > now() - INTERVAL '15 minutes') >= 10 THEN
        RAISE EXCEPTION 'TOO_MANY_TRIES';
    END IF;
    IF coalesce(saved, '') = '' OR (extensions.crypt(p_password, saved) = saved) IS NOT TRUE THEN
        DELETE FROM private.arena_wrong_codes WHERE tried_at <= now() - INTERVAL '15 minutes';
        INSERT INTO private.arena_wrong_codes (connection) VALUES (tries);
        RETURN FALSE;
    END IF;

    UPDATE private.arena_members SET had_friend = TRUE
    WHERE user_id IN (SELECT CASE WHEN inviter = me THEN invited ELSE inviter END FROM private.arena_friends WHERE me IN (inviter, invited));
    -- Nobody else is in a proposal. A published challenge stays for the people in it, without the name.
    DELETE FROM private.arena_challenges WHERE created_by = me AND review IN ('PENDING', 'REJECTED');
    DELETE FROM private.arena_wrong_codes WHERE connection = tries;
    -- The sign-in log keeps the email.
    IF to_regclass('auth.audit_log_entries') IS NOT NULL THEN
        IF has_table_privilege('auth.audit_log_entries', 'SELECT, DELETE') THEN
            EXECUTE 'DELETE FROM auth.audit_log_entries WHERE payload ->> ''actor_id'' = $1' USING me::text;
        END IF;
    END IF;
    -- Everything else points to this row and goes with it: sessions, name, friends, days, cheers, private tasks and the recovery code.
    DELETE FROM auth.users WHERE id = me;
    RETURN TRUE;
END $$;

REVOKE ALL ON FUNCTION private.arena_started(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.arena_delete_account(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.arena_delete_account(TEXT) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected result: zero rows. Any table listed here would keep a deleted person's rows, or stop the deletion.
-- private.app_owner is left out on purpose: it is what protects the owner's account.
SELECT c.conrelid::regclass AS keeps_rows, c.conname
FROM pg_constraint c
WHERE c.contype = 'f' AND c.confrelid IN ('auth.users'::regclass, 'private.arena_members'::regclass)
  AND c.confdeltype NOT IN ('c', 'n') AND c.conrelid <> 'private.app_owner'::regclass;
