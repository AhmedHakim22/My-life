import { supabase, isSupabaseConfigured } from './supabase';
import { db } from '../db';
import { hasCloudSession } from './auth';
import {
  clearDeleted,
  clearDirty,
  getDeleted,
  getDirty,
  installChangeTracking,
  keyToString,
  markDeleted,
  markDirty,
  markRemoteTransaction,
  stringToKey
} from './changeTracker';
import type { StudySession, Tombstone } from '../types';

/**
 * Transforms an object's keys from camelCase to snake_case for PostgreSQL.
 */
export function toSnakeCase(obj: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
    result[snakeKey] = value;
  }
  return result;
}

/**
 * Transforms an object's keys from snake_case to camelCase for TypeScript/Dexie.
 */
export function toCamelCase(obj: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    result[camelKey] = value;
  }
  return result;
}

export interface SyncStatus {
  isConfigured: boolean;
  isConnected: boolean;
  lastSyncedAt: string | null;
  pendingQueueCount: number;
  syncInProgress: boolean;
  errorMessage: string | null;
}

// Table mapping configuration (Canonical Dexie to Supabase tables)
export const TABLE_MAPPINGS = [
  { dexie: 'domains', remote: 'domains', pk: 'id' },
  { dexie: 'goals', remote: 'goals', pk: 'id' },
  { dexie: 'goalMilestones', remote: 'goal_milestones', pk: 'id' },
  { dexie: 'goalLinks', remote: 'goal_links', pk: 'id' },
  { dexie: 'categories', remote: 'categories', pk: 'id' },
  { dexie: 'skills', remote: 'skills', pk: 'id' },
  { dexie: 'learningResources', remote: 'learning_resources', pk: 'id' },
  { dexie: 'bookDetails', remote: 'book_details', pk: 'resource_id' },
  { dexie: 'readingSessions', remote: 'reading_sessions', pk: 'id' },
  { dexie: 'courseDetails', remote: 'course_details', pk: 'resource_id' },
  { dexie: 'courseModules', remote: 'course_modules', pk: 'id' },
  { dexie: 'courseLessons', remote: 'course_lessons', pk: 'id' },
  { dexie: 'skillResources', remote: 'skill_resources', pk: 'skill_id,resource_id' },
  { dexie: 'skillEvidence', remote: 'skill_evidence', pk: 'id' },
  { dexie: 'universitySubjects', remote: 'university_subjects', pk: 'id' },
  { dexie: 'studySessions', remote: 'study_sessions', pk: 'id' },
  { dexie: 'timetableSlots', remote: 'timetable_slots', pk: 'id' },
  { dexie: 'academicQuizzes', remote: 'academic_quizzes', pk: 'id' },
  { dexie: 'academicAssignments', remote: 'academic_assignments', pk: 'id' },
  { dexie: 'studentActivities', remote: 'student_activities', pk: 'id' },
  { dexie: 'tasks', remote: 'tasks', pk: 'id' },
  { dexie: 'taskPostponements', remote: 'task_postponements', pk: 'id' },
  { dexie: 'habits', remote: 'habits', pk: 'id' },
  { dexie: 'habitLogs', remote: 'habit_logs', pk: 'id' },
  { dexie: 'xpTransactions', remote: 'xp_transactions', pk: 'id' },
  { dexie: 'journalEntries', remote: 'journal_entries', pk: 'id' },
  { dexie: 'intentions', remote: 'intentions', pk: 'id' },
  { dexie: 'goalIntentions', remote: 'goal_intentions', pk: 'id' },
  { dexie: 'worshipLogs', remote: 'worship_logs', pk: 'id' },
  { dexie: 'quranLogs', remote: 'quran_logs', pk: 'id' },
  { dexie: 'qiyamSessions', remote: 'qiyam_sessions', pk: 'id' },
  { dexie: 'movementLogs', remote: 'movement_logs', pk: 'id' },
  { dexie: 'workoutLogs', remote: 'workout_logs', pk: 'id' },
  { dexie: 'availabilityRules', remote: 'availability_rules', pk: 'id' },
  { dexie: 'scheduleBlocks', remote: 'schedule_blocks', pk: 'id' },
  { dexie: 'schedulePlans', remote: 'schedule_plans', pk: 'id' },
  { dexie: 'weeklyItems', remote: 'weekly_items', pk: 'id' },
  { dexie: 'challenges', remote: 'challenges', pk: 'id' },
  { dexie: 'challengeLogs', remote: 'challenge_logs', pk: 'id' }
] as const;

/**
 * Check if remote Supabase database has the schema created and is responding.
 */
export async function checkSupabaseConnection(): Promise<{ connected: boolean; tablesFound: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { connected: false, tablesFound: false, error: 'Supabase credentials missing' };
  }

  try {
    const { error } = await supabase.from('tasks').select('id').limit(1);
    if (error) {
      if (error.code === '42P01' || error.message.includes('schema cache') || error.message.includes('not find')) {
        return { connected: true, tablesFound: false, error: 'Database connected, but schema needs to be executed' };
      }
      return { connected: false, tablesFound: false, error: error.message };
    }
    return { connected: true, tablesFound: true };
  } catch (err: any) {
    return { connected: false, tablesFound: false, error: err.message || 'Network error' };
  }
}

/**
 * Auto-healing upsert that dynamically retries if remote schema is missing a column
 * (e.g. newly added columns like focus or hall in university_subjects),
 * and detects if the table itself is not yet created in PostgreSQL.
 */
async function upsertWithAutoHealing(
  table: string,
  records: Record<string, any>[],
  pk?: string
): Promise<{ success: boolean; isMissingTable?: boolean; error?: string }> {
  if (!supabase) return { success: false, error: 'Supabase client not initialized' };

  let payloads = [...records];
  const conflictTarget = pk && !pk.includes(',') ? pk : undefined;

  for (let attempt = 0; attempt < 25; attempt++) {
    const { error } = await supabase
      .from(table)
      .upsert(payloads, conflictTarget ? { onConflict: conflictTarget } : undefined);

    if (!error) return { success: true };

    // 1. Table missing on remote
    if (
      error.code === '42P01' || 
      error.code === 'PGRST205' || 
      error.message.includes('Could not find the table') ||
      (error.message.includes('schema cache') && !error.message.includes('column'))
    ) {
      return { success: false, isMissingTable: true, error: error.message };
    }

    // 2. Column missing on remote table (PGRST204 or 42703) - auto-peel and retry!
    if (
      error.code === 'PGRST204' || 
      error.code === '42703' || 
      error.message.includes('Could not find the') || 
      error.message.includes('does not exist')
    ) {
      const match = error.message.match(/Could not find the '([^']+)' column/) ||
                    error.message.match(/column [^.]+\.([a-zA-Z0-9_]+) does not exist/);
      if (match && match[1]) {
        const missingCol = match[1];
        payloads = payloads.map(p => {
          const clone = { ...p };
          delete clone[missingCol];
          return clone;
        });
        continue;
      }
    }

    // 3. Foreign key violation (23503) - detach missing parent relation and retry!
    if (error.code === '23503' || error.message.includes('foreign key constraint')) {
      const match = error.message.match(/violates foreign key constraint "([^"]+)"/);
      if (match && match[1]) {
        const constraint = match[1];
        const colMatch = constraint.replace(/^[^_]+_/, '').replace(/_fkey$/, '');
        payloads = payloads.map(p => {
          const clone = { ...p };
          delete clone[colMatch];
          return clone;
        });
        continue;
      }
    }

    return { success: false, error: error.message };
  }

  return { success: false, error: 'Max retry attempts reached' };
}

export interface SyncPushResult {
  success: boolean;
  syncedCount: number;
  failedTables: { table: string; error: string }[];
  missingTables: string[];
  error?: string;
}

export interface SyncPullResult {
  success: boolean;
  count: number;
  failedTables: { table: string; error: string }[];
  error?: string;
}

export const SHADOW_SYNC_COLLECTIONS = [
  'tombstones',
  'studySessions',
  'worshipLogs',
  'quranLogs',
  'qiyamSessions',
  'timetableSlots',
  'academicQuizzes',
  'academicAssignments',
  'studentActivities',
  'challenges',
  'challengeLogs',
  'movementLogs',
  'workoutLogs',
  'availabilityRules',
  'scheduleBlocks',
  'schedulePlans',
  'weeklyItems',
  'intentions',
  'goalIntentions',
  'domains',
  'categories',
  'goalMilestones',
  'goalLinks',
  'courseModules',
  'courseLessons'
] as const;

export const SHADOW_STATE_ROW_ID = 'sys-shadow-state-sync';

/**
 * Non-destructive reconciliation for StudySession records.
 * Guarantees that completed checkmarks (materialReady, studyDone, etc.) and lectureNumber
 * are NEVER wiped by remote pulls with missing columns, un-timestamped nulls, or stale snapshots.
 */
export function mergeStudySessionRecord(
  existing: StudySession | undefined,
  incoming: Partial<StudySession>
): StudySession {
  if (!existing) {
    return {
      id: incoming.id || `session-${Date.now()}`,
      subjectId: incoming.subjectId || '',
      type: incoming.type || 'LECTURE',
      title: incoming.title || 'محاضرة بدون عنوان',
      lectureNumber: incoming.lectureNumber && incoming.lectureNumber > 0 ? incoming.lectureNumber : 1,
      status: incoming.status || 'STUDIED',
      materialReady: incoming.materialReady === true,
      studyDone: incoming.studyDone === true,
      reviseDone: incoming.reviseDone === true,
      solveDone: incoming.solveDone === true,
      priority: incoming.priority || 'Normal',
      notes: incoming.notes,
      fsrsStability: incoming.fsrsStability || 0,
      fsrsDifficulty: incoming.fsrsDifficulty || 0,
      fsrsLastReview: incoming.fsrsLastReview,
      fsrsNextReview: incoming.fsrsNextReview,
      submittedDate: incoming.submittedDate,
      updatedAt: incoming.updatedAt || new Date().toISOString()
    };
  }

  const existingTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
  const incomingTime = incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0;
  const incomingIsStrictlyNewer = incomingTime > 0 && incomingTime > existingTime;

  const mergeCheck = (
    existingVal: boolean | undefined,
    incomingVal: boolean | undefined | null
  ): boolean => {
    if (incomingIsStrictlyNewer && incomingVal !== undefined && incomingVal !== null) {
      return Boolean(incomingVal);
    }
    // Truth preservation (OR-Set): if either local or incoming is true, keep true!
    return Boolean(existingVal || incomingVal);
  };

  const merged: StudySession = {
    ...existing,
    ...incoming,
    id: existing.id,
    subjectId: incoming.subjectId || existing.subjectId,
    type: incoming.type || existing.type,
    title: incoming.title || existing.title,
    lectureNumber: (existing.lectureNumber && existing.lectureNumber > 0)
      ? existing.lectureNumber
      : (incoming.lectureNumber && incoming.lectureNumber > 0 ? incoming.lectureNumber : 1),
    materialReady: mergeCheck(existing.materialReady, incoming.materialReady),
    studyDone: mergeCheck(existing.studyDone, incoming.studyDone),
    reviseDone: mergeCheck(existing.reviseDone, incoming.reviseDone),
    solveDone: mergeCheck(existing.solveDone, incoming.solveDone),
    priority: incoming.priority || existing.priority || 'Normal',
    notes: incoming.notes || existing.notes,
    status: (incomingIsStrictlyNewer && incoming.status) ? incoming.status : (existing.status || incoming.status || 'STUDIED'),
    fsrsStability: incoming.fsrsStability ?? existing.fsrsStability,
    fsrsDifficulty: incoming.fsrsDifficulty ?? existing.fsrsDifficulty,
    fsrsLastReview: incoming.fsrsLastReview || existing.fsrsLastReview,
    fsrsNextReview: incoming.fsrsNextReview || existing.fsrsNextReview,
    submittedDate: incoming.submittedDate || existing.submittedDate,
    updatedAt: incomingIsStrictlyNewer ? incoming.updatedAt! : (existing.updatedAt || new Date().toISOString())
  };

  return merged;
}

/* ============================================================
   Reconciliation rules (shared by pull, push and realtime)
   ============================================================ */

const SHADOW_SET = new Set<string>(SHADOW_SYNC_COLLECTIONS);
const SYNCED_TABLES = [...new Set<string>([...TABLE_MAPPINGS.map(m => m.dexie), 'tombstones'])];
installChangeTracking(db, SYNCED_TABLES);

type Row = Record<string, any>;
type Mapping = (typeof TABLE_MAPPINGS)[number];

/** Fields the user can clear. A cleared field is sent as null, otherwise the cloud would keep the old value. */
const CLEARABLE_FIELDS: Record<string, string[]> = {
  tasks: ['dueDate', 'goalId', 'skillId', 'studySessionId'],
  goals: ['targetDate', 'domainId', 'parentGoalId'],
  habits: ['lastCompletedDate'],
  universitySubjects: ['examDate', 'midExamDate', 'scheduleDescription'],
  studySessions: ['notes']
};

const missingRemoteTables = new Set<string>();
let hasPulledThisSession = false;
let cloudIsEmpty = false;
let syncChain: Promise<unknown> = Promise.resolve();

/** Pulls, pushes and realtime events run one at a time, so they never overwrite each other. */
function runExclusive<T>(work: () => Promise<T>): Promise<T> {
  const next = syncChain.then(work, work);
  syncChain = next.catch(() => undefined);
  return next;
}

/** True only after a successful pull proved that the account has no goals yet. */
export function isCloudKnownEmpty(): boolean {
  return hasPulledThisSession && cloudIsEmpty;
}

function timeOf(value: unknown): number {
  const t = value ? new Date(value as string).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
}

function rowTime(row: Row): number {
  return timeOf(row.updatedAt) || timeOf(row.createdAt);
}

function rowKey(dexieTable: string, row: Row): string {
  const keyPath = db.table(dexieTable).schema.primKey.keyPath;
  return Array.isArray(keyPath) ? JSON.stringify(keyPath.map(k => row[k])) : String(row[keyPath as string]);
}

function isMissingTableError(error: { code?: string; message: string }): boolean {
  return error.code === '42P01' ||
    error.code === 'PGRST205' ||
    error.message.includes('Could not find the table') ||
    (error.message.includes('schema cache') && !error.message.includes('column'));
}

/**
 * Chooses which copy of a row survives. The newer `updatedAt` wins as a whole; the local
 * copy wins ties. Without comparable timestamps, an unsynced local edit wins.
 */
export function resolveRow(dexieTable: string, local: Row | undefined, remote: Row, localIsDirty: boolean): Row {
  if (!local) return remote;
  const localTime = timeOf(local.updatedAt);
  const remoteTime = timeOf(remote.updatedAt);
  if (localTime && remoteTime) {
    if (remoteTime <= localTime) return local;
    if (SHADOW_SET.has(dexieTable)) return remote; // Combined-row records are always complete.
    // A null means "cleared" only for fields we send as null; elsewhere the cloud just lacks the value.
    const clearable = CLEARABLE_FIELDS[dexieTable] || [];
    const incoming = Object.fromEntries(Object.entries(remote).filter(([field, v]) =>
      (v !== null && v !== undefined) || clearable.includes(field)));
    return { ...local, ...incoming };
  }
  if (localIsDirty || localTime) return local;
  if (dexieTable === 'studySessions') {
    return mergeStudySessionRecord(local as StudySession, remote as Partial<StudySession>);
  }
  // Remote age unknown: never let an empty cloud column erase a local value.
  const known = Object.fromEntries(Object.entries(remote).filter(([, v]) => v !== null && v !== undefined));
  return { ...local, ...known };
}

/** Latest deletion time per entity, including deletions not uploaded yet. */
async function loadDeletionTimes(): Promise<Map<string, number>> {
  const times = new Map<string, number>();
  for (const tomb of await db.tombstones.toArray()) {
    times.set(tomb.entityId, Math.max(times.get(tomb.entityId) || 0, timeOf(tomb.deletedAt)));
  }
  for (const name of SYNCED_TABLES) {
    for (const [key, at] of Object.entries(getDeleted(name))) {
      times.set(key, Math.max(times.get(key) || 0, at));
    }
  }
  return times;
}

/** Writes cloud rows locally. Returns the keys of cloud rows that were deleted here and must be purged there. */
async function applyRemoteRows(dexieTable: string, rows: Row[], deletions: Map<string, number>): Promise<string[]> {
  const table = db.table(dexieTable);
  const dead: string[] = [];
  await db.transaction('rw', [table], async tx => {
    markRemoteTransaction(tx);
    const dirty = getDirty(dexieTable);
    for (const row of rows) {
      const key = rowKey(dexieTable, row);
      const deletedAt = deletions.get(key);
      if (deletedAt !== undefined && deletedAt >= rowTime(row)) {
        dead.push(key);
        continue;
      }
      const local = await table.get(stringToKey(key));
      if (!local && dexieTable === 'xpTransactions') {
        // The same achievement logged on two devices has two ids but one idempotency key.
        const twin = await table.where('idempotencyKey').equals(row.idempotencyKey).first();
        if (twin) continue;
      }
      const winner = resolveRow(dexieTable, local, row, key in dirty);
      if (winner !== local) await table.put(winner);
    }
  });
  return dead;
}

/** Removes local rows that were deleted on any device, unless they were edited after the deletion. */
async function purgeDeletedLocally(deletions: Map<string, number>): Promise<void> {
  if (deletions.size === 0) return;
  const keys = [...deletions.keys()].map(stringToKey);
  for (const { dexie } of TABLE_MAPPINGS) {
    const table = db.table(dexie);
    const isCompound = Array.isArray(table.schema.primKey.keyPath);
    const candidates = keys.filter(k => Array.isArray(k) === isCompound);
    if (candidates.length === 0) continue;
    await db.transaction('rw', [table], async tx => {
      markRemoteTransaction(tx);
      const dirty = getDirty(dexie);
      const rows = (await table.bulkGet(candidates)).filter(Boolean) as Row[];
      for (const row of rows) {
        const key = rowKey(dexie, row);
        const lastTouched = Math.max(rowTime(row), dirty[key] || 0);
        if (deletions.get(key)! >= lastTouched) {
          await table.delete(stringToKey(key));
          clearDirty(dexie, { [key]: dirty[key] });
        }
      }
    });
  }
}

/** Keeps one tombstone per entity, holding its latest deletion time. */
async function recordTombstones(items: { table: string; key: string; at: number }[]): Promise<void> {
  for (const { table, key, at } of items) {
    const existing = await db.tombstones.where('entityId').equals(key).first();
    if (existing && timeOf(existing.deletedAt) >= at) continue;
    await db.tombstones.put({
      ...(existing || { id: `tomb-${table}-${key}`, entityType: table, entityId: key }),
      deletedAt: new Date(at).toISOString()
    });
  }
}

/**
 * Records a deletion so it reaches the cloud and every other device.
 * The local row must already be deleted by the caller.
 */
export async function deleteRemoteEntity(dexieTable: string, recordId: string, _pkField = 'id'): Promise<void> {
  const now = Date.now();
  await recordTombstones([{ table: dexieTable, key: recordId, at: now }]);
  markDeleted(dexieTable, recordId, now);
  scheduleAutoPush();
}

/**
 * Merges the combined-state row into local tables, record by record.
 * Never clears a local table: deletions travel only as tombstones.
 */
export async function unpackShadowState(rawPayload: string | Record<string, any>): Promise<boolean> {
  try {
    const parsed = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    if (!parsed || !parsed.data) return false;

    const tombstones: Tombstone[] = Array.isArray(parsed.data.tombstones) ? parsed.data.tombstones : [];
    if (tombstones.length > 0) {
      await db.transaction('rw', [db.tombstones], async tx => {
        markRemoteTransaction(tx);
        for (const tomb of tombstones) {
          const local = await db.tombstones.get(tomb.id);
          if (!local || timeOf(tomb.deletedAt) > timeOf(local.deletedAt)) await db.tombstones.put(tomb);
        }
      });
    }

    const deletions = await loadDeletionTimes();
    for (const col of SHADOW_SYNC_COLLECTIONS) {
      const records = parsed.data[col];
      if (col === 'tombstones' || !Array.isArray(records) || records.length === 0) continue;
      await applyRemoteRows(col, records, deletions);
    }
    await purgeDeletedLocally(deletions);
    return true;
  } catch (e) {
    console.warn('Failed to unpack shadow state:', e);
    return false;
  }
}

/* ============================================================
   Push
   ============================================================ */

function toRemotePayload(dexieTable: string, row: Row): Row {
  const payload: Row = { ...row };
  for (const field of CLEARABLE_FIELDS[dexieTable] || []) {
    if (payload[field] === undefined) payload[field] = null;
  }
  return toSnakeCase(payload);
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Deletes rows from the cloud. A table that does not exist there has nothing to delete. */
async function deleteRemoteRows(mapping: Mapping, keys: string[]): Promise<string | null> {
  if (!supabase || keys.length === 0 || missingRemoteTables.has(mapping.remote)) return null;
  if (mapping.pk.includes(',')) {
    const columns = mapping.pk.split(',');
    for (const key of keys) {
      const values = stringToKey(key) as string[];
      const match = Object.fromEntries(columns.map((c, i) => [c, values[i]]));
      const { error } = await supabase.from(mapping.remote).delete().match(match);
      if (error && !isMissingTableError(error)) return error.message;
    }
    return null;
  }
  for (const part of chunk(keys, 100)) {
    const { error } = await supabase.from(mapping.remote).delete().in(mapping.pk, part);
    if (error) {
      if (isMissingTableError(error)) {
        missingRemoteTables.add(mapping.remote);
        return null;
      }
      return error.message;
    }
  }
  return null;
}

/** Keys whose cloud copy is newer than ours, so ours must not be uploaded. */
async function findNewerInCloud(mapping: Mapping, rows: Row[]): Promise<Set<string>> {
  const newer = new Set<string>();
  if (!supabase || mapping.pk.includes(',')) return newer;
  const localTimes = new Map(rows.map(r => [rowKey(mapping.dexie, r), timeOf(r.updatedAt)]));
  for (const part of chunk([...localTimes.keys()], 100)) {
    const { data, error } = await supabase.from(mapping.remote).select(`${mapping.pk},updated_at`).in(mapping.pk, part);
    if (error) return newer; // No updated_at column on this table: nothing to compare.
    for (const remote of (data || []) as unknown as Row[]) {
      const key = String(remote[mapping.pk]);
      if (timeOf(remote.updated_at) > (localTimes.get(key) || 0)) newer.add(key);
    }
  }
  return newer;
}

async function readShadowRow(): Promise<{ content: string | null; error: string | null }> {
  const { data, error } = await supabase!.from('journal_entries').select('content').eq('id', SHADOW_STATE_ROW_ID).limit(1);
  if (error) return { content: null, error: error.message };
  return { content: ((data || [])[0] as Row | undefined)?.content ?? null, error: null };
}

async function pushShadowState(): Promise<{ count: number; error: string | null }> {
  // Read, merge, then write: another device may have saved since our last pull.
  const current = await readShadowRow();
  if (current.error) return { count: 0, error: current.error };
  if (current.content && !(await unpackShadowState(current.content))) {
    return { count: 0, error: 'تعذرت قراءة نسخة السحابة' };
  }

  const data: Record<string, Row[]> = {};
  let count = 0;
  for (const col of SHADOW_SYNC_COLLECTIONS) {
    data[col] = await db.table(col).toArray();
    count += data[col].length;
  }
  const now = new Date().toISOString();
  const { error } = await supabase!.from('journal_entries').upsert({
    id: SHADOW_STATE_ROW_ID,
    date: '2099-12-31',
    mode: 'SHADOW_STATE_SYNC',
    content: JSON.stringify({ version: 2, updatedAt: now, data }),
    tags: ['system', 'sync'],
    updated_at: now
  }, { onConflict: 'id' });
  return { count, error: error ? error.message : null };
}

/** Uploads what changed on this device, and nothing else. */
async function pushChanges(): Promise<SyncPushResult> {
  const failedTables: { table: string; error: string }[] = [];
  let syncedCount = 0;
  const fail = (error: string): SyncPushResult =>
    ({ success: false, syncedCount, failedTables, missingTables: [...missingRemoteTables], error });

  if (!isSupabaseConfigured || !supabase) return fail('سوبا بيز مش متصل');
  if (!(await hasCloudSession())) return fail('سجّل دخولك الأول عشان المزامنة تشتغل');

  // A device that has not seen the cloud's current state must not write to it.
  if (!hasPulledThisSession) {
    const pulled = await pullChanges();
    if (!pulled.success) return fail(pulled.error || 'تعذر قراءة السحابة قبل الرفع');
  }

  // 1. Deletions become tombstones first, so other devices learn about them.
  const pendingDeletes = new Map<string, Record<string, number>>();
  for (const { dexie } of TABLE_MAPPINGS) {
    const deleted = getDeleted(dexie);
    if (Object.keys(deleted).length === 0) continue;
    pendingDeletes.set(dexie, deleted);
    await recordTombstones(Object.entries(deleted).map(([key, at]) => ({ table: dexie, key, at })));
  }

  const shadowDirty = new Map<string, Record<string, number>>();
  for (const col of SHADOW_SYNC_COLLECTIONS) {
    const dirty = getDirty(col);
    if (Object.keys(dirty).length > 0) shadowDirty.set(col, dirty);
  }

  // 2. Combined-state row: tombstones plus collections without a complete table of their own.
  let shadowOk = true;
  if (shadowDirty.size > 0) {
    const shadow = await pushShadowState();
    if (shadow.error) {
      shadowOk = false;
      failedTables.push({ table: 'combined_state', error: shadow.error });
    } else {
      syncedCount += [...shadowDirty.values()].reduce((n, keys) => n + Object.keys(keys).length, 0);
    }
  }

  // 3. Remove deleted rows, only once their tombstones are safely stored. This runs before the
  // uploads because a re-logged achievement reuses the deleted row's unique idempotency key.
  if (shadowOk) {
    for (const mapping of [...TABLE_MAPPINGS].reverse()) {
      const deleted = pendingDeletes.get(mapping.dexie);
      if (!deleted) continue;
      const error = await deleteRemoteRows(mapping, Object.keys(deleted));
      if (error) failedTables.push({ table: mapping.remote, error });
      else {
        clearDeleted(mapping.dexie, deleted);
        syncedCount += Object.keys(deleted).length;
      }
    }
  }

  // 4. Changed rows, parents before children (TABLE_MAPPINGS order).
  const deletions = await loadDeletionTimes();
  for (const mapping of TABLE_MAPPINGS) {
    const isShadow = SHADOW_SET.has(mapping.dexie);
    const dirty = isShadow ? shadowDirty.get(mapping.dexie) || {} : getDirty(mapping.dexie);
    const keys = Object.keys(dirty);
    if (keys.length === 0) continue;
    if (missingRemoteTables.has(mapping.remote)) {
      // Unsent rows of a plain table stay pending until that table exists.
      if (isShadow && shadowOk) clearDirty(mapping.dexie, dirty);
      continue;
    }

    const table = db.table(mapping.dexie);
    let rows = ((await table.bulkGet(keys.map(stringToKey))).filter(Boolean) as Row[])
      .filter(r => !String(r.id ?? '').startsWith('sys-'));

    // A row restored after its deletion needs a stamp newer than the tombstone.
    for (const row of rows) {
      const key = rowKey(mapping.dexie, row);
      const deletedAt = deletions.get(key);
      if (deletedAt !== undefined && dirty[key] > deletedAt && rowTime(row) <= deletedAt) {
        row.updatedAt = new Date(dirty[key]).toISOString();
        await db.transaction('rw', [table], async tx => {
          markRemoteTransaction(tx);
          await table.put(row);
        });
      }
    }
    rows = rows.filter(r => (deletions.get(rowKey(mapping.dexie, r)) ?? -1) < rowTime(r) || !deletions.has(rowKey(mapping.dexie, r)));

    const newer = await findNewerInCloud(mapping, rows);
    if (newer.size > 0) {
      hasPulledThisSession = false; // Fetch the newer copies on the next sync.
      rows = rows.filter(r => !newer.has(rowKey(mapping.dexie, r)));
    }

    let error: string | null = null;
    for (const part of chunk(rows, 200)) {
      const res = await upsertWithAutoHealing(mapping.remote, part.map(r => toRemotePayload(mapping.dexie, r)), mapping.pk);
      if (res.isMissingTable) {
        missingRemoteTables.add(mapping.remote);
        break;
      }
      if (!res.success) {
        error = res.error || 'Unknown error';
        break;
      }
      if (!isShadow) syncedCount += part.length;
    }

    if (isShadow) {
      // The combined row is the source of truth here; the table copy only serves foreign keys.
      if (error) console.warn(`Table copy of ${mapping.remote} not updated:`, error);
      if (shadowOk) clearDirty(mapping.dexie, dirty);
    } else if (error) {
      failedTables.push({ table: mapping.remote, error });
    } else if (!missingRemoteTables.has(mapping.remote)) {
      clearDirty(mapping.dexie, dirty);
    }
  }
  if (shadowOk && shadowDirty.has('tombstones')) clearDirty('tombstones', shadowDirty.get('tombstones')!);

  if (failedTables.length > 0) {
    console.warn('Sync failed for:', failedTables);
    return fail(`فشلت مزامنة ${failedTables.length} جدول: ${failedTables.map(f => f.table).join(', ')}`);
  }
  return { success: true, syncedCount, failedTables, missingTables: [...missingRemoteTables] };
}

export function pushAllToSupabase(): Promise<SyncPushResult> {
  return runExclusive(async () => {
    try {
      return await pushChanges();
    } catch (err: any) {
      console.error('Push sync exception:', err);
      return { success: false, syncedCount: 0, failedTables: [], missingTables: [], error: err.message || 'خطأ غير متوقع أثناء الرفع' };
    }
  });
}

/* ============================================================
   Pull
   ============================================================ */

const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request.

async function fetchAllRows(mapping: Mapping): Promise<{ rows: Row[]; error: string | null }> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase!.from(mapping.remote).select('*');
    for (const column of mapping.pk.split(',')) query = query.order(column);
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) {
      if (isMissingTableError(error)) {
        missingRemoteTables.add(mapping.remote);
        return { rows: [], error: null };
      }
      return { rows: [], error: error.message };
    }
    rows.push(...((data || []) as Row[]));
    if (!data || data.length < PAGE_SIZE) return { rows, error: null };
  }
}

const FIRST_RUN_ID = 'sync-v2-first-reconcile';

/**
 * Runs once per device after the upgrade: earlier versions kept no list of changes, so
 * anything here that the cloud lacks, or has an older or poorer copy of, is queued for upload.
 */
async function queueUnsyncedLegacyRows(cloudRows: Map<string, Row[]>): Promise<void> {
  if (await db.appMeta.get(FIRST_RUN_ID)) return;
  for (const { dexie } of TABLE_MAPPINGS) {
    const cloud = new Map((cloudRows.get(dexie) || []).map(r => [rowKey(dexie, r), r]));
    for (const local of (await db.table(dexie).toArray()) as Row[]) {
      if (String(local.id ?? '').startsWith('sys-')) continue;
      const key = rowKey(dexie, local);
      const remote = cloud.get(key);
      const isBetter = !remote ||
        timeOf(local.updatedAt) > timeOf(remote.updatedAt) ||
        Object.entries(local).some(([field, v]) =>
          v !== null && v !== undefined && field !== 'updatedAt' && (remote[field] === null || remote[field] === undefined));
      if (isBetter && !(key in getDirty(dexie))) markDirty(dexie, key, rowTime(local) || 1);
    }
  }
  await db.appMeta.put({ id: FIRST_RUN_ID, appliedAt: new Date().toISOString() });
}

async function pullChanges(): Promise<SyncPullResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { success: false, count: 0, failedTables: [], error: 'سوبا بيز مش متصل' };
  }
  if (!(await hasCloudSession())) {
    return { success: false, count: 0, failedTables: [], error: 'سجّل دخولك الأول عشان المزامنة تشتغل' };
  }

  const mappings = TABLE_MAPPINGS.filter(m => !SHADOW_SET.has(m.dexie) && !missingRemoteTables.has(m.remote));
  const results = await Promise.all(mappings.map(async m => ({ mapping: m, ...(await fetchAllRows(m)) })));
  const failedTables = results.filter(r => r.error).map(r => ({ table: r.mapping.remote, error: r.error! }));
  if (failedTables.length > 0) {
    // Apply nothing: a partial view of the cloud could be mistaken for deletions.
    return { success: false, count: 0, failedTables, error: `فشل سحب بيانات ${failedTables.length} جدول من السحابة` };
  }

  const cloudRows = new Map<string, Row[]>();
  let shadowContent: string | null = null;
  for (const { mapping, rows } of results) {
    if (mapping.dexie === 'journalEntries') {
      shadowContent = rows.find(r => r.id === SHADOW_STATE_ROW_ID)?.content ?? null;
    }
    cloudRows.set(mapping.dexie, rows.filter(r => !String(r.id ?? '').startsWith('sys-')).map(toCamelCase));
  }

  // Tombstones live in the combined row, so it goes first.
  if (shadowContent) {
    if (!(await unpackShadowState(shadowContent))) {
      return { success: false, count: 0, failedTables: [{ table: 'combined_state', error: 'unreadable' }], error: 'تعذرت قراءة نسخة السحابة' };
    }
    const shadow = JSON.parse(shadowContent).data;
    for (const col of SHADOW_SYNC_COLLECTIONS) {
      if (Array.isArray(shadow[col])) cloudRows.set(col, shadow[col]);
    }
  }

  const deletions = await loadDeletionTimes();
  let count = 0;
  for (const { mapping } of results) {
    const rows = cloudRows.get(mapping.dexie)!;
    const dead = await applyRemoteRows(mapping.dexie, rows, deletions);
    count += rows.length - dead.length;
    if (dead.length > 0) {
      const error = await deleteRemoteRows(mapping, dead);
      if (error) console.warn(`Could not purge deleted rows from ${mapping.remote}:`, error);
    }
  }
  await purgeDeletedLocally(deletions);
  await queueUnsyncedLegacyRows(cloudRows);

  cloudIsEmpty = (cloudRows.get('goals') || []).length === 0 && !shadowContent;
  hasPulledThisSession = true;
  return { success: true, count, failedTables: [] };
}

export function pullAllFromSupabase(): Promise<SyncPullResult> {
  return runExclusive(async () => {
    try {
      return await pullChanges();
    } catch (err: any) {
      console.error('Pull sync exception:', err);
      return { success: false, count: 0, failedTables: [], error: err.message || 'خطأ غير متوقع أثناء السحب' };
    }
  });
}

/** Moves deletions queued by earlier versions into the new change list. */
export async function processSyncQueue(): Promise<void> {
  const queue = await db.syncQueue.toArray();
  for (const item of queue) {
    const mapping = TABLE_MAPPINGS.find(m => m.remote === item.tableName || m.dexie === item.tableName);
    if (mapping && item.operation === 'DELETE') markDeleted(mapping.dexie, item.recordId, item.createdAt);
    if (item.id !== undefined) await db.syncQueue.delete(item.id);
  }
}

async function applyRealtimeEvent(payload: { table: string; eventType: string; new: Row; old: Row }): Promise<void> {
  if (payload.table === 'journal_entries' && payload.new?.id === SHADOW_STATE_ROW_ID) {
    if (payload.new.content) await unpackShadowState(payload.new.content);
    return;
  }
  const mapping = TABLE_MAPPINGS.find(m => m.remote === payload.table);
  if (!mapping || SHADOW_SET.has(mapping.dexie)) return;

  if (payload.eventType === 'DELETE') {
    if (mapping.pk.includes(',')) return;
    const key = payload.old?.[mapping.pk];
    if (!key || key in getDirty(mapping.dexie)) return; // Edited here since: keep it.
    const table = db.table(mapping.dexie);
    await db.transaction('rw', [table], async tx => {
      markRemoteTransaction(tx);
      await table.delete(key);
    });
    return;
  }
  await applyRemoteRows(mapping.dexie, [toCamelCase(payload.new)], await loadDeletionTimes());
}

/* ============================================================
   Realtime Cross-Device Synchronization Engine
   ============================================================ */

let realtimeChannel: any = null;
let onRemoteChangeCallback: (() => void) | null = null;
let autoPushTimer: any = null;

/**
 * Registers callback invoked whenever another device pushes changes.
 */
export function registerRemoteChangeHandler(callback: () => void): void {
  onRemoteChangeCallback = callback;
}

/**
 * Connects to Supabase Realtime WebSocket to listen for instant changes
 * made on other devices (Phone <-> Laptop).
 */
export function unsubscribeFromRealtimeSync(): void {
  if (realtimeChannel && supabase) void supabase.removeChannel(realtimeChannel);
  realtimeChannel = null;
}

export function subscribeToRealtimeSync(): void {
  if (!isSupabaseConfigured || !supabase || realtimeChannel) return;

  try {
    realtimeChannel = supabase
      .channel('masaar-cross-device-sync')
      .on('postgres_changes', { event: '*', schema: 'public' }, async (payload) => {
                try {
          await runExclusive(() => applyRealtimeEvent(payload as any));
        } catch (applyErr) {
          console.warn('Realtime update could not be applied:', applyErr);
        }

        // Notify app to re-read and render fresh data immediately
        if (onRemoteChangeCallback) {
          onRemoteChangeCallback();
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('✅ Realtime cross-device sync active');
        }
      });
  } catch (err) {
    console.warn('Realtime subscription error:', err);
  }
}

/**
 * Schedule a fast background push whenever local data is edited.
 * Keeps Laptop and Phone synchronized automatically without manual clicking!
 */
export function scheduleAutoPush(delayMs = 400): void {
  if (!isSupabaseConfigured || !supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

  if (autoPushTimer) clearTimeout(autoPushTimer);

  autoPushTimer = setTimeout(async () => {
    try {
      await pushAllToSupabase();
    } catch (err) {
      console.debug('Background auto-push quiet error:', err);
    }
  }, delayMs);
}

/**
 * Instantly flushes any pending auto-push without waiting for debounce timers.
 * Triggered on mobile app blur, visibility change to hidden, or pagehide.
 */
export async function flushAutoPush(): Promise<void> {
  if (autoPushTimer) {
    clearTimeout(autoPushTimer);
    autoPushTimer = null;
  }
  if (!isSupabaseConfigured || !supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

  try {
    await pushAllToSupabase();
  } catch (err) {
    console.debug('Flush auto-push quiet error:', err);
  }
}
