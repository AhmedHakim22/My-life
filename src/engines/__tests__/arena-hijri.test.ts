import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../../api/hijri';
import { calculatedHijri } from '../../arena/hijri';

/** The service answers in UTF-16. The first answer below is what it really sent on 25 December 2026. */
const wide = (text: string) => new Uint8Array([0xff, 0xfe, ...[...text].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
const answers = (text: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(wide(text), { status, headers: { 'content-type': 'application/json; charset=utf-16' } }));

describe('Hijri date', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the official answer, also for months of two words', async () => {
    answers('"16 رجب  1448"');
    expect(await (await GET()).json()).toEqual({ hijri: '16 رجب 1448' });
    answers('"01 ذو الحجة  1448"');
    expect(await (await GET()).json()).toEqual({ hijri: '1 ذو الحجة 1448' });
  });

  it('passes on nothing it does not understand, and does not keep the failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [text, status] of [['<html>', 200], ['"16 رجب  1448"', 500]] as const) {
      answers(text, status);
      const r = await GET();
      expect([r.status, r.headers.get('cache-control'), (await r.json()).hijri]).toEqual([502, 'no-store', null]);
    }
  });

  it('calculates a date when offline', () => {
    expect(calculatedHijri('2026-12-25')).toBe('16 رجب 1448');
  });
});
