// Tonight's picks: the best shots play and the best goal play in every game, from the
// predictor study's rules (docs/shots-goals-predictors.md, sections 2, 5, 9, 10, 13). Each
// skater dressing tonight gets a Poisson rate for shots and for goals from his own stored
// games this season (`blendRates`, the name kept: this season's rate from his fifth game, last
// season's regular season until then; last season's playoff rows are not loaded, `loadRows`), his
// shot attempts, scoring chances and ice time, home ice, back-to-back, and what the opponent allows
// per skater at his position this season (`positionAllowed`; last season's regular season only until
// a team's first game). Vincent's call, 2026-10-27, twice over: this season's rate, this season's
// table; the study's blends stay in docs/shots-goals-predictors.md and in no number. The
// rates were fitted on 2024-25 + 2025-26 (tools/predictors/replay.py; 92,490 skater-games)
// and are carried here as fixed coefficients. Descriptive only: the model's own math is untouched.
import { tonightPicks } from './tonight-picks-pure';
import { buildSlate } from './slate';
import { seasonIcf } from './own-icf';
import { icfAllowed, shotChecks, passesAllThree } from './shots-checks';
import { loadRows } from './build';
import { nhlRevision, readJson } from '../nhl-store';
import { asyncMemo } from '../memo';
import { seasonYearOf, blendRates, project, fromModel, blendProjection, formOf, isSoftThird, seasonSplit, isBackToBack, pickGame, notesFor, withActuals, poissonAtLeast, shotsAtLeast, goalValuePlays, softSpotPlays, topSpot, pointsOf, onPowerPlayUnit, ppUnitOf, isShotLane, linematesOf, matesShare } from './picks-pure';
import { skaterRow, trimDefenseTabs } from './shuffle-pure';
import { calibrateProjection, calibrationFits } from './calibration-pure';
import { savesRow, pickSaves, withSavesActuals, shotsAgainstText } from './goalies-pure';
import { loadCalibration } from './calibration';
import { boardWeightsOf } from './board-weights-pure';
import { bookRead } from './edge-pure';
import { mispricedPlays } from './mispriced-pure';
import { loadEdge } from './edge';
import { teamDefenseTab, seasonDefenseTab } from './propfinder-csv';
import { loadShotpropz, spzCell } from './shotpropz';
import { specialTeamsRead, splitSpecialTeams, withSpecialTeams } from './special-teams';
import { gameScore, sumSkaters } from './score';
import { teamRates } from './matchup-profile';
import { teamAllowsBook } from './defense-board';
import { scoresPath } from './scores-store';
import { matesTag, moveTags, ppShares, sideTagger, unitTonight } from './tags-pure';
import { tagLogsPath, tagsPath } from './tags-store';

export * from './picks-pure';

/**
 * The shuffle for a date: every skater of every game with his λ shots / goals, his own windows and
 * the opponent's rank at his position (lib/nhl-data/shuffle-pure.js), and `defense`: each team's
 * PropFinder defense table as the Matchups tab draws it above the rink, keyed by team, which the
 * panel's Matchup column reads on the tab picked.
 */
export async function buildShuffle(date) {
  const board = await buildPicks(date, { withSkaters: true });
  return {
    date: board.date, source: board.source, studyWeight: board.studyWeight, studyWeightGoals: board.studyWeightGoals, boardWeights: board.boardWeights, modelRun: board.modelRun, calibration: board.calibration, book: board.book, reliable: board.reliable,
    games: board.games.map((g) => ({ id: g.id, away: g.away, home: g.home, startTimeUTC: g.startTimeUTC, final: g.final, score: g.score, projected: g.projected, skaters: g.all || [] })),
    defense: Object.assign({}, ...board.games.map((g) => g.defense || {})),
  };
}

const r2 = (v) => +v.toFixed(2);

/** A stored pre-game projection graded against the final: each side's error, the total's, whether the winner was called. */
function gradeStored(stored, g) {
  const fin = g.log.score; const winner = fin.home > fin.away ? g.home : g.away;
  const pHome = stored.win?.[g.home]; const picked = pHome == null ? null : pHome >= 0.5 ? g.home : g.away;
  return { err: { [g.away]: r2(stored.exp[g.away] - fin.away), [g.home]: r2(stored.exp[g.home] - fin.home), total: r2(stored.total - fin.away - fin.home) }, winner, picked, called: picked == null ? null : picked === winner };
}

// The board and the shuffle (the board with every skater's row) are kept per store state like
// the slate: the picks, the shuffle and the status all open on them within a minute of each other.
const picksMemo = asyncMemo({ ttl: 15 * 60 * 1000, max: 6, revision: nhlRevision });
const picksInputs = (date) => () => Promise.all([buildSlate(date), loadRows(date), loadCalibration(), loadShotpropz().catch(() => null), readJson(scoresPath(date)).catch(() => null), loadEdge().catch(() => null), readJson(tagLogsPath(date)).catch(() => null), readJson(tagsPath(date)).catch(() => null)]);

/** The board for a date; `withSkaters` adds every candidate's shuffle row to each game (`all`). */
export function buildPicks(date, { withSkaters = false } = {}) {
  return picksMemo(`${date}|${withSkaters ? 'all' : 'board'}`, picksInputs(date), (slate, rows, cal, spz, storedScores, edge, tagLogs, storedTags) => computePicks(date, slate, rows, { withSkaters, cal, spz, storedScores, edge, tagLogs, storedTags }));
}

/**
 * A team's goals a game (scored, 'offense' / 'gf'; allowed, 'defense' / 'ga') and the games behind it for the score:
 * ShotPropz's board (all games, season to date), the stored box scores standing in (`stored`: teamRates for goals
 * scored, teamAllowsBook for goals allowed).
 */
function teamGoalsRead(spz, stored, team, board, stat) {
  const c = spzCell(spz, board, stat, team);
  if (c && c.gp >= 1) return { [stat]: c.value, gp: c.gp, from: 'shotpropz' };
  const own = stored?.teams?.[team];
  if (own && !own.held && own.gp >= 1) return { [stat]: own.g, gp: own.gp, from: 'stored' };
  return null;
}

// An injury report that says he does not play tonight; "Day-To-Day" and "Questionable" are not it.
const REPORTED_OUT = /^\s*(out|ir|ltir|injured reserve|long[- ]term|suspended|suspension)\b/i;

export function computePicks(date, slate, rows, { withSkaters, cal = null, spz = null, storedScores = null, edge = null, tagLogs = null, storedTags = null }) {
  const season = seasonYearOf(date);
  const { cur, prev, curRows, lastGame, lines, allowed, posAllowed } = seasonSplit(rows, season);
  const icfBook = icfAllowed(curRows);
  // The team reads behind the predicted score when ShotPropz has no board: each team's own goals a game from the rows,
  // and the goals it allows a game.
  const rates = teamRates(rows, season);
  const allows = teamAllowsBook(rows, season);
  const leagueGoals = (() => { const t = spz?.boards?.offense?.all?.ytd?.gf?.teams; const v = t ? Object.values(t).map((x) => x.value) : []; return v.length >= 10 ? v.reduce((a, b) => a + b, 0) / v.length : rates?.league?.g || null; })();
  // With a saved run for the date the board is the model's: its λ and probabilities, and only
  // the skaters it projected. Without one, the study's rates stand in.
  const source = slate.modelRun ? 'model' : 'study';
  // Whose λ the chances are read off, per stat: the share of the study the graded nights say predicts best (learned with
  // the calibration, lib/nhl-data/board-weights-pure.js), the server env over it when set, the defaults before a verdict.
  const weights = boardWeightsOf(cal);
  const weight = source === 'model' ? weights.w : 0;
  const weightG = source === 'model' ? weights.wG : 0;
  // The chances printed are calibrated to what the same stated chance has landed this season (lib/nhl-data/calibration.js):
  // the board's read with a run, the study's without one; a calibration learned at other weights is another read, left off.
  const calRead = source === 'model' ? 'board' : 'study';
  const calOn = !!cal?.reads?.[calRead] && (source !== 'model' || calibrationFits(cal, { w: weight, wG: weightG }));
  const lineups = { total: 0, carried: 0 };
  // The team-level read behind the notes (the softest spots, the environment plays): PropFinder's All
  // row on the tab the rink opens on, per team on the slate; the stored team totals when none has one.
  const pfTeams = {}; let pfCount = 0;
  const slateCands = [];   // every graded candidate of the slate, for the Soft spots list
  const games = slate.games.map((g) => {
    const cands = [];
    const behind = new Map();   // candidate id → the study's full projection and his rows, for the shuffle
    const scoreSides = {};      // team → the predicted score's inputs
    // The watch tags (PP boost, line and power-play moves: tags-pure.js), words only. A played game wears the tags stored before its puck
    // drop, the ones the History tab grades, or none.
    const keptTags = g.log?.score ? new Map((storedTags?.games?.[g.id]?.skaters || []).map((c) => [c.id, c.tags || null])) : null;
    for (const side of g.sides) {
      lineups.total += 1;
      lineups[side.source] = (lineups[side.source] || 0) + 1;
      lineups.carried += side.carried?.count || 0;
      const opp = allowed.teams[side.opp];
      // The opponent as a team (the All row): its last 15 games (teamDefenseTab; the team read that predicted best this season).
      const spotTab = teamDefenseTab(side.propfinder?.tabs || []);
      const all = spotTab?.rows?.All;
      const pfAll = all?.sog != null && all.ranks?.sog ? { games: all.gp ?? null, sog: all.sog, rank: all.ranks.sog } : null;
      if (pfAll) { pfTeams[side.opp] = pfAll; pfCount = Math.max(pfCount, spotTab.count || 0); }
      const oppRead = pfAll || opp;
      const b2b = isBackToBack(lastGame, side.team, date);
      // The special teams tonight (lib/nhl-data/special-teams.js): the opponent's power plays given and drawn and its kill,
      // a factor on the side's shots and goals split over the skaters by their power-play slot, before the calibration.
      const st = specialTeamsRead(spz, side.team, side.opp);
      const oppTeam = opp ? { sog: opp.sog, games: opp.games, league: allowed.league, iscf15: opp.iscf15 ?? null, iscf15League: allowed.iscf15League ?? null, iscfRanks: opp.iscfRanks ?? null, goalsRecent: opp.goalsRecent ?? null, dSog15: opp.dSog15 ?? null } : null;   // the opponent as a team, this season (TEAM_SHOTS_FIT)
      // The green shots lane (SHOT_LANE): the opponent's PropFinder table for this season, at each skater's position.
      const laneTab = seasonDefenseTab(side.propfinder?.tabs || []);
      const laneRows = laneTab?.kind === 'season' && Number(laneTab.season) === season ? laneTab.rows : null;
      const reads = [];
      const dressed = [];       // every dressed skater, for the predicted score (a skater without a read counts the league's figure)
      // RotoWire's first power-play unit tonight (the slate's ppUnits): a defenseman on it reads x1.10 shots (SHOT_ROLE_FIT).
      const lineup = side.skaters.filter((p) => p.inLineup);
      const sideNames = lineup.map((p) => p.name);
      for (const p of side.skaters) {
        if (!p.inLineup || p.id == null) continue;
        const rates = blendRates(cur[p.id] || [], prev[p.id] || []);
        const oppPos = posAllowed.read(side.opp, p.pos);
        const pp1 = onPowerPlayUnit(side.ppUnits?.pp1, p.name, sideNames);
        const ppUnit = ppUnitOf(side.ppUnits, p.name, sideNames);
        const mates = matesShare(cur[p.id], linematesOf(p, lineup), lines);
        const study = rates ? project(rates, { home: p.venue === 'H', oppPos, pos: p.pos, b2b, oppTeam, line: p.line, pp1, ppUnit, shotLane: isShotLane(laneRows?.[p.pos]?.ranks), mates }) : null;
        // A dressed skater the run has no row for (PropFinder's "Joshua Norris" for Josh, a name its files lack) keeps his
        // place when the board is the study's read alone anyway (both weights 1); one reported out does not.
        const run = source === 'model' ? fromModel(p.model, study) : null;
        const noRun = source === 'model' && !run && study && weight === 1 && weightG === 1 && !REPORTED_OUT.test(p.injury || '');
        const read = source !== 'model' || noRun ? study : blendProjection(run, study, weight, weightG);
        dressed.push({ pos: p.pos, lamG: read?.lamG ?? null });
        if (!read) continue;
        reads.push({ p, rates, oppPos, study, read, mates, ppUnit });
      }
      const logTags = sideTagger(tagLogs?.teams?.[side.team], sideNames);
      const units = side.ppUnits ? { pp1: (side.ppUnits.pp1 || []).map((name) => ({ name })), pp2: (side.ppUnits.pp2 || []).map((name) => ({ name })) } : null;
      const ppOn = ppShares(tagLogs?.teams?.[side.team]);
      const tagsOf = (p, study, mates) => {
        const mine = cur[p.id] || [];
        const tags = { ...logTags({ name: p.name }), ...moveTags({ line: p.line, rows: mine, unit: unitTonight(units, p.name), ppOn: ppOn(p.name) }), ...matesTag(mates) };
        return Object.keys(tags).length ? tags : null;
      };
      const split = splitSpecialTeams(reads.map(({ p, read, ppUnit }) => ({ id: p.id, pos: p.pos, line: p.line ?? null, unit: ppUnit, lamS: read.lamS, lamG: read.lamG })), st);
      scoreSides[side.team] = {
        team: side.team, opp: side.opp, skaters: sumSkaters(dressed), st,
        own: teamGoalsRead(spz, rates, side.team, 'offense', 'gf'), oppAllowed: teamGoalsRead(spz, allows, side.opp, 'defense', 'ga'), league: leagueGoals,
      };
      for (const { p, rates, oppPos, study, read, mates } of reads) {
        const withSt = withSpecialTeams(read, split.get(p.id), shotsAtLeast);
        const proj = calOn ? calibrateProjection(withSt, cal, calRead) : withSt;
        if (!proj) continue;
        // The book's lines on him and the board's edge at them (lib/nhl-data/edge-pure.js): the chance at the book's
        // shots mark and for a goal against what the prices imply.
        const book = bookRead(proj, p.prop || null, calOn ? cal.reads[calRead] : null);
        if (withSkaters) behind.set(p.id, { study, cur: cur[p.id] || [], prev: prev[p.id] || [] });
        cands.push({
          id: p.id, name: p.name, team: p.team, opp: p.opp, venue: p.venue, pos: p.pos, line: p.line ?? null, carried: !!p.carried,
          ...proj, source, book,
          tags: keptTags ? keptTags.get(p.id) || null : tagsOf(p, study, mates),
          // The run's own points read (λ points, its 1+ / 2+ point figures as stated: the calibration covers shots and
          // goals only); the parlay builder's points legs read it. Null without a run.
          points: source === 'model' ? pointsOf(p.model) : null,
          // The side's special-teams read rides on every candidate (the hovers; the shuffle row keeps it as `stTeam`).
          stTeam: st ? { factor: st.factor, shift: st.shift, ppFor: { expected: st.ppFor.expected, usual: st.ppFor.usual }, ppAgainst: { expected: st.ppAgainst.expected, usual: st.ppAgainst.usual }, text: st.text } : null,
          rates: rates ? { n: rates.n, base: rates.base, sog: r2(rates.sog), g: r2(rates.g), curSog: rates.curSog == null ? null : r2(rates.curSog), curG: rates.curG == null ? null : r2(rates.curG), baseSog: rates.baseSog == null ? null : r2(rates.baseSog), baseG: rates.baseG == null ? null : r2(rates.baseG) } : null,
          // His season ICF as the rink prints it, green over his line's 3+ shots bar (own-icf.js); words only.
          icf: seasonIcf(p.icf, p),
          // His ICF, his line and the ICF the opponent allows his position, against the bars (shots-checks.js); a filter, no number reads it.
          shotChecks: shotChecks(p, p.icf, icfBook),
          oppRank: oppRead?.rank ?? null, oppSog: oppRead?.sog ?? null,
          // The study's environment (what its λ reads) and, beside it, the soft-spot flag's read: PropFinder's table on the tab the rink opens on.
          spot: p.spot ?? null,
          oppPos: oppPos ? { sog: oppPos.sog, g: oppPos.g, rankSog: oppPos.rankSog ?? null, rankG: oppPos.rankG ?? null, games: oppPos.games, prevGames: oppPos.prevGames, held: !!oppPos.held, teams: posAllowed.teamCount, softSog: isSoftThird(oppPos.rankSog, posAllowed.teamCount), softG: isSoftThird(oppPos.rankG, posAllowed.teamCount) } : null,
          heat: formOf(cur[p.id] || [], prev[p.id] || [], rates),
          b2b,
        });
      }
    }
    // A stored game grades every row: the skater's box-score shots and goals ride on the candidate.
    const graded = g.log?.score ? withActuals(cands, g.log.skaters) : cands;
    for (const c of graded) slateCands.push({ ...c, gameId: g.id, final: !!g.log?.score, startTimeUTC: g.startTimeUTC });
    // The predicted score (lib/nhl-data/score.js): the two sides' skaters added up, the team reads, home ice and the special
    // teams; the pre-game projection stored before puck drop (data/scores/<date>.json) stands beside it once the game is final.
    const sidesIn = Object.fromEntries(g.sides.map((side) => { const sc = scoreSides[side.team]; return [side.team, sc ? { ...sc, opp: sc.oppAllowed ? { ...sc.oppAllowed, team: side.opp } : null } : null]; }));
    const live = gameScore({ away: g.away, home: g.home, sides: sidesIn, moneypuck: g.total?.expected ? { away: g.total.expected.away, home: g.total.expected.home, total: g.total.expected.total } : null, final: g.log?.score || null });
    const stored = storedScores?.games?.[g.id] || null;
    const projected = live ? { ...live, stored: stored ? { at: stored.at, exp: stored.exp, total: stored.total, win: stored.win, headline: stored.headline, title: stored.title, final: g.log?.score ? gradeStored(stored, g) : null } : null } : null;
    // The Saves table: each side's likely starter (the slate's `goalie`, from the stored box scores) facing the
    // shots his team is expected to allow — both teams' shot rates, this season into last, and home ice
    // (`goalie.shotsAgainst`, the saves study of 2026-11-08) — × his share × his save percentage, against the
    // book's saves line on him when PropFinder's pull carries one (`goalie.prop`, the edge over the price); the
    // board's λ shots summed over the opponent's lineup rides beside it. The stored game's goalie lines grade
    // the rows (lib/nhl-data/goalies-pure.js).
    const saves = pickSaves(g.sides.map((side) => {
      const other = g.sides.find((x) => x.team !== side.team);
      const oppCands = cands.filter((c) => c.team === other?.team && c.lamS != null);
      const sa = side.goalie?.shotsAgainst;
      if (!side.goalie || !sa) return null;
      const boardShots = oppCands.length >= 10 ? oppCands.reduce((acc, c) => acc + (Number(c.lamS) || 0), 0) : null;
      return savesRow({ team: side.team, opp: side.opp, venue: side.venue, starter: { goalie: side.goalie, reason: side.goalie.reason, b2b: side.goalie.b2b, other: side.goalie.other, held: side.goalie.held }, prop: side.goalie.prop || null, shots: sa.shots, shotsFrom: shotsAgainstText(sa), boardShots });
    }));
    return {
      id: g.id, away: g.away, home: g.home, startTimeUTC: g.startTimeUTC, final: !!g.log?.score, score: g.log?.score || null, projected, ...pickGame(graded), skaters: cands.length,
      // Both teams' logs are in: the game's tags are whole, and the stamp may store them.
      tagged: g.sides.every((side) => !!tagLogs?.teams?.[side.team]),
      saves: g.log?.score ? withSavesActuals(saves, g.log.goalies || null) : saves,
      // The shuffle's rows, and each side's opponent's PropFinder table (the one above the rink on Matchups) keyed by the defending team.
      ...(withSkaters ? { all: graded.map((c) => skaterRow(c, behind.get(c.id) || {})), defense: Object.fromEntries(g.sides.map((side) => [side.opp, trimDefenseTabs(side.propfinder)])) } : {}),
    };
  });
  const forNotes = Object.keys(pfTeams).length ? { teams: pfTeams, teamCount: pfCount || allowed.teamCount, league: allowed.league, source: 'propfinder' } : { ...allowed, source: 'games' };
  return {
    date, source, studyWeight: weight || null, studyWeightGoals: weightG || null, games,
    // Who to pick tonight: the slate's five likeliest scorers and five likeliest for 3+ shots, each with his form and matchup (tonight-picks-pure.js).
    tonight: tonightPicks(slateCands, { cur, curRows, date, fits: calOn ? cal.reads[calRead] : null }),
    // Soft spots: the regulars facing a top-5 defense at their position on shots, the board's 3+ chance first (softSpotPlays in picks-pure.js).
    softSpots: softSpotPlays(slateCands),
    // The skaters who pass its three checks, whatever the spot's rank (its "Passes all 3" button).
    allThree: passesAllThree(slateCands).map((c) => ({ ...c, softSpot: topSpot(c, 'sog') })),
    // Goal value: every skater whose sportsbook price to score pays more than the board's chance asks, no floor (goalValuePlays).
    goalValue: goalValuePlays(slateCands),
    // The Mispriced tab: every priced shots rung, anytime goal and saves line of a game still to play where the board's chance
    // beats the price's (lib/nhl-data/mispriced-pure.js), the biggest edge first.
    mispriced: mispricedPlays(slateCands, games, calOn ? cal.reads[calRead] : null),
    allowed: { league: allowed.league, teamCount: allowed.teamCount, positionTeams: posAllowed.teamCount, notesFrom: forNotes.source },
    // The weights behind the board's λ and where they came from (the verdict's scores ride along for the heads' hovers).
    boardWeights: { ...weights, learned: cal?.learned ? { at: cal.learned.at, from: cal.learned.from, to: cal.learned.to, rows: cal.learned.rows, stats: cal.learned.stats } : null, calibrationFits: calOn },
    notes: notesFor(games, forNotes, lineups.total ? lineups : null),
    modelRun: slate.modelRun, gamesStored: slate.gamesStored,
    calibration: calOn ? { read: calRead, at: cal.at, from: cal.from, to: cal.to, games: cal.games, source: cal.source || null, fits: cal.reads[calRead] } : null,
    // The book's lines on the slate and the edge audit's verdict (lib/nhl-data/edge.js): from which chance the plays have paid.
    book: slate.book || null,
    reliable: edge ? { at: edge.at, from: edge.from, to: edge.to, sog: edge.sog?.reliable || null, g: edge.g?.reliable || null, n: { sog: edge.sog?.n ?? 0, g: edge.g?.n ?? 0 } } : null,
  };
}
