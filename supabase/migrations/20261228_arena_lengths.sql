-- ============================================================
-- MASAAR arena: three lengths with a limit for each person, series of challenges,
-- private worship challenges, and the owner's dashboard.
--
-- Run AFTER 20261227_arena_points.sql. It removes no rows. Safe to run more than once.
-- ============================================================
BEGIN;

DO $$
BEGIN
    IF to_regclass('private.arena_own_tasks') IS NULL THEN
        RAISE EXCEPTION 'Run 20261227_arena_points.sql first. Nothing was changed.';
    END IF;
END $$;

-- 1. Tables -------------------------------------------------------------------
-- SHORT is 1 to 7 days, MEDIUM 8 to 30, LONG 31 to 90. The owner can change both numbers.
CREATE TABLE IF NOT EXISTS private.arena_rules (
    tier TEXT PRIMARY KEY CHECK (tier IN ('SHORT', 'MEDIUM', 'LONG')),
    slots INTEGER NOT NULL CHECK (slots BETWEEN 1 AND 5), -- challenges a person can be in on the same day
    tasks INTEGER NOT NULL CHECK (tasks BETWEEN 1 AND 5)  -- daily tasks a challenge can ask for
);
INSERT INTO private.arena_rules VALUES ('SHORT', 1, 3), ('MEDIUM', 1, 2), ('LONG', 1, 1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS private.arena_series (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES private.arena_series(id);
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS series_step INTEGER;
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS is_worship BOOLEAN NOT NULL DEFAULT FALSE;
-- The day only, never the time.
ALTER TABLE private.arena_members ADD COLUMN IF NOT EXISTS last_seen DATE;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['arena_rules', 'arena_series'] LOOP
        EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC, anon, authenticated', tbl);
    END LOOP;
END $$;

-- 2. Internal helpers (not callable through the API) ---------------------------
CREATE OR REPLACE FUNCTION private.arena_tier(p_days INTEGER) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT CASE WHEN p_days <= 7 THEN 'SHORT' WHEN p_days <= 30 THEN 'MEDIUM' ELSE 'LONG' END $$;

-- Checks the length and the number of tasks, and gives each task its id.
CREATE OR REPLACE FUNCTION private.arena_clean_tasks(p_days INTEGER, p_tasks JSONB) RETURNS JSONB
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
BEGIN
    IF p_days IS NULL OR p_days < 1 OR p_days > 90 THEN RAISE EXCEPTION 'BAD_DURATION'; END IF;
    IF p_tasks IS NULL OR jsonb_typeof(p_tasks) <> 'array' THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    IF jsonb_array_length(p_tasks) NOT BETWEEN 1 AND (
        SELECT tasks FROM private.arena_rules WHERE tier = private.arena_tier(p_days)) THEN
        RAISE EXCEPTION 'BAD_TASKS';
    END IF;
    RETURN (SELECT jsonb_agg(jsonb_build_object('id', 't' || n, 'title', private.arena_clean(t #>> '{}', 80)) ORDER BY n)
            FROM jsonb_array_elements(p_tasks) WITH ORDINALITY AS items(t, n));
END $$;

-- True when no day of this challenge would put the person over the limit of its length.
-- A challenge that starts after the current one ends therefore fits.
CREATE OR REPLACE FUNCTION private.arena_has_room(p_user UUID, p_challenge UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT NOT EXISTS (
        SELECT 1
        FROM private.arena_challenges c
        JOIN private.arena_rules r ON r.tier = private.arena_tier(c.duration_days)
        CROSS JOIN LATERAL generate_series(0, c.duration_days - 1) n
        WHERE c.id = p_challenge AND c.start_date + n >= private.arena_today()
          AND (SELECT count(*)
               FROM private.arena_participants p
               JOIN private.arena_challenges other ON other.id = p.challenge_id AND other.review = 'APPROVED'
               WHERE p.user_id = p_user AND p.left_at IS NULL AND other.id <> c.id
                 AND private.arena_tier(other.duration_days) = r.tier
                 AND c.start_date + n BETWEEN other.start_date AND other.start_date + other.duration_days - 1
              ) >= r.slots)
$$;

-- A step opens early to those who finished 7 days in 10 of the step before it,
-- and to everyone on its first day, so nobody is shut out.
CREATE OR REPLACE FUNCTION private.arena_step_open(p_user UUID, p_challenge UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT c.series_id IS NULL OR c.start_date <= private.arena_today() OR coalesce((
        SELECT (SELECT count(*) FROM private.arena_checkins k
                WHERE k.challenge_id = before.id AND k.user_id = p_user AND k.is_complete)
               >= (before.duration_days * 7 + 9) / 10
        FROM private.arena_challenges before
        WHERE before.series_id = c.series_id AND before.review = 'APPROVED' AND before.series_step < c.series_step
        ORDER BY before.series_step DESC LIMIT 1), TRUE)
    FROM private.arena_challenges c WHERE c.id = p_challenge
$$;

-- 3. API ------------------------------------------------------------------------
-- The owner's challenge is published at once. Anyone else sends a proposal, one at a time.
DROP FUNCTION IF EXISTS public.arena_create(TEXT, TEXT, TEXT, DATE, INTEGER, JSONB, BOOLEAN);
CREATE OR REPLACE FUNCTION public.arena_create(
    p_title TEXT, p_icon TEXT, p_color TEXT, p_start DATE, p_days INTEGER, p_tasks JSONB, p_share BOOLEAN,
    p_worship BOOLEAN DEFAULT FALSE
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    new_id UUID;
    today DATE := private.arena_today();
    worship BOOLEAN := coalesce(p_worship, FALSE);
BEGIN
    PERFORM private.arena_require_member();
    PERFORM 1 FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    IF p_color IS NULL OR p_color NOT IN ('sun', 'coral', 'mint', 'sky', 'violet') THEN
        RAISE EXCEPTION 'BAD_COLOR';
    END IF;
    IF p_start IS NULL OR p_start < today OR p_start > today + 30 THEN RAISE EXCEPTION 'BAD_START'; END IF;
    IF NOT private.is_owner() THEN
        IF EXISTS (SELECT 1 FROM private.arena_challenges WHERE created_by = auth.uid() AND review = 'PENDING') THEN
            RAISE EXCEPTION 'HAS_PENDING';
        END IF;
        DELETE FROM private.arena_challenges WHERE created_by = auth.uid() AND review = 'REJECTED';
    END IF;

    INSERT INTO private.arena_challenges (created_by, title, icon, color, start_date, duration_days, tasks, review, is_worship)
    VALUES (auth.uid(), private.arena_clean(p_title, 60), private.arena_clean(p_icon, 8), p_color,
            p_start, p_days, private.arena_clean_tasks(p_days, p_tasks),
            CASE WHEN private.is_owner() THEN 'APPROVED' ELSE 'PENDING' END, worship)
    RETURNING id INTO new_id;
    -- A proposal has nobody in it. The owner is entered only when there is room, so posting never fails.
    IF private.is_owner() AND private.arena_has_room(auth.uid(), new_id) THEN
        INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
        VALUES (new_id, auth.uid(), coalesce(p_share, FALSE) AND NOT worship, today);
    END IF;
    RETURN new_id;
END $$;

-- Owner only: steps that follow each other with no gap. p_steps is [{days, tasks}].
CREATE OR REPLACE FUNCTION public.arena_create_series(
    p_title TEXT, p_icon TEXT, p_start DATE, p_worship BOOLEAN, p_steps JSONB
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    new_id UUID;
    today DATE := private.arena_today();
    next_start DATE := p_start;
    step JSONB;
    n INTEGER := 0;
    days INTEGER;
BEGIN
    PERFORM private.arena_require_member();
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF p_start IS NULL OR p_start < today OR p_start > today + 30 THEN RAISE EXCEPTION 'BAD_START'; END IF;
    IF p_steps IS NULL OR jsonb_typeof(p_steps) <> 'array' THEN RAISE EXCEPTION 'BAD_STEPS'; END IF;
    IF jsonb_array_length(p_steps) NOT BETWEEN 2 AND 5 THEN RAISE EXCEPTION 'BAD_STEPS'; END IF;
    INSERT INTO private.arena_series (title) VALUES (private.arena_clean(p_title, 40)) RETURNING id INTO new_id;
    FOR step IN SELECT value FROM jsonb_array_elements(p_steps) LOOP
        n := n + 1;
        IF jsonb_typeof(step -> 'days') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'BAD_DURATION'; END IF;
        days := (step ->> 'days')::numeric::integer;
        INSERT INTO private.arena_challenges
            (created_by, title, icon, color, start_date, duration_days, tasks, review, is_worship, series_id, series_step)
        VALUES (auth.uid(), private.arena_clean(p_title, 40) || '، المحطة ' || n, private.arena_clean(p_icon, 8), 'sun',
                next_start, days, private.arena_clean_tasks(days, step -> 'tasks'), 'APPROVED',
                coalesce(p_worship, FALSE), new_id, n);
        next_start := next_start + days;
    END LOOP;
    RETURN new_id;
END $$;

-- Owner only. A waiting proposal can change fully. A published challenge keeps its length, its number of
-- tasks and its privacy, because people are already in it; its words can change, and its first day too until it starts.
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
        SELECT jsonb_agg(jsonb_build_object('id', 't' || n, 'title', private.arena_clean(t #>> '{}', 80)) ORDER BY n)
        INTO new_tasks FROM jsonb_array_elements(p_tasks) WITH ORDINALITY AS items(t, n);
    END IF;
    UPDATE private.arena_challenges SET
        title = private.arena_clean(p_title, 60), icon = private.arena_clean(p_icon, 8),
        start_date = p_start, duration_days = p_days, tasks = new_tasks, is_worship = coalesce(p_worship, FALSE)
    WHERE id = p_challenge;
END $$;

-- Owner only: publishes or refuses a proposal. A late approval starts the challenge today,
-- so nobody begins with missed days. The author is entered when they have room for it.
CREATE OR REPLACE FUNCTION public.arena_review(p_challenge UUID, p_approve BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    today DATE := private.arena_today();
    author UUID;
BEGIN
    IF NOT private.is_owner() OR p_approve IS NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    -- Same order of locks as arena_join: the person first, then the challenge.
    SELECT m.user_id INTO author FROM private.arena_members m
    WHERE m.blocked_at IS NULL AND m.user_id = (SELECT created_by FROM private.arena_challenges WHERE id = p_challenge)
    FOR UPDATE;
    UPDATE private.arena_challenges SET
        review = CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,
        start_date = greatest(start_date, today)
    WHERE id = p_challenge AND review = 'PENDING';
    IF NOT FOUND THEN RAISE EXCEPTION 'ALREADY_REVIEWED'; END IF;
    IF p_approve AND author IS NOT NULL AND private.arena_has_room(author, p_challenge) THEN
        INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
        VALUES (p_challenge, author, FALSE, today);
    END IF;
END $$;

-- Joins a published challenge, rejoins it, or changes what you share in it.
CREATE OR REPLACE FUNCTION public.arena_join(p_challenge UUID, p_share BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    ch private.arena_challenges;
BEGIN
    PERFORM private.arena_require_member();
    -- The row lock makes a person's simultaneous joins queue up, so the limit holds.
    PERFORM 1 FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge AND review = 'APPROVED' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF ch.start_date + ch.duration_days <= private.arena_today() THEN RAISE EXCEPTION 'CHALLENGE_ENDED'; END IF;
    IF NOT EXISTS (SELECT 1 FROM private.arena_participants
                   WHERE challenge_id = p_challenge AND user_id = auth.uid() AND left_at IS NULL) THEN
        IF NOT private.arena_step_open(auth.uid(), p_challenge) THEN RAISE EXCEPTION 'STEP_LOCKED'; END IF;
        IF NOT private.arena_has_room(auth.uid(), p_challenge) THEN RAISE EXCEPTION 'TIER_FULL'; END IF;
        IF (SELECT count(*) FROM private.arena_participants
            WHERE challenge_id = p_challenge AND left_at IS NULL) >= 300 THEN
            RAISE EXCEPTION 'CHALLENGE_FULL';
        END IF;
    END IF;
    INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
    VALUES (p_challenge, auth.uid(), coalesce(p_share, FALSE) AND NOT ch.is_worship, private.arena_today())
    ON CONFLICT (challenge_id, user_id)
    DO UPDATE SET share_details = EXCLUDED.share_details, left_at = NULL;
END $$;

-- One cheer per person per day, between people in the same challenge. None in worship, where nobody sees anybody.
CREATE OR REPLACE FUNCTION public.arena_cheer(p_challenge UUID, p_to UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    IF p_to = auth.uid() OR (
        SELECT count(*) FROM private.arena_participants p
        JOIN private.arena_challenges c ON c.id = p.challenge_id AND NOT c.is_worship
        WHERE p.challenge_id = p_challenge AND p.user_id IN (auth.uid(), p_to) AND p.left_at IS NULL) <> 2 THEN
        RAISE EXCEPTION 'NOT_ALLOWED';
    END IF;
    INSERT INTO private.arena_cheers (challenge_id, from_user, to_user, day)
    VALUES (p_challenge, auth.uid(), p_to, private.arena_today()) ON CONFLICT DO NOTHING;
END $$;

-- Remembers the day the caller last opened the arena.
CREATE OR REPLACE FUNCTION public.arena_seen() RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
    UPDATE private.arena_members SET last_seen = private.arena_today()
    WHERE user_id = auth.uid() AND blocked_at IS NULL AND last_seen IS DISTINCT FROM private.arena_today()
$$;

-- Owner only. p_rules is {"SHORT": {"slots": 1, "tasks": 3}, "MEDIUM": ..., "LONG": ...}.
CREATE OR REPLACE FUNCTION public.arena_set_rules(p_rules JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF (SELECT count(*) FROM private.arena_rules r
        WHERE (p_rules -> r.tier ->> 'slots') ~ '^[1-5]$' AND (p_rules -> r.tier ->> 'tasks') ~ '^[1-5]$') <> 3 THEN
        RAISE EXCEPTION 'BAD_RULES';
    END IF;
    UPDATE private.arena_rules r SET
        slots = (p_rules -> r.tier ->> 'slots')::integer, tasks = (p_rules -> r.tier ->> 'tasks')::integer;
END $$;

-- Owner only: lets a removed person back in.
CREATE OR REPLACE FUNCTION public.arena_unblock(p_user UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    UPDATE private.arena_members SET blocked_at = NULL WHERE user_id = p_user;
END $$;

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
                SELECT jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.display_name, 'avatar', m.avatar)
                                 ORDER BY m.display_name, m.user_id)
                FROM private.arena_members m WHERE m.blocked_at IS NOT NULL), '[]'::jsonb)
        ));
END $$;

-- Same as before, plus the rules, the series and the number of people in each challenge. In an act of
-- worship the caller receives their own row and that number, and nothing about anyone else.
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
        'people', CASE WHEN private.arena_is_member() THEN (
            SELECT jsonb_object_agg(m.user_id, jsonb_build_object('name', m.display_name, 'avatar', m.avatar))
            FROM private.arena_members m WHERE m.blocked_at IS NULL) ELSE '{}'::jsonb END,
        'challenges', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', c.id, 'title', c.title, 'icon', c.icon, 'color', c.color, 'createdBy', c.created_by,
                'status', c.review, 'isWorship', c.is_worship, 'seriesId', c.series_id, 'step', c.series_step,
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

-- 4. Visitors without an account can call nothing; signed-in accounts only the API above.
DO $$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS signature, n.nspname AS schema_name
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'arena\_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.signature);
        IF fn.schema_name = 'public' THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.signature);
        END IF;
    END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected result: zero rows. Any function listed here is open to visitors without an account.
SELECT p.oid::regprocedure AS still_open_to_visitors
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'arena\_%'
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
