import type { ArenaChallenge, ArenaParticipant, ArenaState, Tier } from './api';
import { addDays, challengePhase, daysBetween, lastDay } from './compliance';

export interface TierInfo {
  id: Tier;
  /** Three lengths of a horse race. */
  name: string;
  range: string;
  min: number;
  max: number;
}

export const TIERS: TierInfo[] = [
  { id: 'SHORT', name: 'جولة', range: 'يوم لـ7 أيام', min: 1, max: 7 },
  { id: 'MEDIUM', name: 'شوط', range: '8 لـ30 يوم', min: 8, max: 30 },
  { id: 'LONG', name: 'رحلة', range: '31 لـ90 يوم', min: 31, max: 90 }
];

export const tierOf = (days: number): TierInfo => TIERS.find(t => days <= t.max) ?? TIERS[2];

const isMine = (c: ArenaChallenge, state: ArenaState) => c.participants.some(p => p.userId === state.me);

/** Challenges you are in that have not begun, the nearest first. */
export const myUpcoming = (state: ArenaState): ArenaChallenge[] =>
  state.challenges
    .filter(c => c.status === 'APPROVED' && c.startDate > state.today && c.participants.some(p => p.userId === state.me && !p.waiting))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

/** Everyone else in your challenge: your friends, then the rest in the order they came. The server leaves worship empty. */
export function groupOf(challenge: ArenaChallenge, state: ArenaState): ArenaChallenge['participants'] {
  const isFriend = (id: string) => challenge.friendsIn.includes(id);
  return challenge.participants
    .filter(p => p.userId !== state.me && !p.waiting && state.people[p.userId])
    .sort((a, b) => Number(isFriend(b.userId)) - Number(isFriend(a.userId)));
}

/** My challenges of this length that are not over yet, nearest first. */
export const mineInTier = (tier: Tier, state: ArenaState): ArenaChallenge[] =>
  state.challenges
    .filter(c => c.status === 'APPROVED' && isMine(c, state) && lastDay(c) >= state.today && tierOf(c.durationDays).id === tier)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

/**
 * null when joining would never put more than the allowed number on the same day.
 * Otherwise the first day a place is free again. The server decides with the same rule.
 */
export function busyUntil(challenge: ArenaChallenge, state: ArenaState): string | null {
  const { id } = tierOf(challenge.durationDays);
  const mine = mineInTier(id, state).filter(c => c.id !== challenge.id);
  const start = challenge.startDate > state.today ? challenge.startDate : state.today;
  for (let day = start; day <= lastDay(challenge); day = addDays(day, 1)) {
    const sameDay = mine.filter(c => c.startDate <= day && day <= lastDay(c));
    if (sameDay.length >= state.rules[id].slots) return addDays(sameDay.map(lastDay).sort()[0], 1);
  }
  return null;
}

/** Days to finish in a step before the next one opens early: 7 in 10. */
export const daysToOpenNext = (durationDays: number): number => Math.ceil((durationDays * 7) / 10);

export const seriesSteps = (seriesId: string, state: ArenaState): ArenaChallenge[] =>
  state.challenges.filter(c => c.seriesId === seriesId && c.status === 'APPROVED').sort((a, b) => a.step! - b.step!);

/** The step before this one, when its finished days still keep this one closed. */
export function lockedBy(challenge: ArenaChallenge, state: ArenaState): ArenaChallenge | null {
  if (!challenge.seriesId || challenge.startDate <= state.today) return null;
  const before = seriesSteps(challenge.seriesId, state).filter(c => c.step! < challenge.step!).pop();
  if (!before) return null;
  const done = before.participants.find(p => p.userId === state.me)?.completedDays.length ?? 0;
  return done >= daysToOpenNext(before.durationDays) ? null : before;
}

export interface Station {
  days: number;
  done: number;
  state: 'DONE' | 'NOW' | 'MISSED' | 'NEXT';
}

/** The challenges of a kit, shortest first. */
export const kitParts = (kitId: string, state: ArenaState): ArenaChallenge[] =>
  state.challenges.filter(c => c.kitId === kitId && c.status === 'APPROVED').sort((a, b) => a.durationDays - b.durationDays);

type Dates = Pick<ArenaChallenge, 'startDate' | 'durationDays'>;

/** Every challenge you have days in: the ones you are in now, and the ones you left or the owner removed. */
export const myHistory = (state: ArenaState): { challenge: Dates; participant: ArenaParticipant }[] => [
  ...state.challenges.flatMap(challenge => {
    const participant = challenge.status === 'APPROVED' && challenge.participants.find(p => p.userId === state.me);
    return participant && !participant.waiting ? [{ challenge, participant }] : [];
  }),
  ...state.past.map(p => ({
    challenge: p,
    participant: { userId: state.me, joinedOn: p.joinedOn, completedDays: p.completedDays, sharesDetails: false, waiting: false, recentTasks: null }
  }))
];

/** True when a person finished a جولة, a شوط and a رحلة on the same day. */
export function isFullDay(day: string, state: ArenaState): boolean {
  const finished = myHistory(state).filter(h => h.participant.completedDays.includes(day));
  return TIERS.every(t => finished.some(h => tierOf(h.challenge.durationDays).id === t.id));
}

/** A long challenge is split into parts of 30 days; the last part takes the days left over. */
export function stationsOf(challenge: Dates, completedDays: string[], state: ArenaState): Station[] {
  if (tierOf(challenge.durationDays).id !== 'LONG') return [];
  const total = Math.floor(challenge.durationDays / 30);
  const today = daysBetween(challenge.startDate, state.today);
  const over = challengePhase(challenge, state) === 'ENDED';
  return Array.from({ length: total }, (_, i) => {
    const from = i * 30;
    const to = i === total - 1 ? challenge.durationDays : from + 30;
    const done = completedDays.filter(d => {
      const n = daysBetween(challenge.startDate, d);
      return n >= from && n < to;
    }).length;
    const reached = done >= daysToOpenNext(to - from);
    return { days: to - from, done, state: reached ? 'DONE' : over || today >= to ? 'MISSED' : today >= from ? 'NOW' : 'NEXT' };
  });
}

const DATE = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' });
export const shortDate = (day: string): string => DATE.format(new Date(`${day}T00:00:00Z`));
