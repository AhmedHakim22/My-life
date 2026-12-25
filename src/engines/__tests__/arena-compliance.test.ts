import { describe, it, expect } from 'vitest';
import type { ArenaChallenge, ArenaParticipant } from '../../arena/api';
import { addDays, challengePhase, dayState, measure, soonest, standings, weekStart } from '../../arena/compliance';
import { parseEntryLink } from '../../arena/api';

const person = (userId: string, completedDays: string[], joinedOn = '2027-01-01'): ArenaParticipant => ({
  userId, joinedOn, completedDays, sharesDetails: false, waiting: false, recentTasks: null
});
// Friday 1 January 2027, for 14 days. Weeks start on Saturday.
const challenge = (participants: ArenaParticipant[]): ArenaChallenge => ({
  id: 'c', title: 'c', icon: '🔥', createdBy: null, status: 'APPROVED', startDate: '2027-01-01', durationDays: 14, tasks: [], participants, cheersToday: [],
  isWorship: false, seriesId: null, step: null, kitId: null, isRoutine: false, credit: null, peopleCount: participants.length, friendsIn: []
});
const at = (today: string, yesterdayOpen = false) => ({ today, yesterdayOpen });

describe('Arena commitment', () => {
  it('starts weeks on Saturday across the new year', () => {
    expect(weekStart('2027-01-01')).toBe('2026-12-26');
    expect(weekStart('2027-01-02')).toBe('2027-01-02');
    expect(weekStart('2027-01-08')).toBe('2027-01-02');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('does not count an unfinished day against anyone until it closes', () => {
    const p = person('a', ['2027-01-02']);
    const c = challenge([p]);
    expect(measure(c, p, at('2027-01-03', true), 'WEEK').percent).toBe(100);
    expect(measure(c, p, at('2027-01-04', true), 'WEEK').percent).toBe(100);
    expect(measure(c, p, at('2027-01-04', false), 'WEEK').percent).toBe(50);
    expect(dayState('2027-01-03', c, p, at('2027-01-04', true))).toBe('OPEN');
  });

  it('counts only the days since a person joined, but compares the run with the whole challenge', () => {
    const p = person('late', ['2027-01-05'], '2027-01-05');
    const c = challenge([p]);
    const result = measure(c, p, at('2027-01-06'), 'ALL');
    expect(result.percent).toBe(100);
    expect(result.streakPart).toBeCloseTo(40 / 14);
    expect(dayState('2027-01-04', c, p, at('2027-01-06'))).toBe('OUTSIDE');
  });

  it('forgives one missed day a week, but not two in a row', () => {
    const run = (days: string[]) => {
      const p = person('a', days.map(d => `2027-01-${d}`));
      const m = measure(challenge([p]), p, at('2027-01-09'), 'ALL');
      return [m.longest, m.ring.join('')];
    };
    expect(run(['01', '02', '03', '05', '06', '07', '08'])).toEqual([7, 'dddrddddffffff']);
    expect(run(['01', '02', '03', '05', '06', '08'])).toEqual([5, 'dddrddmdffffff']);
    // Friday then Saturday: a new week, but still two missed days in a row.
    const p = person('b', ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-10', '2027-01-11'], '2027-01-05');
    expect(measure(challenge([p]), p, at('2027-01-12'), 'ALL').longest).toBe(3);
  });

  it('gives no rest day in a challenge of up to 7 days', () => {
    const p = person('a', ['2027-01-01', '2027-01-02', '2027-01-04']);
    const ring = (durationDays: number) => measure({ startDate: '2027-01-01', durationDays }, p, at('2027-01-05'), 'ALL');
    expect([ring(7).ring.join(''), ring(7).longest]).toEqual(['ddmdfff', 2]);
    expect([ring(8).ring.join(''), ring(8).longest]).toEqual(['ddrdffff', 3]);
  });

  it('points a new person at a challenge they can start today before a later one', () => {
    const pick = (...dates: string[]) => soonest(dates.map(startDate => ({ startDate, durationDays: 3 })), '2027-01-05')?.startDate;
    expect(pick('2027-01-13', '2027-01-04')).toBe('2027-01-04');
    expect(pick('2027-01-13', '2027-01-07', '2027-01-09')).toBe('2027-01-07');
    expect(pick('2027-01-05', '2027-01-01')).toBe('2027-01-05');
    expect(pick()).toBeUndefined();
  });

  it('puts the longer run first when commitment is equal', () => {
    const spread = person('spread', ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09']);
    const broken = person('broken', ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-08', '2027-01-09', '2027-01-10']);
    const [first, last] = standings(challenge([broken, spread]), at('2027-01-11'), 'ALL');
    expect([first.percent, last.percent]).toEqual([80, 80]);
    expect(first.participant.userId).toBe('spread');
    expect(first.score).toBeGreaterThan(last.score);
  });

  it('never lowers a result for finishing a day, nor raises it for missing one', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 1500; n++) {
      const length = 1 + Math.floor(random() * 40);
      const today = Math.floor(random() * length);
      const start = addDays('2027-01-01', Math.floor(random() * 7));
      const luck = random();
      const before = Array.from({ length: today }, (_, i) => addDays(start, i)).filter(() => random() < luck);
      const dates = { startDate: start, durationDays: length };
      const day = addDays(start, today);
      for (const period of ['WEEK', 'ALL'] as const) {
        const total = (days: string[], clock: ReturnType<typeof at>) => {
          const m = measure(dates, person('a', days, start), clock, period);
          return m.commitPart + m.streakPart;
        };
        const open = total(before, at(day));
        expect(total([...before, day], at(day))).toBeGreaterThanOrEqual(open - 1e-9);
        if (period === 'ALL') expect(total(before, at(addDays(day, 1)))).toBeLessThanOrEqual(open + 1e-9);
      }
    }
  });

  it('starts the week again every Saturday and splits ties by the whole challenge', () => {
    const strong = person('strong', ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
    const back = person('back', ['2027-01-09', '2027-01-10']);
    const rank = (today: string) => standings(challenge([strong, back]), at(today), 'WEEK').map(s => [s.participant.userId, s.rank]);
    expect(rank('2027-01-08')).toEqual([['strong', 1], ['back', 2]]);
    expect(rank('2027-01-10')).toEqual([['back', 1], ['strong', 2]]);

    const tied = standings(challenge([person('x', ['2027-01-09']), person('y', ['2027-01-08', '2027-01-09']), person('z', ['2027-01-09'])]), at('2027-01-10'), 'WEEK');
    expect(tied.map(s => [s.participant.userId, s.rank])).toEqual([['y', 1], ['x', 2], ['z', 2]]);
    expect(standings(challenge([person('new', [], '2027-01-09')]), at('2027-01-09'), 'WEEK')[0].rank).toBeNull();
  });

  it('keeps the last day open until noon', () => {
    const c = challenge([person('week1', ['2027-01-01', '2027-01-02', '2027-01-03']), person('last', ['2027-01-14'])]);
    expect(challengePhase(c, at('2026-12-31'))).toBe('UPCOMING');
    expect(challengePhase(c, at('2027-01-15', true))).toBe('RUNNING');
    expect(challengePhase(c, at('2027-01-15', false))).toBe('ENDED');
    expect(standings(c, at('2027-01-20'), 'ALL')[0].participant.userId).toBe('week1');
  });

  it('reads the code and the challenge from an entry link', () => {
    expect(parseEntryLink('https://example.test/arena/#join=ABC123&c=42')).toEqual({ code: 'abc123', challengeId: '42' });
    expect(parseEntryLink('#join=abc123 ')).toEqual({ code: 'abc123', challengeId: null });
    expect(parseEntryLink(' abc123')).toEqual({ code: 'abc123', challengeId: null });
    expect(parseEntryLink('#join=').code).toBe('');
  });
});
