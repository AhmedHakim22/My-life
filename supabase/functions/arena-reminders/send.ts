import { buildPushPayload } from '@block65/webcrypto-web-push';

interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** General on purpose: a locked phone shows it to anyone near it. */
export const REMINDER = { title: 'مِرماح', body: 'لسه فاضلك حاجة النهارده. خطوة صغيرة ويومك يكمل.' };
/** Two hours. A phone that was off all evening gets nothing at night. */
const WAIT_SECONDS = 7200;
const MAX_ROUNDS = 20;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function newKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    p_public: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    p_private: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d!
  };
}

/** The database schedule calls this. The database checks the caller, so anyone else gets nothing done. */
export async function remind(request: Request, db: { url: string; key: string }): Promise<Response> {
  const p_caller = request.headers.get('x-caller');
  if (!p_caller) return new Response(null, { status: 401 });

  const ask = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
    const answer = await fetch(`${db.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: db.key, authorization: `Bearer ${db.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ p_caller, ...args }),
      signal: AbortSignal.timeout(15000)
    });
    if (!answer.ok) throw new Error(`${fn} answered ${answer.status}`);
    return answer.json();
  };

  try {
    let keys = await ask<{ publicKey: string | null; privateKey: string | null }>('arena_push_keys', { p_public: null, p_private: null });
    if (!keys.privateKey) keys = await ask('arena_push_keys', await newKeys());
    const vapid = { subject: 'https://mirmah.vercel.app', publicKey: keys.publicKey!, privateKey: keys.privateKey! };

    const send = async ({ endpoint, p256dh, auth }: Device): Promise<number> => {
      const message = await buildPushPayload(
        { data: REMINDER, options: { ttl: WAIT_SECONDS, urgency: 'high', topic: 'daily' } },
        { endpoint, expirationTime: null, keys: { p256dh, auth } },
        vapid
      );
      return (await fetch(endpoint, { ...message, method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000) })).status;
    };

    const total = { sent: 0, gone: 0, failed: 0 };
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const devices = await ask<Device[]>('arena_push_due');
      if (devices.length === 0) break;
      const results = await Promise.allSettled(devices.map(send));
      const gone: string[] = [];
      results.forEach((result, i) => {
        const status = result.status === 'fulfilled' ? result.value : 0;
        if (status >= 200 && status < 300) total.sent++;
        else if (status === 404 || status === 410) gone.push(devices[i].endpoint);
        else {
          total.failed++;
          // Never the whole address: anyone who has it and the keys could reach the phone.
          console.error(`${new URL(devices[i].endpoint).host} answered ${status}`, result.status === 'rejected' ? (result.reason as Error).name : '');
        }
      });
      if (gone.length > 0) await ask('arena_push_gone', { p_endpoints: gone });
      total.gone += gone.length;
    }
    return Response.json(total);
  } catch (e) {
    console.error('Reminders stopped:', (e as Error).message);
    return new Response(null, { status: 500 });
  }
}
