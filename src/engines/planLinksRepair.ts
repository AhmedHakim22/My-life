import { db } from '../db';
import { AHMED_2026_BRIDGE_CONFIG, AHMED_2026_BRIDGE_GOALS_DATA } from '../db/ahmedGoals2026BridgeData';
import { AHMED_2027_GOALS_DATA, AHMED_2027_PLAN_CONFIG } from '../db/ahmedGoals2027Data';
import { AHMED_BOOKS_181_DATA } from '../db/ahmedBooks181Data';
import type { BookDetails, Goal, LearningResource } from '../types';

const MARKER_ID = 'restore-plan-links-v1';

/** Returns only the planned values that the stored record is missing. */
function missingValues<T extends object>(stored: T, planned: Partial<T>): Partial<T> {
  return Object.fromEntries(
    Object.entries(planned).filter(([field, value]) => {
      const current = (stored as Record<string, unknown>)[field];
      return value !== undefined && value !== null && (current === undefined || current === null);
    })
  ) as Partial<T>;
}

/**
 * The cloud had no columns for goal parents, plan ids or book categories, so earlier syncs
 * stripped them from local records. This puts back missing values from the plan files and
 * never replaces a value that exists. Runs once per device.
 */
export async function restorePlanLinksOnce(): Promise<number> {
  if (await db.appMeta.get(MARKER_ID)) return 0;

  const goals = await db.goals.toArray();
  const byId = new Map(goals.map(g => [g.id, g]));
  const readingGoal = goals.find(g => g.refId === 'V-READ' || g.title.includes('قراءة 75'));
  const resolveParent = (planId: string | null | undefined): string | undefined => {
    if (!planId) return undefined;
    if (byId.has(planId)) return planId;
    return planId === 'V-READ' ? readingGoal?.id : undefined;
  };

  const plannedGoals = new Map<string, Partial<Goal>>();
  for (const item of AHMED_2027_GOALS_DATA) {
    plannedGoals.set(item.id, {
      parentGoalId: resolveParent(item.parentId),
      planId: AHMED_2027_PLAN_CONFIG.planId,
      refId: item.id,
      previousGoalId: item.previousGoalId || undefined,
      lifeArea: item.lifeArea,
      blessedIntentionSuggestion: item.blessedIntentionSuggestion || undefined,
      successCriteria: item.successCriteria || undefined,
      actionTemplates: item.actionTemplates?.length ? item.actionTemplates : undefined
    });
  }
  for (const item of AHMED_2026_BRIDGE_GOALS_DATA) {
    plannedGoals.set(item.id, {
      parentGoalId: resolveParent(item.parentId),
      planId: AHMED_2026_BRIDGE_CONFIG.planId,
      refId: item.id,
      lifeArea: item.lifeArea,
      startDate: item.startDate,
      successCriteria: item.successCriteria || undefined,
      relatedExisting2027GoalIds: item.relatedExisting2027GoalIds,
      bridge2026: true
    });
  }
  const books = new Map(AHMED_BOOKS_181_DATA.map(b => [b.id, b]));

  /** Pairs each stored record with its missing values and keeps those that need a repair. */
  const repairs = <T extends object>(rows: T[], planFor: (row: T) => Partial<T> | undefined): T[] =>
    rows.flatMap(row => {
      const missing = missingValues(row, planFor(row) || {});
      return Object.keys(missing).length > 0 ? [{ ...row, ...missing }] : [];
    });

  const goalFixes = repairs<Goal>(goals, g => plannedGoals.get(g.id));
  const resourceFixes = repairs<LearningResource>(await db.learningResources.toArray(), r => {
    const book = books.get(r.id);
    return book && { categoryId: book.categoryId };
  });
  const detailFixes = repairs<BookDetails>(await db.bookDetails.toArray(), d => {
    const book = books.get(d.resourceId);
    return book && {
      categoryId: book.categoryId,
      subcategory: book.subcategory,
      level: book.level,
      priority: book.priority,
      note: book.note || undefined
    };
  });
  const repaired = goalFixes.length + resourceFixes.length + detailFixes.length;

  await db.transaction('rw', [db.goals, db.learningResources, db.bookDetails, db.appMeta], async () => {
    await db.goals.bulkPut(goalFixes);
    await db.learningResources.bulkPut(resourceFixes);
    await db.bookDetails.bulkPut(detailFixes);
    await db.appMeta.put({ id: MARKER_ID, appliedAt: new Date().toISOString(), repaired });
  });
  return repaired;
}
