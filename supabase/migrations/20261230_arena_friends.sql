-- ============================================================
-- MASAAR arena: nobody starts alone. Each person has a personal invite link for a few friends (2 at first), whoever enters
-- with it becomes their friend, and a challenge opens for a person once a friend is in it too.
-- Also: routines with private things, whose idea a challenge is, and badges that stay after leaving.
--
-- Run AFTER 20261229_arena_recovery_kits.sql. It removes no rows. Safe to run more than once.
-- ============================================================
BEGIN;

DO $$
BEGIN
    IF to_regclass('private.arena_kits') IS NULL THEN
        RAISE EXCEPTION 'Run 20261229_arena_recovery_kits.sql first. Nothing was changed.';
    END IF;
END $$;

-- 1. Tables -------------------------------------------------------------------
ALTER TABLE private.arena_members ADD COLUMN IF NOT EXISTS invite_code TEXT NOT NULL UNIQUE
    DEFAULT left(replace(gen_random_uuid()::text, '-', ''), 12);

-- The owner changes it from the dashboard. The test version starts with 2.
ALTER TABLE private.arena_settings ADD COLUMN IF NOT EXISTS invite_limit INTEGER NOT NULL DEFAULT 2 CHECK (invite_limit BETWEEN 1 AND 50);

-- One row for each pair. The inviter's rows are the invitations they have used.
CREATE TABLE IF NOT EXISTS private.arena_friends (
    inviter UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    invited UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (inviter, invited),
    CHECK (inviter <> invited)
);
CREATE UNIQUE INDEX IF NOT EXISTS arena_friends_pair
    ON private.arena_friends (least(inviter, invited), greatest(inviter, invited));
CREATE INDEX IF NOT EXISTS arena_friends_invited ON private.arena_friends (invited);
ALTER TABLE private.arena_friends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arena_friends FROM PUBLIC, anon, authenticated;

-- FALSE: waiting for a friend. Once open it stays open, so a friend who stops never costs anyone a day.
-- Everyone who was in a challenge before this rule stays in it.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'private.arena_participants'::regclass
                   AND attname = 'opened' AND NOT attisdropped) THEN
        ALTER TABLE private.arena_participants ADD COLUMN opened BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE private.arena_participants ALTER COLUMN opened SET DEFAULT FALSE;
    END IF;
END $$;

-- A private task written before the first friend came. It helps the person, but earns nothing.
ALTER TABLE private.arena_own_tasks ADD COLUMN IF NOT EXISTS alone BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Friends --------------------------------------------------------------------
-- NULL for the owner, who invites without a limit.
CREATE OR REPLACE FUNCTION private.arena_invite_limit(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT CASE WHEN EXISTS (SELECT 1 FROM private.app_owner WHERE user_id = p_user) THEN NULL
        ELSE (SELECT invite_limit FROM private.arena_settings) END
$$;

CREATE OR REPLACE FUNCTION private.arena_friend_ids(p_user UUID) RETURNS SETOF UUID
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT m.user_id
    FROM private.arena_friends f
    JOIN private.arena_members m ON m.user_id = CASE WHEN f.inviter = p_user THEN f.invited ELSE f.inviter END
    WHERE p_user IN (f.inviter, f.invited) AND m.blocked_at IS NULL
$$;

-- TRUE from a person's first friend on, whatever happens to that friend later.
CREATE OR REPLACE FUNCTION private.arena_started(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM private.arena_friends WHERE p_user IN (inviter, invited))
        OR EXISTS (SELECT 1 FROM private.arena_participants WHERE user_id = p_user AND opened)
$$;

-- Opens every waiting challenge of a person and of their friends that now has two friends in it.
-- A worship challenge needs only a friend in the arena, because opening it would tell who else is there.
-- Days count from the day it opens.
CREATE OR REPLACE FUNCTION private.arena_open_ready(p_user UUID) RETURNS VOID
LANGUAGE sql SET search_path = ''
AS $$
    UPDATE private.arena_participants p SET opened = TRUE, joined_on = private.arena_today()
    FROM private.arena_challenges c
    WHERE c.id = p.challenge_id AND NOT p.opened AND p.left_at IS NULL
      AND c.start_date + c.duration_days > private.arena_today()
      AND (p.user_id = p_user OR p.user_id IN (SELECT private.arena_friend_ids(p_user)))
      AND EXISTS (SELECT 1 FROM private.arena_friend_ids(p.user_id) f
                  WHERE c.is_worship OR EXISTS (
                      SELECT 1 FROM private.arena_participants other
                      WHERE other.challenge_id = c.id AND other.user_id = f AND other.left_at IS NULL))
$$;

-- On the tables themselves, so every way into a challenge follows the rule.
CREATE OR REPLACE FUNCTION private.arena_after_join() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF NEW.left_at IS NULL THEN PERFORM private.arena_open_ready(NEW.user_id); END IF;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS arena_after_join ON private.arena_participants;
CREATE TRIGGER arena_after_join AFTER INSERT OR UPDATE OF left_at ON private.arena_participants
    FOR EACH ROW EXECUTE FUNCTION private.arena_after_join();

CREATE OR REPLACE FUNCTION private.arena_after_friend() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_open_ready(NEW.inviter);
    PERFORM private.arena_open_ready(NEW.invited);
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS arena_after_friend ON private.arena_friends;
CREATE TRIGGER arena_after_friend AFTER INSERT ON private.arena_friends
    FOR EACH ROW EXECUTE FUNCTION private.arena_after_friend();

-- Uses one invitation of the person who owns this link.
CREATE OR REPLACE FUNCTION private.arena_use_invite(p_me UUID, p_code TEXT) RETURNS VOID
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    host UUID;
BEGIN
    SELECT user_id INTO host FROM private.arena_members WHERE invite_code = lower(btrim(p_code)) AND blocked_at IS NULL;
    IF host IS NULL THEN RAISE EXCEPTION 'BAD_CODE'; END IF;
    IF host = p_me THEN RAISE EXCEPTION 'OWN_LINK'; END IF;
    -- Always in the same order, so two people using each other's link cannot block each other.
    -- The lock also makes simultaneous friends queue up, so the limit holds.
    PERFORM 1 FROM private.arena_members WHERE user_id IN (host, p_me) ORDER BY user_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM private.arena_friends
               WHERE (inviter = host AND invited = p_me) OR (inviter = p_me AND invited = host)) THEN RETURN; END IF;
    IF (SELECT count(*) FROM private.arena_friends WHERE inviter = host) >= private.arena_invite_limit(host) THEN
        RAISE EXCEPTION 'INVITES_USED';
    END IF;
    INSERT INTO private.arena_friends (inviter, invited) VALUES (host, p_me);
END $$;

-- 3. Entering ---------------------------------------------------------------------
-- The owner's link starts the first people. Everyone else enters with a friend's link.
CREATE OR REPLACE FUNCTION public.arena_enter(p_code TEXT, p_name TEXT, p_avatar TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    me private.arena_members;
    by_friend BOOLEAN := FALSE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    SELECT * INTO me FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    IF me.blocked_at IS NOT NULL AND NOT me.can_return THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF (me.user_id IS NULL OR me.blocked_at IS NOT NULL) AND NOT private.is_owner() THEN
        -- The row lock makes simultaneous entries queue up, so the limit holds.
        PERFORM 1 FROM private.arena_settings FOR UPDATE;
        by_friend := NOT EXISTS (SELECT 1 FROM private.arena_settings WHERE entry_code = lower(btrim(coalesce(p_code, ''))));
        IF by_friend AND NOT EXISTS (SELECT 1 FROM private.arena_members
                                     WHERE invite_code = lower(btrim(p_code)) AND blocked_at IS NULL) THEN
            RAISE EXCEPTION 'BAD_CODE';
        END IF;
        IF me.user_id IS NULL AND (SELECT count(*) FROM private.arena_members) >= 300 THEN RAISE EXCEPTION 'ARENA_FULL'; END IF;
    END IF;
    INSERT INTO private.arena_members (user_id, display_name, avatar)
    VALUES (auth.uid(), private.arena_clean(p_name, 24), private.arena_clean(p_avatar, 8))
    ON CONFLICT (user_id) DO UPDATE SET
        display_name = EXCLUDED.display_name, avatar = EXCLUDED.avatar,
        blocked_at = NULL, blocked_reason = NULL, can_return = FALSE;
    IF by_friend THEN PERFORM private.arena_use_invite(auth.uid(), p_code); END IF;
END $$;

-- For someone already inside who opens a friend's link.
CREATE OR REPLACE FUNCTION public.arena_befriend(p_code TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    PERFORM private.arena_use_invite(auth.uid(), p_code);
END $$;

-- What a link is, before anyone signs up. null: it does not work. Only a person holding the link learns the name.
CREATE OR REPLACE FUNCTION public.arena_invite_from(p_code TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT coalesce(
        (SELECT jsonb_build_object('kind', 'START') FROM private.arena_settings WHERE entry_code = lower(btrim(p_code))),
        (SELECT jsonb_build_object('kind', 'FRIEND', 'name', m.display_name, 'avatar', m.avatar, 'mine', coalesce(m.user_id = auth.uid(), FALSE),
            'known', m.user_id IN (SELECT private.arena_friend_ids(auth.uid())),
            'full', coalesce((SELECT count(*) FROM private.arena_friends f WHERE f.inviter = m.user_id) >= private.arena_invite_limit(m.user_id), FALSE))
         FROM private.arena_members m WHERE m.invite_code = lower(btrim(p_code)) AND m.blocked_at IS NULL))
$$;

-- Same question with a yes or no answer, for pages that are still on the version before this file.
CREATE OR REPLACE FUNCTION public.arena_code_ok(p_code TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT coalesce(NOT (public.arena_invite_from(p_code) ->> 'full')::boolean, public.arena_invite_from(p_code) IS NOT NULL) $$;

-- Stops your old link, for when it reached people you do not know. Used invitations stay used.
CREATE OR REPLACE FUNCTION public.arena_new_invite() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    UPDATE private.arena_members SET invite_code = left(replace(gen_random_uuid()::text, '-', ''), 12) WHERE user_id = auth.uid();
END $$;

-- Owner only. A smaller number takes nobody out.
CREATE OR REPLACE FUNCTION public.arena_set_invites(p_limit INTEGER) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'BAD_RULES'; END IF;
    UPDATE private.arena_settings SET invite_limit = p_limit WHERE invite_limit <> p_limit;
END $$;

-- 4. Routines: a whole package in one challenge ------------------------------------
-- Only the owner posts one. It asks for up to 5 tasks whatever its length allows, plus up to 3 private things.
-- A private thing earns nothing, does not decide whether the day is finished, and reaches nobody else.
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS is_routine BOOLEAN NOT NULL DEFAULT FALSE;
-- Whose idea it is, and where to find them.
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS credit_name TEXT CHECK (char_length(credit_name) <= 60);
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS credit_url TEXT CHECK (credit_url ~ '^https://[^[:space:]]+$' AND char_length(credit_url) <= 200);

-- The ids of the tasks that count.
CREATE OR REPLACE FUNCTION private.arena_counted(p_tasks JSONB) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT ARRAY(SELECT t ->> 'id' FROM jsonb_array_elements(p_tasks) AS t WHERE NOT coalesce((t ->> 'private')::boolean, FALSE)) $$;

DROP FUNCTION IF EXISTS private.arena_clean_tasks(INTEGER, JSONB);
CREATE OR REPLACE FUNCTION private.arena_clean_tasks(p_days INTEGER, p_tasks JSONB, p_routine BOOLEAN DEFAULT FALSE) RETURNS JSONB
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
DECLARE
    hidden INTEGER;
BEGIN
    IF p_days IS NULL OR p_days < 1 OR p_days > 90 THEN RAISE EXCEPTION 'BAD_DURATION'; END IF;
    IF p_tasks IS NULL OR jsonb_typeof(p_tasks) <> 'array' THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    -- A task is its words, or {title, private: true} in a routine.
    SELECT count(*) INTO hidden FROM jsonb_array_elements(p_tasks) AS t WHERE t -> 'private' = 'true'::jsonb;
    IF hidden > (CASE WHEN p_routine THEN 3 ELSE 0 END) OR jsonb_array_length(p_tasks) - hidden NOT BETWEEN 1 AND (
        CASE WHEN p_routine THEN 5 ELSE (SELECT tasks FROM private.arena_rules WHERE tier = private.arena_tier(p_days)) END) THEN
        RAISE EXCEPTION 'BAD_TASKS';
    END IF;
    RETURN (
        SELECT jsonb_agg(jsonb_build_object('id', 't' || place, 'title', private.arena_clean(words, 80))
                         || CASE WHEN is_private THEN '{"private": true}'::jsonb ELSE '{}'::jsonb END ORDER BY place)
        FROM (
            SELECT words, is_private, row_number() OVER (ORDER BY is_private, n) AS place
            FROM (SELECT n, CASE WHEN jsonb_typeof(t) = 'object' THEN t ->> 'title' ELSE t #>> '{}' END AS words,
                         coalesce(t -> 'private' = 'true'::jsonb, FALSE) AS is_private
                  FROM jsonb_array_elements(p_tasks) WITH ORDINALITY AS items(t, n)) AS given) AS placed);
END $$;

DROP FUNCTION IF EXISTS public.arena_create(TEXT, TEXT, TEXT, DATE, INTEGER, JSONB, BOOLEAN, BOOLEAN);
CREATE OR REPLACE FUNCTION public.arena_create(
    p_title TEXT, p_icon TEXT, p_color TEXT, p_start DATE, p_days INTEGER, p_tasks JSONB, p_share BOOLEAN,
    p_worship BOOLEAN DEFAULT FALSE, p_routine BOOLEAN DEFAULT FALSE, p_credit_name TEXT DEFAULT NULL, p_credit_url TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    new_id UUID;
    today DATE := private.arena_today();
    worship BOOLEAN := coalesce(p_worship, FALSE);
    routine BOOLEAN := coalesce(p_routine, FALSE);
BEGIN
    PERFORM private.arena_require_member();
    PERFORM 1 FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    IF p_color IS NULL OR p_color NOT IN ('sun', 'coral', 'mint', 'sky', 'violet') THEN
        RAISE EXCEPTION 'BAD_COLOR';
    END IF;
    IF p_start IS NULL OR p_start < today OR p_start > today + 30 THEN RAISE EXCEPTION 'BAD_START'; END IF;
    IF NOT private.is_owner() THEN
        IF routine OR p_credit_name IS NOT NULL OR p_credit_url IS NOT NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
        IF EXISTS (SELECT 1 FROM private.arena_challenges WHERE created_by = auth.uid() AND review = 'PENDING') THEN
            RAISE EXCEPTION 'HAS_PENDING';
        END IF;
        DELETE FROM private.arena_challenges WHERE created_by = auth.uid() AND review = 'REJECTED';
    END IF;

    INSERT INTO private.arena_challenges (created_by, title, icon, color, start_date, duration_days, tasks, review, is_worship,
        is_routine, credit_name, credit_url)
    VALUES (auth.uid(), private.arena_clean(p_title, 60), private.arena_clean(p_icon, 8), p_color,
            p_start, p_days, private.arena_clean_tasks(p_days, p_tasks, routine),
            CASE WHEN private.is_owner() THEN 'APPROVED' ELSE 'PENDING' END, worship,
            routine, CASE WHEN p_credit_name IS NOT NULL THEN private.arena_clean(p_credit_name, 60) END, nullif(btrim(p_credit_url), ''))
    RETURNING id INTO new_id;
    -- A proposal has nobody in it. The owner is entered only when there is room, so posting never fails.
    IF private.is_owner() AND private.arena_has_room(auth.uid(), new_id) THEN
        INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
        VALUES (new_id, auth.uid(), coalesce(p_share, FALSE) AND NOT worship, today);
    END IF;
    RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.arena_edit(
    p_challenge UUID, p_title TEXT, p_icon TEXT, p_start DATE, p_days INTEGER, p_tasks JSONB, p_worship BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    ch private.arena_challenges;
    today DATE := private.arena_today();
    new_tasks JSONB;
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    SELECT * INTO ch FROM private.arena_challenges
    WHERE id = p_challenge AND review IN ('PENDING', 'APPROVED') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF ch.review = 'PENDING' THEN
        IF p_start IS NULL OR p_start < today OR p_start > today + 30 THEN RAISE EXCEPTION 'BAD_START'; END IF;
        new_tasks := private.arena_clean_tasks(p_days, p_tasks);
    ELSE
        IF p_days IS DISTINCT FROM ch.duration_days OR p_worship IS DISTINCT FROM ch.is_worship
            OR p_tasks IS NULL OR jsonb_typeof(p_tasks) <> 'array' THEN
            RAISE EXCEPTION 'PUBLISHED_FIXED';
        END IF;
        IF jsonb_array_length(p_tasks) <> jsonb_array_length(ch.tasks) THEN RAISE EXCEPTION 'PUBLISHED_FIXED'; END IF;
        IF p_start IS DISTINCT FROM ch.start_date AND (
            p_start IS NULL OR ch.start_date <= today OR p_start < today OR abs(p_start - ch.start_date) > 30) THEN
            RAISE EXCEPTION 'BAD_START';
        END IF;
        -- Not checked against today's rules, which may be stricter than when it was posted.
        -- A task that was private stays private.
        SELECT jsonb_agg((ch.tasks -> (n - 1)::integer) || jsonb_build_object('title', private.arena_clean(t #>> '{}', 80)) ORDER BY n)
        INTO new_tasks FROM jsonb_array_elements(p_tasks) WITH ORDINALITY AS items(t, n);
    END IF;
    UPDATE private.arena_challenges SET
        title = private.arena_clean(p_title, 60), icon = private.arena_clean(p_icon, 8),
        start_date = p_start, duration_days = p_days, tasks = new_tasks, is_worship = coalesce(p_worship, FALSE)
    WHERE id = p_challenge;
END $$;

-- 5. Private tasks work from the first day, and earn points from the first friend on. ---
CREATE OR REPLACE FUNCTION private.arena_points(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH daily AS (
        SELECT k.day, k.challenge_id,
            ARRAY(SELECT id FROM unnest(k.done_task_ids) id WHERE id = ANY (private.arena_counted(c.tasks))) AS done_task_ids,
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
        JOIN private.arena_challenges c ON c.id = k.challenge_id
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
        + 10 * (SELECT count(*) FROM private.arena_own_tasks WHERE user_id = p_user AND done AND NOT alone))::integer
$$;

CREATE OR REPLACE FUNCTION public.arena_own_add(p_title TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    -- The row lock makes simultaneous requests queue up, so the limit holds.
    PERFORM 1 FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    IF (SELECT count(*) FROM private.arena_own_tasks
        WHERE user_id = auth.uid() AND day = private.arena_today()) >= 3 THEN
        RAISE EXCEPTION 'TOO_MANY_OWN_TASKS';
    END IF;
    INSERT INTO private.arena_own_tasks (user_id, day, title, alone)
    VALUES (auth.uid(), private.arena_today(), private.arena_clean(p_title, 80), NOT private.arena_started(auth.uid()));
END $$;

-- 6. Same as before, but a challenge that waits for a friend takes no ticks. ---
CREATE OR REPLACE FUNCTION public.arena_check(
    p_challenge UUID, p_day DATE, p_task TEXT, p_done BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    ch private.arena_challenges;
    task_title TEXT;
    task_private BOOLEAN;
    twin RECORD;
BEGIN
    PERFORM private.arena_require_member();
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge AND review = 'APPROVED';
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF p_day IS NULL OR NOT private.arena_day_open(p_day, now()) THEN RAISE EXCEPTION 'DAY_CLOSED'; END IF;
    IF p_day < ch.start_date OR p_day >= ch.start_date + ch.duration_days THEN
        RAISE EXCEPTION 'DAY_OUTSIDE_CHALLENGE';
    END IF;
    SELECT t ->> 'title', coalesce((t ->> 'private')::boolean, FALSE) INTO task_title, task_private FROM jsonb_array_elements(ch.tasks) AS t WHERE t ->> 'id' = p_task;
    IF task_title IS NULL OR p_done IS NULL THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    IF NOT EXISTS (SELECT 1 FROM private.arena_participants
                   WHERE challenge_id = p_challenge AND user_id = auth.uid()
                     AND left_at IS NULL AND joined_on <= p_day) THEN
        RAISE EXCEPTION 'NOT_PARTICIPANT';
    END IF;
    IF NOT (SELECT opened FROM private.arena_participants WHERE challenge_id = p_challenge AND user_id = auth.uid()) THEN
        RAISE EXCEPTION 'WAITING_FRIEND';
    END IF;

    -- Always in the same order, so two quick taps cannot block each other.
    FOR twin IN
        SELECT c.id, t ->> 'id' AS task, private.arena_counted(c.tasks) AS counted
        FROM private.arena_challenges c
        JOIN private.arena_participants p ON p.challenge_id = c.id AND p.user_id = auth.uid()
            AND p.left_at IS NULL AND p.opened AND p.joined_on <= p_day
        CROSS JOIN LATERAL jsonb_array_elements(c.tasks) AS t
        WHERE c.review = 'APPROVED' AND c.is_worship = ch.is_worship
          AND p_day >= c.start_date AND p_day < c.start_date + c.duration_days
          AND ((c.id = p_challenge AND t ->> 'id' = p_task) OR (c.id <> p_challenge AND t ->> 'title' = task_title
                   AND coalesce((t ->> 'private')::boolean, FALSE) = task_private))
        ORDER BY c.id, t ->> 'id'
    LOOP
        INSERT INTO private.arena_checkins (challenge_id, user_id, day)
        VALUES (twin.id, auth.uid(), p_day) ON CONFLICT DO NOTHING;
        -- One statement on a locked row, so two quick taps cannot lose each other.
        UPDATE private.arena_checkins SET
            done_task_ids = CASE WHEN p_done THEN array_append(array_remove(done_task_ids, twin.task), twin.task)
                                 ELSE array_remove(done_task_ids, twin.task) END,
            is_complete = CASE WHEN p_done THEN array_append(done_task_ids, twin.task)
                               ELSE array_remove(done_task_ids, twin.task) END @> twin.counted,
            updated_at = now()
        WHERE challenge_id = twin.id AND user_id = auth.uid() AND day = p_day;
    END LOOP;
END $$;

-- 7. The dashboard and the arena itself --------------------------------------------
-- Same as before, plus who invited each person, and how many people bring a friend.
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
            -- Of everyone who entered at least two days ago, how many brought a friend in their first two days.
            'bringing', (
                SELECT jsonb_build_object('people', count(*), 'brought', count(*) FILTER (WHERE EXISTS (
                    SELECT 1 FROM private.arena_friends f
                    WHERE f.inviter = i.user_id AND f.created_at <= i.joined_at + interval '48 hours')))
                FROM inside i WHERE i.user_id <> auth.uid() AND i.joined_at <= now() - interval '48 hours'),
            -- Of everyone who joined at least two days ago, how many are still in and did a task in the last 3 days.
            'staying', coalesce((
                SELECT jsonb_object_agg(x.id, x.percent) FROM (
                    SELECT c.id, round(100.0 * count(*) FILTER (WHERE p.left_at IS NULL AND EXISTS (
                        SELECT 1 FROM private.arena_checkins k
                        WHERE k.challenge_id = c.id AND k.user_id = p.user_id
                          AND k.day >= today - 2 AND k.done_task_ids && private.arena_counted(c.tasks))) / count(*)) AS percent
                    FROM private.arena_challenges c
                    JOIN private.arena_participants p ON p.challenge_id = c.id AND p.opened AND p.joined_on <= today - 2
                    JOIN inside i ON i.user_id = p.user_id
                    WHERE c.review = 'APPROVED' AND NOT c.is_worship
                      AND c.start_date <= today - 2 AND c.start_date + c.duration_days > today
                    GROUP BY c.id) x), '{}'::jsonb),
            'people', (
                SELECT jsonb_agg(jsonb_build_object(
                    'id', i.user_id, 'isNew', i.is_new,
                    'invitedBy', (SELECT m.display_name FROM private.arena_friends f JOIN private.arena_members m ON m.user_id = f.inviter
                                  WHERE f.invited = i.user_id ORDER BY f.created_at LIMIT 1),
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

-- Same as before, plus your link, your friends, and which challenges wait for one.
-- Only the owner receives the starting link.
CREATE OR REPLACE FUNCTION public.arena_state() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'me', auth.uid(),
        'isOwner', private.is_owner(),
        'isMember', private.arena_is_member(),
        'today', private.arena_today(),
        'yesterdayOpen', private.arena_day_open(private.arena_today() - 1, now()),
        'entryCode', CASE WHEN private.is_owner() AND private.arena_is_member() THEN (SELECT entry_code FROM private.arena_settings) END,
        'invite', CASE WHEN private.arena_is_member() THEN (
            SELECT jsonb_build_object('code', m.invite_code, 'limit', private.arena_invite_limit(m.user_id),
                'used', (SELECT count(*) FROM private.arena_friends f WHERE f.inviter = m.user_id))
            FROM private.arena_members m WHERE m.user_id = auth.uid()) END,
        'inviteLimit', (SELECT invite_limit FROM private.arena_settings),
        'friends', CASE WHEN private.arena_is_member() THEN to_jsonb(ARRAY(
            SELECT f FROM private.arena_friend_ids(auth.uid()) f ORDER BY f)) ELSE '[]'::jsonb END,
        'started', private.arena_started(auth.uid()),
        'points', CASE WHEN private.arena_is_member() THEN private.arena_points(auth.uid()) ELSE 0 END,
        'ownTasks', coalesce((
            SELECT jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'done', o.done, 'earns', NOT o.alone) ORDER BY o.created_at, o.id)
            FROM private.arena_own_tasks o
            WHERE o.user_id = auth.uid() AND o.day = private.arena_today()), '[]'::jsonb),
        'rules', (SELECT jsonb_object_agg(r.tier, jsonb_build_object('slots', r.slots, 'tasks', r.tasks)) FROM private.arena_rules r),
        'series', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_object_agg(s.id, s.title) FROM private.arena_series s), '{}'::jsonb) ELSE '{}'::jsonb END,
        'kits', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_object_agg(g.id, g.title) FROM private.arena_kits g), '{}'::jsonb) ELSE '{}'::jsonb END,
        -- Your finished days in challenges you left or the owner removed, so a badge is never taken back.
        'past', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_agg(jsonb_build_object('startDate', c.start_date, 'durationDays', c.duration_days, 'joinedOn', p.joined_on,
                'completedDays', (SELECT jsonb_agg(k.day ORDER BY k.day) FROM private.arena_checkins k
                                  WHERE k.challenge_id = c.id AND k.user_id = p.user_id AND k.is_complete)))
            FROM private.arena_participants p JOIN private.arena_challenges c ON c.id = p.challenge_id
            WHERE p.user_id = auth.uid() AND (p.left_at IS NOT NULL OR c.review = 'REMOVED')
              AND EXISTS (SELECT 1 FROM private.arena_checkins k
                          WHERE k.challenge_id = c.id AND k.user_id = p.user_id AND k.is_complete)), '[]'::jsonb) ELSE '[]'::jsonb END,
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
                'isRoutine', c.is_routine,
                'credit', CASE WHEN c.credit_name IS NOT NULL THEN jsonb_build_object('name', c.credit_name, 'url', c.credit_url) END,
                'peopleCount', (
                    SELECT count(*) FROM private.arena_participants p
                    JOIN private.arena_members m ON m.user_id = p.user_id AND m.blocked_at IS NULL
                    WHERE p.challenge_id = c.id AND p.left_at IS NULL AND p.opened),
                -- Friends who are in it or waiting in it. Worship never says who is there.
                'friendsIn', CASE WHEN c.is_worship THEN '[]'::jsonb ELSE to_jsonb(ARRAY(
                    SELECT p.user_id FROM private.arena_participants p
                    WHERE p.challenge_id = c.id AND p.left_at IS NULL
                      AND p.user_id IN (SELECT private.arena_friend_ids(auth.uid())) ORDER BY p.user_id)) END,
                'startDate', c.start_date, 'durationDays', c.duration_days, 'tasks', c.tasks,
                'participants', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'userId', p.user_id, 'joinedOn', p.joined_on, 'sharesDetails', p.share_details, 'waiting', NOT p.opened,
                        'completedDays', coalesce((
                            SELECT jsonb_agg(k.day ORDER BY k.day) FROM private.arena_checkins k
                            WHERE k.challenge_id = c.id AND k.user_id = p.user_id AND k.is_complete), '[]'::jsonb),
                        'recentTasks', CASE WHEN p.user_id = auth.uid() OR p.share_details THEN coalesce((
                            -- Others never receive a private thing, not even that one was ticked.
                            SELECT jsonb_object_agg(k.day, to_jsonb(CASE WHEN p.user_id = auth.uid() THEN k.done_task_ids ELSE
                                ARRAY(SELECT id FROM unnest(k.done_task_ids) id WHERE id = ANY (private.arena_counted(c.tasks))) END))
                            FROM private.arena_checkins k
                            WHERE k.challenge_id = c.id AND k.user_id = p.user_id AND k.day >= private.arena_today() - 1
                              AND (p.user_id = auth.uid() OR k.done_task_ids && private.arena_counted(c.tasks))), '{}'::jsonb) END
                    ) ORDER BY p.joined_on, p.user_id)
                    FROM private.arena_participants p
                    JOIN private.arena_members m ON m.user_id = p.user_id AND m.blocked_at IS NULL
                    WHERE p.challenge_id = c.id AND p.left_at IS NULL
                      AND (p.user_id = auth.uid() OR (p.opened AND NOT c.is_worship))), '[]'::jsonb),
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

-- 8. A visitor without an account can call three functions only: two about an invite link, and using a recovery code.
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
        IF fn.schema_name = 'public' AND fn.name IN ('arena_code_ok', 'arena_invite_from', 'arena_recover') THEN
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
  AND p.proname NOT IN ('arena_code_ok', 'arena_invite_from', 'arena_recover')
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
