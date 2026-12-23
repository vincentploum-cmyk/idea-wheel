'use client';

// The Without a player tab (Vincent, 2026-12-23: "For nba, I need to have a without player x tab"): pick any player of
// tonight's teams, out or not, and read every teammate's season with him and without him. The Teammates out tab is the same
// read for the players already ruled out. Figures: /api/nba/without (lib/picks/out-boosts.js teamWithout).
import { useEffect, useMemo, useState } from 'react';
import { SortHead } from '@/components/picks/OutlierSort';
import { NbaPlayerCardProvider, useNbaPlayerCard } from './NbaPlayerCard';
import { STATS, StatCells, nextSort, num, sortBoosts } from './NbaOutBoosts';

const SHOW_GAMES = 8;
const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const games = (n) => `${n} game${n === 1 ? '' : 's'}`;

/** The player the tab opens on: out tonight first, then the most minutes among those who missed a game. */
export const firstPick = (players, outKeys = new Set()) => {
  const able = (players || []).filter((p) => p.rows.length);
  return (able.find((p) => outKeys.has(p.key)) || able[0] || players?.[0])?.key || '';
};

/** One pick's teammates; `side` is the board's side of his team (tonight's projections, who is out). */
export function WithoutTable({ pick, side = null, onOpen = () => {} }) {
  const [sort, setSort] = useState({ key: 'min', dir: 'desc' });
  const [by, setBy] = useState('gap');
  const [gains, setGains] = useState(false);
  const stat = STATS.some(([k]) => k === sort.key) ? sort.key : 'min';
  const rows = useMemo(() => {
    const on = new Map((side?.players || []).map((p) => [p.key, p]));
    const out = new Set((side?.out || []).map((o) => o.key));
    return sortBoosts(pick.rows.filter((r) => !gains || (r.stats[stat]?.gap ?? 0) > 0).map((r) => {
      const p = on.get(r.key) || null;
      return { ...r, ref: p, isOut: !!p?.out || out.has(r.key), proj: p?.ranges || {} };
    }), { ...sort, by });
  }, [pick, side, gains, stat, sort, by]);
  const pickOut = (side?.out || []).some((o) => o.key === pick.key) || !!side?.players?.find((p) => p.key === pick.key)?.out;
  const head = { sort, onSort: (k) => setSort((cur) => nextSort(cur, k)) };
  const n = pick.missed.length;
  return (
    <>
      <p className="ir-wo-sum">
        <b>{pick.name}</b> played {games(pick.played)} this season{pick.min != null ? ` at ${num(pick.min)} minutes` : ''}; the team played {n ? games(n) : 'none'} without him.{pickOut ? ' He is out tonight.' : ''}
        {n ? <small>{pick.missed.slice(0, SHOW_GAMES).map((g) => `${g.date ? day(g.date) : ''}${g.opp ? ` ${g.opp}` : ''}`.trim()).join(' · ')}{n > SHOW_GAMES ? ` · and ${n - SHOW_GAMES} more` : ''}</small> : null}
      </p>
      {!pick.rows.length ? <p className="nhlx-auto-meta ir-ml-empty">{n ? 'No teammate has played 3 games with him and one without him this season.' : 'He has not missed a game this season, so there is nothing to compare.'}</p> : (
        <>
          <div className="nhlx-tabs is-pills is-small" role="tablist" aria-label="A stat column sorts by">
            {[['gap', 'Sort stats by gain'], ['without', 'by avg without']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={by === k} className={`nhlx-tab${by === k ? ' is-active' : ''}`} onClick={() => setBy(k)}>{l}</button>)}
          </div>
          <div className="ir-ob-filters">
            <label className="nhlx-pc-check"><input type="checkbox" checked={gains} onChange={(e) => setGains(e.target.checked)} /> Gains only</label>
            <small className="nhlx-auto-meta">{rows.length} teammate{rows.length === 1 ? '' : 's'}</small>
          </div>
          {!rows.length ? <p className="nhlx-auto-meta ir-ml-empty">Nobody gains on this stat.</p> : (
            <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
              <table className="nhlx-db-table nhlx-pk-table ir-ob-table">
                <thead><tr>
                  <SortHead k="player" label="Teammate" title={`His averages this season with ${pick.name} → without him`} {...head} />
                  <SortHead k="gp" label="GP w/o" className="is-num ir-ob-wide" title={`His games this season without ${pick.name}`} {...head} />
                  {STATS.map(([k, l]) => <SortHead key={k} k={k} label={l} className={`is-num${k === stat ? ' is-lead' : ''}`} title={`${l} a game: with ${pick.name} → without him, the gap under it`} {...head} />)}
                  <SortHead k="tonight" label="Tonight" className="is-num" title="The board’s projection and the book’s main line as things stand (points under minutes and threes); sorts by the points projection" {...head} />
                </tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const tk = ['pts', 'reb', 'ast', 'pra'].includes(stat) && r.proj[stat] ? stat : 'pts'; const t = r.isOut ? null : r.proj[tk];
                    return (
                      <tr key={r.key}>
                        <td className="ir-ob-player">
                          <button type="button" className="ir-big-name" onClick={() => onOpen(r, stat)}><b>{r.player}</b></button>
                          <small>{[r.pos, r.isOut ? 'out tonight' : null].filter(Boolean).join(' · ')}</small>
                          <small className="ir-ob-narrow">{r.gpWithout} of {r.gpWith + r.gpWithout} games without</small>
                        </td>
                        <td className="is-num ir-ob-wide"><b>{r.gpWithout}</b><small className="ir-ob-gp">of {r.gpWith + r.gpWithout}</small></td>
                        <StatCells stats={r.stats} lead={stat} />
                        <td className="is-num">{t?.exp != null ? <><b>{num(t.exp)}</b><small>{t.line != null ? `line ${t.line}` : 'no line'} · {tk.toUpperCase()}</small></> : <small>—</small>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="nhlx-auto-meta ir-bd-legend">
            Each cell: his average with {pick.name} → without him, this season’s games for this team only. A few games without him is a small sample. <b>Tonight</b> is the board’s projection as things stand{pickOut ? `, with ${pick.name} out` : `; it does not assume ${pick.name} sits`}. Big jumps have landed near the board’s projection, not the average without him.
          </p>
        </>
      )}
    </>
  );
}

function Body({ board }) {
  const open = useNbaPlayerCard();
  const teams = useMemo(() => (board.games || []).flatMap((g) => [g.away, g.home]).sort(), [board]);
  const [chosen, setChosen] = useState('');
  const [picks, setPicks] = useState({});   // team → the player picked on it
  const [got, setGot] = useState({ id: '', data: null, err: '' });
  const team = teams.includes(chosen) ? chosen : teams.find((t) => sideOf(board, t)?.out?.length) || teams[0];
  // Read again with every pull of the night.
  const id = `${board.date}|${team}|${board.sources?.propfinder?.at || ''}`;
  useEffect(() => {
    let live = true;
    fetch(`/api/nba/without?team=${team}&date=${board.date}`, { cache: 'no-store' })
      .then(async (res) => { const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`); return j; })
      .then((j) => { if (live) setGot({ id, data: j, err: '' }); })
      .catch((e) => { if (live) setGot({ id, data: null, err: e.message }); });
    return () => { live = false; };
  }, [id, team, board.date]);
  const side = sideOf(board, team);
  const data = got.id === id ? got.data : null;
  const outKeys = useMemo(() => new Set((side?.out || []).map((o) => o.key)), [side]);
  const key = data?.players.some((p) => p.key === picks[team]) ? picks[team] : firstPick(data?.players, outKeys);
  const pick = data?.players.find((p) => p.key === key) || null;
  const openRow = (r, stat) => open({ key: r.key, player: r.ref || r, team, opp: side?.opp, venue: side?.venue, market: ['pts', 'reb', 'ast', 'pra'].includes(stat) ? stat : 'pts' });
  return (
    <div className="ir-overview">
      <div className="ir-wo-pick">
        <label>Team <select className="nhlx-input nhlx-input-sm" value={team} onChange={(e) => setChosen(e.target.value)}>{teams.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>Without <select className="nhlx-input nhlx-input-sm" value={key} disabled={!data} onChange={(e) => setPicks((cur) => ({ ...cur, [team]: e.target.value }))}>
          {(data?.players || []).map((p) => <option key={p.key} value={p.key}>{p.name}{outKeys.has(p.key) ? ' · out tonight' : ''} · missed {p.missed.length}</option>)}
        </select></label>
      </div>
      {got.id === id && got.err ? <div className="nhlx-alert">Couldn’t load {team}: {got.err}</div> : !pick ? <div className="nhlx-empty">Loading {team}…</div> : <WithoutTable key={`${team}|${key}`} pick={pick} side={side} onOpen={openRow} />}
    </div>
  );
}
const sideOf = (board, team) => (board.games || []).find((g) => g.away === team || g.home === team)?.sides?.[team] || null;

export default function NbaWithout({ board }) {
  if (!board?.games?.length) return <div className="nhlx-empty">No games on this date.</div>;
  return <NbaPlayerCardProvider date={board.date}><Body board={board} /></NbaPlayerCardProvider>;
}
