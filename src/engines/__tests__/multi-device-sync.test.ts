import { describe, it, expect, beforeEach, vi } from 'vitest';
import 'fake-indexeddb/auto';

/** In-memory stand-in for the Supabase tables this suite touches. */
const cloud = vi.hoisted(() => {
  type Row = Record<string, any>;
  const tables: Record<string, Map<string, Row>> = {};
  const state = { signedIn: true, failReads: false, log: [] as string[] };
  const TABLES: Record<string, string> = {
    goals: 'id', tasks: 'id', journal_entries: 'id', habits: 'id', habit_logs: 'id', xp_transactions: 'id',
    learning_resources: 'id', book_details: 'resource_id', task_postponements: 'id', worship_logs: 'id', domains: 'id'
  };
  const reset = () => {
    for (const t of Object.keys(TABLES)) tables[t] = new Map();
    state.signedIn = true;
    state.failReads = false;
    state.log = [];
  };
  reset();
  const missing = { code: 'PGRST205', message: 'Could not find the table' };

  const from = (name: string) => {
    const pk = TABLES[name];
    const run = (op: string, filter: (r: Row) => boolean, payload?: Row[], window?: [number, number]) => {
      state.log.push(`${op} ${name}`);
      if (!pk) return { data: null, error: missing };
      if (op === 'select') {
        if (state.failReads) return { data: null, error: { message: 'network down' } };
        const rows = [...tables[name].values()].filter(filter).map(r => ({ ...r }));
        return { data: window ? rows.slice(window[0], window[1] + 1) : rows, error: null };
      }
      if (op === 'delete') {
        for (const [k, r] of tables[name]) if (filter(r)) tables[name].delete(k);
      }
      for (const row of payload || []) {
        const twin = name === 'xp_transactions' &&
          [...tables[name].values()].find(r => r.idempotency_key === row.idempotency_key && r.id !== row.id);
        if (twin) return { data: null, error: { code: '23505', message: 'duplicate idempotency_key' } };
        const clean = JSON.parse(JSON.stringify(row));
        tables[name].set(row[pk], { ...tables[name].get(row[pk]), ...clean });
      }
      return { data: null, error: null };
    };
    const query = (op: string) => {
      let filter: (r: Row) => boolean = () => true;
      let window: [number, number] | undefined;
      const q: any = {
        order: () => q,
        limit: () => q,
        range: (a: number, b: number) => ((window = [a, b]), q),
        eq: (c: string, v: any) => ((filter = r => r[c] === v), q),
        in: (c: string, v: any[]) => ((filter = r => v.includes(r[c])), q),
        match: (m: Row) => ((filter = r => Object.entries(m).every(([c, v]) => r[c] === v)), q),
        then: (ok: any, bad: any) => Promise.resolve(run(op, filter, undefined, window)).then(ok, bad)
      };
      return q;
    };
    return {
      select: () => query('select'),
      delete: () => query('delete'),
      upsert: async (rows: Row | Row[]) => run('upsert', () => true, Array.isArray(rows) ? rows : [rows])
    };
  };
  return { tables, state, reset, from };
});

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: cloud.from,
    auth: { getSession: async () => ({ data: { session: cloud.state.signedIn ? { user: {} } : null } }) }
  }
}));

type Modules = {
  db: typeof import('../../db').db;
  sync: typeof import('../../lib/sync');
  tracker: typeof import('../../lib/changeTracker');
  cleanup: typeof import('../cleanup2026');
  repair: typeof import('../planLinksRepair');
  bridge: typeof import('../ahmedGoals2026BridgeImporter');
  goals2027: typeof import('../ahmedGoalsImporter');
};
let m: Modules;

const OLD = '2026-10-25T00:00:00.000Z';
const task = (id: string, extra: object = {}) => ({
  id, title: id, priority: 'P2_IMPORTANT', status: 'TODO', estimatedMinutes: 30, isLocked: false,
  postponementCount: 0, createdAt: OLD, updatedAt: OLD, ...extra
}) as any;

/** Runs code as a write that already happened before the upgrade, so nothing is tracked. */
async function untracked(write: () => Promise<unknown>) {
  await write();
  await new Promise(r => setTimeout(r, 0));
  m.tracker.resetChangeTracker();
}

/** Opens the app on a clean browser. Module state (session flags) restarts too. */
async function openDevice() {
  if (m) {
    m.db.close();
    await m.db.delete();
  }
  vi.resetModules();
  m = {
    db: (await import('../../db')).db,
    sync: await import('../../lib/sync'),
    tracker: await import('../../lib/changeTracker'),
    cleanup: await import('../cleanup2026'),
    repair: await import('../planLinksRepair'),
    bridge: await import('../ahmedGoals2026BridgeImporter'),
    goals2027: await import('../ahmedGoalsImporter')
  };
  m.tracker.resetChangeTracker();
}

const cloudTask = (id: string) => cloud.tables.tasks.get(id);

describe('Sync across devices', () => {
  beforeEach(async () => {
    cloud.reset();
    await openDevice();
  });

  it('an old device does not undo work finished on another device', async () => {
    cloud.tables.tasks.set('t1', { id: 't1', title: 't1', status: 'DONE', created_at: OLD, updated_at: '2026-12-20T00:00:00Z' });
    await untracked(() => m.db.tasks.put(task('t1')));

    expect((await m.sync.pushAllToSupabase()).success).toBe(true);

    expect(cloudTask('t1')?.status).toBe('DONE');
    expect((await m.db.tasks.get('t1'))?.status).toBe('DONE');
  });

  it('uploads only the row that changed', async () => {
    await m.sync.pullAllFromSupabase();
    await m.db.tasks.bulkPut([task('a'), task('b')]);
    await m.sync.pushAllToSupabase();
    cloud.tables.tasks.delete('b');

    await m.db.tasks.update('a', { status: 'DONE' });
    await m.sync.pushAllToSupabase();

    expect(cloudTask('a')?.status).toBe('DONE');
    expect(cloudTask('b')).toBeUndefined();
  });

  it('never writes to the cloud when signed out or when the first read failed', async () => {
    await m.db.tasks.put(task('a'));
    cloud.state.signedIn = false;
    expect((await m.sync.pushAllToSupabase()).success).toBe(false);
    cloud.state.signedIn = true;
    cloud.state.failReads = true;
    expect((await m.sync.pushAllToSupabase()).success).toBe(false);
    expect(cloud.state.log.some(l => l.startsWith('upsert') || l.startsWith('delete'))).toBe(false);

    cloud.state.failReads = false;
    expect((await m.sync.pushAllToSupabase()).success).toBe(true);
    expect(cloudTask('a')).toBeDefined();
  });

  it('keeps work done on this device before the upgrade that never reached the cloud', async () => {
    cloud.tables.tasks.set('t1', { id: 't1', title: 't1', status: 'TODO', created_at: OLD, updated_at: OLD });
    await untracked(async () => {
      await m.db.tasks.put(task('t1', { status: 'DONE', updatedAt: '2026-11-01T00:00:00.000Z' }));
      await m.db.journalEntries.put({ id: 'j1', date: '2026-12-15', mode: 'FREE_WRITING', content: 'x', tags: [], createdAt: OLD, updatedAt: OLD });
    });
    await m.sync.pushAllToSupabase();
    expect(cloudTask('t1')?.status).toBe('DONE');
    expect(cloud.tables.journal_entries.has('j1')).toBe(true);
  });

  it('a deleted row stays deleted when a device that still has it opens', async () => {
    await m.sync.pullAllFromSupabase();
    await m.db.tasks.put(task('gone'));
    await m.sync.pushAllToSupabase();
    await m.db.tasks.delete('gone');
    expect((await m.sync.pushAllToSupabase()).success).toBe(true);
    expect(cloudTask('gone')).toBeUndefined();

    await openDevice();
    await untracked(() => m.db.tasks.put(task('gone')));
    await m.sync.pushAllToSupabase();
    expect(await m.db.tasks.get('gone')).toBeUndefined();
    expect(cloudTask('gone')).toBeUndefined();
  });

  it('un-logging and re-logging the same prayer and XP survives sync', async () => {
    await m.sync.pullAllFromSupabase();
    const xp = (id: string) => ({ id, idempotencyKey: 'HABIT:1', amount: 10, category: 'HABIT', reason: 'r', createdAt: new Date().toISOString() }) as any;
    const prayer = () => ({ id: 'worship-1', date: '2026-12-24', prayerName: 'Fajr', status: 'COMPLETED', createdAt: new Date().toISOString() }) as any;
    await m.db.worshipLogs.put(prayer());
    await m.db.xpTransactions.add(xp('x1'));
    await m.sync.pushAllToSupabase();

    await m.db.worshipLogs.delete('worship-1');
    await m.db.xpTransactions.delete('x1');
    await m.sync.pushAllToSupabase();
    await m.sync.pullAllFromSupabase();
    expect(await m.db.worshipLogs.count()).toBe(0);

    await new Promise(r => setTimeout(r, 5));
    await m.db.worshipLogs.put(prayer());
    await m.db.xpTransactions.add(xp('x2'));
    expect((await m.sync.pushAllToSupabase()).success).toBe(true);
    await m.sync.pullAllFromSupabase();
    expect(await m.db.worshipLogs.count()).toBe(1);
    expect([...cloud.tables.xp_transactions.keys()]).toEqual(['x2']);
  });

  it('a cleared field stays cleared', async () => {
    await m.sync.pullAllFromSupabase();
    await m.db.tasks.put(task('a', { dueDate: '2027-01-05' }));
    await m.sync.pushAllToSupabase();
    await m.db.tasks.update('a', { dueDate: undefined, updatedAt: new Date().toISOString() });
    await m.sync.pushAllToSupabase();
    expect(cloudTask('a')?.due_date).toBeNull();
  });

  it('two devices adding different prayers both keep both', async () => {
    const log = (id: string) => ({ id, date: '2026-12-24', prayerName: 'Fajr', status: 'COMPLETED', createdAt: OLD }) as any;
    await m.sync.pullAllFromSupabase();
    // The other device saves after our last pull.
    cloud.tables.journal_entries.set('sys-shadow-state-sync', {
      id: 'sys-shadow-state-sync', content: JSON.stringify({ data: { worshipLogs: [log('w-other')] } })
    });
    await m.db.worshipLogs.put(log('w-mine'));
    await m.sync.pushAllToSupabase();
    const saved = JSON.parse(cloud.tables.journal_entries.get('sys-shadow-state-sync')!.content).data.worshipLogs;
    expect(saved.map((w: any) => w.id).sort()).toEqual(['w-mine', 'w-other']);
  });

  it('reads more than 1000 rows', async () => {
    for (let i = 0; i < 1203; i++) cloud.tables.tasks.set(`t${i}`, { id: `t${i}`, title: 't', status: 'TODO', created_at: OLD, updated_at: OLD });
    await m.sync.pullAllFromSupabase();
    expect(await m.db.tasks.count()).toBe(1203);
  });
});

describe('2026 fresh start', () => {
  beforeEach(async () => {
    cloud.reset();
    await openDevice();
  });

  it('deletes the 64 plan tasks and archives 32 goals everywhere, keeping everything else', async () => {
    await untracked(async () => {
      await m.goals2027.importAhmed2027GoalsPlan();
      await m.bridge.importAhmed2026BridgeGoalsPlan();
    });
    const goalsBefore = await m.db.goals.count();
    await m.db.tasks.put(task('mine-december', { dueDate: '2026-12-28' }));
    const planTasks = (await m.db.tasks.toArray()).filter(t => t.planId);
    expect(planTasks).toHaveLength(64);
    await m.sync.pushAllToSupabase();

    expect(await m.cleanup.clearOld2026PlanOnce()).toEqual({ tasksDeleted: 64, goalsArchived: 32 });
    expect(await m.cleanup.clearOld2026PlanOnce()).toEqual({ tasksDeleted: 0, goalsArchived: 0 });
    expect((await m.sync.pushAllToSupabase()).success).toBe(true);

    expect([...cloud.tables.tasks.keys()]).toEqual(['mine-december']);
    expect(cloud.tables.goals.size).toBe(goalsBefore);
    expect([...cloud.tables.goals.values()].filter(g => g.is_archived)).toHaveLength(32);

    // The other phone still holds the old plan, untouched since October.
    await openDevice();
    await untracked(async () => {
      await m.db.tasks.bulkPut(planTasks.map(t => ({ ...t, updatedAt: OLD, createdAt: OLD })));
    });
    await m.sync.pushAllToSupabase();
    expect((await m.db.tasks.toArray()).map(t => t.id)).toEqual(['mine-december']);
    expect(cloud.tables.tasks.size).toBe(1);
  });

  it('keeps a plan task that was moved to 2027', async () => {
    await m.bridge.importAhmed2026BridgeGoalsPlan();
    const [first] = await m.db.tasks.toArray();
    await m.db.tasks.update(first.id, { dueDate: '2027-01-10' });
    expect((await m.cleanup.clearOld2026PlanOnce()).tasksDeleted).toBe(63);
    expect(await m.db.tasks.get(first.id)).toBeDefined();
  });

  it('restores goal parents the cloud had stripped, without replacing existing values', async () => {
    await m.goals2027.importAhmed2027GoalsPlan();
    const child = (await m.db.goals.toArray()).find(g => g.parentGoalId && g.successCriteria)!;
    const parent = child.parentGoalId;
    await m.db.goals.put({ ...child, parentGoalId: undefined, successCriteria: 'معدّل بإيدي' });
    await m.repair.restorePlanLinksOnce();
    const fixed = await m.db.goals.get(child.id);
    expect(fixed?.parentGoalId).toBe(parent);
    expect(fixed?.successCriteria).toBe('معدّل بإيدي');
  });
});
