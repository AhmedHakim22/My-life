// @vitest-environment node
import { createECDH, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOURS, hourName } from '../../arena/reminder';
import { remind, REMINDER } from '../../../supabase/functions/arena-reminders/send';

const uid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const OWNER = uid(1), KARIM = uid(2), SARA = uid(3);
const DB = { url: 'https://db.example.test', key: 'service' };
let db: PGlite;
let caller: string;

/** A phone with real keys, so a message can be opened the way a phone opens it. */
function phone(name: string) {
  const keys = createECDH('prime256v1');
  keys.generateKeys();
  const auth = randomBytes(16);
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys, secret: auth, p256dh: keys.getPublicKey('base64url'), auth: auth.toString('base64url') };
}
type Phone = ReturnType<typeof phone>;

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number): Promise<Buffer> {
  const key = await crypto.subtle.importKey('raw', new Uint8Array(secret), 'HKDF', false, ['deriveBits']);
  return Buffer.from(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(salt), info: new Uint8Array(info) }, key, length * 8));
}

/** RFC 8291, written here on its own and not with the library that made the message. */
async function open(to: Phone, body: Uint8Array): Promise<unknown> {
  const message = Buffer.from(body);
  const salt = message.subarray(0, 16);
  const sender = message.subarray(21, 21 + message[20]);
  const ikm = await hkdf(to.secret, to.keys.computeSecret(sender), Buffer.concat([Buffer.from('WebPush: info\0'), to.keys.getPublicKey(), sender]), 32);
  const key = await crypto.subtle.importKey('raw', new Uint8Array(await hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16)), 'AES-GCM', false, ['decrypt']);
  const iv = new Uint8Array(await hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12));
  const plain = Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, new Uint8Array(message.subarray(21 + message[20]))));
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
}

async function as(who: string, sql: string, values: unknown[] = []): Promise<{ value: any; error: string }> {
  await db.query("select set_config('test.uid', $1, false)", [who]);
  await db.exec('set role authenticated');
  try {
    return { value: (await db.query<any>(`select ${sql} v`, values)).rows[0].v, error: '' };
  } catch (e) {
    return { value: null, error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const on = (who: string, p: { endpoint: string; p256dh: string; auth: string }, hour: number) =>
  as(who, 'public.arena_reminder_on($1, $2, $3, $4)', [p.endpoint, p.p256dh, p.auth, hour]);
const hourOf = async (who: string, p: Phone) => (await as(who, 'public.arena_reminder($1)', [p.endpoint])).value.hour;
/** Today in Cairo at this hour and minute, or some days later. */
const at = async (time: string, days = 0) =>
  (await db.query<{ t: string }>(`select ((private.arena_today() + $1::int + $2::time) at time zone 'Africa/Cairo')::text t`, [days, time])).rows[0].t;
const claim = async (time: string, days = 0) =>
  ((await db.query<{ r: { endpoint: string }[] }>('select private.arena_claim($1) r', [await at(time, days)])).rows[0].r).map(d => d.endpoint.split('/').pop()).sort();

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; grant usage on schema auth to anon, authenticated;
    create schema extensions; create extension pgcrypto schema extensions;
    create table auth.users(id uuid primary key, email text, encrypted_password text, updated_at timestamptz);
    create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
    create publication supabase_realtime;`);
  await db.exec(readFileSync('supabase/schema.sql', 'utf8').replace(/CREATE EXTENSION[^;]*;/, ''));
  await db.query("insert into auth.users(id, email) values ($1, 'owner@example.test')", [OWNER]);
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  for (const [id, name] of [[OWNER, 'أحمد'], [KARIM, 'كريم'], [SARA, 'سارة']]) {
    await db.query('insert into auth.users(id) values ($1) on conflict do nothing', [id]);
    await db.query("insert into private.arena_members(user_id, display_name, avatar) values ($1, $2, 'owl')", [id, name]);
  }
  caller = (await db.query<{ caller: string }>('select caller from private.arena_push')).rows[0].caller;
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec('delete from private.arena_reminders; delete from private.arena_challenges; delete from private.arena_own_tasks; update private.arena_members set blocked_at = null'));

/** A challenge that began yesterday, with these people in it. */
async function challenge(people: string[], days = 7): Promise<string> {
  const { id } = (await db.query<{ id: string }>(
    `insert into private.arena_challenges(title, icon, color, created_by, review, start_date, duration_days, tasks)
     values ('مشي', 'x', 'sun', $1, 'APPROVED', private.arena_today() - 1, $2, '[{"id":"t1","title":"امشي"}]') returning id`, [OWNER, days])).rows[0];
  for (const person of people) await db.query('insert into private.arena_participants(challenge_id, user_id, joined_on, opened) values ($1, $2, private.arena_today() - 1, true)', [id, person]);
  return id;
}

describe('who is reminded', () => {
  it('reminds once a day, in the chosen hour of Cairo, while something is open', async () => {
    await challenge([KARIM]);
    await on(KARIM, phone('karim'), 20);
    expect(await claim('19:59')).toEqual([]);
    expect(await claim('20:15')).toEqual(['karim']);
    expect(await claim('20:30')).toEqual([]);
    expect(await claim('21:00')).toEqual([]);
    expect(await claim('20:00', 1)).toEqual(['karim']);
  });

  it('says nothing to someone who finished, left, waits for a friend, has no challenge or was removed', async () => {
    const id = await challenge([KARIM, SARA]);
    await on(KARIM, phone('karim'), 20);
    await on(SARA, phone('sara'), 20);
    await on(OWNER, phone('owner'), 20);
    await db.query("insert into private.arena_checkins(challenge_id, user_id, day, done_task_ids, is_complete) values ($1, $2, private.arena_today(), '{t1}', true)", [id, KARIM]);
    await db.query('update private.arena_participants set opened = false where user_id = $1', [SARA]);
    expect(await claim('20:00')).toEqual([]);
    await db.query('update private.arena_participants set opened = true, left_at = now() where user_id = $1', [SARA]);
    expect(await claim('20:00')).toEqual([]);
    await db.query('update private.arena_participants set left_at = null where user_id = $1', [SARA]);
    await db.query('update private.arena_members set blocked_at = now() where user_id = $1', [SARA]);
    expect(await claim('20:00')).toEqual([]);
    await db.query('update private.arena_members set blocked_at = null where user_id = $1', [SARA]);
    expect(await claim('20:00')).toEqual(['sara']);
    expect(await claim('20:00', 30)).toEqual([]); // The challenge is over.
  });

  it('counts a private task that is still open', async () => {
    await on(KARIM, phone('karim'), 9);
    await as(KARIM, "public.arena_own_add('اقرا')");
    await db.exec('update private.arena_own_tasks set done = true');
    expect(await claim('09:00')).toEqual([]);
    await db.exec('update private.arena_own_tasks set done = false');
    expect(await claim('09:00')).toEqual(['karim']);
  });

  it('does not remind twice when the hour changes on the same day', async () => {
    await challenge([KARIM, SARA]);
    const shared = phone('shared');
    await on(KARIM, shared, 18);
    expect(await claim('18:00')).toEqual(['shared']);
    await on(KARIM, shared, 21);
    expect(await hourOf(KARIM, shared)).toBe(21);
    expect(await claim('21:00')).toEqual([]);
    // The next person on the same phone starts fresh, and the first one is no longer reminded there.
    await on(SARA, shared, 21);
    expect(await hourOf(KARIM, shared)).toBeNull();
    expect(await claim('21:00')).toEqual(['shared']);
  });
});

describe('what a person can save', () => {
  it('accepts only the browsers notification services, a real key and a waking hour', async () => {
    const good = phone('x');
    for (const endpoint of ['https://web.push.apple.com/QAbc', 'https://updates.push.services.mozilla.com/wpush/v2/gAA', 'https://db5p.notify.windows.com/w/?token=Bw%3d']) expect((await on(KARIM, { ...good, endpoint }, 20)).error, endpoint).toBe('');
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.example/fcm.googleapis.com/', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com@evil.example/x', 'https://evilpush.apple.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com/a b', `https://fcm.googleapis.com/${'x'.repeat(1000)}`])
      expect((await on(KARIM, { ...good, endpoint }, 20)).error, endpoint).toBe('BAD_REMINDER');
    expect((await on(KARIM, { ...good, p256dh: 'abc' }, 20)).error).toBe('BAD_REMINDER');
    expect((await on(KARIM, { ...good, auth: '' }, 20)).error).toBe('BAD_REMINDER');
    for (const hour of [7, 23, 0]) expect((await on(KARIM, good, hour)).error).toBe('BAD_REMINDER');
    for (const hour of HOURS) expect((await on(KARIM, good, hour)).error, String(hour)).toBe('');
    expect([hourName(8), hourName(12), hourName(20)]).toEqual(['8 ص', '12 م', '8 م']);
  });

  it('keeps five devices, and lets nobody read or stop the reminder of someone else', async () => {
    const phones = Array.from({ length: 7 }, (_, i) => phone(`p${i}`));
    for (const p of phones) await on(KARIM, p, 20);
    const kept = (await db.query<{ endpoint: string }>('select endpoint from private.arena_reminders')).rows.map(r => r.endpoint.slice(-2)).sort();
    expect(kept).toEqual(['p2', 'p3', 'p4', 'p5', 'p6']);
    expect(await hourOf(SARA, phones[6])).toBeNull();
    await as(SARA, 'public.arena_reminder_off($1)', [phones[6].endpoint]);
    expect(await hourOf(KARIM, phones[6])).toBe(20);
    await as(KARIM, 'public.arena_reminder_off($1)', [phones[6].endpoint]);
    expect(await hourOf(KARIM, phones[6])).toBeNull();
    expect((await on(uid(9), phones[0], 20)).error).toBe('NOT_ALLOWED');
  });

  it('goes with the account', async () => {
    const leaving = uid(7);
    await db.query("insert into auth.users(id, encrypted_password) values ($1, extensions.crypt('test-only', extensions.gen_salt('bf', 4)))", [leaving]);
    await db.query("insert into private.arena_members(user_id, display_name, avatar) values ($1, 'مؤقت', 'owl')", [leaving]);
    await on(leaving, phone('leaving'), 20);
    expect((await as(leaving, "public.arena_delete_account('test-only')")).value).toBe(true);
    expect((await db.query('select 1 from private.arena_reminders')).rows).toEqual([]);
  });
});

describe('the sender', () => {
  const posted: { url: string; init: RequestInit }[] = [];
  let answers: Record<string, number>;
  const request = (key?: string) => new Request('https://x.test', { method: 'POST', headers: key ? { 'x-caller': key } : {} });

  beforeEach(() => {
    posted.length = 0;
    answers = {};
    // The real database functions answer the sender. Only the notification services are pretended.
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.startsWith(DB.url)) {
        posted.push({ url, init });
        return new Response(null, { status: answers[url.split('/').pop()!] ?? 201 });
      }
      const args = JSON.parse(init.body as string);
      const names = Object.keys(args);
      await db.exec('set role service_role');
      try {
        const { rows } = await db.query<{ r: unknown }>(`select public.${url.split('/').pop()}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) r`, Object.values(args));
        return Response.json(rows[0].r);
      } catch {
        return new Response(null, { status: 400 });
      } finally {
        await db.exec('reset role');
      }
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Makes the present hour of Cairo the chosen one, whatever time the tests run. */
  const dueNow = () => db.exec("alter table private.arena_reminders drop constraint if exists arena_reminders_hour_check; update private.arena_reminders set hour = extract(hour from now() at time zone 'Africa/Cairo')");

  it('uses the same library version on the server as in these tests', () => {
    const { imports } = JSON.parse(readFileSync('supabase/functions/arena-reminders/deno.json', 'utf8'));
    const { devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(imports).toEqual({ '@block65/webcrypto-web-push': `npm:@block65/webcrypto-web-push@${devDependencies['@block65/webcrypto-web-push']}` });
  });

  it('does nothing for a stranger', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await remind(request(), DB)).status).toBe(401);
    expect((await remind(request('0'.repeat(64)), DB)).status).toBe(500);
    expect((await db.query('select private_key from private.arena_push')).rows).toEqual([{ private_key: null }]);
    expect(posted).toEqual([]);
  });

  it('makes its key once and sends a message only that phone can open', async () => {
    await challenge([KARIM, SARA]);
    const [karim, sara] = [phone('karim'), phone('sara')];
    await on(KARIM, karim, 20);
    await on(SARA, sara, 20);
    await dueNow();
    expect(await (await remind(request(caller), DB)).json()).toEqual({ sent: 2, gone: 0, failed: 0 });
    const { key } = (await as(KARIM, 'public.arena_reminder(null)')).value;
    expect(Buffer.from(key, 'base64url')).toHaveLength(65);

    for (const { url, init } of posted) {
      const to = url === karim.endpoint ? karim : sara;
      expect(await open(to, init.body as Uint8Array)).toEqual(REMINDER);
      await expect(open(to === karim ? sara : karim, init.body as Uint8Array)).rejects.toThrow();
      const headers = new Headers(init.headers);
      expect([headers.get('content-encoding'), headers.get('ttl'), init.method, init.redirect]).toEqual(['aes128gcm', '7200', 'POST', 'manual']);
      const [, token, publicKey] = /^vapid t=(.+), k=(.+)$/.exec(headers.get('authorization')!)!;
      expect(publicKey).toBe(key);
      const [head, claims, signature] = token.split('.');
      const check = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, check, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${claims}`))).toBe(true);
      const { aud, sub, exp } = JSON.parse(Buffer.from(claims, 'base64url').toString());
      expect([aud, sub, exp - Date.now() / 1000 < 86400]).toEqual(['https://fcm.googleapis.com', 'https://mirmah.vercel.app', true]);
    }

    expect(await (await remind(request(caller), DB)).json()).toEqual({ sent: 0, gone: 0, failed: 0 });
    expect((await as(KARIM, 'public.arena_reminder(null)')).value.key).toBe(key);
  });

  it('drops a device that is gone, keeps one whose service has a problem, and never writes an address in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await challenge([KARIM]);
    for (const name of ['gone', 'busy', 'fine']) await on(KARIM, phone(name), 20);
    await dueNow();
    answers = { gone: 410, busy: 503 };
    expect(await (await remind(request(caller), DB)).json()).toEqual({ sent: 1, gone: 1, failed: 1 });
    expect((await db.query<{ endpoint: string }>('select endpoint from private.arena_reminders')).rows.map(r => r.endpoint.split('/').pop()).sort()).toEqual(['busy', 'fine']);
    expect(JSON.stringify(log.mock.calls)).not.toContain('/fcm/send/');
  });
});
