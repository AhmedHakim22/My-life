import { describe, expect, it } from 'vitest';
import type { ArenaChallenge, ArenaState } from '../../arena/api';
import { badgesOf, longestRun, type BadgeId } from '../../arena/badges';
import { addDays } from '../../arena/compliance';
import { applyTick } from '../../arena/outbox';

const TODAY = '2027-01-10';
const ago = (n: number) => addDays(TODAY, -n);
/** Finished days counted back from today. */
const make = (id: string, startedAgo: number, durationDays: number, doneAgo: number[], more: Partial<ArenaChallenge> = {}): ArenaChallenge => ({
  id, title: id, icon: '🔥', createdBy: null, status: 'APPROVED', isWorship: false, seriesId: null, step: null, kitId: null, isRoutine: false, credit: null,
  peopleCount: 1, friendsIn: [], startDate: ago(startedAgo), durationDays, tasks: [{ id: 't1', title: id }], cheersToday: [],
  participants: [{ userId: 'me', joinedOn: ago(startedAgo), completedDays: doneAgo.map(ago).sort(), sharesDetails: false, waiting: false, recentTasks: {} }],
  ...more
});
const arena = (challenges: ArenaChallenge[], past: ArenaState['past'] = []): ArenaState => ({
  me: 'me', isOwner: false, isMember: true, today: TODAY, yesterdayOpen: false, entryCode: null, invite: null, inviteLimit: 2, friends: [], started: true,
  points: 0, ownTasks: [], series: {}, kits: {}, past, hasRecovery: true, removed: null, people: {}, challenges,
  rules: { SHORT: { slots: 1, tasks: 3 }, MEDIUM: { slots: 1, tasks: 2 }, LONG: { slots: 1, tasks: 1 } }
});
const earned = (state: ArenaState): BadgeId[] => badgesOf(state).filter(b => b.earned).map(b => b.id);
const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i);

describe('Arena badges', () => {
  it('gives none before the first finished day, and the first one with it', () => {
    expect(earned(arena([]))).toEqual([]);
    expect(earned(arena([make('a', 3, 7, [])]))).toEqual([]);
    expect(earned(arena([make('a', 0, 7, [0])]))).toEqual(['FIRST_DAY']);
  });

  it('gives 7 in a row at the seventh day, not the sixth, and shows how far', () => {
    expect(earned(arena([make('a', 6, 7, range(5, 0))]))).not.toContain('SEVEN_IN_A_ROW');
    expect(badgesOf(arena([make('a', 5, 7, range(5, 0))]))[1].progress).toEqual({ done: 6, of: 7 });
    expect(earned(arena([make('a', 6, 7, range(6, 0))]))).toContain('SEVEN_IN_A_ROW');
  });

  it('counts a row that goes on in the next challenge', () => {
    expect(longestRun([ago(3), ago(2), ago(2), ago(0)])).toBe(2);
    expect(earned(arena([make('a', 7, 3, [7, 6, 5]), make('b', 4, 7, range(4, 1))]))).toContain('SEVEN_IN_A_ROW');
  });

  it('gives the comeback only to someone who finished a day after a missed one', () => {
    expect(earned(arena([make('a', 3, 7, [3])]))).not.toContain('CAME_BACK');
    expect(earned(arena([make('a', 3, 7, [3, 1])]))).toContain('CAME_BACK');
  });

  it('counts a day once however many challenges finished on it', () => {
    const days = range(29, 0);
    expect(earned(arena([make('a', 29, 30, days.slice(1)), make('b', 29, 30, days.slice(1))]))).not.toContain('THIRTY_DAYS');
    expect(earned(arena([make('a', 29, 30, days)]))).toContain('THIRTY_DAYS');
  });

  it('gives the full day for the three lengths on the same day only', () => {
    expect(earned(arena([make('a', 1, 7, [1]), make('b', 1, 21, [0]), make('c', 1, 60, [0])]))).not.toContain('FULL_DAY');
    expect(earned(arena([make('a', 1, 7, [0]), make('b', 1, 21, [0]), make('c', 1, 60, [0])]))).toContain('FULL_DAY');
  });

  it('gives a station at 21 days of its 30, and all three over 90 days', () => {
    expect(earned(arena([make('a', 89, 90, range(89, 70))]))).not.toContain('STATION_1');
    expect(earned(arena([make('a', 89, 90, range(89, 69))]))).toContain('STATION_1');
    const all = earned(arena([make('a', 89, 90, range(89, 0))]));
    expect(all).toEqual(expect.arrayContaining(['STATION_1', 'STATION_2', 'STATION_3']));
  });

  it('never takes a badge back after leaving a challenge or its removal', () => {
    const inside = make('a', 89, 90, range(89, 0));
    const { startDate, durationDays, participants } = inside;
    const left = arena([], [{ startDate, durationDays, joinedOn: startDate, completedDays: participants[0].completedDays }]);
    expect(earned(left)).toEqual(earned(arena([inside])));
  });

  it('gives nothing for a challenge that still waits for a friend', () => {
    const waiting = make('a', 0, 7, [0]);
    waiting.participants[0].waiting = true;
    expect(earned(arena([waiting]))).toEqual([]);
  });
});

describe('Private things in a routine', () => {
  const routine = make('r', 0, 90, [], { isRoutine: true, tasks: [{ id: 't1', title: 'walk' }, { id: 't2', title: 'read' }, { id: 't3', title: 'pray', private: true }] });
  const tick = (task: string, done = true) => ({ id: task, user: 'me', challenge: 'r', day: TODAY, task, done });
  const days = (s: ArenaState) => s.challenges[0].participants[0].completedDays;

  it('earn nothing and never decide the day', () => {
    const one = applyTick(arena([routine]), tick('t3'));
    expect([one.points, days(one)]).toEqual([0, []]);
    const full = applyTick(applyTick(one, tick('t1')), tick('t2'));
    expect([full.points, days(full)]).toEqual([40, [TODAY]]);
    const without = applyTick(full, tick('t3', false));
    expect([without.points, days(without)]).toEqual([40, [TODAY]]);
  });
});
