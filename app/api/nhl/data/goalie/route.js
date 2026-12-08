import { authorize, todayET, DATE_RE } from '@/lib/nhl-data/util';
import { loadGoalieRows } from '@/lib/nhl-data/goalies';
import { goalieCardRead } from '@/lib/nhl-data/goalie-card';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Admin: one goalie's recent games (saves, shots against, goals against) and his games against `vs`
// (?id=&name=&team=&vs=&date=), from the stored goalie rows of this season and last.
export async function GET(request) {
  const auth = await authorize(request);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id')) || null;
  const name = url.searchParams.get('name') || null;
  if (!id && !name) return Response.json({ error: 'bad goalie' }, { status: 400 });
  const date = DATE_RE.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : todayET();
  const rows = await loadGoalieRows(date);
  return Response.json({ date, ...goalieCardRead(rows, { id, name, team: url.searchParams.get('team') || null, vs: url.searchParams.get('vs') || null }) });
}
