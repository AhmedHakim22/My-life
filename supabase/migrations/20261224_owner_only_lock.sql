-- ============================================================
-- MASAAR: lock the database to its single owner.
--
-- BEFORE RUNNING: create your account in Supabase:
--   Authentication > Users > Add user  (tick "Auto Confirm User")
-- The script stops, and changes nothing, unless exactly one account exists.
--
-- It deletes no rows. Safe to run more than once.
-- ============================================================
BEGIN;

-- 1. Record the owner outside the API-exposed schema.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE TABLE IF NOT EXISTS private.app_owner (
    only_row BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_row),
    user_id UUID NOT NULL REFERENCES auth.users(id)
);
REVOKE ALL ON private.app_owner FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    accounts INTEGER;
BEGIN
    IF EXISTS (SELECT 1 FROM private.app_owner) THEN
        RETURN; -- Owner already recorded: a later account can never replace it.
    END IF;
    SELECT count(*) INTO accounts FROM auth.users;
    IF accounts <> 1 THEN
        RAISE EXCEPTION 'Expected exactly 1 account in Authentication > Users, found %. Nothing was changed.', accounts;
    END IF;
    INSERT INTO private.app_owner (user_id) SELECT id FROM auth.users;
END $$;

CREATE OR REPLACE FUNCTION private.is_owner() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM private.app_owner WHERE user_id = auth.uid()) $$;
REVOKE ALL ON FUNCTION private.is_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_owner() TO authenticated;

-- 2. Columns the app uses that the cloud never had. Without them, sync dropped goal
--    parents, plan ids, book categories and lecture progress.
ALTER TABLE IF EXISTS public.goals
    ADD COLUMN IF NOT EXISTS parent_goal_id TEXT,
    ADD COLUMN IF NOT EXISTS plan_id TEXT,
    ADD COLUMN IF NOT EXISTS ref_id TEXT,
    ADD COLUMN IF NOT EXISTS previous_goal_id TEXT,
    ADD COLUMN IF NOT EXISTS life_area TEXT,
    ADD COLUMN IF NOT EXISTS blessed_intention_suggestion TEXT,
    ADD COLUMN IF NOT EXISTS success_criteria TEXT,
    ADD COLUMN IF NOT EXISTS action_templates JSONB,
    ADD COLUMN IF NOT EXISTS related_existing2027_goal_ids JSONB,
    ADD COLUMN IF NOT EXISTS bridge2026 BOOLEAN,
    ADD COLUMN IF NOT EXISTS start_date DATE,
    ADD COLUMN IF NOT EXISTS priority TEXT,
    ADD COLUMN IF NOT EXISTS metadata JSONB;
ALTER TABLE IF EXISTS public.tasks
    ADD COLUMN IF NOT EXISTS plan_id TEXT,
    ADD COLUMN IF NOT EXISTS ref_id TEXT;
ALTER TABLE IF EXISTS public.learning_resources
    ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE IF EXISTS public.book_details
    ADD COLUMN IF NOT EXISTS category_id TEXT,
    ADD COLUMN IF NOT EXISTS subcategory TEXT,
    ADD COLUMN IF NOT EXISTS level TEXT,
    ADD COLUMN IF NOT EXISTS priority TEXT,
    ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE IF EXISTS public.skills
    ADD COLUMN IF NOT EXISTS parent_skill_id TEXT,
    ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE IF EXISTS public.study_sessions
    ADD COLUMN IF NOT EXISTS lecture_number INTEGER,
    ADD COLUMN IF NOT EXISTS material_ready BOOLEAN,
    ADD COLUMN IF NOT EXISTS study_done BOOLEAN,
    ADD COLUMN IF NOT EXISTS revise_done BOOLEAN,
    ADD COLUMN IF NOT EXISTS solve_done BOOLEAN,
    ADD COLUMN IF NOT EXISTS priority TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE IF EXISTS public.worship_logs
    ADD COLUMN IF NOT EXISTS in_mosque BOOLEAN;

-- 3. For every MASAAR table: drop all old policies, then allow the owner only.
DO $$
DECLARE
    tbl TEXT;
    pol RECORD;
    masaar_tables TEXT[] := ARRAY[
        'domains', 'goals', 'goal_milestones', 'goal_links', 'categories', 'skills',
        'learning_resources', 'book_details', 'reading_sessions', 'course_details',
        'course_modules', 'course_lessons', 'skill_resources', 'skill_evidence',
        'university_subjects', 'study_sessions', 'timetable_slots', 'academic_quizzes',
        'academic_assignments', 'student_activities', 'tasks', 'task_postponements',
        'habits', 'habit_logs', 'xp_transactions', 'journal_entries', 'intentions',
        'goal_intentions', 'worship_logs', 'quran_logs', 'qiyam_sessions', 'movement_logs',
        'workout_logs', 'availability_rules', 'schedule_blocks', 'schedule_plans',
        'weekly_items', 'challenges', 'challenge_logs', 'tombstones', 'xp_reset_events'
    ];
BEGIN
    FOREACH tbl IN ARRAY masaar_tables LOOP
        CONTINUE WHEN to_regclass(format('public.%I', tbl)) IS NULL;

        EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ', tbl);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
        FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl LOOP
            EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, tbl);
        END LOOP;
        EXECUTE format(
            'CREATE POLICY "Owner only" ON public.%I FOR ALL TO authenticated USING ((SELECT private.is_owner())) WITH CHECK ((SELECT private.is_owner()))',
            tbl);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', tbl);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', tbl);

        IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime' AND NOT puballtables)
           AND NOT EXISTS (
               SELECT 1 FROM pg_publication_tables
               WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
           ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        END IF;
    END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Expected result: zero rows. Any table listed here is still open to visitors.
SELECT c.relname AS still_open_to_visitors
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm')
  AND has_table_privilege('anon', c.oid, 'SELECT')
  AND NOT (c.relrowsecurity AND NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = c.relname
        AND ('anon' = ANY (p.roles) OR 'public' = ANY (p.roles))));
