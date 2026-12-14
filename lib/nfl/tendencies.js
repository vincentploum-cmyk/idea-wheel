// Team Tendencies' lean on the NFL's yards / volume lines (Vincent, 2026-12-13: "Then we are not using all propfinder
// data", then "The season is almost done and you are telling me to wait"; docs/audits/2026-12-13-nfl-propfinder-pages.md).
// PropFinder's Team Tendencies page (`tendencies`, kept by the pull since 2026-11-15) ranks each offense's pass rate over
// expected and each defense's EPA allowed a pass and a rush. Graded on weeks 11–14 at the props lists' own lines, the lean
// below improved on the books' price for receiving, rushing and passing on both halves of the weeks with the same sign; the
// lines it leans hard on (≥ LEAN.strong) landed 61% against a vigged 56% (326 props, mostly unders: 74% of 132).
// The read: the books' no-vig chance of the side, shifted by LEAN.c × the lean on its log-odds (fitted on all four weeks).
// Pure: the digest (lib/nfl/matchups.js digestPages) carries the ranks, the board builds the rows (lib/nfl/picks.js), the
// store logs them before each kickoff and grades the log (lib/nfl/store.js logLeans / leansReport).
import { impliedProb } from './odds';
import { realPair } from '../picks/prices';

export const LEAN = {
  c: 0.285,          // the lean's weight on the no-vig chance's log-odds (weeks 11–14, receiving + rushing + passing pooled)
  strong: 0.75,      // the lean a line needs to be listed (the graded band: 61% landed against 56%)
  fair: [0.2, 0.8],  // no-vig chances outside this band are left out (the graded props sat 0.3–0.7)
  minBooks: 2,       // a line priced by one book has no no-vig consensus
};
// The passing game's markets read the offense's pass rate and the defense's EPA a pass; the run game's the mirror.
export const LEAN_MARKETS = { rec_yds: 'pass', receptions: 'pass', pass_yds: 'pass', pass_att: 'pass', pass_cmp: 'pass', pass_td: 'pass', rush_yds: 'rush', rush_att: 'rush' };
// What the graded weeks said, printed with the list (the audit's tables).
export const LEAN_RECORD = {
  weeks: '11–14', props: 326, landed: 0.613, price: 0.559,
  unders: { props: 132, landed: 0.742 }, overs: { props: 194, landed: 0.526 },
};

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const r3 = (v) => (v == null ? null : Math.round(v * 1000) / 1000);
const lg = (p) => Math.log(p / (1 - p));
const sg = (z) => 1 / (1 + Math.exp(-z));

/** The Team Tendencies page → { ABBR: { proeRank, paceRank, defPassRank, defRushRank } } (rank 1: the most pass-happy offense, the stingiest defense). */
export function tendTeams(page) {
  const out = {};
  for (const t of page?.teams || []) {
    if (!t?.teamCode) continue;
    out[t.teamCode] = { proeRank: num(t.proeRank), paceRank: num(t.neutralPaceRank), defPassRank: num(t.defEpaPassRank), defRushRank: num(t.defEpaRushRank) };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The lean for the over of a market: + the over, − the under; null without both teams' ranks or for a market it does not
 * read. Passing: (16.5 − his offense's PROE rank) / 16 + (the defense's EPA-a-pass rank − 16.5) / 16. Rushing: the PROE term
 * reversed (a run-first offense) + the defense's EPA-a-rush rank. Each term runs −1 … +1 over the league's 32.
 */
export function leanOf(teams, { market, team, opp }) {
  const kind = LEAN_MARKETS[market];
  const o = teams?.[team]; const d = teams?.[opp];
  if (!kind || !o || !d) return null;
  if (kind === 'pass') return o.proeRank == null || d.defPassRank == null ? null : r3((16.5 - o.proeRank) / 16 + (d.defPassRank - 16.5) / 16);
  return o.proeRank == null || d.defRushRank == null ? null : r3((o.proeRank - 16.5) / 16 + (d.defRushRank - 16.5) / 16);
}

/** The lean's read of a side: the no-vig chance with the lean on its log-odds. */
export const leanRead = (fair, lean, c = LEAN.c) => (fair > 0 && fair < 1 && lean != null ? r3(sg(lg(fair) + c * lean)) : null);

/**
 * The listed lines for the board: every main line of a lean market whose lean reaches LEAN.strong toward the over,
 * priced at the best book. A lean toward the under is not listed (Vincent, 2026-12-14: "I will never bet unders... so skip
 * them"; logged before kickoff through week 14 the unders had landed 42% at −20% a unit, the overs 50% at −5%). players: the pull's (`pf.data.players`: key, name, team, pos, props [{ market,
 * line, odds, underOdds, book, underBook, books, fair, isMain }]); games: the board's ({ id, date, final, sides: { ABBR:
 * { opp, players [{ key, out }] } } }); teams: tendTeams. Sorted by the edge over the best price, largest first.
 */
export function leanRows({ players = [], games = [], teams = null } = {}) {
  if (!teams) return [];
  const sideOf = {};
  const out = new Set();
  for (const g of games) {
    if (g.final) continue;
    for (const [abbr, s] of Object.entries(g.sides || {})) {
      sideOf[abbr] = { game: String(g.id), start: g.date || null, opp: s.opp || null, home: g.home === abbr };
      for (const p of s.players || []) if (p.out) out.add(p.key);
    }
  }
  const rows = [];
  for (const pl of players) {
    const at = sideOf[pl.team];
    if (!at?.opp || out.has(pl.key)) continue;
    for (const pr of pl.props || []) {
      if (!LEAN_MARKETS[pr.market] || pr.isMain === false) continue;
      const lean = leanOf(teams, { market: pr.market, team: pl.team, opp: at.opp });
      if (lean == null || Math.abs(lean) < LEAN.strong) continue;
      const over = lean > 0;
      if (!over) continue;
      // A quote that is no price (lib/picks/prices.js) is none, and the no-vig chance read off it with it.
      const clean = realPair(num(pr.odds), num(pr.underOdds));
      if (clean.dropped) continue;
      const odds = over ? clean.odds : clean.underOdds;
      const fairOver = num(pr.fair);
      if (odds == null || fairOver == null || (num(pr.books) ?? 0) < LEAN.minBooks) continue;
      const fair = over ? fairOver : 1 - fairOver;
      if (fair < LEAN.fair[0] || fair > LEAN.fair[1]) continue;
      const read = leanRead(fair, Math.abs(lean));
      const implied = r3(impliedProb(odds));
      rows.push({
        id: `${pl.key}|${pr.market}|${pr.line}|${over ? 'over' : 'under'}`, game: at.game, start: at.start, team: pl.team, opp: at.opp, home: at.home,
        key: pl.key, player: pl.name, pos: pl.pos || null, market: pr.market, side: over ? 'over' : 'under', line: num(pr.line),
        odds, book: (over ? pr.book : pr.underBook || pr.book) || null, books: num(pr.books), fair: r3(fair), read, implied,
        edge: read != null && implied != null ? r3(read - implied) : null, lean: r3(Math.abs(lean)),
      });
    }
  }
  return rows.sort((a, b) => (b.edge ?? -1) - (a.edge ?? -1) || b.lean - a.lean);
}

/** A logged row against his figure: 1 / 0, or null (a push, no figure, did not play). */
export function leanHit(row, actual) {
  if (actual == null || row?.line == null || actual === row.line) return null;
  return row.side === 'under' ? (actual < row.line ? 1 : 0) : (actual > row.line ? 1 : 0);
}

const payout = (odds) => (odds > 0 ? odds / 100 : 100 / -odds);

/** Graded rows ({ ...row, hit }) → { n, hits, landed, read, implied, fair, ret (a unit a line at its price), overs, unders, byKind }. */
export function leanSummary(graded) {
  const sum = (list) => {
    const ok = list.filter((r) => r.hit === 0 || r.hit === 1);
    if (!ok.length) return { n: 0, hits: 0, landed: null, read: null, implied: null, fair: null, ret: null };
    const m = (f) => r3(ok.reduce((s, r) => s + f(r), 0) / ok.length);
    return { n: ok.length, hits: ok.reduce((s, r) => s + r.hit, 0), landed: m((r) => r.hit), read: m((r) => r.read ?? 0), implied: m((r) => r.implied ?? 0), fair: m((r) => r.fair ?? 0), ret: m((r) => (r.hit ? payout(r.odds) : -1)) };
  };
  return {
    ...sum(graded),
    overs: sum(graded.filter((r) => r.side === 'over')),
    unders: sum(graded.filter((r) => r.side === 'under')),
    byKind: { pass: sum(graded.filter((r) => LEAN_MARKETS[r.market] === 'pass')), rush: sum(graded.filter((r) => LEAN_MARKETS[r.market] === 'rush')) },
  };
}

/**
 * The pre-game log merged with the board's rows: a game takes the newest rows until its kickoff and is never written
 * after (a game first read after its kickoff stays out). { log, logged, frozen, late }.
 */
export function mergeLeanLog(prev, { rows = [], games = [], pullAt = null, now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  const log = { version: 1, updatedAt: at, games: { ...(prev?.version === 1 ? prev.games || {} : {}) } };
  let logged = 0; let frozen = 0; let late = 0;
  for (const g of games) {
    const id = String(g.id);
    const started = g.final || (g.date && Date.parse(g.date) <= now);
    if (started) { if (log.games[id]) frozen++; else late++; continue; }
    const mine = rows.filter((r) => r.game === id);
    if (!mine.length) continue;
    log.games[id] = { at, pullAt, start: g.date || null, away: g.away, home: g.home, rows: mine };
    logged++;
  }
  return { log, logged, frozen, late };
}
