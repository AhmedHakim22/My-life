/**
 * Today's Hijri date as دار الإفتاء المصرية announces it. A browser may not read their service directly,
 * so this passes it on, and Vercel keeps the answer for half an hour to go easy on them.
 */
const SOURCE = 'https://di107.dar-alifta.org/api/HijriDate?langID=1';

export async function GET(): Promise<Response> {
  try {
    const answer = await fetch(SOURCE, { signal: AbortSignal.timeout(6000) });
    const bytes = await answer.arrayBuffer();
    const isWide = /utf-16/i.test(answer.headers.get('content-type') ?? '');
    const date = /(\d{1,2})\s+([\u0621-\u064A][\u0621-\u064A ]*?)[\s,،]+(1[45]\d\d)/.exec(new TextDecoder(isWide ? 'utf-16le' : 'utf-8').decode(bytes));
    if (!answer.ok || !date) throw new Error(`Unexpected answer (${answer.status})`);
    return Response.json({ hijri: `${Number(date[1])} ${date[2]} ${date[3]}` }, { headers: { 'cache-control': 'public, max-age=0, s-maxage=1800' } });
  } catch (e) {
    console.error('Hijri date not available:', e);
    return Response.json({ hijri: null }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
}
