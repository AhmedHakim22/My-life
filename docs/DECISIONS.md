# Approved Decisions Log — Personal Life Coach OS
**Last Updated:** 2026-10-21  

---

## 1. Product & UX Decisions (Pre-Approved from Master Prompt)
- **DEC-001 [Philosophy B - Personal Coach]:** The system advises with explainable rationale; the user maintains sovereign control.
- **DEC-002 [Smart Today Screen]:** One recommended "Best Next Action" with concise rationale, top-3 daily priorities, and Cairo prayer countdown. Orientation in < 30 seconds on mobile.
- **DEC-003 [3-Miss Rescheduling Rule]:** Tasks missed 3 consecutive times trigger an intervention proposing task decomposition, scope reduction, or schedule reassessment.
- **DEC-004 [3-Miss Habit Streak Policy]:** Habits reset only after 3 consecutive missed eligible days, excluding planned rest days and approved exceptions.
- **DEC-005 [Separation of Content vs. Competence]:** Course progress percentage (e.g. 60% watched) is isolated from demonstrated skill mastery (which requires practice projects/assessments).
- **DEC-006 [Professor of Science Gamification Gate]:** The highest rank "Professor of Science" requires >= 6 calendar months of verified engagement and sustained activity.
- **DEC-007 [Zero Ongoing Cost]:** Target zero monthly cost for personal use via permanent free tiers (Cloudflare Pages, Supabase, OpenLibrary, YouTube oEmbed).
- **DEC-008 [Privacy by Design]:** No private journal entries or personal notes are transmitted to external AI APIs without explicit user consent.

---

## 2. Technical Foundation Decisions (Proposed at Gate A)
- **DEC-009 [Strategy D - Modular Composition]:** Rejected single-repo forks (Strategy A/B/C) to eliminate technical debt; selected unified Vite + React 19 + TypeScript + Tailwind + IndexedDB + Supabase stack.
- **DEC-010 [Local-First Architecture]:** Dexie.js (IndexedDB) for instant offline reads/writes; background sync queue to Supabase Postgres with RLS.
- **DEC-011 [Open-Source License Safety]:** Restrict all dependencies to MIT, Apache 2.0, BSD, or SIL OFL. Prohibit copyleft GPL/AGPL code integration.
- **DEC-020 [Ahmed 2027 Strategic Goals Architecture]:** Integrated the approved 2027 Goals Plan (`Ahmed_LifeOS_2027_Goals.md`) with 195 structured goals across 4 hierarchical tiers (8 Grand Visions 2031, 11 Annual 2027, 44 Quarterly Q1-Q4, 132 Monthly 11/mo). Strict preservation of existing goals (especially "قراءة 75" with zero progress loss), 0 XP awards on import, mobile-first current month switcher (11 goals/mo), breadcrumbs `رؤية ← سنوي ← ربع سنوي ← شهري`, and interactive visual tree explorer.
- **DEC-021 [Ahmed November & December 2026 Bridge Plan]:** Integrated the approved bridge plan (`Ahmed_LifeOS_Nov_Dec_2026_Linked_Plan.md`) containing 32 bridge goals (8 annual, 8 quarterly Q4, 16 monthly: 8 for Nov 2026, 8 for Dec 2026) and 64 execution tasks with due dates and estimated durations. Parent goals link to existing 2031 Visions (`parent_id`) and bridge to 2027 annual commitments (`relatedExisting2027GoalIds`) without altering or duplicating 2027 goals. Protected midterm exam window (Nov 7-21) marked with P1 priority and locked status. Idempotent import with zero duplicate risk and 0 XP baseline. Month carousel expanded to 14 months, defaulting to upcoming month `2026-11`.
- **DEC-022 [Ahmed 181 Classified Books Library]:** Programmatic, safe integration of the 181 recommended books from `LifeOS_Library_Codex_Ready.md` across 10 categories + `UNCATEGORIZED`. Strict zero XP baseline, `Want to Read` status, 0 pages read, and 0/unassigned default pages (no artificial 250 pages). Deletion tombstones recorded in `db.tombstones` to ensure deleted books are never resurrected. Dynamic live counters for "إجمالي الكتب" and "مكتمل" derived directly from active Dexie records. Category selection added to Add/Edit book modals with live category pills carousel on mobile.
- **DEC-023 [Owner-Only Database]:** One account owns the database, recorded in `private.app_owner`. All policies check `private.is_owner()`, so another account sees nothing even if sign-ups are open.
- **DEC-024 [Change-Based Sync]:** Devices upload only tracked changes after reading the cloud. The newer `updatedAt` wins and deletions travel as tombstones. The combined row in `journal_entries` is merged before each write.
- **DEC-025 [2027 Fresh Start]:** The owner approved deleting the 64 Oct-Dec 2026 plan tasks and archiving their 32 goals. The 2026 bridge plan is no longer seeded.
- **DEC-026 [Open Arena Instead of Squads]:** There are no groups. Anyone who enters with the shared link sees all open challenges and picks. Tables live in the unexposed `private` schema and are reached only through `public.arena_*` functions that check membership. The public page is a separate entry (`src/arena/main.tsx`) and must never import the store, the local database or plan data.
- **DEC-027 [Arena Fairness]:** Ranking uses the percentage of finished days, not XP, and restarts every Saturday. A day closes at noon the next day, Cairo time, judged by the server. Leaving and rejoining keeps missed days. Others see finished days only unless a person shares task details.
- **DEC-028 [Owner-Approved Challenges]:** Anyone in the arena can propose a challenge, one waiting proposal per person, and only the owner publishes it (`arena_review`). The database enforces this; hiding buttons is not the protection. Once published, only the owner can delete a challenge, because up to 300 people may be in it.
- **DEC-029 [Arena Score and Points]:** Replaces the percentage-only ranking in DEC-027. The score out of 100 is 60 for the share of finished days plus 40 for the longest run divided by the whole period, so finishing a day can never lower it. One missed day per Saturday-to-Friday week does not break a run unless the day before was missed too. Points never affect the ranking. The 60/40 split is a judgement, not a research result; review it after the first real challenge. The ranking shows the top three and the people near you only.
- **DEC-030 [Characters, Not Photos]:** The arena never shows a real photo; each person picks one of 40 characters. Everyone shares one arena, so the girls and men separation on the local branch `arena-sections` was dropped. The app is mainly for Muslims: women in hijab, no musicians, instruments, kings or idols in any picture or video.
