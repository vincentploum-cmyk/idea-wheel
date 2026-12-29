'use client';

import { clearSaved } from '@/lib/site/saved-board';

/** Signing out drops the boards saved in this browser too. */
export default function SignOutButton({ label = 'Sign out' }) {
  return (
    <form action="/auth/signout" method="post" onSubmit={() => { clearSaved(); }}>
      <button type="submit" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm">{label}</button>
    </form>
  );
}
