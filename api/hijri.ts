/**
 * Today's Hijri date as دار الإفتاء المصرية announces it, read from the top of their home page.
 * Their date service itself answers only inside Egypt, and this runs outside it. Vercel keeps the answer for half an hour.
 */
const SOURCE = 'https://www.dar-alifta.org/ar';

const cairoToday = () => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', day: 'numeric', year: 'numeric' }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return { day: part('day'), year: part('year') };
};

/** Finds «25 ديسمبر 2026 – 16 رجب 1448 هـ». A page still on another day gives nothing. */
export function readHijri(page: string, today: { day: number; year: number }): string | null {
  const found = /(\d{1,2})\s+[\u0621-\u064A]+\s+(20\d\d)\s*(?:&ndash;|–|-)[\s\uFEFF]*(\d{1,2})\s+([\u0621-\u064A][\u0621-\u064A ]*?)[\s,،]+(1[45]\d\d)\s*هـ/.exec(page);
  if (!found || Number(found[1]) !== today.day || Number(found[2]) !== today.year) return null;
  return `${Number(found[3])} ${found[4]} ${found[5]}`;
}

// Kept between visits too, so nobody can use this address to flood theirs.
let kept: { hijri: string; day: number; until: number } | null = null;
const answerWith = (hijri: string) => Response.json({ hijri }, { headers: { 'cache-control': 'public, max-age=0, s-maxage=1800' } });

export async function GET(): Promise<Response> {
  const today = cairoToday();
  if (kept && kept.day === today.day && kept.until > Date.now()) return answerWith(kept.hijri);
  try {
    const answer = await fetch(SOURCE, { signal: AbortSignal.timeout(8000) });
    const hijri = answer.ok ? readHijri(await answer.text(), today) : null;
    if (!hijri) throw new Error(`Unexpected answer (${answer.status})`);
    kept = { hijri, day: today.day, until: Date.now() + 30 * 60_000 };
    return answerWith(hijri);
  } catch (e) {
    console.error('Hijri date not available:', e);
    return Response.json({ hijri: null }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
}
