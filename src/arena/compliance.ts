import type { ArenaChallenge, ArenaParticipant } from './api';

/** The server's calendar, so a wrong clock on someone's phone changes nothing. */
export interface ArenaClock {
  today: string;
  /** Yesterday can still be logged until noon, Cairo time. */
  yesterdayOpen: boolean;
}

export type DayState = 'DONE' | 'MISSED' | 'OPEN' | 'FUTURE' | 'OUTSIDE';

export interface Compliance {
  done: number;
  /** Days that count: finished days plus days that closed without finishing. */
  counted: number;
  /** null until at least one day counts. */
  percent: number | null;
}

export interface Standing {
  participant: ArenaParticipant;
  rank: number | null;
  compliance: Compliance;
  streak: number;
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

/** An unfinished day lowers the percentage only after it closes. */
export function compliance(from: string, to: string, c: ChallengeDates, p: ArenaParticipant, clock: ArenaClock): Compliance {
  let done = 0;
  let counted = 0;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const state = dayState(date, c, p, clock);
    if (state === 'DONE') done++;
    if (state === 'DONE' || state === 'MISSED') counted++;
  }
  return { done, counted, percent: counted === 0 ? null : Math.round((done / counted) * 100) };
}

/** Finished days in a row. Days that are still open do not break it. */
export function currentStreak(c: ChallengeDates, p: ArenaParticipant, clock: ArenaClock): number {
  const end = lastDay(c);
  let streak = 0;
  for (let date = clock.today < end ? clock.today : end; ; date = addDays(date, -1)) {
    const state = dayState(date, c, p, clock);
    if (state === 'DONE') streak++;
    else if (state !== 'OPEN') return streak;
  }
}

/**
 * Ranks by commitment, not points. A running challenge ranks the current week, so everyone
 * starts again each Saturday; a finished one ranks the whole challenge. Equal results share a rank.
 */
export function standings(challenge: ArenaChallenge, clock: ArenaClock): Standing[] {
  const ended = challengePhase(challenge, clock) === 'ENDED';
  const from = ended ? challenge.startDate : weekStart(clock.today);
  const to = ended ? lastDay(challenge) : clock.today;

  const rows: Standing[] = challenge.participants.map(participant => ({
    participant,
    rank: null,
    compliance: compliance(from, to, challenge, participant, clock),
    streak: currentStreak(challenge, participant, clock)
  }));
  const compare = (a: Standing, b: Standing) =>
    (b.compliance.percent ?? -1) - (a.compliance.percent ?? -1) || b.compliance.done - a.compliance.done;
  rows.sort(compare);
  rows.forEach((row, i) => {
    if (row.compliance.percent === null) return;
    row.rank = i > 0 && compare(rows[i - 1], row) === 0 ? rows[i - 1].rank : i + 1;
  });
  return rows;
}
