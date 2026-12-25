/**
 * The secret vault. It lives in this browser only: nothing here is ever sent anywhere, and there is no copy
 * and no way back without the PIN. Six digits stop anyone holding the phone, not an expert who copies its storage.
 */

export interface Note {
  id: string;
  text: string;
  updatedAt: number;
}

/** Answers to one set of questions, and what the AI said about them. */
export interface PromptWork {
  answers: string[];
  reply: string;
}

export interface VaultData {
  notes: Note[];
  prompts: Record<string, PromptWork>;
}

interface Sealed {
  salt: Uint8Array<ArrayBuffer>;
  iterations: number;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

interface VaultRecord extends Sealed {
  user: string;
  /** Goes up with every change, so two open pages cannot silently overwrite each other. */
  rev: number;
  tries: number;
  lockedUntil: number;
  backedUpAt: number | null;
}

/** The key stays in memory while the vault is open, and is gone when it locks. */
export interface OpenVault {
  user: string;
  key: CryptoKey;
  salt: Uint8Array<ArrayBuffer>;
  rev: number;
}

export type VaultProblem = 'WRONG' | 'WAIT' | 'CHANGED' | 'BAD_FILE';
export class VaultError extends Error {
  constructor(readonly problem: VaultProblem, readonly until = 0) {
    super(problem);
  }
}

export const PIN_LENGTH = 6;
export const MIN_BACKUP_PASSWORD = 10;
const ITERATIONS = 600_000;
const FREE_TRIES = 5;
const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 15 * 60_000;

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

async function deriveKey(secret: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function encrypt(key: CryptoKey, data: VaultData): Promise<Pick<Sealed, 'iv' | 'data'>> {
  const iv = random(12);
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))) };
}

async function decrypt(key: CryptoKey, sealed: Pick<Sealed, 'iv' | 'data'>): Promise<VaultData> {
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.data);
  } catch {
    throw new VaultError('WRONG');
  }
  return JSON.parse(new TextDecoder().decode(plain));
}

/** 111111, 123456 and 654321 are the first things anyone tries. */
export function isEasyPin(pin: string): boolean {
  const steps = new Set([...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i])));
  return steps.size === 1 && Math.abs([...steps][0]) <= 1;
}

/** Digits only, whichever keyboard they came from. */
export const cleanPin = (text: string): string =>
  text.normalize('NFKC').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, '').slice(0, PIN_LENGTH);

/** How long to wait after this many wrong tries in a row. It never erases: anyone holding the phone could do that on purpose. */
export const waitAfter = (tries: number): number => (tries < FREE_TRIES ? 0 : Math.min(FIRST_WAIT_MS * 2 ** (tries - FREE_TRIES), LONGEST_WAIT_MS));

// Storage -----------------------------------------------------------------------

const STORE = 'vaults';
const opened = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('mermah-vault', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'user' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Reads a person's record and replaces it in one step. Returning undefined changes nothing. */
async function change(user: string, next: (now: VaultRecord | undefined) => VaultRecord | undefined): Promise<void> {
  const db = await opened();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      const store = tx.objectStore(STORE);
      const read = store.get(user);
      let problem: unknown = null;
      read.onsuccess = () => {
        try {
          const record = next(read.result);
          if (record) store.put(record);
        } catch (e) {
          problem = e;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(problem ?? tx.error);
    });
  } finally {
    db.close();
  }
}

async function load(user: string): Promise<VaultRecord | undefined> {
  let found: VaultRecord | undefined;
  await change(user, now => {
    found = now;
    return undefined;
  });
  return found;
}

export async function vaultInfo(user: string): Promise<{ backedUpAt: number | null; lockedUntil: number } | null> {
  const record = await load(user);
  return record ? { backedUpAt: record.backedUpAt, lockedUntil: record.lockedUntil } : null;
}

export async function createVault(user: string, pin: string, data: VaultData = { notes: [], prompts: {} }): Promise<OpenVault> {
  const salt = random(16);
  const key = await deriveKey(pin, salt, ITERATIONS);
  const sealed = await encrypt(key, data);
  await change(user, now => {
    if (now) throw new VaultError('CHANGED');
    return { user, salt, iterations: ITERATIONS, ...sealed, rev: 1, tries: 0, lockedUntil: 0, backedUpAt: null };
  });
  // Asks the browser not to clear this storage when space runs low. It may say no.
  await navigator.storage?.persist?.().catch(() => false);
  return { user, key, salt, rev: 1 };
}

export async function unlockVault(user: string, pin: string): Promise<{ vault: OpenVault; data: VaultData }> {
  let record!: VaultRecord;
  // The try is counted before it is checked, so closing the page does not give it back.
  await change(user, now => {
    if (!now) throw new VaultError('CHANGED');
    if (now.lockedUntil > Date.now()) throw new VaultError('WAIT', now.lockedUntil);
    const tries = now.tries + 1;
    const wait = waitAfter(tries);
    record = { ...now, tries, lockedUntil: wait ? Date.now() + wait : 0 };
    return record;
  });
  const key = await deriveKey(pin, record.salt, record.iterations);
  let data: VaultData;
  try {
    data = await decrypt(key, record);
  } catch (e) {
    throw record.lockedUntil ? new VaultError('WAIT', record.lockedUntil) : e;
  }
  await change(user, now => now && { ...now, tries: 0, lockedUntil: 0 });
  return { vault: { user, key, salt: record.salt, rev: record.rev }, data };
}

export async function saveVault(vault: OpenVault, data: VaultData): Promise<void> {
  const sealed = await encrypt(vault.key, data);
  await change(vault.user, now => {
    if (!now || now.rev !== vault.rev) throw new VaultError('CHANGED');
    return { ...now, ...sealed, rev: vault.rev + 1 };
  });
  vault.rev++;
}

export async function changePin(vault: OpenVault, pin: string, data: VaultData): Promise<OpenVault> {
  const salt = random(16);
  const key = await deriveKey(pin, salt, ITERATIONS);
  const sealed = await encrypt(key, data);
  await change(vault.user, now => {
    if (!now || now.rev !== vault.rev) throw new VaultError('CHANGED');
    return { ...now, salt, iterations: ITERATIONS, ...sealed, rev: vault.rev + 1 };
  });
  return { user: vault.user, key, salt, rev: vault.rev + 1 };
}

export async function wipeVault(user: string): Promise<void> {
  const db = await opened();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(user);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Backup --------------------------------------------------------------------------

const toText = (bytes: Uint8Array): string => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
const toBytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), c => c.charCodeAt(0));

/** A file that leaves the phone can be attacked without limit, so it takes a longer password than the PIN. */
export async function makeBackup(data: VaultData, password: string): Promise<string> {
  const salt = random(16);
  const { iv, data: sealed } = await encrypt(await deriveKey(password, salt, ITERATIONS), data);
  return JSON.stringify({ app: 'mermah-vault', version: 1, iterations: ITERATIONS, salt: toText(salt), iv: toText(iv), data: toText(new Uint8Array(sealed)) });
}

export const markBackedUp = (user: string): Promise<void> => change(user, now => now && { ...now, backedUpAt: Date.now() });

export async function readBackup(file: string, password: string): Promise<VaultData> {
  let salt, iv, sealed, iterations: number;
  try {
    const saved = JSON.parse(file);
    if (saved.app !== 'mermah-vault' || saved.version !== 1 || !(saved.iterations >= 1 && saved.iterations <= 10_000_000)) throw new Error('Not a vault file');
    iterations = saved.iterations;
    salt = toBytes(saved.salt);
    iv = toBytes(saved.iv);
    sealed = toBytes(saved.data);
  } catch {
    throw new VaultError('BAD_FILE');
  }
  return decrypt(await deriveKey(password, salt, iterations), { iv, data: sealed.buffer });
}
