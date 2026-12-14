import { authorize, DATE_RE, todayET } from '@/lib/nhl-data/util';
import { clvReport } from '@/lib/nba/store';
import { clvRecordLine } from '@/lib/picks/clv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// The NBA closing-line log graded (lib/picks/clv.js; Vincent, 2026-12-14: "find ways to beat the books"):
// ?from=YYYY-MM-DD&to=YYYY-MM-DD, the last 14 nights by default. The best bets on the market read against the closing no-vig
// price (how often the price taken beat it, by how many points, the value at the close, the record at the price), where the
// board's own number disagreed with the books whether the market moved its way by the tip, and the chances against the
// results (the books' at the first read and at the close, the board's printed and its own). `record`: the Mispriced tab's
// line. Admin or the sync token.
export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const to = url.searchParams.get('to') || todayET();
  const back = new Date(`${to}T12:00:00Z`); back.setUTCDate(back.getUTCDate() - 13);
  const from = url.searchParams.get('from') || back.toISOString().slice(0, 10);
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return Response.json({ error: 'bad date' }, { status: 400 });
  try {
    const report = await clvReport({ from, to });
    return Response.json({ ...report, record: clvRecordLine(report) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[nba] closing-line report failed:', err);
    return Response.json({ error: 'clv_failed', detail: err.message }, { status: 500 });
  }
}
