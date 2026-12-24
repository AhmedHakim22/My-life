-- ============================================================
-- MASAAR: the challenge arena. Friends enter with one link, see every open challenge,
-- and join the ones they like.
--
-- Run AFTER 20261224_owner_only_lock.sql. It stops, and changes nothing, if the lock is missing.
--
-- The tables live in the private schema, which the API does not expose. People reach them
-- only through the functions below, and each function checks who is asking. No function reads
-- or writes any personal MASAAR table. Safe to run more than once.
-- ============================================================
BEGIN;

DO $$
BEGIN
    IF to_regprocedure('private.is_owner()') IS NULL THEN
        RAISE EXCEPTION 'Run 20261224_owner_only_lock.sql first. Nothing was changed.';
    END IF;
END $$;

-- 1. Tables -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.arena_settings (
    only_row BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_row),
    entry_code TEXT NOT NULL DEFAULT left(replace(gen_random_uuid()::text, '-', ''), 12)
);
INSERT INTO private.arena_settings DEFAULT VALUES ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS private.arena_members (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    blocked_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS private.arena_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    start_date DATE NOT NULL,
    duration_days INTEGER NOT NULL,
    tasks JSONB NOT NULL, -- [{id, title}]
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- left_at keeps the original joined_on, so leaving and rejoining cannot erase missed days.
CREATE TABLE IF NOT EXISTS private.arena_participants (
    challenge_id UUID NOT NULL REFERENCES private.arena_challenges(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    share_details BOOLEAN NOT NULL DEFAULT FALSE,
    joined_on DATE NOT NULL,
    left_at TIMESTAMPTZ,
    PRIMARY KEY (challenge_id, user_id)
);
CREATE TABLE IF NOT EXISTS private.arena_checkins (
    challenge_id UUID NOT NULL,
    user_id UUID NOT NULL,
    day DATE NOT NULL,
    done_task_ids TEXT[] NOT NULL DEFAULT '{}',
    is_complete BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (challenge_id, user_id, day),
    FOREIGN KEY (challenge_id, user_id)
        REFERENCES private.arena_participants(challenge_id, user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS private.arena_cheers (
    challenge_id UUID NOT NULL REFERENCES private.arena_challenges(id) ON DELETE CASCADE,
    from_user UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    to_user UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    day DATE NOT NULL,
    PRIMARY KEY (challenge_id, from_user, to_user, day)
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['arena_settings', 'arena_members', 'arena_challenges',
                               'arena_participants', 'arena_checkins', 'arena_cheers'] LOOP
        EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC, anon, authenticated', tbl);
    END LOOP;
END $$;

-- 2. Internal helpers (not callable through the API) ---------------------------
CREATE OR REPLACE FUNCTION private.arena_today() RETURNS DATE
LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT (now() AT TIME ZONE 'Africa/Cairo')::date $$;

-- A day can be edited until it ends, plus a grace period until noon the next day (Cairo time).
CREATE OR REPLACE FUNCTION private.arena_day_open(p_day DATE, p_at TIMESTAMPTZ) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
    SELECT p_day = (p_at AT TIME ZONE 'Africa/Cairo')::date
        OR (p_day = (p_at AT TIME ZONE 'Africa/Cairo')::date - 1
            AND (p_at AT TIME ZONE 'Africa/Cairo')::time < TIME '12:00')
$$;

CREATE OR REPLACE FUNCTION private.arena_clean(p_text TEXT, p_max INTEGER) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
DECLARE
    cleaned TEXT := btrim(coalesce(p_text, ''));
BEGIN
    IF cleaned = '' THEN RAISE EXCEPTION 'TEXT_REQUIRED'; END IF;
    IF char_length(cleaned) > p_max THEN RAISE EXCEPTION 'TEXT_TOO_LONG'; END IF;
    RETURN cleaned;
END $$;

CREATE OR REPLACE FUNCTION private.arena_is_member() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM private.arena_members WHERE user_id = auth.uid() AND blocked_at IS NULL)
$$;

CREATE OR REPLACE FUNCTION private.arena_require_member() RETURNS VOID
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
BEGIN
    IF NOT private.arena_is_member() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
END $$;

-- 3. API ------------------------------------------------------------------------
-- Lets the personal app refuse accounts that belong to friends.
CREATE OR REPLACE FUNCTION public.masaar_is_owner() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT private.is_owner() $$;

-- Enters the arena, or updates your name and picture. The entry code is needed once;
-- the owner never needs it. A stranger who signs up without the link can do nothing.
CREATE OR REPLACE FUNCTION public.arena_enter(p_code TEXT, p_name TEXT, p_avatar TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    me private.arena_members;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    SELECT * INTO me FROM private.arena_members WHERE user_id = auth.uid();
    IF me.blocked_at IS NOT NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    IF me.user_id IS NULL AND NOT private.is_owner() THEN
        -- The row lock makes simultaneous entries queue up, so the limit holds.
        PERFORM 1 FROM private.arena_settings
        WHERE entry_code = lower(btrim(coalesce(p_code, ''))) FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'BAD_CODE'; END IF;
        IF (SELECT count(*) FROM private.arena_members) >= 300 THEN RAISE EXCEPTION 'ARENA_FULL'; END IF;
    END IF;
    INSERT INTO private.arena_members (user_id, display_name, avatar)
    VALUES (auth.uid(), private.arena_clean(p_name, 24), private.arena_clean(p_avatar, 8))
    ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name, avatar = EXCLUDED.avatar;
END $$;

-- Owner only: removes a person from the arena and keeps that account out.
CREATE OR REPLACE FUNCTION public.arena_block(p_user UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() OR p_user = auth.uid() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    UPDATE private.arena_members SET blocked_at = now() WHERE user_id = p_user;
END $$;

-- Owner only: replaces the entry link. People already inside stay inside.
CREATE OR REPLACE FUNCTION public.arena_new_code() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_owner() THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    UPDATE private.arena_settings SET entry_code = left(replace(gen_random_uuid()::text, '-', ''), 12)
    WHERE only_row;
END $$;

CREATE OR REPLACE FUNCTION public.arena_create(
    p_title TEXT, p_icon TEXT, p_color TEXT, p_start DATE, p_days INTEGER, p_tasks JSONB, p_share BOOLEAN
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    new_id UUID;
    today DATE := private.arena_today();
    clean_tasks JSONB;
BEGIN
    PERFORM private.arena_require_member();
    PERFORM 1 FROM private.arena_members WHERE user_id = auth.uid() FOR UPDATE;
    IF p_color IS NULL OR p_color NOT IN ('sun', 'coral', 'mint', 'sky', 'violet') THEN
        RAISE EXCEPTION 'BAD_COLOR';
    END IF;
    IF p_start IS NULL OR p_start < today OR p_start > today + 30 THEN RAISE EXCEPTION 'BAD_START'; END IF;
    IF p_days IS NULL OR p_days < 3 OR p_days > 90 THEN RAISE EXCEPTION 'BAD_DURATION'; END IF;
    IF p_tasks IS NULL OR jsonb_typeof(p_tasks) <> 'array' THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    IF jsonb_array_length(p_tasks) NOT BETWEEN 1 AND 7 THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    IF NOT private.is_owner() AND (
        SELECT count(*) FROM private.arena_challenges
        WHERE created_by = auth.uid() AND start_date + duration_days > today) >= 3 THEN
        RAISE EXCEPTION 'TOO_MANY_CHALLENGES';
    END IF;

    SELECT jsonb_agg(jsonb_build_object('id', 't' || n, 'title', private.arena_clean(t #>> '{}', 80)) ORDER BY n)
    INTO clean_tasks
    FROM jsonb_array_elements(p_tasks) WITH ORDINALITY AS items(t, n);

    INSERT INTO private.arena_challenges (created_by, title, icon, color, start_date, duration_days, tasks)
    VALUES (auth.uid(), private.arena_clean(p_title, 60), private.arena_clean(p_icon, 8), p_color,
            p_start, p_days, clean_tasks)
    RETURNING id INTO new_id;
    INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
    VALUES (new_id, auth.uid(), coalesce(p_share, FALSE), today);
    RETURN new_id;
END $$;

-- Joins a challenge, rejoins it, or changes what you share in it.
CREATE OR REPLACE FUNCTION public.arena_join(p_challenge UUID, p_share BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    ch private.arena_challenges;
BEGIN
    PERFORM private.arena_require_member();
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF ch.start_date + ch.duration_days <= private.arena_today() THEN RAISE EXCEPTION 'CHALLENGE_ENDED'; END IF;
    IF (SELECT count(*) FROM private.arena_participants
        WHERE challenge_id = p_challenge AND left_at IS NULL AND user_id <> auth.uid()) >= 50 THEN
        RAISE EXCEPTION 'CHALLENGE_FULL';
    END IF;
    INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
    VALUES (p_challenge, auth.uid(), coalesce(p_share, FALSE), private.arena_today())
    ON CONFLICT (challenge_id, user_id)
    DO UPDATE SET share_details = EXCLUDED.share_details, left_at = NULL;
END $$;

CREATE OR REPLACE FUNCTION public.arena_leave(p_challenge UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    UPDATE private.arena_participants SET left_at = now()
    WHERE challenge_id = p_challenge AND user_id = auth.uid() AND left_at IS NULL;
END $$;

-- The person who posted a challenge, or the owner, can delete it.
CREATE OR REPLACE FUNCTION public.arena_delete(p_challenge UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    DELETE FROM private.arena_challenges
    WHERE id = p_challenge AND (created_by = auth.uid() OR private.is_owner());
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.arena_check(
    p_challenge UUID, p_day DATE, p_task TEXT, p_done BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    ch private.arena_challenges;
    task_ids TEXT[];
BEGIN
    PERFORM private.arena_require_member();
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    SELECT array_agg(t ->> 'id') INTO task_ids FROM jsonb_array_elements(ch.tasks) AS t;

    IF p_day IS NULL OR NOT private.arena_day_open(p_day, now()) THEN RAISE EXCEPTION 'DAY_CLOSED'; END IF;
    IF p_day < ch.start_date OR p_day >= ch.start_date + ch.duration_days THEN
        RAISE EXCEPTION 'DAY_OUTSIDE_CHALLENGE';
    END IF;
    IF p_task IS NULL OR p_done IS NULL OR NOT p_task = ANY (task_ids) THEN RAISE EXCEPTION 'BAD_TASKS'; END IF;
    IF NOT EXISTS (SELECT 1 FROM private.arena_participants
                   WHERE challenge_id = p_challenge AND user_id = auth.uid()
                     AND left_at IS NULL AND joined_on <= p_day) THEN
        RAISE EXCEPTION 'NOT_PARTICIPANT';
    END IF;

    INSERT INTO private.arena_checkins (challenge_id, user_id, day)
    VALUES (p_challenge, auth.uid(), p_day) ON CONFLICT DO NOTHING;
    -- One statement on a locked row, so two quick taps cannot lose each other.
    UPDATE private.arena_checkins SET
        done_task_ids = CASE WHEN p_done THEN array_append(array_remove(done_task_ids, p_task), p_task)
                             ELSE array_remove(done_task_ids, p_task) END,
        is_complete = CASE WHEN p_done THEN array_append(done_task_ids, p_task) @> task_ids ELSE FALSE END,
        updated_at = now()
    WHERE challenge_id = p_challenge AND user_id = auth.uid() AND day = p_day;
END $$;

-- One cheer per person per day, between people in the same challenge.
CREATE OR REPLACE FUNCTION public.arena_cheer(p_challenge UUID, p_to UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    IF p_to = auth.uid() OR (
        SELECT count(*) FROM private.arena_participants
        WHERE challenge_id = p_challenge AND user_id IN (auth.uid(), p_to) AND left_at IS NULL) <> 2 THEN
        RAISE EXCEPTION 'NOT_ALLOWED';
    END IF;
    INSERT INTO private.arena_cheers (challenge_id, from_user, to_user, day)
    VALUES (p_challenge, auth.uid(), p_to, private.arena_today()) ON CONFLICT DO NOTHING;
END $$;

-- Everything the caller may see, in one read. Other people's rows carry finished days only;
-- which tasks they did is included only if they chose to share it. Finished challenges are
-- returned only to the people who were in them.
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
        'people', CASE WHEN private.arena_is_member() THEN (
            SELECT jsonb_object_agg(m.user_id, jsonb_build_object('name', m.display_name, 'avatar', m.avatar))
            FROM private.arena_members m WHERE m.blocked_at IS NULL) ELSE '{}'::jsonb END,
        'challenges', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', c.id, 'title', c.title, 'icon', c.icon, 'color', c.color, 'createdBy', c.created_by,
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
                    WHERE p.challenge_id = c.id AND p.left_at IS NULL), '[]'::jsonb),
                'cheersToday', coalesce((
                    SELECT jsonb_agg(jsonb_build_object('from', h.from_user, 'to', h.to_user))
                    FROM private.arena_cheers h
                    WHERE h.challenge_id = c.id AND h.day = private.arena_today()), '[]'::jsonb)
            ) ORDER BY c.start_date DESC, c.created_at DESC)
            FROM private.arena_challenges c
            WHERE c.start_date + c.duration_days >= private.arena_today()
               OR EXISTS (SELECT 1 FROM private.arena_participants mine
                          WHERE mine.challenge_id = c.id AND mine.user_id = auth.uid() AND mine.left_at IS NULL)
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
        WHERE n.nspname IN ('public', 'private') AND (p.proname LIKE 'arena\_%' OR p.proname = 'masaar_is_owner')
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
WHERE n.nspname IN ('public', 'private')
  AND (p.proname LIKE 'arena\_%' OR p.proname = 'masaar_is_owner')
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
