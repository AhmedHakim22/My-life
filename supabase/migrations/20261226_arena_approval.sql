-- ============================================================
-- MASAAR arena: anyone can propose a challenge, and only the owner publishes it.
-- A challenge now holds up to 300 people.
--
-- Run AFTER 20261225_challenge_arena.sql. Challenges that already exist stay published.
-- Safe to run more than once.
-- ============================================================
BEGIN;

DO $$
BEGIN
    IF to_regprocedure('private.arena_require_member()') IS NULL THEN
        RAISE EXCEPTION 'Run 20261225_challenge_arena.sql first. Nothing was changed.';
    END IF;
END $$;

-- The first run marks existing challenges as approved. Later runs skip this line.
ALTER TABLE private.arena_challenges ADD COLUMN IF NOT EXISTS review TEXT NOT NULL DEFAULT 'APPROVED'
    CHECK (review IN ('PENDING', 'APPROVED', 'REJECTED'));
ALTER TABLE private.arena_challenges ALTER COLUMN review SET DEFAULT 'PENDING';

-- The owner's challenge is published at once. Anyone else sends a proposal, one at a time.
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
    IF NOT private.is_owner() THEN
        IF EXISTS (SELECT 1 FROM private.arena_challenges WHERE created_by = auth.uid() AND review = 'PENDING') THEN
            RAISE EXCEPTION 'HAS_PENDING';
        END IF;
        DELETE FROM private.arena_challenges WHERE created_by = auth.uid() AND review = 'REJECTED';
    END IF;

    SELECT jsonb_agg(jsonb_build_object('id', 't' || n, 'title', private.arena_clean(t #>> '{}', 80)) ORDER BY n)
    INTO clean_tasks
    FROM jsonb_array_elements(p_tasks) WITH ORDINALITY AS items(t, n);

    INSERT INTO private.arena_challenges (created_by, title, icon, color, start_date, duration_days, tasks, review)
    VALUES (auth.uid(), private.arena_clean(p_title, 60), private.arena_clean(p_icon, 8), p_color,
            p_start, p_days, clean_tasks, CASE WHEN private.is_owner() THEN 'APPROVED' ELSE 'PENDING' END)
    RETURNING id INTO new_id;
    -- A proposal has nobody in it. Its author joins when it is approved.
    IF private.is_owner() THEN
        INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
        VALUES (new_id, auth.uid(), coalesce(p_share, FALSE), today);
    END IF;
    RETURN new_id;
END $$;

-- Owner only: publishes or refuses a proposal. A late approval starts the challenge today,
-- so nobody begins with missed days.
CREATE OR REPLACE FUNCTION public.arena_review(p_challenge UUID, p_approve BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    today DATE := private.arena_today();
BEGIN
    IF NOT private.is_owner() OR p_approve IS NULL THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
    UPDATE private.arena_challenges SET
        review = CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,
        start_date = greatest(start_date, today)
    WHERE id = p_challenge AND review = 'PENDING';
    IF NOT FOUND THEN RAISE EXCEPTION 'ALREADY_REVIEWED'; END IF;
    IF p_approve THEN
        INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
        SELECT c.id, m.user_id, FALSE, today
        FROM private.arena_challenges c
        JOIN private.arena_members m ON m.user_id = c.created_by AND m.blocked_at IS NULL
        WHERE c.id = p_challenge;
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
    SELECT * INTO ch FROM private.arena_challenges WHERE id = p_challenge AND review = 'APPROVED' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF ch.start_date + ch.duration_days <= private.arena_today() THEN RAISE EXCEPTION 'CHALLENGE_ENDED'; END IF;
    IF (SELECT count(*) FROM private.arena_participants
        WHERE challenge_id = p_challenge AND left_at IS NULL AND user_id <> auth.uid()) >= 300 THEN
        RAISE EXCEPTION 'CHALLENGE_FULL';
    END IF;
    INSERT INTO private.arena_participants (challenge_id, user_id, share_details, joined_on)
    VALUES (p_challenge, auth.uid(), coalesce(p_share, FALSE), private.arena_today())
    ON CONFLICT (challenge_id, user_id)
    DO UPDATE SET share_details = EXCLUDED.share_details, left_at = NULL;
END $$;

-- The owner can delete any challenge. Anyone else can only withdraw their own proposal.
CREATE OR REPLACE FUNCTION public.arena_delete(p_challenge UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    PERFORM private.arena_require_member();
    DELETE FROM private.arena_challenges
    WHERE id = p_challenge AND (private.is_owner() OR (created_by = auth.uid() AND review <> 'APPROVED'));
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_ALLOWED'; END IF;
END $$;

-- Same as before, plus proposals: the author sees their own, and the owner sees the waiting ones.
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
               OR (c.review <> 'APPROVED' AND c.created_by = auth.uid())
               OR (c.review = 'PENDING' AND private.is_owner() AND NOT EXISTS (
                       SELECT 1 FROM private.arena_members author
                       WHERE author.user_id = c.created_by AND author.blocked_at IS NOT NULL))
        ), '[]'::jsonb) ELSE '[]'::jsonb END)
$$;

REVOKE ALL ON FUNCTION public.arena_review(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.arena_review(UUID, BOOLEAN) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected result: zero rows. Any function listed here is open to visitors without an account.
SELECT p.oid::regprocedure AS still_open_to_visitors
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private') AND p.proname LIKE 'arena\_%'
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
