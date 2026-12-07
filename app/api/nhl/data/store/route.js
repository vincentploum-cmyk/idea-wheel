import { authorize } from '@/lib/nhl-data/util';
import { checkKey, listNames, readBlob, readJson } from '@/lib/nhl-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Read-only window on the store, so a study reads the site's own files instead of a reconstruction
// (Vincent, 2026-12-06: "do whatever it takes to get you access to all data we stored on our website").
//   ?list=<folder>  the names directly under a folder (`data/propfinder`, `data/slates/2026-12-06`, `runs`)
//   ?path=<file>    one stored file: a .json file parsed, anything else as its bytes
// Admin session or the sync token. `data/config/` (the sync token's hash) is never served. No writes.
const PRIVATE = /^\/*data\/config(\/|$)/i;

export async function GET(request) {
  const auth = await authorize(request, { allowToken: true });
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const list = url.searchParams.get('list');
  const path = url.searchParams.get('path');
  const key = (list ?? path ?? '').replace(/\/+$/, '');
  try { checkKey(key); } catch { return Response.json({ error: 'bad path' }, { status: 400 }); }
  if (PRIVATE.test(key)) return Response.json({ error: 'private' }, { status: 403 });
  try {
    if (list != null) {
      const names = (await listNames(key)).filter((n) => !PRIVATE.test(`${key}/${n}`));
      return Response.json({ folder: key, names }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (/\.json$/i.test(key)) {
      const value = await readJson(key);
      if (value == null) return Response.json({ error: 'not found' }, { status: 404 });
      return Response.json(value, { headers: { 'Cache-Control': 'no-store' } });
    }
    const blob = await readBlob(key).catch(() => null);
    if (!blob) return Response.json({ error: 'not found' }, { status: 404 });
    return new Response(Buffer.from(await blob.arrayBuffer()), { headers: { 'Content-Type': blob.type || 'application/octet-stream', 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[nhl] store read failed:', err);
    return Response.json({ error: 'read_failed', detail: err.message }, { status: 500 });
  }
}
