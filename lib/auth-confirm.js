/**
 * Where /auth/confirm's button goes, from the query the magic link landed with: on to the callback with the code,
 * or, when Supabase sent no code (the link expired or was already used: it redirects with `error`, `error_code`),
 * back to sign-in with the note that says so and the path the link was for.
 */
export function callbackHref(params) {
  const code = params.get('code');
  const next = params.get('next') || '';
  const qs = new URLSearchParams();
  if (code) qs.set('code', code);
  else if (params.get('error') || params.get('error_code')) qs.set('error', 'auth');
  if (next) qs.set('next', next);
  const s = qs.toString();
  return `${code ? '/auth/callback' : '/auth/login'}${s ? `?${s}` : ''}`;
}
