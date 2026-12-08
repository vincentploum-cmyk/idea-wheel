'use client';

import { useEffect, useState } from 'react';
import { TeamLogo } from './media';
import { PfTable } from './pf-ui';

const pct3 = (v) => (v == null ? '—' : Number(v).toFixed(3).replace(/^0/, '.'));
const dateText = (d) => { const [y, m, day] = String(d).split('-'); return `${Number(m)}/${Number(day)}/${String(y).slice(2)}`; };

function Totals({ label, t }) {
  return (
    <div className="nhlx-gc-tile">
      <small>{label}</small>
      <b>{t?.games ? `${t.svPerGame} saves` : '—'}</b>
      <span>{t?.games ? `${t.games} game${t.games === 1 ? '' : 's'} · ${t.saPerGame} shots · ${pct3(t.pct)}` : 'no games'}</span>
    </div>
  );
}

function GameTable({ games, empty }) {
  if (!games?.length) return <div className="nhlx-empty">{empty}</div>;
  return (
    <PfTable>
      <thead><tr><th>Date</th><th>Opp</th><th>SV</th><th>SA</th><th>GA</th><th>SV%</th><th></th></tr></thead>
      <tbody>
        {games.map((g) => (
          <tr key={`${g.date}-${g.opp}`}>
            <td>{dateText(g.date)}</td>
            <td>{g.venue === 'A' ? '@' : 'vs'} {g.opp}</td>
            <td><b>{g.sv}</b></td>
            <td>{g.sa}</td>
            <td>{g.ga}</td>
            <td>{pct3(g.pct)}</td>
            <td className="nhlx-gc-flag">{g.starter ? (g.decision || 'start') : 'relief'}</td>
          </tr>
        ))}
      </tbody>
    </PfTable>
  );
}

/** The opposing goalie: his saves over the last games and his games against the team whose rink it is. */
export function GoalieCard({ req, onClose }) {
  const [g, setG] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    const q = new URLSearchParams();
    if (req.id) q.set('id', String(req.id));
    if (req.name) q.set('name', req.name);
    if (req.team) q.set('team', req.team);
    if (req.vs) q.set('vs', req.vs);
    if (req.date) q.set('date', req.date);
    fetch(`/api/nhl/data/goalie?${q}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((j) => { if (live) setG(j); })
      .catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [req]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('nhlx-modal-open');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('nhlx-modal-open'); };
  }, [onClose]);
  const name = g?.name || req.name;
  const team = g?.team || req.team;
  return (
    <div className="nhlx-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="nhlx-modal-card nhlx-gc" onClick={(e) => e.stopPropagation()}>
        <div className="nhlx-gc-top">
          <button type="button" className="nhlx-pc-back" onClick={onClose} aria-label="Close">←</button>
          {team ? <TeamLogo abbr={team} size={28} /> : null}
          <h3>{name}</h3>
          <small>{team}{req.vs ? ` · in net against ${req.vs}` : ''}</small>
        </div>
        {err && <div className="nhlx-alert" style={{ margin: 16 }}>⚠ Couldn’t load this goalie: {err}</div>}
        {!g && !err && <div className="nhlx-empty" style={{ margin: 16 }}>Loading goalie…</div>}
        {g && !g.found && <div className="nhlx-empty" style={{ margin: 16 }}>No stored games for {name} yet.</div>}
        {g?.found && (
          <div className="nhlx-gc-body">
            <div className="nhlx-gc-tiles">
              <Totals label="Last 5" t={g.l5} />
              <Totals label="Last 10" t={g.l10} />
              <Totals label={`vs ${req.vs || 'opponent'} (h2h)`} t={g.h2hTotals} />
              <Totals label="Stored games" t={g.all} />
            </div>
            <h4>Last {g.recent.length} games</h4>
            <GameTable games={g.recent} empty="No games." />
            <h4>Head to head{req.vs ? ` vs ${req.vs}` : ''}</h4>
            <GameTable games={g.h2h} empty={`${name} has no stored game against ${req.vs || 'this team'} (this season and last).`} />
          </div>
        )}
      </div>
    </div>
  );
}
