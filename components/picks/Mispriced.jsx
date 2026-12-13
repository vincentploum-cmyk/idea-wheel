'use client';

import { useMemo, useState } from 'react';
import { fmtOdds } from '@/lib/nfl/odds';
import { mispricedView, mispricedRows } from '@/lib/picks/mispriced';
import { useNow } from '@/components/site/use-now';

// The Mispriced tab, shared by the NFL, NBA and NHL pages (Vincent, 2026-12-13: "compare the price of the books with the
// projected %"): every priced line of a game not yet started where the board's chance beats the chance the price implies,
// the biggest gap first. `rows` from lib/picks/mispriced.js (NFL / NBA) or the NHL picks' `mispriced`; `logoOf` the sport's
// team logo; `record` a line on how such gaps have graded, shown above the table.

const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const pts = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1)}`);
// The yes / no bets (no number to go over or under) are named per sport: the NFL's touchdown bets, the NHL's goal scorer.
const SIDES = (yesLabel) => [['all', 'All'], ['over', 'Overs'], ['under', 'Unders'], ['yes', yesLabel]];
const EDGES = [[0, 'Any edge'], [0.03, '3+'], [0.05, '5+'], [0.1, '10+']];
const PAGE = 100;
/** Ours this far off the books' no-vig chance: the row says to check the news before the price. */
export const NEWS_GAP = 0.25;
const fmtKick = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const betOf = (r) => (r.side === 'yes' ? '' : `${r.side === 'under' ? 'u' : 'o'}${r.line} `);

function Pills({ label, items, value, onPick }) {
  return (
    <div className="nhlx-tabs is-pills is-small" role="tablist" aria-label={label}>
      {items.map(([k, text]) => <button key={String(k)} type="button" role="tab" aria-selected={value === k} className={`nhlx-tab${value === k ? ' is-active' : ''}`} onClick={() => onPick(k)}>{text}</button>)}
    </div>
  );
}

export default function Mispriced({ rows, logoOf, record = null, empty = 'No priced line on a game still to start.', now = null, yesLabel = 'Yes/no' }) {
  const [side, setSide] = useState('all');
  const [minEdge, setMinEdge] = useState(0.03);
  const [market, setMarket] = useState('all');
  const [alts, setAlts] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const tick = useNow();
  const t = now ?? tick;   // until the clock is read (the first render), every row stands
  const live = useMemo(() => (t == null ? rows || [] : (rows || []).filter((r) => !(r.start && Date.parse(r.start) <= t))), [rows, t]);
  const markets = useMemo(() => {
    const m = new Map();
    for (const r of live) if (r.edge > 0 && !m.has(r.market)) m.set(r.market, r.label || r.market);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [live]);
  const view = useMemo(() => mispricedView(live, { minEdge, side, market, alts }), [live, minEdge, side, market, alts]);
  const sides = SIDES(yesLabel).filter(([k]) => k === 'all' || live.some((r) => r.side === k));
  const list = view.slice(0, shown);
  return (
    <>
      <p className="nhlx-auto-meta ir-bd-legend">
        Every line the books price on a game still to start, where <b>Ours</b> (the chance the board prints) is higher than <b>Book</b>{' '}
        (the chance the best price implies). <b>No-vig</b> is the books’ own chance with their margin taken out, where both sides are
        priced; <b>Edge</b> is ours over the price in points, <b>EV</b> a unit’s return at the price if ours is right. <b>Check news</b> marks
        ours {Math.round(NEWS_GAP * 100)}+ points off the books’ no-vig chance: most often the books have priced a role change (a
        back-up starting, a starter limited) the board has not seen.
      </p>
      {record ? <p className="nhlx-auto-meta ir-bd-legend">{record}</p> : null}
      <div className="nhlx-gl-controls">
        <Pills label="Side" items={sides} value={side} onPick={(k) => { setSide(k); setShown(PAGE); }} />
        <Pills label="Edge" items={EDGES} value={minEdge} onPick={(k) => { setMinEdge(k); setShown(PAGE); }} />
        <label className="nhlx-auto-meta">Market{' '}
          <select className="nhlx-input nhlx-input-sm" value={market} onChange={(e) => { setMarket(e.target.value); setShown(PAGE); }}>
            <option value="all">Every market</option>
            {markets.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="nhlx-auto-meta"><input type="checkbox" checked={alts} onChange={(e) => { setAlts(e.target.checked); setShown(PAGE); }} /> Alternate lines</label>
      </div>
      {!view.length ? <p className="nhlx-auto-meta ir-ml-empty">{live.length ? 'No line clears that edge.' : empty}</p> : (
        <>
          <p className="nhlx-auto-meta">{view.length} line{view.length === 1 ? '' : 's'}{view.length > list.length ? `, the first ${list.length} shown` : ''}.</p>
          <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
            <table className="nhlx-db-table nhlx-pk-table ir-ml-table">
              <thead><tr>
                <th className="ir-slate-rank">#</th><th>Player</th><th>Game</th><th>Bet</th>
                <th className="is-num" title="The best book’s price for the side">Price</th>
                <th className="is-num" title="The chance the price implies">Book</th>
                <th className="is-num" title="The books’ chance with their margin taken out (both sides priced)">No-vig</th>
                <th className="is-num" title="The chance the board prints">Ours</th>
                <th className="is-num" title="Ours over the price’s chance, in points">Edge</th>
                <th className="is-num" title="A unit’s return at the price on our chance">EV</th>
              </tr></thead>
              <tbody>
                {list.map((r, i) => (
                  <tr key={r.id}>
                    <td className="ir-slate-rank">{i + 1}</td>
                    <td><div className="nhlx-db-player">{logoOf ? <img src={logoOf(r.team)} alt="" width="24" height="24" loading="lazy" className="ir-nfl-logo" /> : null}<span><b>{r.player}</b><small>{r.team}{r.pos ? ` · ${r.pos}` : ''}</small></span></div></td>
                    <td><small>{r.venue === 'H' || r.venue === 'home' ? 'vs' : '@'} {r.opp}{r.start ? ` · ${fmtKick(r.start)}` : ''}</small></td>
                    <td><b>{betOf(r)}</b><small>{r.label}{r.main ? '' : ' · alt'}</small></td>
                    <td className="is-num"><b>{fmtOdds(r.odds)}</b>{r.book ? <small>{r.book}</small> : r.books ? <small>{r.books} books</small> : null}</td>
                    <td className="is-num">{pct(r.implied)}</td>
                    <td className="is-num">{pct(r.noVig)}</td>
                    <td className="is-num"><b>{pct(r.p)}</b>{r.noVig != null && Math.abs(r.p - r.noVig) >= NEWS_GAP ? <small>check news</small> : null}</td>
                    <td className="is-num">{pts(r.edge)}</td>
                    <td className="is-num">{r.ev == null ? '—' : `${r.ev >= 0 ? '+' : '−'}${Math.round(Math.abs(r.ev) * 100)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.length > list.length ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => setShown(view.length)}>Show all {view.length}</button> : null}
        </>
      )}
    </>
  );
}

/** The NFL / NBA tab: the rows read off the board on the page (`labelOf` the sport's market names). */
export function BoardMispriced({ board, labelOf, logoOf, record = null, yesLabel = 'Yes/no' }) {
  const rows = useMemo(() => (board ? mispricedRows(board, { labelOf }) : []), [board, labelOf]);
  return <Mispriced rows={rows} logoOf={logoOf} record={record} yesLabel={yesLabel} empty={board ? 'No priced line on a game still to start.' : 'Loading…'} />;
}
