import { describe, expect, it } from 'vitest';
import type { ArenaChallenge, ArenaState } from '../../arena/api';
import { addDays } from '../../arena/compliance';
import { KIT_PRESETS, PRESETS, SERIES_PRESETS } from '../../arena/presets';
import { busyUntil, daysToOpenNext, groupOf, lockedBy, isFullDay, mineInTier, myUpcoming, stationsOf, tierOf } from '../../arena/tiers';

const TODAY = '2027-01-10';
const challenge = (id: string, startsIn: number, durationDays: number, mine: string[] | null = null, more: Partial<ArenaChallenge> = {}): ArenaChallenge => ({
  id, title: id, icon: '🔥', createdBy: null, status: 'APPROVED', isWorship: false, seriesId: null, step: null, kitId: null, isRoutine: false, credit: null, peopleCount: 0, friendsIn: [],
  startDate: addDays(TODAY, startsIn), durationDays, tasks: [], cheersToday: [],
  participants: mine ? [{ userId: 'me', joinedOn: addDays(TODAY, startsIn), completedDays: mine, sharesDetails: false, waiting: false, recentTasks: null }] : [],
  ...more
});
const arena = (challenges: ArenaChallenge[], slots = 1): ArenaState => ({
  me: 'me', isOwner: false, isMember: true, today: TODAY, yesterdayOpen: false, entryCode: null, invite: null, inviteLimit: 2, friends: [], started: true, points: 0, ownTasks: [], series: {}, kits: {}, past: [], hasRecovery: true, removed: null, people: {}, challenges,
  rules: { SHORT: { slots, tasks: 3 }, MEDIUM: { slots, tasks: 2 }, LONG: { slots, tasks: 1 } }
});

describe('Arena lengths', () => {
  it('splits 1 to 90 days with no gap or overlap', () => {
    expect([1, 7, 8, 30, 31, 90].map(d => tierOf(d).id)).toEqual(['SHORT', 'SHORT', 'MEDIUM', 'MEDIUM', 'LONG', 'LONG']);
  });

  it('holds a place on shared days only, so the next challenge can be booked', () => {
    const mine = challenge('mine', -2, 7, []); // ends in 4 days
    const state = (c: ArenaChallenge, slots = 1) => arena([mine, c], slots);
    const sameDays = challenge('same', 0, 5), touches = challenge('touch', 4, 5), after = challenge('after', 5, 5), longer = challenge('longer', 0, 8);
    expect(busyUntil(sameDays, state(sameDays))).toBe(addDays(TODAY, 5));
    expect(busyUntil(touches, state(touches))).toBe(addDays(TODAY, 5));
    expect(busyUntil(after, state(after))).toBeNull();
    expect(busyUntil(longer, state(longer))).toBeNull();
    expect(busyUntil(sameDays, state(sameDays, 2))).toBeNull();
    expect(mineInTier('SHORT', state(after)).map(c => c.id)).toEqual(['mine']);
  });

  it('shows everyone in a challenge to each other, friends first', () => {
    const person = (userId: string, waiting = false) => ({ userId, joinedOn: TODAY, completedDays: [], sharesDetails: false, waiting, recentTasks: null });
    const c = challenge('c', 0, 7, null, { friendsIn: ['friend'], participants: [person('stranger'), person('me'), person('friend'), person('late', true), person('gone')] });
    const people = Object.fromEntries(['me', 'stranger', 'friend', 'late'].map(id => [id, { name: id, avatar: 'owl', days: 0, week: 0 }]));
    expect(groupOf(c, { ...arena([c]), people }).map(p => p.userId)).toEqual(['friend', 'stranger']);
  });

  it('knows which of your challenges have not begun, the nearest first', () => {
    const waiting = challenge('waiting', 1, 7, []);
    waiting.participants[0].waiting = true;
    const list = [challenge('later', 5, 7, []), challenge('soon', 1, 7, []), challenge('today', 0, 7, []), challenge('not mine', 1, 7), waiting];
    expect(myUpcoming(arena(list)).map(c => c.id)).toEqual(['soon', 'later']);
  });

  it('opens the next step after 7 days in 10, and for everyone on its first day', () => {
    expect([1, 7, 10, 21, 30, 90].map(daysToOpenNext)).toEqual([1, 5, 7, 15, 21, 63]);
    const days = (n: number) => Array.from({ length: n }, (_, i) => addDays(TODAY, i - 6));
    const inSeries = (step: number) => ({ seriesId: 's', step });
    const run = (done: number, startsIn: number) => {
      const second = challenge('second', startsIn, 30, null, inSeries(2));
      return lockedBy(second, arena([second, challenge('first', -6, 7, days(done), inSeries(1))]))?.id ?? null;
    };
    expect([run(4, 1), run(5, 1), run(0, 0)]).toEqual(['first', null, null]);
  });

  it('splits a long challenge into stations of 30 days', () => {
    const start = -35;
    const c = challenge('long', start, 66, []);
    const days = Array.from({ length: 24 }, (_, i) => addDays(TODAY, start + i));
    expect(stationsOf(c, [...days, TODAY], arena([c]))).toEqual([
      { days: 30, done: 24, state: 'DONE' },
      { days: 36, done: 1, state: 'NOW' }
    ]);
    expect(stationsOf(c, days.slice(0, 5), arena([c]))[0].state).toBe('MISSED');
    expect(stationsOf(challenge('m', 0, 30), [], arena([]))).toEqual([]);
  });

  it('offers only ready challenges that follow the starting rules', () => {
    const { rules } = arena([]);
    for (const p of PRESETS) {
      expect(p.tasks.length, p.title).toBeLessThanOrEqual(p.isRoutine ? 5 : rules[tierOf(p.days).id].tasks);
      expect(p.privateTasks?.length ?? 0, p.title).toBeLessThanOrEqual(p.isRoutine ? 3 : 0);
    }
    for (const s of SERIES_PRESETS) {
      expect(s.title.length).toBeLessThanOrEqual(40);
      expect(s.steps.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('Arena kits', () => {
  it('has one ready challenge of each length, shortest first', () => {
    for (const kit of KIT_PRESETS) expect(kit.parts.map(p => tierOf(p.days).id)).toEqual(['SHORT', 'MEDIUM', 'LONG']);
  });

  it('allows one of each length together, and counts a full day only when all three are finished', () => {
    const short = challenge('s', 0, 7, [TODAY]), medium = challenge('m', 0, 21, [TODAY]), long = challenge('l', 0, 60, [TODAY]);
    expect([short, medium, long].map(c => busyUntil(c, arena([short, medium, long])))).toEqual([null, null, null]);
    expect(isFullDay(TODAY, arena([short, medium, long]))).toBe(true);
    expect(isFullDay(TODAY, arena([short, medium, challenge('l', 0, 60, [])]))).toBe(false);
    expect(isFullDay(TODAY, arena([short, challenge('s2', 0, 7, [TODAY]), long]))).toBe(false);
  });
});
