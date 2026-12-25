import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, readHijri } from '../../../api/hijri';
import { calculatedHijri } from '../../arena/hijri';

/** The line as their home page had it on 25 December 2026, with its hidden mark before the Hijri day. */
const LINE = '<div class="date">\n الجمعة, 25 ديسمبر 2026 &ndash; \uFEFF16 رجب  1448 هـ\n</div>';
const today = { day: 25, year: 2026 };

describe('Hijri date', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reads the official line, also for months of two words', () => {
    expect(readHijri(LINE, today)).toBe('16 رجب 1448');
    expect(readHijri(LINE.replace('16 رجب', '01 ذو الحجة'), today)).toBe('1 ذو الحجة 1448');
  });

  it('refuses a page still on yesterday, or one it does not understand', () => {
    expect(readHijri(LINE, { day: 26, year: 2026 })).toBeNull();
    expect(readHijri('<p>30 ديسمبر 2025 م حكم صيام شهر رجب</p>', { day: 30, year: 2025 })).toBeNull();
  });

  it('keeps a good answer for half an hour and never keeps a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ now: new Date('2026-12-24T22:30:00Z'), toFake: ['Date'] }); // 25 December, 00:30 in Cairo
    const ask = async (text: string, status: number) => {
      vi.stubGlobal('fetch', async () => new Response(text, { status }));
      const r = await GET();
      return [r.status, r.headers.get('cache-control'), (await r.json()).hijri];
    };
    expect(await ask(LINE, 200)).toEqual([200, 'public, max-age=0, s-maxage=1800', '16 رجب 1448']);
    // Within the half hour their site is not asked again.
    expect(await ask(LINE, 500)).toEqual([200, 'public, max-age=0, s-maxage=1800', '16 رجب 1448']);
    vi.setSystemTime(new Date('2026-12-24T23:01:00Z'));
    expect(await ask(LINE, 500)).toEqual([502, 'no-store', null]);
    expect(await ask('<html>', 200)).toEqual([502, 'no-store', null]);
  });

  it('calculates a date when offline', () => {
    expect(calculatedHijri('2026-12-25')).toBe('16 رجب 1448');
  });
});
