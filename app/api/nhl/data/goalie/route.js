import { authorize, todayET, DATE_RE } from '@/lib/nhl-data/util';
import { loadGoalieRows } from '@/lib/nhl-data/goalies';
import { goalieCardRead } from '@/lib/nhl-data/goalie-card';
import { PF_GOALIE_PROPS_PATH, goaliePropsPath, savesLineFor } from '@/lib/nhl-data/goalie-props';
import { readJson } from '@/lib/nhl-store';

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
  const [rows, own, latest] = await Promise.all([loadGoalieRows(date), readJson(goaliePropsPath(date)).catch(() => null), readJson(PF_GOALIE_PROPS_PATH).catch(() => null)]);
  const read = goalieCardRead(rows, { id, name, team: url.searchParams.get('team') || null, vs: url.searchParams.get('vs') || null });
  // Tonight's saves line from the book (the date's own pull, else the latest pull made for the date): the card colours each game's saves by it.
  const props = own || (latest?.date === date ? latest : null);
  const saves = read.found ? savesLineFor(props, { name: read.name }, read.team) : null;
  return Response.json({ date, ...read, line: saves?.line ?? null, lineBook: saves?.book ?? null });
}
