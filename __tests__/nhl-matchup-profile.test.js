import { describe, expect, test } from '@jest/globals';
import { levelOf, ordinal, badgeOf, teamRates, teamVenueSplits, pfDefenseOf, matchupProfile, PROFILE_ROWS, WORDS } from '../lib/nhl-data/matchup-profile';
import { rowObj, ROW_FIELDS } from '../lib/nhl-data/ingest';
import { game, rates, pfTeams, shotpropz } from './fixtures/matchup-profile-mtl-dal';

const row = (over) => rowObj(ROW_FIELDS.map((k) => ({ date: '2026-10-20', gameId: 2026020100, playerId: 1, name: 'A', team: 'MTL', opp: 'DAL', venue: 'A', pos: 'C', toi: 15, g: 0, a: 0, sog: 2, hits: 0, blk: 0, icf: 3, iff: 2, isf: 2, iscf: 1, ihdcf: 0, result: 'W', posSrc: 'lineup', boxPos: 'C', line: 1, fg: 0, ...over }[k])));
const cellOf = (p, key, team) => p.rows.find((r) => r.key === key)?.cells[team] || null;

describe('matchup profile: the words', () => {
  test('levelOf: the top three elite, the top quarter strong, the middle average, the bottom quarter weak, the bottom three poor', () => {
    expect(levelOf(1)).toBe('elite'); expect(levelOf(3)).toBe('elite'); expect(levelOf(4)).toBe('strong'); expect(levelOf(8)).toBe('strong');
    expect(levelOf(9)).toBe('average'); expect(levelOf(24)).toBe('average');
    expect(levelOf(25)).toBe('weak'); expect(levelOf(29)).toBe('weak'); expect(levelOf(30)).toBe('poor'); expect(levelOf(32)).toBe('poor');
    expect(levelOf(null)).toBeNull(); expect(levelOf(2, 12)).toBe('elite'); expect(levelOf(4, 12)).toBe('average'); expect(levelOf(12, 12)).toBe('poor');
  });
  test('ordinal', () => {
    expect(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '32nd', '101st', '111th']).toEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 32, 101, 111].map(ordinal));
  });
  test('badgeOf: the tone follows the rink rule — a strong attack and a leaky defense read green, a tight defense red', () => {
    expect(badgeOf('attack', 2, 32)).toEqual({ level: 'elite', word: 'Elite', tone: 'is-soft' });
    expect(badgeOf('attack', 31, 32)).toEqual({ level: 'poor', word: 'Poor', tone: 'is-tough' });
    expect(badgeOf('defense', 2, 32)).toEqual({ level: 'elite', word: 'Elite', tone: 'is-tough' });
    expect(badgeOf('defense', 28, 32)).toEqual({ level: 'weak', word: 'Leaky', tone: 'is-soft' });
    expect(badgeOf('defense', 32, 32).word).toBe(WORDS.defense.poor);
    expect(badgeOf('attack', null, 32)).toEqual({ level: null, word: null, tone: '' });
  });
});

describe('matchup profile: the rink side', () => {
  test('teamRates: a team’s own shots and goals a game from its skaters’ rows, this season from its first game, ranked over the teams', () => {
    const rows = [];
    for (const [gid, date, sog, g] of [[2026020001, '2026-10-10', 30, 3], [2026020002, '2026-10-12', 34, 4], [2026020003, '2026-10-14', 26, 2]]) {
      rows.push(row({ gameId: gid, date, playerId: 1, sog: sog / 2, g }), row({ gameId: gid, date, playerId: 2, sog: sog / 2, g: 0 }));
    }
    for (const [gid, date, sog] of [[2026020001, '2026-10-10', 20], [2026020004, '2026-10-16', 24]]) rows.push(row({ gameId: gid, date, team: 'DAL', opp: 'MTL', venue: 'H', playerId: 3, sog, g: 1 }));
    rows.push(row({ gameId: 2025020900, date: '2026-03-01', team: 'BOS', opp: 'MTL', playerId: 4, sog: 40, g: 5 }));
    const t = teamRates(rows, 2026);
    expect(t.teams.MTL).toEqual({ gp: 3, sog: 30, g: 3, l5: { gp: 3, sog: 30, g: 3 }, l10: { gp: 3, sog: 30, g: 3 }, last: '2026-10-14', season: 2026, held: false });
    expect(t.teams.DAL).toMatchObject({ gp: 2, sog: 22, g: 1, held: false });
    expect(t.teams.BOS).toMatchObject({ gp: 1, sog: 40, g: 5, season: 2025, held: true });
    expect(t.ranks.BOS.sog).toBe(1); expect(t.ranks.MTL.sog).toBe(2); expect(t.ranks.DAL.sog).toBe(3);
    expect(t.teamCount).toBe(3);
    expect(t.league.sog).toBe(30.67);
    expect(teamRates(rows, 2026)).toBe(t);
  });
  test('pfDefenseOf: this season’s table (the Allows stand-in, whatever tab the rink opens on) and its L10', () => {
    const d = pfDefenseOf(game.sides[0].propfinder.tabs);
    expect(d.tab.key).toBe('season-2026');
    expect(d.l10.key).toBe('l10');
    expect(pfDefenseOf([])).toBeNull();
  });
});

describe('matchup profile: MTL @ DAL with ShotPropz', () => {
  const p = matchupProfile({ game, rates, pfTeams, shotpropz });
  test('five rows, the heads, the total', () => {
    expect(p.order).toEqual(['MTL', 'DAL']);
    expect(p.rows.map((r) => r.key)).toEqual(['shooting', 'allows', 'saves', 'powerplay', 'discipline', 'last10']);
    expect(PROFILE_ROWS).toHaveLength(7);
    expect(p.rows.every((r) => r.label && r.hint)).toBe(true);
    expect(p.teams.MTL).toMatchObject({ venue: 'A', opp: 'DAL', games: 10, shotpropz: { updated: 'Oct 30, 2026', venueGames: 6, leadAt: 'away' }, verdict: { headline: 'Leaky defense away', tier: 'leaky' } });
    expect(p.total).toEqual({ headline: 'Average scoring · 6.0 goals', tier: 'average', projected: 6.0, league: 6.1 });
  });
  test('shooting and allows at the venue, the word on the shots, every source in the hover', () => {
    const mtl = cellOf(p, 'shooting', 'MTL');
    expect(mtl).toMatchObject({ word: 'Average', tone: '', source: 'spz', text: '29.7 shots · 2.83 goals a game on the road (6 games) · 9th of 32 in shots' });
    expect(mtl.title).toBe('ShotPropz 2026-27, Oct 30, 2026 · ShotPropz on the road: 29.7 shots (9th of 32) and 2.83 goals a game over 6 games · all games 31.0 shots (6th) and 3.15 goals · stored box scores: 31.2 shots (5th of 32) and 3.40 goals a game over 10 games · PropFinder 2026-27: 31.0 shots (6th of 32) and 3.30 goals a game');
    expect(cellOf(p, 'shooting', 'DAL')).toMatchObject({ word: 'Average', text: '29.2 shots · 3.50 goals a game at home (6 games) · 14th of 32 in shots' });
    const dal = cellOf(p, 'allows', 'DAL');
    expect(dal).toMatchObject({ word: 'Elite', level: 'elite', tone: 'is-tough', source: 'spz', text: '24.3 shots · 2.17 goals allowed a game at home · 31st of 32 most' });
    expect(dal.title).toContain('PropFinder 2026: 25.1 shots (30th of 32 most) and 2.40 goals allowed a game');
    expect(dal.title).toContain('stored box scores at home: 24.2 shots (31st of 32 most) and 2.10 goals allowed a game over 6 games');
    expect(cellOf(p, 'allows', 'MTL')).toMatchObject({ word: 'Very leaky', level: 'poor', tone: 'is-soft', text: '32.5 shots · 3.17 goals allowed a game on the road · 3rd of 32 most' });
    // The line is parts: the figures plain, the rank phrase in the tone of its level (the card colours it).
    expect(dal.parts).toEqual([{ t: '24.3 shots · 2.17 goals allowed a game at home · ' }, { t: '31st of 32 most', tone: 'is-tough' }]);
    expect(mtl.parts[1]).toEqual({ t: '9th of 32 in shots', tone: '' });
  });
  test('saves: the run’s λ over the opponent’s lineup × the likely starter’s save percentage; the team’s without one; the box score once final', () => {
    // No shots read on the goalie (the slate's `shotsAgainst`): DAL's eighteen skaters' λ add to 29.5 shots, 97% of them on
    // Montembeault (28.6), .908 over 7 starts → 26 saves. The word is the team's ShotPropz rank.
    const mtl = cellOf(p, 'saves', 'MTL');
    expect(mtl).toMatchObject({ word: 'Elite', tone: 'is-tough', source: 'rink', text: '~26 saves expected · 28.6 shots faced · Montembeault likely · .908 over 7 starts' });
    expect(mtl.title).toContain('29.5 shots expected against MTL (the run’s λ over 18 DAL skaters) × 97% faced by the starter × .908 = 26 saves');
    expect(mtl.title).toContain("Sam Montembeault likely in net: 7 of the team's last 10 starts; 7 starts, 192 saves on 210 shots (.914, shrunk to .908), 27.4 saves a start · the other way: Jakub Dobes, 3 starts");
    expect(mtl.title).toContain('2.92 goals on 31.2 shots allowed a game, 1st of 2 · ShotPropz');
    expect(cellOf(p, 'saves', 'DAL')).toMatchObject({ text: '~29 saves expected · 31.3 shots faced · Oettinger likely · .910 over 9 starts' });
    // Without a goalie on record the team's save percentage stands in, ranked on the line.
    const noGk = { ...game, sides: game.sides.map((s) => ({ ...s, goalie: null })) };
    const t = cellOf(matchupProfile({ game: noGk, rates, pfTeams, shotpropz }), 'saves', 'MTL');
    expect(t).toMatchObject({ source: 'spz', text: '~26 saves expected · 28.6 shots faced · team .906 save % (1st of 2)' });
    expect(t.parts.find((x) => x.tone != null)).toEqual({ t: '1st of 2', tone: 'is-tough' });
    // Without a run the shots come from ShotPropz's boards: the opponent's shots at its venue and the team's allowed at its own, the geometric mean.
    const noRun = { ...game, sides: game.sides.map((s) => ({ ...s, skaters: s.skaters.map((k) => ({ ...k, model: null })), plays: null })) };
    const q = cellOf(matchupProfile({ game: noRun, rates, pfTeams, shotpropz }), 'saves', 'MTL');
    // DAL at home 29.2 shots a game, MTL on the road 32.5 allowed: √(29.2 × 32.5) = 30.8, 29.9 on the starter.
    expect(q.text).toBe('~27 saves expected · 29.9 shots faced · Montembeault likely · .908 over 7 starts');
    expect(q.title).toContain('ShotPropz: DAL 29.2 shots a game at home, MTL 32.5 allowed on the road');
    // Final: the goalie who played and his line.
    const done = { ...game, log: { score: { away: 3, home: 2 }, goalies: [{ id: 8479193, name: 'Jake Oettinger', team: 'DAL', sa: 33, sv: 30, ga: 3, starter: true }, { id: 8478470, name: 'Sam Montembeault', team: 'MTL', sa: 28, sv: 26, ga: 2, starter: true }] } };
    const f = cellOf(matchupProfile({ game: done, rates, pfTeams, shotpropz }), 'saves', 'DAL');
    expect(f.text).toBe('~29 saves expected · 31.3 shots faced · Oettinger likely · .910 over 9 starts · got Oettinger 30 of 33');
    expect(f.title).toContain('the box score: Jake Oettinger 30 saves on 33 shots');
    // The book's saves line on him from PropFinder's pull: the over with his chance, green on an edge over the price.
    const lined = { ...game, sides: game.sides.map((s) => (s.team === 'MTL' ? { ...s, goalie: { ...s.goalie, prop: { line: 25.5, odds: -120, underOdds: 100, book: 'DraftKings', books: 1 } } } : s)) };
    const l = cellOf(matchupProfile({ game: lined, rates, pfTeams, shotpropz }), 'saves', 'MTL');
    expect(l.text).toBe('~26 saves expected · 28.6 shots faced · Montembeault likely · .908 over 7 starts · o25.5 53% at -120');
    // 53% to clear it against the 55% the price implies: red, no edge (with the old spread and the full shots it read 59%, green).
    expect(l.parts.find((x) => x.t.startsWith('o25.5'))).toMatchObject({ tone: 'is-tough' });
    expect(l.title).toContain('the book: over 25.5 saves at -120 / under +100 (DraftKings) · 53% to clear it against 55% implied: edge -2 points · PropFinder');
    // The slate's shots read on the goalie leads (both teams' shot rates, home ice); the run's λ sum rides beside it on the hover.
    const sa = { shots: 31, league: 27.6, home: false, opp: { team: 'DAL', sf: 28.9, games: 11, prevGames: 82 }, team: { team: 'MTL', sa: 30.8, games: 10, prevGames: 82 } };
    const read = { ...game, sides: game.sides.map((s) => (s.team === 'MTL' ? { ...s, goalie: { ...s.goalie, shotsAgainst: sa } } : s)) };
    const r = cellOf(matchupProfile({ game: read, rates, pfTeams, shotpropz }), 'saves', 'MTL');
    // 31 × .97 = 30.1 faced × .908 = 27.3.
    expect(r.text).toBe('~27 saves expected · 30.1 shots faced · Montembeault likely · .908 over 7 starts');
    expect(r.title).toContain('31.0 shots expected against MTL (DAL 28.9 shots a game (11 games + last season), MTL 30.8 allowed (10 games + last season), league 27.6, on the road) × 97% faced by the starter × .908 = 27.3 saves · the run’s λ over 18 DAL skaters: 29.5');
  });
  test('power play and discipline: the venue board from four games there; discipline ranks the power plays given (1 = the most)', () => {
    // The special-teams read ends the line: how many power plays the team should get tonight (lib/nhl-data/special-teams.js; the fixture's two-team league reads about the league's 3.0).
    expect(cellOf(p, 'powerplay', 'MTL')).toMatchObject({ word: 'Average', tone: '', text: '22.2% · draws 3.0 power plays a game on the road · 12th of 32 · tonight ≈ 3.0' });
    expect(cellOf(p, 'powerplay', 'MTL').title).toContain('Power plays tonight: MTL should get about');
    expect(cellOf(p, 'powerplay', 'MTL').title).toContain('ShotPropz 2026-27, Oct 30, 2026 · ShotPropz on the road: 22.2% (12th of 32), 3.0 power plays a game, 6 games · all games 25.6% (6th), 3.3 a game · last 10 28.6% (4th) · PropFinder 2026-27: 27.5% (3rd of 32)');
    expect(cellOf(p, 'powerplay', 'DAL')).toMatchObject({ word: 'Strong', tone: 'is-soft', text: '27.8% · draws 3.0 power plays a game at home · 6th of 32 · tonight ≈ 3.0' });
    // DAL gives 2.33 a game at home, 29th of 32 most: Disciplined. MTL 3.33 on the road, 7th most: Undisciplined (green for DAL's power play).
    expect(cellOf(p, 'discipline', 'DAL')).toMatchObject({ word: 'Disciplined', tone: 'is-tough', text: 'gives 2.3 power plays a game at home · 29th of 32 most · ≈ 3.0 tonight · PK 92.9%' });
    expect(cellOf(p, 'discipline', 'MTL')).toMatchObject({ word: 'Undisciplined', level: 'weak', tone: 'is-soft', text: 'gives 3.3 power plays a game on the road · 7th of 32 most · ≈ 3.0 tonight · PK 68.4%' });
    expect(cellOf(p, 'discipline', 'MTL').title).toContain('ShotPropz on the road: gives 3.3 power plays a game (7th of 32 most), 6 games · all games 3.1 a game (11th most) · last 10 3.3 a game (8th most) · penalty kill on the road 68.4% (30th best of 32)');
    expect(cellOf(p, 'discipline', 'MTL').title).toContain('PropFinder 2026-27 penalty kill: 76.1% (24th of 32, 1 = the best kill)');
  });
  test('last 10: shots for and against, the word on the shots for against the season', () => {
    expect(cellOf(p, 'last10', 'MTL')).toMatchObject({ word: 'Steady', tone: '', text: '32.4 shots for (4th) · 30.8 against (7th most) · 3.40–3.10 goals a game' });
    // Two ranks in one line, each in its own tone: shots for 4th (strong, green), allowed 7th most (leaky, green).
    expect(cellOf(p, 'last10', 'MTL').parts.filter((x) => x.tone != null)).toEqual([{ t: '4th', tone: 'is-soft' }, { t: '7th most', tone: 'is-soft' }]);
    expect(cellOf(p, 'last10', 'DAL').parts.filter((x) => x.tone != null)).toEqual([{ t: '24th', tone: '' }, { t: '26th most', tone: 'is-tough' }]);
    // DAL: 26.1 over 27.9 on the season = 0.935, steady; a tenth down reads Falling.
    expect(cellOf(p, 'last10', 'DAL')).toMatchObject({ word: 'Steady', text: '26.1 shots for (24th) · 26.0 against (26th most) · 2.70–2.60 goals a game' });
    const cold = JSON.parse(JSON.stringify(shotpropz));
    cold.boards.offense.all.l10.sf.teams.DAL.value = 24.0;
    expect(cellOf(matchupProfile({ game, rates, pfTeams, shotpropz: cold }), 'last10', 'DAL')).toMatchObject({ word: 'Falling', tone: 'is-tough' });
  });
  test('last 10 with a page of the pull missing: the part is left out, never "null"', () => {
    // refreshShotpropz stores a partial snapshot when a page fails; the defense board's last ten is one page.
    const noDef = JSON.parse(JSON.stringify(shotpropz)); delete noDef.boards.defense.all.l10;
    const a = cellOf(matchupProfile({ game, rates, pfTeams, shotpropz: noDef }), 'last10', 'MTL');
    expect(a.text).toBe('32.4 shots for (4th) · 3.40 goals a game');
    expect(a.title).not.toContain('null'); expect(a.title).toContain('32.4 shots for (4th of 32)'); expect(a.title).toContain('3.40 goals for');
    const noGoals = JSON.parse(JSON.stringify(shotpropz)); delete noGoals.boards.offense.all.l10.gf;
    const b = cellOf(matchupProfile({ game, rates, pfTeams, shotpropz: noGoals }), 'last10', 'MTL');
    expect(b.text).toBe('32.4 shots for (4th) · 30.8 against (7th most)');
    expect(b.title).not.toContain('null');
  });
  test('under four games at the venue the all-games board leads and the head says so', () => {
    const thin = JSON.parse(JSON.stringify(shotpropz));
    for (const b of ['offense', 'defense']) for (const k of Object.keys(thin.boards[b].home.ytd)) thin.boards[b].home.ytd[k].teams.DAL.gp = 3;
    const q = matchupProfile({ game, rates, pfTeams, shotpropz: thin });
    expect(cellOf(q, 'shooting', 'DAL').text).toBe('27.9 shots · 3.08 goals a game all games (12 games) · 18th of 32 in shots');
    expect(cellOf(q, 'discipline', 'DAL').text).toBe('gives 2.5 power plays a game all games · 27th of 32 most · ≈ 3.0 tonight · PK 86.7%');
    expect(q.teams.DAL.shotpropz).toEqual({ updated: 'Oct 30, 2026', venueGames: 3, leadAt: 'all' });
  });
});

describe('matchup profile: without a ShotPropz snapshot', () => {
  const p = matchupProfile({ game, rates, pfTeams });
  test('the rink and PropFinder stand in: own stored games for the shooting, PropFinder’s table above the rink for allows, its season table for the special teams, the stored last ten', () => {
    expect(cellOf(p, 'shooting', 'MTL')).toMatchObject({ word: 'Strong', source: 'rink', text: '31.2 shots · 3.40 goals a game over 10 stored games · 5th of 32 in shots' });
    expect(cellOf(p, 'allows', 'DAL')).toMatchObject({ word: 'Elite', tone: 'is-tough', source: 'pf', text: '25.1 shots · 2.40 goals allowed a game · 30th of 32 most · PropFinder 2026' });
    expect(cellOf(p, 'powerplay', 'MTL')).toMatchObject({ word: 'Elite', tone: 'is-soft', source: 'pf', text: '27.5% on the power play · 3rd of 32 · PropFinder 2026-27' });
    // PropFinder carries no power plays given: the discipline row is left out rather than read off the PK%.
    expect(cellOf(p, 'discipline', 'DAL')).toBeNull();
    expect(p.teams.MTL.shotpropz).toBeNull();
    // The fixture's rates carry no l10 window; the last-ten row is left out rather than guessed. The saves read the
    // rink's venue table for the save percentage (no rank, no word) and the run's λ for the shots.
    expect(p.rows.map((r) => r.key)).toEqual(['shooting', 'allows', 'saves', 'powerplay']);
    expect(cellOf(p, 'saves', 'DAL')).toMatchObject({ word: null, source: 'rink', text: '~29 saves expected · 31.3 shots faced · Oettinger likely · .910 over 9 starts' });
    // Without a goalie either, the rink's venue table gives the percentage, unranked.
    const noGk = { ...game, sides: game.sides.map((s) => ({ ...s, goalie: null })) };
    expect(cellOf(matchupProfile({ game: noGk, rates, pfTeams }), 'saves', 'DAL')).toMatchObject({ word: null, text: '~29 saves expected · 31.3 shots faced · team .913 save % (at home, stored games)' });
  });
  test('without PropFinder either: the shooting from the rink, allows from the stored venue table, no special teams', () => {
    const bare = { ...game, sides: game.sides.map((s) => ({ ...s, propfinder: null })) };
    const q = matchupProfile({ game: bare, rates });
    expect(cellOf(q, 'allows', 'DAL')).toMatchObject({ source: 'rink', word: 'Elite', text: '24.2 shots · 2.10 goals allowed a game at home over 6 stored games · 31st of 32 most' });
    expect(q.rows.map((r) => r.key)).toEqual(['shooting', 'allows', 'saves']);
    const withL10 = { ...rates, teams: { ...rates.teams, MTL: { ...rates.teams.MTL, l10: { gp: 10, sog: 35.0, g: 3.9 } } } };
    const l10 = cellOf(matchupProfile({ game: bare, rates: withL10 }), 'last10', 'MTL');
    expect(l10).toMatchObject({ word: 'Rising', tone: 'is-soft', source: 'rink', text: '35.0 shots for · 31.8 against (6th most) · 3.90–2.90 goals a game · stored games' });
  });
  test('held on last season’s games or under five, PropFinder’s team table leads the shooting; nothing at all is null', () => {
    const held = { ...rates, teams: { ...rates.teams, MTL: { ...rates.teams.MTL, held: true, season: 2025 } } };
    expect(cellOf(matchupProfile({ game, rates: held, pfTeams }), 'shooting', 'MTL')).toMatchObject({ source: 'pf', text: '31.0 shots · 3.30 goals a game · 6th of 32 in shots · PropFinder 2026-27' });
    const empty = { away: 'MTL', home: 'DAL', sides: [{ team: 'MTL', opp: 'DAL', venue: 'A', defense: null, propfinder: null }, { team: 'DAL', opp: 'MTL', venue: 'H', defense: null, propfinder: null }] };
    expect(matchupProfile({ game: empty })).toBeNull();
    expect(matchupProfile({ game: null })).toBeNull();
  });
});

describe('matchup profile: the Home / road line', () => {
  // `n` games at each venue, alternating; shots at home and on the road per half of the season.
  const games = (team, n, [h1, a1], [h2, a2], base) => Array.from({ length: n * 2 }, (_, i) => {
    const home = i % 2 === 0; const first = i < n;
    const d = new Date(Date.UTC(2026, 9, 7 + i)).toISOString().slice(0, 10);
    return row({ gameId: base + i, date: d, team, venue: home ? 'H' : 'A', sog: home ? (first ? h1 : h2) : (first ? a1 : a2), g: home ? 3 : 2 });
  });
  const rows = [
    ...games('MTL', 16, [30, 25], [29, 24], 2026020100),
    ...games('DAL', 16, [25, 29], [25, 29], 2026020200),
    ...games('BOS', 16, [36, 25], [27, 28], 2026020300), // the gap turned round in the second half
    ...games('NYR', 16, [29, 27], [29, 27], 2026020400), // too small
    ...games('UTA', 14, [35, 25], [35, 25], 2026020500), // too few games
    ...games('SEA', 14, [35, 25], [35, 25], 2026020600), ...games('SEA', 3, [60, 10], [60, 10], 2026030100), // playoff games never count
  ];
  const venues = teamVenueSplits(rows, 2026);
  test('only a clear gap, over enough games, the same way in both halves', () => {
    expect(Object.keys(venues).sort()).toEqual(['DAL', 'MTL']);
    expect(venues.MTL).toEqual({ edge: 5, home: { gp: 16, sog: 29.5, g: 3 }, away: { gp: 16, sog: 24.5, g: 2 }, halves: [5, 5] });
    expect(venues.DAL.edge).toBe(-4);
    expect(teamVenueSplits(rows, 2025)).toEqual({});
  });
  test('read at tonight’s venue: both MTL on the road and DAL at home shoot less there', () => {
    const p = matchupProfile({ game, rates, pfTeams, shotpropz, venues });
    expect(cellOf(p, 'venue', 'MTL')).toMatchObject({ level: 'weak', word: 'Worse', tone: 'is-tough', phrase: 'Shoots less on the road', short: '24.5 a game, 29.5 at home', text: '24.5 shots a game on the road, 29.5 at home' });
    expect(cellOf(p, 'venue', 'DAL')).toMatchObject({ word: 'Worse', phrase: 'Shoots less at home', short: '25.0 a game, 29.0 on the road' });
    const turned = matchupProfile({ game, rates, pfTeams, shotpropz, venues: { MTL: venues.DAL } });
    expect(cellOf(turned, 'venue', 'MTL')).toMatchObject({ level: 'strong', word: 'Better', phrase: 'Shoots more on the road' });
  });
  test('no line for the other teams', () => {
    expect(matchupProfile({ game, rates, pfTeams, shotpropz, venues: {} }).rows.some((r) => r.key === 'venue')).toBe(false);
  });
});
