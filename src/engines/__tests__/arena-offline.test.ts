import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arenaApi, OfflineError, type ArenaState } from '../../arena/api';
import { keepTick, sendTick, waitingTicks } from '../../arena/outbox';
import { dropSession, forgetState, keepState, keptUser, onThisDay, readState } from '../../arena/saved';
import { supabase } from '../../lib/supabase';

const state = {
  me: 'me', today: '2027-01-08', yesterdayOpen: false, // a Friday
  ownTasks: [{ id: 'own', title: 'x', done: false, earns: true }],
  people: { me: { name: 'كريم', avatar: 'owl', days: 3, week: 90 } },
  challenges: [{ id: 'a', startDate: '2027-01-05', cheersToday: [{ from: 'x', to: 'me' }] }]
} as unknown as ArenaState;
const useScript = (name: string) => vi.stubGlobal('document', { querySelector: () => ({ src: `https://mirmah.test/assets/index-${name}.js` }) });

describe('what is kept on the phone', () => {
  let kept: Record<string, string>;
  const signIn = (id: string) => (kept['sb-x-auth-token'] = JSON.stringify({ user: { id } }));
  beforeEach(() => {
    kept = {};
    vi.stubGlobal('localStorage', new Proxy(kept, {
      get: (all, key: string) =>
        ({ getItem: (k: string) => all[k] ?? null, setItem: (k: string, v: string) => void (all[k] = v), removeItem: (k: string) => void delete all[k] })[key as 'getItem']
    }));
    useScript('A');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('gives back the last state, but never to another version, nor to someone else', () => {
    expect(readState()).toBeNull();
    keepState(state);
    expect(readState()).toBeNull(); // Signed out.
    signIn('other');
    expect(readState()).toBeNull();
    signIn('me');
    expect(readState()).toEqual(state);
    useScript('B');
    expect(readState()).toBeNull();
    useScript('A');
    forgetState();
    expect([readState(), Object.keys(kept)]).toEqual([null, ['sb-x-auth-token']]);
    kept.mermah_last_v1 = '{broken';
    expect(readState()).toBeNull();
  });

  it('knows a kept session without the network, and can drop it', () => {
    expect(keptUser()).toBeNull();
    signIn('me');
    Object.assign(kept, { 'sb-x-auth-token-code-verifier': 'y', mermah_look: 'night' });
    expect(keptUser()).toBe('me');
    dropSession();
    expect(Object.keys(kept)).toEqual(['mermah_look']);
  });

  it('keeps a tick made before the session is renewed, and does not wait on a phone with no connection', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rpc = vi.spyOn(supabase!, 'rpc');
    const tick = { id: '1', user: 'me', challenge: 'a', day: '2027-01-08', task: 't1', done: true };
    keepTick(tick);
    for (const code of ['', '42501', 'PGRST301', 'PGRST303']) {
      rpc.mockResolvedValueOnce({ data: null, error: { code, message: 'permission denied' } } as never);
      expect(await sendTick(tick), code).toBe(false);
      expect(waitingTicks('me')).toHaveLength(1);
    }
    rpc.mockClear();
    vi.stubGlobal('navigator', { onLine: false });
    await expect(arenaApi.state()).rejects.toBeInstanceOf(OfflineError);
    expect(rpc).not.toHaveBeenCalled();
    vi.stubGlobal('navigator', { onLine: true });
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'DAY_CLOSED' } } as never);
    await expect(sendTick(tick)).rejects.toThrow('اليوم ده اتقفل');
    expect(waitingTicks('me')).toEqual([]);
  });
});

describe('the day when it opens without a connection', () => {
  it('moves to today in Cairo, and yesterday stays open until noon', () => {
    const morning = onThisDay(state, new Date('2027-01-09T08:00:00Z')); // Saturday, 10:00 in Cairo
    expect([morning.today, morning.yesterdayOpen]).toEqual(['2027-01-09', true]);
    expect([morning.ownTasks, morning.challenges[0].cheersToday, morning.people.me.week, morning.people.me.days]).toEqual([[], [], 0, 3]);
    expect(onThisDay(state, new Date('2027-01-09T10:00:00Z')).yesterdayOpen).toBe(false);
    expect(onThisDay(state, new Date('2027-01-08T22:30:00Z')).today).toBe('2027-01-09'); // Already past midnight in Cairo.
    expect(onThisDay({ ...state, today: '2027-01-06' }, new Date('2027-01-08T15:00:00Z')).people.me.week).toBe(90);
  });

  it('changes nothing on the same day, nor when the clock of the phone is behind', () => {
    expect(onThisDay(state, new Date('2027-01-08T15:00:00Z'))).toBe(state);
    expect(onThisDay(state, new Date('2027-01-08T06:00:00Z'))).toMatchObject({ yesterdayOpen: true, ownTasks: state.ownTasks });
    expect(onThisDay(state, new Date('2026-12-01T06:00:00Z'))).toBe(state);
  });
});

describe('the worker that opens the page', () => {
  const PAGE = '<script src="/assets/index-NEW.js"></script>';
  const source = readFileSync('arena/sw.js', 'utf8').replace('__VERSION__', 'v2').replace('__SCRIPT__', '/assets/index-NEW.js').replace("['__FILES__']", '["/assets/index-NEW.js"]');

  function worker(net: (path: string) => Promise<Response>) {
    const listeners: Record<string, (event: unknown) => void> = {};
    const stores = new Map<string, Map<string, Response>>([['mermah-v1', new Map([['/', new Response('old page')]])], ['other', new Map()]]);
    const open = async (name: string) => {
      const store = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
      return { put: async (key: string, value: Response) => void store.set(key, value) };
    };
    const pathOf = (r: string | { url: string }) => (typeof r === 'string' ? r : new URL(r.url).pathname);
    runInNewContext(source, {
      self: { addEventListener: (name: string, fn: (event: unknown) => void) => (listeners[name] = fn), skipWaiting: () => {}, location: { origin: 'https://mirmah.test' } },
      caches: { open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name), match: async (key: string) => [...stores.values()].map(s => s.get(key)).find(Boolean)?.clone() },
      fetch: (r: string | { url: string }) => net(pathOf(r)),
      URL, Promise, Error, setTimeout: (fn: () => void) => setTimeout(fn, 20)
    });
    const life = (name: string) => new Promise<void>((done, fail) => listeners[name]({ waitUntil: (work: Promise<unknown>) => work.then(() => done(), fail) }));
    /** null when the worker leaves the request alone. */
    const ask = (path: string, more: object = {}) => {
      let answer: Promise<Response> | null = null;
      listeners.fetch({ request: { url: `https://mirmah.test${path}`, method: 'GET', mode: 'cors', ...more }, respondWith: (r: Promise<Response>) => (answer = r) });
      return answer as Promise<Response> | null;
    };
    return { life, ask, stores };
  }
  const site = async (path: string) => (path === '/' ? new Response(PAGE) : new Response('code', { headers: { 'content-type': 'text/javascript' } }));
  const open = { mode: 'navigate' };

  it('keeps its own version whole and removes older ones only', async () => {
    const w = worker(site);
    await w.life('install');
    await w.life('activate');
    expect([...w.stores.keys()].sort()).toEqual(['mermah-v2', 'other']);
    expect([...w.stores.get('mermah-v2')!.keys()]).toEqual(['/assets/index-NEW.js', '/']);
  });

  it('refuses a page of another version, and a file the site does not have', async () => {
    await expect(worker(async () => new Response('<script src="/assets/index-OTHER.js">')).life('install')).rejects.toThrow('Not this version');
    await expect(worker(async () => new Response(PAGE, { headers: { 'content-type': 'text/html' } })).life('install')).rejects.toThrow('Missing');
  });

  it('opens the newest page, or the kept one when the connection is cut, slow or the site is down', async () => {
    let net = site;
    const w = worker(path => net(path));
    await w.life('install');
    await w.life('activate');
    net = async () => new Response('newest');
    expect(await (await w.ask('/', open)!).text()).toBe('newest');
    for (const broken of [async () => { throw new TypeError('cut'); }, () => new Promise<Response>(() => {}), async () => new Response('', { status: 503 })]) {
      net = broken;
      expect(await (await w.ask('/', open)!).text()).toBe(PAGE);
      expect(await (await w.ask('/assets/index-NEW.js')!).text()).toBe('code');
    }
  });

  it('leaves the data, other sites and the look for a newer version alone', () => {
    const w = worker(site);
    expect([w.ask('/'), w.ask('/api/hijri?day=x'), w.ask('/', { method: 'POST', mode: 'navigate' }), w.ask('/x', { url: 'https://db.test/rest/v1/rpc/arena_state' })]).toEqual([null, null, null, null]);
  });
});
