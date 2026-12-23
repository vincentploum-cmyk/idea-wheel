'use client';

import { splitFor, woBadge, woLine } from '@/lib/picks/without-glance';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MARKETS, statOf } from '@/lib/nba/markets';
import { teamLogo, teamName, seasonTag } from '@/lib/nba/teams';
import { headshotUrl } from '@/lib/nba/espn';
import { fmtOdds } from '@/lib/nfl/odds';
import { fetchJson } from '@/lib/fetch-json';
import { boardRead, windowRead, blendText, recipeText, recipeOf, dampText, pullText, reachText, lineupText } from '@/lib/picks/projection';
import { asStated } from '@/lib/picks/calibration';
import { ladderValue, fmtEv, sensibleRungs } from '@/lib/picks/value';
import { POS_TABS, atPosition, vsPositionSummary, profileText, LIKE_RULE } from '@/lib/nba/vs-position-pure';

// The NBA player card, laid out as the NHL card (components/nhl/PlayerCard.jsx): the top bar
// (team logo, position, tonight's game, the season averages), market tabs carrying the hit rate for
// the pressed split, the Over + line block with the chance, the per-game bars (green over the line,
// red under, the average pill), the split tiles (L5 · L10 · L20 · season · H2H · home / away; press
// one to draw its games), the splits table, and on the right what the opponent gives up at every
// position with the league rank. Any chip or table row opens it: const open = useNbaPlayerCard();
// open({ key, player, team, opp, venue, market }). The logs and the opponent's rows come from
// /api/nba/player; the plays (lines, chances) ride in from the opener.
const Ctx = createContext(() => {});
const DateCtx = createContext('');
export const useNbaPlayerCard = () => useContext(Ctx);

const TABS = [['pts', 'Points', 'PTS'], ['reb', 'Rebounds', 'REB'], ['ast', 'Assists', 'AST'], ['tpm', '3-pointers', '3PM'], ['pra', 'Pts + reb + ast', 'PRA'], ['pr', 'Pts + reb', 'PR'], ['pa', 'Pts + ast', 'PA'], ['ra', 'Reb + ast', 'RA'], ['stl', 'Steals', 'STL'], ['blk', 'Blocks', 'BLK'], ['tov', 'Turnovers', 'TO']];
const STAT_LABEL = { pts: 'PTS', reb: 'REB', ast: 'AST', tpm: '3PM', tpa: '3PA', fga: 'FGA', fta: 'FTA', pra: 'PRA', pr: 'PR', pa: 'PA', ra: 'RA', stl: 'STL', blk: 'BLK', tov: 'TO', ftm: 'FTM', fgm: 'FGM', min: 'MIN', usg: 'USG%', rebCh: 'REB CH', potAst: 'POT AST' };
// Per-game figures that are not markets: read straight off the game row.
const RAW = new Set(['min', 'usg', 'rebCh', 'potAst', 'tpa', 'fga', 'fta']);
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
// The attempts behind a made count, drawn as an outline behind each bar (the NHL card's "Total shots"):
// threes made over threes attempted, points over field-goal attempts, rebounds over rebound chances, assists over potential assists.
export const ATTEMPTS = { tpm: 'tpa', pts: 'fga', reb: 'rebCh', ast: 'potAst' };
const POTENTIAL = { reb: 'rebound chances', ast: 'potential assists' };
const attOf = (g, key) => { const v = g?.[key]; return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); };
// The figure behind a market's bar. PropFinder's tracking runs under the box score now and then (about one game in twenty has
// fewer potential assists than assists): that potential is not a ceiling on what he got, so the bar stands alone.
const behindOf = (g, market) => { const v = attOf(g, ATTEMPTS[market]); return v != null && POTENTIAL[market] && v < (statOf(g, market) ?? 0) ? null : v; };
const SEASON_MIN = 1;    // the season split is this season's from his first game; last season's (his last 82) stands in until then
const num = (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d));
const pct = (r) => (r == null ? '—' : `${Math.round(r * 100)}%`);
/**
 * A rung's hover: its chance as the board mixed it (board.js ladderOf: `wModel` his distribution, the rest how often he cleared
 * it), the spread the tail read at (× the rung's `shape` either side of the centre: rebounds, assists and threes since 2026-12-02).
 */
function rungMix(r) {
  const k = r.shape ? (r.line < r.proj ? r.shape.below ?? 1 : r.shape.above ?? 1) : 1;
  const dist = `his distribution over it (${pct(r.model)}: ${num(r.proj)} ± ${num(r.sd * k)}${k !== 1 ? ` (his spread ${num(r.sd)} × ${k})` : ''}${r.env != null ? `, matchup × ${r.env}` : ''})`;
  const w = r.wModel ?? 0.5;
  return w >= 1 ? `${dist}; how often he cleared it beside it, not in it` : `${pct(w)} ${dist} + ${pct(1 - w)} how often he cleared it`;
}
const mdy = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(2, 4)}` : '');

/** League rank (1 = most permissive) → 'soft' | 'mid' | 'tough' | 'none'. */
const tone = (rank, teams) => { if (!rank || !teams) return 'none'; const third = Math.ceil(teams / 3); return rank <= third ? 'soft' : rank > teams - third ? 'tough' : 'mid'; };

/** Hit rate over a line on a list of games for a market: { hits, gp, rate }. */
export function hitRate(games, market, line) {
  const vals = games.map((g) => statOf(g, market)).filter((v) => v != null);
  const hits = vals.filter((v) => v > line).length;
  return { hits, gp: vals.length, rate: vals.length ? hits / vals.length : null };
}

/** The games a split draws from a player's logs (newest first): l5 / l10 / l20 / season / h2h / venue. */
export function splitGames(games, span, { season, opp, venue, withoutIds = null, withoutEach = null, nights = null, pos = null }) {
  // "wo:<key>": his games this season without that one teammate.
  if (span.startsWith('wo:')) { const ids = new Set(withoutEach?.find((x) => `wo:${x.key}` === span)?.gameIds || []); return games.filter((g) => g.gameId != null && ids.has(String(g.gameId))); }
  // "at SF": his games this season at the position he plays tonight, placed by their nights (`nights` from the part=vs request).
  if (span === 'pos') return pos && nights ? games.filter((g) => nights[g.day || g.date]?.pos === pos) : [];
  // "w/o": his games without the key teammates out tonight (the ids from /api/nba/player).
  if (span === 'without') { const ids = withoutIds instanceof Set ? withoutIds : new Set((withoutIds || []).map(String)); return games.filter((g) => g.gameId != null && ids.has(String(g.gameId))); }
  if (span === 'h2h') return games.filter((g) => g.opp === opp);
  // Home / away on the season tile's games (Vincent, 2026-12-23: "It needs to be consistent on the player card").
  if (span === 'venue') return splitGames(games, 'season', { season }).filter((g) => (g.home === true || g.home === 1) === (venue === 'H'));   // PropFinder leaves an away game's flag blank, as the bars' "@" reads it
  if (span === 'season') { const szn = games.filter((g) => g.season === season); return szn.length >= SEASON_MIN ? szn : games.slice(0, 82); }
  return games.slice(0, Number(span.slice(1)));
}

/**
 * "at SF edge o8.5 · 78% vs 52%": his record this season at the position he plays tonight against the price's chance, when it
 * beats it by 10 points over 8 games or more and beats his record at his other spots (`posEdge` on the play,
 * lib/nba/position-edge.js POS_EDGE; Vincent, 2026-12-16: "I need to see directly if a certain player performed well on that
 * position"). The w/o edge's green look, beside it under the player.
 */
export function PosEdgeTag({ e }) {
  const side = e.side === 'under' ? 'u' : e.side === 'yes' ? '' : 'o';
  const title = `At ${e.pos} this season he cleared ${side}${e.line} in ${e.hits} of ${e.n} games (${pct(e.rate)}); at his other spots ${e.other.hits} of ${e.other.n} (${pct(e.other.rate)}). The book’s price says ${pct(e.implied)}. A flag, not in the board’s chance: this season about half of such a gap has held.`;
  return <span className="ir-bd-role is-wo" title={title}>at {e.pos} edge {side}{e.line} · {pct(e.rate)} vs {pct(e.implied)}</span>;
}

/** "w/o edge o5.5 · 76% vs 58%": his record without tonight's absent teammates against the price's chance (board.js WO_EDGE). */
export function WoEdgeTag({ e }) {
  const side = e.side === 'under' ? 'u' : e.side === 'yes' ? '' : 'o';
  const title = `Without ${e.names.join(' + ')} he cleared ${side}${e.line} in ${e.hits} of ${e.n} games (${pct(e.rate)})${e.with ? `, ${e.with.hits} of ${e.with.n} with ${e.names.length === 1 ? 'him' : 'them'} (${pct(e.with.rate)})` : ''}; the book’s price says ${pct(e.implied)}. The books may not price the absence in: graded on the scorecard as “W/o edge”.`;
  return <span className="ir-bd-role is-wo" title={title}>w/o edge {side}{e.line} · {pct(e.rate)} vs {pct(e.implied)}</span>;
}

function Pct({ rate }) {
  if (rate == null) return <span className="nhlx-pct is-none">—</span>;
  return <span className={`nhlx-pct ${rate >= 0.5 ? 'is-good' : 'is-bad'}`}>{pct(rate)}</span>;
}

function RateTile({ label, hit, active, onClick }) {
  const cls = !hit?.gp ? 'is-none' : hit.rate >= 0.5 ? 'is-good' : 'is-bad';
  return (
    <button type="button" className={`nhlx-rate ${cls}${active ? ' is-active' : ''}`} onClick={onClick} disabled={!hit?.gp} aria-pressed={active}>
      <small>{label}</small>
      <b>{hit?.gp ? `${hit.hits}/${hit.gp}` : '—'}</b>
      <span>{hit?.gp ? pct(hit.rate) : ''}</span>
    </button>
  );
}

/**
 * The position he played that night, under each bar of the card's graph (`nights` on the `part=vs` payload,
 * `nightsOfGames` in lib/nba/night-positions.js; Vincent, 2026-12-16: "can we do the same for basketball", the NHL card's
 * "C2"): "PF" when he started there, "PF·B" off the bench. `nightText` says it in full on the bar's hover.
 */
export const nightLabel = (x) => (x?.pos ? `${x.pos}${x.starter ? '' : '·B'}` : '');
const NIGHT_FROM = { lineup: 'RotoWire’s five', roster: 'PropFinder’s roster position', espn: 'ESPN’s box score' };
export const nightText = (x) => {
  if (!x?.pos) return '';
  const from = x.from === 'depth' ? (x.slot && x.depth ? `${x.slot}${x.depth} on PropFinder’s depth chart` : 'PropFinder’s depth chart') : NIGHT_FROM[x.from] || null;
  return `${x.starter ? 'Started' : 'Off the bench'} at ${x.pos}${from ? ` (${from})` : ''}`;
};

/**
 * Per-game bars against the line, PropFinder's way: green over, red under, the average pill at the right. Each game is
 * dated by its ET night (`day`, `etDayOf` in lib/picks/propfinder.js); `date` is PropFinder's UTC date, a day late for an
 * evening tip, and stands in only on a pull stored before 2026-11-24. `nights`: the night's position under each bar.
 */
export function Bars({ games, market, line, unit, showAtt = false, nights = null }) {
  const [hover, setHover] = useState(null);
  const box = useRef(null);
  const [width, setWidth] = useState(720);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const read = () => setWidth(el.clientWidth || 720);
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const list = [...games].reverse();   // oldest left, newest right
  const n = list.length;
  // The row under the dates holds the night's position, kept while the nights load so the graph does not jump when they land.
  const padL = 30; const padR = 70; const padB = 50; const padT = 18; const H = 244;
  const slot = Math.max(28, Math.min(120, Math.floor((width - padL - padR) / Math.max(n, 1))));
  const W = padL + n * slot + padR;
  const vals = list.map((g) => statOf(g, market) ?? 0);
  const avg = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  const attKey = showAtt ? ATTEMPTS[market] : null;
  const atts = attKey ? list.map((g) => behindOf(g, market)) : [];
  const max = Math.max(Math.ceil(line) + 1, ...vals, ...atts.filter((v) => v != null), 1);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const step = max <= 8 ? 1 : max <= 16 ? 2 : max <= 40 ? 5 : 10;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const bw = Math.max(8, slot * 0.78);
  return (
    <div className="nhlx-hist">
      <div className="nhlx-hist-scroll" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: W, minWidth: '100%' }} role="img" aria-label={`${unit} per game, ${n} games`}>
          {ticks.map((t) => <g key={t}><line x1={padL} x2={W - padR + 10} y1={y(t)} y2={y(t)} className="nhlx-hist-grid" /><text x={padL - 8} y={y(t) + 4} className="nhlx-hist-tick" textAnchor="end">{t}</text></g>)}
          <line x1={padL} x2={W - padR + 10} y1={y(0)} y2={y(0)} className="nhlx-hist-base" />
          {list.map((g, i) => {
            const v = vals[i];
            const x = padL + i * slot + (slot - bw) / 2;
            const top = y(v); const h = Math.max(0, y(0) - top);
            const att = atts[i];
            const at = nightLabel(nights?.[g.day || g.date]);
            return (
              <g key={`${g.date}-${i}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={padL + i * slot} y={padT} width={slot} height={H - padT - padB} fill="transparent" />
                {att != null && att > 0 ? <><rect x={x} y={y(att)} width={bw} height={y(0) - y(att)} className="nhlx-hist-total" /><text x={x + bw / 2} y={y(Math.max(att, v)) - 5} className="nhlx-hist-totlbl" textAnchor="middle">{v}/{att}</text></> : null}
                {v > 0 ? <rect x={x} y={top} width={bw} height={h} className={v > line ? 'nhlx-hist-over' : 'nhlx-hist-under'} /> : <rect x={x} y={y(0) - 3} width={bw} height={3} className="nhlx-hist-under" />}
                {v > 0 && h > 16 ? <text x={x + bw / 2} y={top + 14} className="nhlx-hist-val" textAnchor="middle">{v}</text> : att != null && att > 0 ? null : <text x={x + bw / 2} y={top - 5} className="nhlx-hist-val is-out" textAnchor="middle">{v}</text>}
                {(slot >= 40 || i % 2 === 0) && <><text x={x + bw / 2} y={H - padB + 14} className="nhlx-hist-x" textAnchor="middle">{g.home === true || g.home === 1 ? 'vs' : '@'} {g.opp || '—'}</text><text x={x + bw / 2} y={H - padB + 27} className="nhlx-hist-x nhlx-hist-date" textAnchor="middle">{mdy(g.day || g.date)}</text></>}
                {at ? <text x={x + bw / 2} y={H - padB + 41} className={`nhlx-hist-x nhlx-hist-slot${slot < 40 ? ' is-tight' : ''}`} textAnchor="middle">{at}</text> : null}
              </g>
            );
          })}
          <line x1={padL} x2={W - padR + 10} y1={y(line)} y2={y(line)} className="nhlx-hist-line" />
          {avg != null && <g><line x1={padL} x2={W - padR + 10} y1={y(avg)} y2={y(avg)} className="nhlx-hist-avg" /><rect x={W - padR + 12} y={y(avg) - 10} width={56} height={20} rx={4} className="nhlx-hist-avgpill" /><text x={W - padR + 40} y={y(avg) + 4} className="nhlx-hist-avgtxt" textAnchor="middle">{num(avg)} AVG</text></g>}
        </svg>
      </div>
      {hover != null && list[hover] && (
        <div className="nhlx-hist-tip">
          <b>{list[hover].day || list[hover].date} · {list[hover].home === true || list[hover].home === 1 ? 'vs' : '@'} {list[hover].opp || '—'}{nights?.[list[hover].day || list[hover].date] ? ` · ${nightText(nights[list[hover].day || list[hover].date])}` : ''}</b>
          <span>{list[hover].pts ?? 0} PTS · {list[hover].reb ?? 0} REB · {list[hover].ast ?? 0} AST · {list[hover].tpm ?? 0}{attOf(list[hover], 'tpa') != null ? `/${attOf(list[hover], 'tpa')}` : ''} 3PM{attOf(list[hover], 'fga') != null ? ` · ${list[hover].fgm ?? '—'}/${attOf(list[hover], 'fga')} FG` : ''}{attOf(list[hover], 'rebCh') != null ? ` · ${attOf(list[hover], 'rebCh')} rebound chances` : ''}{attOf(list[hover], 'potAst') != null ? ` · ${attOf(list[hover], 'potAst')} potential assists` : ''} · {list[hover].stl ?? 0} STL · {list[hover].blk ?? 0} BLK · {list[hover].tov ?? 0} TO{list[hover].min != null ? ` · ${num(list[hover].min, 0)} min` : ''}</span>
        </div>
      )}
    </div>
  );
}

/**
 * What other players at a position did against tonight's opponent this season (Vincent, 2026-10-31: "on the individual
 * player card, I need to see what other players in the same position did"): the opponent's stored games before the slate,
 * every opposing player at the picked position with his line that night (`vsPosition`, the card's own `part=vs` request, placed
 * where he stood that night: nba/<date>/positions.json, lib/nba/night-positions.js, since 2026-12-14; else the stored PropFinder
 * pulls; a player no pull knows shows under ESPN's group, G or F, at both positions it covers), the
 * card's market column read against his line (green over, red under), his own games against them tinted, and the
 * position's total per game beside PropFinder's table figure for it.
 */
export function VsPosition({ data, opp, myPos, market, line, allowed }) {
  const [pick, setPick] = useState(null);
  const pos = pick || (POS_TABS.includes(myPos) ? myPos : 'SG');
  if (!data) return null;
  const rows = atPosition(data.rows, pos);
  const valueOf = (r) => (RAW.has(market) ? (r[market] == null ? null : Number(r[market])) : statOf(r, market));
  const sum = vsPositionSummary(rows, valueOf, line);
  const unit = STAT_LABEL[market] || market.toUpperCase();
  const table = allowed?.[pos]?.[market]?.value ?? null;
  const cols = ['min', 'pts', 'reb', 'ast', 'tpm', 'pra', 'stl', 'blk'];
  const label = (p) => `${p}s`;
  // The players like him washed purple (the NHL card's look-alikes): his averages this season beside theirs, `like` from the server.
  const like = data.like?.profile ? data.like : null;
  const alike = like?.alike || {};
  const isLike = (r) => !r.mine && !!alike[r.key];
  const likeCount = like ? new Set(rows.filter(isLike).map((r) => r.key)).size : 0;
  return (
    <div className="nhlx-pfd ir-pc-vs">
      <div className="nhlx-pfd-head">
        <b>What {label(pos)} did against {opp}</b>
        <small className="nhlx-auto-meta">
          {data.games ? `${data.games} stored game${data.games === 1 ? '' : 's'} this season before tonight` : 'no stored game of theirs this season yet'}
          {sum.n ? ` · ${sum.n} player-game${sum.n === 1 ? '' : 's'} at ${pos}: ${num(sum.avg)} ${unit} a player, ${sum.cleared} of ${sum.n} over o${line}` : ''}
          {sum.perGame != null ? ` · ${num(sum.perGame)} a game to ${label(pos)}${table != null ? ` (PropFinder's table: ${num(table)})` : ''}` : ''}
        </small>
      </div>
      {like ? (
        <p className="nhlx-gl-like" title={LIKE_RULE}>
          <i className="nhlx-gl-like-swatch" aria-hidden="true" />
          {likeCount ? `${likeCount} player${likeCount === 1 ? '' : 's'} at ${pos} like him` : `No player at ${pos} like him`} · his line: {profileText(like.profile)}
        </p>
      ) : null}
      <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="Position" style={{ marginBottom: 8 }}>
        {POS_TABS.map((k) => <button key={k} type="button" role="tab" aria-selected={pos === k} className={`nhlx-tab${pos === k ? ' is-active' : ''}`} onClick={() => setPick(k)} title={k === myPos ? 'His spot tonight' : `The ${k}s who faced ${opp}`}>{k}{k === myPos ? ' ·' : ''}</button>)}
      </div>
      {rows.length ? (
        <div className="nhlx-pfd-wrap">
          <table className="nhlx-pfd-table">
            <thead><tr><th>Date</th><th>Player</th>{cols.map((k) => <th key={k} className={k === market ? 'is-on' : ''}>{STAT_LABEL[k] || k.toUpperCase()}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => {
                const v = valueOf(r);
                const over = v == null || line == null ? null : v > line;
                return (
                  <tr key={`${r.gameId}-${r.key}`} className={[r.mine ? 'is-active' : '', isLike(r) ? 'is-like' : ''].filter(Boolean).join(' ') || undefined} title={`${isLike(r) ? `Like him: ${profileText(alike[r.key])}. ` : ''}${r.name} (${r.team}) ${r.venue === 'H' ? 'vs' : 'at'} ${opp} on ${r.date}${r.result ? `, ${r.result} ${r.score}` : ''}${r.starter ? ' · started' : ''}${r.posFrom === 'espn' ? ` · ESPN lists him as a ${r.pos}: no PropFinder position on record, shown at both ${r.pos === 'G' ? 'guard' : 'forward'} spots` : r.posFrom === 'lineup' ? ` · ${r.pos} in RotoWire's starting five that night` : r.posFrom === 'depth' ? ` · ${r.pos} on PropFinder's depth chart${r.night ? ' that night' : ''}` : r.posFrom === 'roster' ? ` · ${r.pos}, his PropFinder roster position that night` : ''}${r.mine ? ' · his own game against them' : ''}`}>
                    <td>{mdy(r.date)}<small>{r.venue === 'H' ? 'vs' : '@'} {opp}{r.result ? ` · ${r.result}` : ''}</small></td>
                    <td><b>{r.name}</b><small>{r.team}{r.posFrom === 'espn' ? ` · ${r.pos}` : ''}{r.starter ? ' · started' : ''}{r.mine ? ' · him' : ''}{isLike(r) ? ' · like him' : ''}</small></td>
                    {cols.map((k) => <td key={k} className={`${k === market ? 'is-on' : ''}${k === market && over != null ? (over ? ' is-soft' : ' is-tough') : ''}`}><span className="nhlx-pfd-val">{k === 'min' ? num(r.min, 0) : num(RAW.has(k) ? r[k] : statOf(r, k), 0)}</span></td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="nhlx-empty">{data.games ? `No ${label(pos)} on record against ${opp} this season.` : `No stored game of ${opp} this season yet: the first box score fills this table.`}</div>}
    </div>
  );
}

/**
 * The status line's hover: where his status tonight comes from (ESPN's feed, the box score, an override, RotoWire's
 * lineups — `applyLineupOuts` in lib/picks/injuries.js —, PropFinder's report, the depth chart) and what it said.
 */
export function statusTitle(p) {
  return p.injuryFrom === 'espn' ? `ESPN’s injury feed${p.injuryEspn?.date ? `, ${String(p.injuryEspn.date).slice(0, 16).replace('T', ' ')}` : ''}: ${p.injury ? `${p.injuryEspn?.raw || p.injury}${p.injuryEspn?.fantasy ? ` (${p.injuryEspn.fantasy} tonight)` : ''}${p.injuryDetail ? ` · ${p.injuryDetail}` : ''}${p.injuryEspn?.returnDate ? ` · expected back ${p.injuryEspn.returnDate}` : ''}${p.injuryEspn?.comment ? ` · ${p.injuryEspn.comment}` : ''}` : 'not listed, so in'}${p.injuryListed ? ` · PropFinder listed him ${p.injuryListed.status}${p.injuryListed.detail ? ` (${p.injuryListed.detail})` : ''}` : ''}`
    : p.injuryFrom === 'boxscore' ? (p.injury ? `The box score: he did not play${p.injuryListed ? ` (the report listed him ${p.injuryListed.status}${p.injuryListed.detail ? `, ${p.injuryListed.detail}` : ''})` : ''}` : `The box score: he played${p.injuryPlayed?.min != null ? ` ${p.injuryPlayed.min} minutes` : ''}${p.injuryListed ? `; the report listed him ${p.injuryListed.status}${p.injuryListed.detail ? ` (${p.injuryListed.detail})` : ''}, left aside` : ''}`)
    : p.injuryFrom === 'override' ? `Marked ${p.injury} by hand on ${String(p.override?.at || '').slice(0, 16).replace('T', ' ')}`
    : p.injuryFrom === 'lineup' ? `RotoWire’s lineups: ${String(p.injuryDetail || 'out').replace(/^RotoWire: /, '')}${p.injuryListed ? ` · the report listed him ${p.injuryListed.status}${p.injuryListed.detail ? ` (${p.injuryListed.detail})` : ''}` : ''}`
    : p.injuryFrom === 'report' ? `PropFinder’s injury report: listed ${p.injuryRaw || p.injury}${p.injuryDate ? ` on ${String(p.injuryDate).slice(0, 10)}` : ''}`
    : p.injuryFrom === 'depth' ? `The depth chart’s flag: ${p.injuryRaw || p.injury}`
    : p.injuryStale ? `The report listed him ${p.injuryStale.status} on ${String(p.injuryStale.date).slice(0, 10)}, but he played on ${p.injuryStale.playedOn}: the listing is left aside`
    : 'Nothing listed on PropFinder’s injury report';
}

/**
 * The line menu's priced lines off PropFinder's prop for the market, keyed by line. The main one is the pull's own line
 * as on the board's ladder (board.js ladderOf): a book flags its alternate ladder main too.
 */
export const pricedLines = (prop) => new Map((prop?.lines || (prop ? [{ line: prop.line, odds: prop.odds }] : [])).map((x) => [x.line, { ...x, main: prop.line != null ? x.line === prop.line : !!x.main }]));

/** The w/o split's sentence. The split is beside the board's read, never in it (the NBA cocktail's `withoutSplit: false`). */
export const withoutText = (wo) => `w/o ${wo.names.join(' + ')} (${wo.absent.map((a) => `${a.name}: ${a.status}${a.detail ? `, ${a.detail}` : ''}`).join('; ')}): his ${wo.n} game${wo.n === 1 ? '' : 's'} this season without ${wo.absent.length === 1 ? 'him' : 'them'}. The split is not in the board’s projection; a line whose record over these games beats its price is flagged “w/o edge”.`;

/** How the board got his rate, for the "tonight" hover: the recipe's per-minute rate × minutes (`dec`) when the board reads it, else the window blend (as NbaCourt.jsx's projectionText). */
export const ownText = (proj, dec) => (proj.from === 'board' && dec
  ? `${recipeText(dec)}${pullText(proj.pull)}`
  : `${blendText(proj.weights)}${pullText(proj.pull)}${proj.volume ? `: ${num(proj.volume.att)} attempts a game at ${num(proj.volume.pct * 100)}%` : ''}`);

function Card({ req, date, onClose }) {
  const [data, setData] = useState(null);
  // What other players at his position did against the opponent: its own request (`part=vs`), slower than the card's
  // (the season's box scores), so the card opens on its logs first. undefined while it loads, null without one.
  const [vs, setVs] = useState(undefined);
  // The position he played each night (`nights` on the same request): the label under each bar.
  const [nights, setNights] = useState(null);
  const [err, setErr] = useState('');
  const [market, setMarket] = useState(req.market || 'pts');
  const [lines, setLines] = useState({});
  const [span, setSpan] = useState('l5');
  const [showAtt, setShowAtt] = useState(true);   // the attempts outline on the bars (3PA behind threes, FGA behind points)
  const [win, setWin] = useState('season');   // the window of the opponent's table (season, or PropFinder's last-N rows): the table on the right, never the figure
  const [marking, setMarking] = useState('');   // the injury override in flight: 'Active' | 'Out' | 'clear'
  // The admin's word over the report (POST /api/nba/injuries): mark him playing or out by hand; the board,
  // the shuffle and the card read the pull through it at once, and the page reloads its board.
  const mark = async (status) => {
    if (!data?.player?.team) return;
    setMarking(status || 'clear');
    try {
      const q = date ? `?date=${date}` : '';
      const r = await fetch(`/api/nba/injuries${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ team: data.player.team, key: data.player.key, name: data.player.name, status, detail: status ? 'set by hand on the card' : null }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
      const again = await fetch(`/api/nba/player?${new URLSearchParams({ key: req.key, ...(date ? { date } : {}) })}`, { cache: 'no-store' });
      if (again.ok) setData(await again.json());
      window.dispatchEvent(new CustomEvent('nba:injury-override', { detail: { date, team: data.player.team, key: data.player.key, status } }));
    } catch (e) { setErr(`The override was not saved: ${e.message}`); }
    setMarking('');
  };
  // His entry on the board (the payload's, else the opener's when the court or the Tonight table opened the card): the
  // spot his environment is read at, the side's scale, his ranges and ladders, his plays. The shuffle's row carries none
  // of these, so the payload fills them in.
  const bp = data?.board || (req.player?.ranges ? req.player : null);
  const plays = req.player?.plays?.length ? req.player.plays : bp?.plays || [];

  // The card is keyed by the player, so a new one mounts fresh; the fetch only ever lands here.
  useEffect(() => {
    let live = true;
    const stop = new AbortController();
    const q = new URLSearchParams({ key: req.key });
    if (date) q.set('date', date);
    fetchJson(`/api/nba/player?${q}`, { cache: 'no-store', signal: stop.signal })
      .then((j) => { if (live) setData(j); })
      .catch((e) => { if (live) setErr(e.message); });
    q.set('part', 'vs');
    fetchJson(`/api/nba/player?${q}`, { cache: 'no-store', signal: stop.signal })
      .then((j) => { if (live) { setVs(j?.vsPosition || null); setNights(j?.nights || null); } })
      .catch(() => { if (live) setVs(null); });
    return () => { live = false; stop.abort(); };
  }, [req.key, date]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const opp = data?.opp || req.opp || null;
  const venue = data?.venue || req.venue || null;
  const games = data?.games || [];
  const season = data?.season || null;
  // The line per market: the opener's main play, else PropFinder's prop, else the season average rounded to .5.
  const lineFor = (m) => {
    if (lines[m] != null) return lines[m];
    const pl = plays.filter((x) => x.market === m && (x.side === 'over' || x.side === 'yes'));
    const main = pl.find((x) => x.main) || pl[0];
    if (main) return main.line;
    const prop = (data?.props || []).find((x) => x.market === m);
    if (prop) return prop.line;
    const vals = games.slice(0, 20).map((g) => statOf(g, m)).filter((v) => v != null);
    return vals.length ? Math.floor(vals.reduce((s, v) => s + v, 0) / vals.length) + 0.5 : 0.5;
  };
  const line = lineFor(market);
  const play = plays.find((x) => x.market === market && x.line === line && (x.side === 'over' || x.side === 'yes')) || plays.find((x) => x.market === market && x.line === line) || null;
  const thisSeason = games.filter((g) => g.season === season).length;
  const seasonLabel = season && thisSeason < SEASON_MIN ? `${seasonTag(season - 1)}${thisSeason ? ` +${thisSeason}` : ''}` : seasonTag(season);
  const without = data?.without?.gameIds?.length ? data.without : null;
  // The stat's lines whose record without tonight's absent teammates beats the price (board.js WO_EDGE), the widest first.
  const woEdges = plays.filter((x) => x.market === market && x.without?.edge).sort((a, b) => b.without.edge.gap - a.without.edge.gap).slice(0, 3);
  const posEdges = plays.filter((x) => x.market === market && x.posEdge).sort((a, b) => b.posEdge.gap - a.posEdge.gap).slice(0, 3);
  // The position he plays tonight (the board's spot, else his slot, else his roster position): the "at SF" split once the nights land.
  const posTonight = [bp?.envPos, bp?.slot, data?.player?.pos ?? req.player?.pos].map((x) => String(x || '').toUpperCase()).map((v) => (v === 'G' ? 'SG' : v === 'F' ? 'SF' : v)).find((v) => POSITIONS.includes(v)) || null;
  // Each teammate out tonight on his own; one already alone in the "w/o" tile is not drawn twice.
  // The stat's split (the list's badge) is the card's top line and the first of those tiles.
  const glance = bp?.out ? null : splitFor(bp, market);
  const withoutEach = bp?.out ? [] : (data?.withoutEach || []).filter((x) => !(without?.absent.length === 1 && without.absent[0].key === x.key)).sort((a, b) => Number(b.key === glance?.key) - Number(a.key === glance?.key));
  const splits = [['l5', 'L5'], ['l10', 'L10'], ['l20', 'L20'], ['season', seasonLabel], ...(nights && posTonight ? [['pos', `at ${posTonight}`]] : []), ...(opp ? [['h2h', `vs ${opp}`]] : []), ...(venue ? [['venue', venue === 'H' ? 'Home' : 'Away']] : []), ...(without ? [['without', `w/o ${without.names.join(' + ')}`]] : []), ...withoutEach.map((x) => [`wo:${x.key}`, `w/o ${x.label}`])];
  const splitCtx = { season, opp, venue, withoutIds: without?.gameIds || null, withoutEach, nights, pos: posTonight };
  const spanGames = splitGames(games, span, splitCtx);
  // A pressed "w/o Green" tile: that teammate's effect, in the card's top line's words.
  const each = withoutEach.find((x) => `wo:${x.key}` === span) || null;
  // The attempts behind the made count over the pressed split: "3PA 6.2 a game · 34%" (made over attempted, the games that carry attempts).
  const attChip = (() => {
    const key = ATTEMPTS[market]; if (!key) return null;
    const withAtt = spanGames.filter((g) => behindOf(g, market) != null);
    if (!withAtt.length) return null;
    const att = withAtt.reduce((s, g) => s + attOf(g, key), 0);
    const made = withAtt.reduce((s, g) => s + (Number(market === 'pts' ? g.fgm : statOf(g, market)) || 0), 0);
    const showPct = market === 'tpm' || !!POTENTIAL[market] || withAtt.every((g) => g.fgm != null);
    return <span className="nhlx-pc-chip" title={`${STAT_LABEL[key]} a game over the ${withAtt.length} game${withAtt.length === 1 ? '' : 's'} of this split${showPct ? `: ${made} ${POTENTIAL[market] ? `${market === 'reb' ? 'rebounds' : 'assists'} on ${att} ${POTENTIAL[market]}` : `of ${att} made`}` : ''}`}><b>{STAT_LABEL[key]}</b> {num(att / withAtt.length)}{showPct && att ? ` · ${pct(made / att)}` : ''}</span>;
  })();
  const hit = hitRate(spanGames, market, line);
  // The line menu: the book's ladder for the market (PropFinder's `lines`, priced), his plays' lines and ±3 around the one shown.
  const ladder = (data?.props || []).find((x) => x.market === market);
  const priced = pricedLines(ladder);
  const lineSet = new Set([line, ...priced.keys(), ...plays.filter((x) => x.market === market).map((x) => x.line)]);
  for (let d = -3; d <= 3; d++) if (Math.floor(line) + d + 0.5 > 0) lineSet.add(Math.floor(line) + d + 0.5);
  const lineChoices = [...lineSet].sort((a, b) => a - b);
  const p = data?.player || { name: req.player?.player || req.key, team: req.team, pos: req.player?.pos || null, injury: req.player?.injury || null };
  const avgOf = (m, list) => { const vals = list.map((g) => (RAW.has(m) ? (g[m] == null ? null : Number(g[m])) : statOf(g, m))).filter((v) => v != null && Number.isFinite(v)); return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null; };
  const seasonGames = splitGames(games, 'season', splitCtx);
  const allowedKeys = data?.allowed ? [...new Set(Object.values(data.allowed).flatMap((r) => Object.keys(r)))].filter((k) => !['gp', 'season', 'prior', 'priorSeason', 'lastN', 'held'].includes(k)).sort((a, b) => (Object.keys(STAT_LABEL).indexOf(a) + 1 || 99) - (Object.keys(STAT_LABEL).indexOf(b) + 1 || 99)).slice(0, 8) : [];
  // The spot his environment is read at: the board's (his depth-chart slot when the opponent's table has it), else his roster position.
  const myPos = bp?.envPos || (POSITIONS.includes(p.pos) ? p.pos : p.pos === 'G' ? 'SG' : p.pos === 'F' ? 'SF' : null);
  // The tabs on the right: this season's table (the one the board reads), last season's in full, then PropFinder's last-N windows.
  const windows = ['season', ...(data?.prior ? ['prior'] : []), ...Object.keys(data?.windows || {}).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))];
  const view = windows.includes(win) ? win : 'season';
  // The matchup counts by the games behind the table (the board's damping, lib/picks/projection.js matchupOf): the same k on every tab.
  const seasonTable = data?.allowed ? { rows: data.allowed, league: data.league, count: data.count, k: bp?.k ?? null } : null;
  const tabOf = (t) => (t ? { ...t, k: bp?.k ?? null } : null);
  const table = view === 'season' ? seasonTable : view === 'prior' ? tabOf(data?.prior) : tabOf(data?.windows?.[view]);
  // What he can reach tonight: the board's projection (`ranges` on his board entry: his rate × the matchup on the season
  // table × the side's factor, lib/picks/board.js), the one figure the court's chip, the Tonight table and the shuffle
  // show; the same read off his logs and the season table for a market without a ladder. The window picked on the
  // right fills the table; the hover says what it would have read.
  const own = games.length ? { l5: avgOf(market, games.slice(0, 5)), l10: avgOf(market, games.slice(0, 10)), season: avgOf(market, seasonGames) } : null;
  const proj = boardRead({ ranges: bp?.ranges || null, own: { [market]: own }, scale: bp?.scale || null, minutes: bp?.minutes || null, lineup: bp?.lineup || null }, market, seasonTable, myPos);
  const held = proj.held;
  const WIN_LABEL = { season: seasonTag(season), prior: seasonTag(data?.prior?.season || (season ? season - 1 : null)), l5: 'L5', l10: 'L10', l15: 'L15', l20: 'L20' };
  const WIN_TEXT = { prior: 'last season’s full table', l5: 'its last 5 games', l10: 'its last 10 games', l15: 'its last 15 games', l20: 'its last 20 games' };
  // The picked window's read at his spot, for the hover: its cell and factor in place of the season table's.
  const winRead = view !== 'season' ? windowRead(proj, table, market) : null;
  // The learned read's part of the figure (lib/nba/model.js, `ranges[market].model`): the board's own projection, the model's, the blend.
  // The recipe's fields behind the board's rate: the payload's (`board.recipe`), the opener's own windows before it lands.
  const dec = bp?.recipe?.[market] || recipeOf(bp?.own?.[market]);
  const mdl = bp?.ranges?.[market]?.model || null;
  const modelNote = mdl ? ` · blended with the learned read (his logs, tonight's role, the teammates out and back): the board's ${num(mdl.before)}${mdl.pred != null ? `, the model's ${num(mdl.pred)}` : ', its parts moved'} → × ${mdl.factor}` : '';
  const lr = bp?.ranges?.[market]?.lineRead || null;
  // The market read on the main line (board.js ladderOf, since 2026-12-14): the books' no-vig chance, the board's own and the
  // printed one between them (`trust` of the way from the books' to the board's).
  const mr = (bp?.ladders?.[market] || []).find((r) => r.main && r.marketRead) || null;
  const readNote = (r) => (r?.marketRead ? ` · read off the books: ${pct(r.noVig)} no-vig over ${r.fairBooks || r.books} books, the model's own ${pct(r.own)}, ${Math.round((r.marketRead.trust ?? 0) * 100)}% of the way to it = ${pct(r.p)}` : '');
  // Points read the line with its price since 2026-12-01 (`centre`, board.js lineCentre) and move three quarters of the way; PRA half way to the bare line.
  const lineNote = lr ? ` · moved toward the book's line: ${num(lr.before)} → the line ${lr.line} at ${lr.odds > 0 ? '+' : ''}${lr.odds}${lr.centre != null ? `, read as ${num(lr.centre)} with its price` : ''} (× ${lr.factor})` : '';
  const projTitle = proj.value == null ? '' : `Tonight ${num(proj.value)} ${STAT_LABEL[market] || market}, the board's read: his ${num(proj.rate)} a game in PropFinder's logs (${ownText(proj, dec)}${proj.minutes?.factor && proj.minutes.factor !== 1 ? `, × ${num(proj.minutes.factor, 3)} for ${num(proj.minutes.tonight)} minutes tonight over the ${num(proj.minutes.base)} behind it${proj.minutes.vacated ? `: +${num(proj.minutes.vacated)} with ${(proj.minutes.from || []).join(' + ')} out` : ''}` : ''}${proj.lift ? `, +${num(proj.lift)} of it ${(proj.liftFrom || []).join(' + ')}'s production handed to him, out tonight` : ''})${proj.matchupFrom?.from === 'team' ? ` × ${proj.matchup} (what ${opp} gives up to all positions this season over the league's)` : proj.matchup != null ? ` × ${proj.matchup} (${proj.matchupFrom?.from === 'blend' ? `the cheat sheet's tile #${proj.sheetRank} × ${proj.matchupFrom.sheet} in full, PropFinder's × ${proj.matchupFrom.pf} beside it by its games; ` : proj.matchupFrom?.from === 'sheet' ? `the cheat sheet's tile #${proj.sheetRank} alone; ` : ''}${opp} gives up ${proj.allowed != null ? num(proj.allowed) : `the #${proj.rank} most`} to ${myPos}s, #${proj.rank ?? '—'} of ${proj.count || data?.count || 30} on ${held ? 'last season’s table, no game this season yet' : 'this season’s table'}${proj.league != null ? `, the league ${num(proj.league)}` : ''}${dampText(proj.matchupFrom)})` : ' (no environment table)'}${proj.out ? ` × ${proj.out} (${(proj.outFrom || []).join(' + ')} out tonight: their production to who plays)` : ''}${lineupText(proj)}${proj.team != null ? ` × ${proj.team} (his side's rates run past the team's expected total: scaled down to it)` : ''}${proj.reach?.add ? ` = ${num(proj.value - proj.reach.add)}${reachText(proj.reach, myPos)}` : ''}${proj.floor != null ? ` · between ${proj.floor} and ${proj.ceiling} half the nights` : ''}${winRead ? ` · over ${WIN_TEXT[view]} ${opp} gives up ${num(winRead.allowed)} (#${winRead.rank ?? '—'}): the matchup would read × ${winRead.factor}, ${num(winRead.value)}; the window fills the table on the right, the figure stays the board's` : ''} · his windows: season ${num(own?.season)}, last 10 ${num(own?.l10)}, last 5 ${num(own?.l5)}`;

  return (
    <div className="nhlx-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="nhlx-modal-card nhlx-pc" onClick={(e) => e.stopPropagation()}>
        <div className="nhlx-pc-top ir-pc-top">
          <button type="button" className="nhlx-pc-back" onClick={onClose} aria-label="Close">←</button>
          <div className="nhlx-pc-id">
            <span className="nhlx-pc-avatar">
              {req.player?.espnId ? <img src={headshotUrl(req.player.espnId)} alt="" width="48" height="48" style={{ borderRadius: '50%' }} /> : <img src={teamLogo(p.team)} alt="" width="48" height="48" />}
            </span>
            <div style={{ minWidth: 0 }}>
              <h3>{p.name}</h3>
              <span className="nhlx-pc-slot" title={statusTitle(p)}>{p.pos || '—'} · {teamName(p.team) || p.team}{opp ? ` · ${venue === 'H' ? 'vs' : 'at'} ${opp}` : ''}{p.injury ? ` · ${p.injury}${p.injuryDetail ? ` (${p.injuryDetail})` : ''}${p.injuryFrom === 'override' ? ' · by hand' : p.injuryFrom === 'depth' ? ' · depth chart' : p.injuryFrom === 'boxscore' ? ' · box score' : p.injuryFrom === 'espn' ? ' · ESPN' : ''}` : p.injuryFrom === 'espn' && p.injuryListed ? ` · in per ESPN (PropFinder listed ${p.injuryListed.status})` : p.injuryFrom === 'boxscore' && p.injuryListed ? ` · played${p.injuryPlayed?.min != null ? ` ${p.injuryPlayed.min} min` : ''} (listed ${p.injuryListed.status})` : p.injuryStale ? ` · listed ${p.injuryStale.status} on ${String(p.injuryStale.date).slice(0, 10)}, played since` : ''}</span>
              {data?.player ? (
                <span className="ir-pc-mark">
                  {p.injury && p.injuryFrom !== 'override' && p.injuryFrom !== 'boxscore' && ['Out', 'Doubtful', 'IR', 'Suspended'].includes(p.injury) ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={!!marking} onClick={() => mark('Active')} title="The report is wrong: he plays tonight. His rows come back on the board and his production stays his.">{marking === 'Active' ? 'Marking…' : 'He plays'}</button> : null}
                  {p.injuryFrom !== 'boxscore' && (!p.injury || (p.injuryFrom !== 'override' && !['Out', 'Doubtful', 'IR', 'Suspended'].includes(p.injury))) ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={!!marking} onClick={() => mark('Out')} title="He is out tonight whatever the report says: his rows leave the board and his minutes and production go to his teammates.">{marking === 'Out' ? 'Marking…' : 'Mark out'}</button> : null}
                  {p.injuryFrom === 'override' ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={!!marking} onClick={() => mark(null)} title="Back to the report's word">{marking === 'clear' ? 'Clearing…' : 'Back to the report'}</button> : null}
                </span>
              ) : null}
            </div>
          </div>
          {[['pts', 'PTS', 'points'], ['reb', 'REB', 'rebounds'], ['ast', 'AST', 'assists'], ['usg', 'USG%', 'usage rate: the share of his team’s possessions he ends while on the floor'], ['rebCh', 'REB CH', 'rebound chances: rebounds plus the ones within reach he did not get'], ['potAst', 'POT AST', 'potential assists: passes that led to a shot']].map(([m, l, t]) => <div key={m} className="nhlx-pc-stat" title={`${t}, a game, ${seasonLabel}${thisSeason < SEASON_MIN ? ' (last season carries the read until he has ten games this season)' : ''}${avgOf(m, seasonGames) == null && RAW.has(m) ? ' · not in this pull’s game rows (the unread fields under Data sources name the spelling)' : ''}`}><small>{l}{m === 'usg' ? '' : ' / G'}</small><b>{num(avgOf(m, seasonGames))}{m === 'usg' && avgOf(m, seasonGames) != null ? '%' : ''}</b></div>)}
        </div>
        {err ? <div className="nhlx-alert" style={{ margin: 16 }}>⚠ Couldn’t load this player: {err}</div> : null}
        <div className="nhlx-pc-body">
          <section className="nhlx-pc-pane nhlx-pc-left">
            {glance ? <p className={`ir-pc-woglance${woBadge(glance) ? ` is-${woBadge(glance).tone}` : ''}`}>{woLine(glance)}</p> : null}
            <div className="nhlx-pc-markets" role="tablist" aria-label="Market">
              {TABS.filter(([k]) => MARKETS[k]).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={market === k} className={`nhlx-pc-market${market === k ? ' is-active' : ''}`} onClick={() => setMarket(k)}>{l} <Pct rate={hitRate(spanGames, k, lineFor(k)).rate} /></button>)}
            </div>
            <div className="nhlx-pc-prop">
              <span className="nhlx-pc-over">OVER</span>
              <b>{line} {STAT_LABEL[market] || market}</b>
              {play ? <span className="nhlx-pc-chip" title={`The board's chance for this line (${play.rates?.n || 0} games behind it, shrunk toward the book's price)${asStated(play.raw)}${play.odds != null ? ` · ${fmtOdds(play.odds)}${play.book ? ` at ${play.book}` : ''}` : ''}`}><b>{pct(play.p)}</b> chance{play.odds != null ? ` · ${fmtOdds(play.odds)}` : ''}</span> : null}
              <label className="nhlx-sel nhlx-pc-line"><small>Line</small><select value={line} onChange={(e) => setLines({ ...lines, [market]: Number(e.target.value) })}>{lineChoices.map((l) => { const b = priced.get(l); return <option key={l} value={l}>{l}{b ? `${b.odds != null ? ` (${fmtOdds(b.odds)})` : ''}${b.main ? ' main' : ''}` : ''}</option>; })}</select></label>
              {proj.value != null ? <span className={`nhlx-pc-chip ir-pc-proj${proj.value > line ? ' is-up' : ' is-down'}`} title={projTitle + modelNote + lineNote}><b>{num(proj.value)}</b> tonight{proj.env != null ? ` · ×${proj.env}` : ''}</span> : null}
            </div>
            <div className="nhlx-pc-chips">
              {opp ? <span className="nhlx-pc-chip"><b>{venue === 'H' ? 'Home' : 'Away'}</b> {venue === 'A' ? '@' : 'vs'} <img src={teamLogo(opp)} alt="" width="18" height="18" /> {opp}</span> : null}
              <span className="nhlx-pc-chip"><b>GP</b> {games.length}</span>
              {hit.gp ? <span className="nhlx-pc-chip"><b>Hit</b> {hit.hits}/{hit.gp}</span> : null}
              {mr ? <span className="nhlx-pc-chip" title={`o${mr.line}: the books' consensus (each book's pair, its margin out, averaged over the ${mr.fairBooks || mr.books} books pricing both sides) against the board's own chance, no price in it; the board prints ${pct(mr.p)}, ${Math.round((mr.marketRead.trust ?? 0) * 100)}% of the way from the books' to its own (the share its graded nights earned)`}><b>Books</b> {pct(mr.noVig)} · <b>Model</b> {pct(mr.own)}</span> : null}
              {attChip}
              {data?.pulledAt ? <span className="nhlx-pc-chip" title="PropFinder's logs, pulled for this slate">PropFinder {new Date(data.pulledAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span> : null}
              {ATTEMPTS[market] ? <label className="nhlx-pc-check"><input type="checkbox" checked={showAtt} onChange={(e) => setShowAtt(e.target.checked)} /> {POTENTIAL[market] ? 'Potential' : 'Attempts'}</label> : null}
            </div>
            {(bp?.ladders?.[market] || []).length ? (
              <div className="ir-pc-ladder" aria-label="Ladder">
                {/* Every rung with the value of the over at its price (lib/picks/value.js ladderValue), the best-EV rung ringed when it beats its price: the brief's level 3, which rung to take. */}
                {(() => { const shown = sensibleRungs(bp.ladders[market], { keep: line }); const vals = new Map(ladderValue(shown, 'over').map((v) => [v.line, v])); return shown.map((r) => {
                  const tone = r.p >= 0.55 ? 'soft' : r.p < 0.35 ? 'tough' : 'mid';
                  const v = vals.get(r.line);
                  return <button key={r.line} type="button" className={`ir-ladder-rung is-${tone}${r.main ? ' is-main' : ''}${r.line === line ? ' is-active' : ''}${v?.best ? ' is-best' : ''}${v?.ev != null ? (v.ev > 0 ? ' is-value' : ' is-novalue') : ''}`} onClick={() => setLines({ ...lines, [market]: r.line })} title={`o${r.line}: ${pct(r.p)} tonight = ${rungMix(r)} (${pct(r.emp)}: L5 ${pct(r.rates.l5)} · L10 ${pct(r.rates.l10)} · season ${pct(r.rates.season)}, ${r.rates.n} games)${r.odds != null ? ` · ${fmtOdds(r.odds)} · EV ${fmtEv(v?.ev)} a unit${v?.best ? ' · the best value on the ladder' : ''}` : ` · break-even ${r.fair}`}${r.main ? ' · the book’s main line' : ''}${asStated(r.raw)}${readNote(r)}`}><b>o{r.line}</b><i>{pct(r.p)}</i><small>{r.odds != null ? fmtOdds(r.odds) : r.fair}</small>{v?.ev != null ? <em>{fmtEv(v.ev)}</em> : null}</button>;
                }); })()}
              </div>
            ) : null}
            {!data && !err ? <div className="nhlx-empty">Loading the logs…</div> : spanGames.length ? <Bars games={spanGames} market={market} line={line} unit={STAT_LABEL[market] || market} showAtt={showAtt} nights={nights} /> : <div className="nhlx-empty">{span === 'h2h' ? `No logged games vs ${opp}.` : span === 'pos' ? `No game at ${posTonight} this season yet.` : 'No logged games for this player yet.'}</div>}
            <div className="nhlx-rates">
              {splits.map(([k, label]) => <RateTile key={k} label={label} hit={hitRate(splitGames(games, k, splitCtx), market, line)} active={span === k} onClick={() => setSpan(k)} />)}
            </div>
            {woEdges.length || posEdges.length ? <p className="ir-pc-woedge">{woEdges.map((x) => <WoEdgeTag key={x.id} e={{ ...x.without.edge, line: x.line, side: x.side, names: x.without.names || [] }} />)}{posEdges.map((x) => <PosEdgeTag key={`pos-${x.id}`} e={{ ...x.posEdge, line: x.line, side: x.side }} />)}</p> : null}
            {each ? <p className={`ir-pc-woglance${woBadge({ ...each, names: [each.label] }) ? ` is-${woBadge({ ...each, names: [each.label] }).tone}` : ''}`}>{woLine({ ...each, names: [each.label] })}</p> : null}
            {without ? <p className="nhlx-auto-meta ir-pc-without">{withoutText(without)}</p> : null}
            <div className="nhlx-pfd-wrap nhlx-pc-stats">
              <table className="nhlx-pfd-table">
                <thead><tr><th>Split</th><th>GP</th><th>MIN</th>{['pts', 'fga', 'reb', 'ast', 'tpm', 'tpa', 'fta', 'pra', 'usg', 'rebCh', 'potAst'].map((m) => <th key={m} title={m === 'usg' ? 'Usage rate' : m === 'rebCh' ? 'Rebound chances a game' : m === 'potAst' ? 'Potential assists a game' : m === 'fga' ? 'Field-goal attempts a game: his volume' : m === 'tpa' ? 'Three-point attempts a game: the volume behind his threes' : m === 'fta' ? 'Free-throw attempts a game' : ''}>{STAT_LABEL[m]}</th>)}<th>Over {line}</th></tr></thead>
                <tbody>
                  {splits.map(([k, label]) => {
                    const list = splitGames(games, k, splitCtx);
                    const h = hitRate(list, market, line);
                    return <tr key={k} className={span === k ? 'is-active' : ''}><td><b>{label}</b></td><td>{list.length}</td><td>{num(avgOf('min', list), 0)}</td>{['pts', 'fga', 'reb', 'ast', 'tpm', 'tpa', 'fta', 'pra', 'usg', 'rebCh', 'potAst'].map((m) => <td key={m}>{num(avgOf(m, list))}{m === 'usg' && avgOf(m, list) != null ? '%' : ''}</td>)}<td className={h.gp ? (h.rate >= 0.5 ? 'is-soft' : 'is-tough') : ''}><span className="nhlx-pfd-val">{h.gp ? pct(h.rate) : '—'}</span>{h.gp ? <span className="nhlx-pfd-rank">{h.hits}/{h.gp}</span> : null}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
            {data?.teammates?.length ? (
              <div className="nhlx-pfd-wrap nhlx-pc-stats ir-pc-lab">
                <div className="nhlx-pfd-head"><b>With and without each teammate</b><small className="nhlx-auto-meta">his averages over the games they shared and over his games the teammate sat, {seasonLabel}; the gap is without minus with · the teammate’s health tonight first</small></div>
                <table className="nhlx-pfd-table">
                  <thead><tr><th>Teammate</th><th>Tonight</th><th>GP with · without</th>{['min', 'pts', 'reb', 'ast', 'tpm'].map((m) => <th key={m}>{STAT_LABEL[m]} with → w/o</th>)}</tr></thead>
                  <tbody>
                    {data.teammates.map((t) => (
                      <tr key={t.key} className={t.health === 'Out' ? 'is-active' : ''}>
                        <td><b>{t.name}</b>{t.pos ? <small className="nhlx-auto-meta"> {t.pos}</small> : null}</td>
                        <td><span className={`ir-health is-${(t.health || 'In').toLowerCase()}`} title={t.injury ? `${t.injury}${t.injuryDetail ? ` · ${t.injuryDetail}` : ''}` : 'Nothing listed'}>{t.health}</span></td>
                        <td>{t.together} · {t.apart}</td>
                        {['min', 'pts', 'reb', 'ast', 'tpm'].map((m) => <td key={m} className={t.delta?.[m] != null && Math.abs(t.delta[m]) >= (m === 'min' ? 3 : m === 'pts' ? 2 : 1) ? (t.delta[m] > 0 ? 'is-soft' : 'is-tough') : ''}><span className="nhlx-pfd-val">{num(t.with?.[m], 1)}{t.without ? ` → ${num(t.without[m], 1)}` : ''}</span>{t.delta?.[m] != null ? <span className="nhlx-pfd-rank">{t.delta[m] > 0 ? '+' : ''}{num(t.delta[m], 1)}</span> : null}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
          <section className="nhlx-pc-pane nhlx-pc-right">
            <div className="nhlx-pfd-head"><b>What {opp || 'the opponent'} gives up per game, by position</b><small className="nhlx-auto-meta">rank 1 = the most of {table?.count || data?.count || 30} · {view === 'season' ? `${WIN_LABEL.season} as PropFinder publishes it${held ? ` (last season’s until ${opp} plays its first game)` : ''} · the board’s projection reads what ${opp || 'the opponent'} gives up to all positions (rebounds: its last ten; steals and blocks: this row at his spot)` : view === 'prior' ? `${WIN_LABEL.prior} in full · a comparison: the figure above stays the board’s` : `its last ${view.slice(1)} games${table?.season && season && table.season < season ? ' of last season' : ''} · a comparison: the figure above stays the board’s`}{table?.league ? ' · Lg = the league’s average' : ''}</small></div>
            {windows.length > 1 ? (
              <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="Window of the opponent's table" style={{ marginBottom: 8 }}>
                {windows.map((k) => <button key={k} type="button" role="tab" aria-selected={view === k} className={`nhlx-tab${view === k ? ' is-active' : ''}`} onClick={() => setWin(k)}>{WIN_LABEL[k]}</button>)}
              </div>
            ) : null}
            {table?.rows ? (
              <div className="nhlx-pfd-wrap">
                <table className="nhlx-pfd-table">
                  <thead><tr><th>Pos</th>{allowedKeys.map((k) => <th key={k} className={k === market ? 'is-on' : ''}>{STAT_LABEL[k] || k.toUpperCase()}</th>)}</tr></thead>
                  <tbody>
                    {[...POSITIONS.filter((x) => table.rows[x]), ...Object.keys(table.rows).filter((x) => !POSITIONS.includes(x))].map((pos) => (
                      <tr key={pos} className={pos === myPos ? 'is-active' : ''}>
                        <td><b>{pos}</b>{pos === myPos ? <small className="nhlx-auto-meta"> his spot</small> : null}</td>
                        {allowedKeys.map((k) => { const c = table.rows[pos][k]; const t = tone(c?.rank, table.count || data?.count || 30); const lg = table.league?.[pos]?.[k]; return <td key={k} className={`${c ? `is-${t}` : ''}${k === market ? ' is-on' : ''}`} title={c && lg != null ? `${num(c.value)} against the league's ${num(lg)} at ${pos}` : ''}>{c && typeof c === 'object' ? <><span className="nhlx-pfd-val">{c.value != null ? num(c.value) : '—'}</span>{c.rank ? <span className="nhlx-pfd-rank">#{c.rank}</span> : null}</> : '—'}</td>; })}
                      </tr>
                    ))}
                    {table.league ? <tr className="ir-court-league"><td><b>Lg</b>{myPos ? <small className="nhlx-auto-meta"> at {myPos}</small> : null}</td>{allowedKeys.map((k) => <td key={k} className={k === market ? 'is-on' : ''}><span className="nhlx-pfd-val">{num(table.league[myPos]?.[k] ?? Object.values(table.league).map((r) => r[k]).find((v) => v != null))}</span></td>)}</tr> : null}
                  </tbody>
                </table>
              </div>
            ) : <div className="nhlx-empty">{data ? `No defense table for ${opp || 'the opponent'} in this pull.` : 'Loading…'}</div>}
            {vs ? <VsPosition data={vs} opp={opp} myPos={myPos} market={market} line={line} allowed={data?.allowed} /> : vs === undefined && opp ? <div className="nhlx-empty">Loading what other players did against {opp}…</div> : null}
            {plays.length ? (
              <div className="nhlx-pfd ir-pc-plays">
                <div className="nhlx-pfd-head"><b>His lines tonight</b><small className="nhlx-auto-meta">the board’s chance per line</small></div>
                <div className="nhlx-pfd-wrap">
                  <table className="nhlx-pfd-table">
                    <thead><tr><th>Market</th><th>Line</th><th>Chance</th><th>Price</th><th>L5 · L10 · season</th></tr></thead>
                    <tbody>
                      {[...plays].sort((a, b) => b.p - a.p).map((x) => <tr key={x.id} className={x.market === market && x.line === line ? 'is-active' : ''} onClick={() => { setMarket(x.market); setLines({ ...lines, [x.market]: x.line }); }} style={{ cursor: 'pointer' }}><td><b>{x.label}</b>{x.without?.edge ? <WoEdgeTag e={{ ...x.without.edge, line: x.line, side: x.side, names: x.without.names || [] }} /> : null}</td><td>{x.side === 'yes' ? '' : x.side === 'under' ? 'u' : 'o'}{x.line}</td><td className={x.p >= x.floor ? 'is-soft' : 'is-tough'}><span className="nhlx-pfd-val">{pct(x.p)}</span></td><td>{x.odds != null ? fmtOdds(x.odds) : '—'}</td><td>{pct(x.rates?.l5)} · {pct(x.rates?.l10)} · {pct(x.rates?.season)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Wrap a board in it: every chip and table row inside can open the card for the slate's date. */
export function NbaPlayerCardProvider({ date, children }) {
  const [req, setReq] = useState(null);
  const open = useCallback((r) => setReq(r), []);
  const close = useCallback(() => setReq(null), []);
  return (
    <Ctx.Provider value={open}>
      <DateCtx.Provider value={date || ''}>
        {children}
        {req ? <Card key={`${req.key}|${date || ''}`} req={req} date={date} onClose={close} /> : null}
      </DateCtx.Provider>
    </Ctx.Provider>
  );
}
