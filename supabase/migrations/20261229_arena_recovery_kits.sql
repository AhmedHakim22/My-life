-- ============================================================
-- MASAAR arena: a recovery code for a forgotten password, a check that an invite link still works,
-- kits (one challenge of each length that complete each other), one tick for the same task in two challenges,
-- no phone numbers or links in names and challenges, and a reason when the owner removes someone.
--
-- Run AFTER 20261228_arena_lengths.sql. It removes no rows. Safe to run more than once.
-- ============================================================
BEGIN;

DO $$
BEGIN
    IF to_regclass('private.arena_rules') IS NULL THEN
        RAISE EXCEPTION 'Run 20261228_arena_lengths.sql first. Nothing was changed.';
    END IF;
    IF to_regprocedure('extensions.crypt(text, text)') IS NULL OR to_regprocedure('extensions.gen_salt(text, integer)') IS NULL THEN
        RAISE EXCEPTION 'The pgcrypto extension is not in the extensions schema. Nothing was changed.';
    END IF;
    IF NOT has_table_privilege(current_user, 'auth.users', 'UPDATE') OR NOT has_table_privilege(current_user, 'auth.sessions', 'DELETE') THEN
        RAISE EXCEPTION 'This role cannot reset a password. Nothing was changed.';
    END IF;
END $$;

-- 1. Tables -------------------------------------------------------------------
-- Only a hash is kept, so nobody who reads this table can use a code.
CREATE TABLE IF NOT EXISTS private.arena_recovery (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS private.arena_kits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS kit_id UUID REFERENCES private.arena_kits(id);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['arena_recovery', 'arena_kits'] LOOP
        EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC, anon, authenticated', tbl);
    END LOOP;
END $$;

-- 2. Recovery code --------------------------------------------------------------
-- Dashes, spaces and small letters do not matter when a person types the code.
CREATE OR REPLACE FUNCTION private.arena_recovery_hash(p_user UUID, p_code TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
    SELECT encode(sha256(convert_to(p_user::text || ':' || regexp_replace(upper(p_code), '[^A-Z0-9]', '', 'g'), 'UTF8')), 'hex')
$$;

-- Makes a new code and forgets the old one. 12 letters of 32 are 60 random bits, too many to guess online.
CREATE OR REPLACE FUNCTION private.arena_issue_recovery(p_user UUID) RETURNS TEXT
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    letters CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    -- Bytes 6 and 8 of a UUID are partly fixed, so they are skipped.
    random_bytes BYTEA := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    code TEXT := '';
    n INTEGER;
BEGIN
    FOREACH n IN ARRAY ARRAY[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14] LOOP
        code := code || substr(letters, get_byte(random_bytes, n) % 32 + 1, 1);
    END LOOP;
    INSERT INTO private.arena_recovery (user_id, code_hash)
    VALUES (p_user, private.arena_recovery_hash(p_user, code))
    ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash;
    RETURN substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);
END $$;

-- The owner's account opens the personal app, so it never gets this second way in.
CREATE OR REPLACE FUNCTION public.arena_new_recovery() RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    IF private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    RETURN private.arena_issue_recovery(auth.uid());
END $$;

-- For a person who cannot sign in. Sets the new password, signs every device out and returns a new code.
-- An unknown email, a wrong code and the owner's email all give the same answer.
CREATE OR REPLACE FUNCTION public.arena_recover(p_email TEXT, p_code TEXT, p_password TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    person UUID;
BEGIN
    IF p_password IS NULL OR length(p_password) < 8 OR octet_length(p_password) > 72 THEN RAISE EXCEPTION 'BAD_PASSWORD'; END IF;
    SELECT u.id INTO person
    FROM auth.users u JOIN private.arena_recovery r ON r.user_id = u.id
    WHERE lower(u.email) = lower(btrim(p_email)) AND r.code_hash = private.arena_recovery_hash(u.id, p_code)
      AND NOT EXISTS (SELECT 1 FROM private.app_owner o WHERE o.user_id = u.id)
    FOR UPDATE OF r;
    IF person IS NULL THEN RAISE EXCEPTION 'BAD_RECOVERY'; END IF;
    UPDATE auth.users SET encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
    WHERE id = person;
    DELETE FROM auth.sessions WHERE user_id = person;
    RETURN private.arena_issue_recovery(person);
END $$;

-- 3. Invite link ------------------------------------------------------------------
-- Lets the sign-up page say that a link is old before anyone makes an account.
CREATE OR REPLACE FUNCTION public.arena_code_ok(p_code TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM private.arena_settings WHERE entry_code = lower(btrim(p_code))) $$;

-- 4. Kits -----------------------------------------------------------------------------
-- Owner only: one challenge of each length, starting on the same day. p_parts is [{days, tasks}].
CREATE OR REPLACE FUNCTION public.arena_create_kit(
    p_title TEXT, p_icon TEXT, p_start DATE, p_worship BOOLEAN, p_parts JSONB
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    new_id UUID;
    today DATE := private.arena_today();
    part JSONB;
    days INTEGER;
    tier TEXT;
    used TEXT[] := '{}';
BEGIN
    PERFORM private.arena_require_member();
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF p_start IS NULL OR p_start < today OR p_start > today + 30 THEN RAISE EXCEPTION 'BAD_START'; END IF;
    IF p_parts IS NULL OR jsonb_typeof(p_parts) <> 'array' THEN RAISE EXCEPTION 'BAD_KIT'; END IF;
    IF jsonb_array_length(p_parts) <> 3 THEN RAISE EXCEPTION 'BAD_KIT'; END IF;
    INSERT INTO private.arena_kits (title) VALUES (private.arena_clean(p_title, 40)) RETURNING id INTO new_id;
    FOR part IN SELECT value FROM jsonb_array_elements(p_parts) LOOP
        IF jsonb_typeof(part -> 'days') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'BAD_DURATION'; END IF;
        days := (part ->> 'days')::numeric::integer;
        tier := private.arena_tier(days);
        IF tier = ANY (used) THEN RAISE EXCEPTION 'BAD_KIT'; END IF;
        used := used || tier;
        INSERT INTO private.arena_challenges
            (created_by, title, icon, color, start_date, duration_days, tasks, review, is_worship, kit_id)
        VALUES (auth.uid(),
                private.arena_clean(p_title, 40) || CASE tier WHEN 'SHORT' THEN '، الجولة' WHEN 'MEDIUM' THEN '، الشوط' ELSE '، الرحلة' END,
                private.arena_clean(p_icon, 8), 'sun', p_start, days, private.arena_clean_tasks(days, part -> 'tasks'),
                'APPROVED', coalesce(p_worship, FALSE), new_id);
    END LOOP;
    RETURN new_id;
END $$;

-- 5. The same task in two challenges ----------------------------------------------------
-- Same as before, but a task with the same words in your other challenges is ticked with it.
-- Worship and other challenges never tick each other, because others can see the second kind.
CREATE OR REPLACE FUNCTION public.arena_check(
    p_challenge UUID, p_day DATE, p_task TEXT, p_done BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    ch private.arena_challenges;
    task_title TEXT;
    twin RECORD;
BEGIN
    PERFORM private.arena_require_member();
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge AND review = 'APPROVED';
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF p_day IS NULL OR NOT private.arena_day_open(p_day, now()) THEN RAISE EXCEPTION 'DAY_CLOSED'; END IF;
    IF p_day < ch.start_date OR p_day >= ch.start_date + ch.duration_days THEN
        RAISE EXCEPTION 'DAY_OUTSIDE_CHALLENGE';
    END IF;
    SELECT t ->> 'title' INTO task_title FROM jsonb_array_elements(ch.tasks) AS t WHERE t ->> 'id' = p_task;
    IF task_title IS NULL OR p_done IS NULL THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    IF NOT EXISTS (SELECT 1 FROM private.arena_participants
                   WHERE challenge_id = p_challenge AND user_id = auth.uid()
                     AND left_at IS NULL AND joined_on <= p_day) THEN
        RAISE EXCEPTION 'NOT_PARTICIPANT';
    END IF;

    -- Always in the same order, so two quick taps cannot block each other.
    FOR twin IN
        SELECT c.id, t ->> 'id' AS task, (SELECT array_agg(x ->> 'id') FROM jsonb_array_elements(c.tasks) AS x) AS all_tasks
        FROM private.arena_challenges c
        JOIN private.arena_participants p ON p.challenge_id = c.id AND p.user_id = auth.uid()
            AND p.left_at IS NULL AND p.joined_on <= p_day
        CROSS JOIN LATERAL jsonb_array_elements(c.tasks) AS t
        WHERE c.review = 'APPROVED' AND c.is_worship = ch.is_worship
          AND p_day >= c.start_date AND p_day < c.start_date + c.duration_days
          AND ((c.id = p_challenge AND t ->> 'id' = p_task) OR (c.id <> p_challenge AND t ->> 'title' = task_title))
        ORDER BY c.id, t ->> 'id'
    LOOP
        INSERT INTO private.arena_checkins (challenge_id, user_id, day)
        VALUES (twin.id, auth.uid(), p_day) ON CONFLICT DO NOTHING;
        -- One statement on a locked row, so two quick taps cannot lose each other.
        UPDATE private.arena_checkins SET
            done_task_ids = CASE WHEN p_done THEN array_append(array_remove(done_task_ids, twin.task), twin.task)
                                 ELSE array_remove(done_task_ids, twin.task) END,
            is_complete = CASE WHEN p_done THEN array_append(done_task_ids, twin.task) @> twin.all_tasks ELSE FALSE END,
            updated_at = now()
        WHERE challenge_id = twin.id AND user_id = auth.uid() AND day = p_day;
    END LOOP;
END $$;

-- Same as before, but the same words on the same day earn the 10 points of a task once.
-- 20 for finishing a challenge's day, 15 for coming back the day after a single missed one.
-- Only a person's best 3 challenges of each day count.
CREATE OR REPLACE FUNCTION private.arena_points(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH daily AS (
        SELECT k.day, k.challenge_id, k.done_task_ids,
            CASE WHEN k.is_complete THEN 20 ELSE 0 END
            + CASE WHEN k.is_complete
                AND EXISTS (SELECT 1 FROM private.arena_checkins e
                            WHERE e.challenge_id = k.challenge_id AND e.user_id = p_user
                              AND e.is_complete AND e.day = k.day - 2)
                AND NOT EXISTS (SELECT 1 FROM private.arena_checkins y
                                WHERE y.challenge_id = k.challenge_id AND y.user_id = p_user
                                  AND y.is_complete AND y.day = k.day - 1)
              THEN 15 ELSE 0 END AS bonus
        FROM private.arena_checkins k
        WHERE k.user_id = p_user
    ), best AS (
        SELECT *, row_number() OVER (
            PARTITION BY day ORDER BY cardinality(done_task_ids) * 10 + bonus DESC, challenge_id) AS place
        FROM daily
    ), tasks AS (
        SELECT DISTINCT b.day, coalesce(t.title, b.challenge_id || done.id)
        FROM best b
        CROSS JOIN LATERAL unnest(b.done_task_ids) AS done(id)
        JOIN private.arena_challenges c ON c.id = b.challenge_id
        LEFT JOIN LATERAL (SELECT x ->> 'title' AS title FROM jsonb_array_elements(c.tasks) AS x WHERE x ->> 'id' = done.id) t ON TRUE
        WHERE b.place <= 3
    )
    SELECT (coalesce((SELECT sum(bonus) FROM best WHERE place <= 3), 0)
        + 10 * (SELECT count(*) FROM tasks)
        + 10 * (SELECT count(*) FROM private.arena_own_tasks WHERE user_id = p_user AND done))::integer
$$;

-- 6. No phone numbers, links or emails where others can read them ----------------------------
-- Arabic digits count too, and anything between the digits other than letters is ignored.
CREATE OR REPLACE FUNCTION private.arena_has_contact(p_text TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
    SELECT plain ~* '(https?:|www\.|\m(wa|t|bit)\.(me|ly)\M|\.(com|net|org)\M|[^[:space:]@]@[^[:space:]@]+\.[^[:space:]@])'
        OR regexp_replace(plain, '[^a-zA-Zء-غف-ي0-9]', '', 'g') ~ '[0-9]{7}'
    FROM (SELECT translate(normalize(coalesce(p_text, ''), NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') AS plain) t
$$;

-- On the tables themselves, so no function can forget the rule. Private tasks are not checked: nobody else sees them.
CREATE OR REPLACE FUNCTION private.arena_refuse_contact() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    shown TEXT[];
    piece TEXT;
BEGIN
    IF TG_TABLE_NAME = 'arena_members' THEN shown := ARRAY[NEW.display_name];
    ELSE shown := ARRAY[NEW.title] || ARRAY(SELECT t ->> 'title' FROM jsonb_array_elements(NEW.tasks) AS t);
    END IF;
    FOREACH piece IN ARRAY shown LOOP
        IF private.arena_has_contact(piece) THEN RAISE EXCEPTION 'NO_CONTACT'; END IF;
    END LOOP;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS arena_no_contact ON private.arena_members;
CREATE TRIGGER arena_no_contact BEFORE INSERT OR UPDATE OF display_name ON private.arena_members
    FOR EACH ROW EXECUTE FUNCTION private.arena_refuse_contact();
DROP TRIGGER IF EXISTS arena_no_contact ON private.arena_challenges;
CREATE TRIGGER arena_no_contact BEFORE INSERT OR UPDATE OF title, tasks ON private.arena_challenges
    FOR EACH ROW EXECUTE FUNCTION private.arena_refuse_contact();

-- 7. Removing a person, with a reason they can read --------------------------------------------
ALTER TABLE private.arena_members ADD COLUMN IF NOT EXISTS blocked_reason TEXT;
-- TRUE: removed, but may come back with the invite link. FALSE: blocked until the owner lets them back.
ALTER TABLE private.arena_members ADD COLUMN IF NOT EXISTS can_return BOOLEAN NOT NULL DEFAULT FALSE;

DROP FUNCTION IF EXISTS public.arena_block(UUID);
CREATE OR REPLACE FUNCTION public.arena_block(p_user UUID, p_reason TEXT DEFAULT NULL, p_can_return BOOLEAN DEFAULT FALSE) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() OR p_user = auth.uid() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    UPDATE private.arena_members SET
        blocked_at = now(), can_return = coalesce(p_can_return, FALSE),
        blocked_reason = CASE WHEN btrim(coalesce(p_reason, '')) = '' THEN NULL ELSE private.arena_clean(p_reason, 200) END
    WHERE user_id = p_user;
END $$;

CREATE OR REPLACE FUNCTION public.arena_unblock(p_user UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    UPDATE private.arena_members SET blocked_at = NULL, blocked_reason = NULL, can_return = FALSE WHERE user_id = p_user;
END $$;

-- Same as before, but a person who was removed and may return needs the invite link again.
CREATE OR REPLACE FUNCTION public.arena_enter(p_code TEXT, p_name TEXT, p_avatar TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    me private.arena_members;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    SELECT * INTO me FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    IF me.blocked_at IS NOT NULL AND NOT me.can_return THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF (me.user_id IS NULL OR me.blocked_at IS NOT NULL) AND NOT private.is_owner() THEN
        -- The row lock makes simultaneous entries queue up, so the limit holds.
        PERFORM 1 FROM private.arena_settings
        WHERE entry_code = lower(btrim(coalesce(p_code, ''))) FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'BAD_CODE'; END IF;
        IF me.user_id IS NULL AND (SELECT count(*) FROM private.arena_members) >= 300 THEN RAISE EXCEPTION 'ARENA_FULL'; END IF;
    END IF;
    INSERT INTO private.arena_members (user_id, display_name, avatar)
    VALUES (auth.uid(), private.arena_clean(p_name, 24), private.arena_clean(p_avatar, 8))
    ON CONFLICT (user_id) DO UPDATE SET
        display_name = EXCLUDED.display_name, avatar = EXCLUDED.avatar,
        blocked_at = NULL, blocked_reason = NULL, can_return = FALSE;
END $$;

-- Same as before, plus why each removed person was removed.
-- Owner only: the dashboard. It never returns an email, a private task, an exact visit date,
-- or anything about a person's worship challenges.
CREATE OR REPLACE FUNCTION public.arena_admin() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    today DATE := private.arena_today();
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    RETURN (
        WITH inside AS (
            SELECT m.*, (m.joined_at AT TIME ZONE 'Africa/Cairo')::date > today - 7 AS is_new
            FROM private.arena_members m WHERE m.blocked_at IS NULL
        )
        SELECT jsonb_build_object(
            'openedToday', (SELECT count(*) FROM inside WHERE last_seen = today),
            'openedThisWeek', (SELECT count(*) FROM inside WHERE last_seen > today - 7),
            'newThisWeek', (SELECT count(*) FROM inside WHERE is_new),
            -- People who finished at least one challenge task, for each of the last 14 days.
            'days', (
                SELECT jsonb_agg(jsonb_build_object('day', today - n, 'people', (
                    SELECT count(DISTINCT k.user_id) FROM private.arena_checkins k JOIN inside i ON i.user_id = k.user_id
                    WHERE k.day = today - n AND cardinality(k.done_task_ids) > 0)) ORDER BY n DESC)
                FROM generate_series(0, 13) n),
            -- Of everyone who joined at least two days ago, how many are still in and did a task in the last 3 days.
            'staying', coalesce((
                SELECT jsonb_object_agg(x.id, x.percent) FROM (
                    SELECT c.id, round(100.0 * count(*) FILTER (WHERE p.left_at IS NULL AND EXISTS (
                        SELECT 1 FROM private.arena_checkins k
                        WHERE k.challenge_id = c.id AND k.user_id = p.user_id
                          AND k.day >= today - 2 AND cardinality(k.done_task_ids) > 0)) / count(*)) AS percent
                    FROM private.arena_challenges c
                    JOIN private.arena_participants p ON p.challenge_id = c.id AND p.joined_on <= today - 2
                    JOIN inside i ON i.user_id = p.user_id
                    WHERE c.review = 'APPROVED' AND NOT c.is_worship
                      AND c.start_date <= today - 2 AND c.start_date + c.duration_days > today
                    GROUP BY c.id) x), '{}'::jsonb),
            'people', (
                SELECT jsonb_agg(jsonb_build_object(
                    'id', i.user_id, 'isNew', i.is_new,
                    'seen', CASE WHEN i.last_seen IS NULL THEN 'UNKNOWN' WHEN i.last_seen = today THEN 'TODAY'
                                 WHEN i.last_seen > today - 7 THEN 'WEEK' WHEN i.last_seen > today - 30 THEN 'MONTH'
                                 ELSE 'AWAY' END,
                    'challenges', (SELECT count(*) FROM private.arena_participants p
                                   JOIN private.arena_challenges c ON c.id = p.challenge_id
                                   WHERE p.user_id = i.user_id AND p.left_at IS NULL AND c.review = 'APPROVED'
                                     AND NOT c.is_worship AND c.start_date + c.duration_days > today)
                ) ORDER BY i.display_name, i.user_id) FROM inside i),
            'removed', coalesce((
                SELECT jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.display_name, 'avatar', m.avatar,
                                                    'reason', m.blocked_reason, 'canReturn', m.can_return)
                                 ORDER BY m.display_name, m.user_id)
                FROM private.arena_members m WHERE m.blocked_at IS NOT NULL), '[]'::jsonb)
        ));
END $$;

-- 8. Same as before, plus the kits, whether the caller has a recovery code, and why they were removed. ---
CREATE OR REPLACE FUNCTION public.arena_state() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'me', auth.uid(),
        'isOwner', private.is_owner(),
        'isMember', private.arena_is_member(),
        'today', private.arena_today(),
        'yesterdayOpen', private.arena_day_open(private.arena_today() - 1, now()),
        'entryCode', CASE WHEN private.arena_is_member() THEN (SELECT entry_code FROM private.arena_settings) END,
        'points', CASE WHEN private.arena_is_member() THEN private.arena_points(auth.uid()) ELSE 0 END,
        'ownTasks', coalesce((
            SELECT jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'done', o.done) ORDER BY o.created_at, o.id)
            FROM private.arena_own_tasks o
            WHERE o.user_id = auth.uid() AND o.day = private.arena_today()), '[]'::jsonb),
        'rules', (SELECT jsonb_object_agg(r.tier, jsonb_build_object('slots', r.slots, 'tasks', r.tasks)) FROM private.arena_rules r),
        'series', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_object_agg(s.id, s.title) FROM private.arena_series s), '{}'::jsonb) ELSE '{}'::jsonb END,
        'kits', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_object_agg(g.id, g.title) FROM private.arena_kits g), '{}'::jsonb) ELSE '{}'::jsonb END,
        'removed', (
            SELECT jsonb_build_object('reason', m.blocked_reason, 'canReturn', m.can_return)
            FROM private.arena_members m WHERE m.user_id = auth.uid() AND m.blocked_at IS NOT NULL),
        'hasRecovery', EXISTS (SELECT 1 FROM private.arena_recovery r WHERE r.user_id = auth.uid()),
        'people', CASE WHEN private.arena_is_member() THEN (
            SELECT jsonb_object_agg(m.user_id, jsonb_build_object('name', m.display_name, 'avatar', m.avatar))
            FROM private.arena_members m WHERE m.blocked_at IS NULL) ELSE '{}'::jsonb END,
        'challenges', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', c.id, 'title', c.title, 'icon', c.icon, 'color', c.color, 'createdBy', c.created_by,
                'status', c.review, 'isWorship', c.is_worship, 'seriesId', c.series_id, 'step', c.series_step, 'kitId', c.kit_id,
                'peopleCount', (
                    SELECT count(*) FROM private.arena_participants p
                    JOIN private.arena_members m ON m.user_id = p.user_id AND m.blocked_at IS NULL
                    WHERE p.challenge_id = c.id AND p.left_at IS NULL),
                'startDate', c.start_date, 'durationDays', c.duration_days, 'tasks', c.tasks,
                'participants', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'userId', p.user_id, 'joinedOn', p.joined_on, 'sharesDetails', p.share_details,
                        'completedDays', coalesce((
                            SELECT jsonb_agg(k.day ORDER BY k.day) FROM private.arena_checkins k
                            WHERE k.challenge_id = c.id AND k.user_id = p.user_id AND k.is_complete), '[]'::jsonb),
                        'recentTasks', CASE WHEN p.user_id = auth.uid() OR p.share_details THEN coalesce((
                            SELECT jsonb_object_agg(k.day, to_jsonb(k.done_task_ids)) FROM private.arena_checkins k
                            WHERE k.challenge_id = c.id AND k.user_id = p.user_id
                              AND k.day >= private.arena_today() - 1), '{}'::jsonb) END
                    ) ORDER BY p.joined_on, p.user_id)
                    FROM private.arena_participants p
                    JOIN private.arena_members m ON m.user_id = p.user_id AND m.blocked_at IS NULL
                    WHERE p.challenge_id = c.id AND p.left_at IS NULL
                      AND (NOT c.is_worship OR p.user_id = auth.uid())), '[]'::jsonb),
                'cheersToday', coalesce((
                    SELECT jsonb_agg(jsonb_build_object('from', h.from_user, 'to', h.to_user))
                    FROM private.arena_cheers h
                    WHERE h.challenge_id = c.id AND h.day = private.arena_today() AND NOT c.is_worship), '[]'::jsonb)
            ) ORDER BY c.start_date DESC, c.created_at DESC)
            FROM private.arena_challenges c
            WHERE (c.review = 'APPROVED' AND (
                       c.start_date + c.duration_days >= private.arena_today()
                       -- A finished step stays visible while its series goes on.
                       OR EXISTS (SELECT 1 FROM private.arena_challenges later
                                  WHERE later.series_id = c.series_id AND later.review = 'APPROVED'
                                    AND later.start_date + later.duration_days >= private.arena_today())
                       OR EXISTS (SELECT 1 FROM private.arena_participants mine
                                  WHERE mine.challenge_id = c.id AND mine.user_id = auth.uid() AND mine.left_at IS NULL)))
               OR (c.review IN ('PENDING', 'REJECTED') AND c.created_by = auth.uid())
               OR (c.review = 'PENDING' AND private.is_owner() AND NOT EXISTS (
                       SELECT 1 FROM private.arena_members author
                       WHERE author.user_id = c.created_by AND author.blocked_at IS NOT NULL))
        ), '[]'::jsonb) ELSE '[]'::jsonb END)
$$;

-- 9. A visitor without an account can call two functions only: checking an invite link, and using a recovery code.
DO $$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS signature, n.nspname AS schema_name, p.proname AS name
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'arena\_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.signature);
        IF fn.schema_name = 'public' THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.signature);
        END IF;
        IF fn.schema_name = 'public' AND fn.name IN ('arena_code_ok', 'arena_recover') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', fn.signature);
        END IF;
    END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected result: zero rows. Any function listed here is open to visitors and should not be.
SELECT p.oid::regprocedure AS still_open_to_visitors
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'arena\_%'
  AND p.proname NOT IN ('arena_code_ok', 'arena_recover')
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
