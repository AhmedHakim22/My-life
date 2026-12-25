-- =============================================================================
-- MASAAR arena: a frame around each character that grows with finished days, and
-- a weekly ranking of everyone. Neither one counts worship.
--
-- Run AFTER 20261230_arena_friends.sql. It removes no rows. Safe to run more than once.
-- =============================================================================
BEGIN;

DO $$
BEGIN
    IF to_regclass('private.arena_friends') IS NULL THEN
        RAISE EXCEPTION 'Run 20261230_arena_friends.sql first. Nothing was changed.';
    END IF;
END $$;

-- 1. The one place that knows the points rule ----------------------------------
-- Everyone when p_user is null, all days when p_from is null.
CREATE OR REPLACE FUNCTION private.arena_points_since(p_user UUID, p_from DATE, p_worship BOOLEAN)
RETURNS TABLE (user_id UUID, points INTEGER)
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH counted AS MATERIALIZED (
        SELECT c.id, private.arena_counted(c.tasks) AS ids,
            (SELECT jsonb_object_agg(x ->> 'id', x ->> 'title') FROM jsonb_array_elements(c.tasks) x) AS titles
        FROM private.arena_challenges c
        WHERE (p_worship OR NOT c.is_worship) AND (p_from IS NULL OR c.start_date + c.duration_days > p_from)
    ), daily AS (
        SELECT k.user_id, k.day, k.challenge_id, c.titles,
            ARRAY(SELECT id FROM unnest(k.done_task_ids) id WHERE id = ANY (c.ids)) AS done_task_ids,
            CASE WHEN k.is_complete THEN 20 ELSE 0 END
            + CASE WHEN k.is_complete
                AND EXISTS (SELECT 1 FROM private.arena_checkins e
                            WHERE e.challenge_id = k.challenge_id AND e.user_id = k.user_id
                              AND e.is_complete AND e.day = k.day - 2)
                AND NOT EXISTS (SELECT 1 FROM private.arena_checkins y
                                WHERE y.challenge_id = k.challenge_id AND y.user_id = k.user_id
                                  AND y.is_complete AND y.day = k.day - 1)
              THEN 15 ELSE 0 END AS bonus
        FROM private.arena_checkins k
        JOIN counted c ON c.id = k.challenge_id
        WHERE (p_user IS NULL OR k.user_id = p_user) AND (p_from IS NULL OR k.day >= p_from)
    ), best AS (
        SELECT *, row_number() OVER (
            PARTITION BY daily.user_id, daily.day ORDER BY cardinality(done_task_ids) * 10 + bonus DESC, challenge_id) AS place
        FROM daily
    ), tasks AS (
        SELECT DISTINCT b.user_id, b.day, b.titles ->> done.id AS title
        FROM best b CROSS JOIN LATERAL unnest(b.done_task_ids) AS done(id)
        WHERE b.place <= 3
    ), earned AS (
        SELECT b.user_id, b.bonus AS points FROM best b WHERE b.place <= 3
        UNION ALL
        SELECT t.user_id, 10 FROM tasks t
        UNION ALL
        SELECT o.user_id, 10 FROM private.arena_own_tasks o
        WHERE o.done AND NOT o.alone AND (p_user IS NULL OR o.user_id = p_user) AND (p_from IS NULL OR o.day >= p_from)
    )
    SELECT e.user_id, sum(e.points)::integer FROM earned e GROUP BY e.user_id
$$;

CREATE OR REPLACE FUNCTION private.arena_points(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT coalesce((SELECT s.points FROM private.arena_points_since(p_user, NULL, TRUE) s), 0)
$$;

-- 2. Weeks start on Saturday, as in the app -------------------------------------
CREATE OR REPLACE FUNCTION private.arena_week_start() RETURNS DATE
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT private.arena_today() - ((extract(dow FROM private.arena_today())::integer + 1) % 7)
$$;

-- 3. Days on which a person finished a challenge, for the frame. Never taken back.
CREATE OR REPLACE FUNCTION private.arena_finished_days() RETURNS TABLE (user_id UUID, days INTEGER)
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT k.user_id, count(DISTINCT k.day)::integer
    FROM private.arena_checkins k JOIN private.arena_challenges c ON c.id = k.challenge_id
    WHERE k.is_complete AND NOT c.is_worship
    GROUP BY k.user_id
$$;

-- 4. Same as before, with both numbers next to each name ------------------------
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
            SELECT jsonb_object_agg(m.user_id, jsonb_build_object('name', m.display_name, 'avatar', m.avatar,
                'days', coalesce(d.days, 0), 'week', coalesce(w.points, 0)))
            FROM private.arena_members m
            LEFT JOIN private.arena_finished_days() d ON d.user_id = m.user_id
            LEFT JOIN private.arena_points_since(NULL, private.arena_week_start(), FALSE) w ON w.user_id = m.user_id
            WHERE m.blocked_at IS NULL) ELSE '{}'::jsonb END,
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

-- 5. Permissions ---------------------------------------------------------------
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
