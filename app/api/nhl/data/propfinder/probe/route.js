import { authorize } from '@/lib/nhl-data/util';
import { pfGetJson, propfinderConfigured } from '@/lib/nhl-data/propfinder-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Admin or the sync token, read-only: one signed-in GET against PropFinder's API, answered as sent, so a route or a
// spelling can be looked at before a reader is written for it (never guessed: CLAUDE.md). `?path=/NHL/…` (the three
// leagues' routes — /NHL/, /NBA/, /NFL/ —, the odds pages' and the config lists only); `&odds=1` trims a players answer to each player's name and
// odds items (the game logs make the whole answer several MB).
const ALLOWED = /^\/(NHL|nhl|NBA|nba|NFL|nfl|odds|config)\//;
export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const path = url.searchParams.get('path') || '';
  if (!ALLOWED.test(path) || path.includes('..')) return Response.json({ error: 'path must start with /NHL/, /NBA/, /NFL/, /odds/ or /config/' }, { status: 400 });
  if (!propfinderConfigured()) return Response.json({ error: 'PropFinder is not configured' }, { status: 503 });
  try {
    let got = await pfGetJson(path);
    if (url.searchParams.get('odds') && Array.isArray(got)) got = got.map((p) => ({ id: p?.id, name: p?.name, keys: p && typeof p === 'object' ? Object.keys(p) : null, odds: p?.odds ?? null, lastLines: p?.lastLines ?? null }));
    return Response.json({ path, answer: got }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return Response.json({ path, error: String(err?.message || err), status: err?.status ?? null }, { status: 502 });
  }
}
