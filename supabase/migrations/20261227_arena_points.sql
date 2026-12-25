-- ============================================================
-- MASAAR arena: points, and up to 3 private tasks a day.
--
-- Run AFTER 20261226_arena_approval.sql. It removes no rows. Safe to run more than once.
-- ============================================================
BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.arena_review(uuid, boolean)') IS NULL THEN
        RAISE EXCEPTION 'Run 20261226_arena_approval.sql first. Nothing was changed.';
    END IF;
END $$;

-- Private tasks. Only their author ever receives them.
CREATE TABLE IF NOT EXISTS private.arena_own_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES private.arena_members(user_id) ON DELETE CASCADE,
    day DATE NOT NULL,
    title TEXT NOT NULL,
    done BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arena_own_tasks_user_day ON private.arena_own_tasks (user_id, day);
CREATE INDEX IF NOT EXISTS arena_checkins_user_day ON private.arena_checkins (user_id, day);
ALTER TABLE private.arena_own_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.arena_own_tasks FROM PUBLIC, anon, authenticated;

-- A published challenge that the owner deletes is hidden, not erased, so nobody loses points.
ALTER TABLE private.arena_challenges DROP CONSTRAINT IF EXISTS arena_challenges_review_check;
ALTER TABLE private.arena_challenges ADD CONSTRAINT arena_challenges_review_check
    CHECK (review IN ('PENDING', 'APPROVED', 'REJECTED', 'REMOVED'));

-- Points are counted from the ticks themselves, so the page cannot invent them:
-- 10 a task, 20 for finishing a challenge's day, 15 for coming back the day after a single missed one.
-- Only a person's best 3 challenges of each day count.
CREATE OR REPLACE FUNCTION private.arena_points(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH daily AS (
        SELECT k.day, cardinality(k.done_task_ids) * 10
            + CASE WHEN k.is_complete THEN 20 ELSE 0 END
            + CASE WHEN k.is_complete
                AND EXISTS (SELECT 1 FROM private.arena_checkins e
                            WHERE e.challenge_id = k.challenge_id AND e.user_id = p_user
                              AND e.is_complete AND e.day = k.day - 2)
                AND NOT EXISTS (SELECT 1 FROM private.arena_checkins y
                                WHERE y.challenge_id = k.challenge_id AND y.user_id = p_user
                                  AND y.is_complete AND y.day = k.day - 1)
              THEN 15 ELSE 0 END AS earned
        FROM private.arena_checkins k
        WHERE k.user_id = p_user
    ), best AS (
        SELECT earned, row_number() OVER (PARTITION BY day ORDER BY earned DESC) AS place FROM daily
    )
    SELECT (coalesce((SELECT sum(earned) FROM best WHERE place <= 3), 0)
        + 10 * (SELECT count(*) FROM private.arena_own_tasks WHERE user_id = p_user AND done))::integer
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
    INSERT INTO private.arena_own_tasks (user_id, day, title)
    VALUES (auth.uid(), private.arena_today(), private.arena_clean(p_title, 80));
END $$;

CREATE OR REPLACE FUNCTION public.arena_own_check(p_task UUID, p_done BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    UPDATE private.arena_own_tasks SET done = coalesce(p_done, FALSE)
    WHERE id = p_task AND user_id = auth.uid() AND day = private.arena_today();
    IF NOT FOUND THEN RAISE EXCEPTION 'DAY_CLOSED'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.arena_own_remove(p_task UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    DELETE FROM private.arena_own_tasks
    WHERE id = p_task AND user_id = auth.uid() AND day = private.arena_today();
END $$;

-- The owner can delete any challenge. Anyone else can only withdraw their own proposal.
CREATE OR REPLACE FUNCTION public.arena_delete(p_challenge UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    IF private.is_owner() THEN
        UPDATE private.arena_challenges SET review = 'REMOVED' WHERE id = p_challenge AND review = 'APPROVED';
        IF FOUND THEN RETURN; END IF;
    END IF;
    DELETE FROM private.arena_challenges
    WHERE id = p_challenge AND review IN ('PENDING', 'REJECTED') AND (private.is_owner() OR created_by = auth.uid());
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
END $$;

-- Same as before, but only for challenges that are published now.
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
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge AND review = 'APPROVED';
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

-- Same as before, plus the caller's points and private tasks.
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
        'people', CASE WHEN private.arena_is_member() THEN (
            SELECT jsonb_object_agg(m.user_id, jsonb_build_object('name', m.display_name, 'avatar', m.avatar))
            FROM private.arena_members m WHERE m.blocked_at IS NULL) ELSE '{}'::jsonb END,
        'challenges', CASE WHEN private.arena_is_member() THEN coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', c.id, 'title', c.title, 'icon', c.icon, 'color', c.color, 'createdBy', c.created_by,
                'status', c.review,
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
            WHERE (c.review = 'APPROVED' AND (
                       c.start_date + c.duration_days >= private.arena_today()
                       OR EXISTS (SELECT 1 FROM private.arena_participants mine
                                  WHERE mine.challenge_id = c.id AND mine.user_id = auth.uid() AND mine.left_at IS NULL)))
               OR (c.review IN ('PENDING', 'REJECTED') AND c.created_by = auth.uid())
               OR (c.review = 'PENDING' AND private.is_owner() AND NOT EXISTS (
                       SELECT 1 FROM private.arena_members author
                       WHERE author.user_id = c.created_by AND author.blocked_at IS NOT NULL))
        ), '[]'::jsonb) ELSE '[]'::jsonb END)
$$;

DO $$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS signature, n.nspname AS schema_name
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'private') AND (p.proname LIKE 'arena\_own\_%' OR p.proname = 'arena_points')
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
