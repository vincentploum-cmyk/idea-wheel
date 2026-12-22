'use client';

import { useEffect, useState } from 'react';
import Mispriced from '@/components/picks/Mispriced';
import { teamLogo } from '@/lib/nhl-data/teams';

// The NHL's Mispriced tab (Vincent, 2026-12-13): tonight's picks payload's `mispriced` rows (lib/nhl-data/mispriced-pure.js)
// in the shared table, the edge audit's verdict (`reliable`, the History tab's scorecard) above it.
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);

function recordOf(reliable) {
  if (!reliable) return null;
  const s = reliable.sog;
  const shots = s ? `shots plays at a ${pct(s.step)} chance or more landed ${pct(s.hit)} against ${pct(s.implied)} priced (${s.n}, ${s.ret >= 0 ? '+' : '−'}${Math.round(Math.abs(s.ret) * 100)}% a unit)` : 'no shots chance has paid yet';
  const goals = reliable.g ? `goal plays from ${pct(reliable.g.step)} (${reliable.g.n})` : 'no goal chance has paid yet';
  return `Graded this season (${reliable.n.sog} priced shots plays, ${reliable.n.g} goal plays${reliable.to ? ` through ${reliable.to}` : ''}): ${shots}; ${goals}. An edge below those chances has not paid.`;
}

export default function MispricedPanel() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    fetch('/api/nhl/data/picks', { cache: 'no-store' })
      .then(async (res) => { const j = await res.json(); if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`); return j; })
      .then((j) => { if (live) setData(j); })
      .catch((e) => { if (live) setErr(`Couldn’t load tonight’s lines: ${e.message}`); });
    return () => { live = false; };
  }, []);
  if (err) return <div className="nhlx-alert">{err}</div>;
  if (!data) return <div className="nhlx-empty">Loading tonight’s lines…</div>;
  return (
    <section className="nhlx-pk" aria-label="Mispriced">
      <p className="nhlx-auto-sub">{data.date} · {data.games?.length ?? 0} games{data.book ? ` · the book’s lines on ${data.book.withSog} shooters and ${data.book.withGoal} scorers${data.book.at ? `, prices at ${new Date(data.book.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} ET` : ''}` : ''}</p>
      <Mispriced rows={data.mispriced || []} logoOf={teamLogo} yesLabel="Goal scorer" record={recordOf(data.reliable)} empty={data.mispriced ? 'No priced line on a game still to start.' : 'Tonight’s picks carry no prices yet.'} />
    </section>
  );
}
