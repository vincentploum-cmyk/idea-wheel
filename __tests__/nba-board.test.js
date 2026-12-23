import { describe, expect, test } from '@jest/globals';
import { marketFromText, groupOf, statFields, MARKETS, GROUPS } from '../lib/nba/markets';
import { teamAbbrFromText, parseMatchup, teamLogo } from '../lib/nba/teams';
import { parseCheatSheet, classifyHeader, parsePlayerCell } from '../lib/nba/cheatsheet';
import { parseSummary, parseScoreboard, seasonOfDate, derived } from '../lib/nba/espn';
import { gameRow, mapPlayers, defenseAllowed, fieldsSeen, depthChart, applyInjuries, NBA_PF_OPTIONS, fetchInjuries as nbaFetchInjuries } from '../lib/nba/propfinder-nba';
import { makePropfinder } from '../lib/picks/propfinder';
// PropFinder's report reader, kept for the day its route answers the API again: the NBA binding reads ESPN's feed since
// 2026-11-08 (`injuryReport: 'espn'`), so the reader is tested on the binding with PropFinder's report.
const { fetchInjuries } = makePropfinder({ ...NBA_PF_OPTIONS, injuryReport: 'propfinder' });
import { buildBoard, statOf, logRates, nbaBoard, COCKTAIL, COCKTAIL_BEFORE_MARKET_READ, COCKTAIL_BEFORE_RECIPE, COCKTAIL_BEFORE_POINTS_DELTA, COCKTAIL_BEFORE_COUNT_SHAPE, BEST_MARKETS, EDGE_MIN } from '../lib/nba/picks';
import { countTail, shapedSd } from '../lib/picks/projection';
import { tailOf } from '../lib/picks/shuffle';
import { FACTOR_MAX } from '../lib/picks/rotations';
import { VACATED_SHARE } from '../lib/picks/injuries';
import { dateFromFileName } from '../lib/nba/store';
import summary from './fixtures/espn-nba-summary.json';

describe('NBA markets and teams', () => {
  test('spellings land on one key, in seven groups', () => {
    expect(GROUPS.map(([k]) => k)).toEqual(['points', 'rebounds', 'assists', 'threes', 'combos', 'shooting', 'periods']);
    expect(marketFromText('Points')).toBe('pts');
    expect(marketFromText('PTS')).toBe('pts');
    expect(marketFromText('player_points')).toBe('pts');
    expect(marketFromText('Rebounds')).toBe('reb');
    expect(marketFromText('REB')).toBe('reb');
    expect(marketFromText('Assists')).toBe('ast');
    expect(marketFromText('3-Pointers Made')).toBe('tpm');
    expect(marketFromText('3PM')).toBe('tpm');
    expect(marketFromText('Threes')).toBe('tpm');
    expect(marketFromText('Pts + Reb + Ast')).toBe('pra');
    expect(marketFromText('Points + Rebounds + Assists')).toBe('pra');
    expect(marketFromText('PRA')).toBe('pra');
    expect(marketFromText('Points + Assists')).toBe('pa');
    expect(marketFromText('Rebounds + Assists')).toBe('ra');
    expect(marketFromText('Steals + Blocks')).toBe('stl_blk');
    expect(marketFromText('Double-Double')).toBe('dd');
    expect(marketFromText('Triple Double')).toBe('td3');
    expect(marketFromText('Turnovers')).toBe('tov');
    expect(marketFromText('Combos')).toBeNull();
    expect(groupOf('pra')).toBe('combos');
    expect(statFields('pra')).toEqual(['pts', 'reb', 'ast']);
    expect(MARKETS.dd.yesNo).toBe(true);
  });
  test('team spellings', () => {
    expect(teamAbbrFromText('GSW')).toBe('GS');
    expect(teamAbbrFromText('Golden State Warriors')).toBe('GS');
    expect(teamAbbrFromText('NYK')).toBe('NY');
    expect(teamAbbrFromText('UTA')).toBe('UTAH');
    expect(teamAbbrFromText('WAS')).toBe('WSH');
    expect(teamAbbrFromText('PHO')).toBe('PHX');
    expect(teamAbbrFromText('@ SAS')).toBe('SA');
    expect(teamAbbrFromText('LA Clippers')).toBe('LAC');
    expect(teamAbbrFromText('Lakers')).toBe('LAL');
    expect(parseMatchup('BOS @ NYK')).toEqual({ away: 'BOS', home: 'NY' });
    expect(parseMatchup('vs GSW', 'LAL')).toEqual({ away: 'GS', home: 'LAL' });
    expect(teamLogo('GS')).toMatch(/nba\/500\/gs\.png$/);
    expect(seasonOfDate('2026-10-21')).toBe(2026);
    expect(seasonOfDate('2027-03-01')).toBe(2026);
  });
});

describe('NBA cheat sheet', () => {
  test('a long sheet and a wide sheet', () => {
    const csv = 'Player,Team,Opp,Pos,Market,Line,Side,Odds,L5,L10,Season\nJayson Tatum,BOS,@ NYK,SF,Points,27.5,Over,-115,3/5,6/10,60%\nJalen Brunson,NYK,vs BOS,PG,Pts + Ast,34.5,O,-110,4/5,7/10,65%\nMitchell Robinson,NYK,vs BOS,C,Double-Double,,Yes,+140,2/5,4/10,40%\n';
    const { rows, warnings } = parseCheatSheet({ text: csv, fileName: 'props-2026-10-21.csv' });
    expect(warnings).toEqual([]);
    expect(rows[0]).toMatchObject({ player: 'Jayson Tatum', team: 'BOS', opp: 'NY', venue: 'A', pos: 'SF', market: 'pts', group: 'points', line: 27.5, side: 'over', odds: -115, hit: { l5: 0.6, l10: 0.6, season: 0.6 } });
    expect(rows[1]).toMatchObject({ player: 'Jalen Brunson', team: 'NY', opp: 'BOS', venue: 'H', market: 'pa', group: 'combos', line: 34.5 });
    expect(rows[2]).toMatchObject({ market: 'dd', line: 0.5, side: 'yes', odds: 140 });
    expect(classifyHeader('PTS')).toEqual({ role: 'wide', market: 'pts', part: 'line' });
    expect(classifyHeader('PTS Odds')).toEqual({ role: 'wide', market: 'pts', part: 'odds' });
    expect(classifyHeader('REB L10 %')).toEqual({ role: 'wide', market: 'reb', part: 'hit', window: 'l10' });
    expect(parsePlayerCell('Jayson Tatum SF')).toEqual({ name: 'Jayson Tatum', pos: 'SF', team: null });
    expect(parsePlayerCell('Shai Gilgeous-Alexander (OKC)')).toEqual({ name: 'Shai Gilgeous-Alexander', pos: null, team: 'OKC' });
    const wide = 'Player,Team,Opp,PTS,PTS Odds,REB,AST,3PM\nJayson Tatum,BOS,@ NYK,27.5,-115,8.5,4.5,3.5\n';
    const w = parseCheatSheet({ text: wide, fileName: 'tonight.csv' });
    expect(w.rows.map((r) => [r.market, r.line, r.odds])).toEqual([['pts', 27.5, -115], ['reb', 8.5, null], ['ast', 4.5, null], ['tpm', 3.5, null]]);
    // A market column that does not hold book lines holds his averages (an NBA sheet's season-average table,
    // 2026-10-29: "Watson o3.4 Points" on the board): the row is a mention, with his minutes, no play.
    expect(classifyHeader('MIN')).toEqual({ role: 'minutes' });
    const avgs = 'Name,POS,MIN,PTS,REB,AST,3PM\nPeyton Watson,SF,18.2,3.4,2.8,0.9,0.6\nJarrett Allen,C,31:05,5.0,7.5,1.2,0\n';
    const a = parseCheatSheet({ text: avgs, fileName: 'nba_2026-10-29.pdf' });
    expect(a.rows).toHaveLength(2);
    expect(a.rows[0]).toMatchObject({ player: 'Peyton Watson', pos: 'SF', market: null, group: 'players', line: null, mention: true, avg: { min: 18.2, pts: 3.4, reb: 2.8, ast: 0.9, tpm: 0.6 } });
    expect(a.rows[1]).toMatchObject({ player: 'Jarrett Allen', market: null, avg: { pts: 5, reb: 7.5, ast: 1.2, tpm: 0 } });
    expect(a.warnings.join(' ')).toMatch(/Points, Rebounds, Assists, 3-pointers read as season averages/);
    // A column of lines with one whole number in it is still a column of lines.
    const mixed = 'Player,PTS,REB\nJayson Tatum,27.5,8.5\nJaylen Brown,24,6.5\nDerrick White,15.5,4.5\n';
    expect(parseCheatSheet({ text: mixed, fileName: 'tonight.csv' }).rows.map((r) => [r.player, r.market, r.line])).toEqual([['Jayson Tatum', 'pts', 27.5], ['Jayson Tatum', 'reb', 8.5], ['Jaylen Brown', 'pts', 24], ['Jaylen Brown', 'reb', 6.5], ['Derrick White', 'pts', 15.5], ['Derrick White', 'reb', 4.5]]);
    expect(dateFromFileName('props-2026-10-21.csv')).toBe('2026-10-21');
    expect(dateFromFileName('tonight.csv')).toBeNull();
  });
});

describe('NBA ESPN feeds', () => {
  test('a finished game’s box score: every line with the combined stats, DNP kept out', () => {
    const g = parseSummary(summary);
    expect(g).toMatchObject({ id: '401898406', away: 'MIA', home: 'ORL', final: true, awayScore: 115, homeScore: 136 });
    const paolo = g.players.find((p) => p.name === 'Paolo Banchero');
    expect(paolo).toMatchObject({ team: 'ORL', espnId: '4432573', played: true, min: 26, pts: 24, reb: 7, ast: 4, tpm: 1, tpa: 2, fgm: 5, fga: 11, ftm: 13, fta: 16, stl: 0, blk: 1, tov: 1, pra: 35, pr: 31, pa: 28, ra: 11, stlBlk: 1, dd: 0, td3: 0 });
    const bane = g.players.find((p) => p.name === 'Desmond Bane');
    expect(bane).toMatchObject({ pts: 23, tpm: 7, tpa: 12 });
    expect(g.players.find((p) => p.name === 'Pelle Larsson')).toMatchObject({ played: false, pts: 0 });
    expect(derived({ pts: 12, reb: 10, ast: 11, stl: 1, blk: 0 })).toMatchObject({ dd: 1, td3: 1, pra: 33 });
  });
  test('the scoreboard', () => {
    const j = { season: { year: 2027, type: 1 }, events: [{ id: '1', date: '2026-10-21T23:30Z', season: { year: 2027, type: 2 }, status: { type: { state: 'pre', completed: false, shortDetail: '7:30 PM' } }, competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: 'NY' }, score: '0' }, { homeAway: 'away', team: { abbreviation: 'BOS' }, score: '0' }], odds: [{ details: 'NY -3.5', overUnder: 221.5 }] }] }] };
    const s = parseScoreboard(j);
    expect(s.games[0]).toMatchObject({ id: '1', away: 'BOS', home: 'NY', final: false, awayScore: null, odds: { spread: 'NY -3.5', total: 221.5 } });
    expect(s.seasonYear).toBe(2027);
  });
});

describe('NBA PropFinder mapping', () => {
  const GAME = { gameDate: '2026-10-21T23:30:00Z', season: 2026, seasonType: 'REG', isHomeGame: false, opponent: { code: 'NYK' }, points: 31, rebounds: 9, assists: 5, threePointersMade: 4, steals: 2, blocks: 0, turnovers: 3, minutes: 36, oddStat: 1 };
  const PLAYER = { id: 'p1', name: 'Jayson Tatum', positionAbbreviation: 'SF', team: { code: 'BOS' }, stats: [GAME, { ...GAME, gameDate: '2026-10-19T23:30:00Z', points: 22, rebounds: 11, assists: 10 }], odds: [{ market: 'Points', line: 27.5, overOdds: -115, underOdds: -105 }, { market: 'Pts+Reb+Ast', line: 39.5, odds: -110 }] };
  test('game rows, lines, positions and the unread fields', () => {
    expect(gameRow(GAME)).toMatchObject({ date: '2026-10-21', season: 2026, opp: 'NY', home: false, pts: 31, reb: 9, ast: 5, tpm: 4, stl: 2, tov: 3, min: 36, pra: 45, pr: 40, pa: 36, ra: 14, stlBlk: 2, dd: 0, td3: 0 });
    expect(gameRow({ ...GAME, points: 22, rebounds: 11, assists: 10 })).toMatchObject({ dd: 1, td3: 1 });
    // Tracking figures read when the row has them, null (never 0) when it does not.
    expect(gameRow(GAME)).toMatchObject({ usg: null, rebCh: null, potAst: null });
    expect(gameRow({ ...GAME, usagePercentage: 31.4, reboundChances: 12, potentialAssists: 9 })).toMatchObject({ usg: 31.4, rebCh: 12, potAst: 9 });
    // The live spelling: usagePct as a fraction of the possessions, read as a percentage.
    expect(gameRow({ ...GAME, usagePct: 0.1274 })).toMatchObject({ usg: 12.7 });
    // The game's id rides along (the without-teammate splits read a teammate's games by it), null without one.
    expect(gameRow(GAME).gameId).toBeNull();
    expect(gameRow({ ...GAME, gameId: 401 }).gameId).toBe('401');
    const players = mapPlayers([PLAYER]);
    expect(players[0]).toMatchObject({ key: 'jayson tatum', team: 'BOS', pos: 'SF' });
    expect(players[0].props).toEqual([{ market: 'pts', line: 27.5, odds: -115, underOdds: -105, book: null, books: 1, isMain: true }, { market: 'pra', line: 39.5, odds: -110, underOdds: null, book: null, books: 1, isMain: true }]);
    expect(mapPlayers([{ ...PLAYER, positionAbbreviation: 'G-F' }])[0].pos).toBe('G');
    // The API's own shape (2026-10-20): one item per sportsbook and side, the main line flagged, quarter markets skipped.
    const item = (market, categoryMapping, sportsbook, selectionLine, price, points, isMain = true) => ({ id: 1, gameId: 'g', playerId: 'p', sportsbook, market, categoryMapping, isMain, selection: 'Jock Landale', selectionLine, price, points, lastUpdated: '2026-10-19T22:50:38Z' });
    const api = { ...PLAYER, odds: [
      item('1st Quarter Player Assists', 'Q1assists', 'BetRivers', 'over', 195, 0.5),
      item('Player Points', 'points', 'DraftKings', 'over', -115, 27.5), item('Player Points', 'points', 'DraftKings', 'under', -105, 27.5),
      item('Player Points', 'points', 'FanDuel', 'over', -110, 27.5), item('Player Points', 'points', 'FanDuel', 'over', 120, 29.5, false),
      item('Player Points + Rebounds + Assists', 'pointsReboundsAssists', 'DraftKings', 'over', -120, 39.5),
      item('Player Three Points Made', 'threePointsMade', 'DraftKings', 'over', -130, 2.5),
      item('Double Double', 'doubleDouble', 'DraftKings', 'yes', 140, 0.5),
    ] };
    expect(mapPlayers([api])[0].props).toEqual([
      // The first quarter's line is its own market since 2026-11-01 (it was skipped: the full game's must never take it).
      { market: 'q1_ast', line: 0.5, odds: 195, underOdds: null, book: 'BetRivers', books: 1, isMain: true },
      // The best price each side across the books, the under's book named; the no-vig chance from the book pricing both (2026-11-24).
      { market: 'pts', line: 27.5, odds: -110, underOdds: -105, book: 'FanDuel', underBook: 'DraftKings', books: 2, isMain: true, fair: 0.511, hold: 0.047, fairBooks: 1, lines: [{ line: 27.5, odds: -110, underOdds: -105, books: 2, main: true, fair: 0.511, fairBooks: 1, book: 'FanDuel', underBook: 'DraftKings' }, { line: 29.5, odds: 120, underOdds: null, books: 1, main: false, book: 'FanDuel' }] },
      { market: 'pra', line: 39.5, odds: -120, underOdds: null, book: 'DraftKings', books: 1, isMain: true },
      { market: 'tpm', line: 2.5, odds: -130, underOdds: null, book: 'DraftKings', books: 1, isMain: true },
      { market: 'dd', line: 0.5, odds: 140, underOdds: null, book: 'DraftKings', books: 1, isMain: true },
    ]);
    // A book flags an alternate ladder's rung main too (Drummond o1.5 points, 2026-10-20): of the
    // main lines the one nearest his own last-ten average is the play's line; the rest ride as `lines`.
    const ladder = { ...PLAYER, stats: [{ ...GAME, points: 8 }, { ...GAME, gameDate: '2026-10-19T23:30:00Z', points: 10 }], odds: [
      item('Player Points', 'points', 'BetRivers', 'over', -2000, 1.5), item('Player Points', 'points', 'BetRivers', 'over', -900, 3.5),
      item('Player Points', 'points', 'DraftKings', 'over', -115, 8.5), item('Player Points', 'points', 'DraftKings', 'under', -105, 8.5),
      item('Player Points', 'points', 'FanDuel', 'over', 130, 11.5, false),
    ] };
    const pts = mapPlayers([ladder])[0].props.find((x) => x.market === 'pts');
    expect(pts).toMatchObject({ line: 8.5, odds: -115, underOdds: -105, isMain: true });
    expect(pts.lines.map((x) => x.line)).toEqual([1.5, 3.5, 8.5, 11.5]);
    // A line priced against its own ladder is another market's (2026-11-07: a 25-point scorer's o5.5 at -143 between o3.5
    // at -24900 and o7.5 at -6150 read as his main line with a +68.6% edge): it leaves the ladder and the pick.
    const stray25 = { ...PLAYER, stats: [{ ...GAME, points: 25 }, { ...GAME, gameDate: '2026-10-19T23:30:00Z', points: 27 }], odds: [
      item('Player Points', 'points', 'BetRivers', 'over', -49900, 1.5), item('Player Points', 'points', 'BetRivers', 'over', -24900, 3.5),
      item('Player Points', 'points', 'Book B', 'over', -143, 5.5),
      item('Player Points', 'points', 'BetRivers', 'over', -6150, 7.5), item('Player Points', 'points', 'BetRivers', 'over', -3126, 9.5),
      item('Player Points', 'points', 'BetRivers', 'over', -1752, 11.5), item('Player Points', 'points', 'BetRivers', 'over', -801, 13.5),
      item('Player Points', 'points', 'DraftKings', 'over', -115, 25.5), item('Player Points', 'points', 'DraftKings', 'under', -105, 25.5),
    ] };
    const p25 = mapPlayers([stray25])[0].props.find((x) => x.market === 'pts');
    expect(p25).toMatchObject({ line: 25.5, odds: -115 });
    expect(p25.lines.map((x) => x.line)).toEqual([1.5, 3.5, 7.5, 9.5, 11.5, 13.5, 25.5]);
    // On the ladder the main rung is the pull's line, whatever a book flagged.
    const { ladderOf } = nbaBoard(COCKTAIL);
    const l25 = ladderOf(Array.from({ length: 10 }, (_, i) => ({ date: `2026-10-${String(20 - i).padStart(2, '0')}`, season: 2026, type: 'REG', min: 34, pts: 25 + (i % 3), reb: 5, ast: 4 })),
      { market: 'pts', season: 2026, prop: { ...p25, lines: p25.lines.map((x) => ({ ...x, main: x.line === 7.5 || x.main })) } });
    expect(l25.filter((r) => r.main).map((r) => r.line)).toEqual([25.5]);
    // The shooting lines whose names carry a market's word (the live pull, 2026-10-20: "Made Two Pointers" read as points,
    // "Threes Attempted" as threes) are markets of their own since 2026-11-01, each where it settles; the fantasy score
    // is no market.
    const stray = { ...PLAYER, odds: [
      item('Player Made Two Pointers', 'twoPointsMade', 'BetRivers', 'over', -150, 1.5), item('Player Two Pointers Attempted', 'twoPointsAtt', 'BetRivers', 'over', -150, 3.5),
      item('Player Fantasy Score (All)', 'fantasyPoints', 'BetRivers', 'over', -110, 30.5), item('Player Threes Attempted', 'threePointsAtt', 'BetRivers', 'over', -110, 4.5),
      item('Player Free Throws Attempted', 'freeThrowsAtt', 'BetRivers', 'over', -110, 3.5), item('Player Field Goals Made', 'fieldGoalsMade', 'BetRivers', 'over', -110, 7.5),
      item('Player Made Threes', 'threePointsMade', 'DraftKings', 'over', -120, 2.5), item('Player Points', 'points', 'DraftKings', 'over', -110, 26.5),
    ] };
    expect(mapPlayers([stray])[0].props.map((x) => `${x.market} ${x.line}`)).toEqual(['fg2m 1.5', 'fg2a 3.5', 'tpa 4.5', 'fta 3.5', 'fgm 7.5', 'tpm 2.5', 'pts 26.5']);
    // A window of minutes is no game line (2026-10-30: o0.5 / o1.5 points at the top of the list for a 14.6 and a 23.5
    // projection), whatever the spelling; nor, whatever its market's name, a main line under 40% of his own average.
    const windows = { ...PLAYER, odds: [
      ...['Player Points - First 3 Minutes', 'Points in First 5 Minutes', '1st 3 Min Points'].flatMap((m) => [item(m, 'points', 'DraftKings', 'over', -110, 1.5), item(m, 'points', 'DraftKings', 'under', -110, 1.5)]),
      item('Player Points', 'first3MinPoints', 'FanDuel', 'over', -105, 0.5), item('Player Points', 'points3min', 'BetRivers', 'over', -105, 0.5),
      item('Player Points', 'points', 'DraftKings', 'over', -125, 26.5), item('Player Points', 'points', 'DraftKings', 'under', -105, 26.5),
    ] };
    // Since 2026-11-01 the first three minutes are a market of their own (the game rows carry the figure), whatever the
    // spelling; a window with no figure (the first five) is still no line, and none reaches the full game's points.
    expect(mapPlayers([windows])[0].props.map((x) => `${x.market} ${x.line}`).sort()).toEqual(['m3_pts 1.5', 'pts 26.5']);
    const low = { ...PLAYER, odds: [
      item('Player Points', 'points', 'Book A', 'over', -110, 1.5), item('Player Points', 'points', 'Book A', 'under', -110, 1.5),
      item('Player Points', 'points', 'DraftKings', 'over', -130, 26.5), item('Player Points', 'points', 'DraftKings', 'under', 100, 26.5),
    ] };
    const lowPts = mapPlayers([low])[0].props.find((x) => x.market === 'pts');   // his last ten: 31 and 22 a game
    expect(lowPts.line).toBe(26.5);
    expect(lowPts.lines.map((x) => x.line)).toEqual([1.5, 26.5]);
    // Preseason rows are left out of the logs and the anchor (LeBron's o14.5 points, 2026-10-20), and the
    // main line priced both ways by the most books wins before the one nearest his average.
    const pre = { ...ladder, stats: [{ ...GAME, points: 9, seasonType: 'PRE' }, { ...GAME, gameDate: '2026-10-19T23:30:00Z', points: 10, seasonType: 'PRE' }, { ...GAME, gameDate: '2026-04-10T23:30:00Z', points: 28, season: 2025 }], odds: [
      item('Player Points', 'points', 'BetRivers', 'over', -300, 9.5), item('Player Points', 'points', 'DraftKings', 'over', -115, 26.5), item('Player Points', 'points', 'DraftKings', 'under', -105, 26.5), item('Player Points', 'points', 'FanDuel', 'over', -110, 26.5),
    ] };
    const preP = mapPlayers([pre])[0];
    expect(preP.games.map((g) => g.pts)).toEqual([28]);
    expect(preP.props.find((x) => x.market === 'pts').line).toBe(26.5);
    // Without a log the most books decide, and the flag still beats an unflagged line.
    expect(mapPlayers([{ ...ladder, stats: [] }])[0].props.find((x) => x.market === 'pts').line).toBe(8.5);
    // The books price their whole ladder both ways (2026-10-29: four books on o4.5 points at -10421 / +2500, two on
    // the real line): the main line is the one priced nearest a coin flip, never the rung with the most books.
    const both = (book, line, over, under, main = true) => [item('Player Points', 'points', book, 'over', over, line, main), item('Player Points', 'points', book, 'under', under, line, main)];
    const priced = { ...ladder, odds: [
      ...both('BetRivers', 4.5, -10421, 2500), ...both('bet365', 4.5, -8000, 2000), ...both('Unibet', 4.5, -9000, 2200), ...both('Pinnacle', 4.5, -7500, 1900),
      ...both('BetRivers', 8.5, -600, 400), ...both('DraftKings', 12.5, -115, -105), ...both('FanDuel', 12.5, -110, -110),
      ...both('DraftKings', 16.5, 180, -240, false),
    ] };
    const main = mapPlayers([priced])[0].props.find((x) => x.market === 'pts');
    expect(main).toMatchObject({ line: 12.5, odds: -110, underOdds: -105, books: 2, isMain: true });
    expect(main.lines.map((x) => x.line)).toEqual([4.5, 8.5, 12.5, 16.5]);
    // One side priced on the real line, the rung both ways: still the real line.
    const oneSide = { ...ladder, odds: [...both('BetRivers', 4.5, -10421, 2500), item('Player Points', 'points', 'DraftKings', 'over', -112, 12.5)] };
    expect(mapPlayers([oneSide])[0].props.find((x) => x.market === 'pts').line).toBe(12.5);
    // The NBA keeps what the board does not read (`keepExtra`): listed as stored, not unread.
    expect(fieldsSeen([PLAYER], []).unread).toEqual([]);
    expect(fieldsSeen([PLAYER], []).stored).toEqual(['oddStat']);
    const seen = fieldsSeen([PLAYER], []).markets;
    expect(Object.values(seen).reduce((s, m) => s + m.n, 0)).toBeGreaterThan(0);
    expect(Object.values(seen).every((m) => typeof m.n === 'number')).toBe(true);
  });
  // Vincent, 2026-11-08: "fix the propfinder injury report 404" → option 1, ESPN's league feed as the NBA's report.
  test('the NBA binding asks PropFinder for no injury report: ESPN\'s feed is the report', async () => {
    const calls = [];
    const got = await nbaFetchInjuries({ teams: [{ id: 1, code: 'BOS' }], byAbbr: { BOS: { id: 1 } }, slateAbbrs: ['BOS'], get: async (path) => { calls.push(path); return {}; } });
    expect(got).toMatchObject({ rows: [], source: 'espn', errors: [] });
    expect(got.error).toBeUndefined();
    expect(calls).toEqual([]);
  });
  test('the injury report, live: the games payload first, the per-team route as the fallback; statuses onto the players', async () => {
    const teams = [{ id: 1, code: 'BOS' }, { id: 2, code: 'NYK' }];
    const byAbbr = { BOS: teams[0], NY: teams[1] };
    const report = JSON.stringify({ data: [{ team: { id: 1 }, player: { id: 'p1', name: 'Jayson Tatum', position: 'SF' }, status: 'out', type: 'Achilles' }] });
    const calls = [];
    const v2 = async (path) => { calls.push(path); if (path.startsWith('/NBA/v2?sportsbooks=draftkings&sportsbooks=fanduel')) return { games: [], players: [], depthCharts: [], injuryReport: report }; throw new Error('404'); };
    const got = await fetchInjuries({ teams, byAbbr, slateAbbrs: ['BOS', 'NY'], get: v2 });
    expect(got.source).toBe('v2');
    expect(calls).toHaveLength(1);
    expect(got.rows).toEqual([{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', status: 'Out', detail: 'Achilles', raw: 'out', date: null }]);
    expect(got.keys).toEqual(['games', 'players', 'depthCharts', 'injuryReport']);
    expect(got.sample).toMatchObject({ status: 'out' });
    // Without the games payload, the per-team route; one refusal ends it.
    const perTeam = async (path) => { if (path.startsWith('/NBA/v2')) throw new Error('PropFinder 404 for /NBA/v2'); if (path === '/injuries/nba/1') return [{ id: 7, name: 'Jaylen Brown', status: 'Questionable', position: 'SG' }]; if (path === '/injuries/nba/2') return []; throw new Error('404'); };
    const fb = await fetchInjuries({ teams, byAbbr, slateAbbrs: ['BOS', 'NY'], get: perTeam });
    expect(fb.source).toBe('teams');
    expect(fb.rows).toEqual([{ id: '7', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SG', status: 'Questionable', detail: null, raw: 'Questionable', date: null }]);
    expect(fb.errors[0]).toContain('404');
    const none = await fetchInjuries({ teams, byAbbr, slateAbbrs: ['BOS'], get: async () => { throw new Error('down'); } });
    expect(none).toMatchObject({ rows: [], source: null });
    expect(none.error).toContain('down');
    // Onto the players: the report by id, then team + name; the depth chart's flag when the report says nothing.
    const players = [{ id: 'p1', key: 'jayson tatum', team: 'BOS' }, { id: 'x', key: 'jaylen brown', team: 'BOS' }, { id: 'y', key: 'josh hart', team: 'NY' }, { id: 'z', key: 'nobody', team: 'NY' }];
    applyInjuries(players, [...got.rows, ...fb.rows], { NY: { SG: [{ key: 'josh hart', injury: 'Out' }] } });
    expect(players.map((p) => [p.injury || null, p.injuryFrom || null])).toEqual([['Out', 'report'], ['Questionable', 'report'], ['Out', 'depth'], [null, null]]);
    expect(players[0].injuryDetail).toBe('Achilles');
    expect(fieldsSeen([PLAYER], [], got).sample.injury).toContain('Achilles');
    expect(fieldsSeen([PLAYER], [], got).sample.gamesPayload).toBe('games, players, depthCharts, injuryReport');
  });
  test('a team’s depth chart, in the shape the NHL team objects carry', () => {
    const team = { code: 'BOS', depthChart: { positions: { PG: { players: [{ full_name: 'Payton Pritchard', depth: 1, status: 'ACT', reference: '11' }, { full_name: 'Devin Carter', depth: 2, status: 'ACT' }] }, C: { players: [{ full_name: 'Neemias Queta', depth: 1 }] } } } };
    expect(depthChart(team)).toEqual({ PG: [{ name: 'Payton Pritchard', key: 'payton pritchard', depth: 1, status: 'ACT', starter: null, injury: null, id: '11' }, { name: 'Devin Carter', key: 'devin carter', depth: 2, status: 'ACT', starter: null, injury: null, id: null }], C: [{ name: 'Neemias Queta', key: 'neemias queta', depth: 1, status: null, starter: null, injury: null, id: null }] });
    expect(depthChart({ code: 'BOS' })).toBeNull();
    // The NBA shape: the chart as a JSON string in `data` (checked 2026-10-20), with the starter and injury flags.
    const nba = { code: 'CHI', depthChart: { id: 1, teamId: 't', data: JSON.stringify({ id: 't', alias: 'CHI', positions: { C: { name: 'C', players: [{ id: 'x1', depth: 1, full_name: 'Nic Claxton', nba_com_starter: true, espn_injury_status: 'Out' }, { id: 'x2', depth: 2, full_name: 'Jalen Smith' }] }, PG: { players: [{ id: 'x3', depth: 1, full_name: 'Josh Giddey', nba_com_starter: true }] } } }) } };
    expect(depthChart(nba)).toEqual({ C: [{ name: 'Nic Claxton', key: 'nic claxton', depth: 1, status: null, starter: true, injury: 'Out', id: 'x1' }, { name: 'Jalen Smith', key: 'jalen smith', depth: 2, status: null, starter: null, injury: null, id: 'x2' }], PG: [{ name: 'Josh Giddey', key: 'josh giddey', depth: 1, status: null, starter: true, injury: null, id: 'x3' }] });
    expect(depthChart({ code: 'CHI', depthChart: { data: 'not json' } })).toBeNull();
    expect(fieldsSeen([], [team]).sample.depthChart).toContain('Payton Pritchard');
  });
  test('a team short of N games this season reads its season row on the last-N tab, not last season\'s last N (2026-11-02: ATL)', () => {
    const row = (season, lastNGames, gp, pts) => ({ type: 'Opponent', position: 'PG', seasonYear: season, seasonType: 'REG', lastNGames, gamesPlayed: gp, points: pts });
    // ATL: 8 games this season, no L10 row for it yet; last season's L10 row is there. BOS: 10 games, its L10 published.
    const teams = [{ code: 'ATL', stats: [row(2026, 0, 8, 30), row(2025, 10, 10, 35.2)] }, { code: 'BOS', stats: [row(2026, 0, 10, 24), row(2026, 10, 10, 25)] }];
    const d = defenseAllowed(teams, { season: 2026 });
    expect(d.windows.l10.teams.ATL.PG).toMatchObject({ gp: 8, pts: 30, short: true, season: 2026 });
    expect(d.windows.l10.teams.BOS.PG).toMatchObject({ gp: 10, pts: 25 });
    expect(d.windows.l10.teams.BOS.PG.short).toBeUndefined();
    expect(d.windows.l10.season).toBe(2026);
    expect(d.windows.l10.ranks.ATL.PG.short).toBeUndefined();
    // A window nobody publishes, this season or last, is no tab.
    expect(d.windows.l20).toBeUndefined();
  });
  test('what each defense allows per position, from the positions the rows carry', () => {
    // PropFinder's NBA rows are per-game figures already (no division by the games); a playoff row is not the season's.
    const row = (pos, pts, reb = 6, ast = 4) => ({ type: 'Opponent', position: pos, seasonYear: 2026, seasonType: 'REG', gamesPlayed: 5, points: pts / 5, rebounds: reb, assists: ast });
    const teams = [{ code: 'BOS', stats: [row('PG', 120), row('C', 100)] }, { code: 'NYK', stats: [row('PG', 150), row('C', 110)] }, { code: 'MIA', stats: [row('PG', 135)] }];
    const d = defenseAllowed(teams, { season: 2026 });
    expect(d.positions.sort()).toEqual(['C', 'PG']);
    expect(d.teams.NY.PG).toMatchObject({ gp: 5, pts: 30, reb: 6, ast: 4, pra: 40 });
    expect(defenseAllowed([{ code: 'NYK', stats: [{ ...row('PG', 150), seasonType: 'PST' }] }], { season: 2026 }).teams.NY).toBeUndefined();
    expect(d.ranks.NY.PG.pts).toBe(1);
    expect(d.ranks.MIA.PG.pts).toBe(2);
    expect(d.ranks.BOS.PG.pts).toBe(3);
    expect(d.ranks.NY.C.pts).toBe(1);
    // A stat a row leaves out is 0 when other rows of the pull carry it (PropFinder drops a zero: 2026-10-30 WSH,
    // LAL and HOU had allowed no blocks to PGs and their rows had no `blocks` key), so the cell, the combined stat
    // and a bottom rank are there; a stat no row carries stays unread, and a row with no figures stays empty.
    const zeroed = [
      { code: 'BOS', stats: [{ ...row('PG', 120), steals: 2, blocks: 0.8 }] },
      { code: 'NYK', stats: [{ ...row('PG', 150), steals: 1.5 }] },
      { code: 'MIA', stats: [{ ...row('PG', 135), steals: 1, blocks: 0.4 }] },
    ];
    const z = defenseAllowed(zeroed, { season: 2026 });
    expect(z.teams.NY.PG).toMatchObject({ stl: 1.5, blk: 0, stlBlk: 1.5 });
    expect(z.teams.NY.PG.tov).toBeUndefined();
    expect(z.ranks.NY.PG.blk).toBe(3);
    expect(z.ranks.BOS.PG.blk).toBe(1);
    expect(z.league.PG.blk).toBeCloseTo(0.4, 5);
    expect(defenseAllowed(zeroed, { season: 2026 }).teams.BOS.PG.ftm).toBeUndefined();
    expect(defenseAllowed([{ code: 'BOS', stats: [{ type: 'Opponent', position: 'PG', seasonYear: 2026, seasonType: 'REG', gamesPlayed: 5 }, row('C', 100)] }], { season: 2026 }).teams.BOS.PG.pts).toBeUndefined();
    // The team's own totals and what it gives up in all ride along, with the league's average of the former.
    const withTotals = teams.map((t) => ({ ...t, stats: [...t.stats, { ...row('All', t.code === 'BOS' ? 600 : 550), type: 'Team' }, { ...row('All', 560) }, { ...row('All', 580), type: 'Team', lastNGames: 10, gamesPlayed: 10 }, { ...row('All', 540), lastNGames: 10, gamesPlayed: 10 }] }));
    const wt = defenseAllowed(withTotals, { season: 2026 });
    expect(wt.totals.BOS.for.pts).toBe(120);
    expect(wt.totals.BOS.against.pts).toBe(112);
    expect(wt.leagueFor.pts).toBeCloseTo((120 + 110 + 110) / 3, 2);
    // The last ten this season ride on the totals (the characteristics card's trend), last season too when the rows carry it.
    expect(wt.totals.BOS.l10.for).toMatchObject({ pts: 116, gp: 10 });
    expect(wt.totals.BOS.l10.against).toMatchObject({ pts: 108 });
    expect(wt.totals.BOS.prior).toBeNull();
    expect(d.totals).toEqual({});
    // Early in the season the table is this season's from the team's first game (two games: this
    // season's 35 a game, not last season's 22 and no blend of the two); a position without a game
    // this season yet reads last season's row and says so (`held`).
    const early = [
      { code: 'BOS', stats: [{ ...row('PG', 175), gamesPlayed: 2 }, { ...row('PG', 110), seasonYear: 2025, gamesPlayed: 82 }, { ...row('C', 0), gamesPlayed: 0 }, { ...row('C', 20), seasonYear: 2025, gamesPlayed: 82 }] },
      { code: 'NYK', stats: [{ ...row('PG', 150), seasonYear: 2025, gamesPlayed: 82 }] },
    ];
    const e = defenseAllowed(early, { season: 2026 });
    expect(e.teams.BOS.PG).toMatchObject({ gp: 2, season: 2026, pts: 35 });
    expect(e.teams.BOS.PG.held).toBeUndefined();
    expect(e.teams.BOS.PG.prior).toBeUndefined();
    expect(e.teams.BOS.C).toMatchObject({ gp: 0, prior: 82, priorSeason: 2025, season: 2025, held: true, pts: 4 });
    expect(e.teams.NY.PG).toMatchObject({ gp: 0, prior: 82, season: 2025, held: true, pts: 30 });
    expect(e.ranks.BOS.PG.pts).toBe(1);
    expect(e.ranks.NY.PG.pts).toBe(2);
    // Last season's full table rides along as `prior`, ranked on its own: NY's 30 over BOS's 22.
    expect(e.prior).toMatchObject({ season: 2025, count: 2 });
    expect(e.prior.teams.BOS.PG.pts).toBe(22);
    expect(e.prior.teams.NY.PG.pts).toBe(30);
    expect(e.prior.ranks.NY.PG.pts).toBe(1);
    expect(e.prior.ranks.BOS.PG.pts).toBe(2);
    expect(e.prior.league.PG.pts).toBe(26);
    expect(d.prior).toBeNull();   // no last-season rows in the plain fixture
    // The league's average per position and stat rides along, and the last-N windows PropFinder publishes with their own ranks.
    expect(d.league.PG.pts).toBeCloseTo((24 + 30 + 27) / 3, 2);
    expect(d.windows).toEqual({});
    const windowed = teams.map((t) => ({ ...t, stats: [...t.stats, { ...row('PG', t.code === 'BOS' ? 160 : 100), lastNGames: 5 }, { ...row('PG', 60), lastNGames: 10, gamesPlayed: 10 }] }));
    const w = defenseAllowed(windowed, { season: 2026 });
    expect(Object.keys(w.windows).sort()).toEqual(['l10', 'l5']);
    expect(w.windows.l5.teams.BOS.PG).toMatchObject({ pts: 32, lastN: 5, gp: 5 });
    expect(w.windows.l5.ranks.BOS.PG.pts).toBe(1);
    expect(w.windows.l5.ranks.NY.PG.pts).toBe(2);
    expect(w.windows.l5.league.PG.pts).toBeCloseTo((32 + 20 + 20) / 3, 2);
    expect(w.windows.l10.teams.NY.PG.pts).toBe(12);
    expect(w.windows.l5.count).toBe(3);
    expect(w.windows.l5.season).toBe(2026);
    // Before this season's first game the windows are last season's final games, and say so.
    const lastYear = teams.map((t) => ({ ...t, stats: [...t.stats, { ...row('PG', 100), seasonYear: 2025, lastNGames: 5 }] }));
    expect(defenseAllowed(lastYear, { season: 2026 }).windows.l5).toMatchObject({ season: 2025, lastN: 5 });
    // The season table is untouched by the window rows.
    expect(w.teams.NY.PG.pts).toBe(30);
  });
  test('a zero PropFinder leaves off the row reads 0 once the pull confirms the key, never before', () => {
    // 2026-10-30: the PG rows of WSH, LAL and HOU carried no `blocks` key where the Defensive Matchups
    // export showed 0.0 (rank 27), so their blocks and stocks cells were missing and a guard's matchup
    // against them read as no table (factor 1) instead of the hardest in the league.
    const row = (pos, extra = {}) => ({ type: 'Opponent', position: pos, seasonYear: 2026, seasonType: 'REG', gamesPlayed: 5, points: 24, rebounds: 6, assists: 4, steals: 1.5, ...extra });
    const teams = [
      { code: 'BOS', stats: [row('PG', { blocks: 0.8 })] },
      { code: 'NYK', stats: [row('PG', { blocks: 0.4 })] },
      { code: 'WAS', stats: [row('PG')] },
    ];
    const d = defenseAllowed(teams, { season: 2026 });
    expect(d.teams.WSH.PG).toMatchObject({ stl: 1.5, blk: 0, stlBlk: 1.5 });
    expect(d.ranks.WSH.PG.blk).toBe(3);
    expect(d.ranks.WSH.PG.stlBlk).toBe(3);
    expect(d.ranks.BOS.PG.blk).toBe(1);
    expect(d.league.PG.blk).toBeCloseTo(0.4, 2);
    // No row in the pull carries blocks: the key stays off every row (the spelling is unknown, `fieldsSeen.unread` says so).
    const none = defenseAllowed(teams.map((t) => ({ ...t, stats: t.stats.map(({ blocks, ...r }) => r) })), { season: 2026 });
    expect(none.teams.WSH.PG.blk).toBeUndefined();
    expect(none.teams.BOS.PG.stlBlk).toBeUndefined();
    expect(none.ranks.BOS.PG.blk).toBeUndefined();
    // The same on last season's table, the windows and the totals: a Team row's keys are confirmed by the Team rows.
    const more = [
      { code: 'BOS', stats: [row('PG', { blocks: 0.8 }), row('PG', { blocks: 0.6, seasonYear: 2025, gamesPlayed: 82 }), row('PG', { blocks: 0.7, lastNGames: 5 }), { ...row('All', { blocks: 5 }), type: 'Team' }, row('All', { blocks: 4.5 })] },
      { code: 'WAS', stats: [row('PG'), row('PG', { seasonYear: 2025, gamesPlayed: 82 }), row('PG', { lastNGames: 5 }), { ...row('All'), type: 'Team' }, row('All')] },
    ];
    const m = defenseAllowed(more, { season: 2026 });
    expect(m.prior.teams.WSH.PG).toMatchObject({ blk: 0, stlBlk: 1.5 });
    expect(m.prior.ranks.WSH.PG.blk).toBe(2);
    expect(m.windows.l5.teams.WSH.PG).toMatchObject({ blk: 0, stlBlk: 1.5 });
    expect(m.windows.l5.ranks.WSH.PG.blk).toBe(2);
    expect(m.totals.WSH.for.blk).toBe(0);
    expect(m.totals.WSH.against.blk).toBe(0);
    // One pull, one spelling: a key the Opponent rows carry is read as 0 on a Team row with figures that lacks it too.
    const oppOnly = [
      { code: 'BOS', stats: [row('PG', { blocks: 0.8 }), { ...row('All'), type: 'Team' }] },
      { code: 'WAS', stats: [row('PG'), { ...row('All'), type: 'Team' }] },
    ];
    const o = defenseAllowed(oppOnly, { season: 2026 });
    expect(o.teams.WSH.PG.blk).toBe(0);
    expect(o.totals.BOS.for.blk).toBe(0);
    expect(o.totals.WSH.for.blk).toBe(0);
  });
});

describe('NBA board', () => {
  const games = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: true, state: 'post', awayScore: 110, homeScore: 104, detail: 'Final' }];
  const log = (date, pts, reb, ast) => ({ date, season: 2026, type: 'REG', opp: 'NY', pts, reb, ast, tpm: 3, stl: 1, blk: 0, tov: 2, pra: pts + reb + ast, pr: pts + reb, pa: pts + ast, ra: reb + ast, stlBlk: 1, dd: reb >= 10 && pts >= 10 ? 1 : 0, td3: 0 });
  const logs = [[30, 8, 5], [25, 11, 6], [33, 7, 4], [28, 12, 8], [19, 6, 3], [31, 9, 5], [27, 10, 6], [35, 8, 7]].map(([p, r, a], i) => log(`2026-10-${String(20 - i).padStart(2, '0')}`, p, r, a));
  const sheets = [{ id: 's1', fileName: 'props-2026-10-21.csv', at: '2026-10-21T12:00:00Z', rows: [
    { player: 'Jayson Tatum', team: 'BOS', pos: 'SF', market: 'pts', group: 'points', line: 27.5, side: 'over', odds: -115, hit: { l10: 0.6 }, avg: {} },
    { player: 'Jayson Tatum', team: 'BOS', pos: 'SF', market: 'dd', group: 'combos', line: 0.5, side: 'yes', odds: 150, hit: { l10: 0.4 }, avg: {} },
    { player: 'Jalen Brunson', team: 'NY', pos: 'PG', market: 'ast', group: 'assists', line: 6.5, side: 'over', odds: -120, hit: { l5: 0.8, l10: 0.7, season: 0.7 }, avg: {} },
  ] }];
  const pf = { at: '2026-10-21T14:00:00Z', data: { players: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: logs, props: [{ market: 'reb', line: 8.5, odds: -110, underOdds: -110 }] }], defense: { count: 3, teams: { NY: { SF: { pts: 28 } } }, ranks: { NY: { SF: { pts: 1 } } } } } };
  const results = { g1: { id: 'g1', final: true, players: [
    { name: 'Jayson Tatum', team: 'BOS', played: true, pts: 29, reb: 12, ast: 4, pra: 45, dd: 1, td3: 0 },
    { name: 'Jalen Brunson', team: 'NY', played: true, pts: 24, reb: 3, ast: 9, pra: 36, dd: 0, td3: 0 },
  ] } };
  test('the stored box score settles who played: a player listed out who played is back on the board (Nembhard, 2026-10-30)', () => {
    const buildBoard = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, pull: null }).buildBoard;
    const gid = (i) => `g${i}`;
    const brownLogs = logs.map((g, i) => ({ ...log(g.date, i < 3 ? 34 : 20, 6, 4), gameId: gid(i), min: 35 }));
    const tatumLogs = logs.map((g, i) => ({ ...g, gameId: gid(i), min: 34 })).filter((_, i) => i >= 3);
    const pfInj = { at: pf.at, data: { ...pf.data, players: [
      { id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: tatumLogs, props: [{ market: 'reb', line: 8.5, odds: -110, underOdds: -110 }], injury: 'Out', injuryDetail: 'Achilles', injuryFrom: 'report' },
      { id: 'p2', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SG', games: brownLogs, props: [{ market: 'pts', line: 24.5, odds: -110, underOdds: -110 }] },
    ], injuries: { source: 'v2', rows: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', status: 'Out', detail: 'Achilles', date: '2026-10-21' }] } } };
    const before = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfInj, results: {} }).games[0];
    expect(before.out).toBe(1);
    expect(before.sides.BOS.players.find((p) => p.player === 'Jayson Tatum').out).toBe(true);
    // The game stored: Tatum played 36 minutes, Brown did not play.
    const stored = { g1: { id: 'g1', final: true, players: [
      { name: 'Jayson Tatum', team: 'BOS', played: true, min: 36, pts: 29, reb: 12, ast: 4, pra: 45, dd: 1, td3: 0 },
      { name: 'Jaylen Brown', team: 'BOS', played: false, min: null, pts: null, reb: null, ast: null },
    ] } };
    const after = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfInj, results: stored }).games[0];
    const tatum = after.sides.BOS.players.find((p) => p.player === 'Jayson Tatum');
    expect(tatum.out).toBe(false);
    expect(tatum.injury).toBeNull();
    expect(tatum.injuryFrom).toBe('boxscore');
    expect(tatum.health).toBe('In');
    expect(after.tables.rebounds.rows.concat(after.tables.rebounds.next).find((x) => x.player === 'Jayson Tatum')).toMatchObject({ actual: 12, hit: true });
    // Brown sat: out on the box score, his rows off the tables, Tatum's split no longer reads w/o Brown's absence.
    const brown = after.sides.BOS.players.find((p) => p.player === 'Jaylen Brown');
    expect(brown.out).toBe(true);
    expect(brown.injury).toBe('Out');
    expect(brown.injuryDetail).toBe('did not play');
    expect(after.out).toBe(1);
    expect(after.sides.BOS.out.map((a) => a.name)).toEqual(['Jaylen Brown']);
    expect(after.tables.points.rows.concat(after.tables.points.next).find((x) => x.player === 'Jaylen Brown')).toBeUndefined();
    const b = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfInj, results: stored });
    expect(b.notes.find((n) => n.startsWith('Played despite the report'))).toMatch(/Jayson Tatum \(BOS, listed Out\)/);
    expect(b.notes.find((n) => n.startsWith('Out tonight'))).toMatch(/Jaylen Brown \(BOS, Out, did not play\)/);
    expect(pfInj.data.players[0].injury).toBe('Out');   // the stored pull untouched
  });
  test('the injury report: a player out keeps his chip but loses his table rows; a teammate reads w/o him', () => {
    // The arithmetic below on the board without the pull toward his role (its own check at the end, and
    // __tests__/nba-cocktail.test.js), so the split, the minutes and the lift read as they add up.
    const buildBoard = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, pull: null }).buildBoard;
    const gid = (i) => `g${i}`;
    // Brown's eight games (newest first): 34 points in the three without Tatum, 20 in the five with him.
    const brownLogs = logs.map((g, i) => ({ ...log(g.date, i < 3 ? 34 : 20, 6, 4), gameId: gid(i), min: 35 }));
    const tatumLogs = logs.map((g, i) => ({ ...g, gameId: gid(i), min: 34 })).filter((_, i) => i >= 3);   // no rows for g0–g2: he sat them
    const pfInj = { at: pf.at, data: { ...pf.data, players: [
      { id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: tatumLogs, props: [{ market: 'reb', line: 8.5, odds: -110, underOdds: -110 }], injury: 'Out', injuryDetail: 'Achilles' },
      { id: 'p2', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SG', games: brownLogs, props: [{ market: 'pts', line: 24.5, odds: -110, underOdds: -110 }] },
    ], injuries: { source: 'v2', rows: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', status: 'Out', detail: 'Achilles', date: null }] } } };
    const b = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfInj, results: {} });
    const g = b.games[0];
    expect(g.tables.rebounds.rows.find((x) => x.player === 'Jayson Tatum')).toBeUndefined();
    expect(g.tables.rebounds.next.find((x) => x.player === 'Jayson Tatum')).toBeUndefined();
    expect(g.out).toBe(1);
    expect(b.plays).toBe(1);
    const tatum = g.sides.BOS.players.find((p) => p.player === 'Jayson Tatum');
    expect(tatum).toMatchObject({ injury: 'Out', injuryDetail: 'Achilles', out: true, without: null });
    expect(tatum.plays).toHaveLength(1);
    // Brown over 24.5 points: 3 of 8 overall, 3 of 3 without Tatum; every window moves toward the split's 100% at
    // 3 / (3 + 4) = 0.429: the season 0.375 → 0.643, the last five 0.6 → 0.771.
    const brown = [...g.tables.points.rows, ...g.tables.points.next].find((x) => x.player === 'Jaylen Brown');
    expect(brown).toMatchObject({ out: false, injury: null, rates: { l5: 0.771, l10: 0.643, season: 0.643 } });
    expect(brown.without).toMatchObject({ names: ['Tatum'], n: 3, rate: 1, rateN: 3, seasonAll: 0.375, avg: 34, avgAll: 25.3, weight: 0.429 });
    expect(brown.without.absent[0]).toMatchObject({ name: 'Jayson Tatum', status: 'Out', detail: 'Achilles', together: 5, of: 8 });
    expect(brown.avg).toMatchObject({ l5: 28.4, l10: 25.3, season: 29 });   // the season average behind the play, moved toward his 34 without Tatum
    const side = g.sides.BOS.players.find((p) => p.player === 'Jaylen Brown');
    expect(side.own.pts).toMatchObject({ all: 25.3, without: 34, n: 3, season: 25.3 });   // the windows stay plain: ownRate moves the whole rate toward the split
    expect(side.without).toMatchObject({ names: ['Tatum'], n: 3, weight: 0.429 });
    // The split first: Brown's 25.3 moves toward his 34 without Tatum at 3 / (3 + 4) → 29.0. Tatum's minutes go to
    // the ones who play: his 34 a game, for the 5 of Brown's 8 games he was part of, Brown's share of the game (35 of
    // 240) → +3.1 on Brown's 35, 38.1 capped at 38; the NBA's minutes factor lifts no rate (`factorMax` 1), so the
    // minutes are read and stand at × 1. His production: 28 a game × 0.625 × 20% (the NBA's vacated share) to the
    // priced players (Brown alone here) at 1 − the split's weight = 2.0 on top, whole, since no extra minutes add any
    // of it. Brown's rate 31.0 (his windows at the NBA's cocktail: the season with his last ten at 0.65 / 0.35, this
    // season's games), the ladder's centre and the range with it.
    expect(side.minutes).toMatchObject({ base: 35, recent: 35, vacated: 3, tonight: 38, factor: 1, from: ['Jayson Tatum'] });
    expect(side.own.pts).toMatchObject({ lift: 2, liftFrom: ['Jayson Tatum'] });
    expect(side.own.pts.minFactor).toBeUndefined();
    expect(side.ranges.pts).toMatchObject({ rate: 31, lift: 2, liftFrom: ['Jayson Tatum'], minutes: null, exp: 31 });
    expect(side.ladders.pts[0].rate).toBe(31);
    expect(b.notes.find((n) => n.startsWith('Vacated production'))).toContain('BOS: Jaylen Brown +2 pts (Tatum out)');
    expect(b.notes.find((n) => n.startsWith('Vacated production'))).toContain('20% of it to the priced players');
    expect(b.notes.find((n) => n.startsWith('Rotation'))).toBeUndefined();
    // With the minutes factor's ceiling and the vacated share as they were (1.3, 60%): × 1.086 → 31.5, and 6.0 of
    // Tatum's production less the 2.5 points the extra minutes already add = 3.5 on top: 35.0.
    const lifted = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, factorMax: FACTOR_MAX, vacatedShare: VACATED_SHARE, pull: null }).buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfInj, results: {} });
    const liftedSide = lifted.games[0].sides.BOS.players.find((p) => p.player === 'Jaylen Brown');
    expect(liftedSide.minutes).toMatchObject({ tonight: 38, factor: 1.086 });
    expect(liftedSide.ranges.pts).toMatchObject({ rate: 35, lift: 3.5, minutes: 1.086, exp: 35 });
    expect(lifted.notes.find((n) => n.startsWith('Rotation'))).toContain('BOS: Jaylen Brown 38 min (35 behind his rate, +3 with Tatum out) × 1.086');
    // A season-long absence hands over nothing: Brown's averages were earned without him already.
    const gone = { ...pfInj, data: { ...pfInj.data, players: pfInj.data.players.map((p) => (p.key === 'jayson tatum' ? { ...p, games: p.games.map((g) => ({ ...g, gameId: 'old' + g.gameId })) } : p)) } };
    const goneSide = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: gone, results: {} }).games[0].sides.BOS.players.find((p) => p.player === 'Jaylen Brown');
    expect(goneSide.own.pts.lift).toBeUndefined();
    expect(goneSide.ranges.pts.lift).toBeNull();
    expect(goneSide.minutes).toMatchObject({ base: 35, tonight: 35, vacated: 0, factor: 1, from: [] });
    expect(goneSide.ranges.pts.minutes).toBeNull();
    expect(side.ladders.pts.find((r) => r.main).proj).toBeGreaterThan(buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: { ...pfInj, data: { ...pfInj.data, injuries: { rows: [] }, players: pfInj.data.players.map((p) => ({ ...p, injury: null })) } }, results: {} }).games[0].sides.BOS.players.find((p) => p.player === 'Jaylen Brown').ladders.pts.find((r) => r.main).proj);
    expect(b.notes.find((n) => n.startsWith('Out tonight'))).toContain('Jayson Tatum (BOS, Out, Achilles)');
    expect(b.notes.find((n) => n.startsWith('Without-teammate reads'))).toContain('Jaylen Brown w/o Tatum (3 games: 100% over 24.5 Points, 34 a game)');
    // Nobody out: no split, nothing muted, the plain reads.
    const plain = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: { ...pfInj, data: { ...pfInj.data, injuries: { rows: [] }, players: pfInj.data.players.map((p) => ({ ...p, injury: null })) } }, results: {} });
    expect(plain.games[0].out).toBe(0);
    expect([...plain.games[0].tables.points.rows, ...plain.games[0].tables.points.next].find((x) => x.player === 'Jaylen Brown')).toMatchObject({ without: null, rates: { season: 0.375 } });
    // The cocktail until 2026-11-03 pulled his first games toward his role (off on the site's since: the recipe's long memory reads
    // them better): a guard's rate a minute (the slate's guard games in PropFinder, 202 points in 280 minutes, with the reference
    // 0.4998 at 500 minutes: 0.579) × his 35 minutes = 20.3, his own 29.07 (the split in) counting at 8 / (8 + 1) of the way →
    // 28.1, plus the 2.0 lift: 30.1.
    const pulled = nbaBoard(COCKTAIL_BEFORE_RECIPE).buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfInj, results: {} }).games[0].sides.BOS.players.find((p) => p.player === 'Jaylen Brown');
    expect(pulled.ranges.pts.pull).toMatchObject({ group: 'G', min: 35, n: 8, K: 1, w: 0.889, prior: 20.3 });
    expect(pulled.ranges.pts.rate).toBe(30.1);
    expect(plain.notes.find((n) => n.startsWith('Nobody on the slate is out'))).toBeUndefined();
  });
  test('the w/o edge: his record without tonight’s absent teammates 10+ pts past the price, on 15+ games, flags the play', () => {
    const buildBoard = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, pull: null }).buildBoard;
    // Brown's 30 games (newest first, last season's below this season's): 34 points in the 16 without Tatum (any season), 20 in the 14 with him.
    const day = (i) => (i < 8 ? `2026-10-${String(20 - i).padStart(2, '0')}` : `2026-03-${String(30 - i).padStart(2, '0')}`);
    const brownLogs = Array.from({ length: 30 }, (_, i) => ({ ...log(day(i), i < 16 ? 34 : 20, 6, 4), season: i < 8 ? 2026 : 2025, gameId: `g${i}`, min: 35 }));
    const tatumLogs = Array.from({ length: 30 }, (_, i) => ({ ...log(day(i), 25, 8, 4), season: i < 8 ? 2026 : 2025, gameId: `g${i}`, min: 34 })).filter((_, i) => i >= 16);
    const pfOf = (odds) => ({ at: pf.at, data: { ...pf.data, players: [
      { id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: tatumLogs, props: [], injury: 'Out', injuryDetail: 'Achilles' },
      { id: 'p2', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SG', games: brownLogs, props: [{ market: 'pts', line: 24.5, odds, underOdds: -110 }] },
    ], injuries: { source: 'v2', rows: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', status: 'Out', detail: 'Achilles', date: null }] } } });
    const find = (b, side) => { const g = b.games[0]; return Object.values(g.tables).flatMap((t) => [...t.rows, ...t.next]).find((x) => x.player === 'Jaylen Brown' && x.side === side); };
    // Over 24.5 at -110 (52.4%): 16 of 16 without Tatum → flagged; the under 0 of 16 → not.
    const b = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfOf(-110), results: {} });
    const over = find(b, 'over');
    expect(over.without.all).toEqual({ hits: 16, n: 16, rate: 1 });
    expect(over.without.with).toEqual({ hits: 0, n: 14, rate: 0 });
    expect(over.without.edge).toEqual({ rate: 1, hits: 16, n: 16, implied: 0.524, gap: 0.476, with: { hits: 0, n: 14, rate: 0 } });
    expect(over.woEdge).toBe(true);
    const under = find(b, 'under');
    if (under) { expect(under.without.edge).toBeUndefined(); expect(under.woEdge).toBe(false); }
    // The side's play carries the flag for the Games tab and the card.
    const sp = b.games[0].sides.BOS.players.find((p) => p.player === 'Jaylen Brown').plays.find((x) => x.side === 'over');
    expect(sp.without).toMatchObject({ names: ['Tatum'], all: { hits: 16, n: 16 }, edge: { rate: 1, n: 16 } });
    expect(sp.woEdge).toBe(true);
    // Priced near the record (-1500, 93.8%): no edge.
    expect(find(buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: pfOf(-1500), results: {} }), 'over')?.without?.edge ?? null).toBeNull();
    // A line he clears with Tatum as often as without (over 15.5: every game): no edge of the absence's, however the price reads.
    const low = pfOf(-110);
    low.data = { ...low.data, players: low.data.players.map((p) => (p.key === 'jaylen brown' ? { ...p, props: [{ market: 'pts', line: 15.5, odds: 150, underOdds: -200 }] } : p)) };
    const lo = find(buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: low, results: {} }), 'over');
    expect(lo.without.all.rate).toBe(1);
    expect(lo.without.with.rate).toBe(1);
    expect(lo.without.edge).toBeUndefined();
    // Under 15 games without him: no flag, however wide the gap.
    const short = { ...pfOf(-110) };
    short.data = { ...short.data, players: short.data.players.map((p) => (p.key === 'jaylen brown' ? { ...p, games: p.games.slice(2) } : p)) };
    const s = find(buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: short, results: {} }), 'over');
    expect(s.without.all.n).toBe(14);
    expect(s.without.edge).toBeUndefined();
    expect(s.woEdge).toBe(false);
  });
  test('`withoutSplit: false` (the site’s cocktail): a teammate out moves no play’s chance; the w/o edge still reads', () => {
    const site = nbaBoard().buildBoard;
    expect(COCKTAIL.withoutSplit).toBe(false);
    const brownLogs = logs.map((g, i) => ({ ...log(g.date, i < 3 ? 34 : 20, 6, 4), gameId: `g${i}`, min: 35 }));
    const tatumLogs = logs.map((g, i) => ({ ...g, gameId: `g${i}`, min: 34 })).filter((_, i) => i >= 3);
    const pfOf = (out) => ({ at: pf.at, data: { ...pf.data, players: [
      { id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: tatumLogs, props: [], ...(out ? { injury: 'Out' } : {}) },
      { id: 'p2', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SG', games: brownLogs, props: [{ market: 'pts', line: 24.5, odds: -110, underOdds: -110 }] },
    ], injuries: { source: 'v2', rows: out ? [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', status: 'Out', detail: null, date: null }] : [] } } });
    const find = (b, side = 'over') => Object.values(b.games[0].tables).flatMap((t) => [...t.rows, ...t.next]).find((x) => x.player === 'Jaylen Brown' && x.side === side);
    const args = { date: '2026-10-21', season: 2026, games, sheets: [], results: {} };
    const plain = find(site({ ...args, pf: pfOf(false) })); const b = site({ ...args, pf: pfOf(true) }); const out = find(b);
    expect(plain.without).toBeNull();
    expect(out).toMatchObject({ p: plain.p, edge: plain.edge, ev: plain.ev, rates: { l5: 0.6, season: 0.375 }, avg: plain.avg });
    expect(out.without).toMatchObject({ names: ['Tatum'], n: 3, rate: 1, weight: 0, seasonAll: 0.375, avgAll: 25.3, all: { hits: 3, n: 3, rate: 1 } });
    expect(b.notes.find((n) => n.startsWith('Without-teammate reads'))).toBeUndefined();
    // The flag is no change to the chance: 16 of 16 without him against 52.4% still flags the play.
    const day = (i) => (i < 8 ? `2026-10-${String(20 - i).padStart(2, '0')}` : `2026-03-${String(30 - i).padStart(2, '0')}`);
    const longOf = (cut) => { const long = pfOf(true);
    long.data.players[0].games = Array.from({ length: 30 }, (_, i) => ({ ...log(day(i), 25, 8, 4), season: i < cut ? 2026 : 2025, gameId: `g${i}`, min: 34 })).filter((_, i) => i >= 16);
    long.data.players[1].games = Array.from({ length: 30 }, (_, i) => ({ ...log(day(i), i < 16 ? 34 : 20, 6, 4), season: i < cut ? 2026 : 2025, gameId: `g${i}`, min: 35 }));
    return long; };
    const flagged = find(site({ ...args, pf: longOf(30) }));
    expect(flagged.woEdge).toBe(true);
    expect(flagged.without.edge).toMatchObject({ rate: 1, n: 16, with: { hits: 0, n: 14 } });
    // Last season's games without him are no part of the split (Vincent, 2026-12-23: the card's figures count one season).
    const mixed = find(site({ ...args, pf: longOf(28) }));
    expect(mixed.without).toMatchObject({ all: { hits: 16, n: 16 }, with: { hits: 0, n: 12 } });
    expect(find(site({ ...args, pf: longOf(8) })).without).toBeNull();
  });
  test('the w/o edge’s record with them is his games for this team: a former club’s games are no games with tonight’s absentees', () => {
    const buildBoard = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, pull: null }).buildBoard;
    // Bane: 30 games for Orlando this season, 30 points in each (17 without Banchero, 13 with him); 40 for Memphis before, 10 points.
    const orl = (i) => `2026-10-${String(30 - i).padStart(2, '0')}`; const mem = (i) => `2026-0${1 + Math.floor(i / 20)}-${String(28 - (i % 20)).padStart(2, '0')}`;
    const baneLogs = [...Array.from({ length: 30 }, (_, i) => ({ ...log(orl(i), 30, 4, 4), gameId: `o${i}`, min: 34 })), ...Array.from({ length: 40 }, (_, i) => ({ ...log(mem(i), 10, 4, 4), season: 2025, gameId: `m${i}`, min: 30 }))];
    const paoLogs = Array.from({ length: 30 }, (_, i) => ({ ...log(orl(i), 25, 8, 4), gameId: `o${i}`, min: 34 })).filter((_, i) => i >= 17);
    const g2 = [{ ...games[0], away: 'ORL' }];
    const pfBane = { at: pf.at, data: { ...pf.data, players: [
      { id: 'p1', name: 'Paolo Banchero', key: 'paolo banchero', team: 'ORL', pos: 'PF', games: paoLogs, props: [], injury: 'Out' },
      { id: 'p2', name: 'Desmond Bane', key: 'desmond bane', team: 'ORL', pos: 'SG', games: baneLogs, props: [{ market: 'pts', line: 24.5, odds: -110, underOdds: -110 }] },
    ], injuries: { source: 'v2', rows: [{ id: 'p1', name: 'Paolo Banchero', key: 'paolo banchero', team: 'ORL', pos: 'PF', status: 'Out', detail: null, date: null }] } } };
    const over = Object.values(buildBoard({ date: '2026-10-31', season: 2026, games: g2, sheets: [], pf: pfBane, results: {} }).games[0].tables).flatMap((t) => [...t.rows, ...t.next]).find((x) => x.player === 'Desmond Bane' && x.side === 'over');
    expect(over.without.all).toEqual({ hits: 17, n: 17, rate: 1 });
    expect(over.without.with).toEqual({ hits: 13, n: 13, rate: 1 });   // not 13 of 53
    expect(over.without.edge).toBeUndefined();
    expect(over.woEdge).toBe(false);
  });
  test('the notes: a player’s likeliest play in the without-teammate read, and no "+-" under Best prices', () => {
    const buildBoard = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, pull: null }).buildBoard;
    const brownLogs = logs.map((g, i) => ({ ...log(g.date, i < 3 ? 34 : 20, 6, 4), gameId: `g${i}`, min: 35 }));
    const tatumLogs = logs.map((g, i) => ({ ...g, gameId: `g${i}`, min: 34 })).filter((_, i) => i >= 3);
    const pfOf = (props) => ({ at: pf.at, data: { ...pf.data, players: [
      { id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: tatumLogs, props: [], injury: 'Out' },
      { id: 'p2', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SG', games: brownLogs, props },
    ], injuries: { source: 'v2', rows: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', status: 'Out', detail: null, date: null }] } } });
    const args = { date: '2026-10-21', season: 2026, games, sheets: [], results: {} };
    // A second, lower-chance line (rebounds 8.5: he has 6 a game) beside the points line.
    const two = buildBoard({ ...args, pf: pfOf([{ market: 'pts', line: 24.5, odds: -110, underOdds: -110 }, { market: 'reb', line: 8.5, odds: -110, underOdds: -110 }]) });
    expect(two.notes.find((n) => n.startsWith('Without-teammate reads'))).toContain('Jaylen Brown w/o Tatum (3 games: 100% over 24.5 Points, 34 a game)');
    // One play over the floor, priced past its chance (-250): a negative edge is no best price.
    const dear = buildBoard({ ...args, pf: pfOf([{ market: 'pts', line: 24.5, odds: -250, underOdds: 200 }]) });
    const play = Object.values(dear.games[0].tables).flatMap((t) => [...t.rows, ...t.next]).find((x) => x.player === 'Jaylen Brown' && x.side === 'over');
    expect(play.p).toBeGreaterThanOrEqual(play.floor);
    expect(play.edge).toBeLessThan(0);
    expect(dear.notes.join(' ')).not.toContain('+-');
    expect(dear.notes.find((n) => n.startsWith('Best prices'))).toBeUndefined();
  });
  test('an edge row: the stated chance beside the printed one, his last five and the soft spot; the build’s arguments stay off the board', () => {
    const live = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }];
    const rlogs = [[30, 8], [25, 11], [33, 9], [28, 12], [19, 10], [31, 9], [27, 10], [35, 11]].map(([p, r], i) => ({ ...log(`2026-10-${String(20 - i).padStart(2, '0')}`, p, r, 5), min: 34 }));
    const pfReb = { at: pf.at, data: { players: [{ id: 'p1', name: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', pos: 'SF', games: rlogs, props: [{ market: 'reb', line: 6.5, odds: -110, underOdds: -110 }] }], defense: { count: 4, teams: { NY: { SF: { reb: 9 } } }, ranks: { NY: { SF: { reb: 1 } } } } } };
    const anchor = { a: -0.2, wBook: 1, wModel: 0, n: 3000, hits: 1400, check: { from: '2026-10-18', n: 500, stated: 0.26, anchored: 0.24 }, use: true };
    const stated = { a: -0.4, b: 0.6, n: 2000, hits: 900, check: { from: '2026-10-18', n: 500, stated: 0.25, calibrated: 0.24 }, use: true };
    const cal = (anchored) => ({ at: '2026-10-21T10:00:00Z', from: '2026-10-08', to: '2026-10-20', nights: 12, plays: 4000, rungs: 30000, reads: { plays: { reb: stated }, rungs: { reb: stated }, ...(anchored ? { anchor: { plays: { reb: anchor }, rungs: { reb: anchor } } } : {}) } });
    // The edge on a line priced by one book: the cocktail before the market read (the site's makes no best bet there).
    const read = (calibration) => {
      const b = nbaBoard(COCKTAIL_BEFORE_MARKET_READ).buildBoard({ date: '2026-10-21', season: 2026, games: live, sheets: [], pf: pfReb, results: {}, calibration, model: { trees: [] }, lineBlend: false });
      return { b, rung: b.games[0].sides.BOS.players[0].ladders.reb.find((r) => r.main), row: b.best.find((r) => r.market === 'reb'), pick: b.games[0].sides.BOS.picks[0] };
    };
    // No calibration: nothing was restated, so no stated chance rides beside the printed one.
    const none = read(null);
    expect(none.rung.raw).toBeUndefined();
    expect(none.row).toMatchObject({ p: none.rung.p, raw: null });
    expect(none.pick.raw).toBeNull();
    // A calibration: the row prints the calibrated chance, `raw` is the chance as stated.
    const calibrated = read(cal(false));
    expect(calibrated.rung.raw).toBe(none.rung.p);
    expect(calibrated.row).toMatchObject({ p: calibrated.rung.p, raw: none.rung.p });
    // The book anchor: the row prints the board's own chance (the edge's), `raw` the stated one, never the anchored.
    const anchoredRead = read(cal(true));
    expect(anchoredRead.rung).toMatchObject({ anchored: true, raw: none.rung.p });
    expect(anchoredRead.row).toMatchObject({ p: anchoredRead.rung.own, raw: none.rung.p });
    expect(anchoredRead.pick.raw).toBe(none.rung.p);
    // His last five and the opponent's place at his spot, as the table's play carries them.
    expect(none.row.rates).toEqual({ l5: 1, l5N: 5 });
    expect(none.row.spot).toMatchObject({ rank: 1, count: 4, soft: true });
    expect(none.pick).toMatchObject({ rates: { l5: 1, l5N: 5 }, spot: { rank: 1, soft: true } });
    // The model's trees and the replay's switch are arguments of the build, not the board's to send.
    expect(none.b.model).toBeUndefined();
    expect('lineBlend' in none.b).toBe(false);
    expect(none.b.date).toBe('2026-10-21');
  });
  test('tables per group from the logs and the sheet, graded', () => {
    expect(statOf({ pts: 10, reb: 11, ast: 12 }, 'pra')).toBe(33);
    const r = logRates(logs, { market: 'pts', line: 27.5, side: 'over', season: 2026, opp: 'NY' });
    // 30 25 33 28 19 | 31 27 35 over 27.5: 3 of 5, 5 of 8; the last four against NY: 3 of 4.
    expect(r).toMatchObject({ l5: 0.6, l5N: 5, l10: 0.625, l10N: 8, season: 0.625, seasonN: 8, h2h: 0.75, n: 8 });
    const b = buildBoard({ date: '2026-10-21', season: 2026, games, sheets, pf, results });
    expect(b.date).toBe('2026-10-21');
    expect(b.plays).toBe(4);
    const g = b.games[0];
    const row = (group, player) => g.tables[group].rows.find((x) => x.player === player);
    expect(row('points', 'Jayson Tatum')).toMatchObject({ label: 'Points', line: 27.5, rates: { from: 'logs', l10: 0.625 }, actual: 29, hit: true, spot: { soft: true, key: 'pts' }, confirmed: true });
    expect(row('assists', 'Jalen Brunson')).toMatchObject({ pfBacked: false, sheetOnly: true });
    expect(row('rebounds', 'Jayson Tatum')).toMatchObject({ label: 'Rebounds', line: 8.5, sources: ['propfinder'], actual: 12, hit: true });
    expect(row('combos', 'Jayson Tatum')).toMatchObject({ label: 'Double-double', side: 'yes', actual: 1, hit: true });
    expect(row('assists', 'Jalen Brunson')).toMatchObject({ rates: { from: 'sheet' }, actual: 9, hit: true, form: 'hot' });
    expect(g.tables.threes.rows).toEqual([]);
    expect(g.tally.of).toBeGreaterThanOrEqual(3);
    expect(b.notes.join(' ')).toMatch(/Softest spots: NY to SFs/);
  });
  test('the slate in one list: every play over the floor, his likeliest line a market, the chance first, with his projection and the matchup', () => {
    // The list's mechanics on every market (the site's NBA board lists rebounds, assists and threes alone: below).
    // Any edge makes the list here (`edgeMin: null`); the site's minimum per market is checked below.
    const b = nbaBoard({ ...COCKTAIL, edgeMin: null }, { bestMarkets: null, bestBy: 'chance' }).buildBoard({ date: '2026-10-21', season: 2026, games, sheets, pf, results });
    const site = nbaBoard(COCKTAIL, { bestMarkets: null, bestBy: 'chance' }).buildBoard({ date: '2026-10-21', season: 2026, games, sheets, pf, results });
    expect(site.best.every((r) => r.edge > (EDGE_MIN[r.market] ?? EDGE_MIN.default))).toBe(true);
    expect(site.best.length).toBeLessThan(b.best.length);
    // A best bet is a play with an edge over the book's price (Vincent, 2026-10-31: "I only want to see profitable bets
    // with an edge"); a row without a price, or priced past its chance, stays in its table alone. Since the value layer
    // (lib/picks/value.js) the chance floor no longer gates the list — a 47% touchdown at +145 is the money — and the
    // list ranks by the value at the price, EV, the chance never the primary sort.
    const all = b.games.flatMap((g) => Object.values(g.tables).flatMap((t) => [...t.rows, ...t.marginal]));
    const over = all.filter((x) => x.edge != null && x.edge > 0);
    expect(all.length).toBeGreaterThan(over.length);   // at least one play has no edge
    expect(b.best.length).toBeGreaterThan(0);
    expect(b.best.every((r) => r.edge > 0 && r.ev > 0 && r.floor === MARKETS[r.market].floor)).toBe(true);
    for (let i = 1; i < b.best.length; i++) expect(b.best[i].ev).toBeLessThanOrEqual(b.best[i - 1].ev);
    // The rows a table shows clear the default floors (+5% a unit, no worse than -200); the rest are marginal, each naming its floor.
    for (const t of b.games.flatMap((g) => Object.values(g.tables))) {
      for (const r of t.rows.filter((x) => !x.under)) expect(r.ev).toBeGreaterThanOrEqual(0.05);
      for (const r of t.marginal) expect(['price', 'juice', 'ev', 'chance', 'thin']).toContain(r.fails);
    }
    expect(new Set(b.best.map((r) => `${r.key}|${r.market}|${r.side}`)).size).toBe(b.best.length);
    expect(b.best.map((r) => r.id).sort()).toEqual([...new Set(over.map((x) => x.id))].sort());
    const pts = b.best.find((r) => r.player === 'Jayson Tatum' && r.market === 'pts');
    const range = b.games[0].sides.BOS.players.find((p) => p.key === 'jayson tatum').ranges.pts;
    expect(pts).toMatchObject({ game: 'g1', team: 'BOS', opp: 'NY', line: 27.5, final: true, actual: 29, hit: true, confirmed: true, proj: { exp: range.exp, floor: range.floor, ceiling: range.ceiling } });
    // The matchup off the side's table at his spot, else the play's own soft spot: NY gives up the most points to SFs.
    expect(pts.spot).toMatchObject({ pos: 'SF', rank: 1 });
    // Under the floor (his rebounds at o8.5, a coin flip against the 55% floor) stays off it; a sheet-only play is marked.
    expect(b.best.find((r) => r.market === 'reb')).toBeUndefined();
    expect(b.best.find((r) => r.player === 'Jalen Brunson')).toMatchObject({ market: 'ast', sheetOnly: true });
    // A player out tonight and a steep line stay off it.
    const steepPf = { ...pf, data: { ...pf.data, players: [{ ...pf.data.players[0], props: [{ market: 'pts', line: 4.5, odds: -10421, underOdds: 2500 }] }] } };
    expect(buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: steepPf, results }).best).toEqual([]);
    // The chance read on rebounds, assists and threes alone (Vincent, 2026-10-31: "I don't need turnovers in the best
    // bets. Only rebounds / assists / threes"): Tatum's points and double-double leave the list and stay in their tables.
    expect(BEST_MARKETS).toEqual(['reb', 'ast', 'tpm']);
    const three = nbaBoard(COCKTAIL, { bestBy: 'chance' }).buildBoard({ date: '2026-10-21', season: 2026, games, sheets, pf, results });
    expect(three.best.map((r) => r.id)).toEqual(['jalen brunson|ast|6.5|over']);
    expect(three.games[0].tables.points.rows.map((r) => r.id)).toContain('jayson tatum|pts|27.5|over');
  });
  test('a line the book prices past -400 is no play: off the tables, the strip, the tally and the notes, on the card flagged steep', () => {
    // The rebounds line priced both ways by six books (the market read's floor is five), the over's best price -110 on a 56%
    // no-vig chance: the steep lines beside it make no play.
    const steepPf = { ...pf, data: { ...pf.data, players: [{ ...pf.data.players[0], props: [{ market: 'reb', line: 7.5, odds: -110, underOdds: -110, books: 6, fair: 0.56, fairBooks: 6 }, { market: 'pts', line: 4.5, odds: -10421, underOdds: 2500 }, { market: 'tpm', line: 0.5, odds: -2021, underOdds: 900 }] }] } };
    const b = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: steepPf, results });
    const g = b.games[0];
    expect(g.tables.points.rows).toEqual([]);
    expect(g.tables.threes.rows).toEqual([]);
    expect(g.tables.points.next).toEqual([]);
    expect(g.tables.rebounds.rows.map((x) => [x.line, !!x.under])).toEqual([[7.5, false]]);
    expect(g).toMatchObject({ plays: 1, out: 0, steep: 2 });
    expect(g.tally).toEqual({ hit: 1, of: 1 });
    expect(g.sides.BOS.picks.map((x) => x.market)).toEqual(['reb']);
    const tatum = g.sides.BOS.players.find((p) => p.player === 'Jayson Tatum');
    expect(tatum.plays.map((x) => [x.market, x.steep])).toEqual(expect.arrayContaining([['pts', true], ['tpm', true], ['reb', false]]));
    expect(b.notes.join(' ')).not.toMatch(/4\.5 Points/);
    // The same line on a sheet (a sheet's own alternate at -10421) is no play either.
    const sheetSteep = [{ id: 's2', fileName: 'alt.csv', at: '2026-10-21T12:00:00Z', rows: [{ player: 'Jayson Tatum', team: 'BOS', pos: 'SF', market: 'pts', group: 'points', line: 4.5, side: 'over', odds: -10421, hit: { l10: 1 }, avg: {} }] }];
    expect(buildBoard({ date: '2026-10-21', season: 2026, games, sheets: sheetSteep, pf: null, results }).games[0].tables.points.rows).toEqual([]);
  });
  test('a side player’s points average is the full game’s, whatever his first-quarter line’s place in the pull', () => {
    const q1Logs = logs.map((g) => ({ ...g, q1Pts: 7 }));
    const side = (props) => buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: { at: pf.at, data: { ...pf.data, players: [{ ...pf.data.players[0], games: q1Logs, props }] } }, results: {} }).games[0].sides.BOS.players.find((p) => p.player === 'Jayson Tatum');
    const q1 = { market: 'q1_pts', line: 6.5, odds: -110, underOdds: -110 };
    const pts = { market: 'pts', line: 27.5, odds: -110, underOdds: -110 };
    for (const props of [[q1, pts], [pts, q1], [q1]]) {
      const p = side(props);
      expect(p.avg.pts).toBe(p.own.pts.season);
      expect(p.avg.pts).toBeCloseTo(28.5, 1);
    }
  });
});

describe('NBA projection', () => {
  const { envFactor, ownRate, projectionOf, projectFor } = require('../lib/picks/projection');
  test('his rate times the environment, damped', () => {
    expect(ownRate({ l5: 10, l10: 12, season: 20 })).toBe(17.2);
    expect(ownRate({ season: 20 })).toBe(20);
    expect(ownRate({ l10: 12 })).toBe(12);
    expect(ownRate(null)).toBeNull();
    expect(envFactor(30, 25)).toBe(1.12);           // 20% over the league counts 12%
    expect(envFactor(20, 25)).toBe(0.88);
    expect(envFactor(null, 25)).toBeNull();
    expect(projectionOf(17.2, 1.12)).toBe(19.3);
    expect(projectionOf({ season: 20 }, null)).toBe(20);
    const allowed = { rows: { PG: { pts: { value: 30, rank: 1 } } }, league: { PG: { pts: 25 } } };
    expect(projectFor({ season: 20 }, allowed, 'PG', 'pts')).toEqual({ rate: 20, factor: 1.12, team: null, value: 22.4, allowed: 30, league: 25, rank: 1 });
    expect(projectFor({ season: 20 }, allowed, 'C', 'pts')).toMatchObject({ rate: 20, factor: null, value: 20 });
  });
});

describe('NBA ladders', () => {
  const { ladderOf, buildBoard, nbaBoard, COCKTAIL, COCKTAIL_BEFORE_RECIPE } = require('../lib/nba/picks');
  const { upperTail } = require('../lib/picks/board');
  test('the normal tail', () => { expect(upperTail(0)).toBeCloseTo(0.5, 6); expect(upperTail(1.96)).toBeCloseTo(0.025, 3); expect(upperTail(-1)).toBeCloseTo(0.8413, 3); });
  const logs = Array.from({ length: 20 }, (_, i) => ({ date: `2026-01-${String(10 + i).padStart(2, '0')}`, season: 2026, type: 'REG', opp: 'NY', pts: 20 + (i % 5) * 3, reb: 8, ast: 5, tpm: 2 }));   // 20, 23, 26, 29, 32 repeating
  test('the book’s rungs with his chance of clearing each, the main one marked', () => {
    const prop = { market: 'pts', line: 25.5, odds: -110, underOdds: -110, books: 3, isMain: true, lines: [{ line: 19.5, odds: -400, underOdds: 280, books: 1, main: false }, { line: 25.5, odds: -110, underOdds: -110, books: 3, main: true }, { line: 31.5, odds: 300, underOdds: -400, books: 2, main: false }] };
    const l = ladderOf(logs, { market: 'pts', season: 2026, prop });
    expect(l.map((r) => [r.line, r.main])).toEqual([[19.5, false], [25.5, true], [31.5, false]]);
    expect(l[0].p).toBeGreaterThan(l[1].p);
    expect(l[1].p).toBeGreaterThan(l[2].p);
    expect(l[1].rates).toMatchObject({ season: 0.6, n: 20 });   // 26, 29, 32 clear 25.5: 12 of 20
    expect(l[2].rates.season).toBe(0.2);
    expect(l[0].odds).toBe(-400);
    // The number: his distribution's tail over the rung (mean 26) and how often he cleared it (0.6); no price in it.
    expect(l[1]).toMatchObject({ proj: 26, emp: 0.6 });
    // His own spread is 4.35; the floor, a quarter of the projection, keeps a scorer's tail (6.5), widened a touch for the
    // games this season behind it (the NBA's cocktail: × (1 + 0.2 · 5 / (20 + 5)) = × 1.04 → 6.76).
    expect(l[1].sd).toBe(6.76);
    expect(l[1].model).toBeCloseTo(0.529, 2);
    // The tail carries the cocktail's 0.7 and the share the cleared-it half gives up for a 20-game season (6 / (20 capped
    // at 17, + 6) of its 0.3): 0.778; the record the rest.
    expect(l[1].wModel).toBeCloseTo(COCKTAIL.ladderModel + (1 - COCKTAIL.ladderModel) * 6 / 23, 3);
    expect(l[1].p).toBeCloseTo(l[1].wModel * l[1].model + (1 - l[1].wModel) * 0.6, 2);
    // The board as it was (the defaults, the NFL's): half and half, his spread as read.
    const was = nbaBoard({}).ladderOf(logs, { market: 'pts', season: 2026, prop })[1];
    expect(was).toMatchObject({ sd: 6.5, wModel: 0.5 });
    expect(was.p).toBeCloseTo(0.5 * 0.531 + 0.3, 2);
    // The environment moves the centre: a soft spot (×1.12) lifts every rung.
    const soft = ladderOf(logs, { market: 'pts', season: 2026, prop, env: 1.12 });
    expect(soft[1].proj).toBeCloseTo(29.1, 1);
    expect(soft[1].p).toBeGreaterThan(l[1].p);
    expect(soft[1].env).toBe(1.12);
    // Where the line opened and its previous line ride on the main rung when the book lists a ladder of 3+ rungs too.
    const open = { line: 24.5, odds: -110, underOdds: -110, at: '2026-11-28T14:00:00Z' };
    const moved = ladderOf(logs, { market: 'pts', season: 2026, prop: { ...prop, open, last: { line: 24.5, odds: null } } });
    expect(moved[1]).toMatchObject({ main: true, open, last: { line: 24.5, odds: null } });
    expect(moved[0].open).toBeUndefined();
    expect(moved[2].open).toBeUndefined();
  });
  test('rebounds, assists and threes read the count tail alone at a spread shaped either side of the centre', () => {
    expect(shapedSd(5.5, 8, 3, { below: 0.9, above: 0.8 })).toBeCloseTo(2.7, 6);
    expect(shapedSd(8.5, 8, 3, { below: 0.9, above: 0.8 })).toBeCloseTo(2.4, 6);
    expect(shapedSd(8.5, 8, 3, null)).toBe(3);
    // A wide spread (his nights 2 to 20 assists) so the negative binomial reads it and the shape shows.
    const wide = logs.map((g, i) => ({ ...g, ast: [2, 20, 5, 14, 9, 3, 17, 8][i % 8] }));
    const l = ladderOf(wide, { market: 'ast', season: 2026 });
    const c = l[0].proj; const sd = l[0].sd;
    expect(l[0].shape).toEqual(COCKTAIL.rungShape.ast);
    for (const r of l) {
      expect(r.wModel).toBe(1);
      expect(r.model).toBeCloseTo(countTail(r.line, c, sd * (r.line < c ? 0.9 : 0.8)), 3);
      expect(r.p).toBeCloseTo(r.model, 3);
    }
    // The shuffle recentres the same shaped tail (lib/picks/shuffle.js tailOf reads the player's `shape`).
    const player = { sd, tail: 'count', shape: COCKTAIL.rungShape.ast };
    expect(tailOf(player, 12.5, c)).toBeCloseTo(countTail(12.5, c, sd * (12.5 < c ? 0.9 : 0.8)), 6);
    expect(tailOf({ sd, tail: 'count' }, 12.5, c)).toBeCloseTo(countTail(12.5, c, sd), 6);
    // Points keep the cocktail's mix and their spread.
    const pts = ladderOf(logs, { market: 'pts', season: 2026 });
    expect(pts[0].shape).toBeUndefined();
    expect(pts[0].wModel).toBeLessThan(1);
    // The ceiling read is off for the three as for points.
    expect(COCKTAIL.reachBy).toEqual({ pts: 0, reb: 0, ast: 0, tpm: 0 });
  });
  test('a prop without a ladder climbs by the market’s step around the main line; no prop, around his average', () => {
    const l = ladderOf(logs, { market: 'pts', season: 2026, prop: { market: 'pts', line: 25.5, odds: -110, underOdds: -110, books: 2, isMain: true } });
    expect(l.map((r) => r.line)).toEqual([21.5, 23.5, 25.5, 27.5, 29.5, 31.5, 33.5]);
    expect(l.find((r) => r.main)).toMatchObject({ line: 25.5, odds: -110, books: 2 });
    const bare = ladderOf(logs, { market: 'reb', season: 2026 });
    expect(bare.map((r) => r.line)).toEqual([6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5]);
    // 8 every night: the floor on his spread keeps a tail — rebounds read a count's (COCKTAIL.countTail): his spread (2) is
    // narrower than a Poisson's, so the Poisson at 8, 0.55 over 7.5 and 0.41 over 8.5 off the tail; 1 and 0 off his record.
    expect(bare[0].tail).toBe('count');
    expect(bare.find((r) => r.line === 7.5).model).toBeCloseTo(0.547, 3);
    // The tail alone since 2026-12-02 (COCKTAIL.ladderModelBy.reb 1: the record is beside it, not in it); the cocktail before
    // blended 1 and 0 off his record in.
    expect(bare.find((r) => r.line === 7.5)).toMatchObject({ wModel: 1, emp: 1, shape: { below: 0.9, above: 1 } });
    expect(bare.find((r) => r.line === 7.5).p).toBeCloseTo(0.547, 3);
    expect(bare.find((r) => r.line === 8.5).p).toBeLessThan(0.45);
    const before = nbaBoard(COCKTAIL_BEFORE_COUNT_SHAPE).ladderOf(logs, { market: 'reb', season: 2026 });
    expect(before.find((r) => r.line === 7.5).p).toBeGreaterThan(0.6);
    expect(before.find((r) => r.line === 8.5).p).toBeLessThan(0.35);
    expect(before[0].shape).toBeUndefined();
    expect(ladderOf(logs, { market: 'dd', season: 2026 })).toEqual([]);
    // Four games this season: the rungs' season rate reads those four (20, 23, 26, 29: none over 33.5), not the 24 across
    // the seasons; the spread behind the model half still comes from his last 82.
    const early = [...logs.slice(0, 4).map((g) => ({ ...g, season: 2027 })), ...logs.map((g) => ({ ...g, season: 2026 }))];
    const e = ladderOf(early, { market: 'pts', season: 2027, prop: { market: 'pts', line: 25.5, odds: -110, underOdds: -110, books: 2, isMain: true } });
    expect(e.find((r) => r.line === 33.5).rates).toMatchObject({ n: 4, season: 0 });
    expect(e.find((r) => r.line === 33.5).p).toBeLessThan(0.15);
    expect(e.find((r) => r.line === 33.5).sd).toBeGreaterThan(4);
  });
  test('every side player with logs carries his ladders', () => {
    const games = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }];
    const pf = { at: '2026-10-20T14:00:00Z', data: { players: [{ id: 'p1', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SF', games: logs, props: [{ market: 'pts', line: 25.5, odds: -110, underOdds: -110, isMain: true }] }], defense: null } };
    const b = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf, results: {}, lineBlend: false });   // the board's own arithmetic, before the book's line
    const p = b.games[0].sides.BOS.players[0];
    expect(Object.keys(p.ladders).sort()).toEqual(['ast', 'pra', 'pts', 'reb', 'tpm']);
    expect(p.ladders.pts.find((r) => r.main).line).toBe(25.5);
    expect(p.ladders.pts[0].env).toBeNull();   // no defense table in this pull
    // His range tonight: the expected figure, the quartiles of his distribution (sd 6.76, above), the book's main rung with his chance.
    expect(p.ranges.pts).toMatchObject({ exp: 26, floor: 21, ceiling: 31, line: 25.5, odds: -110 });
    expect(p.ranges.pts.p).toBe(p.ladders.pts.find((r) => r.main).p);
    expect(p.ranges.reb).toMatchObject({ exp: 8, line: null, p: null });
    // The arithmetic rides on the range (every view spells out the same figure): no table, no scale → his rate alone.
    expect(p.ranges.pts).toMatchObject({ rate: 26, matchup: null, team: null, env: null });
    expect(p.ladders.pts[0].rate).toBe(26);
    expect(p.scale).toEqual({});
    // The team's expected total is a ceiling on the side's projections: BOS scores 110 a game, NY gives up 120
    // against a league of 115 → 112.9 tonight; the players' own rates add up to 130, so the side scales down to it.
    const two = { ...pf, data: { ...pf.data, players: [...pf.data.players, { id: 'p2', name: 'Derrick White', key: 'derrick white', team: 'BOS', pos: 'SG', games: logs.map((g) => ({ ...g, pts: 104 })), props: [] }], defense: { teams: {}, ranks: {}, count: 0, league: {}, windows: {}, totals: { BOS: { for: { gp: 82, pts: 110, reb: 44, ast: 26 }, against: { gp: 82, pts: 112 } }, NY: { for: { gp: 82, pts: 115 }, against: { gp: 82, pts: 120, reb: 44, ast: 26 } } }, leagueFor: { pts: 115, reb: 44, ast: 26 } } } };
    // (the ceiling's arithmetic on the cocktail until 2026-11-03; the site's board also multiplies in the opponent in all
    // positions — NY's 120 against the league's 115 over 82 games, shrunk at K = 10 to 1.0387, ^0.94 — checked below)
    const sc = nbaBoard(COCKTAIL_BEFORE_RECIPE).buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: two, results: {} }).games[0].sides.BOS;
    const site = buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: two, results: {} }).games[0].sides.BOS.players[0].ranges.pts;
    expect(site.matchup).toBeCloseTo(((82 * (120 / 115) + 10) / 92) ** 0.94, 3);
    expect(site.matchupFrom.from).toBe('team');
    expect(sc.teamProj.pts).toBeCloseTo(112.9, 1);
    expect(sc.scale.pts).toBeCloseTo(112.9 / (26 + 104), 2);   // over Brown's 26 + White's 104 own rates (the rest of the roster stands in White's figure)
    expect(sc.scale.pra).toBeUndefined();   // their PRA rates (39 + 117) stay under the team's 182.9: nothing to scale
    expect(sc.teamProj.pra).toBeCloseTo(182.9, 1);
    expect(sc.players[0].scale.pts).toBe(sc.scale.pts);
    expect(sc.players[0].ladders.pts[0].env).toBeCloseTo(sc.scale.pts, 2);   // no position table: the scale alone centres the ladder
    expect(sc.players[0].ladders.pts[0].proj).toBeCloseTo(26 * sc.scale.pts, 0);
    expect(sc.players[0].ranges.pts).toMatchObject({ rate: 26, matchup: null, team: sc.scale.pts, env: sc.scale.pts });
    expect(sc.players[0].ranges.pts.exp).toBeCloseTo(26 * sc.scale.pts, 0);
    expect(sc.share).toBeNull();   // no minutes in these logs: no measure of the roster the pull covers
    // The minutes the priced players play ride along as the share of the game they cover; they move no figure.
    const withMin = (mins) => ({ ...two, data: { ...two.data, players: two.data.players.map((p, i) => ({ ...p, games: p.games.map((g) => ({ ...g, min: mins[i] })) })) } });
    // (without the pull toward his role, which minutes in the logs switch on: the ceiling's arithmetic alone)
    const cov = nbaBoard({ ...COCKTAIL_BEFORE_RECIPE, pull: null }).buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: withMin([36, 144]), results: {} }).games[0].sides.BOS;
    expect(cov.minutes).toBe(180);
    expect(cov.share).toBe(0.75);
    expect(cov.teamProj.pts).toBeCloseTo(112.9, 1);
    expect(cov.scale.pts).toBeCloseTo(112.9 / 130, 3);
    // It never lifts: a thinly priced side (White at 40 a game puts the two at 66 against a 112.9 total)
    // keeps every player on his own rate — the old pro-rated factor put ×1.28 to ×1.5 on every projection
    // of such a side, a non-shooter's threes included (Castle at 3.6 threes, 2026-10-27).
    const thinPts = { ...two, data: { ...two.data, players: two.data.players.map((p) => (p.key === 'derrick white' ? { ...p, games: p.games.map((g) => ({ ...g, pts: 40 })) } : p)) } };
    const thin = nbaBoard(COCKTAIL_BEFORE_RECIPE).buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: thinPts, results: {} }).games[0].sides.BOS;
    expect(thin.scale).toEqual({});
    expect(thin.teamProj.pts).toBeCloseTo(112.9, 1);
    expect(thin.players[0].ladders.pts[0].env).toBeNull();
    expect(thin.players[0].ranges.pts).toMatchObject({ rate: 26, team: null, exp: 26 });
    const thinMin = { ...thinPts, data: { ...thinPts.data, players: thinPts.data.players.map((p, i) => ({ ...p, games: p.games.map((g) => ({ ...g, min: [36, 144][i] })) })) } };
    expect(buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: thinMin, results: {} }).games[0].sides.BOS.scale).toEqual({});
    // The floor of the ceiling: a side whose rates run past twice the total scales to 0.5 at the least by default, and the NBA's
    // to 0.8 (`ceilingFloor`, 2026-11-05: at 0.5 every Nugget read at half his figure).
    const wild = { ...two, data: { ...two.data, players: two.data.players.map((p) => (p.key === 'derrick white' ? { ...p, games: p.games.map((g) => ({ ...g, pts: 300 })) } : p)) } };
    expect(nbaBoard(COCKTAIL_BEFORE_RECIPE).buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: wild, results: {} }).games[0].sides.BOS.scale.pts).toBe(0.5);
    expect(buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf: wild, results: {} }).games[0].sides.BOS.scale.pts).toBe(0.8);
    // With a PropFinder table in, the cheat sheet's tiles ride on every cell as `sheet` beside PropFinder's rank.
    // Sixty games behind each table: the matchup counts at 60 / (60 + 40) = 0.6 of itself (the NBA's cocktail, matchupK 40).
    const defense = { teams: { NY: { SF: { gp: 60, pts: 24, reb: 6 } }, BOS: { SF: { gp: 60, pts: 20, reb: 7 } } }, ranks: { NY: { SF: { pts: 1, reb: 2 } }, BOS: { SF: { pts: 2, reb: 1 } } }, count: 2, league: { SF: { pts: 22, reb: 6.5 } }, windows: {} };
    const sheets = [{ id: 's', fileName: 'nba_20261021.pdf', rows: [], meta: { oppRanks: { BOS: { SF: { pts: 3, reb: 28 } } } } }];   // BOS's opponent (NY) gives up the 3rd most points to SFs, the 28th most rebounds
    const withSheet = buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets, pf: { ...pf, data: { ...pf.data, defense } }, results: {} });
    const bos = withSheet.games[0].sides.BOS.allowed;
    // The ladder reads against NY's environment at SF, the cheat sheet first: its tile (#3, on PropFinder's spread the 24
    // NY allows) × 1.055 in full, PropFinder's 24 over the league's 22 → × 1.055 at 0.6 of itself (sixty games) beside
    // it: (0.055 + 0.6 × 0.055) / 1.6 → × 1.055, the two reads agreeing.
    expect(withSheet.games[0].sides.BOS.players[0].ladders.pts[0].env).toBeCloseTo(1.055, 3);
    // The range names the matchup apart from the side's factor, the season table's cell behind it: 26 × 1.055 = 27.4.
    const range = withSheet.games[0].sides.BOS.players[0].ranges.pts;
    expect(range).toMatchObject({ rate: 26, team: null, exp: 27.4 });
    expect(range.matchup).toBeCloseTo(1.055, 3);
    expect(range.env).toBe(range.matchup);
    // The sheet's tile (#3 of 30) placed on PropFinder's two-team spread lands on the top value, 24: the two reads agree and blend to the same factor.
    expect(range.matchupFrom).toEqual({ pf: 1.055, sheet: 1.055, from: 'blend', raw: 1.055, weight: 0.6, gp: 60 });
    // The board as it was (the defaults, the NFL's): the table at full weight from the first game.
    expect(nbaBoard({}).buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets, pf: { ...pf, data: { ...pf.data, defense } }, results: {} }).games[0].sides.BOS.players[0].ranges.pts).toMatchObject({ matchup: 1.055, exp: 27.4 });
    expect(bos.rows.SF.pts).toEqual({ value: 24, rank: 1, sheet: 3, sheetValue: 24, rankBlend: 2 });
    // A tile that disagrees leads: NY's tile at #30 of 30 lands on the spread's bottom value, 20 → × 0.945 in full, PropFinder's
    // × 1.055 at 0.6 beside it: 1 + (−0.055 + 0.6 × 0.055) / 1.6 → × 0.986 (the two at 1 each, before 2026-10-28: × 1.0).
    const sheetsLow = [{ id: 's', fileName: 'nba_20261021.pdf', rows: [], meta: { oppRanks: { BOS: { SF: { pts: 30, reb: 28 } } } } }];
    const low = buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: sheetsLow, pf: { ...pf, data: { ...pf.data, defense } }, results: {} }).games[0].sides.BOS.players[0].ranges.pts;
    expect(low.matchupFrom).toEqual({ pf: 1.055, sheet: 0.945, from: 'blend', raw: 1, weight: 0.6, gp: 60 });
    expect(low.matchup).toBe(0.986);
    expect(low.exp).toBe(25.6);
    // The sheet alone (a pull without a defense table): its rank on the standard spread, #3 of 30 → × 1.078.
    const sheetOnly = buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets, pf, results: {} }).games[0].sides.BOS.players[0].ranges.pts;
    expect(sheetOnly.matchupFrom).toEqual({ pf: null, sheet: 1.078, from: 'sheet' });
    // The stated centre 28; the sheet's #3 tile is a soft spot. Points read no ceiling since 2026-12-01 (`reachBy.pts` 0,
    // docs/audits/2026-12-01-nba-points-delta.md): the figure stays on the centre.
    expect(sheetOnly.base).toBe(28);
    expect(sheetOnly.reach).toMatchObject({ from: 'sheet', where: 0.862, add: 0 });
    expect(sheetOnly.exp).toBe(28);
    // The cocktail before it (reach 0.3, the tile in full) moved the figure toward his ceiling.
    const reached = nbaBoard(COCKTAIL_BEFORE_POINTS_DELTA).buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets, pf, results: {} }).games[0].sides.BOS.players[0].ranges.pts;
    expect(reached.reach).toMatchObject({ from: 'sheet', where: 0.862 });
    expect(reached.reach.add).toBeGreaterThan(0);
    expect(reached.exp).toBe(Math.round((28 + reached.reach.add) * 10) / 10);
    expect(bos.rows.SF.reb).toEqual({ value: 6, rank: 2, sheet: 28, sheetValue: 6, rankBlend: 15 });   // the tile's #28 of 30 on a two-team spread lands on the bottom value
    expect(bos.sheet).toBe('beside');
    expect(withSheet.games[0].sides.NY.allowed.rows.SF.pts).toEqual({ value: 20, rank: 2 });
  });
});

describe('NBA volume read', () => {
  const games = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }];
  const log = (date, season, tpm, tpa) => ({ date, season, type: 'REG', opp: 'NY', pts: 20, reb: 5, ast: 3, tpm, tpa, pra: 28, pr: 25, pa: 23, ra: 8 });
  test('threes read off his attempts × his percentage, the season’s shrunk toward his long-run one', () => {
    // Three games this season at 4 of 8 (50%) over twenty last season at 2 of 8 (25%): attempts 8 a game, the
    // percentage (12 + 40 × 0.283) / (24 + 40) = 36.4% → 2.9 threes (the percentage's anchor is his long run, last
    // season's regular season); the made count alone, at the NBA's cocktail, reads this season's games: 4 (the board as
    // it was, its last ten 2.6 across the seasons: 3.5).
    const logs = [...[0, 1, 2].map((i) => log(`2026-10-${20 - i}`, 2026, 4, 8)), ...Array.from({ length: 20 }, (_, i) => log(`2026-04-${String(20 - i).padStart(2, '0')}`, 2025, 2, 8))];
    const pf = { at: '2026-10-21T14:00:00Z', data: { players: [{ id: 'p1', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SF', games: logs, props: [{ market: 'tpm', line: 2.5, odds: -110, underOdds: -110, isMain: true }] }], defense: null } };
    const p = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf, results: {} }).games[0].sides.BOS.players[0];
    expect(p.own.tpm).toMatchObject({ season: 4, l10: 4, volume: { att: { l5: 8, l10: 8, season: 8 }, pct: 0.364, pctSeason: 0.5, pctLong: 0.283, attN: 24, field: 'tpa' } });
    expect(p.ranges.tpm).toMatchObject({ rate: 2.9, exp: 2.9, volume: { att: 8, pct: 0.364, pctSeason: 0.5, pctLong: 0.283, attN: 24 } });
    expect(p.ladders.tpm[0].rate).toBe(2.9);
    // Points carry no volume read; without attempts in the logs the made count stands.
    expect(p.own.pts.volume).toBeUndefined();
    expect(p.ranges.pts.volume).toBeNull();
    const bare = { ...pf, data: { ...pf.data, players: pf.data.players.map((x) => ({ ...x, games: x.games.map(({ tpa, ...g }) => g) })) } };
    const q = buildBoard({ date: '2026-10-21', season: 2026, games, sheets: [], pf: bare, results: {} }).games[0].sides.BOS.players[0];
    expect(q.own.tpm.volume).toBeUndefined();
    expect(q.ranges.tpm.rate).toBe(4);
  });
});

describe('NBA board read', () => {
  const { boardRead, windowRead } = require('../lib/picks/projection');
  const season = { rows: { PF: { pts: { value: 18.8, rank: 26 }, held: true } }, league: { PF: { pts: 20.1 } }, count: 30 };
  const l10 = { rows: { PF: { pts: { value: 21.8, rank: 10 } } }, league: { PF: { pts: 20.1 } }, count: 30 };
  test('one figure per player and stat: the board’s range, the season table’s cell behind it; the window a comparison', () => {
    // Randle at BOS, 2026-10-27: the shuffle said #26 PF × 0.96 and 15.8, the court on L10 said #10 and 17.3.
    const p = { ranges: { pts: { exp: 15.8, floor: 11, ceiling: 21, rate: 18.5, matchup: 0.961, team: 0.89, env: 0.855 } }, own: { pts: { season: 18.4, l10: 18.7 } }, scale: { pts: 0.89 } };
    const read = boardRead(p, 'pts', season, 'PF');
    expect(read).toMatchObject({ value: 15.8, rate: 18.5, matchup: 0.961, team: 0.89, env: 0.855, floor: 11, ceiling: 21, from: 'board', pos: 'PF', allowed: 18.8, rank: 26, league: 20.1, count: 30, held: true });
    // The L10 window would read × 1.051 → 17.3; the figure stays 15.8 and the hover says so.
    expect(windowRead(read, l10, 'pts')).toMatchObject({ factor: 1.051, value: 17.3, allowed: 21.8, rank: 10, league: 20.1 });
    expect(windowRead(read, { rows: {}, league: {} }, 'pts')).toBeNull();
    expect(windowRead(read, season, 'pts')).toMatchObject({ factor: 0.961, value: 15.8 });
  });
  test('a stat without a ladder reads off his windows and the season table, never a window', () => {
    const p = { ranges: {}, own: { pts: { season: 18.4, l10: 18.7 } }, scale: { pts: 0.89 } };
    const read = boardRead(p, 'pts', season, 'PF');
    expect(read).toMatchObject({ rate: 18.5, matchup: 0.961, team: 0.89, env: 0.855, floor: null, from: 'own', rank: 26, held: true });
    expect(read.value).toBeCloseTo(15.8, 1);
    expect(boardRead({ ranges: {}, own: {}, scale: null }, 'pts', season, 'PF')).toMatchObject({ value: null, rate: null, matchup: 0.961, env: 0.961, from: 'own' });
    expect(boardRead({ ranges: {}, own: { pts: { season: 10 } } }, 'pts', null, 'PF')).toMatchObject({ value: 10, matchup: null, team: null, env: null, allowed: null, rank: null, held: false });
  });
});

describe('NBA projection with the team scale', () => {
  const { projectFor } = require('../lib/picks/projection');
  test('the side’s factor multiplies the environment', () => {
    const allowed = { rows: { PG: { pts: { value: 30, rank: 1 } } }, league: { PG: { pts: 25 } } };
    expect(projectFor({ season: 20 }, allowed, 'PG', 'pts', { pts: 0.8 })).toMatchObject({ factor: 1.12, team: 0.8, value: 17.9 });
    expect(projectFor({ season: 20 }, allowed, 'PG', 'pts', null)).toMatchObject({ team: null, value: 22.4 });
  });
});

describe('NBA opportunity read (PropFinder tracking in the projection)', () => {
  // Two guards on one side, 20 games each: Brown makes 5 assists a game on 10 potential assists; White makes 5 on 6, so his
  // conversion runs far past the slate's and his own opportunity reads him below his rate.
  const games = [{ id: 'g1', date: '2026-10-21T23:30Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }];
  const rows = (potAst, usg) => Array.from({ length: 20 }, (_, i) => ({ date: `2026-10-${String(20 - (i % 20)).padStart(2, '0')}T00:00Z`, season: 2026, type: 'REG', opp: 'NY', min: 32, pts: 20, reb: 6, ast: 5, tpm: 2, potAst, usg, rebCh: 10 }));
  const pf = { at: '2026-10-20T14:00:00Z', data: { players: [
    { id: 'p1', name: 'Jaylen Brown', key: 'jaylen brown', team: 'BOS', pos: 'SF', games: rows(10, 25), props: [{ market: 'ast', line: 4.5, odds: -110, underOdds: -110, isMain: true }] },
    { id: 'p2', name: 'Derrick White', key: 'derrick white', team: 'BOS', pos: 'SG', games: rows(6, 25), props: [] },
  ], defense: null } };
  const build = (calibration = null) => buildBoard({ lineBlend: false, date: '2026-10-21', season: 2026, games, sheets: [], pf, results: {}, calibration }).games[0].sides.BOS.players;
  test('every player-game carries his opportunity read; the projection moves only by a learned weight', () => {
    const [brown, white] = ['jaylen brown', 'derrick white'].map((k) => build().find((p) => p.key === k));
    expect(brown.ranges.ast.opp).toMatchObject({ field: 'potAst', games: 20, w: 0 });
    expect(brown.ranges.ast.opp.ratio).toBeGreaterThan(1);   // he converts below the slate's 10 of 16: room to grow
    expect(white.ranges.ast.opp.ratio).toBeLessThan(1);      // 5 of 6: past the slate's rate, his read says fewer
    expect(brown.ranges.ast.opp.before).toBeUndefined();      // no weight learned: the projection stands
    const moved = build({ opportunity: { ast: { w: 0.5 } } }).find((p) => p.key === 'jaylen brown').ranges.ast;
    expect(moved.opp.before).toBe(brown.ranges.ast.exp);
    expect(moved.exp).toBeGreaterThan(brown.ranges.ast.exp);
  });
});
