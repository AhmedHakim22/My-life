import type { ArenaChallenge, ArenaParticipant } from './api';

/** The server's calendar, so a wrong clock on someone's phone changes nothing. */
export interface ArenaClock {
  today: string;
  /** Yesterday can still be logged until noon, Cairo time. */
  yesterdayOpen: boolean;
}

export type DayState = 'DONE' | 'MISSED' | 'OPEN' | 'FUTURE' | 'OUTSIDE';

/** d finished, r missed but forgiven, m missed, f nothing to count yet. */
export type RingDay = 'd' | 'r' | 'm' | 'f';

export interface Commitment {
  /** Share of closed days that were finished. null until one day counts. */
  percent: number | null;
  /** Longest run of finished days in the period. */
  longest: number;
  /** Out of 60. */
  commitPart: number;
  /** Out of 40. */
  streakPart: number;
  /** One letter for each challenge day of the period. */
  ring: RingDay[];
}

export type Period = 'WEEK' | 'ALL';

export interface Standing extends Commitment {
  participant: ArenaParticipant;
  score: number;
  rank: number | null;
}

type ChallengeDates = Pick<ArenaChallenge, 'startDate' | 'durationDays'>;

/** Pure calendar arithmetic in UTC, so the device time zone cannot shift a day. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

/** The Saturday that starts the week of this date. */
export function weekStart(date: string): string {
  const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dayOfWeek + 1) % 7));
}

/** The friend's challenge to point someone at: one they can start today before one that starts later. */
export const soonest = <T extends ChallengeDates>(list: T[], today: string): T | undefined =>
  list.reduce<T | undefined>((best, c) => (!best || (best.startDate > today && c.startDate < best.startDate) ? c : best), undefined);

export const lastDay = (c: ChallengeDates): string => addDays(c.startDate, c.durationDays - 1);

export function isDayOpen(date: string, clock: ArenaClock): boolean {
  return date === clock.today || (clock.yesterdayOpen && date === addDays(clock.today, -1));
}

export function challengePhase(c: ChallengeDates, clock: ArenaClock): 'UPCOMING' | 'RUNNING' | 'ENDED' {
  if (clock.today < c.startDate) return 'UPCOMING';
  const end = lastDay(c);
  return clock.today <= end || isDayOpen(end, clock) ? 'RUNNING' : 'ENDED';
}

export function dayState(date: string, c: ChallengeDates, p: ArenaParticipant, clock: ArenaClock): DayState {
  if (date < c.startDate || date > lastDay(c) || date < p.joinedOn) return 'OUTSIDE';
  if (p.completedDays.includes(date)) return 'DONE';
  if (date > clock.today) return 'FUTURE';
  return isDayOpen(date, clock) ? 'OPEN' : 'MISSED';
}

/** The part of the challenge a ranking covers. */
function periodOf(c: ChallengeDates, clock: ArenaClock, period: Period): { from: string; to: string } {
  const end = lastDay(c);
  if (period === 'ALL') return { from: c.startDate, to: end };
  const saturday = weekStart(clock.today < end ? clock.today : end);
  const friday = addDays(saturday, 6);
  return { from: saturday > c.startDate ? saturday : c.startDate, to: friday < end ? friday : end };
}

/**
 * Two things make the result out of 100: 60 for the share of finished days, and 40 for the longest
 * run compared with the whole period. The period's length never changes, so finishing a day can
 * only raise the result. One missed day each week (Saturday to Friday) does not break the run,
 * unless the day before it was missed too. Challenges of up to 7 days have no such rest day.
 */
export function measure(c: ChallengeDates, p: ArenaParticipant, clock: ArenaClock, period: Period): Commitment {
  const { from, to } = periodOf(c, clock, period);
  const ring: RingDay[] = [];
  let done = 0;
  let counted = 0;
  let run = 0;
  let longest = 0;
  let week = '';
  let restUsed = false;
  let missedBefore = false;
  // Starts at the challenge's first day, so a rest already used this week stays used.
  for (let date = c.startDate; date <= to; date = addDays(date, 1)) {
    if (weekStart(date) !== week) {
      week = weekStart(date);
      restUsed = c.durationDays <= 7;
    }
    if (date === from) run = 0;
    const state = dayState(date, c, p, clock);
    let mark: RingDay = 'f';
    if (state === 'DONE') {
      mark = 'd';
      run++;
      missedBefore = false;
    } else if (state === 'MISSED') {
      mark = restUsed || missedBefore ? 'm' : 'r';
      if (mark === 'm') run = 0;
      else restUsed = true;
      missedBefore = true;
    }
    if (date < from) continue;
    ring.push(mark);
    if (mark !== 'f') counted++;
    if (mark === 'd') {
      done++;
      longest = Math.max(longest, run);
    }
  }
  return {
    percent: counted === 0 ? null : Math.round((done / counted) * 100),
    longest,
    commitPart: counted === 0 ? 0 : (60 * done) / counted,
    streakPart: ring.length === 0 ? 0 : (40 * longest) / ring.length,
    ring
  };
}

/** Best result first. In a week's ranking, equal results are split by the whole challenge. */
export function standings(challenge: ArenaChallenge, clock: ArenaClock, period: Period): Standing[] {
  const rows = challenge.participants.map(participant => {
    const now = measure(challenge, participant, clock, period);
    const all = period === 'ALL' ? now : measure(challenge, participant, clock, 'ALL');
    const row: Standing = { ...now, participant, score: Math.round(now.commitPart + now.streakPart), rank: null };
    return { row, exact: now.percent === null ? -1 : now.commitPart + now.streakPart, overall: all.commitPart + all.streakPart };
  });
  const compare = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
    const gap = Math.abs(b.exact - a.exact) > 1e-9 ? b.exact - a.exact : b.overall - a.overall;
    return Math.abs(gap) > 1e-9 ? gap : 0;
  };
  rows.sort(compare);
  rows.forEach(({ row }, i) => {
    if (row.percent === null) return;
    row.rank = i > 0 && compare(rows[i - 1], rows[i]) === 0 ? rows[i - 1].row.rank : i + 1;
  });
  return rows.map(r => r.row);
}
