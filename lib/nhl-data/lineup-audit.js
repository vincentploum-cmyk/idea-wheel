// Which stored games still owe a post-game lineup read? Every stored box score is graded against
// the position snapshot it was stamped from: per team, where its positions came from (a tweet
// from the warm-up window or the game itself: the writers' final word; an earlier tweet; NHL.com's
// projected lineup; PropFinder's depth chart or the roster; or no snapshot at all), how many of its
// skaters carry a lineup slot, and what a re-stamp would change now (stored rows behind the
// snapshot). Descriptive only: `GET /api/nhl/data/lineups/audit?from&to` reads it, the post-game
// hop of nhl-lineups.yml (or its `backfill_from` input for past dates) does the updating.
import { fitTeamSlots, linesAsPlayed } from './slot-fit';
import { VERDICT, lineupVerdict } from './lineup-read';

export { VERDICT };
/** The verdicts a post-game read could still improve on. */
export const OWED = new Set([VERDICT.early, VERDICT.preview, VERDICT.dailyfaceoff, VERDICT.none, VERDICT.missing]);

/**
 * One stored game (`data/games/<date>.json` entry) against the date's position snapshot:
 * { id, date, away, home, startTimeUTC, teams: { ABBR: { source, verdict, tweetMinutes (the tweet's
 * time from puck drop, negative before it), handle, carried, skaters, fromLineup, withLine, noLine, fixes, pendingRestamp } } }.
 * `noLine` counts the dressed skaters stored without a line slot, `fixes` the slots the box score settled by kind
 * (`slotFix`, slot-fit.js); `prev` is each team's previous game (`prevSlotsFromRows`), as the re-stamp reads it.
 */
export function auditGame(game, snapshot, prev = null) {
  const snap = snapshot?.games?.[game.id] || null;
  const startIso = snap?.startTimeUTC || game.startTimeUTC || null;
  const teams = {};
  for (const abbr of [game.away?.abbrev, game.home?.abbrev]) {
    if (!abbr) continue;
    const t = snap?.teams?.[abbr] || null;
    const skaters = (game.skaters || []).filter((s) => s.team === abbr);
    let pending = 0;
    // The same rule as applyPositions: the read settled against who dressed (fitTeamSlots).
    const fit = t?.players ? linesAsPlayed(fitTeamSlots(skaters, t.players, prev?.[abbr] || null), skaters, game.ev, game.id) : new Map();
    const fixes = {};
    for (const s of skaters) {
      const slot = fit.get(s);
      const pos = slot ? slot.pos : (s.boxPos ?? s.pos);
      const line = slot ? slot.line : null;
      const src = slot ? 'lineup' : 'box';
      if (pos !== s.pos || (line ?? null) !== (s.line ?? null) || (slot?.listed ?? null) !== (s.listed ?? null) || src !== (s.posSource || 'box') || (slot?.fix || null) !== (s.slotFix || null)) pending += 1;
      if (s.slotFix) fixes[s.slotFix] = (fixes[s.slotFix] || 0) + 1;
    }
    // The rink's pill reads the same rule (`lineupVerdict`): the writers' final word, an earlier tweet, the preview, or a guess.
    const { verdict, tweetMinutes: minutes } = lineupVerdict(t, startIso);
    teams[abbr] = {
      source: t?.source || null, verdict, tweetMinutes: minutes, handle: t?.meta?.handle || null, tweetDate: t?.meta?.gdtDate || null,
      carried: t?.carried?.count || 0, skaters: skaters.length, fromLineup: skaters.filter((s) => s.posSource === 'lineup').length,
      withLine: skaters.filter((s) => s.line != null).length, noLine: skaters.filter((s) => s.line == null).length, fixes, pendingRestamp: pending,
    };
  }
  return { id: game.id, date: game.date, away: game.away?.abbrev || null, home: game.home?.abbrev || null, startTimeUTC: startIso, teams };
}

/** Every stored game of a date: the audits and a summary ({ games, sides, byVerdict, owed, pendingRestamp, skaters, fromLineup }). */
export function auditDate(date, gamesFile, snapshot, prev = null) {
  const games = (gamesFile?.games || []).map((g) => auditGame(g, snapshot, prev));
  const summary = { date, games: games.length, sides: 0, byVerdict: {}, owed: 0, pendingRestamp: 0, skaters: 0, fromLineup: 0, noLine: 0 };
  for (const g of games) {
    for (const t of Object.values(g.teams)) {
      summary.sides += 1;
      summary.byVerdict[t.verdict] = (summary.byVerdict[t.verdict] || 0) + 1;
      if (OWED.has(t.verdict)) summary.owed += 1;
      summary.pendingRestamp += t.pendingRestamp;
      summary.skaters += t.skaters;
      summary.fromLineup += t.fromLineup;
      summary.noLine += t.noLine;
    }
  }
  return { date, games, summary };
}

/** The sides across dates that a post-game read could still improve, oldest first. */
export function owedSides(dates) {
  const out = [];
  for (const d of dates || []) {
    for (const g of d.games || []) {
      for (const [abbr, t] of Object.entries(g.teams || {})) {
        if (OWED.has(t.verdict) || t.pendingRestamp) out.push({ date: d.date, gameId: g.id, game: `${g.away}@${g.home}`, team: abbr, verdict: t.verdict, source: t.source, tweetMinutes: t.tweetMinutes, pendingRestamp: t.pendingRestamp, fromLineup: t.fromLineup, skaters: t.skaters });
      }
    }
  }
  return out;
}
