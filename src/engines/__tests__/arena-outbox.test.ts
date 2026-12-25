import { beforeEach, describe, expect, it, vi } from 'vitest';
import { arenaApi, OfflineError, type ArenaChallenge, type ArenaState } from '../../arena/api';
import { hasContact } from '../../arena/contact';
import { describeTiming } from '../../arena/ui';
import { applyTick, forgetTicks, keepTick, sendTick, waitingTicks, type Tick } from '../../arena/outbox';

const TODAY = '2027-01-10';
const make = (id: string, titles: string[], more: Partial<ArenaChallenge> = {}, joinedOn = TODAY): ArenaChallenge => ({
  id, title: id, icon: '🔥', createdBy: null, status: 'APPROVED', isWorship: false, seriesId: null, step: null, kitId: null, isRoutine: false, credit: null, peopleCount: 1, friendsIn: [],
  startDate: TODAY, durationDays: 10, tasks: titles.map((title, i) => ({ id: `t${i + 1}`, title })), cheersToday: [],
  participants: [{ userId: 'me', joinedOn, completedDays: [], sharesDetails: false, waiting: false, recentTasks: {} }],
  ...more
});
const arena = (challenges: ArenaChallenge[]): ArenaState => ({
  me: 'me', isOwner: false, isMember: true, today: TODAY, yesterdayOpen: false, entryCode: null, invite: null, inviteLimit: 2, friends: [], started: true, points: 0,
  ownTasks: [{ id: 'own', title: 'x', done: false, earns: true }], series: {}, kits: {}, past: [], hasRecovery: true, removed: null, people: {}, challenges,
  rules: { SHORT: { slots: 1, tasks: 3 }, MEDIUM: { slots: 1, tasks: 2 }, LONG: { slots: 1, tasks: 1 } }
});
const tick = (more: Partial<Tick> = {}): Tick => ({ id: crypto.randomUUID(), user: 'me', challenge: 'a', day: TODAY, task: 't1', done: true, ...more });
const doneIn = (state: ArenaState, id: string) => state.challenges.find(c => c.id === id)!.participants[0].recentTasks?.[TODAY] ?? [];

describe('Arena ticks', () => {
  it('ticks the same task in other challenges and earns its 10 points once', () => {
    const start = arena([make('a', ['read', 'walk']), make('b', ['read'])]);
    const after = applyTick(start, tick());
    expect([doneIn(after, 'a'), doneIn(after, 'b')]).toEqual([['t1'], ['t1']]);
    expect(after.points).toBe(30); // 10 for the task and 20 for finishing b's day
    const back = applyTick(after, tick({ done: false }));
    expect(back.points).toBe(0);
    expect(doneIn(back, 'b')).toEqual([]);
  });

  it('never links worship with a challenge others can see, nor a day before joining', () => {
    const after = applyTick(arena([make('a', ['read'], { isWorship: true }), make('b', ['read']), make('c', ['read'], { isWorship: true }, '2027-01-11')]), tick());
    expect([doneIn(after, 'a'), doneIn(after, 'b'), doneIn(after, 'c')]).toEqual([['t1'], [], []]);
  });

  it('changes nothing when the server already has the tick', () => {
    const once = applyTick(arena([make('a', ['read'])]), tick());
    expect(applyTick(once, tick())).toBe(once);
    const own = tick({ challenge: null, task: 'own' });
    expect(applyTick(applyTick(once, own), own).points).toBe(once.points + 10);
  });
});

describe('Ticks without a connection', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.restoreAllMocks();
  });

  it('keeps the last tap until the server has it, for its own person only', async () => {
    const check = vi.spyOn(arenaApi, 'check').mockRejectedValue(new OfflineError('offline'));
    const first = tick(), last = tick({ done: false });
    keepTick(first);
    keepTick(last);
    expect(waitingTicks('me')).toEqual([last]);
    expect(waitingTicks('someone else')).toEqual([]);
    expect(await sendTick(last)).toBe(false);
    expect(waitingTicks('me')).toHaveLength(1);
    check.mockResolvedValue(undefined);
    expect(await sendTick(last)).toBe(true);
    expect(waitingTicks('me')).toEqual([]);
  });

  it('forgets the ticks of a deleted account only', () => {
    keepTick(tick());
    keepTick(tick({ user: 'other' }));
    forgetTicks('me');
    expect(waitingTicks('me')).toEqual([]);
    expect(waitingTicks('other')).toHaveLength(1);
  });

  it('drops a tick the server refuses, and says why', async () => {
    vi.spyOn(arenaApi, 'check').mockRejectedValue(new Error('closed'));
    const late = tick();
    keepTick(late);
    await expect(sendTick(late)).rejects.toThrow('closed');
    expect(waitingTicks('me')).toEqual([]);
  });

  it('does not lose a newer tap when an older one finishes sending', async () => {
    vi.spyOn(arenaApi, 'check').mockResolvedValue(undefined);
    const older = tick(), newer = tick({ done: false });
    keepTick(newer);
    await sendTick(older);
    expect(waitingTicks('me')).toEqual([newer]);
  });
});

describe('Timing text', () => {
  const running = { startDate: '2026-12-05', durationDays: 66 };
  it('counts from your own first day when you came late', () => {
    const text = (joinedOn: string) => {
      const c = make('a', ['read'], running, joinedOn);
      return describeTiming(c, arena([c]));
    };
    expect(text(TODAY)).toBe('بدأت النهارده، فاضل 30 يوم');
    expect(text('2027-01-08')).toBe('يومك 3، فاضل 30 يوم');
    expect(text('2026-12-05')).toBe('اليوم 37 من 66');
  });

  it('says what is left to someone who is not in it', () => {
    const c = make('a', ['read'], { ...running, participants: [] });
    expect(describeTiming(c, arena([c]))).toBe('شغّال دلوقتي، فاضل 30 يوم');
  });
});

describe('Contact details', () => {
  it('finds phone numbers however they are written, links and emails', () => {
    for (const text of ['01012345678', 'أحمد ٠١٠١٢٣٤٥٦٧٨', '010-1234 56.78', '+20 (10) 1234567', '0 1 0 1 2 3 4 5', 'wa.me/20101', 'https://x.y', 'a@b.co', 'insta.com']) expect(hasContact(text), text).toBe(true);
  });
  it('lets ordinary names and tasks through', () => {
    for (const text of ['أحمد محمد', 'Ahmed 2010', 'ليلى_7', '30 يوم مذاكرة', 'اقرا 10 صفحات من 9 لـ10', 'رمضان 2027', '10000 خطوة', 'O\'Brien; drop table x;--']) expect(hasContact(text), text).toBe(false);
  });
});
