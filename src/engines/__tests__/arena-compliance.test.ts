import { describe, it, expect } from 'vitest';
import type { ArenaChallenge, ArenaParticipant } from '../../arena/api';
import { addDays, challengePhase, compliance, currentStreak, dayState, standings, weekStart } from '../../arena/compliance';
import { parseEntryLink } from '../../arena/api';

const person = (userId: string, completedDays: string[], joinedOn = '2027-01-01'): ArenaParticipant => ({
  userId, joinedOn, completedDays, sharesDetails: false, recentTasks: null
});
// Friday 1 January 2027, for 14 days. Weeks start on Saturday.
const challenge = (participants: ArenaParticipant[]): ArenaChallenge => ({
  id: 'c', title: 'c', icon: '🔥', color: 'sun', createdBy: null, status: 'APPROVED', startDate: '2027-01-01', durationDays: 14, tasks: [], participants, cheersToday: []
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
    expect(compliance('2027-01-02', '2027-01-04', c, p, at('2027-01-04', true)).percent).toBe(100);
    expect(compliance('2027-01-02', '2027-01-04', c, p, at('2027-01-04', false)).percent).toBe(50);
    expect(dayState('2027-01-03', c, p, at('2027-01-04', true))).toBe('OPEN');
  });

  it('counts only the days since a person joined', () => {
    const p = person('late', ['2027-01-05'], '2027-01-05');
    const c = challenge([p]);
    expect(compliance('2027-01-02', '2027-01-06', c, p, at('2027-01-06')).percent).toBe(100);
    expect(dayState('2027-01-04', c, p, at('2027-01-06'))).toBe('OUTSIDE');
  });

  it('keeps a streak alive while today is open and breaks it on a missed day', () => {
    const c = challenge([]);
    const p = person('a', ['2027-01-03', '2027-01-04']);
    expect(currentStreak(c, p, at('2027-01-05'))).toBe(2);
    expect(currentStreak(c, p, at('2027-01-06', true))).toBe(2);
    expect(currentStreak(c, p, at('2027-01-06', false))).toBe(0);
  });

  it('starts the ranking again every Saturday and shares equal ranks', () => {
    const strong = person('strong', ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
    const back = person('back', ['2027-01-09', '2027-01-10']);
    const rank = (today: string) => standings(challenge([strong, back]), at(today)).map(s => [s.participant.userId, s.rank]);
    expect(rank('2027-01-08')).toEqual([['strong', 1], ['back', 2]]);
    expect(rank('2027-01-10')).toEqual([['back', 1], ['strong', 2]]);

    const twins = standings(challenge([person('x', ['2027-01-09']), person('y', ['2027-01-09']), person('z', [])]), at('2027-01-10'));
    expect(twins.map(s => s.rank)).toEqual([1, 1, 3]);
    expect(standings(challenge([person('new', [])]), at('2027-01-09'))[0].rank).toBeNull();
  });

  it('keeps the last day open until noon, then ranks the whole challenge', () => {
    const c = challenge([person('week1', ['2027-01-01', '2027-01-02', '2027-01-03']), person('last', ['2027-01-14'])]);
    expect(challengePhase(c, at('2026-12-31'))).toBe('UPCOMING');
    expect(challengePhase(c, at('2027-01-15', true))).toBe('RUNNING');
    expect(challengePhase(c, at('2027-01-15', false))).toBe('ENDED');
    expect(standings(c, at('2027-01-20'))[0].participant.userId).toBe('week1');
  });

  it('reads the code and the challenge from an entry link', () => {
    expect(parseEntryLink('https://example.test/arena/#join=ABC123&c=42')).toEqual({ code: 'abc123', challengeId: '42' });
    expect(parseEntryLink('#join=abc123 ')).toEqual({ code: 'abc123', challengeId: null });
    expect(parseEntryLink(' abc123')).toEqual({ code: 'abc123', challengeId: null });
    expect(parseEntryLink('#join=').code).toBe('');
  });
});
