# Changelog — Personal Life Coach OS

All notable changes to this project are documented in this file.

## [Unreleased] - 2026-12-24
### Added
- Challenge arena: anyone proposes a challenge and the owner publishes it; people enter with one link, see every open challenge and join any of them, up to 300 people each. Daily check-ins, a weekly ranking and one cheer per person per day. Available in MASAAR (Challenges) and on a separate page at `/arena/`.
- `20261225_challenge_arena.sql`, then `20261226_arena_approval.sql`. Both must run after the owner-only lock.
- The arena sign-up tells people to save their password, because it cannot be recovered, and lets them see it while typing.
- MASAAR itself opens only for the owner's account. Other accounts are sent to `/arena/`.

- Arena points (10 a task, 20 for a finished challenge day, 15 for coming back the day after a missed one) and up to 3 private tasks a day, counted by the server. Needs `20261227_arena_points.sql`, which must run before this version of the site goes live.

- The arena is now called مِرماح, with its own logo and home-screen icon, and 40 cartoon characters to pick from. No database change.

- Arena lengths: جولة (1-7 days), شوط (8-30) and رحلة (31-90), each with its own limit of challenges at once and tasks a day, plus 30-day stations in the longest one. Series of 2 to 5 challenges that follow each other. Worship challenges with no ranking. Ready challenges for each length. Needs `20261228_arena_lengths.sql`, which must run before this version of the site goes live.
- Owner pages in the arena: activity, people (search, remove, let back), rules, series, and editing a challenge.

- Arena: recovery code, two-step sign-up, kits of three challenges, ticks kept without a connection, the phone's back button, no phone numbers or links in names and challenges, removing someone with a reason, and a line that explains the name. Simpler wording everywhere. Needs `20261229_arena_recovery_kits.sql`, which has been run on the live database.
- مِرماح has its own site, `mirmah.vercel.app`, from a second Vercel project on the same code and database.
- Arena: a clear gap under every title, and long names shortened instead of cut with dots.
- The story and origin of the name مِرماح, for videos: `design/mermah/story/`.
- Security: protection headers on both sites, a limit on wrong recovery codes, easy passwords refused, a calm page when something breaks, no server messages shown to people, the development server closed to the network, updated build tools, and security tests. Needs `20270101_arena_recovery_limit.sql`, which must run after this version of the site is live.
- Copy and invite buttons copy straight away and never show the raw link.
- Suggestions in MASAAR follow the closest exam, with its time and hall. The Hijri date is above the Gregorian one, and a one-week study challenge is ready to post.
- A banner for morning, evening and Friday adhkar, and the Hijri date from دار الإفتاء. No database change.
- Frames from plain to legendary, a weekly ranking of everyone, and an invite link that copies on tap. `20261231_arena_commitment.sql` has been run on the live database.
- Routines in the arena, starting with «روتين 90» as one challenge: 5 counted tasks and 2 private ones, with credit to its creator.
- Badges no longer disappear after leaving a challenge, and 7 days in a row may cross challenges. Unearned ones show progress.
- A privacy page for مِرماح, and a simpler explanation of the three lengths.
- Arena: entry by a friend's link, 2 invitations each (the owner has no limit and can change the number), challenges that open when a friend joins, a secret vault with a PIN, a backup file, and a small library of Socratic prompts. Also two owner presets, «روتين 90» and «روتين 90، العبادة». Needs `20261230_arena_friends.sql`, which must run before this version goes live.

### Changed
- Today is rebuilt around one next step and the day split between prayers, with a focus timer, and a four-item menu (Today, Plan, Study, Me) replaces the More menu. All sections, with search, are under Me.
- Arena redesign: four screens (today, challenges, ranking, me), drawn animals with a ring that has one dash per day, badges, and four looks each person picks for their own device.
- The arena ranking combines commitment and the longest run instead of commitment alone (DEC-029).
- Today shows one next step first, then the day's progress and habits. The next prayer, class and step appear once instead of twice.
- No text in the app is smaller than 12px.

### Security
- Email and password sign-in (`AuthGate.tsx`, `src/lib/auth.ts`). There is no sign-up screen.
- `20261224_owner_only_lock.sql` limits every MASAAR table to the one owner account. It replaces the "Public access policy" that let any visitor read and change the data.
- Removed the published `public/supabase/*.sql` files and `20261022_rollback_rls.sql`, because running them would reopen the database.
- Corrected the journal's "100% locally encrypted" label. Entries are stored in the cloud and restricted to the owner's account.

### Fixed
- "I read two pages" ticked the Quran habit instead of the reading habit.
- Arena: a link opened while the page is already open now goes to its challenge or to sign-up. New people start with a random picture. A busy sign-up says to try again in 5 minutes.
- Goals no longer lists November and December 2027 goals under 2026. The 2026 months appear only in the archive.
- Postponing a stuck task moves it one week ahead instead of to November 2026.
- Sync uploads only rows changed on this device (`changeTracker.ts`), never before a successful read, and the newer copy wins. Previously an old device overwrote newer data.
- Every local deletion now reaches other devices.
- Cloud columns that never existed (goal parents, plan ids, book categories, lecture progress) are added, and stripped values are restored once from the plan files.
- Starter data is created only for an empty account, not on every new device.

### Removed
- Oct-Dec 2026 plan: 64 tasks deleted and 32 goals archived, once per device (`cleanup2026.ts`).

## [2.0.0] - 2026-10-22
### Added
- **Connected Goals Center (YVCF Slice 3.1)**:
  - 4 temporal horizons: Long-term Vision, Annual Goals, Quarterly Goals, and Monthly Plans.
  - Interactive Goal Milestones checklist with auto-calculated, explainable progress (`100% * completed / total`).
  - Many-to-many relationship linking tasks and skills directly to strategic goals.
  - Modal workflows for goal creation, milestone creation, and task linking.
- **Unified Learning Center (YVCF Slice 3.2)**:
  - Canonical Learning Resources (Books, Courses, Videos, Research Papers, Projects) preventing record duplication.
  - Flexible Custom Categories and Subcategories eliminating rigid enums.
  - Modular Course architecture with optional Modules and Lessons (no forced 10 lessons).
  - True M:N junction links between Skills and Resources with dual progress metrics (Consumption % vs Mastery %).
- **Hardened Security & Supabase RLS (YVCF Pass 2)**:
  - Completely removed unauthorized bypass policies (`OR auth.uid() IS NULL`) from `supabase/schema.sql`.
  - Added additive migration `supabase/migrations/20261022_harden_rls_policies.sql` enforcing strict `TO authenticated` ownership and parent-child relational checks.
  - Added safe rollback script `supabase/migrations/20261022_rollback_rls.sql`.
- **Full 26-Table Backup & Integrity Engine**:
  - Export and restore all 26 IndexedDB stores (including milestones, links, custom categories, academic timetables, task postponements, and logs) in an atomic transaction.
  - Verified with automated 100% roundtrip test (`backup-roundtrip.test.ts`).
- **Atomic Book Reading & Cairo Timezone**:
  - Guarded `readTwoPagesAction` inside `db.transaction`, preventing reading past the final page and zero-page XP exploits.
  - Added `src/lib/dateUtils.ts` with Cairo astronomical and civil date calculations (`getCairoDateString()`, `getCairoTomorrowDateString()`).
- **Responsive Adaptive Navigation**:
  - Mobile bottom navigation with 5 primary thumb targets: `اليوم (Today)`, `الأهداف (Goals)`, `الجامعة (University)`, `التعلم (Learning)`, `المزيد (More)`.
  - Responsive top header navigation for tablets and desktop (`HeaderNav.tsx`).
  - Removed restrictive `max-w-md` container constraint, adopting responsive multi-breakpoint layout (`max-w-md sm:max-w-3xl lg:max-w-6xl`).
- **Mandatory 8-Step Proof Test Suite**:
  - Automated verification of the full lifecycle: Goal → Milestone → Skill → Canonical Resource → Linked University Task → Recommender Explanation → 3-Miss Postponement Intervention → Full DB Export & Restore (`mandatory-demo-proof.test.ts`).
  - Total test suite expanded to 21 passing tests across 6 suites.

## [1.3.0] - 2026-10-22
### Added
- **Ahmed's Study Planner System Integration (Full Academic OS)**:
  - Seeded Ahmed's exact 8 Cairo University Nanotechnology subjects: `Thermodynamics and Phase`, `Quantum Phenomena I`, `Application of Nanomaterials for Water Treatment`, `Management and Economics`, `Solid State`, `Computer Science`, `Molecular Spectroscopy` (High Focus ⭐), and `Nanotechnology in Biomedicine` (High Focus ⭐).
  - Implemented **01 / Lecture Tracker**: tracks `Material ready (1/0)`, `Study (1/0)`, `Revise (1/0)`, and `Solve (1/0)` with XP rewards and FSRS spaced repetition.
  - Implemented **02 / Assignment Tracker**: tracks `Completed (1/0)` vs `Submitted (1/0)` ensuring completed tasks remain visible until official submission.
  - Implemented **03 / Quiz Tracker**: tracks `Prepared (1/0)` vs `Attended (1/0)` and score tracking.
  - Implemented **04 / Weekly Timetable**: class schedule with campus halls (مدرج 5, مدرج ج, مدرج 7, مدرج 23, Online) and 2-hour daily university study guideline.
  - Implemented **05 / Student Activities**: NASA Space Apps (Bootcamp on Oct 24, Competition Days Nov 14-15) and Sciora tasks.
  - Implemented **Ahmed's Workload Pulse**: Days to Midterm countdown (starting Nov 7), Lectures to Study, Ready to Submit, and Quizzes in 7 Days counters.

## [1.2.1] - 2026-10-22
### Added
- **Full University Subjects Management (CRUD)**:
  - Added "إضافة مادة جديدة" modal: custom course name, code, academic year (1-4), semester (1-2), professor, final exam date, and difficulty rating.
  - Added "تعديل بيانات المادة" modal directly in the active subject card: modify any course attribute or delete the subject along with its lectures/sheets.
  - Added "إضافة محاضرة / شيت" modal to add new lectures, labs, or exam prep sessions to any subject.
  - Added ability to delete individual study sessions.
  - Instant reactive UI update and Dexie IndexedDB persistence.

## [1.2.0] - 2026-10-22
### Added
- **2026 Web Design Trends Fusion (All 10 Trends Implemented)**:
  - **Glassmorphism (Trend 4)**: Translucent frosted glass panels with subtle border refractions (`glass-panel`, `glass-panel-glow`).
  - **Neumorphism Evolved (Trend 2)**: Soft tactile depth and sunken tracks (`neo-sunken`, `neo-raised`).
  - **Vibrant Gradients & Energy (Trend 3)**: Domain-specific vivid accents (Emerald for prayers/reading, Sky for focus, Purple for Nanotech/ranks, Amber for Falcon).
  - **Micro-Interactions (Trend 6)**: `canvas-confetti` fireworks on task completion, habit milestones, 2-pages atomic reading, and level-ups, plus haptic pressable button scaling.
  - **3D Elements & Glow (Trend 8)**: Ambient glowing orbital orbs, 3D shield badges, and 3D progress rings.
  - **Dark Mode Designs (Trend 7)**: Sleek high-contrast cosmic slate `#070a12` dark mode canvas.
  - **Bold Typography (Trend 9)**: Bold, high-contrast Arabic typography with Google Fonts `Readex Pro` and tabular monospace digits.
  - **AI & Personalized Coaching (Trend 10)**: Dynamic contextual greetings, explainable Best Next Action recommendations with clear rationales.
  - **Minimalist Design & Hierarchy (Trend 1)**: Spacious grouped layouts with clear breathing room.
- **Deep Feature Completeness & Workspace Integration**:
  - Integrated `SkillsTree` directly into the University Workspace with sub-tab navigation (`[ مواد النانو الأكاديمية | شجرة المهارات والكورسات ]`).
  - Added new book creation modal in `BookLibrary` with page counter and reading status tracker.
  - Enhanced `FalconWorkspace` with monthly order targets (e.g. 50 orders) and quick task creation.
  - Refined `JournalWorkspace` and `AnalyticsView` with segmented controls for focused writing vs scientific rank inspection.

## [1.1.0] - 2026-10-22
### Added
- **Live Supabase Cloud Integration**:
  - Connected project `phogtpgejvstfxkrhjqz` (eu-west-1).
  - Populated `.env` with Supabase URL and Publishable Client Key.
  - Implemented `src/lib/sync.ts` with bidirectional camelCase <-> snake_case transformers and push/pull sync engine.
  - Added `CloudSyncModal.tsx` in UI with live status indicator, 1-click SQL copy, and connection health checker.
  - Enhanced `supabase/schema.sql` with full 17 tables and flexible RLS policies accommodating both authenticated and unauthenticated single-user personal access.
  - Verified live dev server HMR and production bundle generation.

## [1.0.0] - 2026-10-21
### Added
- **Complete YVCF 14 Stages Implementation (Stages 0–13)**:
  - **Stage 0**: Project Intake & Owner Context in `docs/00-project-intake.md`.
  - **Stage 1**: Problem Discovery & Behavioral Matrix in `docs/01-problem-discovery.md`.
  - **Stage 2**: Deep GitHub Research, Scorecard, License Audit, Security Findings, Reuse Matrix, and POC in `research/`.
  - **Gate A Approved**: Foundation Strategy D (Modular Composition) authorized.
  - **Stage 3**: 24 Product Innovations (20 selected for MVP) in `docs/03-product-innovation.md`.
  - **Stage 4**: Expert Challenge (Children, Madam Afaf, Academic, Security Red Team) in `docs/04-expert-review.md`.
  - **Stage 5**: Identity & Egyptian Arabic Voice ("MASAAR / مَسار") and 7-rank scientific ladder in `docs/05-product-identity.md`.
  - **Stage 6**: Full PRD & 10 acceptance scenarios in `docs/06-PRD.md`.
  - **Stage 7**: Architecture, Data Model (18 tables), Sync Strategy, Security Design, and 4 ADRs in `docs/`.
  - **Stage 8**: UX/UI Engineering spec (Thumb zone, RTL) in `design/UX-SPEC.md`.
  - **Gate B Approved**: Full PRD & Architecture authorized for production build.
  - **Stage 9**: Production Implementation:
    - Vite + React 19 + TypeScript + Tailwind CSS v4 + PWA Workbox.
    - Local-first Dexie.js (IndexedDB) database with automatic seed data.
    - Cairo astronomical prayer engine via `adhan-js`.
    - Spaced repetition study revision engine via `ts-fsrs`.
    - Explainable deterministic Best Next Action recommender & 3-miss intervention.
    - Scientific leveling engine with 6-month time lock for Professor of Science.
    - Habits grace streak engine with Friday rest day support.
    - One-tap atomic "Read 2 pages" action.
    - Nanotechnology university study hierarchy with 6 canonical states.
    - Book library with OpenLibrary lookup.
    - Skills library with dual consumption/competence tracking.
    - Falcon founder workspace for marketing and product milestones.
    - Private encrypted journal with free and 5-prompt guided modes.
    - One-click JSON backup export & restore.
  - **Stage 10**: Quality Verification in `qa/test-report.md` (12/12 unit tests passed, all 13 journeys verified).
  - **Stage 11**: Security & Go/No-Go Release Gate in `security/release-gate.md` (0 vulnerabilities, GO FOR RELEASE).
  - **Stage 12**: Production Deployment Guide in `deployment/production-guide.md` (Cloudflare Pages + Supabase, $0.00 cost).
  - **Stage 13**: Evolution Plan in `docs/13-evolution-plan.md`.
