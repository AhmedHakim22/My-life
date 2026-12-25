import type { ArenaState } from './api';
import { weekStart } from './compliance';
import { runningScript } from './version';

const KEY = 'mermah_last_v1';

/** The last thing the server said, so مِرماح opens without a connection. It goes at sign-out. */
export function keepState(state: ArenaState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ script: runningScript(), state }));
  } catch (e) {
    console.warn('The last state cannot be kept on this device:', e);
  }
}

/** null when there is none, when it belongs to someone else, or when another version kept it and its shape may differ. */
export function readState(): ArenaState | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return kept && kept.script === runningScript() && kept.state.me === keptUser() ? kept.state : null;
  } catch {
    return null;
  }
}

export function forgetState(): void {
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    console.warn('The last state was not removed:', e);
  }
}

const sessionKeys = () => Object.keys(localStorage).filter(key => key.startsWith('sb-'));

/** Who is signed in on this device, asked without the network. An old session cannot be renewed offline. */
export function keptUser(): string | null {
  try {
    const key = sessionKeys().find(k => k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key)!).user.id : null;
  } catch {
    return null;
  }
}

/** Signs out where the usual way needs a connection. */
export const dropSession = (): void => sessionKeys().forEach(key => localStorage.removeItem(key));

/** Moves a kept state to the day it is now in Cairo. A phone whose clock is behind changes nothing. */
export function onThisDay(state: ArenaState, now = new Date()): ArenaState {
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  if (today < state.today) return state;
  const yesterdayOpen = Number(now.toLocaleString('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' })) < 12;
  if (today === state.today) return state.yesterdayOpen === yesterdayOpen ? state : { ...state, yesterdayOpen };
  const isNewWeek = weekStart(today) !== weekStart(state.today);
  return {
    ...state,
    today,
    yesterdayOpen,
    ownTasks: [], // They are written for one day.
    challenges: state.challenges.map(c => ({ ...c, cheersToday: [] })),
    people: isNewWeek ? Object.fromEntries(Object.entries(state.people).map(([id, person]) => [id, { ...person, week: 0 }])) : state.people
  };
}
