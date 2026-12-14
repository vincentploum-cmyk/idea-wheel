import { authorize, DATE_RE, todayET, addDays } from '@/lib/nhl-data/util';
import { readJson } from '@/lib/nhl-store';
import { gamesPath, prevSlotsBefore, rereadSnapshot } from '@/lib/nhl-data/ingest';
import { positionsPath } from '@/lib/nhl-data/positions';
import { auditDate, owedSides } from '@/lib/nhl-data/lineup-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_DAYS = 45;

// Admin: which stored games still owe a post-game lineup read. `?from=&to=` (ET dates; the default
// is the last 14 days through yesterday, at most 45 days): per date every stored game with, per team,
// where its positions came from, the tweet's time from puck drop, and what a re-stamp would change;
// `owed` lists the sides a post-game read could still improve. Update them with the lineups
// workflow: dispatch nhl-lineups.yml with `backfill_from=<first date>` and `date=<last date>`.
export async function GET(request) {
  const auth = await authorize(request);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  // A real date, checked before addDays reads it: an impossible one throws there (toISOString of an Invalid Date).
  const okDate = (s) => DATE_RE.test(s) && Number.isFinite(Date.parse(`${s}T12:00:00Z`));
  const bad = () => Response.json({ error: 'bad date range' }, { status: 400 });
  const to = url.searchParams.get('to') || addDays(todayET(), -1);
  if (!okDate(to)) return bad();
  const from = url.searchParams.get('from') || addDays(to, -13);
  if (!okDate(from) || from > to) return bad();
  const dates = [];
  for (let d = from; d <= to && dates.length < MAX_DAYS; d = addDays(d, 1)) dates.push(d);
  const out = [];
  for (const date of dates) {
    const [games, snapshot] = await Promise.all([readJson(gamesPath(date)), readJson(positionsPath(date))]);
    if (!games?.games?.length) continue;
    // What a re-stamp reads: each team's previous game and the snapshot's tweet read again (restampPositions).
    const prev = await prevSlotsBefore(games.games, date).catch(() => ({}));
    const { snap } = await rereadSnapshot(games.games, snapshot, date, prev).catch(() => ({ snap: snapshot }));
    out.push(auditDate(date, games, snap, prev));
  }
  const totals = { dates: out.length, games: 0, sides: 0, byVerdict: {}, owed: 0, pendingRestamp: 0, skaters: 0, fromLineup: 0, noLine: 0 };
  for (const d of out) {
    totals.games += d.summary.games; totals.sides += d.summary.sides; totals.owed += d.summary.owed; totals.pendingRestamp += d.summary.pendingRestamp;
    totals.noLine += d.summary.noLine;
    totals.skaters += d.summary.skaters; totals.fromLineup += d.summary.fromLineup;
    for (const [k, v] of Object.entries(d.summary.byVerdict)) totals.byVerdict[k] = (totals.byVerdict[k] || 0) + v;
  }
  return Response.json({
    from, to, totals, owed: owedSides(out), dates: out,
    howToUpdate: 'Dispatch the "NHL lineups" workflow with backfill_from=<first date> and date=<last date>: it posts each date\'s GameDayTweets pages and runs the post-game settle, which re-captures the snapshot and re-stamps the stored box scores.',
  }, { headers: { 'Cache-Control': 'no-store' } });
}
