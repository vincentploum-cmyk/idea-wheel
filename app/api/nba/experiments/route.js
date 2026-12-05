import { authorize, DATE_RE, todayET } from '@/lib/nhl-data/util';
import { experimentsReport } from '@/lib/nba/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// The NBA experiments graded (lib/picks/experiments.js; the flags in lib/model-flags.js): ?from=YYYY-MM-DD&to=YYYY-MM-DD,
// the last 14 nights by default. Each logged game's reads of both versions, as they stood before its tip, against the stored
// box scores: the minutes and the thin gate with the vacated minutes in full and at half, PRA's own centre against the one from
// its parts (error, the main rung's chance — Brier, log loss, buckets — and the edge picks each makes). Admin or the sync token.
export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const to = url.searchParams.get('to') || todayET();
  const back = new Date(`${to}T12:00:00Z`); back.setUTCDate(back.getUTCDate() - 13);
  const from = url.searchParams.get('from') || back.toISOString().slice(0, 10);
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return Response.json({ error: 'bad date' }, { status: 400 });
  try {
    return Response.json(await experimentsReport({ from, to }), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[nba] experiments report failed:', err);
    return Response.json({ error: 'experiments_failed', detail: err.message }, { status: 500 });
  }
}
