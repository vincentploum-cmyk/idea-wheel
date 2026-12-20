'use client';

import { useMemo, useState } from 'react';
import { fmtOdds, fairOdds } from '@/lib/nfl/odds';
import { mispricedView, mispricedRows, mispricedGames } from '@/lib/picks/mispriced';
import { useNow } from '@/components/site/use-now';
import { SortHead } from '@/components/picks/OutlierSort';

// The Mispriced tab, shared by the NFL, NBA and NHL pages (Vincent, 2026-12-13: "compare the price of the books with the
// projected %"): every priced line of a game not yet started where the board's chance beats the chance the price implies,
// the biggest gap first. `rows` from lib/picks/mispriced.js (NFL / NBA) or the NHL picks' `mispriced`; `logoOf` the sport's
// team logo; `record` a line on how such gaps have graded, shown above the table (a string, or a list of them).
// Rows the market read printed (the NBA's since 2026-12-14: `marketRead`, lib/picks/board.js) add the Model column — the
// board's own chance, no price in it — and the legend says how Ours is made from the two.

const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const pts = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1)}`);
// The yes / no bets (no number to go over or under) are named per sport: the NFL's touchdown bets, the NHL's goal scorer.
const SIDES = (yesLabel) => [['all', 'All'], ['over', 'Overs'], ['under', 'Unders'], ['yes', yesLabel], ['no', 'No scorer']];
// The least edge a row needs: our % over the book's %, in points (+3 pts: ours 55% against the book's 52%).
const EDGES = [[0, 'Any edge'], [0.03, '+3 pts'], [0.05, '+5 pts'], [0.1, '+10 pts']];
const PAGE = 100;
// Every column sorts (Vincent, 2026-12-13: "make the columns sortable"): a click sorts by it in its first direction, a second
// click flips it, a row without the figure last; the edge, biggest first, until a header is pressed.
export const MP_SORTS = {
  player: { v: (r) => r.player, dir: 'asc' },
  game: { v: (r) => (r.start ? Date.parse(r.start) : null), dir: 'asc' },
  bet: { v: (r) => `${r.label || r.market} ${String(r.line).padStart(6, '0')}`, dir: 'asc' },
  odds: { v: (r) => r.odds, dir: 'desc' },
  implied: { v: (r) => r.implied, dir: 'desc' },
  noVig: { v: (r) => r.noVig, dir: 'desc' },
  own: { v: (r) => r.own, dir: 'desc' },
  p: { v: (r) => r.p, dir: 'desc' },
  edge: { v: (r) => r.edge, dir: 'desc' },
  ev: { v: (r) => r.ev, dir: 'desc' },
};
export function sortMispriced(rows, { key = 'edge', dir = 'desc' } = {}) {
  const spec = MP_SORTS[key] || MP_SORTS.edge;
  const sign = dir === 'asc' ? 1 : -1;
  return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => {
    const x = spec.v(a); const y = spec.v(b);
    if (x == null && y == null) return i - j;
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return c ? sign * c : i - j;
  }).map(([r]) => r);
}
const nextSort = (cur, k) => (cur.key === k ? { key: k, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: MP_SORTS[k]?.dir || 'desc' });
/** Ours (the Model's, where the market read printed Ours) this far off the books' no-vig chance: check the news first. */
export const NEWS_GAP = 0.25;
/** Whether a row's board chance sits NEWS_GAP or more off the books' no-vig chance (the Model's where it has one). */
export const newsGap = (r) => { const mine = r.own ?? r.p; return r.noVig != null && mine != null && Math.abs(mine - r.noVig) >= NEWS_GAP; };
const fmtKick = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const betOf = (r) => (r.side === 'yes' ? '' : r.side === 'no' ? 'No · ' : `${r.side === 'under' ? 'u' : 'o'}${r.line} `);

function Pills({ label, items, value, onPick }) {
  return (
    <div className="nhlx-tabs is-pills is-small" role="tablist" aria-label={label}>
      {items.map(([k, text]) => <button key={String(k)} type="button" role="tab" aria-selected={value === k} className={`nhlx-tab${value === k ? ' is-active' : ''}`} onClick={() => onPick(k)}>{text}</button>)}
    </div>
  );
}

export default function Mispriced({ rows, logoOf, record = null, empty = 'No priced line on a game still to start.', now = null, yesLabel = 'Yes/no', forecastSources = false, games = null, initialGame = 'all' }) {
  const [side, setSide] = useState('all');
  const [forecast, setForecast] = useState('projection');
  const [minEdge, setMinEdge] = useState(0.03);
  const [market, setMarket] = useState('all');
  const [game, setGame] = useState(initialGame);
  const [alts, setAlts] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [sort, setSort] = useState({ key: 'edge', dir: 'desc' });
  const tick = useNow();
  const t = now ?? tick;   // until the clock is read (the first render), every row stands
  const live = useMemo(() => (t == null ? rows || [] : (rows || []).filter((r) => !(r.start && Date.parse(r.start) <= t))), [rows, t]);
  const gameOptions = useMemo(() => mispricedGames(games, t), [games, t]);
  // A selected game can kick off (or the week can change) while the tab is open.
  const activeGame = games && gameOptions.some(g => g.id === game) ? game : 'all';
  const sourceRows = useMemo(() => !forecastSources || forecast === 'all' ? live : live.filter(r => r.forecastSource === forecast), [live, forecastSources, forecast]);
  const markets = useMemo(() => {
    const m = new Map();
    for (const r of sourceRows) if (r.edge > 0 && !m.has(r.market)) m.set(r.market, r.label || r.market);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [sourceRows]);
  const view = useMemo(() => sortMispriced(mispricedView(sourceRows, { minEdge, side, market, game: activeGame, alts }), sort), [sourceRows, minEdge, side, market, activeGame, alts, sort]);
  const head = { sort, onSort: (k) => setSort((cur) => nextSort(cur, k)) };
  const sides = SIDES(yesLabel).filter(([k]) => k === 'all' || sourceRows.some((r) => r.side === k));
  const list = view.slice(0, shown);
  const model = live.some((r) => r.marketRead);
  const records = (Array.isArray(record) ? record : [record]).filter(Boolean);
  return (
    <>
      {model ? (
        <p className="nhlx-auto-meta ir-bd-legend">
          Lines the books price both ways, games still to start, where <b>Ours</b> beats <b>Book</b> (the best price’s chance).{' '}
          <b>No-vig</b>: the books’ consensus, each book’s margin out. <b>Model</b>: the board’s own chance, no price in it.{' '}
          <b>Ours</b>: No-vig moved toward Model by the share the graded nights earned (a quarter of the gap on points, assists and
          PRA, a fifth on rebounds, a tenth on threes). <b>Edge</b>: Ours over Book in points; <b>EV</b>: a unit’s return at the
          price. <b>Check news</b>: Model {Math.round(NEWS_GAP * 100)}+ points off No-vig, most often a role change the books have priced.
        </p>
      ) : (
        <p className="nhlx-auto-meta ir-bd-legend">
          Every line the books price on a game still to start, where <b>Ours</b> (the chance the board prints, with the odds that chance is worth under it) is higher than <b>Book</b>{' '}
          (the chance the best price implies). <b>No-vig</b> is the books’ own chance with their margin taken out, where both sides are
          priced; <b>Edge</b> is ours over the price in points, <b>EV</b> a unit’s return at the price if ours is right. <b>Check news</b> marks
          ours {Math.round(NEWS_GAP * 100)}+ points off the books’ no-vig chance: most often the books have priced a role change (a
          back-up starting, a starter limited) the board has not seen.
        </p>
      )}
      {records.map((text) => <p key={text} className="nhlx-auto-meta ir-bd-legend">{text}</p>)}
      <div className="nhlx-gl-controls">
        {forecastSources ? <Pills label="Forecast" items={[[ 'projection', 'Updated projections' ], [ 'all', 'All markets' ], [ 'legacy', 'Original model' ]]} value={forecast} onPick={k => { setForecast(k); setMarket('all'); setSide('all'); setShown(PAGE); }} /> : null}
        <Pills label="Side" items={sides} value={side} onPick={(k) => { setSide(k); setShown(PAGE); }} />
        <Pills label="Edge" items={EDGES} value={minEdge} onPick={(k) => { setMinEdge(k); setShown(PAGE); }} />
        {games ? <label className="nhlx-auto-meta">Game{' '}
          <select className="nhlx-input nhlx-input-sm" value={activeGame} onChange={e => { setGame(e.target.value); setShown(PAGE); }}>
            <option value="all">All games</option>
            {gameOptions.map(g => <option key={g.id} value={g.id}>{g.away} @ {g.home} · {fmtKick(g.start)}</option>)}
          </select>
        </label> : null}
        <label className="nhlx-auto-meta">Market{' '}
          <select className="nhlx-input nhlx-input-sm" value={market} onChange={(e) => { setMarket(e.target.value); setShown(PAGE); }}>
            <option value="all">Every market</option>
            {markets.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="nhlx-auto-meta"><input type="checkbox" checked={alts} onChange={(e) => { setAlts(e.target.checked); setShown(PAGE); }} /> Alternate lines</label>
      </div>
      {!view.length ? <p className="nhlx-auto-meta ir-ml-empty">{forecastSources && !sourceRows.length && live.length ? 'No priced lines with this forecast source.' : sourceRows.length ? 'No line clears that edge.' : empty}</p> : (
        <>
          <p className="nhlx-auto-meta">{view.length} line{view.length === 1 ? '' : 's'}{view.length > list.length ? `, the first ${list.length} shown` : ''}.</p>
          <div className="nhlx-db-table-wrap nhlx-pk-table-wrap ir-mp-wrap">
            <table className="nhlx-db-table nhlx-pk-table ir-ml-table ir-mp-table">
              <thead><tr>
                <th className="ir-slate-rank">#</th>
                <SortHead k="player" label="Player" {...head} />
                <SortHead k="game" label="Game" title="Kickoff / puck drop / tip" {...head} />
                <SortHead k="bet" label="Bet" {...head} />
                <SortHead k="odds" label="Price" className="is-num" title="The best book’s price for the side" {...head} />
                <SortHead k="implied" label="Book" className="is-num" title="The chance the price implies" {...head} />
                <SortHead k="noVig" label="No-vig" className="is-num" title="The books’ chance with their margin taken out (both sides priced)" {...head} />
                {model ? <SortHead k="own" label="Model" className="is-num" title="The board’s own chance, no price in it: what Ours leans toward" {...head} /> : null}
                <SortHead k="p" label="Ours" className="is-num" title="The chance the board prints, and under it the price that chance is worth (its fair odds)" {...head} />
                <SortHead k="edge" label="Edge" className="is-num" title="Ours over the price’s chance, in points" {...head} />
                <SortHead k="ev" label="EV" className="is-num" title="A unit’s return at the price on our chance" {...head} />
              </tr></thead>
              <tbody>
                {list.map((r, i) => (
                  <tr key={r.id}>
                    <td className="ir-slate-rank">{i + 1}</td>
                    <td><div className="nhlx-db-player">{logoOf ? <img src={logoOf(r.team)} alt="" width="24" height="24" loading="lazy" className="ir-nfl-logo" /> : null}<span><b>{r.player}</b><small>{r.team}{r.pos ? ` · ${r.pos}` : ''}</small></span></div></td>
                    <td><small>{r.venue === 'H' || r.venue === 'home' ? 'vs' : '@'} {r.opp}{r.start ? ` · ${fmtKick(r.start)}` : ''}</small></td>
                    <td><b>{betOf(r)}</b><small>{r.label}{r.main ? '' : ' · alt'}</small></td>
                    <td className="is-num"><b>{fmtOdds(r.odds)}</b>{r.book ? <small>{r.book}</small> : r.books && !model ? <small>{r.books} books</small> : null}</td>
                    <td className="is-num">{pct(r.implied)}</td>
                    <td className="is-num">{pct(r.noVig)}{r.fairBooks || r.books ? <small title="The books pricing both sides, each pair’s margin out">{r.fairBooks || r.books} books</small> : null}</td>
                    {model ? <td className="is-num">{pct(r.own)}{newsGap(r) ? <small>check news</small> : null}</td> : null}
                    <td className="is-num"><b>{pct(r.p)}</b><small>{fairOdds(r.p)}{!model && newsGap(r) ? ' · check news' : ''}</small>{forecastSources ? <small>{r.forecastSource === 'projection' ? 'Updated projection' : 'Original model'}</small> : null}</td>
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
export function BoardMispriced({ board, labelOf, logoOf, record = null, yesLabel = 'Yes/no', skip = null, marketOnly = false, rowBuilder = mispricedRows, forecastSources = false, gameFilter = false }) {
  const rows = useMemo(() => (board ? rowBuilder(board, { labelOf, skip, marketOnly }) : []), [board, labelOf, skip, marketOnly, rowBuilder]);
  return <Mispriced rows={rows} games={gameFilter ? board?.games || [] : null} forecastSources={forecastSources} logoOf={logoOf} record={record} yesLabel={yesLabel} empty={board ? 'No priced line on a game still to start.' : 'Loading…'} />;
}
