import { authorize } from '@/lib/nhl-data/util';
import { resolveWeek, leansReport, logLeans } from '@/lib/nfl/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Team Tendencies' lean (lib/nfl/tendencies.js; docs/audits/2026-12-13-nfl-propfinder-pages.md), graded: every row logged
// before its kickoff this season against the stored box scores. ?season= (this week's by default); ?rows=0 leaves the rows
// out. Admin session or the sync token. POST logs this week's rows now (the pulls and the board's page do it on their own).
export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  try {
    const season = Number(url.searchParams.get('season')) || (await resolveWeek({})).season;
    const report = await leansReport({ season });
    if (url.searchParams.get('rows') === '0') delete report.rows;
    return Response.json(report, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[nfl] leans report failed:', err);
    return Response.json({ error: 'leans_failed', detail: err.message }, { status: 500 });
  }
}

export async function POST(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  try {
    const wk = await resolveWeek({});
    return Response.json({ ok: true, week: wk, ...(await logLeans(wk)) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[nfl] leans log failed:', err);
    return Response.json({ error: 'leans_log_failed', detail: err.message }, { status: 500 });
  }
}
