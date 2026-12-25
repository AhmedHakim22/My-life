import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { describeAuthError } from '../../lib/auth';
import { isEasyPassword } from '../../lib/password';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const code = tracked.filter(f => /^(src|api)\/.*\.tsx?$/.test(f) && !f.includes('__tests__')).map(f => [f, readFileSync(f, 'utf8')] as const);
const headers = new Map<string, string>(JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers.map((h: any) => [h.key, h.value]));
const policy = new Map((headers.get('Content-Security-Policy') ?? '').split('; ').map(rule => [rule.split(' ')[0], rule.split(' ').slice(1)] as const));

describe('what the sites send', () => {
  it('allows only its own scripts, and no page may frame it', () => {
    expect(policy.get('script-src')).toEqual(["'self'"]);
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Strict-Transport-Security')).toMatch(/max-age=\d{8}/);
    for (const name of ['Referrer-Policy', 'Permissions-Policy', 'X-Frame-Options']) expect(headers.has(name), name).toBe(true);
  });

  it('still allows every address the app fetches from', () => {
    const wanted = code.filter(([f]) => f.startsWith('src/')).flatMap(([, text]) => [...text.matchAll(/fetch\(\s*[`'"](https:\/\/[^/`'"]+)/g)].map(m => m[1]));
    const database = /https:\/\/[a-z]+\.supabase\.co/.exec(readFileSync('src/lib/supabase.ts', 'utf8'))![0];
    expect(wanted.length).toBeGreaterThan(0);
    for (const address of [...wanted, database, database.replace('https', 'wss')]) expect(policy.get('connect-src')).toContain(address);
  });
});

describe('the code', () => {
  it('never builds a page from raw text', () => {
    for (const [file, text] of code) expect(/dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(/.test(text), file).toBe(false);
  });

  it('keeps secret files and keys out of the repository', () => {
    expect(tracked.filter(f => /(^|\/)\.env(?!\.example$)|\.pem$|\.key$|^\.backups\//.test(f))).toEqual([]);
    for (const [file, text] of code) expect(/sb_secret_|service_role|eyJ[\w-]{30,}\./.test(text), file).toBe(false);
    expect(readFileSync('.env.example', 'utf8')).not.toMatch(/=(?!your_)\S/);
  });
});

describe('signing in', () => {
  it('refuses passwords that are easy to guess', () => {
    for (const p of ['123456', '654321', '111111', '121212', '123123', '112233', '12345678', '87654321', 'aaaaaaaa', '11112222', 'abcdefgh', 'password', 'Password123', 'qwerty12', 'ahmed2026']) expect(isEasyPassword(p), p).toBe(true);
    expect(isEasyPassword('karim.ali99', 'karim.ali@example.test')).toBe(true);
    for (const p of ['قهوة الصبح ع البلكونة', 'blue river 42 stones', 'ahmed likes long walks', 'v9K!tq2Lx', '483920', '277292']) expect(isEasyPassword(p, 'karim@example.test'), p).toBe(false);
  });

  it('does not show what the server said when it is unexpected', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(describeAuthError('Database error querying schema auth.users')).not.toMatch(/[A-Za-z]/);
    expect(log).toHaveBeenCalled();
  });
});
