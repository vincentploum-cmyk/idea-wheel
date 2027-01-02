'use client';

import { useMemo, useState } from 'react';
import { Flags, TopSpotBadge, B2bBadge, restMark, PointBadge, WatchTag } from './flags';
import { Headshot, TeamLogo, headshotUrl } from './media';
import { TeamLink } from './links';
import { usePlayerCard, useGoalieCard } from './PlayerCard';
import { PropfinderDefense } from './Propfinder';
import { rankThird } from './pf-ui';
import { icfAt, ICF_BARS } from '@/lib/nhl-data/own-icf';
import { defaultDefenseTab, defenseBandFromTab, defenseTabText, shotsEnvRank, shotsEnvText, goalsEnvRank } from '@/lib/nhl-data/propfinder-csv';
import { lineupRead, removedText } from '@/lib/nhl-data/lineup-read';
import { surnameMatcher } from '@/lib/nhl-data/model-key';
import { bookShort } from '@/lib/nhl-data/board-reads';

// Tactical board: one team's whole lineup on a full vertical rink (85 × 200 ft,
// attacking goal at the top). Forward lines stack in the attacking half with
// LW, C and RW left to right; defense pairs sit in the defending half. Four
// bands of ice (LW, C, RW lanes and the D half) are tinted by what tonight's
// opponent allows to that position at this venue: green = permissive third of
// the league, amber = middle, red = stingiest third. Every chip carries the
// slate's projected shots and goals (player rate × defense ratio).
export const ZONES = ['LW', 'C', 'RW', 'D'];
const F_POS = ['LW', 'C', 'RW'];
const F_X = { LW: 19, C: 50, RW: 81 };       // % of rink width
const F_Y = [20, 43, 66, 89];                  // forward line centres, feet from the top
const D_Y = [118, 143, 168];                   // defense pair centres
const D_X = [31, 69];
const pct = (ft) => ft / 2;                    // 200 ft → 100 %
const num = (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d));
const NB = '\u00a0';                          // keeps a chip's number with its unit; the stat line may only break after the dot
const et = (iso) => (iso ? `${new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} ET` : null);

/** "lines from … · NHL.com lineup updated 5:30 PM ET · captured 7:20 PM ET" (the card's hover title). */
function sourceText(side) {
  const m = side.sourceMeta || {};
  const gdt = m.handle ? `the beat writers via GameDayTweets (@${m.handle}${m.at ? `, ${et(m.at)}` : m.date ? `, ${m.date}` : ''})` : null;
  const nhl = m.nhlUpdated ? `NHL.com lineup updated ${et(m.nhlUpdated)}` : null;
  if (side.source === 'gamedaytweets') return `lines from ${gdt}${nhl ? ` · ${nhl}` : ''}${m.capturedAt ? ` · captured ${et(m.capturedAt)}` : ''}`;
  if (side.source === 'lineup') return `lines from the NHL.com projected lineup${nhl ? ` (updated ${et(m.nhlUpdated)})` : ''}${gdt ? ` · older tweet from ${gdt}` : ''}${m.capturedAt ? ` · captured ${et(m.capturedAt)}` : ''}${carriedText(side)}`;
  if (side.source === 'dailyfaceoff') return `lines from Daily Faceoff’s line combinations${m.dfAt ? ` (set ${et(m.dfAt)}${m.dfBy ? `, via ${m.dfBy}` : ''})` : ''}${m.capturedAt ? ` · captured ${et(m.capturedAt)}` : ''}${carriedText(side)}`;
  if (side.source === 'propfinder') return `lines from PropFinder’s depth chart${m.pfAt ? ` (pulled ${et(m.pfAt)})` : ''} · no beat-writer or NHL.com lines yet${m.capturedAt ? ` · captured ${et(m.capturedAt)}` : ''}${carriedText(side)}`;
  if (side.carried) return `no lines yet: ${carriedText(side).slice(3)}${m.capturedAt ? ` · last checked ${et(m.capturedAt)}` : ''}`;
  return `lines from the roster, ordered by projected shots (no lines yet${m.capturedAt ? `, last checked ${et(m.capturedAt)}` : ''})`;
}

/**
 * Where the lines came from, as a pill under the team (Vincent, 2026-10-31: "per rink whether the lineup was
 * updated through GameDayTweets; now it's guessing"): green = the beat writers' tweet from the warm-up window
 * or the game, amber = an earlier tweet or NHL.com's projected lineup, red = a guess (the depth chart, the
 * roster, the last known lineup); the hover spells it out. `side.lineup` from the slate, else read here.
 */
export function LineupSource({ read }) {
  if (!read) return null;
  return (
    <small className={`nhlx-rk-lines is-${read.tone}`} title={read.title}>
      <span>Lines</span>
      {read.url ? <a className="nhlx-rk-lines-pill" href={read.url} target="_blank" rel="noreferrer">{read.label}</a> : <b className="nhlx-rk-lines-pill">{read.label}</b>}
      {read.note ? <i>{read.note}</i> : null}
    </small>
  );
}

/** The toggle row's word on the chips' ICF: one short line, the bars on the hover. */
const icfNote = (win) => `ICF is his season average${String(win.key).startsWith('season-') ? '' : `, ▲▼ when his ${win.label} is 30%+ off it`}`;
const ICF_NOTE_TITLE = `Green where that line gets 3+ shots half the time: line 1 from ${ICF_BARS.F1}, line 2 from ${ICF_BARS.F2}, pair 1 from ${ICF_BARS.D1}`;

/** " · 3 slots carried from the last known lineup (2026-09-30)". */
const carriedText = (side) => (side.carried ? ` · ${side.carried.count} slot${side.carried.count === 1 ? '' : 's'} carried from the last known lineup${side.carried.date ? ` (${side.carried.date})` : ''}` : '');
/**
 * How many forwards and defensemen the lineup dresses when it is not the usual twelve and six: an 11-forward, 7-defenseman
 * night leaves a forward slot empty on the ice (TBL at NSH, 2026-10-31: "Stamkos -- O'Reilly" on top, no RW1), so the head
 * says why. Null for a twelve-and-six lineup or a side without lines.
 */
export function dressedText(side) {
  const inL = (side?.skaters || []).filter((p) => p.inLineup && p.line);
  if (!inL.length) return null;
  // Skaters taken off since the lines were posted say it themselves: their spots are open, not rotating.
  if (side.sourceMeta?.reportedOut?.length) return null;
  const f = inL.filter((p) => p.pos !== 'D').length;
  const d = inL.filter((p) => p.pos === 'D').length + (side.skaters || []).filter((p) => p.inLineup && !p.line && p.pos === 'D' && !p.carried && side.source !== 'roster').length;
  if (f === 12 && d === 6) return null;
  if (f < 12 && f >= 9) return `${f} forwards and ${d} defensemen dressed: a forward slot stays empty on the ice`;
  return null;
}

/** League rank (1 = most permissive) → 'soft' | 'mid' | 'tough' | 'none'. */
export function zoneTone(rank, teams) {
  if (!rank || !teams) return 'none';
  const third = Math.ceil(teams / 3);
  if (rank <= third) return 'soft';
  if (rank > teams - third) return 'tough';
  return 'mid';
}

/** Last name only; the chip's title carries the full name. */
const shortName = (name) => {
  const parts = String(name || '').trim().split(' ');
  return parts.length > 1 ? parts.slice(1).join(' ') : name;
};

const byLine = (a, b) => (a.line || 9) - (b.line || 9) || (b.shotScore || 0) - (a.shotScore || 0) || a.name.localeCompare(b.name);

/**
 * Place skaters on the board: forwards into 4 line rows per lane, defense into
 * 3 pairs. A skater's lineup line wins; roster-only players (no line)
 * fill the remaining slots by projected shots, but never the gap of a line the lineup
 * holds short (an 11-forward night: the slot stays empty on the ice, as the head says).
 * Whoever is left goes under the rink.
 */
export function layoutSide(skaters) {
  const placed = [];
  const extras = [];
  const linedF = new Set(skaters.filter((p) => p.inLineup && p.line && p.pos !== 'D').map((p) => p.line));
  for (const pos of F_POS) {
    const list = skaters.filter((p) => p.pos === pos).sort(byLine);
    const rows = new Array(F_Y.length).fill(null);
    for (const p of list) {
      let r = p.line && p.line <= rows.length && !rows[p.line - 1] ? p.line - 1 : rows.findIndex((x, i) => !x && !linedF.has(i + 1));
      if (r < 0) { extras.push(p); continue; }
      rows[r] = p;
      placed.push({ p, x: F_X[pos], y: F_Y[r] });
    }
  }
  const d = skaters.filter((p) => p.pos === 'D').sort(byLine);
  const slots = new Array(D_Y.length * 2).fill(null); // pair-major: [p1L, p1R, p2L, p2R, ...]
  for (const p of d) {
    let k = -1;
    if (p.line && p.line <= D_Y.length) k = [2 * (p.line - 1), 2 * (p.line - 1) + 1].find((i) => !slots[i]) ?? -1;
    if (k < 0) k = slots.indexOf(null);
    if (k < 0) { extras.push(p); continue; }
    slots[k] = p;
    placed.push({ p, x: D_X[k % 2], y: D_Y[Math.floor(k / 2)] });
  }
  return { placed, extras: extras.sort(byLine) };
}

/** NHL rink markings in feet, drawn vertically (viewBox 85 × 200, attacking goal at the top). */
function RinkMarkings({ clipId, tones }) {
  const circle = (cx, cy) => (
    <g key={`${cx}-${cy}`}>
      <circle cx={cx} cy={cy} r="15" className="nhlx-rk-red-line" />
      <circle cx={cx} cy={cy} r="1" className="nhlx-rk-red-fill" />
      <path d={`M${cx - 15} ${cy - 3}h-2M${cx - 15} ${cy + 3}h-2M${cx + 15} ${cy - 3}h2M${cx + 15} ${cy + 3}h2`} className="nhlx-rk-red-line" />
      <path d={`M${cx - 0.75} ${cy - 2}v-4M${cx - 0.75} ${cy + 2}v4M${cx + 0.75} ${cy - 2}v-4M${cx + 0.75} ${cy + 2}v4`} className="nhlx-rk-red-line is-thin" />
    </g>
  );
  return (
    <svg className="nhlx-rk-svg" viewBox="0 0 85 200" aria-hidden="true">
      <defs><clipPath id={clipId}><rect width="85" height="200" rx="28" /></clipPath></defs>
      <rect width="85" height="200" rx="28" className="nhlx-rk-ice" />
      <g clipPath={`url(#${clipId})`}>
        {/* Matchup bands: the three forward lanes over the attacking half, the D half below. */}
        <rect x="0" y="0" width="28.33" height="100" className={`nhlx-rk-band is-${tones.LW}`} />
        <rect x="28.33" y="0" width="28.34" height="100" className={`nhlx-rk-band is-${tones.C}`} />
        <rect x="56.67" y="0" width="28.33" height="100" className={`nhlx-rk-band is-${tones.RW}`} />
        <rect x="0" y="100" width="85" height="100" className={`nhlx-rk-band is-${tones.D}`} />
        <path d="M28.33 0V100M56.67 0V100M0 100H85" className="nhlx-rk-band-line" />
        {/* Trapezoids, goal lines, blue lines, centre line. */}
        <path d="M31.5 11L28.5 0M53.5 11L56.5 0M31.5 189L28.5 200M53.5 189L56.5 200" className="nhlx-rk-red-line" />
        <rect x="0" y="10.8" width="85" height="0.35" className="nhlx-rk-red-fill" />
        <rect x="0" y="188.85" width="85" height="0.35" className="nhlx-rk-red-fill" />
        <rect x="0" y="74.5" width="85" height="1" className="nhlx-rk-blue-fill" />
        <rect x="0" y="124.5" width="85" height="1" className="nhlx-rk-blue-fill" />
        <rect x="0" y="99.5" width="85" height="1" className="nhlx-rk-red-fill" />
        <circle cx="42.5" cy="100" r="15" className="nhlx-rk-blue-line" />
        <circle cx="42.5" cy="100" r="0.6" className="nhlx-rk-blue-fill" />
        {[[20.5, 31], [64.5, 31], [20.5, 169], [64.5, 169]].map(([x, y]) => circle(x, y))}
        {[[20.5, 80], [64.5, 80], [20.5, 120], [64.5, 120]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" className="nhlx-rk-red-fill" />)}
        {/* Creases and goal frames. */}
        <path d="M36.5 11A6 6 0 0 0 48.5 11Z" className="nhlx-rk-crease" />
        <path d="M36.5 189A6 6 0 0 1 48.5 189Z" className="nhlx-rk-crease" />
        <rect x="39.5" y="7.7" width="6" height="3.1" rx="1" className="nhlx-rk-red-line is-goal" />
        <rect x="39.5" y="189.2" width="6" height="3.1" rx="1" className="nhlx-rk-red-line is-goal" />
      </g>
      <rect width="85" height="200" rx="28" className="nhlx-rk-board" />
    </svg>
  );
}

// Above the ice: the model's plays for this team (slate `side.plays`, the Best bets boards'
// rule), shots first then goals; after the game each carries its hit or miss from the box score.
function ModelPlays({ side, actualFor }) {
  const open = usePlayerCard();
  const plays = side.plays;
  if (!plays) return null;
  const list = [...plays.shots, ...plays.goals];
  // Finished game (`actualFor` set): each play graded on the box score — hit when the skater
  // reached the play's floor, miss when he fell short, `dnp` when he has no box-score row.
  const graded = list.map((pl) => {
    const a = actualFor ? actualFor(pl) : null;
    const got = a ? (a[pl.stat] ?? 0) : null;
    return { ...pl, got, hit: a ? got >= pl.min : null, dnp: !!actualFor && !a };
  });
  const scored = graded.filter((g) => g.hit != null);
  const note = !list.length ? 'No play clears the floor' : scored.length ? `${scored.filter((g) => g.hit).length} of ${scored.length} hit` : actualFor ? 'Not in the box score' : `${list.length} clear the floor`;
  const unit = (pl) => (pl.stat === 'g' ? 'G' : 'SOG');
  const outcome = (pl) => (pl.hit == null ? (pl.dnp ? ' · did not play' : '') : ` · ${pl.hit ? 'HIT' : 'MISS'}: ${pl.got} ${unit(pl)}`);
  return (
    <div className="nhlx-plays" title={`This team's plays by the Best bets boards' rule — a shots play needs the gate open and 4+ SOG at 40% or 3+ SOG at 60%, a goal play 1+ G at 18% — ${list.some((pl) => pl.board) ? 'on the chances as Best bets prints them: the board’s read over the saved run (the goals the study’s read, every chance calibrated to what such calls have landed this season), the run’s own on each play’s hover' : 'on the saved run’s own chances'}. Two of each at most; the pill is the play tier from the attack score.`}>
      <div className="nhlx-plays-head"><b>Model’s plays · {side.team} vs {side.opp}</b><small className="nhlx-auto-meta">{note}</small></div>
      {list.length > 0 && (
        <div className="nhlx-plays-row">
          {graded.map((pl) => (
            <button key={`${pl.kind}-${pl.name}`} type="button" className={`nhlx-play${pl.id ? '' : ' is-static'}${pl.hit == null ? (pl.dnp ? ' is-dnp' : '') : pl.hit ? ' is-hit' : ' is-miss'}`} onClick={() => pl.id && open({ id: pl.id, opp: side.opp, venue: side.venue, pos: pl.pos, line: pl.line })} title={`${pl.name} · ${pl.market} ${Math.round(pl.prob * 100)}%${pl.runProb != null && Math.round(pl.runProb * 100) !== Math.round(pl.prob * 100) ? ` (the run as stated: ${Math.round(pl.runProb * 100)}%; shown as Best bets prints it)` : ''} · play score ${pl.attack ?? '—'} (${pl.tier})${outcome(pl)}`}>
              <Headshot id={pl.id} size={26} />
              <span className="nhlx-play-meta"><b>{shortName(pl.name)}<Flags c={pl} stat={pl.stat} /></b><span>{pl.market} <em>{Math.round(pl.prob * 100)}%</em>{pl.hit != null ? <> · <strong className="nhlx-play-got">{pl.got} {unit(pl)}</strong></> : pl.dnp ? <> · DNP</> : null}</span></span>
              <span className="nhlx-edge">{pl.tier}</span>
              {pl.hit != null ? <i className={`nhlx-play-mark ${pl.hit ? 'is-hit' : 'is-miss'}`} aria-label={pl.hit ? 'hit' : 'miss'}>{pl.hit ? '✓' : '✗'}</i> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Above the ice, on the toggle's market (Vincent, 2026-12-14: "Above each rink, I need to see the best shots plays and best
// goal plays when switching the toggle from shots to goals", then "I need best 3+ shots and best 4+ shots displayed"):
// under Shots the side's three likeliest 3+ SOG and three likeliest 4+ SOG, under Goals its three likeliest 1+ G (slate
// `side.best`, `bestPlaysOf` in lib/nhl-data/board-reads.js: the chance as Best bets prints it), each with the odds that
// chance is worth and the book's price on the same bet; green when the board beats the price by 3+ points. After the
// game each is graded on the box score as the model's strip was.
const fmtOdds = (o) => (o == null ? '—' : o > 0 ? `+${o}` : String(o));
const signedPts = (e) => `${e > 0 ? '+' : e < 0 ? '−' : ''}${Math.abs(Math.round(e * 100))}`;
/** The strip's groups on the toggle's market: [label, plays] — 3+ and 4+ SOG under Shots, 1+ G under Goals. */
const bestGroups = (best, metric) => (metric === 'g' ? [['1+ G', best?.goals || []]] : [['3+ SOG', best?.shots || []], ['4+ SOG', best?.shots4 || []]]);

function BestPlays({ side, metric, actualFor }) {
  const open = usePlayerCard();
  const goals = metric === 'g';
  const groups = bestGroups(side.best, metric).map(([label, list]) => [label, list.map((pl) => {
    const a = actualFor ? actualFor(pl) : null;
    const got = a ? (a[pl.stat] ?? 0) : null;
    return { ...pl, got, hit: a ? got >= pl.min : null, dnp: !!actualFor && !a };
  })]);
  const all = groups.flatMap(([, list]) => list);
  const scored = all.filter((g) => g.hit != null);
  const market = goals ? '1+ goal' : '3+ and 4+ shots';
  const note = !all.length ? 'No read yet' : scored.length ? `${scored.filter((g) => g.hit).length} of ${scored.length} hit` : actualFor ? 'Not in the box score' : `${market} · our % and its odds · the book's price${side.pricesAt ? ` at ${et(side.pricesAt)}` : ''}`;
  const unit = goals ? 'G' : 'SOG';
  const price = (pl) => (pl.odds != null ? `${pl.book || 'The book'} ${fmtOdds(pl.odds)} implies ${Math.round(pl.implied * 100)}%: edge ${signedPts(pl.edge)} points${pl.value ? ', a value play (the board beats the price by 3+ points)' : ''}` : 'No book price on it yet');
  const outcome = (pl) => (pl.hit == null ? (pl.dnp ? ' · did not play' : '') : ` · ${pl.hit ? 'HIT' : 'MISS'}: ${pl.got} ${unit}`);
  return (
    <div className="nhlx-plays" title={`${side.team}'s three likeliest to get ${goals ? '1+ goal' : '3+ shots, then 4+ shots,'} tonight on the board's chance as Best bets prints it (calibrated to what such calls have landed this season). The odds beside each % are what that chance is worth; the price is ${goals ? 'the anytime-goal price' : 'the over 2.5 / over 3.5 shots price'}, FanDuel's first, else the best book's. Green: the board beats the price by 3+ points. Switch Shots / Goals below to change the market.`}>
      <div className="nhlx-plays-head"><b>Best {goals ? 'goal' : 'shots'} plays · {side.team} vs {side.opp}</b><small className="nhlx-auto-meta">{note}</small></div>
      {groups.map(([label, list]) => (list.length > 0 ? (
        <div key={label} className="nhlx-plays-group">
          {groups.length > 1 ? <small className="nhlx-plays-market">{label}</small> : null}
          <div className="nhlx-plays-row">
            {list.map((pl) => (
              <button key={`${pl.market}-${pl.name}`} type="button" className={`nhlx-play${pl.id ? '' : ' is-static'}${pl.hit == null ? (pl.dnp ? ' is-dnp' : '') : pl.hit ? ' is-hit' : ' is-miss'}`} onClick={() => pl.id && open({ id: pl.id, opp: side.opp, venue: side.venue, pos: pl.pos, line: pl.line })} title={`${pl.name} · ${pl.market}: the board says ${Math.round(pl.prob * 100)}%, worth ${pl.fair} · ${price(pl)}${outcome(pl)}`}>
                <Headshot id={pl.id} size={26} />
                <span className="nhlx-play-meta">
                  <b>{shortName(pl.name)}<Flags c={pl} stat={pl.stat} /></b>
                  <span><em>{Math.round(pl.prob * 100)}%</em> {pl.fair}{pl.hit != null ? <> · <strong className="nhlx-play-got">{pl.got} {unit}</strong></> : pl.dnp ? <> · DNP</> : null}</span>
                  <span className={`nhlx-play-price${pl.value ? ' is-value' : ''}`}>{pl.odds != null ? <>{bookShort(pl.book)} {fmtOdds(pl.odds)} · edge {signedPts(pl.edge)}</> : 'no price yet'}</span>
                </span>
                {pl.hit != null ? <i className={`nhlx-play-mark ${pl.hit ? 'is-hit' : 'is-miss'}`} aria-label={pl.hit ? 'hit' : 'miss'}>{pl.hit ? '✓' : '✗'}</i> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null))}
    </div>
  );
}

/** The chip's slot badge (LW1, C2, D2 …) tinted by what tonight's opponent gives up to that slot: the Defense tab's by-line read. */
function SlotBadge({ p, lines, metric = 'sog', span = null }) {
  const slot = p.line ? `${p.pos}${p.line}` : null;
  if (!slot) return null;
  const c = lines?.cells?.[slot] || null;
  const unit = metric === 'g' ? 'goals' : 'shots';
  const title = c
    ? `${p.opp} gives up ${num(c.value, metric === 'g' ? 2 : 1)} ${unit} a game to the ${slot}, #${c.rank} of ${c.of}${lines?.league?.[slot] != null ? ` (the league ${num(lines.league[slot], metric === 'g' ? 2 : 1)})` : ''}, ${c.n} skater-games ${span ? `in ${span}` : 'this season at both venues'}; rank 1 = the most allowed`
    : `${slot} tonight · no ${slot} on record against ${p.opp} ${span ? `in ${span}` : 'this season yet'}`;
  // Untinted since 2026-11-12 (Vincent: a red RW1 beside a soft-spot flame read as a contradiction): the slot's own table
  // predicted nothing over a skater's rate (docs/audits/2026-10-31-nhl-lines.md), so it is a label with the figure on the hover.
  return <i className="nhlx-rk-slot" title={`${title} · descriptive: the by-line table has not predicted shots beyond his own rate`}>{slot}</i>;
}

/**
 * The chip's PP badge: RotoWire has him on a power-play unit and his power-play minutes tonight reach PP_SHOW (the power
 * plays ShotPropz's boards give his team tonight × a unit skater's share of each, lib/nhl-data/pp-units.js). Coloured
 * since 2026-11-13 by the opponent: its power-play shots on goal allowed a game to his position this season (its
 * power-play goals when the rink shows Goals, 2026-11-14), green in
 * the top third of the league, amber the middle, red the bottom (grey without a ranked read). "PP" for the first
 * unit, "PP2" for the second. The read on the hover.
 */
export function PpBadge({ pp, metric = 'sog' }) {
  // The second unit is always drawn (Vincent, 2026-11-14: "show pp2 for every second-unit player"), dimmed while his
  // minutes tonight are under PP_SHOW; a first-unit skater under it stays off.
  if (!pp || (!pp.show && pp.unit !== 2)) return null;
  const dim = !pp.show;
  // Green / amber / red: the opponent's power-play shots allowed a game to his position (pp-units.js, ppAllowedAt);
  // under Goals its power-play goals allowed (Vincent, 2026-11-14), grey until the stored rows carry them.
  const tone = metric === 'g' ? pp.toneG : pp.tone;
  return <i className={`nhlx-rk-pp${tone ? ` is-${tone}` : ''}${dim ? ' is-dim' : ''}`} title={metric === 'g' ? pp.textG || pp.text : pp.text}>{pp.unit === 1 ? 'PP' : 'PP2'}</i>;
}

/**
 * The chip's 1 · 2 · 3: per regulation period, green / amber / red for what tonight's opponent gives up in that
 * period plus his own shots in it, each by third (lib/nhl-data/periods-pure.js). The read on each badge's hover.
 */
export function PeriodBadges({ periods }) {
  if (!periods?.length) return null;
  return (
    <span className="nhlx-rk-per" aria-label="matchup by period">
      {periods.map((x) => <i key={x.period} className={`nhlx-rk-per-b is-${x.tone}`} title={x.text}>{x.period}</i>)}
    </span>
  );
}

function Chip({ p, x, y, minGp, actual, played, metric = 'sog', picked = false, lines = null, span = null, win = null }) {
  const open = usePlayerCard();
  const thin = (p.gp || 0) < minGp;
  const m = p.model;
  // His season ICF a game, and an arrow when the window picked above the rink (the PropFinder tab, or the Rink's own) is 30%+ off it.
  const icf = icfAt(p.icf, win?.key, win?.label, p);
  // Probability as "42%" (not `pct`, which converts rink feet to % and places the chip below).
  const prob = (v) => (v == null ? null : `${Math.round(v * 100)}%`);
  // The figures as Best bets prints them when the board's read rides on the chip (`m.run` = the run as stated, lib/nhl-data/board-reads.js).
  const modelText = m ? ` · ${m.run || m.board ? 'board' : 'model'}: ${num(m.sog)} SOG, ${num(m.g, 2)} G${m.p3s != null ? `, 3+ SOG ${prob(m.p3s)}` : ''}${m.p1g != null ? `, 1+ G ${prob(m.p1g)}` : ''}${m.gateOpen === false ? ' (gate closed)' : ''}${m.fire ? ` · 1P: 1+ point ${m.p1p != null ? prob(m.p1p) : '≥ 50%'} (2.0+ iSCF/G, 16+ min)` : ''}${m.run ? ` · the run as stated: ${num(m.run.sog)} SOG, ${num(m.run.g, 2)} G${m.run.p3s != null ? `, 3+ SOG ${prob(m.run.p3s)}` : ''}${m.run.p1g != null ? `, 1+ G ${prob(m.run.p1g)}` : ''}` : ''}` : '';
  // Head to head: his stored games against this opponent; the mark when he scores more than a goal a game on them.
  const h2hText = p.h2h ? ` · vs ${p.opp}: ${p.h2h.g} G, ${p.h2h.sog} SOG in ${p.h2h.gp} GP${p.h2h.hot ? ' (scores on them)' : ''}${p.h2h.shotsHot ? ' (fires at them)' : ''}` : '';
  // The h2h mark follows the rink's metric: scorers when the ice shows goals, shooters when it shows shots.
  const h2hMark = metric === 'g' ? p.h2h?.hot : p.h2h?.shotsHot;
  const h2hTitle = metric === 'g' ? `scores on ${p.opp}: ${p.h2h?.g} goals in ${p.h2h?.gp} games` : `fires at ${p.opp}: ${p.h2h?.sog} shots in ${p.h2h?.gp} games`;
  // Finished game: the box score at the logged position, with the projection kept in the title.
  const result = played ? (actual ? ` · played: ${actual.sog} SOG, ${actual.g} G, ${actual.a} A in ${num(actual.toi)} min` : ' · did not play') : '';
  const title = `${p.name} · ${p.pos}${p.line ? ` L${p.line}` : ''} · ${p.gp || 0} GP · ${num(p.sog)} SOG/G, ${num(p.g, 2)} G/G${modelText}${h2hText}${p.projSog != null ? ` · matchup read ${num(p.projSog)} SOG, ${num(p.projG, 2)} G` : ''}${result}`
    + (p.shotEdge != null ? ` · shot edge ${p.shotEdge > 0 ? '+' : ''}${p.shotEdge}%` : '')
    + (p.goalEdge != null ? ` · goal edge ${p.goalEdge > 0 ? '+' : ''}${p.goalEdge}%` : '')
    + (p.carried ? ` · carried from the last known lineup${p.carriedFrom ? ` (${p.carriedFrom})` : ''}` : p.inLineup ? '' : ' · not in the projected lineup')
    + (p.pp ? ` · ${metric === 'g' ? p.pp.textG || p.pp.text : p.pp.text}` : '')
    + (icf ? ` · ${icf.text}` : '')
    + (p.injury ? ` · injury report: ${p.injury}${p.injuryDetail ? ` (${p.injuryDetail})` : ''}` : '');
  return (
    <button
      type="button"
      className={`nhlx-rk-chip${p.inLineup ? '' : ' is-out'}${p.carried ? ' is-carried' : ''}${p.id ? '' : ' is-static'}${picked ? ' is-pick' : ''}`}
      style={{ left: `${x}%`, top: `${pct(y)}%` }}
      title={title}
      onClick={() => p.id && open({ id: p.id, opp: p.opp, venue: p.venue, pos: p.pos, line: p.line })}
    >
      <span className="nhlx-rk-side">
        <span className="nhlx-rk-pic">
          {p.id ? <img src={headshotUrl(p.id)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
          <i className="nhlx-rk-num">{p.number ?? p.pos}</i>
        </span>
        {/* Under the photo, where the chip has room: a line of its own ran the phone's chips into the row below. */}
        {icf ? <span className={`nhlx-rk-icf${icf.over ? ' is-over' : ''}`} title={icf.text}><em>{icf.value}</em><span>ICF{icf.move ? <i className={`is-${icf.move}`} aria-label={icf.move === 'up' ? 'above his season' : 'below his season'}>{icf.move === 'up' ? '▲' : '▼'}</i> : null}</span></span> : null}
      </span>
      <span className="nhlx-rk-meta">
        <b className="nhlx-rk-name">{h2hMark ? <span className="nhlx-rk-h2h" title={h2hTitle}>h2h</span> : null}<Flags c={p} stat={metric} className="nhlx-rk-flags" soft={false} form /><WatchTag tags={p.tags} stat={metric} /><TopSpotBadge c={p} stat={metric} /><SlotBadge p={p} lines={lines} metric={metric} span={span} /><PpBadge pp={p.pp} metric={metric} /><PointBadge m={m} /><PeriodBadges periods={p.periods} /><span className="nhlx-rk-nm">{shortName(p.name)}</span></b>
        {played ? (actual
          ? <span className={`nhlx-rk-stat is-actual${(m?.sog ?? p.projSog) != null && actual.sog >= (m?.sog ?? p.projSog) ? ' is-over' : ''}`}><em>{actual.sog}</em>{NB}SOG{NB}· <em>{actual.g}</em>{NB}G{actual.a ? <>{NB}· <em>{actual.a}</em>{NB}A</> : null}{m?.sog != null ? <i>m{NB}{num(m.sog)}</i> : p.projSog != null ? <i>p{NB}{num(p.projSog)}</i> : null}</span>
          : <span className="nhlx-rk-stat">did not play</span>)
          : m?.sog != null
            ? <span className={`nhlx-rk-stat is-model${m.gateOpen === false ? ' is-closed' : ''}`}><em>{num(m.sog)}</em>{NB}SOG{NB}· <em>{num(m.g, 2)}</em>{NB}G</span>
            : thin || p.projSog == null
              ? <span className="nhlx-rk-stat"><em>{p.pos}</em>{NB}· {p.gp ? `${p.gp}${NB}GP` : `no${NB}games`}</span>
              : <span className="nhlx-rk-stat is-read"><em>{num(p.projSog)}</em>{NB}SOG{NB}· <em>{num(p.projG, 2)}</em>{NB}G</span>}
      </span>
    </button>
  );
}

// The toggle above each rink: which window of the opponent's defense tints the ice.
const WINDOWS = [['home', 'Home'], ['away', 'Away'], ['l5', 'L5'], ['l10', 'L10'], ['l15', 'L15'], ['l5home', 'L5 home'], ['l5away', 'L5 away'], ['h2hhome', 'H2H home'], ['h2haway', 'H2H away']];
const WINDOW_TEXT = { home: 'at home', away: 'away', l5: 'over its last 5 games', l10: 'over its last 10 games', l15: 'over its last 15 games', l5home: 'over its last 5 home games', l5away: 'over its last 5 away games', h2hhome: 'at home against this team (stored meetings, this season and last)', h2haway: 'away against this team (stored meetings, this season and last)' };
const WINDOW_TITLE = { h2hhome: 'What the opponent allowed in its home games against this team', h2haway: 'What the opponent allowed in its road games against this team' };

// The rank that tints the ice (`shotsEnvRank` / `goalsEnvRank` in propfinder-csv.js, graded 2026-11-12): under Shots
// the Shots/G, ICF/G and IFF/G ranks weighted 2 : 1 : 1; under Goals the ISCF/G rank (Goals/G predicted nothing).
export function tintRank(d, metric) {
  return metric === 'g' ? goalsEnvRank(d?.rank) : shotsEnvRank(d?.rank);
}

/**
 * A band's tone off its tint rank: tinted from PropFinder, the table's own split (`rankThird`, 1–11 / 12–22 /
 * 23–32 of 32, the colours of the cells above), so the ice reads the way the table does; off the stored games,
 * `zoneTone`. Vincent, 2026-11-12: "the rink should be colored as per the table when 'propfinder' is selected".
 */
export function bandTone(d, metric, teams) {
  const rank = tintRank(d, metric);
  const n = d?.teamCount || teams;
  return d?.source === 'propfinder' ? rankThird(rank, n) : zoneTone(rank, n);
}

function BandLabel({ pos, d, fg = null, opp, view, windowText = null, teamCount, x, y, metric = 'sog' }) {
  const r = d?.rank || {};
  const s = d?.season;
  const n = d?.teamCount || teamCount;
  const tone = bandTone(d, metric, teamCount);
  // The shots blend on the label, rounded (the hover has it to one decimal and its parts); the goals read is ISCF.
  const env = shotsEnvRank(r);
  const envLabel = env == null ? '–' : Math.round(env);
  const chances = goalsEnvRank(r);
  const chancesText = r.iscf != null ? 'ISCF' : 'G';
  const when = windowText || WINDOW_TEXT[view];
  const from = d?.source === 'propfinder' ? (d.window ? ` · PropFinder's table, ${d.window}` : ` · PropFinder's ${d.seasonLabel} table, until ${opp} has enough stored games at this venue`)
    : d?.source === 'h2h' ? ` · ${s?.gp ?? 0} stored meeting${s?.gp === 1 ? '' : 's'}; the rank is where that sits among the league's season values at this venue`
      : ` · this season's stored games (${s?.gp ?? 0})`;
  // First goals given up to this position (the season table at tonight's venue; the card's column has the same numbers).
  // `fg` comes from beside the windows (side.defense[pos].firstGoal), so the line says its own span whatever window is on.
  const fgText = fg?.games ? ` · first goal given up to ${pos} in ${fg.allowed} of ${fg.games} games this season at this venue${fg.rank ? ` (#${fg.rank})` : ''}${Object.keys(fg.bySlot || {}).length ? `: ${Object.entries(fg.bySlot).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ×${c}`).join(', ')}` : ''}` : '';
  const title = s?.gp ? `${opp} allows ${num(s.sog)} SOG${s.icf != null ? `, ${num(s.icf)} ICF` : ''}${s.iff != null ? `, ${num(s.iff)} IFF` : ''}${s.iscf != null ? `, ${num(s.iscf)} ISCF` : ''} and ${num(s.g, 2)} goals (#${r.g ?? '–'}) per game to ${pos} ${when} · shots read #${env ?? '–'} (${shotsEnvText(r) || 'no ranks'}, weighted) · goals read: ISCF #${r.iscf ?? '–'} (the Goals/G rank has not predicted goals) · rank 1 = most permissive of ${n}${from}${fgText}` : `No defense data for ${opp} ${when} yet`;
  return (
    <div className={`nhlx-rk-zone is-${tone}${pos === 'D' ? '' : ' is-fwd'}`} style={{ left: `${x}%`, top: `${pct(y)}%` }} title={title}>
      <b>{pos}</b>{s?.gp ? <span>{metric === 'g' ? <>#{chances ?? '–'} {chancesText} · #{envLabel} shots</> : <>#{envLabel} shots · #{chances ?? '–'} {chancesText}</>}{d?.source === 'propfinder' ? <i title={`PropFinder ${d.seasonLabel}`}>PF</i> : d?.source === 'h2h' ? <i title={`${s.gp} stored meeting${s.gp === 1 ? '' : 's'}`}>{s.gp} GP</i> : null}</span> : <span>{view?.startsWith('h2h') ? 'no meetings' : 'no data'}</span>}
    </div>
  );
}

/** One side of a game: `side` is an entry of a slate game's `sides`. */
/**
 * The by-line read in the rink head: the slot tonight's opponent gives the most shots (or goals) to per skater a game,
 * with its rank against the league at that slot and this side's skater there tonight (Vincent, 2026-10-31: the rank-based
 * "softest line" named a C3 at 1.8 shots on a #7 rank while the C1 took 2.9 a game, and the two reads side by side
 * confused; "some teams allow more shots against lines 2 or 3" — 6 of 32 teams led at a second-line slot on the
 * season's box scores — so the raw leader is the read and the rank gives it a scale). The per-slot ranks stay on the
 * chips' badges; colour only, no number moves.
 */
/**
 * The team's league rank and its last seven results beside its name (Vincent, 2026-12-12: "the ranking of each team …
 * if they are on a winning streak or not by showing w and L for their last 7 games"): "#4" off the stored standings,
 * then W / L oldest to latest, green and red, the current streak on the hover. An overtime or shootout loss is an L.
 */
export function TeamForm({ form, team }) {
  if (!form) return null;
  const { standing, last, streak } = form;
  const at = standing?.at ? ` (standings of ${standing.at.slice(0, 10)})` : '';
  const rankTitle = standing ? `${team} is #${standing.rank} of ${standing.of} in the league: ${standing.pts} points, ${standing.record}${at}` : '';
  const streakText = streak ? `${streak.result === 'W' ? 'won' : 'lost'} ${streak.count} straight` : '';
  const lastTitle = last?.length ? `${team}'s last ${last.length}, oldest to latest: ${last.map((g) => `${g.result} ${g.venue === 'H' ? 'vs' : '@'} ${g.opp} ${g.date.slice(5)}`).join(' · ')}${streakText ? ` · ${streakText}` : ''}. An overtime or shootout loss counts as an L.` : '';
  return (
    <span className="nhlx-rk-form">
      {standing ? <span className="nhlx-rk-form-rank" title={rankTitle}>#{standing.rank}</span> : null}
      {last?.length ? <span className="nhlx-rk-form-last" title={lastTitle}>{last.map((g) => <i key={g.gameId} className={g.result === 'W' ? 'is-w' : 'is-l'}>{g.result}</i>)}</span> : null}
    </span>
  );
}

/** The verdict words for an opponent's rank third: 1 = allows the most. */
const ALLOWS_WORDS = { soft: 'allows a lot of', mid: 'allows an average number of', tough: 'allows few' };

/**
 * The rink head's headline: first whether tonight's opponent allows the metric or not, as a tinted verdict (its rank
 * third this season: green "allows a lot of shots", amber "an average number", red "few") with its figure a game, its
 * rank and the league's; then the slot it gives the most to with this side's skater there tonight (the Defense tab's
 * by-line read), and the slot it gives the second most to with his skater ("2nd the RW1"; Vincent, 2026-12-11).
 * Either part alone when the other has no record.
 */
function SoftestLine({ side, metric = 'sog' }) {
  const open = usePlayerCard();
  const lines = side.lines?.[metric] || null;
  const most = lines?.most || lines?.softest || null;
  const next = lines?.most ? lines?.next || null : null;
  const a = side.allows || null;
  const rank = a?.rank?.[metric] ?? null;
  if (!most && !rank) return null;
  const unit = metric === 'g' ? 'goals' : 'shots';
  const dp = metric === 'g' ? 2 : 1;
  const facingAt = (slot) => side.skaters.find((p) => p.inLineup && `${p.pos}${p.line || ''}` === slot) || null;
  // Off the PropFinder table (the filter's window, `alignSide`): its own thirds, so the head and the table agree.
  const verdictTone = rank ? (a.table ? rankThird(rank, a.of) : zoneTone(rank, a.of)) : 'none';
  const span = a?.span || (a?.window ? `its last ${a.window} games` : `its ${a?.gp} games this season`);
  const verdictTitle = rank ? `${side.opp} allows ${num(a[metric], dp)} ${unit} a game over ${span}, #${rank} of ${a.of} (1 = the most allowed${a.league ? `; the league ${num(a.league[metric], dp)}` : ''}, every team over the same window). Green = the top third, red = the bottom third. ${a.table ? 'PropFinder’s table below, on the filter’s window.' : 'The last 15 games since 2026-11-25: the team read that predicted best this season.'}` : '';
  const slotTitle = (c, which) => {
    const league = lines?.league?.[c.slot];
    return `${side.opp} gives up ${num(c.value, dp)} ${unit} a game to the skater at ${c.slot}, ${which}, over ${c.n} skater-games ${side.linesSpan ? `in ${side.linesSpan}` : 'this season at both venues'}; #${c.rank} of ${c.of} teams at that slot${league != null ? ` (the league gives ${num(league, dp)})` : ''}. A cell this early is a dozen skater-games and moves with every night, so it says where the ${unit} went, not where they will go; the chips' slot badges carry every slot's rank.`;
  };
  const facingButton = (p) => p ? <> · tonight <button type="button" className={`nhlx-rk-facing${p.id ? '' : ' is-static'}`} onClick={() => p.id && open({ id: p.id, opp: p.opp, venue: p.venue, pos: p.pos, line: p.line })}>{shortName(p.name)}</button></> : null;
  return (
    <small className="nhlx-rk-line">
      {rank ? (
        <span title={verdictTitle}>
          {side.opp} <i className={`nhlx-rk-verdict is-${verdictTone}`}>{ALLOWS_WORDS[verdictTone]} {unit}</i> · {num(a[metric], dp)} a game{a.span ? ` over ${a.span.replace(/^the last/, 'its last').replace(/ games$/, '')}` : a.window ? ` over its last ${a.window}` : ''} · <b>#{rank}</b> of {a.of}
        </span>
      ) : null}
      {most ? (
        <span title={slotTitle(most, 'more than to any other slot')}>
          {rank ? ' · most to the ' : `${side.opp} gives the most ${unit} to the `}<i className="nhlx-rk-slot">{most.slot}</i> ({num(most.value, dp)} a game, #{most.rank} at that slot)
          {facingButton(facingAt(most.slot))}
        </span>
      ) : null}
      {next ? (
        <span title={slotTitle(next, 'the second most of any slot')}>
          {' · 2nd the '}<i className="nhlx-rk-slot">{next.slot}</i> ({num(next.value, dp)} a game, #{next.rank} at that slot)
          {facingButton(facingAt(next.slot))}
        </span>
      ) : null}
    </small>
  );
}

/**
 * The weak-goalie alert under the rink's head (lib/nhl-data/goalie-alert.js; Vincent, 2026-11-14): drawn only when the
 * goalie this side shoots at tonight is a weak one (the bottom quarter of the league's by save %, or cold over his last
 * five starts), green as every favourable read on the rink; "backup" beside it when he is not the usual starter. The
 * figures on the hover. An alert only: no pick moves with it.
 */
export function GoalieAlert({ g, opp }) {
  if (!g?.weak) return null;
  const pct = g.pct == null ? null : Number(g.pct).toFixed(3).replace(/^0/, '');
  return (
    <small className="nhlx-rk-line" title={g.text}>
      <span>
        {opp} in net <i className="nhlx-rk-verdict is-soft">weak goalie</i> · <b>{g.name}</b>{pct ? ` ${pct}` : ''}{g.rank != null ? <> · <b>#{g.rank}</b> weakest of {g.of}</> : null}
        {g.cold && g.l5 ? ` · ${Number(g.l5.pct).toFixed(3).replace(/^0/, '')} last ${g.l5.starts}` : ''}{g.backup ? ' · backup' : ''} · {g.status}
      </span>
    </small>
  );
}

/** The goalie this side shoots at, in the net at the top of the ice; a click opens his card (saves, head to head). */
export function RinkGoalie({ g, opp, team, onOpen }) {
  if (!g?.name) return null;
  const pct = g.pct == null ? null : Number(g.pct).toFixed(3).replace(/^0/, '');
  return (
    <button type="button" className={`nhlx-rk-goalie${g.weak ? ' is-weak' : ''}`} onClick={() => onOpen({ id: g.id, name: g.name, team: opp, vs: team })}
      title={`${opp}'s goalie: ${g.name}${pct ? ` ${pct}` : ''} · click for his saves and head to head against ${team}`}>
      <i>G</i><span>{g.name.split(' ').slice(-1)[0]}</span>
    </button>
  );
}

export function Rink({ side, teamCount, posFilter = '', minGp = 1, log = null, modelRun = null, metric = 'sog', onMetric = null, pfKey: controlledKey = undefined, onPfKey = null, windowKey = null, startTimeUTC = null }) {
  // The lines' source as a pill: the slate's read, else read here from the side's source and the game's start.
  const lineup = side.lineup || lineupRead(side, startTimeUTC);
  // Kept for the card's title (hover): where the chip numbers and the lines come from.
  const numSrc = modelRun ? `Numbers on the chips: the model, ${modelRun.source === 'auto' ? 'run automatically' : 'run'} ${et(modelRun.createdAt)}${modelRun.players ? ` (${modelRun.players} players)` : ''}.` : 'No model run for this slate yet: chips show a matchup read (own SOG/G × opponent ratio).';
  const { placed, extras } = useMemo(() => layoutSide(side.skaters), [side.skaters]);
  // Finished game: this team's box-score rows, by player id and by name; a chip with no id whose name is only a
  // surname ("Hryckowian") takes the one row of the team whose name it ends (`surnameMatcher`), not "did not play".
  const actual = useMemo(() => {
    if (!log?.skaters) return null;
    const m = {};
    const rows = log.skaters.filter((r) => r.team === side.team);
    for (const r of rows) { if (r.id != null) m[`id:${r.id}`] = r; m[`nm:${String(r.name).toLowerCase()}`] = r; }
    return { m, bySurname: surnameMatcher(rows) };
  }, [log, side.team]);
  const actualFor = (p) => (actual ? actual.m[`id:${p.id}`] || actual.m[`nm:${String(p.name).toLowerCase()}`] || (p.id == null ? actual.bySurname(p.name) : null) || null : null);
  // The skaters in the plays strip, ringed on the ice: the best plays on the toggle's market, else the model's plays.
  const picked = useMemo(() => {
    const strip = side.best ? bestGroups(side.best, metric).flatMap(([, list]) => list) : [...(side.plays?.shots || []), ...(side.plays?.goals || [])];
    return new Set(strip.map((pl) => (pl.id != null ? `id:${pl.id}` : `nm:${String(pl.name).toLowerCase()}`)));
  }, [side.best, side.plays, metric]);
  const isPicked = (p) => picked.has(`id:${p.id}`) || picked.has(`nm:${String(p.name).toLowerCase()}`);
  const score = log?.score ? (side.venue === 'H' ? [log.score.home, log.score.away] : [log.score.away, log.score.home]) : null;
  // The venue window = where the opponent actually plays tonight (its home table when we're away), marked with a dot;
  // the picker opens on the metric's window when the stored tables carry it: the last ten games under Shots (Vincent,
  // 2026-10-31: "make sure that last 10 is the default when loading the matchup view"), the last 15 under Goals
  // (Vincent, 2026-11-25: "If I select goals, L15 should be selected automatically"), the last ten, then the venue.
  const defaultView = side.venue === 'A' ? 'home' : 'away';
  const hasWin = (k) => ZONES.some((z) => side.defense?.[z]?.windows?.[k]);
  const [view, setView] = useState(null);
  // The filter's window (`windowKey`) comes before the metric's; a new one drops the window pressed here.
  const [seenWindow, setSeenWindow] = useState(windowKey);
  if (seenWindow !== windowKey) { setSeenWindow(windowKey); setView(null); }
  const v = view || (windowKey && hasWin(windowKey) ? windowKey : null) || (metric === 'g' && hasWin('l15') ? 'l15' : hasWin('l10') ? 'l10' : defaultView);
  // What tints the ice: the PropFinder table above (its selected tab, which the rink then owns;
  // the metric's tab by default, L10 under Shots and L15 under Goals, `defaultDefenseTab`) when the opponent has one, else our
  // stored games (the window toggle). On the opponents with 10+ games this season's table was the best tint
  // by deviance (docs/shots-goals-predictors.md section 10, refreshed 2026-10-27); the tint is colour only.
  const [tint, setTint] = useState('propfinder');
  // The PropFinder tab: owned here, or by the panel (`pfKey` / `onPfKey`) so the defense card under the rink reads the same tab.
  const [ownKey, setOwnKey] = useState(null);
  // Switching Shots / Goals puts both pickers back on that metric's window (L10 / L15), whatever was pressed before.
  const [seenMetric, setSeenMetric] = useState(metric);
  if (seenMetric !== metric) { setSeenMetric(metric); setView(null); setOwnKey(null); }
  const pfKey = controlledKey === undefined ? ownKey : controlledKey;
  const setPfKey = (k) => { setOwnKey(k); onPfKey?.(k); };
  const pfTabs = side.propfinder?.tabs || [];
  const pfTab = pfTabs.find((t) => t.key === pfKey) || defaultDefenseTab(pfTabs, metric);
  const fromPf = tint === 'propfinder' && !!pfTab;
  const defAt = (pos) => (fromPf ? defenseBandFromTab(pfTab, pos) : side.defense?.[pos]?.windows?.[v] ?? (v === defaultView ? side.defense?.[pos] : null) ?? null);
  const win = fromPf ? { key: pfTab.key, label: pfTab.label } : { key: v, label: WINDOWS.find(([k]) => k === v)?.[1] || v };
  const windowText = fromPf ? `over ${defenseTabText(pfTab)} (PropFinder)` : WINDOW_TEXT[v];
  const tones = Object.fromEntries(ZONES.map((z) => [z, posFilter && posFilter !== z ? 'none' : bandTone(defAt(z), metric, teamCount)]));
  const metricWord = metric === 'g' ? 'scoring chances (ISCF)' : 'shots (Shots, ICF and IFF ranks, 2 : 1 : 1)';
  const clipId = `rink-${side.team}-${side.opp}`;
  const open = usePlayerCard();
  const openGoalie = useGoalieCard();
  return (
    <section className="nhlx-rk-card" aria-label={`${side.team} lineup on the rink`} title={`${numSrc} Ice tinted by the ${metricWord} ${side.opp} allows ${windowText} to each position (rank 1 = most permissive) · ${sourceText(side)}`}>
      {side.best ? <BestPlays side={side} metric={metric} actualFor={actual ? actualFor : null} /> : <ModelPlays side={side} actualFor={actual ? actualFor : null} />}
      <div className="nhlx-rk-head">
        <TeamLink abbr={side.team} logo={28} />
        <div>
          <b><TeamLink abbr={side.team} {...restMark(side.team, side.b2b, side.oppB2b, side.roadGame)}>{side.team}</TeamLink> <B2bBadge team={side.team} b2b={side.b2b} venue={side.venue} /> <TeamForm form={side.form} team={side.team} /> <small>{side.venue === 'H' ? 'home' : 'away'}{score ? ` · final ${score[0]}–${score[1]} vs ${side.opp} · chips show the game's shots, goals, assists` : ' · attacking upwards'}</small></b>
          {/* The chips' source stays in the title attribute: the head shows the team, where the lines came from and the softest line. */}
          <LineupSource read={lineup} />
          <SoftestLine side={side} metric={metric} />
          <GoalieAlert g={side.oppGoalie} opp={side.opp} />
          {side.sourceMeta?.reportedOut?.length ? <small className="nhlx-rk-line" title={`${side.sourceMeta.reportedOut.map((r) => `${r.name}: ${r.status}${r.detail ? `, ${r.detail}` : ''}, reported ${et(r.reportedAt)}`).join(' · ')}. PropFinder's injury report is newer than these lines, so the spot stays open until a newer lineup fills it.`}>Reported out since these lines: {removedText(side.sourceMeta.reportedOut)}</small> : null}
          {dressedText(side) ? <small className="nhlx-rk-line" title="NHL.com's projected lineup or the beat writers' lines list a two-forward line: the third spot rotates through the game, so no skater sits in it on the ice">{dressedText(side)}</small> : null}
        </div>
      </div>
      {side.propfinder ? <PropfinderDefense abbr={side.opp} data={side.propfinder} posFilter={posFilter} tabKey={pfTab?.key ?? null} onTabChange={setPfKey} drivesRink={fromPf} /> : null}
      <div className="nhlx-rk-toggle">
        <small>Tint by</small>
        <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="Shots or goals tint the rink">
          {[['sog', 'Shots'], ['g', 'Goals']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={metric === k} className={`nhlx-tab${metric === k ? ' is-active' : ''}`} onClick={() => onMetric?.(k)} title={k === 'sog' ? `Ice by the shots ${side.opp} allows to each position: its Shots, ICF and IFF ranks weighted 2 : 1 : 1; h2h marks the shooters who fire at ${side.opp}` : `Ice by the scoring chances (ISCF) ${side.opp} allows to each position, the read that predicts goals; h2h marks the scorers who score on ${side.opp}`}>{l}</button>
          ))}
        </div>
        <small>from</small>
        <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="What tints the rink">
          <button type="button" role="tab" aria-selected={!fromPf} className={`nhlx-tab${!fromPf ? ' is-active' : ''}`} onClick={() => setTint('rink')} title="Our stored box scores, by the window on the right">Rink</button>
          <button type="button" role="tab" aria-selected={fromPf} disabled={!pfTab} className={`nhlx-tab${fromPf ? ' is-active' : ''}`} onClick={() => setTint('propfinder')} title={pfTab ? 'PropFinder\'s table above: its selected tab tints the rink' : 'No PropFinder table for this opponent'}>PropFinder</button>
        </div>
        {fromPf ? (
          <small className="nhlx-rk-toggle-note" title={ICF_NOTE_TITLE}>{side.opp} allows over {defenseTabText(pfTab)} · {icfNote(win)}</small>
        ) : (
          <>
            <small>{side.opp} allows</small>
            <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label={`Window of ${side.opp}'s defense`}>
              {WINDOWS.map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={v === k} className={`nhlx-tab${v === k ? ' is-active' : ''}`} onClick={() => setView(k)} title={k === defaultView ? `Tonight's venue for ${side.opp}` : WINDOW_TITLE[k]}>
                  {l}{k === defaultView ? <i aria-label="tonight's venue">•</i> : null}
                </button>
              ))}
            </div>
            <small className="nhlx-rk-toggle-note" title={ICF_NOTE_TITLE}>{icfNote(win)}</small>
          </>
        )}
      </div>
      <div className={`nhlx-rk${posFilter ? ` is-filter-${posFilter.toLowerCase()}` : ''}`}>
        <RinkMarkings clipId={clipId} tones={tones} />
        {F_POS.map((z) => <BandLabel key={z} pos={z} d={defAt(z)} fg={side.defense?.[z]?.firstGoal || null} opp={side.opp} view={v} windowText={windowText} teamCount={teamCount} x={F_X[z]} y={6} metric={metric} />)}
        <BandLabel pos="D" d={defAt('D')} fg={side.defense?.D?.firstGoal || null} opp={side.opp} view={v} windowText={windowText} teamCount={teamCount} x={50} y={100} metric={metric} />
        {F_Y.map((y, i) => <div key={`l${i}`} className="nhlx-rk-tag" style={{ top: `${pct(y - 8.3)}%` }}>Line {i + 1}</div>)}
        {D_Y.map((y, i) => <div key={`d${i}`} className="nhlx-rk-tag" style={{ top: `${pct(y - 8.3)}%` }}>Pair {i + 1}</div>)}
        <RinkGoalie g={side.oppGoalie} opp={side.opp} team={side.team} onOpen={openGoalie} />
        {placed.map(({ p, x, y }) => <Chip key={`${p.team}-${p.name}`} p={p} x={x} y={y} minGp={minGp} played={!!actual} actual={actualFor(p)} metric={metric} picked={isPicked(p)} lines={side.lines?.[metric] || null} span={side.linesSpan || null} win={win} />)}
      </div>
      {extras.length > 0 && (
        <p className="nhlx-rk-extras nhlx-auto-meta">
          <b>Also on the roster:</b>{' '}
          {extras.map((p, i) => (
            <span key={`${p.team}-${p.name}`}>
              {i ? ', ' : ''}
              <button type="button" className={`nhlx-rk-extra${p.id ? '' : ' is-static'}`} onClick={() => p.id && open({ id: p.id, opp: p.opp, venue: p.venue, pos: p.pos, line: p.line })}>{p.name}</button> {p.pos}{p.projSog != null && (p.gp || 0) >= minGp ? ` ${num(p.projSog)} SOG` : ''}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
