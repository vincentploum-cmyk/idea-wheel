// The board, pure and shared by the sports: the slate's games, the cheat sheets' rows,
// PropFinder's logs and lines and the finished games' box scores → the best plays per game
// in the sport's tables, each row with the chance of the hit, its break-even price, the
// book's price and the edge, graded once the game is stored.
//
// The chance is a hit-rate read, not a model: how often the player cleared the line in his
// last 5 / last 10 / the season (PropFinder's logs when the slate was pulled, else the sheet's
// own hit columns), the windows blended (L5 0.3, L10 0.3, season 0.4 by default, the sport's
// cocktail's `hitWeights` otherwise — the NBA's 0.1 / 0.3 / 0.6 —, renormalised over what exists) and shrunk toward the book's implied probability at n / (n + 6) (toward a coin flip
// without a price): early-season rates are mostly noise, and the price already carries the
// market's read. Form (flame / snowflake) and the soft spot (the opponent in the softest third
// at the position for the market's stat) are colour only, as on the NHL board.
//
// PropFinder comes first: once the slate has a PropFinder pull, a table is filled from the plays
// PropFinder backs (its logs or its line); a play only a cheat sheet carries fills in behind
// them, marked `sheetOnly`. A sheet is confirmation: a PropFinder play the sheet also lists is
// marked `confirmed` (and wins a tie on the chance).
//
// PropFinder's injury report, pulled live with the slate, does two things (lib/picks/injuries.js):
// a player out tonight keeps his chip on the court, muted, but his lines stay off the tables and
// the tally (`out` on the play); and his absence names the without-teammate split for the players
// left on the floor: each one's season read (the hit rate behind the chance, the average behind
// the projection and the ladder) moves toward his games without the key teammates out tonight at
// n / (n + 8) on the split's games (`without` on the play and the side's player).
//
// The chances it prints go through the season's calibration when the store hands one in (lib/picks/calibration.js:
// a play's chance per market and side, a rung's per market, each fit applied only once it has beaten the stated chance
// on nights it never saw); the stated figure rides beside it as `raw`, the floors, the order and the edge read the
// printed one. Without a calibration (the scorecard's replay, the NFL) every chance is as stated.
import { impliedProb, fairOdds } from '../nfl/odds';
import { normName } from '../nhl-data/names';
import { ownRate, envFactor, matchupOf, dampOf, upperTail, reachOf, quantile, countTail, countQuantile, highLineFit, probit, shapedSd } from './projection';
import { isOut, healthOf, absentByTeam, applyLineupOuts, withoutOf, teamRows, seasonRows, blendWithout, withoutWeight, shortNames, vacatedLifts, VACATED_SHARE, applyBoxScores } from './injuries';
import { minutesTonight, FACTOR_MAX } from './rotations';
import { flagMode } from '../model-flags';
import { outBoostsOf } from './out-boosts';
import { calibrated, playChance, rungFit, rungAnchor, anchored, appliedOf, marketChance, marketTrust } from './calibration';
import { evOf, matchupScore, gameLeak, passes, failsOf, orderBy, DEFAULTS as VALUE_DEFAULTS, MIN_MINUTES } from './value';
import { realPair, isNoBetBook } from './prices';


/**
 * The book's main line as a centre (the line blend). Without `price`, the line itself. With `price` = { beta, hold }, the line
 * moved by its price: the over's chance (PropFinder's no-vig chance where the books priced both sides, else the over's implied
 * chance less `hold`, clipped to 5–95%) read as a normal quantile with his spread, `beta` of the way
 * (centre = line + beta · z(p) · sd). Fitted on the site's 39 graded nights (2026-12-01, docs/audits/2026-12-01-nba-points-delta.md):
 * beta 0.5, hold 0.04, the stored overs being one pick'em book's.
 */
export function lineCentre(rung, price = null, sd = null) {
  if (!price || !(sd > 0) || rung?.line == null) return rung?.line ?? null;
  const implied = rung.odds == null ? null : rung.odds < 0 ? -rung.odds / (-rung.odds + 100) : 100 / (rung.odds + 100);
  const p0 = typeof rung.noVig === 'number' ? rung.noVig : implied == null ? null : implied - (price.hold || 0);
  if (p0 == null) return rung.line;
  const p = Math.max(0.05, Math.min(0.95, p0));
  return Math.round((rung.line + (price.beta ?? 0) * probit(p) * sd) * 10) / 10;
}
export { upperTail };

export const WEIGHTS = { l5: 0.3, l10: 0.3, season: 0.4 };
export const SHRINK_K = 6;
export const TABLE_SIZE = 4;
export const TABLE_MIN = 3;
/** The plays a side's strip carries (the best plays above the court): one a player, this many at most. */
export const PICKS_MAX = 4;
/** A best bet needs an edge over the book's price past this (Vincent, 2026-10-31: "I only want to see profitable bets with an edge"): 0 = any positive edge. */
export const BEST_EDGE_MIN = 0;
/**
 * A play the book prices at this implied probability or steeper (0.8 = -400) is no play: it stays
 * on the player (the card's "His lines tonight", flagged `steep`) and off the tables, the strips,
 * the tally, the notes and the scorecard. 2026-10-29: o4.5 points at -10421 read 100% at the top
 * of the Points table (Vincent: "this is fucking useless").
 */
export const STEEP_IMPLIED = 0.8;

// The without-teammates edge (Vincent, 2026-11-05, on the card's "w/o Banchero + Suggs 60/79 76%": "because books don't
// price it accordingly"): a play whose record in his games without tonight's absent teammates (every logged regular-season
// game of the split, any season) beats the price's implied chance by `gap` or more, on `n` games or more, and beats his
// record in the games with them (else it is no edge of the absence's). A flag, not a
// change to the chance: the scorecard grades the flagged plays against their prices to see whether the books miss it.
export const WO_EDGE = { gap: 0.1, n: 15 };
export const FORM = { hot: 0.8, cold: 0.2, minGames: 4 };
// A season's read is this season's games from his first (Vincent, 2026-10-27: this season, never
// last season's); until he has one, last season's games (his last seasonCap) stand in. A sport may
// pass its own `seasonMin`.
export const SEASON_MIN = 1;
// A head-to-head window needs this many meetings before it reads as a figure (one game is a coin).
export const H2H_MIN = 2;

const r3 = (v) => Math.round(v * 1000) / 1000;
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

/** Whether a stat clears a line for a side (over / yes: more than the line; under / no: less). */
export function clears(value, line, side) {
  if (value == null || line == null) return null;
  if (side === 'under' || side === 'no') return value < line;
  return value > line;
}

/**
 * The chance of the hit from the rates at hand: the windows blended, shrunk toward the book's
 * implied probability (or 0.5) at n / (n + 6) on the games behind the read.
 */
export function chanceOf({ rates, n, implied, weights = WEIGHTS }) {
  const parts = [];
  for (const [w, weight] of Object.entries(weights)) if (rates?.[w] != null && weight > 0) parts.push([rates[w], weight]);
  if (rates?.all != null && !parts.length) parts.push([rates.all, 1]);
  if (!parts.length) return null;
  const total = parts.reduce((s, [, w]) => s + w, 0);
  const est = parts.reduce((s, [r, w]) => s + r * w, 0) / total;
  const prior = implied ?? 0.5;
  const games = Math.max(0, Math.min(Number(n) || 0, 17));
  return r3((games * est + SHRINK_K * prior) / (games + SHRINK_K));
}

/** Flame / snowflake for a market: his last five against the line, against his season rate. */
export function formOf(rates) {
  if (!rates || rates.l5 == null || (rates.l5N || 0) < FORM.minGames) return null;
  if (rates.l5 >= FORM.hot && (rates.season == null || rates.l5 > rates.season)) return 'hot';
  if (rates.l5 <= FORM.cold && (rates.season == null || rates.l5 < rates.season)) return 'cold';
  return null;
}

/**
 * Whether a player's newest log is last night's game (the `b2b` flag): its ET night (`day`, kept by the pull since
 * 2026-11-24) the day before the slate. An older pull has only PropFinder's UTC date, where an evening ET game carries the
 * next day: there a log dated the slate itself is last night's game unless it is tonight's (the same opponent). Until
 * 2026-11-24 the flag read the UTC date as ET and fired on the team that played two nights ago (2,438 of 2,652 flags,
 * Oct 21 – Nov 23; docs/audits/2026-11-24-nba-top10.md); a log dated the day before stays ambiguous there and is not read.
 */
export function playedLastNight(log, slateDate, opp = null) {
  if (!log || !slateDate) return false;
  if (log.day) {
    const d = new Date(`${slateDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
    return log.day === d.toISOString().slice(0, 10);
  }
  return String(log.date || '').slice(0, 10) === slateDate && !(opp && log.opp === opp);
}

/** The box-score line of a player in a stored result, by name (and team when both are known). */
export function actualFor(result, c) {
  if (!result?.players) return undefined;
  const key = c.key || normName(c.player);
  const same = result.players.filter((p) => normName(p.name) === key);
  const hit = same.find((p) => !c.team || p.team === c.team) || same[0];
  return hit || null;
}

/**
 * The board for one sport: { markets (makeMarkets), teamName, seasonCap (games a season read
 * is capped at: 17 for the NFL, 82 for the NBA), h2hGames, posLabel (how a position reads in
 * the notes, "QBs"), coverage ({ field, perGame, min }: the share of a game a side's pulled players
 * account for, for the team scale in sidesOf — the NBA's minutes over 240) }.
 */
/** The volume read's shrinkage: his season's percentage moves to his long-run one at attempts / (attempts + VOLUME_K). */
export const VOLUME_K = 40;

/**
 * The cocktail a sport's board reads with: every weight behind the projection and the chance, one
 * place. The defaults are the board as it was (the NFL's); the NBA passes the mix measured on two
 * seasons of box scores (lib/nba/picks.js COCKTAIL, docs/audits/2026-10-28-nba-cocktail.md).
 *   windows       his rate's blend of his windows ({ season, l10, l5, l20 }; null = OWN_WEIGHTS)
 *   hitWeights    the hit-rate windows behind a play's chance and a rung's empirical half
 *   matchupK      PropFinder's table's distance from 1 counts at gp / (gp + matchupK), gp the games behind it (0 = full from
 *                 the first game); the cheat sheet's tile counts in full beside it (projection.js matchupOf)
 *   ladderModel   a rung's chance: this share his distribution's tail, the rest how often he cleared it
 *   empK          the cleared-it half moved toward the tail at n / (n + empK), n his games this season (17 at most; 0 = as read)
 *   spreadA/B     his spread × (1 + spreadA · spreadB / (n + spreadB)): wider in his first games, his own once the season is his
 *   vacatedShare  the share of an out player's production handed to the priced players (lib/picks/injuries.js); 0 = none
 *   factorMax     the minutes factor's ceiling (lib/picks/rotations.js)
 *   volume        false: a made count reads off his made count alone, not his attempts × his percentage (`volumeOf`)
 *   opportunity   { stat: field }: the game-row figure his role reads for a stat (the NBA's usage for points, rebound
 *                 chances, potential assists), at the slate's own conversion (`roleRatesOf` conv); the position's
 *                 rate stands in where the rows lack it
 *   pullOpportunity { stat: K }: the pull's K where his role reads his own opportunity (a combo: on its parts), the
 *                 position's K (`pull`) otherwise — a player's own role earns a stronger pull than his position's
 *   pull          { stat: K }: his rate in his first games this season pulled toward his role — `roleRates[stat][G|F|C]`,
 *                 the league's rate a minute at his position group, blended with the slate's own players' games this
 *                 season at `roleMinutes`, × the minutes behind his rate — his own read counting at n / (n + K)
 *   scope         the games his last 5 / 10 / 20 read (`windowGames`): 'all' = his newest whatever the season,
 *                 last season's playoffs in; 'regular' = the same without playoff games; 'season' = this
 *                 season's regular season alone, last season's standing in only until he has played
 *   reach         the ceiling read (Vincent, 2026-10-31: "look at what a player is capable of and then determine the
 *                 ceiling … he is capable of getting more when the matchup is good"): in a soft matchup the ladder's
 *                 centre moves from his rate × the matchup toward his ceiling — the top quarter of his nights as a
 *                 ratio on tonight's rate (`up`, his last `seasonCap` games) — by reach × where, `where` the opponent's
 *                 rank placed in the league at his spot (1 = the softest, 0 the middle; projection.js reachOf, the cheat
 *                 sheet's tile in full, PropFinder's rank at gp / (gp + reachK)); 0 = the centre as it was
 *   reachDown     the same toward his floor (the bottom quarter of his nights) in a tough matchup; 0 = none
 *   reachK        the games behind PropFinder's table before its rank counts in full for the reach (0 = in full)
 */
/*   recipe        the per-stat recipe (docs/audits/2026-11-03-nba-stat-drivers.md; Vincent, 2026-11-03: "our rules need to be
 *                 slightly different for all categories"); null = the windows above. Set, a stat it names reads:
 *                   rate      { stat: half-life in games } his rate a minute over his regular-season games across the
 *                             seasons, each game's weight halving every that many games (`rate.default` for the rest)
 *                   minutes   the half-life of his minutes over this season's games alone, from his first game; last
 *                             season's average before it (last April's minutes read 2–4 high in October)
 *                   matchup   { stat: { season, l10, posL10, tpa } } elasticities on the opponent's table in all positions
 *                             (`totals.against` over the league, season or last ten, shrunk toward 1 at gp / (gp + K)),
 *                             its last ten at his position, and its three-point attempts allowed; × Π ratio^b. A stat it
 *                             does not name keeps `matchupOf` at his position; a combo reads its parts
 *                   matchupK  K for the season ratios (the last ten's at matchupK / 2)
 *                   out       { stat: b } the teammates out tonight: (1 + their production a game / the team's)^b on every
 *                             active player, in place of the vacated lifts and the minutes factor; the out players who
 *                             played 3 of the team's last 5 games at 20+ minutes count (a new absence: an old one is in his
 *                             own games already); `out.default` for a stat it does not name
 *   withoutSeason true: the w/o split beside a play (the card's w/o tile, the w/o edge) counts this season's games alone
 *   withoutSplit  false: no without-teammate split on the rate or the rungs (the recipe's teammates-out read covers it)
 *                 (the NFL: measured case by case, docs/audits/2026-11-03-nfl-volume.md)
 *   teamCeiling   false: the side's projections are not scaled down to the team's expected total
 *   ceilingFloor  the least the team ceiling scales a side to (0.5 by default)
 *   model         the learned read's trees (lib/nba/model.js; the site passes them as `model` on buildBoard's arguments, the replay here)
 *   modelFeatures true: every player carries his features as `modelFeats` (the replay's --features, the training file)
 *   lineBlend     { market: share, band: [lo, hi], ratio: [lo, hi], by: { market: { band, price } } }: the centre moved that share
 *                 of the way to the book's main line where the over is priced inside the band (American odds; −160 to +130 by
 *                 default); `by` a market's own band and the line read with its price (`lineCentre`)
 *   marketRead    { trust: { market: w, default }, minBooks, edgeMin: { market: e, default } }: a rung the books price both
 *                 ways (its no-vig chance, `noVig`, over `minBooks` books or more) prints the market's chance moved toward the
 *                 board's own by `trust` (calibration.js marketChance; the graded nights' own fit where it holds,
 *                 `marketTrust`), both sides read; a play on that line takes the rung's chance; an edge over the best price
 *                 makes a best bet from `edgeMin` (docs/audits/2026-12-14-nba-beat-the-books.md). null = the book anchor as before
 *   reachBy       { market: weight }: the ceiling read's weight for one market in place of `reach`
 *   ladderModelBy { market: share }: the tail's share of a rung's chance for one market in place of `ladderModel`
 *   rungShape     { market: { below, above } }: the tail's spread × below for a rung under the centre, × above for one at
 *                 or over it (projection.js shapedSd; the shuffle reads the same through the player's `shape`)
 *   ceilingPower  the ceiling's cut to a power (1 by default; the replay's knob: 0.5 = half the cut, docs/audits/2026-11-13-nba-stars.md)
 *   countTail     the markets whose rungs read a count's tail (projection.js countTail: the negative binomial with the
 *                 ladder's centre and spread) in place of the normal's; null = the normal for every market
 *   highLines     { market: { a, b, from, full } }: the rungs from `from` × the centre read σ(a + b · logit), in full from
 *                 `full` × (projection.js highLineFit); null = none
 *   outlierRungs  { market: add }: the outlier mark (double the centre, `add` over it) as a rung on the ladder; null = none
 *   lineup        tonight's starting five (the board's `lineups`, RotoWire's for the NBA) against his starts over his last
 *                 `games` regular-season games with the flag (PropFinder's `starter`): starting tonight from under half of
 *                 them × (1 + up), out of the five from half or more × (1 − down), on every market's environment;
 *                 null = no lineup read (docs/audits/2026-11-07-nba-outliers.md)
 *   experiments   { vacatedMinutesHalf, praFromParts }: the experiments behind lib/model-flags.js, each 'off' | 'shadow' | 'on'
 *                 (the NBA's cocktail reads the flags; none = off). vacatedMinutesHalf: the out players' minutes handed over at
 *                 half, read into the minutes shown and the thin gate only (`minutes.x` on the side player keeps both reads).
 *                 praFromParts: PRA's centre = the final points + rebounds + assists centres, its ladder rebuilt on that centre
 *                 by the same distribution, PRA's own learned / opportunity / line blend steps bypassed (`ranges.pra.x`).
 *                 `shadow` computes the variant beside the published figure, `on` publishes it and keeps the model's beside.
 */
export const COCKTAIL_DEFAULTS = { windows: null, hitWeights: WEIGHTS, matchupK: 0, ladderModel: 0.5, empK: 0, spreadA: 0, spreadB: 5, vacatedShare: VACATED_SHARE, factorMax: FACTOR_MAX, scope: 'all', volume: true, pull: null, pullOpportunity: null, roleRates: null, roleMinutes: 2000, opportunity: null, roleConv: null, reach: 0, reachDown: 0, reachK: 0, recipe: null, withoutSplit: true, teamCeiling: true, countTail: null, lineup: null, lineupOuts: false, ceilingOut: false, idleGate: false, outlierRungs: null, highLines: null };

export function makeBoard({ markets, teamName, seasonCap = 17, h2hGames = 4, ladderMarkets = [], seasonMin = SEASON_MIN, coverage = null, characteristics = null, profile = null, volumeMarkets = {}, cocktail = null, bestMarkets = null, bestBy = 'chance', learned = null }) {
  const { MARKETS, GROUPS, statOf, defenseKey, labelOf } = markets;
  const bestSet = bestMarkets?.length ? new Set(bestMarkets) : null;
  // The smallest edge a market's best bet takes (the cocktail's `edgeMin`, per market; BEST_EDGE_MIN without one).
  const edgeMinOf = (market) => CK.edgeMin?.[market] ?? CK.edgeMin?.default ?? BEST_EDGE_MIN;
  // … and over the best price where the market read printed the chance (its edge is the market's plus the board's earned share).
  const marketEdgeMinOf = (market) => CK.marketRead?.edgeMin?.[market] ?? CK.marketRead?.edgeMin?.default ?? edgeMinOf(market);
  // How far the centre moves to his opportunity read: the weight the graded nights learned (calibration.js fitOpportunity), 0 until then.
  const opportunityWeight = (calibration, market) => { const w = Number(calibration?.opportunity?.[market]?.w); return Number.isFinite(w) && w > 0 ? Math.min(w, 1) : 0; };
  const LADDER_MARKETS = ladderMarkets.filter((k) => MARKETS[k]);
  const CK = { ...COCKTAIL_DEFAULTS, ...(cocktail || {}) };
  // The experiments' modes (lib/model-flags.js): a sport without minutes in its logs has no vacated minutes to halve.
  const halfMode = coverage?.field ? flagMode(CK.experiments?.vacatedMinutesHalf) : 'off';
  const praMode = MARKETS.pra?.fields?.length > 1 ? flagMode(CK.experiments?.praFromParts) : 'off';

  /**
   * The games his windows read, newest first, by the cocktail's `scope`: every game ('all', the board as
   * it was: last season's playoff nights fill a playoff team's last ten until he has ten this season),
   * the regular season across the boundary ('regular'), or this season's regular season alone ('season';
   * Vincent, 2026-10-28: no blending with last season's games, whose last weeks were the playoffs), his
   * last `seasonCap` regular-season games standing in until he has played this season.
   */
  function windowGames(games, season) {
    if (CK.scope === 'all' || !games) return games;
    const reg = games.filter((g) => g.type === 'REG' || !g.type);
    if (CK.scope === 'regular') return reg;
    const szn = reg.filter((g) => g.season === season);
    return szn.length >= seasonMin ? szn : reg.slice(0, seasonCap);
  }

  /** Hit rates over a player's logs (newest first) against a line: { l5, l10, season, h2h, n, …N }. */
  function logRates(games, { market, line, side, season, opp = null }) {
    const vals = (list) => list.map((g) => clears(statOf(g, market), line, side)).filter((v) => v != null);
    const rate = (list) => { const v = vals(list); return v.length ? { rate: v.filter(Boolean).length / v.length, n: v.length } : null; };
    const reg = games.filter((g) => g.type === 'REG' || !g.type);
    let seasonGames = reg.filter((g) => g.season === season);
    // Without a game this season yet (seasonMin = 1) last season's games stand in.
    if (seasonGames.length < seasonMin) seasonGames = [...seasonGames, ...reg.filter((g) => g.season === season - 1)].slice(0, seasonCap);
    const win = windowGames(games, season);
    const l5 = rate(win.slice(0, 5)); const l10 = rate(win.slice(0, 10)); const szn = rate(seasonGames);
    const h2h = opp ? rate(games.filter((g) => g.opp === opp).slice(0, h2hGames)) : null;
    return {
      l5: l5?.rate ?? null, l5N: l5?.n ?? 0, l10: l10?.rate ?? null, l10N: l10?.n ?? 0,
      season: szn?.rate ?? null, seasonN: szn?.n ?? 0, h2h: h2h?.rate ?? null, h2hN: h2h?.n ?? 0,
      n: szn?.n ?? 0,
    };
  }

  /**
   * His per-game averages for the market over his last 3 / 5 / 10 / 20 games and this season alone
   * (three games in, else null), from his logs in any order: the plain windows of his own results,
   * the predictors the scorecard scores against the board's blend and the shuffle reads from. With
   * `opp`, his head to head too: his last `h2hGames` meetings with the opponent (`h2h`, H2H_MIN of
   * them at least, else null; `h2hN` the count).
   */
  function ownWindows(games, { market, season, opp = null }) {
    const sorted = [...(games || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const avg = (list) => { const v = list.map((g) => statOf(g, market)).filter((x) => x != null); return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null; };
    const szn = sorted.filter((g) => g.season === season && (g.type === 'REG' || !g.type));
    const met = opp ? sorted.filter((g) => g.opp === opp).slice(0, h2hGames) : [];
    const win = windowGames(sorted, season);
    return { l3: avg(win.slice(0, 3)), l5: avg(win.slice(0, 5)), l10: avg(win.slice(0, 10)), l20: avg(win.slice(0, 20)), season: szn.length >= 3 ? avg(szn) : null, seasonN: szn.length, n: sorted.length, h2h: met.length >= H2H_MIN ? avg(met) : null, h2hN: met.length };
  }

  /**
   * His averages per ladder market at a venue and against an opponent: { [market]: { venue: { avg, n, at: 'H' | 'A' },
   * h2h: { avg, n }, season: { avg, n } } }, over this season's regular-season games (his last `seasonCap` standing in
   * until he has three); `h2h` his last `h2hGames` meetings whatever the season. Null where the logs say nothing.
   */
  function venueSplits(games, { season, opp, venue }) {
    const sorted = [...(games || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const reg = sorted.filter((g) => g.type === 'REG' || !g.type);
    const szn = reg.filter((g) => g.season === season);
    const base = szn.length >= 3 ? szn : reg.slice(0, seasonCap);
    const atVenue = base.filter((g) => g.home != null && !!g.home === (venue === 'H'));
    const met = opp ? sorted.filter((g) => g.opp === opp).slice(0, h2hGames) : [];
    const out = {};
    for (const market of LADDER_MARKETS) {
      const avg = (list) => { const v = list.map((g) => statOf(g, market)).filter((x) => x != null); return v.length ? { avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, n: v.length } : null; };
      out[market] = { venue: atVenue.length ? { ...avg(atVenue), at: venue } : null, h2h: met.length ? avg(met) : null, season: base.length ? { ...avg(base), stand: szn.length < 3 } : null };
    }
    return out;
  }

  /**
   * The volume behind a made count (Vincent, 2026-10-27, PropFinder's Volume Trends): for a market
   * in `volumeMarkets` ({ stat: { att: the attempts field } }), his attempts a game over his last 5 /
   * 10 / the season and his percentage, this season's made over attempts shrunk toward his long-run
   * one (his last `seasonCap` games) at attempts / (attempts + VOLUME_K) — a hot 5-of-10 start reads as
   * a little over his usual rate, not as 50%. `ownRate` (lib/picks/projection.js) reads attempts ×
   * percentage in place of the made count when both are there. Null when the logs carry no attempts
   * (the field's spelling unseen in the pull, or a stat without one).
   */
  function volumeOf(games, { stat, season }) {
    const cfg = CK.volume === false ? null : volumeMarkets[stat];
    if (!cfg?.att || !games?.length) return null;
    const att = logAverages(games, { season, field: cfg.att });
    if (att.season == null && att.l10 == null) return null;
    const long = games.filter((g) => g.type === 'REG' || !g.type).slice(0, seasonCap);
    const sum = (list, f) => list.reduce((s, g) => s + (Number(g?.[f]) || 0), 0);
    const attLong = sum(long, cfg.att); const madeLong = sum(long, stat);
    if (!(attLong > 0)) return null;
    const szn = long.filter((g) => g.season === season);
    const window = szn.length >= seasonMin ? szn : long;
    const attS = sum(window, cfg.att); const madeS = sum(window, stat);
    const pctLong = madeLong / attLong;
    const pct = (madeS + VOLUME_K * pctLong) / (attS + VOLUME_K);
    return { att: { l5: att.l5, l10: att.l10, season: att.season }, pct: Math.round(pct * 1000) / 1000, pctSeason: attS > 0 ? Math.round((madeS / attS) * 1000) / 1000 : null, pctLong: Math.round(pctLong * 1000) / 1000, attN: attS, field: cfg.att };
  }

  // ---- the per-stat recipe (CK.recipe): his rate a minute over a decayed memory, his minutes this season ----
  const REG = (g) => g.type === 'REG' || !g.type;
  /** His logs newest first (the pull's order; reversed if a caller hands them oldest first). */
  const newestFirst = (games) => (games.length > 1 && String(games[0]?.date || '') < String(games[games.length - 1]?.date || '') ? [...games].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))) : games);
  const minOf = (g) => { const v = Number(g?.[coverage?.field || 'min']); return Number.isFinite(v) ? v : 0; };
  /** His rate a minute for a market over his regular-season games, each game's weight halving every `hl` games. */
  function decayRate(games, market, hl) {
    const d = 0.5 ** (1 / hl); let w = 1; let x = 0; let m = 0;
    for (const g of games) {
      if (!REG(g)) continue;
      const min = minOf(g); const v = statOf(g, market);
      if (!(min > 0) || v == null) continue;
      x += w * v; m += w * min; w *= d;
      if (w < 1e-4) break;
    }
    return m > 0 ? x / m : null;
  }
  /** His minutes tonight as the recipe reads them: this season's decayed at `hl`, last season's average before his first game, n / (n + 0.5) between. */
  function recipeMinutes(games, season, hl) {
    const d = 0.5 ** (1 / hl); let w = 1; let x = 0; let ws = 0; let n = 0; const last = [];
    for (const g of games) {
      if (!REG(g)) continue;
      const min = minOf(g);
      if (!(min > 0)) continue;
      if (g.season === season) { x += w * min; ws += w; w *= d; n++; } else if (g.season === season - 1) last.push(min);
    }
    const lastAvg = last.length ? last.reduce((a, b) => a + b, 0) / last.length : null;
    if (!n) return lastAvg == null ? null : { min: lastAvg, n: 0, last: lastAvg };
    const thisMin = x / ws;
    if (lastAvg == null) return { min: thisMin, n, last: null };
    const k = n / (n + 0.5);
    return { min: k * thisMin + (1 - k) * lastAvg, n, last: lastAvg };
  }
  /** The recipe's half-life for a stat (its own, else `rate.default`), null when the recipe does not read it. */
  const recipeHl = (stat) => (CK.recipe?.rate ? CK.recipe.rate[stat] ?? CK.recipe.rate.default ?? null : null);

  /** The player's average for the market's stat (or a raw log field, `field`: his minutes) over his last 5 / 10 / the season (`seasonN` the games behind the season figure). */
  function logAverages(games, { market, season, field = null }) {
    const val = (g) => { if (!field) return statOf(g, market); const v = g?.[field]; return v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v); };
    const avg = (list) => { const v = list.map(val).filter((x) => x != null); return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null; };
    const szn = games.filter((g) => g.season === season && (g.type === 'REG' || !g.type));
    const win = windowGames(games, season);
    const window = szn.length >= seasonMin ? szn : win.slice(0, seasonCap);
    const out = { l5: avg(win.slice(0, 5)), l10: avg(win.slice(0, 10)), season: avg(window), seasonN: window.length };
    // The last twenty and the weights only where the sport's cocktail reads them (the NFL's windows stay as they were).
    if (CK.windows) { if ('l20' in CK.windows) out.l20 = avg(win.slice(0, 20)); out.w = CK.scope === 'all' ? CK.windows : { ...CK.windows, scope: CK.scope }; }
    // The recipe: his rate a minute over the decayed memory for the stat × his minutes this season (`dec`, which ownRate reads first).
    const hl = !field && market ? recipeHl(defenseKey(market) || market) : null;
    if (hl && coverage?.field) {
      const sorted = newestFirst(games);
      const rate = decayRate(sorted, market, hl); const mins = recipeMinutes(sorted, season, CK.recipe.minutes || 3);
      if (rate != null && mins?.min != null) Object.assign(out, { dec: Math.round(rate * mins.min * 100) / 100, decRate: Math.round(rate * 10000) / 10000, decMin: Math.round(mins.min * 10) / 10, decHl: hl });
    }
    return out;
  }

  /**
   * A player's ladder for a market: every rung with his realistic chance of clearing it tonight,
   * from all the data at hand — his own distribution (his spread over his last `seasonCap` games)
   * centred on tonight's projection (`ownRate` × the opponent's
   * environment at his position, `env`), P(X > rung) off a normal with his own spread (floored at a
   * quarter of the projection, so a steady player still has a tail), blended half and half with how
   * often he actually cleared the rung (last 5 / last 10 / season, the board's weights). No price in
   * the number: the book's price rides beside it. The rungs are the book's lines when the prop
   * carries a ladder, else rungs by the market's step around the main line (two under, four over:
   * the ceilings are where the money is). Each rung: { line, p, model, emp, proj, sd, rates, odds… }.
   * With a without-teammate split (`without`: { games, n }) the season figures behind the centre
   * and each rung's season rate move toward his games without the teammates out tonight; `lift` is
   * the share of the out teammates' production handed to him (vacatedLifts, net of the split's
   * weight), added to his rate before the environment; `minFactor` his minutes tonight over the
   * minutes behind the rate (lib/picks/rotations.js), on the rate first. `reach` (projection.js reachOf: { where,
   * rank, weight, gp }, how good the matchup is at his spot) moves the centre toward his ceiling in a soft matchup
   * by the cocktail's `reach` (toward his floor in a tough one by `reachDown`); the stated centre rides on every
   * rung as `base`, the read as `reach`.
   */
  function ladderOf(games, { market, season, prop = null, opp = null, env = null, lines = null, without = null, lift = 0, minFactor = 1, pull = null, cal = null, anchor = null, reach = null, trust = null }) {
    const m = MARKETS[market];
    if (!m || m.yesNo || !games?.length) return [];
    const side = 'over';
    const step = m.step || 1;
    // The main rung is the pull's line (`prop.line`, propfinder.js playerProps' pick): a book flags its alternate ladder's rungs
    // main too, and the first flagged one, the lowest, had read as the night's line (2026-11-07: o5.5 points for a 25-point scorer).
    // A rung keeps PropFinder's no-vig chance (`fair`) and the pick'em flag (`dfs`) beside its prices; the main rung where
    // its line opened (`open`, lib/picks/line-history.js) and the market's previous line (`last`, PropFinder's lastLines).
    // A stored pull's quotes that are no price (lib/picks/prices.js: an exchange's -9900 / -9900 on a line nobody trades,
    // anything at 98% or steeper) are nulled here too, and the no-vig chance read off them with them, so a pull stored
    // before the check reads clean.
    // A stored price at a book no bet is placed at (prices.js NO_BET_BOOK: the pulls before 2026-12-14's evening took
    // Polymarket's stale quotes for the best line) is none either: that side keeps no price, so it makes no edge; the
    // no-vig chance, the mean over 20-odd books' pairs, stays. A stored pull's ladder rows name no book: the main rung's best
    // price is the pull's (`prop`), so a no-bet book there nulls the main rung's side whatever its row says (priceMain).
    const betPair = (x) => { const clean = realPair(x.odds, x.underOdds); const overOff = isNoBetBook(x.book); const underOff = isNoBetBook(x.underBook ?? x.book); return { ...clean, ...(overOff ? { odds: null } : {}), ...(underOff ? { underOdds: null } : {}), overOff, underOff }; };
    const extras = (x, clean) => ({ ...(x.fair != null && !clean.dropped ? { noVig: x.fair, ...(x.fairBooks ? { fairBooks: x.fairBooks } : {}) } : {}), ...(x.dfs ? { dfs: true } : {}), ...(x.book && !clean.overOff ? { book: x.book } : {}), ...((x.underBook || clean.overOff) && !clean.underOff ? { underBook: x.underBook ?? x.book } : {}) });
    let rungs = (prop?.lines || []).map((x) => { const clean = betPair(x); return { line: x.line, odds: clean.odds, underOdds: clean.underOdds, books: x.books || 0, main: prop?.line != null ? x.line === prop.line : !!x.main, ...extras(x, clean) }; });
    const main = prop?.line ?? null;
    // The main line's price rides on its rung whether the book listed a ladder or not.
    const priceMain = () => { if (main == null || !prop) return; const r = rungs.find((x) => x.line === main); if (r) { const clean = betPair(prop); r.odds = clean.overOff ? null : r.odds ?? clean.odds; r.underOdds = clean.underOff ? null : r.underOdds ?? clean.underOdds; if (clean.overOff) delete r.book; if (clean.underOff) delete r.underBook; r.books = r.books || prop.books || 0; r.main = true; Object.assign(r, extras(prop, clean)); if (prop.open) r.open = prop.open; if (prop.last) r.last = prop.last; } };
    if (lines) {
      // The caller's own rungs (the shuffle's bars): the book's rungs stay priced beside them.
      const have = new Set(rungs.map((x) => x.line));
      for (const line of lines) if (line > 0 && !have.has(line)) { rungs.push({ line, odds: null, underOdds: null, books: 0, main: false }); have.add(line); }
      if (main != null && !have.has(main)) rungs.push({ line: main, odds: null, underOdds: null, books: 0, main: false });
    } else if (rungs.length < 3) {
      const base = main ?? (() => { const a = logAverages(games, { market, season }); const v = a.season ?? a.l10; return v == null ? null : Math.floor(v) + 0.5; })();
      if (base == null) return [];
      const have = new Set(rungs.map((x) => x.line));
      for (let k = -2; k <= 4; k++) { const line = base + k * step; if (line > 0 && !have.has(line)) rungs.push({ line, odds: null, underOdds: null, books: 0, main: false }); }
    }
    // Every path, the book's own ladder of 3+ rungs included: its main rung carries `open` / `last` too.
    priceMain();
    rungs.sort((a, b) => a.line - b.line);
    // His spread: the stat over his last `seasonCap` regular-season games (a dispersion needs the
    // sample; the centre and the rates are the season window's, this season's from his first game).
    const long = games.filter((g) => g.type === 'REG' || !g.type).slice(0, seasonCap);
    const vals = long.map((g) => statOf(g, market)).filter((v) => v != null);
    // No ladder for a stat he never records (a quarterback's receiving yards, a centre's threes).
    if (!vals.length || !vals.some((v) => v > 0)) return [];
    const own = logAverages(games, { market, season });
    const wo = without?.games?.length ? logAverages(without.games, { market, season }) : null;
    if (wo) { own.all = own.season; own.without = wo.season; own.n = wo.seasonN; }
    own.volume = volumeOf(games, { stat: defenseKey(market), season });
    if (pull) own.pull = pull;
    const rate = r1((ownRate(own) ?? vals.reduce((a, b) => a + b, 0) / vals.length) * (minFactor || 1) + (lift || 0));
    const base = Math.round(rate * (env ?? 1) * 10) / 10;
    const meanV = vals.reduce((a, b) => a + b, 0) / vals.length;
    // What he is capable of: the top quarter of his nights over the long window as a ratio on his mean there (`up`, 1 at
    // least), the bottom quarter the same (`down`, 1 at most) — a ratio, so a role that grew carries its upside along. In a
    // soft matchup the centre moves from the stated figure toward his ceiling (base × up) by reach × where, in a tough one
    // toward his floor (base × down) by reachDown × |where| (the cocktail; Vincent, 2026-10-31: Dosunmu, o3.5 rebounds at
    // a 4.4 projection with 7-rebound nights in his last five against the #2 matchup, "capable of getting more when the
    // matchup is good"). `reachOf` already counts PropFinder's rank by the games behind its table.
    const up = meanV > 0 ? Math.max(1, r3(quantile(vals, 0.75) / meanV)) : 1;
    const down = meanV > 0 ? Math.min(1, r3(quantile(vals, 0.25) / meanV)) : 1;
    let proj = base; let reached = null;
    if (reach?.where != null && base > 0) {
      // `reachBy` { market: weight } overrides the cocktail's reach for one market (the NBA's points read it at 0 since
      // 2026-12-01: docs/audits/2026-12-01-nba-points-delta.md).
      const reachW = CK.reachBy?.[market] ?? CK.reach;
      const share = reach.where > 0 ? reachW * reach.where : -CK.reachDown * -reach.where;
      const add = reach.where > 0 ? r1(share * (up - 1) * base) : r1(share * (1 - down) * base);
      if (add) {
        proj = r1(base + add);
        reached = { add, where: reach.where, rank: reach.rank ?? null, weight: reach.weight ?? null, gp: reach.gp ?? null, from: reach.from || null, up, down, ceiling: r1(base * up), floorAt: r1(base * down) };
      }
    }
    if (!reached) reached = { add: 0, where: reach?.where ?? null, rank: reach?.rank ?? null, weight: reach?.weight ?? null, gp: reach?.gp ?? null, from: reach?.from || null, up, down, ceiling: r1(base * up), floorAt: r1(base * down) };
    // The outlier mark as a rung (the cocktail's `outlierRungs` { market: add }: double his centre and `add` over it, the Big
    // games tab's Outliers list; lib/nba/big.js outlierMark), so the card shows the line the list reads (Vincent, 2026-11-07).
    const add = CK.outlierRungs?.[market];
    if (add != null && !lines && proj > 0) {
      const mark = Math.max(Math.ceil(2 * proj - 1e-9), Math.ceil(proj + add - 1e-9), 1);
      if (!rungs.some((x) => x.line === mark - 0.5)) { rungs.push({ line: mark - 0.5, odds: null, underOdds: null, books: 0, main: false, outlier: true }); rungs.sort((a, b) => a.line - b.line); }
    }
    const sdRaw = vals.length > 1 ? Math.sqrt(vals.reduce((a, v) => a + (v - meanV) ** 2, 0) / (vals.length - 1)) : 0;
    // His games this season: the spread widens in his first ones (CK.spreadA), the cleared-it half leans on the tail (CK.empK).
    const nThis = games.filter((g) => g.season === season && (g.type === 'REG' || !g.type)).length;
    const widen = CK.spreadA ? 1 + (CK.spreadA * CK.spreadB) / (nThis + CK.spreadB) : 1;
    const sd = Math.round(Math.max(sdRaw, 0.25 * proj, step / 2) * widen * 100) / 100;
    // The tail: a count's (the cocktail's countTail markets: the negative binomial with this centre and spread), else the normal's.
    const count = !!CK.countTail?.includes(market);
    const hiFit = CK.highLines?.[market] || null;
    // The tail's spread either side of the centre (the cocktail's rungShape: { market: { below, above } }; shapedSd).
    const shape = CK.rungShape?.[market] || null;
    // The tail's share for this market (the cocktail's ladderModelBy, else its ladderModel).
    const ladderModel = CK.ladderModelBy?.[market] ?? CK.ladderModel;
    return rungs.map((r) => {
      const rates = logRates(games, { market, line: r.line, side, season, opp });
      const at = shapedSd(r.line, proj, sd, shape);
      const model = r3(count ? countTail(r.line, proj, at) : upperTail((r.line - proj) / at));
      const parts = [];
      for (const [w, weight] of Object.entries(CK.hitWeights)) if (rates[w] != null && weight > 0) parts.push([rates[w], weight]);
      let emp = parts.length ? r3(parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0)) : null;
      // The split moves the whole hit rate: how often he cleared the rung in the games without the teammates out tonight.
      if (wo && emp != null) { const w = logRates(without.games, { market, line: r.line, side, season, opp }); if (w.season != null) { emp = r3(blendWithout(emp, w.season, w.seasonN)); rates.season = blendWithout(rates.season, w.season, w.seasonN); } }
      // A handful of games this season says little about a rung: the cleared-it half moves toward the tail at
      // n / (n + empK), so the tail's weight is the cocktail's ladderModel plus what the shrink hands it.
      // `wModel` rides on the rung: the shuffle recentres the tail and keeps the cleared-it half (lib/picks/shuffle.js pAt).
      const keep = CK.empK > 0 ? Math.min(nThis, 17) / (Math.min(nThis, 17) + CK.empK) : 1;
      const wModel = r3(ladderModel + (1 - ladderModel) * (1 - keep));
      // The high lines' fit where the market has one (the cocktail's highLines: the NBA's rebounds from 1.5 × his centre).
      const stated = highLineFit(emp == null ? model : r3(wModel * model + (1 - wModel) * emp), r.line, proj, hiFit);
      // The printed chance: a priced rung through the market's book anchor (`anchor`, lib/picks/calibration.js rungAnchor:
      // the price and the stated chance read together), else through its calibration (`cal`, rungFit); the stated one beside it.
      // The market read first (the cocktail's `marketRead`; calibration.js marketChance): a rung the books price both ways over
      // `minBooks` books starts from their no-vig chance and moves toward the board's own by the trust the graded nights give
      // it. The book anchor learned its margin on one book's −150 overs and, read against the best of 30 books' prices, printed
      // rebounds' and threes' overs 6 points under the market (2026-12-14): it stays for the rest, and there (calibration.js
      // priceRead, the same day) a line two books or more price reads at their no-vig chance, or the best over where no under is
      // priced, with no one-book margin; one book's price keeps the margin; a price at -400 or steeper has no anchor read.
      const twoSided = !!trust && r.noVig > 0 && r.noVig < 1 && (r.books || 0) >= (CK.marketRead?.minBooks ?? 0);
      const pMarket = twoSided ? marketChance(stated, r.noVig, trust) : null;
      const pAnchored = pMarket != null ? null : anchored(anchor, stated, r.odds != null ? impliedProb(r.odds) : null, { books: r.books, noVig: r.noVig });
      const p = pMarket ?? pAnchored ?? calibrated(cal, stated);
      // The rung's value at its prices (lib/picks/value.js): the over's EV a unit, the under's beside it, for the ladder view.
      // An anchored rung has no under read: the anchor learned the over's price less its margin, and the complement would
      // hand that margin to the under, a side no graded night has checked (every one of them an edge of a point or less).
      // The market read's chance is two-sided (the market's is): both read.
      const evOver = evOf(p, r.odds)?.ev ?? null; const evUnder = pAnchored != null ? null : evOf(r3(1 - p), r.underOdds)?.ev ?? null;
      // `own`: the board's own chance where the anchor or the market printed the price's (its calibration alone, no price in
      // it): the anchor's edge, and the Model column beside the market read's. `market`: the books' no-vig chance read.
      return { ...r, p, ...(p !== stated ? { raw: stated } : {}), ...(pAnchored != null ? { anchored: true, own: calibrated(cal, stated) } : {}), ...(pMarket != null ? { marketRead: { trust: trust.trust, a: trust.a, from: trust.from }, own: calibrated(cal, stated) } : {}), model, emp, wModel, proj, base, ...(count ? { tail: 'count' } : {}), ...(shape ? { shape } : {}), ...(hiFit ? { highFit: hiFit } : {}), reach: reached, rate: r1(rate), sd, env: env ?? null, rates: { l5: rates.l5, l5N: rates.l5N, l10: rates.l10, l10N: rates.l10N, season: rates.season, n: rates.n }, fair: fairOdds(p), ev: evOver, evUnder };
    // The outlier rung only where it is a real chance (a star's o51.5 points is noise on his card; the list reads 3% and up).
    }).filter((r) => !r.outlier || r.model >= 0.01);
  }

  /**
   * The position a player's environment is read at: his depth-chart slot when the opponent's
   * table has a row for it (the NBA's PG … C; the NFL's WR1 … RB2 when PropFinder lists slots),
   * else his position, else the NBA's G → SG / F → SF; the first of those without a table.
   */
  function envPosFor(slot, pos, rows = null, depth = null) {
    const wide = { G: 'SG', F: 'SF' }[pos] || null;
    // The NFL's tables are kept per slot and depth ("WR1"), its depth chart as slot letters + depth (WR, 1).
    const candidates = [slot && depth ? `${slot}${depth}` : null, slot, pos, wide].filter(Boolean);
    return (rows && candidates.find((k) => rows[k])) || slot || wide || pos || null;
  }

  /** The opponent's rank at the player's position for the market's stat: soft third → 'soft', stingy third → 'tough'. */
  function softSpot(defense, { opp, pos, market }) {
    const key = defenseKey(market);
    if (!defense?.ranks || !opp || !pos || !key) return null;
    const rank = defense.ranks[opp]?.[pos]?.[key];
    const value = defense.teams?.[opp]?.[pos]?.[key];
    if (!rank) return null;
    const teams = defense.count || Object.keys(defense.teams || {}).length || 32;
    const third = Math.ceil(teams / 3);
    return { rank, value, teams, key, soft: rank <= third, tough: rank > teams - third };
  }

  /** Plays merged from the sheets' rows and PropFinder's lines: one per player + market + line + side. */
  function mergeCandidates(sheetRows, pfPlayers) {
    const byKey = new Map();
    const keyOf = (c) => `${c.key}|${c.market}|${c.line}|${c.side}`;
    for (const r of sheetRows || []) {
      if (!r.market || r.line == null) continue;   // a mention (a line-less sheet row) confirms, it is not a play of its own
      const c = { ...r, key: normName(r.player), hit: { ...(r.hit || {}) }, sources: [r.file || 'sheet'] };
      const k = keyOf(c);
      const prev = byKey.get(k);
      if (prev) { prev.odds = prev.odds ?? c.odds; prev.underOdds = prev.underOdds ?? c.underOdds; for (const [w, v] of Object.entries(c.hit)) if (v != null && prev.hit[w] == null) prev.hit[w] = v; prev.proj = prev.proj ?? c.proj; prev.edge = prev.edge ?? c.edge; prev.rating = prev.rating || c.rating; prev.sources.push(...c.sources); prev.team = prev.team || c.team; prev.opp = prev.opp || c.opp; prev.pos = prev.pos || c.pos; }
      else byKey.set(k, c);
    }
    for (const p of pfPlayers || []) {
      for (const o of p.props || []) {
        if (!MARKETS[o.market]) continue;
        const side = MARKETS[o.market].yesNo ? 'yes' : 'over';
        // A stored quote that is no price (lib/picks/prices.js) is none, and so is one at a book no bet is placed at (NO_BET_BOOK).
        const clean = realPair(o.odds, o.underOdds);
        const overOff = isNoBetBook(o.book); const underOff = isNoBetBook(o.underBook ?? o.book);
        if (overOff) clean.odds = null;
        if (underOff) clean.underOdds = null;
        // How many books price the line and their no-vig chance of the over, for the book anchor (calibration.js priceRead).
        const c = { player: p.name, key: p.key, team: p.team, pos: p.pos, market: o.market, group: MARKETS[o.market].group, line: o.line, side, odds: clean.odds, underOdds: clean.underOdds, book: clean.odds != null ? o.book : null, ...(clean.underOdds != null ? { underBook: o.underBook ?? o.book } : {}), books: o.books || 0, ...(o.fair != null && !clean.dropped ? { noVig: o.fair } : {}), main: o.isMain !== false, hit: {}, avg: {}, sources: ['propfinder'] };
        const k = keyOf(c);
        const prev = byKey.get(k);
        if (prev) { if (prev.odds == null && c.odds != null) { prev.books = c.books; if (c.noVig != null) prev.noVig = c.noVig; } prev.odds = prev.odds ?? c.odds; prev.underOdds = prev.underOdds ?? c.underOdds; prev.underBook = prev.underBook ?? c.underBook; prev.team = prev.team || c.team; prev.pos = prev.pos || c.pos; prev.sources.push('propfinder'); }
        else byKey.set(k, c);
      }
    }
    return [...byKey.values()];
  }

  /** The line-less sheet rows by player: the files naming him, his position, team and season averages. */
  function mentionsOf(sheetRows) {
    const out = new Map();
    for (const r of sheetRows || []) {
      if (r.market && r.line != null) continue;
      const key = normName(r.player);
      const m = out.get(key) || { files: [], pos: null, team: null, avg: {} };
      if (r.file && !m.files.includes(r.file)) m.files.push(r.file);
      m.pos = m.pos || r.pos || null; m.team = m.team || r.team || null;
      for (const [k, v] of Object.entries(r.avg || {})) if (v != null && m.avg[k] == null) m.avg[k] = v;
      out.set(key, m);
    }
    return out;
  }

  /** The slate's minutes of games carrying an opportunity figure before its conversion is read (about twenty player-games). */
  const OPP_MIN = 500;
  /** A position's group for the role read: G (PG, SG, G), C, else F. */
  const groupOf = (pos) => (['PG', 'SG', 'G'].includes(pos) ? 'G' : pos === 'C' ? 'C' : 'F');
  /**
   * The league's rate a minute per stat and position group for the pull, from the slate's own sources first: the
   * cheat sheet's player table (each player's minutes and averages, a game's worth a row; rows past what a minute
   * can hold — an OCR misread — left out) and PropFinder's players' games this season (stat over minutes), with
   * the cocktail's `roleRates` behind them at `roleMinutes` minutes for the first nights.
   */
  function roleRatesOf(pfPlayers, season, mentions = null) {
    const field = coverage?.field; const out = {};
    if (!field) return out;
    const sum = {};
    const add = (stat, g, v, min) => { const k = `${stat}|${g}`; sum[k] = sum[k] || [0, 0]; sum[k][0] += v; sum[k][1] += min; };
    const CAP = { pts: 1.6, reb: 0.8, ast: 0.5, tpm: 0.3 };
    let sheetMin = 0; let pfMin = 0;
    for (const m of mentions?.values() || []) {
      const a = m.avg || {}; const min = Number(a.min);
      if (!(min >= 8 && min <= 44)) continue;
      const g = groupOf(m.pos);
      sheetMin += min;
      const ok = (k) => a[k] != null && Number(a[k]) >= 0 && Number(a[k]) <= CAP[k] * min;
      for (const stat of Object.keys(CK.pull)) {
        if (stat === 'pra') { if (ok('pts') && ok('reb') && ok('ast')) add(stat, g, Number(a.pts) + Number(a.reb) + Number(a.ast), min); continue; }
        if (CAP[stat] && ok(stat)) add(stat, g, Number(a[stat]), min);
      }
    }
    for (const p of pfPlayers || []) {
      const g = groupOf(p.pos);
      for (const x of p.games || []) {
        if (x.season !== season || (x.type && x.type !== 'REG')) continue;
        const min = Number(x[field]); if (!(min > 0)) continue;
        pfMin += min;
        for (const stat of Object.keys(CK.pull)) { const v = statOf(x, stat); if (v != null) add(stat, g, v, min); }
      }
    }
    // The minutes behind the read, by source: the sheets' rows, PropFinder's games, the reference's weight.
    out.from = { sheet: Math.round(sheetMin), propfinder: Math.round(pfMin), reference: CK.roleMinutes };
    // What the slate's players turn their opportunity into (the cocktail's `opportunity`): points per usage-minute
    // (usage a share in percent, weighted by his minutes), rebounds per rebound chance, assists per potential
    // assist, over PropFinder's games this season that carry the figure; a reference conversion (`roleConv`: { conv,
    // perMin }, worth `roleMinutes` minutes at its typical opportunity a minute) behind them where the cocktail has
    // one, else none under OPP_MIN minutes of the slate's games.
    out.conv = {}; out.convMin = {};
    for (const [stat, f] of Object.entries(CK.opportunity || {})) {
      let v = 0; let u = 0; let mins = 0;
      for (const p of pfPlayers || []) for (const x of p.games || []) {
        if (x.season !== season || (x.type && x.type !== 'REG') || x[f] == null) continue;
        const min = Number(x[field]); const o = Number(x[f]); const st = statOf(x, stat);
        if (!(min > 0) || !Number.isFinite(o) || st == null) continue;
        v += st; u += f === 'usg' ? o * min : o; mins += min;
      }
      const ref = CK.roleConv?.[stat]; const u0 = ref ? ref.perMin * CK.roleMinutes : 0;
      if (ref ? u + u0 > 0 : mins >= OPP_MIN && u > 0) { out.conv[stat] = Math.round(((v + (ref ? ref.conv * u0 : 0)) / (u + u0)) * 100000) / 100000; out.convMin[stat] = Math.round(mins); }
    }
    for (const stat of Object.keys(CK.pull)) {
      out[stat] = {};
      for (const g of ['G', 'F', 'C']) {
        const ref = CK.roleRates?.[stat]?.[g]; const [v, m] = sum[`${stat}|${g}`] || [0, 0];
        const r = ref != null ? (v + CK.roleMinutes * ref) / (m + CK.roleMinutes) : m > 0 ? v / m : null;
        if (r != null) out[stat][g] = Math.round(r * 10000) / 10000;
      }
    }
    return out;
  }

  /** PropFinder's defense table from the sheets' rank tiles (what each team's opponent gives up, rank 1 = most). */
  function defenseFromSheets(sheets, games) {
    const ranks = {};
    for (const s of sheets || []) {
      for (const [team, byPos] of Object.entries(s.meta?.oppRanks || {})) {
        const g = games.find((x) => x.away === team || x.home === team);
        const opp = g ? (g.away === team ? g.home : g.away) : null;
        if (!opp) continue;
        for (const [pos, byKey] of Object.entries(byPos)) for (const [key, rank] of Object.entries(byKey)) { ranks[opp] = ranks[opp] || {}; ranks[opp][pos] = ranks[opp][pos] || {}; ranks[opp][pos][key] = ranks[opp][pos][key] ?? rank; }
      }
    }
    // The sheet's own league size (`meta.oppCount`: the NFL's 32), 30 by default (the NBA's).
    const count = Math.max(0, ...(sheets || []).map((s) => Number(s.meta?.oppCount) || 0)) || 30;
    return Object.keys(ranks).length ? { ranks, teams: {}, count, from: 'sheet' } : null;
  }

  /**
   * The matchup view's two sides of a game: per team its players (every player with a play, plus
   * the PropFinder players of the team without one) with their plays, and what the opponent gives
   * up per position and stat with the league rank (1 = the most).
   */
  function sidesOf(g, plays, pfPlayers, defense, season, depth = null, sheetDefense = null, absent = {}, roleRates = {}, calibration = null, slateDate = null, lineups = null, learnedModel = null, lineBlend = null) {
    const out = {};
    // Every pulled player per key: the key is the name alone, so two teams' namesakes share one (resolved per team below).
    const pfAll = new Map();
    for (const p of pfPlayers) { const list = pfAll.get(p.key) || []; list.push(p); pfAll.set(p.key, list); }
    // PropFinder's tracking figures in the projection (the cocktail's `opportunityRead`; Vincent, 2026-11-24: "fix the fact
    // that we are actually pulling AND using the propfinder data for our predictions"): what the league turns each unit of
    // opportunity into tonight (usage-minutes into points, rebound chances into rebounds, potential assists into assists),
    // over every pulled player's games this season.
    const oppConv = (() => {
      const fields = CK.opportunityRead?.fields; const field = coverage?.field;
      if (!fields || !field) return {};
      const conv = {};
      for (const [stat, f] of Object.entries(fields)) {
        let v = 0; let u = 0;
        for (const p of pfPlayers || []) for (const x of p.games || []) {
          if (x.season !== season || (x.type && x.type !== 'REG') || x[f] == null) continue;
          const min = Number(x[field]); const o = Number(x[f]); const st = statOf(x, stat);
          if (!(min > 0) || !(o > 0) || st == null) continue;
          v += st; u += f === 'usg' ? o * min : o;
        }
        if (u > 0) conv[stat] = v / u;
      }
      return conv;
    })();
    /**
     * His opportunity read for a stat: over his regular-season games that carry the figure, newest first, decayed at the
     * recipe's half-life, his opportunity and what he made of it, his conversion pulled toward the league's (`k` games of
     * his own opportunity behind the league's rate). The ratio of that read to his own decayed rate is what his
     * opportunity says his rate should be: a player whose potential assists rose, or whose shots fell below his usage,
     * reads above his rate, and the other way. { ratio, opp, conv, league, games } or null.
     */
    const oppRatioOf = (games, stat) => {
      const f = CK.opportunityRead?.fields?.[stat]; const c = oppConv[stat]; const field = coverage?.field;
      if (!f || !(c > 0) || !field) return null;
      const hl = CK.recipe?.rate?.[stat] ?? CK.recipe?.rate?.default ?? 15;
      const rows = (games || []).filter((x) => (x.type === 'REG' || !x.type) && x[f] != null && Number(x[field]) > 0 && Number(x[f]) >= 0)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, CK.opportunityRead.games || 40);
      if (rows.length < (CK.opportunityRead.min || 5)) return null;
      let O = 0; let S = 0; let W = 0; let M = 0;
      rows.forEach((x, i) => { const w = 0.5 ** (i / hl); const min = Number(x[field]); const o = Number(x[f]); O += w * (f === 'usg' ? o * min : o); S += w * (statOf(x, stat) || 0); W += w; M += w * min; });
      if (!(O > 0) || !(S > 0)) return null;
      const k = (CK.opportunityRead.k ?? 10) * (O / W);
      const conv = (S + k * c) / (O + k);
      const lim = CK.opportunityRead.clip || [0.8, 1.25];
      return { ratio: r3(Math.min(lim[1], Math.max(lim[0], (conv * O) / S))), opp: r1((f === 'usg' ? O / M : O / W)), conv: Math.round(conv * 10000) / 10000, league: Math.round(c * 10000) / 10000, games: rows.length, field: f };
    };
    // A player's own windows per stat ({ l5, l10, season }) from his logs, for the projection. With
    // a without-teammate split (`wo`) the season figure moves toward his games without the
    // teammates out tonight: `all` keeps the plain season, `without` the split, `n` its games.
    const ownOf = (pfp, wo = null) => {
      const own = {};
      if (!pfp?.games?.length) return own;
      for (const key of Object.keys(MARKETS)) {
        const stat = defenseKey(key);
        if (!stat || own[stat] || MARKETS[key].yesNo) continue;
        const a = logAverages(pfp.games, { market: key, season });
        if (a.season == null && a.l10 == null) continue;
        if (wo) { const b = logAverages(wo.games, { market: key, season }); own[stat] = { ...a, all: a.season, without: b.season, n: b.seasonN }; }
        else own[stat] = a;
        const volume = volumeOf(pfp.games, { stat, season });
        if (volume) own[stat].volume = volume;
      }
      return own;
    };
    // An allowed table ({ ABBR: { pos: row } } + ranks + league) for the opponent as the UI reads it: value + rank per cell.
    // The cheat sheet's rank tiles for the opponent ride on every cell as `sheet` (its rank, 1 = the
    // most), so the court can show where the sheet confirms PropFinder's environment and where not.
    // The cheat sheet's tile placed on PropFinder's spread: the value the defense of the tile's rank
    // allows at the position and stat (the table's teams sorted, the most permissive first; a 30-team
    // rank mapped onto the teams the table has), so the sheet's read and PropFinder's blend in one
    // unit (`matchupOf` in lib/picks/projection.js); `rankBlend` the two ranks' mean for the tint.
    const sheetValueOf = (teams, pos, key, rank, sheetCount = 30) => {
      if (rank == null || !teams) return null;
      const col = Object.values(teams).map((t) => t?.[pos]?.[key]).filter((v) => v != null).sort((a, b) => b - a);
      if (col.length < 2) return null;
      const i = Math.round(((rank - 1) * (col.length - 1)) / Math.max(1, sheetCount - 1));
      return col[Math.min(col.length - 1, Math.max(0, i))];
    };
    const tableOf = (vals, ranks, league, count, from, extra = {}, sheetRanks = null, teams = null) => {
      const rows = {};
      for (const pos of new Set([...Object.keys(vals || {}), ...Object.keys(ranks || {})])) {
        rows[pos] = {};
        for (const key of new Set([...Object.keys(vals?.[pos] || {}), ...Object.keys(ranks?.[pos] || {})])) {
          if (['gp', 'season', 'prior', 'priorSeason', 'lastN', 'held', 'short'].includes(key)) continue;
          const cell = { value: vals?.[pos]?.[key] ?? null, rank: ranks?.[pos]?.[key] ?? null };
          const sheet = sheetRanks?.[pos]?.[key];
          if (sheet != null) {
            cell.sheet = sheet;
            const sv = cell.value != null ? sheetValueOf(teams, pos, key, sheet, sheetDefense?.count || 30) : null;
            if (sv != null) cell.sheetValue = sv;
            if (cell.rank != null && cell.rank !== sheet) cell.rankBlend = Math.round((cell.rank + sheet) / 2);
          }
          rows[pos][key] = cell;
        }
        if (vals?.[pos]?.gp != null) rows[pos].gp = vals[pos].gp;
        if (vals?.[pos]?.prior != null) rows[pos].prior = vals[pos].prior;
        if (vals?.[pos]?.held) rows[pos].held = true;
        if (vals?.[pos]?.short) rows[pos].short = true;
      }
      return Object.keys(rows).length ? { rows, count: count || null, from, league: league || null, ...(CK.matchupK ? { k: CK.matchupK } : {}), ...extra } : null;
    };
    for (const team of [g.away, g.home]) {
      const opp = team === g.away ? g.home : g.away;
      // The pulled player of this team under a key (a namesake on another team listed first had lent the side player his logs,
      // props and rates, and his rates the team's ceiling); else the first, as buildBoard's plays read it.
      const pfByKey = { get: (key) => { const list = pfAll.get(key); return list ? list.find((p) => p.team === team) || list[0] : undefined; } };
      // PropFinder's depth chart for the team: the slot and depth per player (1 = the starter there).
      const slots = new Map();
      for (const [slot, list] of Object.entries(depth?.[team] || {})) for (const x of list) { const prev = slots.get(x.key); if (!prev || (x.depth || 99) < (prev.depth || 99)) slots.set(x.key, { slot, depth: x.depth, status: x.status }); }
      const byKey = new Map();
      for (const x of plays) {
        if (x.team !== team) continue;
        const p = byKey.get(x.key) || { player: x.player, key: x.key, pos: x.pos, status: x.status, injury: x.injury, espnId: x.espnId, avg: {}, plays: [] };
        p.pos = p.pos || x.pos; p.espnId = p.espnId || x.espnId;
        // A full-game market's average only: a period twin (first quarter, first 3 minutes, a half) shares the stat's key.
        const stat = defenseKey(x.market);
        if (stat && !MARKETS[x.market]?.period && x.avg?.season != null && p.avg[stat] == null) p.avg[stat] = x.avg.season;
        p.plays.push({ id: x.id, market: x.market, label: x.label, group: x.group, unit: x.unit, line: x.line, side: x.side, p: x.p, raw: x.raw ?? null, fair: x.fair, odds: x.odds, implied: x.implied ?? null, ...(x.books ? { books: x.books } : {}), ...(x.noVig != null ? { noVig: x.noVig } : {}), edge: x.edge, ev: x.ev ?? null, floor: x.floor, ...(x.without ? { without: { names: x.without.names, n: x.without.n, weight: x.without.weight, all: x.without.all || null, edge: x.without.edge || null } } : {}), woEdge: !!x.without?.edge, main: x.main, steep: !!x.steep, book: x.book, confirmed: x.confirmed, pfBacked: x.pfBacked, onSheet: x.onSheet, sheetFiles: x.sheetFiles || [], form: x.form, spot: x.spot ? { rank: x.spot.rank, soft: x.spot.soft, tough: x.spot.tough } : null, rates: { l5: x.rates.l5, l5N: x.rates.l5N || 0, l10: x.rates.l10, season: x.rates.season, n: x.rates.n }, actual: x.actual, hit: x.hit });
        byKey.set(x.key, p);
      }
      for (const pfp of pfPlayers) {
        if (pfp.team !== team || byKey.has(pfp.key)) continue;
        byKey.set(pfp.key, { player: pfp.name, key: pfp.key, pos: pfp.pos, status: pfp.status, injury: pfp.injury, espnId: null, avg: {}, plays: [] });
      }
      // Each player's without-teammate split (the team's key absences tonight) and his own windows read with it.
      const woByKey = new Map(); const ownByKey = new Map();
      for (const p of byKey.values()) { const pfp = pfByKey.get(p.key); const wo = CK.withoutSplit === false ? null : withoutOf(pfp, absent?.[team]); woByKey.set(p.key, wo); ownByKey.set(p.key, ownOf(pfp, wo)); }
      // The production the players out tonight leave on the table goes to their active teammates
      // (`vacatedLifts`): each out player's own rate for the stat, for the share of a teammate's
      // window he was part of (a season-long absence hands over nothing: the averages were earned
      // without him), the cocktail's `vacatedShare` of it (VACATED_SHARE by default) to the priced players, each by his own share of their
      // rates. Where the teammate has a without-teammate split of his own, the split speaks first:
      // the lift counts at 1 − the split's weight. `lift` rides on his windows, so `ownRate` (the
      // rate behind every projection, the ladder's centre and the team scale) carries it.
      // The rotation first (`minutesTonight`, lib/picks/rotations.js), for a sport whose logs carry
      // minutes (`coverage.field`): each active player's minutes tonight (his last five blended into
      // the minutes behind his rate, plus the out players' minutes handed to the ones who play, by
      // their own minutes, the priced players' share of the game, nobody past `coverage.cap`) over
      // the minutes behind his rate = `minFactor` on every stat's rate: a role that grew reads on
      // tonight's minutes, not last month's. `minutes` on the side player spells it out.
      const minutesOf = (pfp) => (pfp?.games?.length && coverage?.field ? logAverages(pfp.games, { season, field: coverage.field }) : null);
      let minHalf = null;
      const minByKey = (() => {
        if (!coverage?.field) return {};
        const outs = (absent?.[team] || []).map((a) => ({ ...a, minutes: minutesOf(pfByKey.get(a.key)) }));
        const active = [...byKey.values()].filter((p) => !isOut(p.injury)).map((p) => ({ key: p.key, games: pfByKey.get(p.key)?.games || [], minutes: minutesOf(pfByKey.get(p.key)) }));
        const played = active.reduce((s, p) => s + (ownRate(p.minutes) || 0), 0);
        const share = coverage.perGame > 0 && played > 0 ? Math.min(1, played / coverage.perGame) : 0.6;
        const opts = { season, seasonMin, share, cap: coverage.cap ?? 38, factorMax: CK.factorMax };
        const model = minutesTonight(active, outs, opts);
        // The vacated-minutes experiment (the cocktail's `experiments.vacatedMinutesHalf`, the NBA's only; lib/model-flags.js):
        // the out players' minutes handed over at half. It reads into the minutes shown and the thin gate, never the rates:
        // `model` stays the map the minutes factor and the pull read.
        if (halfMode !== 'off') minHalf = minutesTonight(active, outs, { ...opts, vacatedScale: 0.5 });
        return model;
      })();
      // The recipe reads his minutes itself (this season's last few games, `decMin`) and the teammates out through `out`: no minutes factor on top.
      if (!CK.recipe) for (const [key, m] of Object.entries(minByKey)) { const own = ownByKey.get(key); if (!own) continue; for (const o of Object.values(own)) if (o && m.factor !== 1) o.minFactor = m.factor; }
      // His first games pulled toward his role (the cocktail's `pull`): a stat's rate from one or two games
      // runs to the ends — the projections over 20 points scored 2.8 under, the ones under 10 a point over,
      // 2026-27's first week — so his read counts at n / (n + K) of the way from his role, the league's rate a
      // minute at his position group × the minutes behind his rate. K per stat (lib/nba/picks.js COCKTAIL).
      if (CK.pull) for (const [key, m] of Object.entries(minByKey)) {
        const own = ownByKey.get(key); const pfp = pfByKey.get(key); const p = byKey.get(key);
        if (!own || !(m?.base > 0)) continue;
        const games = (pfp?.games || []).filter((x) => x.season === season && (x.type === 'REG' || !x.type));
        const n = games.length;
        if (!n) continue;
        const group = groupOf(p?.pos);
        // His own opportunity a minute this season where PropFinder's rows carry it (usage for points, rebound
        // chances, potential assists: Vincent, 2026-10-29), at the slate's conversion: his role is what he gets the
        // chance to do, not his position's average. The position's rate stands in without it.
        const oppOf = (stat) => {
          const f = CK.opportunity?.[stat]; const conv = roleRates.conv?.[stat];
          if (!f || conv == null) return null;
          let u = 0; let mins = 0; let sum = 0; let k = 0;
          for (const x of games) {
            const o = Number(x[f]); const min = Number(x[coverage.field]);
            if (x[f] == null || !Number.isFinite(o) || !(min > 0)) continue;
            u += f === 'usg' ? o * min : o; mins += min; sum += o; k++;
          }
          return k ? { perMin: (u / mins) * conv, figure: r1(f === 'usg' ? u / mins : sum / k), games: k, field: f, conv } : null;
        };
        const basisOf = { usg: 'usage', rebCh: 'reboundChances', potAst: 'potentialAssists' };
        const stats = Object.keys(CK.pull).sort((a, b) => (MARKETS[a]?.fields?.length || 1) - (MARKETS[b]?.fields?.length || 1));   // the combos on their parts, after them
        // The minutes behind his rate: the recipe's own minutes read where it reads the stat, else the rotation's base.
        const minsOf = (stat) => (CK.recipe && own[stat]?.decMin > 0 ? own[stat].decMin : m.base);
        const baseOf = (K, stat) => ({ w: r3(n / (n + K)), n, K, group, min: r1(minsOf(stat)), from: roleRates.from || null });
        const oppK = (stat) => CK.pullOpportunity?.[stat] ?? CK.pull[stat];
        for (const stat of stats) {
          if (!own[stat]) continue;
          const parts = MARKETS[stat]?.fields?.length > 1 ? MARKETS[stat].fields : null;
          const opp = parts ? null : oppOf(stat);
          if (opp) { own[stat].pull = { ...baseOf(oppK(stat), stat), prior: r1(opp.perMin * minsOf(stat)), perMin: Math.round(opp.perMin * 10000) / 10000, basis: basisOf[opp.field] || opp.field, opp: opp.figure, oppGames: opp.games }; continue; }
          if (parts && parts.every((x) => own[x]?.pull) && parts.some((x) => own[x].pull.basis !== 'position')) {
            own[stat].pull = { ...baseOf(oppK(stat), stat), prior: r1(parts.reduce((a, x) => a + own[x].pull.prior, 0)), perMin: null, basis: 'parts' };
            continue;
          }
          const r = roleRates[stat]?.[group];
          if (r == null) continue;
          own[stat].pull = { ...baseOf(CK.pull[stat], stat), prior: r1(r * minsOf(stat)), perMin: r, basis: 'position' };
        }
      }
      const liftByKey = CK.recipe?.out ? {} : (() => {
        const outs = (absent?.[team] || []).map((a) => ({ ...a, own: ownByKey.get(a.key) || (pfByKey.get(a.key)?.games?.length ? ownOf(pfByKey.get(a.key)) : null) }));
        const active = [...byKey.values()].filter((p) => !isOut(p.injury)).map((p) => ({ key: p.key, games: pfByKey.get(p.key)?.games || [], own: ownByKey.get(p.key) }));
        return CK.vacatedShare > 0 ? vacatedLifts(active, outs, ownRate, { season, seasonMin, share: CK.vacatedShare }) : {};
      })();
      for (const [key, lifts] of Object.entries(liftByKey)) {
        const own = ownByKey.get(key); const wo = woByKey.get(key);
        const keep = wo ? 1 - withoutWeight(wo.n) : 1;
        for (const [stat, x] of Object.entries(lifts)) {
          if (!own?.[stat]) continue;
          // The minutes carry opportunity: what his extra minutes already add of the stat comes off the lift, the role on top stays.
          const f = own[stat].minFactor || 1;
          const byMinutes = f > 1 ? (ownRate({ ...own[stat], minFactor: 1, lift: 0 }) || 0) * (f - 1) : 0;
          const lift = r1(Math.max(0, x.lift * keep - byMinutes));
          if (lift > 0) { own[stat].lift = lift; own[stat].liftFrom = x.from; }
        }
      }
      // The team's expected total tonight is a ceiling on the side's projections, never a lift: its
      // own per-game figure (`totals.for`) through the opponent's environment in all (`totals.against`
      // over the league's average, damped as the position factor); when the active players' own rates
      // (the lifts and the without-teammate splits in) add up to more than the whole team is expected
      // to get, every projection of the side scales down to it (`scale`, 0.5 at the least), the combos
      // on their parts. It never scales up: the pull is odds-only, so the priced players' rates never
      // add up to the whole team, and a factor built to close that gap put ×1.5 on every projection of
      // a thinly priced side — the same ×1.5 on a non-shooter's threes as on the shooters' (Castle at
      // 3.6 threes against a +800 book, 2026-10-27). Who is out tonight reaches the figures through the
      // lifts above, player by player, not through a flat factor. `share` and `minutes` (the players'
      // own minutes over the 240 a team plays, `coverage`) ride along for the hover.
      const tot = defense?.totals || null;
      const R = CK.recipe || null;
      // The teammates out tonight (the recipe's `out`): their production a game (decayed at 10 games) over the team's,
      // (1 + V / T)^b on an active player's rate. In place of the vacated lifts and the minutes factor.
      // Who counts, `outRule`:
      //  - 'last5' (2026-11-03): the out players who played 3 of the team's last 5 games this season at 20+ minutes (a new
      //    absence — an old one is in everyone's own games already), the same factor on every active player.
      //  - 'overlap' (2026-11-09; Vincent, of Reaves's 43 the night Doncic sat: "based on the injury report, adjust the game
      //    script"; docs/audits/2026-11-09-nba-star-out.md): every out player of this season at 20+ minutes a game (3+ games),
      //    his production × the share of the player's own decayed memory (half-life `outHl` = 15 games, his rate's) he took
      //    part in. An absence of three games no longer lifts nobody while the rate still holds his games beside the star, and
      //    a long absence fades as the games without him fill the memory. Player by player: `outRead.byKey`.
      const outRead = (() => {
        if (!R?.out) return null;
        const stats = [...new Set(LADDER_MARKETS.map((m) => defenseKey(m) || m))];
        const prodOf = (all) => {
          const sorted = newestFirst(all); const v = {};
          for (const stat of stats) {
            const dd = 0.5 ** (1 / 10); let w = 1; let x = 0; let ws = 0;
            for (const g of sorted) { if (!REG(g) || !(minOf(g) > 0)) continue; const y = statOf(g, stat); if (y == null) continue; x += w * y; ws += w; w *= dd; if (w < 1e-4) break; }
            if (ws > 0) v[stat] = x / ws;
          }
          return v;
        };
        const Tof = (stat) => {
          const parts = MARKETS[stat]?.fields?.length > 1 ? MARKETS[stat].fields : null;
          return tot?.[team]?.for?.[stat] ?? (parts && parts.every((k) => tot?.[team]?.for?.[k] != null) ? parts.reduce((t, k) => t + tot[team].for[k], 0) : null);
        };
        const multOf = (V) => {
          const mult = {};
          for (const stat of stats) {
            const T = Tof(stat); const b = R.out[stat] ?? R.out.default;
            if (!(T > 0) || !(V[stat] > 0) || b == null) continue;
            mult[stat] = r3((1 + V[stat] / T) ** b);
          }
          return mult;
        };
        if (R.outRule === 'overlap') {
          const outs = [];
          for (const a of absent?.[team] || []) {
            const all = pfByKey.get(a.key)?.games || [];
            const mine = all.filter((x) => x.season === season && REG(x) && minOf(x) > 0);
            if (mine.length < (R.outGames ?? 3) || mine.reduce((t, x) => t + minOf(x), 0) / mine.length < (R.outMin ?? 20)) continue;
            const ids = new Set(all.filter((x) => x.gameId != null && minOf(x) > 0).map((x) => String(x.gameId)));
            if (!ids.size) continue;
            outs.push({ name: a.name, key: a.key, ids, prod: prodOf(all) });
          }
          if (!outs.length) return { names: [], mult: {}, byKey: new Map() };
          const dd = 0.5 ** (1 / (R.outHl ?? 15));
          const per = new Map();
          for (const p of byKey.values()) {
            const rows = newestFirst(pfByKey.get(p.key)?.games || []);
            let w = 1; let ws = 0; const part = outs.map(() => 0);
            for (const g of rows) {
              if (!REG(g) || !(minOf(g) > 0)) continue;
              const id = g.gameId != null ? String(g.gameId) : null;
              if (id) outs.forEach((o, i) => { if (o.ids.has(id)) part[i] += w; });
              ws += w; w *= dd; if (w < 1e-3) break;
            }
            if (!(ws > 0)) continue;
            const V = {}; const overlap = {};
            outs.forEach((o, i) => {
              const sh = part[i] / ws; overlap[o.name] = r3(sh);
              for (const stat of stats) if (o.prod[stat] > 0) V[stat] = (V[stat] || 0) + o.prod[stat] * sh;
            });
            per.set(p.key, { mult: multOf(V), overlap });
          }
          // The side's figure (the hover, the notes): the whole of the out players' production, as a player who shared every game.
          const V = {}; for (const o of outs) for (const stat of stats) if (o.prod[stat] > 0) V[stat] = (V[stat] || 0) + o.prod[stat];
          return { names: outs.map((o) => o.name), mult: multOf(V), byKey: per, rule: 'overlap' };
        }
        const dates = new Set();
        for (const p of byKey.values()) for (const x of pfByKey.get(p.key)?.games || []) if (x.season === season && REG(x) && x.date && minOf(x) > 0) dates.add(String(x.date).slice(0, 10));
        const last5 = new Set([...dates].sort().slice(-5));
        const V = {}; const names = [];
        for (const a of absent?.[team] || []) {
          const all = pfByKey.get(a.key)?.games || [];
          const recent = all.filter((x) => x.date && last5.has(String(x.date).slice(0, 10)) && minOf(x) > 0);
          if (recent.length < 3 || recent.reduce((t, x) => t + minOf(x), 0) / recent.length < 20) continue;
          const v = prodOf(all);
          for (const stat of stats) if (v[stat] != null) V[stat] = (V[stat] || 0) + v[stat];
          names.push(a.name);
        }
        if (!names.length) return { names, mult: {} };
        return { names, mult: multOf(V) };
      })();
      // The out read for one player: his own under the overlap rule, the side's under the last-five rule.
      const outMultOf = (key, stat) => (outRead?.byKey ? outRead.byKey.get(key)?.mult?.[stat] ?? null : outRead?.mult?.[stat] ?? null);
      const scale = {}; const teamProj = {}; let share = null; let minutes = null;
      if (tot?.[team]?.for) {
        const active = [...byKey.values()].filter((p) => !isOut(p.injury));
        // The stats the sport's single-field markets settle on (points, rebounds … / pass, rush,
        // receiving yards …), then the combined markets on their parts.
        const counted = Object.values(MARKETS).filter((m) => !m.yesNo);
        const base = [...new Set(counted.filter((m) => m.fields.length === 1).map((m) => m.fields[0]))];
        const combos = counted.filter((m) => m.fields.length > 1).map((m) => [m.defense || null, m.fields]).filter(([k]) => k);
        // Who counts in the sum (2026-11-05; Vincent: "Jokic 6 rebounds … are you fucking kidding me?"): since the board carries
        // every rostered player (2026-11-02), PropFinder's roster brings players without a game this season (two-way, G League,
        // the long-injured off the report) at last season's minutes, and their rates ran the sum to about twice DEN's total, the
        // floor halving every Nugget. Once the team has three games this season, a player without one does not count. (Counting
        // only the 240 minutes of the expected rotation was tried: on the replay it read 0.06 points and 0.02 rebounds worse.)
        const nThisOf = (p) => (pfByKey.get(p.key)?.games || []).filter((x) => x.season === season && (x.type === 'REG' || !x.type) && Number(x[coverage?.field || 'min']) > 0).length;
        const teamGames = Math.max(0, ...active.map(nThisOf));
        const rotationW = new Map(active.map((p) => [p.key, teamGames >= 3 && nThisOf(p) === 0 ? 0 : 1]));
        // The sum carries each player's teammates-out lift (`ceilingOut`, the cocktail; 2026-11-09): without it a star flagged out
        // dropped the sum under the total, the cut went, and the lift came on top of the rates the cut had been holding down.
        const sumOwn = (stat) => active.reduce((a, p) => a + (rotationW.get(p.key) ?? 1) * (ownRate(ownByKey.get(p.key)?.[stat]) || 0) * (CK.ceilingOut ? outMultOf(p.key, stat) ?? 1 : 1), 0);
        if (coverage?.field && coverage.perGame > 0) {
          const sum = active.reduce((a, p) => { const pfp = pfByKey.get(p.key); return a + (pfp?.games?.length ? ownRate(logAverages(pfp.games, { season, field: coverage.field })) || 0 : 0); }, 0);
          if (sum > 0) { minutes = Math.round(sum * 10) / 10; share = Math.min(1, Math.round((minutes / coverage.perGame) * 1000) / 1000); }
        }
        // `teamCeiling: false` (the cocktail): the expected total stays on the side for the page, nothing is scaled to it.
        const factorOf = (T, S) => (CK.teamCeiling === false || T == null || !(S > 0) || S <= T ? null : Math.round(Math.max(CK.ceilingFloor ?? 0.5, (T / S) ** (CK.ceilingPower ?? 1)) * 1000) / 1000);
        const expected = (stat) => { const f = tot[team].for[stat]; if (f == null) return null; return Math.round(f * (envFactor(tot[opp]?.against?.[stat], defense.leagueFor?.[stat]) ?? 1) * 10) / 10; };
        for (const stat of base) { const T = expected(stat); const S = sumOwn(stat); if (T != null) { teamProj[stat] = T; const f = factorOf(T, S); if (f != null) scale[stat] = f; } }
        for (const [combo, parts] of combos) {
          if (!parts.every((k) => teamProj[k] != null)) continue;
          const T = Math.round(parts.reduce((a, k) => a + teamProj[k], 0) * 10) / 10; const S = parts.reduce((a, k) => a + sumOwn(k), 0);
          teamProj[combo] = T; const f = factorOf(T, S); if (f != null) scale[combo] = f;
        }
      }
      // The opponent's table for the season and each last-N window PropFinder published, every cell
      // carrying the cheat sheet's tile when the sheet has one (its rank, and that rank on PropFinder's spread).
      const windows = {};
      const sheetRanks = sheetDefense?.ranks?.[opp] || null;
      for (const [k, w] of Object.entries(defense?.windows || {})) { const t = tableOf(w.teams?.[opp], w.ranks?.[opp], w.league, w.count, 'propfinder', { lastN: w.lastN, season: w.season || null }, sheetRanks, w.teams); if (t) windows[k] = t; }
      // Last season's full table, the tab the court and the card compare the season table against.
      const priorTable = defense?.prior ? tableOf(defense.prior.teams?.[opp], defense.prior.ranks?.[opp], defense.prior.league, defense.prior.count, 'propfinder', { season: defense.prior.season || null }) : null;
      const allowed = tableOf(defense?.teams?.[opp], defense?.ranks?.[opp], defense?.league, defense?.count, defense?.from || 'propfinder', { ...(Object.keys(windows).length ? { windows } : {}), ...(priorTable ? { prior: priorTable } : {}), ...(sheetRanks ? { sheet: sheetDefense.from === 'sheet' && defense === sheetDefense ? 'same' : 'beside' } : {}) }, sheetRanks, defense?.teams);
      // ---- the recipe's reads for the side (CK.recipe; docs/audits/2026-11-03-nba-stat-drivers.md) ----
      const lgFor = defense?.leagueFor || {};
      // The opponent's figure in all positions over the league's (its season row, or its last ten), shrunk toward 1 at gp / (gp + K):
      // on two seasons of box scores the opponent's total beat its cell at his position for every stat, the split adding nothing on top.
      const allRatio = (stat, win = 'season') => {
        const t = tot?.[opp]; const row = win === 'l10' ? t?.l10?.against : t?.against; const lg = lgFor[stat];
        if (row?.[stat] == null || !(lg > 0)) return null;
        const K = win === 'l10' ? (R?.matchupK ?? 10) / 2 : (R?.matchupK ?? 10);
        const gp = row.held ? 0 : Math.max(0, Number(row.gp) || 0);
        return (gp * (row[stat] / lg) + K) / (gp + K);
      };
      // Its last ten at a position over the league's there, shrunk the same way (the assists' small positional read).
      const posRatio = (stat, pos) => {
        const w = defense?.windows?.l10; const row = w?.teams?.[opp]?.[pos]; const lg = w?.league?.[pos]?.[stat];
        if (row?.[stat] == null || !(lg > 0)) return null;
        const K = (R?.matchupK ?? 10) / 2; const gp = Math.max(0, Number(row.gp) || 0);
        return (gp * (row[stat] / lg) + K) / (gp + K);
      };
      const recipeFactor = (stat, pos) => {
        const spec = R?.matchup?.[stat];
        if (!spec) return null;
        let f = 1; let any = false;
        for (const [k, b] of Object.entries(spec)) {
          const ratio = k === 'season' ? allRatio(stat) : k === 'l10' ? allRatio(stat, 'l10') : k === 'tpa' ? allRatio('tpa') : k === 'posL10' ? posRatio(stat, pos) : null;
          if (!(ratio > 0)) continue;
          f *= ratio ** b; any = true;
        }
        return any ? r3(f) : null;
      };
      // Tonight's starting five against his role (the cocktail's `lineup`; Vincent, 2026-11-07, the 10-rebound nights from a
      // 4–5 projection; docs/audits/2026-11-07-nba-outliers.md): over 2025-26 a player who had started under half of his last
      // ten and started tonight got 1.21–1.30× his projection (24 minutes projected, 28 played), a starter out of the five
      // 0.89–0.92×. The five are RotoWire's (expected, then confirmed; the board's `lineups`), his starts PropFinder's
      // `starter` flag on his game rows (sparse: 1 a start, absent a game off the bench, null a row without the flag — read
      // only when the pull carries the flag at all). `lineupRead(key)` = { factor, role, share, n, status } or null.
      const fiveOf = (() => {
        const t = CK.lineup && lineups?.teams?.[team];
        const names = (t?.starters || []).map((x) => normName(typeof x === 'string' ? x : x?.name)).filter(Boolean);
        return names.length >= 5 ? { keys: new Set(names), status: t.status || null } : null;
      })();
      const flagged = !!fiveOf && pfPlayers.some((x) => (x.games || []).some((y) => y.starter === 1));
      // The minutes the teammates out tonight leave (the lineup's minutes model): the out players who played 3 of the team's last 5
      // games this season at 20+ minutes (outRead's rule), each one's minutes decayed at 10 games, summed.
      const vacMin = (() => {
        if (!fiveOf || !CK.lineup?.model) return 0;
        const dates = new Set();
        for (const p of byKey.values()) for (const x of pfByKey.get(p.key)?.games || []) if (x.season === season && REG(x) && x.date && minOf(x) > 0) dates.add(String(x.date).slice(0, 10));
        const last5 = new Set([...dates].sort().slice(-5));
        let v = 0;
        for (const a of absent?.[team] || []) {
          const all = pfByKey.get(a.key)?.games || [];
          const recent = all.filter((x) => x.date && last5.has(String(x.date).slice(0, 10)) && minOf(x) > 0);
          if (recent.length < 3 || recent.reduce((t, x) => t + minOf(x), 0) / recent.length < 20) continue;
          const dd = 0.5 ** (1 / 10); let w = 1; let x = 0; let ws = 0;
          for (const g of newestFirst(all)) { if (!REG(g) || !(minOf(g) > 0)) continue; x += w * minOf(g); ws += w; w *= dd; if (w < 1e-4) break; }
          if (ws > 0) v += x / ws;
        }
        return v;
      })();
      /**
       * His minutes tonight with and without the starting five (the cocktail's `lineup.model` / `lineup.base`, fitted on 2025-26's
       * box scores, docs/audits/2026-11-07-nba-outliers.md): `dec` his minutes this season decayed at `hl` games (his last ten
       * before his first game), `split` his average in the role tonight (as a starter or off the bench, his last `history`
       * games, shrunk toward `dec` at `splitK`), `vac` the minutes the teammates out leave. Without the five:
       * a + dec · dec + vac · vac; with it: a + dec · dec + split · split + start (in the five) + promoted / demoted + vac · vac.
       */
      const lineupMinutes = (games, inFive, role) => {
        const L = CK.lineup;
        const rows = newestFirst(games).filter((x) => REG(x) && minOf(x) > 0).slice(0, L.history || 40);
        if (!rows.length) return null;
        const mine = rows.filter((x) => x.season === season);
        let dec;
        if (mine.length) { const d = 0.5 ** (1 / (L.hl || 3)); let w = 1; let x = 0; let ws = 0; for (const g of mine) { x += w * minOf(g); ws += w; w *= d; } dec = x / ws; } else { const t = rows.slice(0, 10); dec = t.reduce((a, g) => a + minOf(g), 0) / t.length; }
        const inRole = rows.filter((x) => x.starter !== null && (inFive ? x.starter === 1 : x.starter !== 1));
        const K = L.splitK ?? 3;
        const split = (inRole.reduce((a, g) => a + minOf(g), 0) + K * dec) / (inRole.length + K);
        const m = L.model; const b = L.base;
        const withFive = m.a + m.dec * dec + m.split * split + (inFive ? m.start : 0) + (role === 'promoted' ? m.promoted : 0) + (role === 'demoted' ? m.demoted : 0) + m.vac * vacMin;
        const without = b.a + b.dec * dec + b.vac * vacMin;
        return { tonight: r1(Math.max(0, withFive)), before: r1(Math.max(0, without)), dec: r1(dec), split: r1(split), vac: r1(vacMin) };
      };
      const lineupRead = (key, out) => {
        if (!fiveOf || !flagged || out) return null;
        const games = pfByKey.get(key)?.games || [];
        // His starts this season only (Vincent, 2026-11-13: "Off the bench tonight" on Jrue Holiday and Cam Spencer, who
        // started 0 and 1 of their last 10 per ESPN): without the season's own flagged rows the last ten reached into last
        // season, when both started, and read them as demoted. Fewer than `min` flagged games this season reads no role.
        const rows = newestFirst(games).filter((x) => REG(x) && minOf(x) > 0 && x.starter !== null && (season == null || x.season === season)).slice(0, CK.lineup.games || 10);
        if (rows.length < (CK.lineup.min ?? 5)) return null;
        const starts = rows.filter((x) => x.starter === 1).length; const share = r3(starts / rows.length);
        const inFive = fiveOf.keys.has(key);
        const role = inFive && share < 0.5 ? 'promoted' : !inFive && share >= 0.5 ? 'demoted' : null;
        if (!role) {
          if (!inFive && CK.lineup.bench && CK.lineup.model) {
            const mm = lineupMinutes(games, false, null);
            if (mm && mm.before > 0) {
              const [lo] = CK.lineup.clip || [0.6, 1.6];
              const factor = r3(Math.min(1, Math.max(lo, mm.tonight / mm.before)));
              return { factor, role: 'bench', share, n: rows.length, status: fiveOf.status, ...(factor < 1 ? { minutes: mm } : {}) };
            }
          }
          return { factor: 1, role: inFive ? 'starter' : 'bench', share, n: rows.length, status: fiveOf.status };
        }
        // The minutes model: his projection × his minutes with the five over his minutes without it (clipped to `clip`);
        // without a model the flat up / down.
        if (CK.lineup.model) {
          const mm = lineupMinutes(games, inFive, role);
          if (mm && mm.before > 0) {
            const [lo, hi] = CK.lineup.clip || [0.6, 1.6];
            return { factor: r3(Math.min(hi, Math.max(lo, mm.tonight / mm.before))), role, share, n: rows.length, status: fiveOf.status, minutes: mm };
          }
        }
        return { factor: r3(role === 'promoted' ? 1 + (CK.lineup.up || 0) : 1 - (CK.lineup.down || 0)), role, share, n: rows.length, status: fiveOf.status };
      };
      // Who is not expected to play tonight (`idleGate`, the cocktail; Vincent, 2026-11-10: "I see a lot of players that are not
      // playing still listed … I only need the players listed that will be playing"): since 2026-11-02 the board carries every
      // rostered player, and the two-way, G League and end-of-bench players off the report stayed on every list. Idle: the team
      // has 3+ games this season, he averaged under `IDLE_MIN` minutes over its last five (a game he sat counts 0), no book
      // prices him, he is not in tonight's five, and he is no regular back from an absence (20+ a game in his games this season,
      // 3+ games). Over ESPN's box scores of 2024-25 to this season (the roster as every player seen with the team): the full
      // roster lists 89.5k player-nights, half of them under 10 minutes; the gate lists 60.3k, and of the players who did play
      // 10+ it hides 4.9% (before the five and the book's lines, which keep most of those). A flag for the views; no number reads it.
      const IDLE_MIN = 5;
      const recentIds = (() => {
        const seen = new Map();
        for (const p of byKey.values()) for (const x of pfByKey.get(p.key)?.games || []) {
          if (x.season !== season || !REG(x) || !(minOf(x) > 0) || x.gameId == null) continue;
          const id = String(x.gameId); const c = seen.get(id) || { n: 0, date: String(x.date || '') }; c.n += 1; seen.set(id, c);
        }
        // A team game has most of the roster in it; a game of a player's former team this season does not.
        return [...seen].filter(([, c]) => c.n >= 3).sort((a, b) => a[1].date.localeCompare(b[1].date)).slice(-5).map(([id]) => id);
      })();
      const idleOf = (key, out) => {
        if (!CK.idleGate || out || recentIds.length < 3) return false;
        if (fiveOf?.keys?.has(key)) return false;
        const pfp = pfByKey.get(key);
        if ((pfp?.props || []).some((x) => x.line != null)) return false;
        const rows = (pfp?.games || []).filter((x) => x.season === season && REG(x) && minOf(x) > 0);
        if (rows.length >= 3 && rows.reduce((t, x) => t + minOf(x), 0) / rows.length >= 20) return false;
        const byId = new Map(rows.filter((x) => x.gameId != null).map((x) => [String(x.gameId), minOf(x)]));
        return recentIds.reduce((t, id) => t + (byId.get(id) || 0), 0) / recentIds.length < IDLE_MIN;
      };
      // The learned read (the binding's `learned`, lib/nba/model.js; the trees come in as `model` on buildBoard's arguments, the
      // replay's as the cocktail's): every player's features need his team's other players — their logs and who plays tonight.
      const learnOn = !!learned && !!(learnedModel || CK.modelFeatures);
      const mates = learnOn ? [...byKey.values()].map((p) => ({ key: p.key, playing: !isOut(p.injury) && !idleOf(p.key, isOut(p.injury)), games: pfByKey.get(p.key)?.games || [] })) : null;
      const players = [...byKey.values()].map((p) => {
        const d = slots.get(p.key);
        const pfp = pfByKey.get(p.key);
        const own = ownByKey.get(p.key) || {};
        const wo = woByKey.get(p.key) || null;
        const ladders = {};
        // The ladders the edges read where the book's line moved the centre (`lineBlend`): the board's own number, before
        // the line (2026-11-24: the blend halves every disagreement with the book, and the disagreements are the edge).
        const edgeLadders = {};
        // The environment for the ladder: the matchup at his spot (the depth-chart slot when the table has it, else his
        // position; G → SG, F → SF) on the season table: the cheat sheet's tile and PropFinder's value blended (`matchupOf`).
        const envPos = envPosFor(d?.slot, p.pos, defense?.teams?.[opp] || sheetDefense?.ranks?.[opp] || null, d?.depth);
        const posMatchup = (stat) => matchupOf(allowed?.rows?.[envPos]?.[stat] || null, allowed?.league?.[envPos]?.[stat] ?? null, allowed?.count || 30, dampOf(allowed, envPos));
        // The recipe's matchup: the opponent in all positions (× its 3PA allowed for threes and assists, its last ten at his spot
        // for assists), the cheat sheet's tile at his spot in full beside it (projection.js matchupOf's rule); a combo on its parts,
        // weighted by his own rates; a stat the recipe does not name keeps the cell at his position.
        const recipeMatchup = (stat) => {
          const f = recipeFactor(stat, envPos);
          if (f == null) return null;
          const sheet = matchupOf(allowed?.rows?.[envPos]?.[stat] || null, allowed?.league?.[envPos]?.[stat] ?? null, allowed?.count || 30, null).sheet;
          return { factor: sheet != null ? r3(1 + ((sheet - 1) + (f - 1)) / 2) : f, pf: f, sheet, from: sheet != null ? 'blend' : 'team' };
        };
        const matchupFor = (market) => {
          const stat = defenseKey(market);
          if (R?.matchup) {
            const parts = MARKETS[stat]?.fields?.length > 1 ? MARKETS[stat].fields : null;
            if (!parts) { const m = recipeMatchup(stat); if (m) return m; } else {
              // A combo on its parts, only when a part reads the recipe (else the combo's own cell, as before).
              const ms = parts.map((x) => [x, recipeMatchup(x)]);
              if (ms.some(([, m]) => m)) {
                let num = 0; let den = 0;
                for (const [x, m0] of ms) { const w = ownRate(own[x]) || 0; const m = m0 || posMatchup(x); if (w > 0 && m.factor != null) { num += w * m.factor; den += w; } }
                if (den > 0) return { factor: r3(num / den), pf: r3(num / den), sheet: null, from: 'team' };
              }
            }
          }
          return posMatchup(stat);
        };
        const envOf = (market) => matchupFor(market).factor;
        // How good the matchup is at his spot, for the ceiling read (the cocktail's reach; projection.js reachOf).
        const reachFor = (market) => { const stat = defenseKey(market); return reachOf(allowed?.rows?.[envPos]?.[stat] || null, allowed?.count || 30, CK.reachK ? { gp: allowed?.rows?.[envPos]?.gp ?? null, k: CK.reachK } : null); };
        // His range tonight per market: the expected figure (the ladder's centre), the floor and the
        // ceiling (the quartiles of his distribution: he lands between them half the nights), and the
        // book's main rung with his chance of clearing it. The arithmetic rides along (`rate` × `matchup`
        // × `team` = `exp`, `env` their product) so every view spells out the same figure: the court's
        // chip, the Tonight table, the shuffle's Expected and the card show this projection and no other.
        const ranges = {};
        const lu = lineupRead(p.key, isOut(p.injury));
        const luM = lu && lu.factor !== 1 ? lu.factor : null;
        const feats = learnOn && pfp?.games?.length ? learned.features({ games: pfp.games, season, pos: p.pos, starter: fiveOf ? fiveOf.keys.has(p.key) : null, mates: mates.filter((m) => m.key !== p.key) }) : null;
        const preds = feats && learnedModel ? learned.read(learnedModel, feats) : null;
        const blended = {};   // stat → { before, after }: the board's projection and the blend, for the combos on their parts
        const oppBy = {};     // stat → { before, after }: the projection and his opportunity read, for the combos on their parts
        if (pfp?.games?.length) for (const market of LADDER_MARKETS) {
          const stat = defenseKey(market); const pos = envOf(market); const team = scale[stat]; const outM = outMultOf(p.key, stat);
          let env = pos == null && team == null && outM == null && luM == null ? null : Math.round((pos ?? 1) * (team ?? 1) * (outM ?? 1) * (luM ?? 1) * 1000) / 1000;
          const lift = own[stat]?.lift || 0; const minFactor = own[stat]?.minFactor || 1;
          const ladderArgs = { market, season, prop: (pfp.props || []).find((x) => x.market === market) || null, opp, without: wo, lift, minFactor, pull: own[stat]?.pull || null, cal: rungFit(calibration, market), anchor: rungAnchor(calibration, market), reach: reachFor(market), trust: marketTrust(calibration, market, CK.marketRead || null) };
          let l = ladderOf(pfp.games, { ...ladderArgs, env });
          if (!l.length) continue;
          // The learned read blended in: the ladder is built again on the environment × the blend's factor, so the centre, the
          // rungs, the range and the shuffle (which reads the ladder's `env`) all carry it. A combo moves by its parts.
          let mdl = null;
          if (preds && l[0].proj > 0) {
            const parts = MARKETS[market]?.fields?.length > 1 ? MARKETS[market].fields : null;
            let f = null;
            if (!parts) f = preds[stat] != null ? learned.factor(learnedModel, stat, l[0].proj, preds[stat]) : null;
            else if (parts.every((x) => blended[x])) { const b0 = parts.reduce((t, x) => t + blended[x].before, 0); f = b0 > 0 ? Math.round((parts.reduce((t, x) => t + blended[x].after, 0) / b0) * 1000) / 1000 : null; }
            if (f != null && f !== 1) {
              const before = l[0].proj; const env2 = Math.round((env ?? 1) * f * 1000) / 1000;
              const l2 = ladderOf(pfp.games, { ...ladderArgs, env: env2 });
              if (l2.length) { l = l2; env = env2; mdl = { factor: f, before, ...(parts ? {} : { pred: Math.round(preds[stat] * 100) / 100 }) }; }
            }
            if (!parts) blended[stat] = { before: mdl ? mdl.before : l[0].proj, after: l[0].proj };
          }
          // His opportunity (PropFinder's usage, rebound chances, potential assists: `oppRatioOf`), a combo on its parts. Read on
          // every player-game for the scorecard (`opp`, its predictor rows), and moving the centre `w` of the way to it where the
          // graded nights learned a weight that beats the projection (calibration.js fitOpportunity; 0 until they do).
          let oppRead = null;
          if (CK.opportunityRead && l[0].proj > 0) {
            const parts = MARKETS[market]?.fields?.length > 1 ? MARKETS[market].fields : null;
            let ratio = null; let info = null;
            if (!parts) { info = oppRatioOf(pfp.games, stat); ratio = info?.ratio ?? null; if (ratio != null) oppBy[stat] = { before: l[0].proj, after: l[0].proj * ratio }; }
            else if (parts.every((x) => oppBy[x] || blended[x])) {
              const b0 = parts.reduce((t, x) => t + (oppBy[x]?.before ?? blended[x]?.after ?? 0), 0); const a0 = parts.reduce((t, x) => t + (oppBy[x]?.after ?? blended[x]?.after ?? 0), 0);
              if (b0 > 0 && parts.some((x) => oppBy[x])) ratio = r3(a0 / b0);
            }
            if (ratio != null) {
              const w = opportunityWeight(calibration, market);
              oppRead = { ratio, read: r1(l[0].proj * ratio), w, ...(info ? { opp: info.opp, conv: info.conv, league: info.league, games: info.games, field: info.field } : { parts }) };
              const f = w > 0 ? r3(1 + w * (ratio - 1)) : 1;
              if (f !== 1) {
                const env2 = Math.round((env ?? 1) * f * 1000) / 1000;
                const l2 = ladderOf(pfp.games, { ...ladderArgs, env: env2 });
                if (l2.length) { oppRead.before = l[0].proj; l = l2; env = env2; }
              }
            }
          }
          // The book's line (the cocktail's `lineBlend`; docs/audits/2026-11-13-nba-odds.md): where a book prices his main line near
          // even, that line is a projection of its own, and for points and PRA a better one than the board's. The centre moves
          // `lineBlend[market]` of the way to it, the ladder built again on it.
          let lineRead = null;
          const lb = lineBlend?.[market];   // `lineBlend: false` on buildBoard's arguments reads the board without it
          if (lb > 0 && l[0].proj > 0) {
            const mr = l.find((r) => r.main && r.odds != null) || null;
            // `by[market]` overrides the band and reads the line with its price (2026-12-01, points: a −180 over at 19.5 says the
            // book's middle sits above 19.5; docs/audits/2026-12-01-nba-points-delta.md).
            const spec = lineBlend.by?.[market] || null;
            const [lo, hi] = spec?.band || lineBlend.band || [-160, 130];
            const centre = mr ? lineCentre(mr, spec?.price, l[0].sd) : null;
            // A line far from his own figure is not his game line (2026-11-24: a 9.5 put Gilgeous-Alexander from 31.1 to 21.7 on
            // Nov 6, and a tenth of the blended lines sat under 0.7× the board's; docs/audits/2026-11-24-nba-projections.md).
            const [rLo, rHi] = lineBlend.ratio || [0, Infinity];
            const near = mr && centre / l[0].proj >= rLo && centre / l[0].proj <= rHi;
            if (mr && near && ((mr.odds <= -100 && mr.odds >= lo) || (mr.odds >= 100 && mr.odds <= hi))) {
              const before = l[0].proj;
              const f = Math.round(Math.max(0.7, Math.min(1.4, ((1 - lb) * before + lb * centre) / before)) * 1000) / 1000;
              if (f !== 1) {
                const env2 = Math.round((env ?? 1) * f * 1000) / 1000;
                const l2 = ladderOf(pfp.games, { ...ladderArgs, env: env2 });
                if (l2.length) { edgeLadders[market] = l; l = l2; env = env2; lineRead = { factor: f, before, line: mr.line, odds: mr.odds, ...(centre !== mr.line ? { centre } : {}) }; }
              }
            }
          }
          // The PRA-from-parts experiment (the cocktail's `experiments.praFromParts`, lib/model-flags.js; the audit of 2026-12-04):
          // PRA's centre is the points, rebounds and assists centres as they ended above (learned read, opportunity and line
          // blend in each), its ladder built again on that centre by the same distribution (ladderOf at the environment that
          // puts the centre there), so PRA's own learned, opportunity and line steps drop out. `shadow` keeps it beside
          // PRA's own figure (`ranges.pra.x`), `on` publishes it and keeps PRA's own there; the edge then reads it as is.
          let praX = null;
          if (praMode !== 'off' && market === 'pra' && l[0].proj > 0) {
            const parts = MARKETS[market].fields;
            if (parts.every((x) => ranges[x]?.exp != null)) {
              const target = r1(parts.reduce((t, x) => t + ranges[x].exp, 0));
              let envX = env ?? 1; let lx = l;
              // The centre is base (rate × env, to a tenth) plus the ceiling read's share of base: env scaled to the ratio,
              // a second pass for the tenths.
              for (let i = 0; i < 4 && target > 0 && lx.length && lx[0].proj > 0 && Math.abs(lx[0].proj - target) >= 0.05; i++) {
                envX = Math.round(envX * (target / lx[0].proj) * 10000) / 10000;
                lx = ladderOf(pfp.games, { ...ladderArgs, env: envX });
              }
              if (lx.length && lx[0].proj > 0) praX = { l: lx, env: envX, target, parts: Object.fromEntries(parts.map((x) => [x, ranges[x].exp])) };
            }
          }
          let praModel = null;
          if (praX && praMode === 'on') {
            praModel = { l, env, edge: edgeLadders[market] || null };
            l = praX.l; env = praX.env; delete edgeLadders[market];
          }
          ladders[market] = l;
          const main = l.find((r) => r.main) || null;
          const mf = matchupFor(market);
          ranges[market] = { exp: l[0].proj, base: l[0].base, reach: l[0].reach ? { ...l[0].reach, count: allowed?.count || null } : null, w: own[stat]?.w || null, floor: l[0].tail === 'count' ? countQuantile(0.25, l[0].proj, l[0].sd) : Math.max(0, Math.round(l[0].proj - 0.6745 * l[0].sd)), ceiling: l[0].tail === 'count' ? countQuantile(0.75, l[0].proj, l[0].sd) : Math.round(l[0].proj + 0.6745 * l[0].sd), line: main?.line ?? null, p: main?.p ?? null, raw: main?.raw ?? null, odds: main?.odds ?? null, ...(main?.marketRead ? { underOdds: main.underOdds ?? null, noVig: main.noVig, books: main.books || 0, own: main.own ?? null, marketRead: main.marketRead } : {}), rate: l[0].rate, matchup: pos ?? null, matchupFrom: mf.from ? { pf: mf.pf, sheet: mf.sheet, from: mf.from, ...(mf.weight != null ? { raw: mf.raw, weight: mf.weight, gp: mf.gp } : {}) } : null, team: team ?? null, out: outM, outFrom: outM ? outRead.names : null, lineup: luM, env, lift: lift || null, liftFrom: lift ? own[stat].liftFrom : null, minutes: minFactor !== 1 ? minFactor : null, pull: own[stat]?.pull || null, ...(mdl ? { model: mdl } : {}), ...(oppRead ? { opp: oppRead } : {}), ...(lineRead ? { lineRead } : {}), volume: own[stat]?.volume ? { att: ownRate(own[stat].volume.att), pct: own[stat].volume.pct, pctSeason: own[stat].volume.pctSeason, pctLong: own[stat].volume.pctLong, attN: own[stat].volume.attN } : null };
          if (praX) {
            // Both reads on the range: `x.model` PRA's own (its ladder's centre and main rung; `own` the main rung before the
            // line blend moved it, what the edge reads), `x.parts` the centre from the parts; the published one is the mode's.
            const read = (lad, edgeLad = null) => {
              const mr = lad.find((r) => r.main) || null; const er = edgeLad ? edgeLad.find((r) => r.main) || null : mr;
              const pick = er && er.p != null ? edgePickOf(er, market) : null;
              return { exp: lad[0].proj, sd: lad[0].sd, env: lad[0].env ?? null, line: mr?.line ?? null, p: mr?.p ?? null, raw: mr?.raw ?? null, own: er ? er.own ?? er.p : null, odds: mr?.odds ?? null, underOdds: mr?.underOdds ?? null, pick: pick ? { side: pick.side, p: pick.p, edge: pick.edge } : null };
            };
            const modelLad = praModel ? praModel.l : l; const modelEdge = praModel ? praModel.edge : edgeLadders[market] || null;
            ranges[market].x = { mode: praMode, from: praX.parts, target: praX.target, model: read(modelLad, modelEdge), parts: read(praX.l) };
            if (praModel) { delete ranges[market].model; delete ranges[market].lineRead; if (ranges[market].opp) ranges[market].opp = { ...ranges[market].opp, w: 0, before: undefined }; }
          }
        }
        const avg = { ...p.avg };
        for (const [stat, a] of Object.entries(own)) if (avg[stat] == null && a.season != null) avg[stat] = a.season;
        // His averages at tonight's venue and against tonight's opponent, per ladder market (Vincent, 2026-11-01: once the
        // matchup is confirmed, "how many points / rebounds / assists the player can actually get based on his stats
        // (home / away / h2h)"): this season's regular-season games (his last `seasonCap` standing in until he has three).
        const splits = pfp?.games?.length ? venueSplits(pfp.games, { season, opp, venue: g.home === team ? 'H' : 'A' }) : null;
        // A role changed by the starting five: his minutes tonight are the lineup's (the card, the Min column, the thin gate).
        const roleChanged = lu?.role === 'promoted' || lu?.role === 'demoted';
        const minutesOn = (map) => (roleChanged && lu?.minutes ? { ...(map[p.key] || {}), tonight: lu.minutes.tonight, lineup: { ...lu.minutes, role: lu.role, status: lu.status } } : map[p.key] || null);
        const thinAt = (m) => (coverage ? m?.tonight != null && m.tonight < MIN_MINUTES : false);
        // The vacated-minutes experiment: both reads kept, the flag's `on` publishes the half one (minutes shown, thin gate).
        const minutesModel = minutesOn(minByKey);
        const minutesHalf = minHalf ? minutesOn(minHalf) : null;
        const minutesRead = halfMode === 'on' && minutesHalf ? minutesHalf : minutesModel;
        const minutesTonight = minutesRead?.tonight ?? null;
        const halfX = minHalf ? { mode: halfMode, model: { tonight: minutesModel?.tonight ?? null, vacated: minutesModel?.vacated ?? null, thin: thinAt(minutesModel) }, half: { tonight: minutesHalf?.tonight ?? null, vacated: minutesHalf?.vacated ?? null, thin: thinAt(minutesHalf) } } : null;
        const lastLog = pfp?.games?.length ? [...pfp.games].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null : null;
        return {
          ...p, avg, own, ladders, ...(Object.keys(edgeLadders).length ? { edgeLadders } : {}), ranges, scale, splits, ...(feats && CK.modelFeatures ? { modelFeats: feats } : {}), minutes: minutesRead && halfX ? { ...minutesRead, x: halfX } : minutesRead, slot: d?.slot || null, depth: d?.depth || null, envPos, ...(lu ? { lineup: lu } : {}),
          // The minutes gate (the NBA; lib/picks/value.js MIN_MINUTES): a player projected under it is `thin`, his plays demoted to
          // marginal; `b2b` when his newest log is dated the night before the slate (a load-management risk, a badge).
          ...(idleOf(p.key, isOut(p.injury)) ? { idle: true } : {}),
          thin: coverage ? minutesTonight != null && minutesTonight < MIN_MINUTES : false, b2b: playedLastNight(lastLog, slateDate, opp),
          injuryDetail: pfp?.injuryDetail || null, injuryFrom: pfp?.injuryFrom || null, injuryRaw: pfp?.injuryRaw || null, injuryDate: pfp?.injuryDate || null, injuryStale: pfp?.injuryStale || null, out: isOut(p.injury), health: healthOf(p.injury, pfp?.injuryDetail),
          without: wo ? { absent: wo.absent, names: shortNames(wo.absent), n: wo.n, weight: withoutWeight(wo.n) } : null,
          plays: p.plays.sort((a, b) => b.p - a.p),
        };
      })
        .sort((a, b) => (a.depth || 99) - (b.depth || 99) || (b.plays.length ? 1 : 0) - (a.plays.length ? 1 : 0) || (b.plays[0]?.p ?? 0) - (a.plays[0]?.p ?? 0) || a.player.localeCompare(b.player));
      // Who is out for the team tonight (PropFinder's injury report, lib/picks/injuries.js), listed above the opponent's table.
      const outList = (absent?.[team] || []).map((a) => ({ id: a.id ?? null, name: a.name, key: a.key, status: a.status, detail: a.detail ?? null, pos: a.pos ?? null }));
      // What the opponent gives up a game in all positions (PropFinder's Opponent · All row), ranked over the teams (1 = the most),
      // with the league's figure: the recipe's matchup for points, rebounds, assists and threes (its threes attempted allowed),
      // and the Games tab's line beside the position's cell.
      const against = (() => {
        const row = tot?.[opp]?.against; if (!row) return null;
        const outA = {};
        for (const [k, v] of Object.entries(row)) {
          if (v == null || ['gp', 'season', 'prior', 'priorSeason', 'lastN', 'held', 'short'].includes(k) || !Number.isFinite(Number(v))) continue;
          const col = Object.values(tot).map((t) => t?.against?.[k]).filter((x) => x != null);
          outA[k] = { value: v, rank: 1 + col.filter((x) => x > v).length, count: col.length, league: lgFor[k] ?? null, l10: tot[opp].l10?.against?.[k] ?? null };
        }
        return { gp: row.gp ?? null, held: !!row.held, stats: outA };
      })();
      out[team] = { team, opp, venue: g.home === team ? 'H' : 'A', players, lineup: slots.size ? 'propfinder' : null, allowed, ...(against ? { against } : {}), out: outList, ...(outRead?.names?.length ? { outRead: { names: outRead.names, mult: outRead.mult, ...(outRead.rule ? { rule: outRead.rule } : {}) } } : {}), scale, teamProj, share, minutes, teamFor: tot?.[team]?.for ? Object.fromEntries(Object.entries(tot[team].for).filter(([k]) => !['gp', 'season', 'prior', 'priorSeason', 'lastN', 'held'].includes(k))) : null };
    }
    return out;
  }

  function gameOf(games, c) {
    if (c.team) { const g = games.find((x) => x.away === c.team || x.home === c.team); if (g) return g; }
    if (c.opp) { const g = games.find((x) => x.away === c.opp || x.home === c.opp); if (g) return g; }
    return null;
  }

  /** The notes under the board, written from the plays: the richest game, the softest spots, thin games, the sources. */
  function buildNotes({ games, plays, sheets, pf, defense }) {
    const notes = [];
    const over = plays.filter((x) => x.p >= x.floor && !x.steep);
    const byGame = games.map((g) => ({ g, n: over.filter((x) => x.game === g.id).length })).sort((a, b) => b.n - a.n);
    if (byGame[0]?.n) notes.push(`Richest game: ${byGame[0].g.away} @ ${byGame[0].g.home} with ${byGame[0].n} play${byGame[0].n === 1 ? '' : 's'} over the floor.`);
    const best = [...over].sort((a, b) => (b.edge ?? -9) - (a.edge ?? -9)).filter((x) => x.edge > 0).slice(0, 3);   // a price past the chance is no best price
    if (best.length) notes.push(`Best prices: ${best.map((x) => `${x.player} ${x.side === 'under' ? 'under' : x.side === 'yes' ? '' : 'over'} ${x.side === 'yes' ? '' : `${x.line} `}${x.label} (${Math.round(x.p * 100)}% at ${x.odds > 0 ? `+${x.odds}` : x.odds}, +${Math.round(x.edge * 100)} pts)`).join('; ')}.`);
    const soft = {};
    for (const x of over) if (x.spot?.soft) soft[`${x.opp} to ${x.pos}s`] = (soft[`${x.opp} to ${x.pos}s`] || 0) + 1;
    const softest = Object.entries(soft).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (softest.length) notes.push(`Softest spots: ${softest.map(([k, n]) => `${k} (${n})`).join(', ')}, from what each defense allows per position this season (PropFinder).`);
    if (pf && sheets.length) {
      const backed = over.filter((x) => x.pfBacked);
      const confirmed = backed.filter((x) => x.confirmed);
      const sheetOnly = over.filter((x) => !x.pfBacked);
      notes.push(`PropFinder first: ${backed.length} play${backed.length === 1 ? '' : 's'} over the floor from its logs and lines, ${confirmed.length} of them also on a cheat sheet (✓)${sheetOnly.length ? `; ${sheetOnly.length} sheet-only play${sheetOnly.length === 1 ? '' : 's'} listed behind them` : ''}.`);
    }
    const hot = over.filter((x) => x.form === 'hot').slice(0, 4);
    if (hot.length) notes.push(`Running hot: ${hot.map((x) => `${x.player} (${x.label}, ${Math.round(x.rates.l5 * 100)}% of his last ${x.rates.l5N})`).join(', ')}. Colour only: the chance already carries the rate.`);
    // The injury report: who is out tonight (their lines off the tables) and the reads it moved.
    const outRows = (pf?.data?.injuries?.rows || []).filter((r) => isOut(r.status) && !r.stale && games.some((g) => g.away === r.team || g.home === r.team));
    const fromBox = (pf?.data?.injuries?.rows || []).filter((r) => r.stale?.boxscore && games.some((g) => g.away === r.team || g.home === r.team));
    if (outRows.length) notes.push(`Out tonight (PropFinder’s injury report${outRows.some((r) => r.boxscore) ? ', and the box score for who did not play' : ''}): ${outRows.slice(0, 12).map((r) => `${r.name} (${r.team}, ${r.status}${r.detail ? `, ${r.detail}` : ''})`).join('; ')}${outRows.length > 12 ? ` and ${outRows.length - 12} more` : ''}. Their lines stay off the tables.`);
    else if (pf?.data?.injuries?.rows?.length) notes.push('Nobody on the slate is out on PropFinder’s injury report.');
    if (fromBox.length) notes.push(`Played despite the report: ${fromBox.map((r) => `${r.name} (${r.team}, listed ${r.status})`).join('; ')}. The box score settles who played; the listing is left aside.`);
    // ESPN's league injury feed over PropFinder's report (lib/picks/injuries.js applyEspnInjuries): the players it moved.
    const espnMoved = (pf?.data?.players || []).filter((p) => p.injuryFrom === 'espn' && p.injuryListed && games.some((g) => g.away === p.team || g.home === p.team));
    if (espnMoved.length) notes.push(`ESPN’s injury feed (${pf?.data?.injuries?.espnAt ? `read ${String(pf.data.injuries.espnAt).slice(0, 16).replace('T', ' ')}` : 'the newer word'}): ${espnMoved.slice(0, 12).map((p) => `${p.name} (${p.team}) ${p.injury ? `${p.injury}${p.injuryDetail ? `, ${p.injuryDetail}` : ''}` : 'in'}, PropFinder had him ${p.injuryListed.status}`).join('; ')}${espnMoved.length > 12 ? ` and ${espnMoved.length - 12} more` : ''}.`);
    // Each player's likeliest play (the Map keeps a key's last write, so the lowest chance goes in first); none with the
    // cocktail's `withoutSplit` off, where no read moved.
    const wo = CK.withoutSplit === false ? [] : [...new Map(plays.filter((x) => x.without).sort((a, b) => a.p - b.p).map((x) => [x.key, x])).values()].sort((a, b) => b.without.n - a.without.n).slice(0, 6);
    if (wo.length) notes.push(`Without-teammate reads: ${wo.map((x) => `${x.player} w/o ${x.without.names.join(' + ')} (${x.without.n} game${x.without.n === 1 ? '' : 's'}: ${Math.round(x.without.rate * 100)}% ${x.side === 'under' ? 'under ' : x.side === 'yes' ? '' : x.side === 'no' ? 'no ' : 'over '}${x.side === 'yes' || x.side === 'no' ? '' : `${x.line} `}${x.label}, ${x.without.avg ?? '—'} a game)`).join('; ')}. The season read moves toward the split at n / (n + 8).`);
    // The production the out players leave: who picks up what, the three biggest lifts a side.
    const lifted = [];
    const single = new Set(Object.values(MARKETS).filter((m) => !m.yesNo && m.fields.length === 1).map((m) => m.fields[0]));   // the plain stats, not the combos on top of them
    for (const g of games) for (const side of Object.values(g.sides || {})) {
      const rows = [];
      for (const p of side.players || []) for (const [stat, o] of Object.entries(p.own || {})) if (single.has(stat) && o?.lift > 0) rows.push({ player: p.player, stat, lift: o.lift, from: shortNames((o.liftFrom || []).map((name) => ({ name }))) });
      rows.sort((a, b) => b.lift - a.lift);
      if (rows.length) lifted.push(`${side.team}: ${rows.slice(0, 3).map((r) => `${r.player} +${r.lift} ${r.stat} (${r.from.join(' + ')} out)`).join(', ')}`);
    }
    if (lifted.length) notes.push(`Vacated production: ${lifted.join('; ')}. An out player’s own rate, for the share of a teammate’s games he was part of, ${Math.round(CK.vacatedShare * 100)}% of it to the priced players by their own rates; a teammate’s without split speaks first, and what his extra minutes already add comes off it.`);
    // The rotation: the minutes that moved most tonight, up or down, three a side.
    const moved = [];
    for (const g of games) for (const side of Object.values(g.sides || {})) {
      const rows = (side.players || []).filter((p) => p.minutes && p.minutes.factor !== 1 && Math.abs(p.minutes.tonight - p.minutes.base) >= 2).sort((a, b) => Math.abs(b.minutes.tonight - b.minutes.base) - Math.abs(a.minutes.tonight - a.minutes.base));
      if (rows.length) moved.push(`${side.team}: ${rows.slice(0, 3).map((p) => `${p.player} ${p.minutes.tonight} min (${p.minutes.base} behind his rate${p.minutes.vacated ? `, +${p.minutes.vacated} with ${shortNames(p.minutes.from.map((name) => ({ name }))).join(' + ')} out` : ''}) × ${p.minutes.factor}`).join(', ')}`);
    }
    if (moved.length) notes.push(`Rotation: ${moved.join('; ')}. His last five blended into the minutes behind his rate, the out players’ minutes to the ones who play; the factor rides on every rate of his.`);
    const thin = games.filter((g) => !g.plays).map((g) => `${g.away} @ ${g.home}`);
    if (thin.length) notes.push(`No plays yet in ${thin.length > 5 ? `${thin.length} games (${thin.slice(0, 4).join(', ')} and ${thin.length - 4} more)` : thin.join(', ')}: no cheat-sheet row or PropFinder line for either team.`);
    const src = [];
    if (sheets.length) src.push(`${sheets.length} cheat sheet${sheets.length === 1 ? '' : 's'} (${sheets.map((s) => s.fileName).join(', ')})`);
    if (pf?.at) src.push(`PropFinder pulled ${new Date(pf.at).toUTCString().replace(' GMT', ' UTC')} (${(pf.data?.players || []).length} players, ${defense?.count || 0} defenses)`);
    if (!src.length) notes.push('No data yet for this slate: drop the cheat sheets under Data sources or pull PropFinder.');
    else notes.push(`Sources: ${src.join('; ')}. The chance is a hit-rate read (last 5 / last 10 / season, shrunk toward the book’s price), the price under it the break-even.`);
    return notes;
  }

  /**
   * A play on a line the market read printed (the cocktail's `marketRead`): the rung's chance for its side, so the tables, the
   * strips, the best bets and the Mispriced tab read one chance a line. The play's own read (his hit rates shrunk toward the
   * price, `chanceOf`) has the price in it; the rung's stated chance does not, and the market read is fitted on it. `raw` keeps
   * the play's stated chance (what its calibration learns from), `own` the board's own chance of the side, `noVig` the books'.
   */
  function marketReadPlay(x, sp) {
    if (x.side !== 'over' && x.side !== 'under') return;
    const r = (sp.ladders?.[x.market] || []).find((y) => y.line === x.line && y.marketRead) || null;
    if (!r) return;
    const under = x.side === 'under';
    const p = under ? r3(1 - r.p) : r.p;
    const implied = x.odds != null ? impliedProb(x.odds) : null;
    const stated = x.raw ?? x.p;
    x.p = p; x.raw = stated !== p ? stated : null; x.fair = fairOdds(p);
    x.edge = implied == null ? null : r3(p - implied);
    const v = evOf(p, x.odds); x.ev = v?.ev ?? null; x.decimal = v?.decimal ?? null;
    x.marketRead = true; x.own = r.own == null ? null : under ? r3(1 - r.own) : r.own; x.noVig = under ? r3(1 - r.noVig) : r.noVig;
    // The side player's copy of the play (the card's, the Mispriced tab's) reads the same: the caller passes both.
    // The book at the side's price: the rung's for that side where the play is at the rung's price (a play's `book` was the
    // over's on both sides), else the play's own.
    const rungBook = (under ? r.underBook ?? r.book : r.book) || null;
    if (rungBook && x.odds === (under ? r.underOdds : r.odds)) x.book = rungBook; else if (!x.book) x.book = rungBook;
  }

  /**
   * The best bets by edge (the NBA's, `bestBy: 'edge'`; Vincent, 2026-10-31: "the best bets per game should be the ones
   * with the biggest edge compared to the lines known … projected to get 30 points and his line is 15 … that is where I
   * can beat the books"): for every active player and best-bets market, the book's main line read on his ladder — the
   * board's chance there (his distribution centred on tonight's projection beside how often he cleared it, calibrated
   * when the season's fit holds) against the book's implied probability on each side. The side the board likes (its
   * chance 50% or better) with the larger edge over the price is the play; a line priced past STEEP_IMPLIED or without a
   * price is none. Ranked by the edge, the projection's gap to the line (`gap`) beside it.
   */
  function edgePickOf(main, market) {
    // A cocktail that reads the market makes a best bet only where the market reads (Vincent, 2026-12-14: "beat the books"):
    // a line priced one way, or by fewer than `minBooks` books, has no consensus to be off from, and the board's own chance
    // against its price took the board at full trust where the graded nights earned it about a third (the 77 best bets of
    // 2026-12-14's slate under the anchor, 64 of them unders: docs/audits/2026-12-14-nba-beat-the-books.md).
    if (CK.marketRead && !main.marketRead) return null;
    let pick = null;
    // The market read's chance is the edge's own (the books' no-vig chance moved by the board's earned trust); the anchor's
    // printed one never disagrees with the price, so an anchored rung reads its own chance (`own`), as before.
    const said = main.marketRead ? main.p : main.own ?? main.p;
    const floor = main.marketRead ? marketEdgeMinOf(market) : edgeMinOf(market);
    const stated = main.marketRead ? null : main.raw != null && main.raw !== said ? main.raw : null;
    for (const [sideName, p, odds, raw] of [['over', said, main.odds, stated], ['under', r3(1 - said), main.underOdds, stated == null ? null : r3(1 - stated)]]) {
      const implied = odds == null ? null : impliedProb(odds);
      if (implied == null || implied >= STEEP_IMPLIED || p < 0.5) continue;
      const edge = r3(p - implied);
      const ev = evOf(p, odds)?.ev ?? null;
      // Only the big disagreements (the cocktail's `edgeMin` per market): on the graded nights the bands under a few points
      // lost to the vig and only the largest paid (docs/audits/2026-11-13-nba-odds.md).
      if (edge > floor && (!pick || ev > pick.ev)) pick = { side: sideName, p, odds, implied: r3(implied), edge, ev, raw: raw ?? null, ...(main.marketRead ? { marketRead: true, own: sideName === 'over' ? main.own ?? null : main.own == null ? null : r3(1 - main.own), noVig: sideName === 'over' ? main.noVig : r3(1 - main.noVig), book: (sideName === 'over' ? main.book : main.underBook ?? main.book) || null } : {}) };
    }
    return pick;
  }

  function edgeRows(g, sides, results) {
    const rows = [];
    const result = results?.[g.id];
    for (const team of [g.away, g.home]) {
      const side = sides[team];
      if (!side) continue;
      for (const sp of side.players || []) {
        if (sp.out) continue;
        for (const market of bestMarkets || LADDER_MARKETS) {
          const m = MARKETS[market];
          // The board's own number against the price: the ladder before the book's line moved it, where it did.
          const ownLad = sp.edgeLadders?.[market] || null;
          const main = (ownLad || sp.ladders?.[market] || []).find((r) => r.main);
          const range = sp.ranges?.[market];
          if (!m || !main || main.p == null || range?.exp == null) continue;
          // The board's own chance against the price, both sides (2026-11-24): the book anchor (calibration.js) prints a chance
          // read through the price itself — it learned no weight on the board for points, rebounds, assists, threes or PRA — so
          // an anchored chance can never disagree with the book. The edge is the board's own (`own`: its calibration, no price in
          // it). `raw` is the chance as the model states it, where the printed one differs (what the reliability colour and
          // the hover read), never the anchored one.
          const pick = edgePickOf(main, market);
          if (!pick) continue;
          const play = (sp.plays || []).find((x) => x.market === market && x.line === main.line && x.side === pick.side) || null;
          const line = result ? actualFor(result, { key: sp.key, player: sp.player, team }) : undefined;
          // A box score without the market's figure (a period's yards) grades nothing: undefined, never the DNP of null.
          const actual = line === undefined ? undefined : line && line.played !== false ? statOf(line, market) ?? undefined : null;
          const stat = defenseKey(market);
          const cell = sp.envPos && stat ? side.allowed?.rows?.[sp.envPos]?.[stat] || null : null;
          const rankAt = cell ? cell.rankBlend ?? cell.rank ?? null : null;
          rows.push({
            id: `${sp.key}|${market}|${main.line}|${pick.side}`, key: sp.key, player: sp.player, espnId: sp.espnId || null, team, opp: side.opp, venue: side.venue, pos: sp.pos, slot: sp.slot || null, depth: sp.depth || null,
            game: g.id, start: g.date || null, final: !!g.final, market, label: labelOf(market), group: m.group, unit: m.unit, line: main.line, side: pick.side,
            p: pick.p, raw: pick.raw, fair: fairOdds(pick.p), odds: pick.odds, implied: pick.implied, edge: pick.edge, ev: pick.ev, book: pick.book || play?.book || null, ...(pick.marketRead ? { marketRead: true, own: pick.own, noVig: pick.noVig } : {}), confirmed: !!play?.confirmed, sheetOnly: false, form: play?.form || null, rates: { l5: play?.rates?.l5 ?? null, l5N: play?.rates?.l5N ?? 0 },
            health: sp.health || null, injury: sp.injury || null, minutes: sp.minutes?.tonight ?? null, thin: !!sp.thin, b2b: !!sp.b2b, floor: m.floor, actual, hit: actual == null ? null : clears(actual, main.line, pick.side),
            gap: r1((ownLad ? ownLad[0]?.proj ?? range.exp : range.exp) - main.line), ...(ownLad ? { ownProj: ownLad[0]?.proj ?? null } : {}), ...(main.noVig != null && !pick.marketRead ? { noVig: main.noVig } : {}), ...(main.dfs ? { dfs: true } : {}), ...(main.open ? { open: main.open } : {}), proj: { exp: range.exp, floor: range.floor, ceiling: range.ceiling, ...(range.reach?.add ? { reach: range.reach.add, base: range.base } : {}) },
            spot: cell ? { pos: sp.envPos, rank: rankAt, value: cell.value ?? null, count: side.allowed?.count || null, soft: rankAt != null && side.allowed?.count ? rankAt <= Math.ceil(side.allowed.count / 3) : null } : null,   // `soft` as softSpot reads it: the softest third
          });
        }
      }
    }
    return rows.sort(orderBy('ev'));
  }

  /**
   * The board for a slate.
   *   games: the schedule ([{ id, date, away, home, final, awayScore, homeScore, detail }])
   *   sheets: the parsed cheat sheets ([{ id, fileName, at, rows }])
   *   pf: the slate's PropFinder file ({ at, data: { players, defense } }) or null
   *   results: { [gameId]: parsed summary } for the finished games
   *   season: the season the logs' season read belongs to (its start year)
   */
  function buildBoard({ season, games = [], sheets = [], pf: pfStored = null, results = {}, calibration = null, model = null, lineBlend, ...rest }) {
    // `model` (the NBA's trees, 0.9 MB) and `lineBlend` (the replay's switch) are the build's alone: `rest` (the date, the
    // lineups) is spread onto the board, and the board is what the picks route sends.
    // The stored box scores settle who played (lib/picks/injuries.js applyBoxScores): a player listed out who
    // played is in, a player who did not play is out, whatever the report said at the pull.
    // RotoWire's lineups first (`lineupOuts`, the cocktail): who sits that the report has not caught.
    const pf = applyBoxScores(CK.lineupOuts ? applyLineupOuts(pfStored, rest.lineups || null, { season }) : pfStored, games, results);
    const pfPlayers = pf?.data?.players || [];
    const byKey = new Map();
    for (const p of pfPlayers) { const list = byKey.get(p.key) || []; list.push(p); byKey.set(p.key, list); }
    const rows = sheets.flatMap((s) => (s.rows || []).map((r) => ({ ...r, file: s.fileName || r.file })));
    const sheetDefense = defenseFromSheets(sheets, games);
    const defense = pf?.data?.defense || sheetDefense;
    const candidates = mergeCandidates(rows, pfPlayers);
    const mentions = mentionsOf(rows);
    // The pull's role read, the slate's cheat sheets and PropFinder's games first (`roleRatesOf`).
    const roleRates = CK.pull ? roleRatesOf(pfPlayers, season, mentions) : {};
    // The injury report: per team the players out tonight with the games they took part in (the
    // without-teammate splits), and every reported player by name for the sheet-only rows.
    const absent = absentByTeam(pf);
    const injuryByKey = new Map();
    for (const r of pf?.data?.injuries?.rows || []) { const list = injuryByKey.get(r.key) || []; list.push(r); injuryByKey.set(r.key, list); }
    const plays = [];
    for (const c of candidates) {
      const m = MARKETS[c.market];
      if (!m) continue;
      const pfs = byKey.get(c.key) || [];
      const pfp = pfs.find((p) => !c.team || p.team === c.team) || pfs[0] || null;
      if (pfp) { c.team = c.team || pfp.team; c.pos = c.pos || pfp.pos; c.pfId = pfp.id; c.status = pfp.status; c.injury = pfp.injury; c.injuryDetail = pfp.injuryDetail || null; }
      else { const r = (injuryByKey.get(c.key) || []).find((x) => !c.team || !x.team || x.team === c.team); if (r) { c.injury = r.status; c.injuryDetail = r.detail; } }
      const mention = mentions.get(c.key);
      if (mention) {
        c.sources.push(...mention.files.filter((f) => !c.sources.includes(f)));
        c.team = c.team || mention.team; c.pos = c.pos || mention.pos;
        const stat = defenseKey(c.market);
        if (stat && mention.avg[stat] != null && c.avg?.season == null) c.avg = { ...(c.avg || {}), season: mention.avg[stat] };
      }
      const g = gameOf(games, c);
      if (!g) continue;
      c.game = g.id;
      if (!c.team && c.opp) c.team = g.away === c.opp ? g.home : g.away;
      c.opp = c.opp || (g.away === c.team ? g.home : g.away);
      c.venue = g.home === c.team ? 'H' : 'A';
      const logs = pfp?.games || [];
      const sheetRates = c.hit || {};
      const read = logs.length ? logRates(logs, { market: c.market, line: c.line, side: c.side, season, opp: c.opp }) : null;
      const rates = read && read.n ? read : { l5: sheetRates.l5 ?? null, l10: sheetRates.l10 ?? null, season: sheetRates.season ?? sheetRates.l20 ?? sheetRates.l15 ?? null, h2h: sheetRates.h2h ?? null, all: sheetRates.all ?? null, l5N: sheetRates.l5N ?? (sheetRates.l5 != null ? 5 : 0), n: sheetRates.seasonN ?? (sheetRates.season != null ? 10 : sheetRates.l10 != null ? 10 : sheetRates.l5 != null ? 5 : sheetRates.all != null ? 8 : 0) };
      // His games without the key teammates out tonight: the season read (the rate behind the
      // chance, the average behind the projection) moves toward them at n / (n + 8), unless the cocktail's
      // `withoutSplit` is off (both sites': a teammate out moves no read). The split is read either way, beside the play
      // with no weight: the w/o edge below is a flag off his record without them, not a change to the chance.
      const blendSplit = CK.withoutSplit !== false;
      const woSeason = CK.withoutSeason ? season : null;   // the NBA's: this season's games alone
      const wo = read && read.n ? withoutOf(pfp, absent[c.team], { season: woSeason }) : null;
      let without = null;
      if (wo) {
        const woRead = logRates(wo.games, { market: c.market, line: c.line, side: c.side, season, opp: c.opp });
        const woAvg = logAverages(wo.games, { market: c.market, season });
        without = { absent: wo.absent, names: shortNames(wo.absent), n: wo.n, weight: blendSplit ? withoutWeight(woRead.seasonN) : 0, rate: woRead.season, rateN: woRead.seasonN, avg: woAvg.season, avgN: woAvg.seasonN, seasonAll: rates.season, avgAll: null };
        // The split moves the whole hit rate behind the chance: every window toward his rate in the games without them.
        if (blendSplit) for (const k of ['l5', 'l10', 'season']) if (rates[k] != null) rates[k] = blendWithout(rates[k], woRead.season, woRead.seasonN);
      }
      // An under is priced at the under's price only: the over's odds on an under (the old fallback) priced it at the other side.
      const underSide = c.side === 'under' || c.side === 'no';
      const implied = impliedProb(underSide ? c.underOdds : c.odds);
      if (without) {
        // The whole split (every regular-season game without them, any season), the record the card's w/o tile shows.
        // The games with them beside it: the flag is the absence's, so the split must also beat his record with them.
        const woIds = new Set(wo.games.map((x) => x.gameId));
        const recordOf = (list) => { const v = list.filter((x) => x.type === 'REG' || !x.type).map((x) => clears(statOf(x, c.market), c.line, c.side)).filter((x) => x != null); const hits = v.filter(Boolean).length; return v.length ? { hits, n: v.length, rate: r3(hits / v.length) } : null; };
        without.all = recordOf(wo.games);
        // … of his games for this team, as the split's are (`teamRows`): a former club's games were not played with them.
        const ownRows = teamRows(pfp, absent[c.team]?.teamGames);
        without.with = recordOf((woSeason == null ? ownRows : seasonRows(ownRows, woSeason)).filter((x) => x.gameId != null && !woIds.has(x.gameId)));
        const a = without.all;
        if (a && implied != null && a.n >= WO_EDGE.n && a.rate - implied >= WO_EDGE.gap && (!without.with || a.rate > without.with.rate)) without.edge = { rate: a.rate, hits: a.hits, n: a.n, implied: r3(implied), gap: r3(a.rate - implied), with: without.with };
      }
      const stated = chanceOf({ rates, n: rates.n, implied, weights: CK.hitWeights });
      if (stated == null) continue;
      // The printed chance: the book anchor at the price where it held on unseen nights (the price and the stated chance read
      // together, lib/picks/calibration.js), else the market and side's calibration; the stated chance beside it as `raw`.
      const p = playChance(calibration, c.market, c.side, stated, implied, { books: c.books, noVig: c.noVig });
      const price = underSide ? (c.underOdds ?? null) : (c.odds ?? null);
      let avg = logs.length ? logAverages(logs, { market: c.market, season }) : (c.avg || {});
      if (without) { without.avgAll = avg.season ?? null; if (blendSplit) avg = { ...avg, season: r1(blendWithout(avg.season, without.avg, without.avgN)) }; }
      const spot = softSpot(defense, { opp: c.opp, pos: c.pos, market: c.market });
      const result = results?.[g.id];
      const line = result ? actualFor(result, c) : undefined;
      // A box score without the market's figure (a period's yards) grades nothing: undefined, never the DNP of null.
      const actual = line === undefined ? undefined : line && line.played !== false ? statOf(line, c.market) ?? undefined : null;
      const pfBacked = !!(read && read.n) || c.sources.includes('propfinder');
      const sheetFiles = [...new Set(c.sources.filter((x) => x !== 'propfinder'))];
      plays.push({
        id: `${c.key}|${c.market}|${c.line}|${c.side}`, player: c.player, key: c.key, team: c.team, opp: c.opp, venue: c.venue, pos: c.pos, game: g.id,
        pfBacked, onSheet: sheetFiles.length > 0, confirmed: pfBacked && sheetFiles.length > 0, sheetFiles,
        market: c.market, label: labelOf(c.market), group: m.group, unit: m.unit, line: c.line, side: c.side,
        p, raw: p !== stated ? stated : null, fair: fairOdds(p), odds: price, implied: implied == null ? null : r3(implied), edge: implied == null ? null : r3(p - implied), book: (underSide ? c.underBook ?? c.book : c.book) || null,
        ...(c.books ? { books: c.books } : {}), ...(c.noVig != null ? { noVig: c.noVig } : {}),
        // The value at the book's price (lib/picks/value.js): the return a unit staked, what every view ranks by.
        ev: evOf(p, price)?.ev ?? null, decimal: evOf(p, price)?.decimal ?? null,
        steep: implied != null && implied >= STEEP_IMPLIED,
        rates: { l5: rates.l5, l10: rates.l10, season: rates.season, h2h: rates.h2h, n: rates.n, l5N: rates.l5N || 0, from: read && read.n ? 'logs' : 'sheet' },
        avg, form: formOf(rates), spot, proj: c.proj ?? null, rating: c.rating || null, status: c.status || null, injury: c.injury || null, injuryDetail: c.injuryDetail || null, out: isOut(c.injury), without, woEdge: !!without?.edge, main: c.main !== false,
        sources: [...new Set(c.sources)], floor: m.floor,
        actual, hit: actual == null ? null : clears(actual, c.line, c.side), espnId: line?.espnId || null,
      });
    }
    // Per game, per group: the best plays over the floor (3 to 4 a table), fill-ins under it, the rest on a "next" line.
    // With a PropFinder pull in, PropFinder's plays come first and a sheet-only play fills in behind them.
    const pfFirst = !!pf;
    // The markets the best bets carry (the ranked list, the side's picks): the sport's `bestMarkets`, every market without one.
    // … and an edge over the book's price (Vincent, 2026-10-31: "I only want to see profitable bets with an edge"): a play
    // without a price has no edge and makes no best bet; the per-game tables, the cards and the grading keep every row.
    const inBest = (x) => (!bestSet || bestSet.has(x.market)) && x.edge != null && x.edge > (x.marketRead ? marketEdgeMinOf(x.market) : edgeMinOf(x.market));
    // Every table and list ranks by the value at the book's price (lib/picks/value.js; the brief of 2026-10-31: "chance is a
    // vanity metric … sort everything by EV"), the chance breaking ties; a row without a price sorts under every priced one.
    const byValue = orderBy('ev');
    const order = (a, b) => byValue(a, b) || (b.confirmed ? 1 : 0) - (a.confirmed ? 1 : 0);
    const best = [];
    const boardGames = games.map((g) => {
      const mine = plays.filter((x) => x.game === g.id);
      // A player out tonight keeps his chip on the court (muted); his lines stay off the tables and the tally,
      // and so does a line the book prices past STEEP_IMPLIED (an alternate rung at -10421 is no play).
      const live = mine.filter((x) => !x.out && !x.steep);
      const sides = sidesOf(g, mine, pfPlayers, defense, season, pf?.data?.depth || null, sheetDefense, absent, roleRates, calibration, rest.date || null, rest.lineups || null, model || CK.model || null, lineBlend === false ? null : CK.lineBlend || null);
      // The side player's availability on his plays (lib/picks/value.js: the minutes gate, the back-to-back), so the tables and the list read them.
      for (const x of mine) { const sp = sides[x.team]?.players?.find((p) => p.key === x.key); if (sp) { x.thin = !!sp.thin; x.b2b = !!sp.b2b; x.minutes = sp.minutes?.tonight ?? null; if (CK.marketRead) { const copy = (sp.plays || []).find((y) => y.id === x.id); marketReadPlay(x, sp); if (copy && copy !== x) marketReadPlay(copy, sp); } } }
      const tables = {};
      for (const [group] of GROUPS) {
        const list = live.filter((x) => x.group === group).sort(order);
        const seen = new Set(); const uniq = [];
        for (const x of list) { const k = `${x.key}|${x.market}|${x.side}`; if (seen.has(k)) continue; seen.add(k); uniq.push(x); }
        const over = uniq.filter((x) => passes(x, VALUE_DEFAULTS));
        // The table's rows: the plays that clear the value floors (an EV of 5% a unit at a price no worse than -200, the
        // defaults in lib/picks/value.js), PropFinder's before a sheet's, the best value first; the rest are marginal —
        // behind the panel's "show marginal" — and fill the table to three when fewer clear (marked `under`, as the
        // chance-floor fill-ins were). `fails` on every row names the floor it misses.
        const tier = (x) => (pfFirst && !x.pfBacked ? 1 : 0) + (passes(x, VALUE_DEFAULTS) ? 0 : 2);
        const ranked = [...uniq].sort((a, b) => tier(a) - tier(b) || order(a, b));
        const shown = ranked.filter((x) => tier(x) === 0).map((x) => ({ ...x, fails: null, sheetOnly: pfFirst && !x.pfBacked }));
        const rest = ranked.filter((x) => tier(x) > 0).map((x) => ({ ...x, fails: failsOf(x), under: !passes(x, VALUE_DEFAULTS), sheetOnly: pfFirst && !x.pfBacked }));
        const fill = shown.length < TABLE_MIN ? rest.slice(0, TABLE_MIN - shown.length) : [];
        const rowsOut = [...shown, ...fill];
        const marginal = rest.filter((x) => !rowsOut.some((r) => r.id === x.id));
        const next = marginal.slice(0, 4);
        tables[group] = { rows: rowsOut, next, marginal, total: uniq.length, fallback: over.length === 0 && uniq.length > 0, pfFirst };
      }
      const graded = live.filter((x) => x.hit != null && x.p >= x.floor);
      // Each side's best plays, the strip above its court (the NHL rink's model plays): the table rows
      // over the floor for the team's players, one play a player (his best by chance), PICKS_MAX at
      // most, graded with the rows; the picked players are marked so the court rings their chips.
      const byEdge = bestBy === 'edge' ? edgeRows(g, sides, results) : null;
      for (const team of [g.away, g.home]) {
        const side = sides[team];
        if (!side) continue;
        const rows = byEdge ? byEdge.filter((x) => x.team === team && passes(x, VALUE_DEFAULTS)) : Object.values(tables).flatMap((t) => t.rows).filter((x) => x.team === team && !x.under && !x.sheetOnly && inBest(x) && passes(x, VALUE_DEFAULTS)).sort(order);
        const seen = new Set(); const picks = [];
        for (const x of rows) {
          if (seen.has(x.key) || picks.length >= PICKS_MAX) continue;
          seen.add(x.key);
          picks.push({ id: x.id, key: x.key, player: x.player, espnId: x.espnId, pos: x.pos, market: x.market, group: x.group, label: x.label, unit: x.unit, line: x.line, side: x.side, p: x.p, raw: x.raw ?? null, fair: x.fair, odds: x.odds, edge: x.edge, ev: x.ev ?? null, book: x.book, confirmed: x.confirmed, form: x.form, spot: x.spot ? { rank: x.spot.rank, soft: x.spot.soft } : null, rates: { l5: x.rates.l5, l5N: x.rates.l5N }, actual: x.actual, hit: x.hit, ...(x.gap != null ? { gap: x.gap, proj: x.proj } : {}) });
        }
        side.picks = picks;
        for (const p of side.players) p.picked = seen.has(p.key);
      }
      // The slate's ranked list (the NBA board's first view; Vincent, 2026-10-30: the matchups were too hard to find game by game):
      // every play over the floor, his likeliest line a player, market and side, with his projection and the opponent's rank
      // at his spot off the side (the table the court and the shuffle read).
      const listed = new Set();
      if (byEdge) best.push(...byEdge);
      else for (const x of live.filter((y) => inBest(y)).sort(order)) {
        const k = `${x.key}|${x.market}|${x.side}`;
        if (listed.has(k)) continue;
        listed.add(k);
        const side = sides[x.team];
        const sp = side?.players?.find((p) => p.key === x.key) || null;
        const range = sp?.ranges?.[x.market] || null;
        const stat = defenseKey(x.market);
        const cell = sp?.envPos && stat ? side?.allowed?.rows?.[sp.envPos]?.[stat] || null : null;
        best.push({
          id: x.id, key: x.key, player: x.player, espnId: sp?.espnId || x.espnId || null, team: x.team, opp: x.opp, venue: x.venue, pos: x.pos, slot: sp?.slot || null, depth: sp?.depth || null,
          game: g.id, start: g.date || null, final: !!g.final, market: x.market, label: x.label, group: x.group, unit: x.unit, line: x.line, side: x.side,
          p: x.p, raw: x.raw ?? null, fair: x.fair, odds: x.odds, edge: x.edge, ev: x.ev ?? null, floor: x.floor, book: x.book, confirmed: x.confirmed, sheetOnly: pfFirst && !x.pfBacked, form: x.form, rates: { l5: x.rates.l5, l5N: x.rates.l5N },
          health: sp?.health || null, injury: x.injury || null, minutes: sp?.minutes?.tonight ?? null, thin: !!sp?.thin, b2b: !!sp?.b2b, actual: x.actual, hit: x.hit,
          proj: range ? { exp: range.exp, floor: range.floor, ceiling: range.ceiling, ...(range.reach?.add ? { reach: range.reach.add, base: range.base } : {}) } : null,
          spot: cell ? { pos: sp.envPos, rank: cell.rankBlend ?? cell.rank ?? null, value: cell.value ?? null, count: side.allowed?.count || null }
            : x.spot ? { pos: x.pos, rank: x.spot.rank, value: x.spot.value ?? null, count: x.spot.teams } : null,
        });
      }
      // The game profile (the NBA, lib/nba/profile.js): one row per aspect, the two teams side by side, from the pull's
      // team rows, the sides' allowed tables with the cheat sheet's tiles, and the sheet's named players.
      const gameProfile = profile ? profile.gameProfile(g, defense, sides, { pace: pf?.data?.pace || null }) : null;
      // The court head's verdict (the NBA): what each side's opponent gives up a game in all, ranked (lib/nba/profile.js).
      if (profile?.sideAllows) for (const side of Object.values(sides || {})) if (side) side.allows = profile.sideAllows(defense, side.opp);
      const out = {
        ...g, awayName: teamName(g.away), homeName: teamName(g.home), tables, plays: live.length, out: mine.filter((x) => x.out).length, steep: mine.filter((x) => !x.out && x.steep).length,
        tally: g.final ? { hit: graded.filter((x) => x.hit).length, of: graded.length } : null,
        sides,
        // Both teams' strengths, weaknesses and style of play (the Matchups card's layout), from the pull's team rows.
        characteristics: characteristics ? characteristics.gameCharacteristics(g, defense) : null,
        profile: gameProfile,
      };
      // The Matchup Score (lib/picks/value.js): the game's +EV plays at the default floors — the top three's EV, the
      // breadth, × the leak tier of its softer defense (the profile's words, the NBA's pace and total folded in), × the
      // blowout dampener on the spread. The panels rank the games by it and re-read it with the user's own floors.
      const minePlays = byEdge || best.filter((x) => x.game === g.id);
      out.matchup = matchupScore(minePlays, { leak: gameLeak(out), spread: coverage ? g.odds?.spread ?? null : null });
      return out;
    });
    // Who gains with a teammate out tonight (lib/picks/out-boosts.js): the Teammates out tab's list, each side player's
    // biggest pair on `woSplit` for the chip's badge (the player card's with / without figures, from the same logs).
    const outBoosts = outBoostsOf(boardGames, pfPlayers, season);
    const live = plays.filter((x) => !x.out);
    const notes = buildNotes({ games: boardGames, plays: live, sheets, pf, defense });
    return {
      season, ...rest, games: boardGames, outBoosts, plays: live.length, best: best.sort(order), bestBy,
      // The value floors the board applied (lib/picks/value.js DEFAULTS), the plays clearing them (`top`, the best value
      // first) and the games by their Matchup Score (`ranked`, ids): the slate overview as served; the panels re-read
      // `best` and `matchup` with the user's own floors.
      value: { ...VALUE_DEFAULTS, minMinutes: coverage ? MIN_MINUTES : null, blowout: !!coverage, top: best.filter((x) => passes(x, VALUE_DEFAULTS)).sort(order).map((x) => x.id), ranked: [...boardGames].sort((a, b) => (b.matchup?.score || 0) - (a.matchup?.score || 0) || String(a.date || '').localeCompare(String(b.date || ''))).map((g) => g.id) },
      // What the board printed calibrated (the panels' notes) and the fits (the shuffle reads its rungs through them).
      calibration: calibration?.reads ? { ...appliedOf(calibration), reads: calibration.reads } : null,
      // The reliable chance per market (lib/picks/reliability.js), learned with the calibration: the views colour by it.
      reliability: calibration?.reliability || null,
      sources: { sheets: sheets.map((s) => ({ id: s.id, fileName: s.fileName, at: s.at, rows: (s.rows || []).length })), propfinder: pf ? { at: pf.at, players: pfPlayers.length, withProps: pfPlayers.filter((p) => p.props?.length).length, withGames: pfPlayers.filter((p) => p.games?.length).length } : null, results: Object.keys(results || {}).length },
      notes,
    };
  }

  /** A player's without-teammate split against the pull's injury report, for the shuffle (lib/picks/shuffle.js stays free of the server store this module reaches through names.js). */
  const withoutFor = (pfp, pf, team) => (CK.withoutSplit === false ? null : withoutOf(pfp, absentByTeam(pf)[team]));
  return { COCKTAIL: CK, bestBy, applyBoxScores, applyLineupOuts, statOf, clears, logRates, logAverages, volumeOf, ownWindows, venueSplits, ladderOf, withoutFor, envPosFor, chanceOf, formOf, softSpot, mergeCandidates, mentionsOf, defenseFromSheets, actualFor, buildBoard, buildNotes, MARKETS, defenseKey, labelOf, LADDER_MARKETS, WEIGHTS, SHRINK_K, TABLE_SIZE, TABLE_MIN, PICKS_MAX, BEST_EDGE_MIN, STEEP_IMPLIED, FORM };
}
