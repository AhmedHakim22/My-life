import { arenaApi, OfflineError, type ArenaChallenge, type ArenaState } from './api';

/** The tasks that earn points and decide whether a day is finished. */
export const countedTasks = (c: Pick<ArenaChallenge, 'tasks'>) => c.tasks.filter(t => !t.private);

/** One tick, kept on this phone until the server has it. `task` alone means a private task. */
export interface Tick {
  /** Tells a newer tap on the same task from the one being sent. */
  id: string;
  user: string;
  challenge: string | null;
  day: string;
  task: string;
  done: boolean;
}

const KEY = 'mermah_ticks_v1';

function read(): Tick[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function write(ticks: Tick[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ticks));
  } catch (e) {
    console.warn('Ticks cannot be kept on this device:', e);
  }
}

export const waitingTicks = (user: string): Tick[] => read().filter(t => t.user === user);

/** For a deleted account. */
export const forgetTicks = (user: string): void => write(read().filter(t => t.user !== user));

/** The last tap on a task replaces any older one that is still waiting. */
export function keepTick(tick: Tick): void {
  write([...read().filter(t => !(t.user === tick.user && t.challenge === tick.challenge && t.day === tick.day && t.task === tick.task)), tick]);
}

const dropTick = (tick: Tick): void => write(read().filter(t => t.id !== tick.id));

/** true when saved, false when there is no connection and it stays kept. Throws when the server refuses it. */
export async function sendTick(tick: Tick): Promise<boolean> {
  try {
    if (tick.challenge) await arenaApi.check(tick.challenge, tick.day, tick.task, tick.done);
    else await arenaApi.checkOwnTask(tick.task, tick.done);
  } catch (e) {
    if (e instanceof OfflineError) return false;
    dropTick(tick);
    throw e;
  }
  dropTick(tick);
  return true;
}

/**
 * Shows a tick before the server confirms it, by the server's own rules: the same words in your other
 * challenges are ticked too, and earn the 10 points of a task once.
 */
export function applyTick(state: ArenaState, tick: Tick): ArenaState {
  const { challenge: id, day, task, done } = tick;
  if (!id) {
    const own = state.ownTasks.find(t => t.id === task);
    if (!own || own.done === done) return state;
    return { ...state, points: state.points + (own.earns ? (done ? 10 : -10) : 0), ownTasks: state.ownTasks.map(t => (t === own ? { ...t, done } : t)) };
  }
  const from = state.challenges.find(c => c.id === id);
  const ticked = from?.tasks.find(t => t.id === task);
  if (!from || !ticked) return state;

  let points = 0;
  let changed = false;
  const challenges = state.challenges.map(c => {
    const mine = c.participants.find(p => p.userId === state.me);
    const last = Date.parse(c.startDate) + c.durationDays * 86400000;
    if (!mine || mine.waiting || c.status !== 'APPROVED' || c.isWorship !== from.isWorship || day < c.startDate || day < mine.joinedOn || Date.parse(day) >= last) return c;
    const before = mine.recentTasks?.[day] ?? [];
    const twins = c.tasks.filter(t => (c === from ? t.id === task : t.title === ticked.title && !t.private === !ticked.private) && before.includes(t.id) !== done).map(t => t.id);
    if (twins.length === 0) return c;
    changed = true;
    const after = done ? [...before, ...twins] : before.filter(t => !twins.includes(t));
    const isFinished = (ids: string[]) => countedTasks(c).every(t => ids.includes(t.id));
    const wasFull = isFinished(before);
    const isFull = isFinished(after);
    points += (isFull ? 20 : 0) - (wasFull ? 20 : 0);
    const me = {
      ...mine,
      recentTasks: { ...mine.recentTasks, [day]: after },
      completedDays: isFull ? [...mine.completedDays.filter(d => d !== day), day].sort() : mine.completedDays.filter(d => d !== day)
    };
    return { ...c, participants: c.participants.map(p => (p === mine ? me : p)) };
  });
  return changed ? { ...state, points: state.points + points + (ticked.private ? 0 : done ? 10 : -10), challenges } : state;
}
