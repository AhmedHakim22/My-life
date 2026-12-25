import type { ArenaState } from './api';
import { addDays, measure } from './compliance';
import { isFullDay, myHistory, stationsOf } from './tiers';

export type BadgeId = 'FIRST_DAY' | 'SEVEN_IN_A_ROW' | 'CAME_BACK' | 'THIRTY_DAYS' | 'FULL_DAY' | 'STATION_1' | 'STATION_2' | 'STATION_3';

export interface BadgeState {
  id: BadgeId;
  label: string;
  earned: boolean;
  /** How far along, for badges that count something. */
  progress?: { done: number; of: number };
}

/** The longest run of calendar days, whichever challenge each day was finished in. */
export function longestRun(days: string[]): number {
  let longest = 0;
  let run = 0;
  let before = '';
  for (const day of [...new Set(days)].sort()) {
    run = before && day === addDays(before, 1) ? run + 1 : 1;
    longest = Math.max(longest, run);
    before = day;
  }
  return longest;
}

/** What a person has done so far, including challenges they left or the owner removed, so nothing is taken back. */
export function myRecord(state: ArenaState) {
  const history = myHistory(state).map(h => ({ ...h, all: measure(h.challenge, h.participant, state, 'ALL') }));
  const days = [...new Set(history.flatMap(h => h.participant.completedDays))].sort();
  return { history, days, longest: Math.max(longestRun(days), ...history.map(h => h.all.longest)) };
}

export function badgesOf(state: ArenaState): BadgeState[] {
  const { history, days, longest } = myRecord(state);
  const stations = history.flatMap(h => stationsOf(h.challenge, h.participant.completedDays, state)).filter(s => s.state === 'DONE').length;
  const upTo = (done: number, of: number) => ({ earned: done >= of, progress: { done: Math.min(done, of), of } });
  return [
    { id: 'FIRST_DAY', label: 'أول يوم', earned: days.length >= 1 },
    { id: 'SEVEN_IN_A_ROW', label: '7 أيام ورا بعض', ...upTo(longest, 7) },
    { id: 'CAME_BACK', label: 'رجعت بعد يوم فات', earned: history.some(h => /[rm]f*d/.test(h.all.ring.join(''))) },
    { id: 'THIRTY_DAYS', label: '30 يوم مخلّصين', ...upTo(days.length, 30) },
    { id: 'FULL_DAY', label: 'جولة وشوط ورحلة في يوم', earned: days.some(d => isFullDay(d, state)) },
    { id: 'STATION_1', label: 'أول محطة', earned: stations >= 1 },
    { id: 'STATION_2', label: 'تاني محطة', earned: stations >= 2 },
    { id: 'STATION_3', label: 'تالت محطة', earned: stations >= 3 }
  ];
}
