import { createHash } from 'node:crypto';

// A board's JSON answer with a tag of its content (a weak ETag): a page that already holds the same board sends the tag
// back (If-None-Match, lib/site/saved-board.js) and gets an empty 304 instead of the 20-30 MB again. Still `no-store`:
// the browser's own cache stays out of it, the page keeps its copy itself. Weak, since the gateway recompresses the body.
const bare = (tag) => tag.trim().replace(/^W\//, '');

export function taggedJson(request, payload) {
  const text = JSON.stringify(payload);
  const tag = `W/"${createHash('sha1').update(text).digest('base64url')}"`;
  const headers = { ETag: tag, 'Cache-Control': 'private, no-store' };
  const asked = request.headers.get('if-none-match');
  if (asked && asked.split(',').some((t) => bare(t) === bare(tag))) return new Response(null, { status: 304, headers });
  return new Response(text, { headers: { ...headers, 'Content-Type': 'application/json' } });
}
