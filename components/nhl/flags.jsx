'use client';

import { SOFT_TOP, topSpot, topSpotText } from '@/lib/nhl-data/picks-pure';
import { tagBadges } from '@/lib/nhl-data/tags-pure';

// The flags beside a name on Best bets and Matchups: a flame (hot) and a rink (the opponent in the
// soft third at his position). No snowflake on a cold streak since 2026-12-31 (Vincent: it moves no projection); `cold` is
// drawn by the NBA and NFL boards alone. 16-unit glyphs drawn in the current colour.
export const ICON = {
  hot: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5c.6 2.2 2.6 3.3 3.6 5.2A4.6 4.6 0 0 1 8 14.5a4.6 4.6 0 0 1-4.3-6.3c.4-1 1.1-1.7 1.6-2.6.2 1 .7 1.7 1.4 2.1C6.6 5.5 6.9 3.4 8 1.5Z" fill="currentColor" /></svg>,
  cold: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v14M1.9 4.5l12.2 7M1.9 11.5l12.2-7M8 1 6 3M8 1l2 2M8 15l-2-2M8 15l2-2M1.9 4.5l2.7.7M1.9 4.5l.7-2.7M14.1 11.5l-2.7-.7M14.1 11.5l-.7 2.7M1.9 11.5l.7 2.7M1.9 11.5l2.7-.7M14.1 4.5l-.7-2.7M14.1 4.5l-2.7.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none" /></svg>,
  soft: <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="3" width="14" height="10" rx="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 3v10" stroke="currentColor" strokeWidth="1.2" /><circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>,
};

/**
 * The flags for a skater `c` ({ heat, spot, oppPos, opp, pos }) on `stat` ('sog' | 'g'): his form going
 * in (`heat`, formOf in picks-pure.js; colour only — the study found a streak adds nothing once the
 * rate is in, so no number moves) and the soft spot: `spot` (PropFinder's table above the rink on
 * Matchups, on the tab it opens on — `spotFromTab` in propfinder-csv.js — so the flag and the ice
 * agree), the study's per-skater table (`oppPos`) standing in for a team without one, named in the title.
 */
export function flagsFor(c, stat, { form = false } = {}) {
  const f = c?.heat; const s = c?.spot; const o = s || c?.oppPos; const out = [];
  // `form`: the rink chips also take the flame from the Shot form / Goal form tag (`form` on a slate skater, formTag in
  // profile.js), the "Hot shots" / "Hot goals" chip of the Matchups table and the player card (Vincent, 2026-12-06:
  // "if the shot form is hot, a flame should appear in the rink for that player. Same for goals").
  const tag = form ? formHot(c?.form, stat) : null;
  const hotS = !!f?.hotS; const hotG = !!f?.hotG;
  if (stat === 'sog') {
    const rate = hotS ? `${f.sogL5} shots a game over his last ${f.games}, ${Math.round((f.sogRatio - 1) * 100)}% over his norm` : null;
    if (tag || hotS) out.push({ kind: 'hot', title: `Hot: ${[tag, rate].filter(Boolean).join('; and ')} (colour only; the number already carries his rate and minutes)` });
  } else {
    const run = hotG ? `${f.gL5} goal${f.gL5 === 1 ? '' : 's'} in his last ${f.games} games` : null;
    if (tag || hotG) out.push({ kind: 'hot', title: `Hot: ${[tag, run].filter(Boolean).join('; and ')} (colour only; the study found no carry-over from a streak)` });
  }
  if (o && (stat === 'sog' ? o.softSog : o.softG)) {
    const v = stat === 'sog' ? o.sog : o.g; const rank = stat === 'sog' ? o.rankSog : o.rankG; const word = stat === 'sog' ? 'shots' : 'goals';
    const read = s && stat === 'sog' && s.rankShots != null
      ? `${c.opp}'s shots read at ${c.pos} over ${s.tab.text} is #${s.rankShots} of ${o.teams} (the soft third): ${s.shotsParts}, weighted; ${Number(v).toFixed(2)} shots a game · PropFinder’s table above the rink on Matchups, its ${s.tab.label} tab`
      : s && stat === 'g' && s.rankChances != null
      ? `${c.opp} gives up the #${s.rankChances} most scoring chances (ISCF) of ${o.teams} to ${c.pos} over ${(s.tabG || s.tab).text} (the soft third), the read that predicts goals; ${Number(v).toFixed(2)} goals a game (#${s.rankG}) · PropFinder’s table above the rink on Matchups, its ${(s.tabG || s.tab).label} tab`
      : s
      ? `${c.opp} allows ${Number(v).toFixed(2)} ${word} a game to ${c.pos} over ${(stat === 'g' ? s.tabG || s.tab : s.tab).text}, #${rank} of ${o.teams} (the soft third) · PropFinder’s table above the rink on Matchups, its ${(stat === 'g' ? s.tabG || s.tab : s.tab).label} tab`
      : `${c.opp} allows ${Number(v).toFixed(stat === 'sog' ? 2 : 3)} ${word} per ${c.pos} a game, #${rank} of ${o.teams} (the soft third) · the stored box scores, this season blended into last season’s, per skater at the position: no PropFinder table for ${c.opp}`;
    out.push({ kind: 'soft', title: `Soft spot: ${read}` });
  }
  return out;
}

/** The Shot form / Goal form tag's Hot in words for a flame's hover (`form` = formTag's { shots, goals, s3, s4, g1 }), else null. */
function formHot(form, stat) {
  const pc = (v) => `${Math.round((Number(v) || 0) * 100)}%`;
  if (stat === 'sog') return form?.shots === 'Hot' ? `shot form (3+ shots in ${pc(form.s3)} and 4+ in ${pc(form.s4)} of his last five games)` : null;
  return form?.goals === 'Hot' ? `goal form (a goal in ${pc(form.g1)} of his last five games)` : null;
}

/**
 * The flags as inline icons, or null when there are none. `soft: false` leaves the rink out (the ice is already tinted
 * under a chip); `form` also lights the flame on the Shot form / Goal form tag (the rink chips).
 */
export function Flags({ c, stat, className = '', soft = true, form = false }) {
  const flags = flagsFor(c, stat, { form }).filter((f) => soft || f.kind !== 'soft');
  if (!flags.length) return null;
  return <span className={`nhlx-pk-flags${className ? ` ${className}` : ''}`}>{flags.map((f) => <i key={f.kind} className={`nhlx-pk-flag is-${f.kind}`} title={f.title} aria-label={f.title}>{ICON[f.kind]}</i>)}</span>;
}

/**
 * The rinks' top-spot badge: "RW #3", green, when the opponent ranks in the top SOFT_TOP at his position for `stat` on
 * PropFinder's table above the rink, the tab it opens on (`topSpot` in picks-pure.js), the read in words on the hover.
 * Vincent, 2026-11-10, first as the hot-streak flame ("mark the players in the rinks with the same flame"); on
 * 2026-11-12 its own badge, since one flame for two reads could not be told apart on a phone ("Sure").
 */
export function TopSpotBadge({ c, stat }) {
  const t = topSpot(c, stat);
  if (!t) return null;
  const title = `Top-${SOFT_TOP} soft spot: ${topSpotText(c, stat)} (colour only; the board’s number already reads the opponent)`;
  return <i className="nhlx-rk-slot is-soft nhlx-rk-top" title={title} aria-label={title}>{c.pos} #{t.rank}</i>;
}

/**
 * The model's point badge on a rink chip: "1P 55%", rink blue, when the run's row passes the model's on-fire rule
 * (`isOnFire` in model-core.js: 1+ point at 50% or better, 2.0+ iSCF/G this season, 16+ minutes), the figure his
 * 1+ point chance tonight. Until 2026-11-27 a 🔥, which read as a hot streak beside the form flame
 * (Vincent, of a cold Rantanen wearing it: "how can there be a flame for this player?"). `m` = the chip's model object.
 */
export function PointBadge({ m }) {
  if (!m?.fire) return null;
  const pc = m.p1p != null ? Math.round(m.p1p * 100) : null;
  const title = `The model's points flag: 1+ point ${pc != null ? `at ${pc}%` : 'at 50% or better'} tonight, with 2.0+ scoring chances a game this season and 16+ minutes. About points only, not his form, shots or goals`;
  return <i className="nhlx-rk-slot is-info nhlx-rk-pt" title={title} aria-label={title}>1P{pc != null ? ` ${pc}%` : ''}</i>;
}

/**
 * The back-to-back badge beside a team's name (Vincent, 2026-11-23: "Can we add a b2b badge next to the team name for
 * nhl?"): "B2B" when the team played last night (the slate side's `b2b`, goalies-pure.js playedLastNight). The hover says
 * what it is worth: its own skaters shoot about 2.6% less (the study λ's SHOTS_FIT.b2b); on the road, the skaters facing it
 * shoot about 3.7% more (docs/audits/2026-11-23-nhl-tired-defense.md; at home nothing steady). `venue` 'H' | 'A'.
 */
export function B2bBadge({ team, b2b, venue = null }) {
  if (!b2b) return null;
  const title = `${team} played last night: the 2nd game of a back-to-back. Its skaters shoot about 2.6% less${venue === 'A' ? '; on the road, so the skaters facing it shoot about 3.7% more (2024-25 to now)' : venue === 'H' ? '; at home, which has not moved the shots it gives up' : ''}. The backup goalie often starts.`;
  return <i className="nhlx-rk-slot is-mid nhlx-b2b" title={title} aria-label={title}>B2B</i>;
}

/**
 * The team's name by the schedule (Vincent, 2027-01-02: "Can we mark the team name in red or in green based on this"): red
 * on the 2nd night of a back-to-back, green for a rested team facing one, plain when both or neither played last night.
 * Over 641 games of 2026-27 to Dec 30, both teams' strength taken out, a tired team scored about 14% fewer goals, allowed
 * about 9% more and gave up about 5% more shots; with both tired it evened out. Amber (Vincent, 2027-01-02: "Mark a 5th road trip
 * amber") from the LONG_TRIP-th road game of a trip (`roadGame`): in 2025-26 those teams gave up about 6% more shots (89
 * games), this season 28 games say too little. Red stands over amber, amber over green. Props for the TeamLink; no number moves.
 */
export const LONG_TRIP = 5;
export function restMark(team, b2b, oppB2b, roadGame = 0) {
  const tired = !!b2b && !oppB2b;
  const trip = roadGame >= LONG_TRIP ? `road game ${roadGame} of its trip` : '';
  if (trip && !tired) return { className: 'is-trip', title: `${team} plays ${trip}: from the 5th on, teams gave up about 6% more shots last season (too few games this season to say)` };
  if (!!b2b === !!oppB2b) return {};
  return tired
    ? { className: 'is-tired', title: `${team} played last night and its opponent did not: tired teams have scored about 14% fewer goals this season, allowed about 9% more and given up about 5% more shots${trip ? `. It is also ${trip}` : ''}` }
    : { className: 'is-rested', title: `${team} is rested and its opponent played last night: tired teams have allowed about 9% more goals this season and about 5% more shots, and scored about 14% less` };
}

/**
 * The power-play mark beside a team's name (Vincent, 2027-01-02: "Just put a pp symbol next to the teams in case it's strong
 * for 4+ pps"): "PP" on a team with a good chance of four or more tonight (`ppMark` on the slate side, officials-pure.js).
 */
export function PpMark({ mark }) {
  return mark?.strong ? <i className="nhlx-rk-slot is-soft nhlx-b2b" title={mark.title} aria-label={mark.title}>PP</i> : null;
}

/**
 * The watch tags beside a name (Vincent, 2026-12-22): "PP boost" where shots are read, his line
 * and power-play moves (Line up / Line down, PP up / PP down) under both, the read
 * in words on the hover (tagBadges in lib/nhl-data/tags-pure.js). Only New linemates moves a number (x1.10 goals, NEW_MATES).
 */
export function WatchTag({ tags, stat }) {
  return tagBadges(tags, stat).map((t) => <i key={t.text} className={`nhlx-rk-slot ${t.tone} nhlx-watch`} title={t.title} aria-label={t.title}>{t.text}</i>);
}
