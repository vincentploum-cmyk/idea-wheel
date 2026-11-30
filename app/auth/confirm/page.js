'use client';

import SiteHeader from '@/components/nhl/SiteHeader';
import { useLocationSearch } from '@/lib/use-location-search';
import { callbackHref } from '@/lib/auth-confirm';

// Mail providers (Outlook/Hotmail especially) prefetch links to scan them,
// which would burn the single-use magic-link code. This page needs one real
// click before the code is redeemed at /auth/callback.
export default function ConfirmSignInPage() {
  // The link stays disabled until the browser has the query string; it is
  // never part of the server-rendered HTML, so link scanners can't follow it.
  const search = useLocationSearch();
  const href = search === null ? null : callbackHref(new URLSearchParams(search));
  // No code in the link (expired, or used once already, a mail scanner's visit included): there is nothing to
  // confirm, so the page says so and the button asks for a new link.
  const dead = !!href && !href.startsWith('/auth/callback');

  return (
    <>
      <SiteHeader />
      <main className="nhlx-center nhlx-glow">
        <div className="nhlx-panel">
          <span className="nhlx-eyebrow">{dead ? 'Sign-in link' : 'One more click'}</span>
          <h1>{dead ? 'This link can\u2019t sign you in' : 'Confirm it\u2019s you'}</h1>
          <p>{dead
            ? 'Sign-in links work once and expire after a while. Request a new one.'
            : 'Some email providers scan links automatically, so the model needs one real click to finish signing you in.'}</p>
          <a href={href || '#'} className="nhlx-btn" style={{ marginTop: 26, width: '100%' }} aria-disabled={!href}>
            {dead ? 'Request a new link' : 'Finish signing in'}
          </a>
        </div>
      </main>
    </>
  );
}
