import { authorize, DATE_RE } from '@/lib/nhl-data/util';
import { resolveSlate, teamWithoutFor } from '@/lib/nba/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The Without a player tab: ?team=ABBR&date=YYYY-MM-DD → every player of the team with the games he missed this season and
// each teammate's averages with and without him, from the slate's PropFinder pull (lib/picks/out-boosts.js teamWithout).
export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const team = String(url.searchParams.get('team') || '').toUpperCase();
  const date = url.searchParams.get('date');
  if (!/^[A-Z]{2,4}$/.test(team)) return Response.json({ error: 'bad team' }, { status: 400 });
  if (date && !DATE_RE.test(date)) return Response.json({ error: 'bad date' }, { status: 400 });
  try {
    const slate = await resolveSlate({ date });
    const got = await teamWithoutFor(slate, team);
    if (!got) return Response.json({ error: 'not_found', detail: `No PropFinder logs for ${team} on this date` }, { status: 404 });
    return Response.json({ date: slate.date, ...got }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[nba] without failed:', err);
    return Response.json({ error: 'without_failed', detail: err.message }, { status: 500 });
  }
}
