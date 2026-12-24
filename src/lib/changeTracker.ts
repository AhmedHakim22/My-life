import type { Dexie } from 'dexie';

/**
 * Local change tracking for cloud sync.
 *
 * Every user write to a synced table is recorded here (which row, and when), so a
 * push uploads only what changed on THIS device. Writes that come from the cloud run
 * inside a transaction marked with `markRemoteTransaction` and are not recorded.
 *
 * Kept in localStorage because Dexie hooks cannot write to tables outside the
 * caller's transaction. Falls back to memory where localStorage is unavailable.
 */

type KeyTimes = Record<string, number>;
interface TrackerState {
  dirty: Record<string, KeyTimes>;
  deleted: Record<string, KeyTimes>;
}

const STATE_KEY = 'masaar_sync_changes_v2';
const REMOTE_FLAG = '__masaarRemote';

let state: TrackerState | null = null;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function' ? localStorage : null;
  } catch {
    return null;
  }
}

function load(): TrackerState {
  if (state) return state;
  try {
    const raw = storage()?.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = { dirty: parsed.dirty || {}, deleted: parsed.deleted || {} };
      return state;
    }
  } catch {
    // Corrupt state: start clean, the next pull reconciles by timestamp.
  }
  state = { dirty: {}, deleted: {} };
  return state;
}

let saveQueued = false;
function save(): void {
  if (saveQueued) return;
  saveQueued = true;
  // One write per batch: a bulkPut fires the hook once per row.
  queueMicrotask(() => {
    saveQueued = false;
    try {
      storage()?.setItem(STATE_KEY, JSON.stringify(load()));
    } catch (e) {
      console.warn('Could not persist sync change list:', e);
    }
  });
}

/** Stable string form of a primary key (compound keys become JSON). */
export function keyToString(key: unknown): string {
  return Array.isArray(key) ? JSON.stringify(key) : String(key);
}

export function stringToKey(key: string): any {
  return key.startsWith('[') ? JSON.parse(key) : key;
}

export function markDirty(table: string, key: string, at: number = Date.now()): void {
  const s = load();
  (s.dirty[table] ||= {})[key] = at;
  if (s.deleted[table]) delete s.deleted[table][key];
  save();
}

export function markDeleted(table: string, key: string, at: number = Date.now()): void {
  const s = load();
  (s.deleted[table] ||= {})[key] = at;
  if (s.dirty[table]) delete s.dirty[table][key];
  save();
}

export function getDirty(table: string): KeyTimes {
  return { ...(load().dirty[table] || {}) };
}

export function getDeleted(table: string): KeyTimes {
  return { ...(load().deleted[table] || {}) };
}

/** Clears entries only if they did not change again while the upload was running. */
export function clearDirty(table: string, seen: KeyTimes): void {
  const current = load().dirty[table];
  if (!current) return;
  for (const [key, at] of Object.entries(seen)) {
    if (current[key] === at) delete current[key];
  }
  save();
}

export function clearDeleted(table: string, seen: KeyTimes): void {
  const current = load().deleted[table];
  if (!current) return;
  for (const [key, at] of Object.entries(seen)) {
    if (current[key] === at) delete current[key];
  }
  save();
}

export function countPendingChanges(): number {
  const s = load();
  return [...Object.values(s.dirty), ...Object.values(s.deleted)]
    .reduce((sum, keys) => sum + Object.keys(keys).length, 0);
}

export function resetChangeTracker(): void {
  state = { dirty: {}, deleted: {} };
  save();
}

/** Marks the current Dexie transaction as cloud-originated so its writes are not re-uploaded. */
export function markRemoteTransaction(tx: unknown): void {
  (tx as Record<string, unknown>)[REMOTE_FLAG] = true;
}

function isRemote(tx: unknown): boolean {
  return Boolean(tx && (tx as Record<string, unknown>)[REMOTE_FLAG]);
}

const installed = new WeakSet<Dexie>();

export function installChangeTracking(db: Dexie, tables: readonly string[]): void {
  if (installed.has(db)) return;
  installed.add(db);

  for (const name of tables) {
    const table = db.table(name);
    const stamps = name !== 'tombstones';

    table.hook('creating', function (primKey, obj: any, tx) {
      if (isRemote(tx)) return;
      if (stamps && !obj.updatedAt) obj.updatedAt = new Date().toISOString();
      markDirty(name, keyToString(primKey));
    });

    table.hook('updating', function (mods: any, primKey, _obj, tx) {
      if (isRemote(tx) || Object.keys(mods).length === 0) return undefined;
      markDirty(name, keyToString(primKey));
      // Several store actions update rows without touching updatedAt; without a fresh
      // stamp, another device could not tell which copy is newer.
      return stamps && !('updatedAt' in mods) ? { updatedAt: new Date().toISOString() } : undefined;
    });

    table.hook('deleting', function (primKey, _obj, tx) {
      if (isRemote(tx) || name === 'tombstones') return;
      markDeleted(name, keyToString(primKey));
    });
  }
}
