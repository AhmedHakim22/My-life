-- =============================================================================
-- MASAAR arena: one reminder a day, at the hour a person picks, only if something is still open.
-- It keeps the notification address of the device and the hour, and nothing about the tasks.
--
-- Run AFTER 20270102_arena_delete_account.sql and after the function in
-- supabase/functions/arena-reminders is deployed. Safe to run more than once.
-- =============================================================================
BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.arena_delete_account(text)') IS NULL THEN
        RAISE EXCEPTION 'Run 20270102_arena_delete_account.sql first. Nothing was changed.';
    END IF;
END $$;

-- One row for each device. It goes when the person turns it off, signs out or deletes the account.
CREATE TABLE IF NOT EXISTS private.arena_reminders (
    endpoint TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    hour SMALLINT NOT NULL CHECK (hour BETWEEN 8 AND 22),
    sent_on DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arena_reminders_user ON private.arena_reminders (user_id);

-- One row. caller proves to the function that the schedule called it. The function makes the other two
-- the first time it runs, so nobody ever copies or sees the signing key.
CREATE TABLE IF NOT EXISTS private.arena_push (
    only_one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_one),
    caller TEXT NOT NULL,
    public_key TEXT,
    private_key TEXT
);
INSERT INTO private.arena_push (caller) VALUES (encode(extensions.gen_random_bytes(32), 'hex')) ON CONFLICT DO NOTHING;

ALTER TABLE private.arena_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.arena_push ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arena_reminders, private.arena_push FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- for the person

-- hour is NULL when this device has no reminder. key is NULL until the function has run once.
CREATE OR REPLACE FUNCTION public.arena_reminder(p_endpoint TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'key', (SELECT public_key FROM private.arena_push),
        'hour', (SELECT hour FROM private.arena_reminders WHERE endpoint = p_endpoint AND user_id = auth.uid()))
$$;

CREATE OR REPLACE FUNCTION public.arena_reminder_on(p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT, p_hour INTEGER) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    -- The server calls this address later, so only the browsers' own notification services are accepted.
    IF p_endpoint IS NULL OR length(p_endpoint) > 1000 OR p_endpoint !~
        '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[!-~]+$'
        OR p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{87}$' OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{22}$'
        OR p_hour IS NULL OR p_hour NOT BETWEEN 8 AND 22 THEN
        RAISE EXCEPTION 'BAD_REMINDER';
    END IF;
    INSERT INTO private.arena_reminders AS r (endpoint, user_id, p256dh, auth, hour)
    VALUES (p_endpoint, auth.uid(), p_p256dh, p_auth, p_hour)
    ON CONFLICT (endpoint) DO UPDATE SET
        user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, hour = excluded.hour,
        -- A new hour does not bring a second reminder on the same day.
        sent_on = CASE WHEN r.user_id = excluded.user_id THEN r.sent_on END;
    -- Five devices are enough for one person. The oldest goes first.
    DELETE FROM private.arena_reminders
    WHERE user_id = auth.uid() AND endpoint <> p_endpoint AND endpoint NOT IN (
        SELECT endpoint FROM private.arena_reminders
        WHERE user_id = auth.uid() AND endpoint <> p_endpoint ORDER BY created_at DESC LIMIT 4);
END $$;

-- People the owner removed can use it too.
CREATE OR REPLACE FUNCTION public.arena_reminder_off(p_endpoint TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$ DELETE FROM private.arena_reminders WHERE endpoint = p_endpoint AND user_id = auth.uid() $$;

-- ---------------------------------------------------------------- for the schedule

-- A challenge day that is not finished, or a private task that is not ticked.
CREATE OR REPLACE FUNCTION private.arena_has_open(p_user UUID, p_day DATE) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM private.arena_participants p
        JOIN private.arena_challenges c ON c.id = p.challenge_id
        WHERE p.user_id = p_user AND p.left_at IS NULL AND p.opened AND p.joined_on <= p_day
          AND c.review = 'APPROVED' AND p_day >= c.start_date AND p_day < c.start_date + c.duration_days
          AND NOT EXISTS (SELECT 1 FROM private.arena_checkins k
                          WHERE k.challenge_id = c.id AND k.user_id = p_user AND k.day = p_day AND k.is_complete))
        OR EXISTS (SELECT 1 FROM private.arena_own_tasks WHERE user_id = p_user AND day = p_day AND NOT done)
$$;

CREATE OR REPLACE FUNCTION private.arena_due(p_at TIMESTAMPTZ) RETURNS SETOF TEXT
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT r.endpoint
    FROM private.arena_reminders r
    JOIN private.arena_members m ON m.user_id = r.user_id AND m.blocked_at IS NULL
    WHERE r.hour = extract(hour FROM p_at AT TIME ZONE 'Africa/Cairo')
      AND r.sent_on IS DISTINCT FROM (p_at AT TIME ZONE 'Africa/Cairo')::date
      AND private.arena_has_open(r.user_id, (p_at AT TIME ZONE 'Africa/Cairo')::date)
$$;

-- Marks up to 100 devices as reminded today and returns them. Marking first means nobody is ever reminded twice.
CREATE OR REPLACE FUNCTION private.arena_claim(p_at TIMESTAMPTZ) RETURNS JSONB
LANGUAGE sql SET search_path = ''
AS $$
    WITH picked AS (
        SELECT endpoint FROM private.arena_reminders
        WHERE endpoint IN (SELECT private.arena_due(p_at))
        LIMIT 100 FOR UPDATE SKIP LOCKED
    ), claimed AS (
        UPDATE private.arena_reminders r SET sent_on = (p_at AT TIME ZONE 'Africa/Cairo')::date
        FROM picked WHERE r.endpoint = picked.endpoint
          AND r.sent_on IS DISTINCT FROM (p_at AT TIME ZONE 'Africa/Cairo')::date
        RETURNING r.endpoint, r.p256dh, r.auth
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]') FROM claimed
$$;

CREATE OR REPLACE FUNCTION private.arena_check_caller(p_caller TEXT) RETURNS VOID
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM private.arena_push WHERE caller = p_caller) THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
END $$;

-- Saves the pair it is given the first time, and always returns the saved one.
CREATE OR REPLACE FUNCTION public.arena_push_keys(p_caller TEXT, p_public TEXT, p_private TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_check_caller(p_caller);
    UPDATE private.arena_push SET public_key = p_public, private_key = p_private
    WHERE private_key IS NULL AND p_public IS NOT NULL AND p_private IS NOT NULL;
    RETURN (SELECT jsonb_build_object('publicKey', public_key, 'privateKey', private_key) FROM private.arena_push);
END $$;

CREATE OR REPLACE FUNCTION public.arena_push_due(p_caller TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_check_caller(p_caller);
    RETURN private.arena_claim(now());
END $$;

-- Addresses their service says no longer exist.
CREATE OR REPLACE FUNCTION public.arena_push_gone(p_caller TEXT, p_endpoints TEXT[]) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_check_caller(p_caller);
    DELETE FROM private.arena_reminders WHERE endpoint = ANY (p_endpoints);
    RETURN TRUE;
END $$;

-- Calls the function only when somebody is waiting for a reminder, or to make the signing key.
CREATE OR REPLACE FUNCTION private.arena_call_reminders() RETURNS VOID
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM private.arena_push WHERE private_key IS NULL) OR EXISTS (SELECT private.arena_due(now())) THEN
        PERFORM net.http_post(
            url := 'https://phogtpgejvstfxkrhjqz.supabase.co/functions/v1/arena-reminders',
            headers := jsonb_build_object('content-type', 'application/json', 'x-caller', (SELECT caller FROM private.arena_push)),
            body := '{}'::jsonb,
            timeout_milliseconds := 60000);
    END IF;
END $$;

REVOKE ALL ON FUNCTION private.arena_has_open(UUID, DATE), private.arena_due(TIMESTAMPTZ), private.arena_claim(TIMESTAMPTZ),
    private.arena_check_caller(TEXT), private.arena_call_reminders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.arena_reminder(TEXT), public.arena_reminder_on(TEXT, TEXT, TEXT, INTEGER), public.arena_reminder_off(TEXT),
    public.arena_push_keys(TEXT, TEXT, TEXT), public.arena_push_due(TEXT), public.arena_push_gone(TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.arena_reminder(TEXT), public.arena_reminder_on(TEXT, TEXT, TEXT, INTEGER), public.arena_reminder_off(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.arena_push_keys(TEXT, TEXT, TEXT), public.arena_push_due(TEXT), public.arena_push_gone(TEXT, TEXT[]) TO service_role;

-- Every 15 minutes. Supabase has both extensions; a test database does not.
DO $$
BEGIN
    IF (SELECT count(*) FROM pg_available_extensions WHERE name IN ('pg_cron', 'pg_net')) = 2 THEN
        CREATE EXTENSION IF NOT EXISTS pg_cron;
        CREATE EXTENSION IF NOT EXISTS pg_net;
        PERFORM cron.schedule('arena-reminders', '*/15 * * * *', 'SELECT private.arena_call_reminders()');
    ELSE
        RAISE NOTICE 'No schedule here: pg_cron or pg_net is missing.';
    END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
