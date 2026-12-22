import { authorize, DATE_RE } from '@/lib/nhl-data/util';
import { priceGapPage } from '@/lib/nhl-data/price-gap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Admin (or the sync token): the price-gap page (lib/nhl-data/price-gap.js): today's gaps on games still to start, the
// record over ?from=&to= against the close and the results, the patterns' test and the data's health. Read only.
export async function GET(request) {
  const auth = await authorize(request);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || undefined;
  const to = url.searchParams.get('to') || undefined;
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) return Response.json({ error: 'bad date' }, { status: 400 });
  try {
    return Response.json(await priceGapPage({ from, to }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[price-gap] page failed:', err);
    return Response.json({ error: 'price_gap_failed', detail: err.message }, { status: 500 });
  }
}
