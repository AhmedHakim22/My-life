// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Builds the whole database from the project's own files, then tries to break in as different people. */
const uid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const OWNER = uid(1), FRIEND = uid(2), OTHER = uid(3), BLOCKED = uid(4), STRANGER = uid(5);
const VISITOR = null;
let db: PGlite;

/** Runs one query with the rights of a visitor or a signed-in person. */
async function as(who: string | null, sql: string, values: unknown[] = [], headers: Record<string, string> = {}): Promise<{ rows: any[]; error: string }> {
  await db.query("select set_config('test.uid', $1, false), set_config('request.headers', $2, false)", [who ?? '', JSON.stringify(headers)]);
  await db.exec(`set role ${who ? 'authenticated' : 'anon'}`);
  try {
    return { rows: (await db.query(sql, values)).rows, error: '' };
  } catch (e) {
    return { rows: [], error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const names = async (sql: string) => (await db.query<{ name: string }>(sql)).rows.map(r => r.name);
const state = async (who: string) => (await as(who, 'select public.arena_state() s')).rows[0].s;
const enter = async (who: string, code: string, name: string) =>
  expect((await as(who, 'select public.arena_enter($1, $2, $3)', [code, name, 'owl'])).error).toBe('');

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  // The parts of Supabase these files expect, with its open default grants.
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; grant usage on schema auth to anon, authenticated;
    create schema extensions; create extension pgcrypto schema extensions;
    create table auth.users(id uuid primary key, email text, encrypted_password text, updated_at timestamptz);
    create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
    create publication supabase_realtime;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  await db.exec(readFileSync('supabase/schema.sql', 'utf8').replace(/CREATE EXTENSION[^;]*;/, ''));
  await db.query('insert into auth.users(id, email) values ($1, $2)', [OWNER, 'owner@example.test']);
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  for (const n of [2, 3, 4, 5]) await db.query('insert into auth.users(id, email) values ($1, $2)', [uid(n), `p${n}@example.test`]);

  await enter(OWNER, '', 'أحمد');
  const code = (await state(OWNER)).invite.code;
  await enter(FRIEND, code, 'عمر');
  await enter(OTHER, code, 'سارة');
  await enter(BLOCKED, code, 'يوسف');
  expect((await as(OWNER, "select public.arena_block($1, 'x', false)", [BLOCKED])).error).toBe('');
}, 60_000);
afterAll(() => db?.close());

describe('MASAAR data belongs to the owner', () => {
  it('gives nobody else a row, and lets nobody else write one', async () => {
    const tables = await names("select tablename name from pg_tables where schemaname = 'public'");
    expect(tables.length).toBeGreaterThan(35);
    expect((await as(OWNER, "insert into public.domains(id, name) values ('secret', 'x')")).error).toBe('');
    for (const table of tables) {
      expect((await as(VISITOR, `select * from public."${table}"`)).error, table).toMatch(/permission denied/);
      for (const person of [FRIEND, STRANGER]) expect((await as(person, `select * from public."${table}"`)).rows, table).toEqual([]);
      const rules = await db.query<any>('select policyname, qual, with_check from pg_policies where schemaname = $1 and tablename = $2', ['public', table]);
      expect(rules.rows.map(r => [r.policyname, /is_owner/.test(r.qual), /is_owner/.test(r.with_check)]), table).toEqual([['Owner only', true, true]]);
    }
    expect((await as(FRIEND, "insert into public.domains(id, name) values ('mine', 'x')")).error).toMatch(/row-level security/);
    expect((await as(FRIEND, "update public.domains set name = 'y' returning id")).rows).toEqual([]);
    expect((await as(FRIEND, 'delete from public.domains returning id')).rows).toEqual([]);
    expect((await as(OWNER, "select name from public.domains where id = 'secret'")).rows).toEqual([{ name: 'x' }]);
  });
});

describe('arena functions check who is calling', () => {
  it('lets a visitor call three functions only', async () => {
    const open = await names(`select p.proname name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute') order by 1`);
    expect(open).toEqual(['arena_code_ok', 'arena_invite_from', 'arena_recover']);
  });

  it('keeps what sends the reminders away from every person', async () => {
    const [{ caller }] = (await db.query<{ caller: string }>('select caller from private.arena_push')).rows;
    expect(caller).toMatch(/^[0-9a-f]{64}$/);
    for (const who of [VISITOR, FRIEND, OWNER])
      for (const call of ['arena_push_due($1)', 'arena_push_keys($1, null, null)', "arena_push_gone($1, '{}')"])
        expect((await as(who, `select public.${call}`, [caller])).error, call).toMatch(/permission denied/);
  });

  it('keeps the inner tables and functions out of reach', async () => {
    const tables = await names("select tablename name from pg_tables where schemaname = 'private'");
    expect(tables.length).toBeGreaterThan(10);
    for (const table of tables) for (const who of [VISITOR, FRIEND, OWNER]) expect((await as(who, `select * from private.${table}`)).error, table).toMatch(/permission denied/);
    const open = await names(`select p.proname name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')`);
    expect(open).toEqual(['is_owner']);
  });

  it('fixes the search path of every function that runs with extra rights', async () => {
    expect(await names(`select p.proname name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef and not coalesce(p.proconfig::text like '%search_path=%', false)`)).toEqual([]);
  });

  it('refuses owner actions from everyone else', async () => {
    const rules = JSON.stringify({ SHORT: { slots: 1, tasks: 1 }, MEDIUM: { slots: 1, tasks: 1 }, LONG: { slots: 1, tasks: 1 } });
    for (const who of [FRIEND, BLOCKED, STRANGER])
      for (const [call, ...values] of [['arena_admin()'], ['arena_block($1, null, false)', OTHER], ['arena_unblock($1)', BLOCKED], ['arena_set_invites(50)'], ['arena_set_rules($1::jsonb)', rules], ['arena_new_code()']])
        expect((await as(who, `select public.${call}`, values)).error, call).toBe('NOT_ALLOWED');
  });

  it('shows a stranger and a removed person nobody', async () => {
    for (const who of [STRANGER, BLOCKED]) {
      const seen = await state(who);
      expect([seen.isMember, seen.people, seen.challenges, seen.entryCode, seen.invite]).toEqual([false, {}, [], null, null]);
    }
  });

  it("does not let one person touch or read another person's own tasks", async () => {
    expect((await as(FRIEND, "select public.arena_own_add('سر خاص')")).error).toBe('');
    const [task] = (await state(FRIEND)).ownTasks;
    await as(OTHER, 'select public.arena_own_check($1, true)', [task.id]);
    await as(OTHER, 'select public.arena_own_remove($1)', [task.id]);
    expect((await state(FRIEND)).ownTasks).toEqual([task]);
    for (const who of [OTHER, OWNER]) expect(JSON.stringify(await state(who))).not.toContain('سر خاص');
    expect(JSON.stringify((await as(OWNER, 'select public.arena_admin() a')).rows)).not.toMatch(/سر خاص|example\.test/);
  });

  it('keeps hostile text as plain text', async () => {
    const text = "'); drop table private.arena_members; --";
    expect((await as(FRIEND, 'select public.arena_own_add($1)', [text])).error).toBe('');
    expect((await state(FRIEND)).ownTasks.map((t: any) => t.title)).toContain(text);
    expect((await as(VISITOR, 'select public.arena_invite_from($1) r', ["' or '1'='1"])).rows).toEqual([{ r: null }]);
  });
});

describe('recovery code', () => {
  it('takes a password of 6 and refuses 5', async () => {
    const right = (await as(FRIEND, 'select public.arena_new_recovery() code')).rows[0].code;
    const recoverWith = (password: string) => as(VISITOR, 'select public.arena_recover($1, $2, $3) code', ['p2@example.test', right, password]);
    expect((await recoverWith('48392')).error).toBe('BAD_PASSWORD');
    expect((await recoverWith('483920')).rows[0].code).toMatch(/-/);
  });

  const recover = (code: string, ip: string, forwarded = '') =>
    as(VISITOR, 'select public.arena_recover($1, $2, $3) code', ['p2@example.test', code, 'a new long password'], { 'cf-connecting-ip': ip, 'x-forwarded-for': forwarded });

  it('stops a connection after 10 wrong tries, and only that one', async () => {
    const right = (await as(FRIEND, 'select public.arena_new_recovery() code')).rows[0].code;
    for (let i = 0; i < 10; i++) expect((await recover('AAAA-AAAA-AAAA', '192.0.2.1')).rows).toEqual([{ code: null }]);
    expect((await recover('AAAA-AAAA-AAAA', '192.0.2.1', '198.51.100.9')).error).toBe('TOO_MANY_TRIES');
    expect((await recover(right, '192.0.2.1')).error).toBe('TOO_MANY_TRIES');

    await db.query('insert into auth.sessions(user_id) values ($1)', [FRIEND]);
    const next = (await recover(right, '192.0.2.2')).rows[0].code;
    expect(next).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await db.query('select 1 from auth.sessions')).rows).toEqual([]);
    expect((await recover(right, '192.0.2.2')).rows).toEqual([{ code: null }]);

    await db.exec("update private.arena_wrong_codes set tried_at = now() - interval '16 minutes'");
    expect((await recover(next, '192.0.2.1')).rows[0].code).toMatch(/-/);
  });

  it('stores bcrypt and hashes only, never the words or the address', async () => {
    const [user] = (await db.query<any>('select encrypted_password p from auth.users where id = $1', [FRIEND])).rows;
    expect(user.p).toMatch(/^\$2a\$10\$/);
    await recover('AAAA-AAAA-AAAA', '192.0.2.7');
    const saved = JSON.stringify([(await db.query('select * from private.arena_wrong_codes')).rows, (await db.query('select * from private.arena_recovery')).rows]);
    expect(saved).not.toMatch(/192\.0\.2|AAAA-/);
  });
});

describe('deleting an account', () => {
  const PASSWORD = 'local test words';
  const remove = (who: string | null, password: string | null) => as(who, 'select public.arena_delete_account($1) done', [password]);
  const left = async (who: string) => {
    const found: string[] = [];
    const columns = await db.query<any>(`select c.table_schema s, c.table_name t, c.column_name c from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.data_type = 'uuid' and c.table_schema in ('private', 'public', 'auth') and t.table_type = 'BASE TABLE'`);
    for (const { s, t, c } of columns.rows) if ((await db.query(`select 1 from ${s}."${t}" where "${c}" = $1`, [who])).rows.length) found.push(`${t}.${c}`);
    return found;
  };
  const add = async (n: number, name: string, link: string) => {
    await db.query("insert into auth.users(id, email, encrypted_password) values ($1, $2, extensions.crypt($3, extensions.gen_salt('bf', 4)))", [uid(n), `p${n}@example.test`, PASSWORD]);
    await enter(uid(n), link, name);
    return uid(n);
  };

  it('refuses a visitor, the owner and a wrong password', async () => {
    expect((await remove(VISITOR, PASSWORD)).error).toMatch(/permission denied/);
    await db.query("update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 4)) where id = $1", [OWNER, PASSWORD]);
    expect((await remove(OWNER, PASSWORD)).error).toBe('OWNER_ACCOUNT');
    const person = await add(20, 'هدى', (await state(OWNER)).invite.code);
    for (const wrong of ['nope', '', null]) expect((await remove(person, wrong)).rows).toEqual([{ done: false }]);
    expect((await state(person)).isMember).toBe(true);
    expect((await db.query('select 1 from auth.users where id = $1', [OWNER])).rows).toHaveLength(1);
  });

  it('stops after 10 wrong passwords, for that account only', async () => {
    const [tired, other] = [await add(21, 'سامي', (await state(OWNER)).invite.code), await add(22, 'منى', (await state(OWNER)).invite.code)];
    for (let i = 0; i < 10; i++) expect((await remove(tired, 'nope')).rows).toEqual([{ done: false }]);
    expect((await remove(tired, PASSWORD)).error).toBe('TOO_MANY_TRIES');
    expect((await remove(other, PASSWORD)).rows).toEqual([{ done: true }]);
    await db.exec("update private.arena_wrong_codes set tried_at = now() - interval '16 minutes'");
    expect((await remove(tired, PASSWORD)).rows).toEqual([{ done: true }]);
  });

  it('leaves no row behind, and takes nothing from anyone else', async () => {
    const today = (await state(OWNER)).today;
    const me = await add(23, 'كريم', (await state(OWNER)).invite.code);
    const friend = await add(24, 'ليلى', (await state(me)).invite.code);
    const create = (who: string, title: string) =>
      as(who, "select public.arena_create($1, '🔥', 'sun', $2, 7, $3::jsonb, false, false) id", [title, today, JSON.stringify(['مشي'])]);
    const published = (await create(me, 'اقتراح نزل')).rows[0].id;
    expect((await as(OWNER, 'select public.arena_review($1, true)', [published])).error).toBe('');
    for (const who of [me, friend]) expect((await as(who, 'select public.arena_join($1, false)', [published])).error).toBe('');
    for (const who of [me, friend]) expect((await as(who, "select public.arena_check($1, $2, 't1', true)", [published, today])).error).toBe('');
    expect((await as(me, 'select public.arena_cheer($1, $2)', [published, friend])).error).toBe('');
    expect((await as(me, "select public.arena_own_add('حاجة خاصة')")).error).toBe('');
    expect((await as(me, 'select public.arena_new_recovery()')).error).toBe('');
    expect((await create(me, 'اقتراح مستني')).error).toBe('');
    await db.query('insert into auth.sessions(user_id) values ($1)', [me]);
    const before = await state(friend);
    expect((await left(me)).length).toBeGreaterThan(8);

    expect((await remove(me, PASSWORD)).rows).toEqual([{ done: true }]);
    expect(await left(me)).toEqual([]);
    expect((await db.query("select 1 from private.arena_challenges where title = 'اقتراح مستني'")).rows).toEqual([]);

    const after = await state(friend);
    expect(JSON.stringify(after)).not.toContain('كريم');
    expect([after.points, after.started]).toEqual([before.points, true]);
    const mine = after.challenges.find((c: any) => c.id === published);
    expect([mine.createdBy, mine.participants.map((p: any) => [p.userId, p.completedDays])]).toEqual([null, [[friend, [today]]]]);

    // A session that is still open sees nothing and cannot come back in. A repeated request says it is done.
    expect((await remove(me, PASSWORD)).rows).toEqual([{ done: true }]);
    expect((await state(me)).people).toEqual({});
    expect((await as(me, "select public.arena_enter($1, 'رجعت', 'owl')", [(await state(OWNER)).invite.code])).error).not.toBe('');
  });

  it('keeps private tasks earning after the only friend is gone', async () => {
    const me = await add(25, 'زياد', (await state(OWNER)).invite.code);
    const friend = await add(26, 'نور', (await state(me)).invite.code);
    expect((await remove(me, PASSWORD)).rows).toEqual([{ done: true }]);
    expect((await as(friend, "select public.arena_own_add('مهمة')")).error).toBe('');
    expect((await state(friend)).ownTasks[0].earns).toBe(true);
  });

  it('works for someone the owner removed', async () => {
    const person = await add(27, 'حد', (await state(OWNER)).invite.code);
    await as(OWNER, "select public.arena_block($1, 'x', false)", [person]);
    expect((await remove(person, PASSWORD)).rows).toEqual([{ done: true }]);
    expect(await left(person)).toEqual([]);
  });

  it('clears the email from the sign-in log where it can', async () => {
    const person = await add(28, 'سجل', (await state(OWNER)).invite.code);
    await db.exec('create table auth.audit_log_entries(id uuid primary key default gen_random_uuid(), payload json)');
    for (const who of [person, FRIEND]) await db.query('insert into auth.audit_log_entries(payload) values ($1)', [JSON.stringify({ actor_id: who, actor_username: 'x@example.test' })]);
    expect((await remove(person, PASSWORD)).rows).toEqual([{ done: true }]);
    expect((await db.query<any>("select payload ->> 'actor_id' a from auth.audit_log_entries")).rows).toEqual([{ a: FRIEND }]);
  });
});
