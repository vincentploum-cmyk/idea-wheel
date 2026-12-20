import { authorize } from '@/lib/nhl-data/util';
import { resolveWeek, accuracyReport } from '@/lib/nfl/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const query = new URL(request.url).searchParams;
  const input = query.get('season');
  if (input !== null && !/^\d{4}$/.test(input)) return Response.json({ error: 'bad season' }, { status: 400 });
  const season = input === null ? (await resolveWeek({})).season : Number(input);
  if (season < 2000 || season > 2100) return Response.json({ error: 'bad season' }, { status: 400 });
  try {
    return Response.json(await accuracyReport({ season, rows: query.get('rows') === '1' }), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[nfl] accuracy report failed:', err.message);
    return Response.json({ error: 'accuracy_report_failed' }, { status: 500 });
  }
}
