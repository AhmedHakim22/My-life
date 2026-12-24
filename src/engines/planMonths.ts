import type { Goal } from '../types';

type DatedGoal = Pick<Goal, 'targetDate' | 'startDate' | 'refId'>;

/**
 * Whether a goal belongs to a plan month such as '2027-11'. Its dates decide.
 * The month number in the plan id ('M11-AI') is used only when the goal has no dates, and only
 * for 2027: the 2027 ids carry no year, so they must never match a month of another year.
 */
export function goalInMonth(goal: DatedGoal, monthKey: string): boolean {
  if (goal.targetDate || goal.startDate) {
    return Boolean(goal.targetDate?.startsWith(monthKey) || goal.startDate?.startsWith(monthKey));
  }
  return monthKey.startsWith('2027-') && Boolean(goal.refId?.startsWith(`M${monthKey.slice(5)}`));
}

/** The current month while the 2027 plan runs, otherwise its nearest month. */
export function initialPlanMonth(now: Date = new Date()): string {
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (current < '2027-01') return '2027-01';
  return current > '2027-12' ? '2027-12' : current;
}
