import { db } from '../db';
import { AHMED_2026_BRIDGE_GOALS_DATA } from '../db/ahmedGoals2026BridgeData';

const MARKER_ID = 'clear-2026-plan-v1';
const LOCAL_COPY_KEY = 'MASAAR_CLEARED_2026_PLAN';
const FIRST_DAY_OF_2027 = '2027-01-01';

export interface Cleanup2026Result {
  tasksDeleted: number;
  goalsArchived: number;
}

/**
 * Owner-approved fresh start (2026-12-24): permanently deletes the Oct–Dec 2026 plan tasks
 * and archives their 2026 goals. Matches the plan's own ids, so tasks the owner added are
 * never touched, and a plan task moved to 2027 is kept. Runs once per device, after a
 * successful pull.
 */
export async function clearOld2026PlanOnce(): Promise<Cleanup2026Result> {
  if (await db.appMeta.get(MARKER_ID)) return { tasksDeleted: 0, goalsArchived: 0 };

  const goalIds = AHMED_2026_BRIDGE_GOALS_DATA.map(g => g.id);
  const planTaskIds = AHMED_2026_BRIDGE_GOALS_DATA.flatMap(g => (g.tasks || []).map(t => t.id));

  const tasks = (await db.tasks.bulkGet(planTaskIds)).filter(t => t !== undefined)
    .filter(t => !t.dueDate || t.dueDate < FIRST_DAY_OF_2027);
  const goals = (await db.goals.bulkGet(goalIds)).filter(g => g !== undefined).filter(g => !g.isArchived);
  const taskIds = tasks.map(t => t.id);

  if (tasks.length > 0 && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_COPY_KEY, JSON.stringify({ tasks, goals }));
    } catch (e) {
      console.warn('Could not keep a local copy of the cleared plan:', e);
    }
  }

  const now = new Date().toISOString();
  await db.transaction('rw', [db.tasks, db.taskPostponements, db.scheduleBlocks, db.goals, db.appMeta], async () => {
    await db.taskPostponements.where('taskId').anyOf(taskIds).delete();
    await db.scheduleBlocks.where('taskId').anyOf(taskIds).delete();
    await db.tasks.bulkDelete(taskIds);
    for (const goal of goals) {
      await db.goals.update(goal.id, { isArchived: true, status: 'ARCHIVED', updatedAt: now });
    }
    await db.appMeta.put({ id: MARKER_ID, appliedAt: now, tasksDeleted: taskIds.length, goalsArchived: goals.length });
  });

  return { tasksDeleted: taskIds.length, goalsArchived: goals.length };
}
