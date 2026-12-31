import { describe, expect, test, jest, beforeAll } from '@jest/globals';

// A small two-season store behind the in-process bucket mock: the slate, the picks, the
// first-goal board and the NBA board are built once per store state and shared.
const files = new Map(); // path → JSON string
const calls = { download: 0 };
const store = {
  async list(prefix) {
    const names = new Set();
    for (const p of files.keys()) if (p.startsWith(`${prefix}/`)) names.add(p.slice(prefix.length + 1).split('/')[0]);
    return { data: [...names].map((name) => ({ name })), error: null };
  },
  async download(path) {
    calls.download += 1;
    if (!files.has(path)) return { data: null, error: new Error('not found') };
    const text = files.get(path);
    return { data: { text: async () => String(text), arrayBuffer: async () => { const b = Buffer.isBuffer(text) ? text : Buffer.from(text); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, size: text.length }, error: null };
  },
  async upload(path, body) { files.set(path, body.type === 'application/gzip' ? Buffer.from(await body.arrayBuffer()) : await body.text()); return { data: { path }, error: null }; },
  async remove(paths) { for (const p of paths) files.delete(p); return { data: null, error: null }; },
};
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
jest.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
jest.mock('@supabase/ssr', () => ({ createServerClient: () => ({}) }));
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { getBucket: async () => ({ data: { name: 'nhl-model' } }), from: () => store } }) }));

const { ROW_FIELDS, rowsPath, gamesPath } = require('../lib/nhl-data/ingest');
const { positionsPath } = require('../lib/nhl-data/positions');
const { PLAYERS_PATH } = require('../lib/nhl-data/rosters');
const nhlStore = require('../lib/nhl-store');

const DATE = '2026-01-15';
const TEAMS = ['NJD', 'PHI', 'BOS', 'NYR'];
const SLOTS = [...[1, 2, 3, 4].flatMap((line) => ['LW', 'C', 'RW'].map((pos) => [pos, line])), ...[1, 2, 3].flatMap((pair) => [['D', pair], ['D', pair]])];
const players = {}; const rosters = {};
let pid = 8470000;
for (const abbr of TEAMS) rosters[abbr] = SLOTS.map(([pos, line], i) => { const id = pid++; const name = `${pos}${line} Player${i} ${abbr}`; players[id] = { id, name, team: abbr, pos, number: i + 1 }; return { id, name, pos, line }; });

function seasonRows(year, games) {
  const rows = []; let seq = 1;
  for (let d = 0; d < games; d++) {
    const date = new Date(Date.UTC(year, 9, 7 + d)).toISOString().slice(0, 10);
    const [away, home] = d % 2 ? ['NJD', 'PHI'] : ['BOS', 'NYR'];
    const [a2, h2] = d % 2 ? ['BOS', 'NYR'] : ['NJD', 'PHI'];
    for (const [aw, hm] of [[away, home], [a2, h2]]) {
      const gameId = Number(`${year}02${String(seq++).padStart(4, '0')}`);
      for (const [team, opp, venue] of [[aw, hm, 'A'], [hm, aw, 'H']]) {
        rosters[team].forEach((p, i) => {
          const sog = 1 + ((i + d) % 4);
          rows.push([date, gameId, p.id, p.name, team, opp, venue, p.pos, 15, i === d % 18 ? 1 : 0, 0, sog, 0, 0, sog + 1, sog, sog, 1, 0, 'W', 'lineup', p.pos, p.line, i === d % 18 && p.pos !== 'D' ? 1 : 0]);
        });
      }
    }
  }
  return rows;
}

function snapshot() {
  const games = {};
  let id = 2025021500;
  for (const [away, home] of [['NJD', 'PHI'], ['BOS', 'NYR']]) {
    const teams = {};
    for (const abbr of [away, home]) {
      const ps = {};
      for (const p of rosters[abbr]) ps[p.name.toLowerCase()] = { name: p.name, id: p.id, pos: p.pos, line: p.line, team: abbr, inLineup: true };
      teams[abbr] = { source: 'lineup', players: ps, carried: null, meta: {} };
    }
    games[id++] = { away, home, startTimeUTC: `${DATE}T00:00:00Z`, capturedAt: `${DATE}T15:00:00Z`, teams };
  }
  return { date: DATE, updatedAt: `${DATE}T15:00:00Z`, games };
}

beforeAll(() => {
  files.set(rowsPath('20252026'), JSON.stringify({ season: 20252026, fields: ROW_FIELDS, updatedAt: '2026-01-15T10:00:00Z', rows: seasonRows(2025, 40) }));
  files.set(rowsPath('20242025'), JSON.stringify({ season: 20242025, fields: ROW_FIELDS, updatedAt: '2025-06-01T10:00:00Z', rows: seasonRows(2024, 60) }));
  files.set(positionsPath(DATE), JSON.stringify(snapshot()));
  files.set(PLAYERS_PATH, JSON.stringify({ updatedAt: '2026-01-15', players }));
});

describe('the NHL builders are kept per store state', () => {
  test('the slate, the picks and the first-goal board come back as the same objects until a write', async () => {
    const { buildSlate } = require('../lib/nhl-data/slate');
    const { buildPicks, buildShuffle } = require('../lib/nhl-data/picks');
    const { buildFirstGoalBoard } = require('../lib/nhl-data/firstgoal');
    // Two requests at once share one build.
    const [s1, s2] = await Promise.all([buildSlate(DATE), buildSlate(DATE)]);
    expect(s1).toBe(s2);
    expect(s1.games).toHaveLength(2);
    expect(s1.games[0].sides[0].skaters.length).toBe(18);
    // The matchup profile rides on every game (lib/nhl-data/matchup-profile.js), the characteristics card no longer does.
    expect(s1.games[0].profile.order).toEqual([s1.games[0].away, s1.games[0].home]);
    expect(s1.games[0].profile.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['shooting', 'allows', 'last10']));
    expect(s1.games[0].profile.rows.find((r) => r.key === 'shooting').cells[s1.games[0].away].source).toBe('rink');
    expect(s1.games[0].characteristics).toBeUndefined();
    // The soft-spot flag's read on every skater: PropFinder's table above the rink, on the tab it opens on, at his position.
    const { defaultDefenseTab, teamDefenseTab } = require('../lib/nhl-data/propfinder-csv');
    const side0 = s1.games[0].sides[0]; const sk0 = side0.skaters[0]; const tab0 = defaultDefenseTab(side0.propfinder.tabs);
    expect(sk0.spot).toMatchObject({ source: 'propfinder', pos: sk0.pos, teams: tab0.count, tab: { key: tab0.key } });
    expect(sk0.spot.rankSog).toBe(tab0.rows[sk0.pos].ranks.sog);
    expect(sk0.spot.softSog).toBe(sk0.spot.rankSog <= Math.ceil(tab0.count / 3));
    expect(sk0.oppPos).not.toBeNull();   // the study's own environment stays beside it
    // The skater table's Opp S/G, the edges and the matchup read sit on the same table: PropFinder's per-position season table first.
    expect(sk0.vs.sog).toMatchObject({ source: 'propfinder', rank: expect.any(Number) });
    expect(sk0.vs.sog.allowed).toBe(side0.propfinder.tabs.find((t) => t.kind === 'season' && t.season === sk0.vs.sog.seasonLabel.slice(0, 4) * 1).rows[sk0.pos].sog);
    expect(sk0.projSog).toBeCloseTo(sk0.sog * sk0.vs.sog.ratio, 1);
    const downloads = calls.download;
    expect(await buildSlate(DATE)).toBe(s1);
    expect(calls.download).toBe(downloads);        // nothing read again for a hit
    const p1 = await buildPicks(DATE);
    expect([...p1.tonight.goals, ...p1.tonight.shots, ...p1.softSpots].every((c) => c.icf?.value === '3.5' && c.icf.over === false)).toBe(true);
    // Soft spots' three checks ride on every row: his 3.5 ICF is under the bar, so nobody passes.
    expect(p1.softSpots.every((c) => c.shotChecks?.own === false && c.shotChecks.opp.value > 0)).toBe(true);
    expect(p1.allThree).toEqual([]);
    expect(p1.tonight.shots.length).toBeGreaterThan(0);
    expect(await buildPicks(DATE)).toBe(p1);
    expect(p1.games[0].shots.length).toBeGreaterThan(0);
    // The picks carry the same read (the top shooter may be on either side: his own opponent's tab), and the notes' team table is PropFinder's All row.
    const c0 = p1.games[0].shots[0]; const tabOf = defaultDefenseTab(s1.games[0].sides.find((s) => s.team === c0.team).propfinder.tabs);
    expect(c0.spot).toMatchObject({ source: 'propfinder', pos: c0.pos, tab: { key: tabOf.key } });
    // The team read (the All row) is the last 15 games' tab since 2026-11-25 (teamDefenseTab); the spot stays on L10.
    const teamTab = teamDefenseTab(s1.games[0].sides.find((s) => s.team === c0.team).propfinder.tabs);
    expect(c0.oppRank).toBe(teamTab.rows.All.ranks.sog);
    expect(c0.oppSog).toBe(teamTab.rows.All.sog);
    expect(p1.allowed.notesFrom).toBe('propfinder');
    const sh = await buildShuffle(DATE);
    expect((await buildShuffle(DATE)).games[0].skaters).toBe(sh.games[0].skaters);   // reshaped over the kept board
    expect(sh.games[0].skaters.length).toBeGreaterThan(0);
    // Each opponent's PropFinder table rides on the shuffle for its Matchup column, keyed by the defending team, the same tabs as above the rink.
    expect(Object.keys(sh.defense).sort()).toEqual(['BOS', 'NJD', 'NYR', 'PHI']);
    expect(sh.defense.PHI).toEqual(expect.objectContaining({ tabs: expect.any(Array) }));
    expect(sh.defense.PHI.tabs.map((t) => t.key)).toEqual(s1.games[0].sides[0].propfinder.tabs.map((t) => t.key));
    const f1 = await buildFirstGoalBoard(DATE);
    expect(await buildFirstGoalBoard(DATE)).toBe(f1);
    // Another date is its own entry.
    const other = await buildSlate('2026-01-16');
    expect(other).not.toBe(s1);
    expect(await buildSlate(DATE)).toBe(s1);
    // A write through the store (a lineup read, a stored game, a pull) drops every build.
    await nhlStore.writeJson(gamesPath(DATE), { date: DATE, games: [] });
    const s3 = await buildSlate(DATE);
    expect(s3).not.toBe(s1);
    expect(s3.games).toHaveLength(2);
    expect(await buildPicks(DATE)).not.toBe(p1);
    expect(await buildFirstGoalBoard(DATE)).not.toBe(f1);
    expect(await buildSlate(DATE)).toBe(s3);
  });

  test('the slate printed with the board’s reads: every chip’s model figures and each side’s plays strip follow the board, the run’s own kept', async () => {
    const { slateWithBoardReads } = require('../lib/nhl-data/slate');
    const { modelKey } = require('../lib/nhl-data/model-key');
    const model = (over) => ({ sog: 3.4, g: 0.94, p2s: 0.85, p3s: 0.66, p4s: 0.44, p5s: 0.26, p1g: 0.61, p2g: 0.24, gateOpen: true, attack: 54, ...over });
    const mcdavid = { id: 1, name: 'Connor McDavid', team: 'EDM', opp: 'NYI', venue: 'A', pos: 'C', line: 1, inLineup: true, model: model({}) };
    const hyman = { id: 2, name: 'Zach Hyman', team: 'EDM', opp: 'NYI', venue: 'A', pos: 'LW', line: 1, inLineup: true, model: model({ p1g: 0.3, p4s: 0.41, attack: 70 }) };
    const noRun = { id: 3, name: 'Scratch Guy', team: 'EDM', opp: 'NYI', venue: 'A', pos: 'D', line: 3, inLineup: true, model: null };
    const side = { team: 'EDM', opp: 'NYI', venue: 'A', skaters: [mcdavid, hyman, noRun], plays: { shots: [{ name: 'Connor McDavid', market: '4+ SOG', prob: 0.44 }], goals: [{ name: 'Connor McDavid', market: '1+ G', prob: 0.61 }] } };
    const slate = { date: DATE, games: [{ id: 9, away: 'EDM', home: 'NYI', sides: [side] }], top: { shots: [mcdavid], goals: [mcdavid] } };
    // The board says McDavid 30% for a goal and 30% for 4+ (the study's goal read, calibrated shots); Hyman keeps his run figures on the board too.
    const reads = {
      [modelKey('EDM', 'Connor McDavid')]: { id: 1, lamS: 3.4, lamG: 0.36, p2: 0.83, p3: 0.52, p4: 0.3, p5: 0.14, p1g: 0.3, p2g: 0.05, raw: { p4: 0.44, p1g: 0.61 }, calibrated: 'board', source: 'model' },
      [modelKey('Oilers', 'Zach Hyman')]: { id: 2, lamS: 3.0, lamG: 0.3, p2: 0.8, p3: 0.61, p4: 0.41, p5: 0.15, p1g: 0.26, p2g: 0.04, raw: null, calibrated: 'board', source: 'model' },
    };
    const out = slateWithBoardReads(slate, reads);
    expect(out.boardReads).toEqual({ skaters: 2 });
    const [a, b, c] = out.games[0].sides[0].skaters;
    expect(a.model).toMatchObject({ sog: 3.4, g: 0.36, p4s: 0.3, p1g: 0.3, p5s: 0.14, p2g: 0.05, gateOpen: true, attack: 54, board: { calibrated: 'board' } });
    expect(a.model.run).toEqual({ sog: 3.4, g: 0.94, p2s: 0.85, p3s: 0.66, p4s: 0.44, p5s: 0.26, p1g: 0.61, p2g: 0.24 });
    expect(b.model).toMatchObject({ p4s: 0.41, p1g: 0.26 });
    expect(c).toBe(noRun);
    // The strip is picked again on the printed figures, the boards' floors unchanged (4+ at 40% or 3+ at 60%, 1+ G at 18%):
    // McDavid's 4+, 44% as the run stated it and 30% printed, is no shots play any more; Hyman's 41% is. Both are goal
    // plays, Hyman first once his attack score counts, McDavid's 30% with the run's 61% beside it for the hover.
    const plays = out.games[0].sides[0].plays;
    expect(plays.shots.map((p) => [p.name, p.market, p.prob, p.runProb])).toEqual([['Zach Hyman', '4+ SOG', 0.41, 0.41]]);
    expect(plays.goals.map((p) => [p.name, p.market, p.prob, p.runProb])).toEqual([['Zach Hyman', '1+ G', 0.26, 0.3], ['Connor McDavid', '1+ G', 0.3, 0.61]]);
    expect(plays.goals[1].board).toEqual({ calibrated: 'board', source: 'model' });
    expect(out.top.shots[0].model.p1g).toBe(0.3);
    // On the rink but off the run (Brady Tkachuk, 2026-12-26): the board's read is printed and can be a play.
    const brady = slateWithBoardReads(slate, { ...reads, [modelKey('EDM', 'Scratch Guy')]: { id: 3, lamS: 3.6, lamG: 0.36, p2: 0.85, p3: 0.62, p4: 0.42, p5: 0.25, p1g: 0.3, p2g: 0.05, calibrated: 'board', source: 'model' } });
    expect(brady.boardReads).toEqual({ skaters: 3 });
    expect(brady.games[0].sides[0].skaters[2].model).toMatchObject({ sog: 3.6, p3s: 0.62, run: null });
    expect(brady.games[0].sides[0].plays.shots.map((p) => p.name)).toContain('Scratch Guy');
    // The slate itself is untouched, and comes back as it is without reads.
    expect(mcdavid.model.p1g).toBe(0.61);
    expect(slateWithBoardReads(slate, null)).toBe(slate);
  });
  test('a lineup name with no id that is only the end of a skater’s name gets his id, his number and his line; a shared one stays without', async () => {
    // The capture keeps a lines tweet's token it could not tie to the roster as written, with no id (Dallas, 2026-12-05:
    // "Hryckowian", whose rink chip read "did not play"). Here every NJD name ends "NJD", and one ends "Player0 NJD".
    const { buildSlate } = require('../lib/nhl-data/slate');
    const day = '2026-01-18';
    const snap = snapshot();
    const njd = Object.values(snap.games).find((g) => g.teams.NJD).teams.NJD;
    const [first, second] = rosters.NJD;
    delete njd.players[first.name.toLowerCase()];
    delete njd.players[second.name.toLowerCase()];
    njd.players['player0 njd'] = { name: 'Player0 NJD', id: null, pos: first.pos, line: first.line, team: 'NJD', inLineup: true };
    njd.players.njd = { name: 'NJD', id: null, pos: second.pos, line: second.line, team: 'NJD', inLineup: true };
    await nhlStore.writeJson(positionsPath(day), { ...snap, date: day });
    const slate = await buildSlate(day);
    const skaters = slate.games.flatMap((g) => g.sides).find((s) => s.team === 'NJD').skaters;
    const bare = skaters.find((s) => s.name === 'Player0 NJD');
    expect(bare).toMatchObject({ id: first.id, number: players[first.id].number, name: 'Player0 NJD' });
    expect(bare.gp).toBeGreaterThan(0);
    // His own ICF per window for the rink chip: every stored game of the season, last season on its own key.
    expect(bare.icf).toMatchObject({ year: 2025, windows: { 'season-2025': { v: 3.5, n: 40 }, 'season-2024': { v: 3.5, n: 60 }, l5: { n: 5 }, l10: { n: 10 } } });
    expect(skaters.find((s) => s.name === 'NJD')).toMatchObject({ id: null, number: null });
  });

  test('the defense tables of a rows array are built from one aggregate and kept', async () => {
    const { loadRows } = require('../lib/nhl-data/build');
    const { defenseByPosition, defenseBySlot, seasonDefense } = require('../lib/nhl-data/defense');
    const { gradeDefenseReads } = require('../lib/nhl-data/defense-grade');
    const { storedWindowTables, withStoredWindows } = require('../lib/nhl-data/propfinder');
    const rows = await loadRows(DATE);
    expect(await loadRows(DATE)).toBe(rows);
    expect(defenseByPosition(rows)).toBe(defenseByPosition(rows));
    expect(defenseByPosition(rows, { lastN: 5 })).toBe(defenseByPosition(rows, { lastN: 5 }));
    expect(defenseBySlot(rows).teams.PHI.ALL.LW1.gp).toBeGreaterThan(0);
    expect(seasonDefense(rows, DATE)).toBe(seasonDefense(rows, DATE));
    expect(seasonDefense(rows, DATE).season).toBe(2025);
    expect(seasonDefense(rows, DATE).teams.PHI.ALL.LW.per.sog).toBeGreaterThan(0);
    const win = storedWindowTables(rows, 'l5', { season: 2025 });
    expect(storedWindowTables(rows, 'l5', { season: 2025 })).toBe(win);
    expect(win.LW.teams.PHI.gp).toBe(5);
    // The slate's thirty-two sides read the windows off the same tables.
    const pf = { opponents: { season: 2025 }, opponentsByPos: {}, opponentsByWindow: {}, opponentsByPosWindow: {} };
    expect(withStoredWindows(pf, rows).opponentsByWindow.l5).toBe(withStoredWindows(pf, rows).opponentsByWindow.l5);
    const grade = gradeDefenseReads(rows, { season: 2025, to: DATE });
    expect(gradeDefenseReads(rows, { season: 2025, to: DATE })).toBe(grade);
    expect(grade.skaterGames).toBeGreaterThan(0);
  });

  test('small blobs stay within a byte budget, least recently used dropped first', async () => {
    const { readBlob, blobCacheStats } = nhlStore;
    files.set('data/media/logos/A.svg', 'a'.repeat(1000));
    files.set('data/media/logos/B.svg', 'b'.repeat(1000));
    const before = calls.download;
    const a = await readBlob('data/media/logos/A.svg', { cache: true });
    expect(await readBlob('data/media/logos/A.svg', { cache: true })).toBe(a);
    expect(calls.download).toBe(before + 1);
    await readBlob('data/media/logos/B.svg', { cache: true });
    expect(blobCacheStats()).toEqual({ entries: 2, bytes: 2000 });
    nhlStore.invalidate('data/media/logos/A.svg');
    expect(blobCacheStats()).toEqual({ entries: 1, bytes: 1000 });
    expect(await readBlob('data/media/logos/A.svg', { cache: true })).not.toBe(a);
    expect(calls.download).toBe(before + 3);
  });
});

describe('the NBA night’s starting lineups (RotoWire)', () => {
  test('read while the night’s games are to start, stored and carried on the board; another night’s page is not stored; a past night is not read', async () => {
    const fs = require('node:fs'); const path = require('node:path');
    const nba = require('../lib/nba/store');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const words = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/rotowire-nba-lineups.html'), 'utf8');
    const pageFor = (d) => fixture.replace('November 4, 2026', words(d));
    const slate = { date: today };
    const schedule = { slate, games: [{ id: '501', date: `${today}T23:00:00Z`, away: 'PHI', home: 'DET', final: false, state: 'pre' }], fetchedAt: new Date().toISOString() };
    files.set(`nba/${today}/schedule.json`, JSON.stringify(schedule));
    const spy = jest.spyOn(global, 'fetch').mockImplementation(async () => ({ ok: true, status: 200, text: async () => pageFor('2020-01-01') }));
    try {
      // A page of another night (RotoWire serves today's alone): not stored.
      expect(await nba.ensureLineups(slate, { force: true, schedule })).toMatchObject({ fetched: false, feed: null });
      expect(files.has(`nba/${today}/lineups.json`)).toBe(false);
      spy.mockImplementation(async () => ({ ok: true, status: 200, text: async () => pageFor(today) }));
      const got = await nba.ensureLineups(slate, { force: true, schedule });
      expect(got.fetched).toBe(true);
      expect(got.feed).toMatchObject({ source: 'rotowire', date: today });
      const board = await nba.boardFor(slate, { refresh: false });
      expect(board.lineups.teams.PHI).toMatchObject({ status: 'expected', starters: expect.arrayContaining([{ pos: 'C', name: 'Joel Embiid', play: 100 }]) });
      expect(board.lineups.teams.WSH.status).toBe('expected');
      // Fresh for ten minutes: no second read.
      const calls = spy.mock.calls.length;
      expect((await nba.ensureLineups(slate, { schedule })).fetched).toBe(false);
      expect(spy.mock.calls.length).toBe(calls);
      // A past night is not read at all.
      expect(await nba.ensureLineups({ date: '2026-10-20' }, { force: true })).toMatchObject({ fetched: false });
      expect(spy.mock.calls.length).toBe(calls);
    } finally { spy.mockRestore(); }
  });

  test('the watch’s reads: the same page again is not written, a five confirmed is, with when it was first read confirmed', async () => {
    const fs = require('node:fs'); const path = require('node:path');
    const nba = require('../lib/nba/store');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const words = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const expected = fs.readFileSync(path.join(__dirname, 'fixtures/rotowire-nba-lineups.html'), 'utf8').replace('November 4, 2026', words(today));
    const confirmed = expected.replace(/lineup__status is-expected("[\s\S]*?)Expected Lineup/, 'lineup__status is-confirmed$1Confirmed Lineup');   // PHI, the first team
    const slate = { date: today };
    const schedule = { slate, games: [{ id: '501', date: new Date(Date.now() + 3600e3).toISOString(), away: 'PHI', home: 'DET', final: false, state: 'pre' }], fetchedAt: new Date().toISOString() };
    files.set(`nba/${today}/schedule.json`, JSON.stringify(schedule));
    let page = expected;
    const spy = jest.spyOn(global, 'fetch').mockImplementation(async () => ({ ok: true, status: 200, text: async () => page }));
    try {
      const first = await nba.ensureLineups(slate, { force: true, schedule });
      expect(first.fetched).toBe(true);   // stored by this read or by the test before (the same page)
      const stored = files.get(`nba/${today}/lineups.json`);
      const board = await nba.boardFor(slate, { refresh: false });
      // The same page five minutes on: read, not written, and the board is the one already built.
      const again = await nba.ensureLineups(slate, { force: true, schedule });
      expect(again).toMatchObject({ fetched: true, changed: false });
      expect(files.get(`nba/${today}/lineups.json`)).toBe(stored);
      const same = await nba.boardFor(slate, { refresh: false });
      expect(same.lineups.teams).toEqual(board.lineups.teams);
      expect(Date.parse(same.lineups.at)).toBeGreaterThanOrEqual(Date.parse(board.lineups.at));   // "read at" is the last look
      // Fresh since that look: the board's own refresh does not read the page again.
      const calls = spy.mock.calls.length;
      expect((await nba.ensureLineups(slate, { schedule })).fetched).toBe(false);
      expect(spy.mock.calls.length).toBe(calls);
      // RotoWire confirms PHI: stored, with the time.
      page = confirmed;
      const got = await nba.ensureLineups(slate, { force: true, schedule });
      expect(got).toMatchObject({ fetched: true, changed: true });
      expect(got.feed.teams.PHI).toMatchObject({ status: 'confirmed', confirmedAt: expect.any(String) });
      expect(got.feed.teams.DET.confirmedAt).toBeUndefined();
      const after = await nba.boardFor(slate, { refresh: false });
      expect(after.lineups.teams.PHI).toMatchObject({ status: 'confirmed', confirmedAt: got.feed.teams.PHI.confirmedAt });
    } finally { spy.mockRestore(); }
  });

  test('the lineups are read until 20 minutes after the last tip, today alone', () => {
    const nba = require('../lib/nba/store');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const now = Date.now();
    const game = (minsAgo, state, final = false) => ({ id: '1', date: new Date(now - minsAgo * 60e3).toISOString(), away: 'PHI', home: 'DET', state, final });
    expect(nba.lineupsLive({ date: today }, { games: [game(-60, 'pre')] }, now)).toBe(true);
    expect(nba.lineupsLive({ date: today }, { games: [game(10, 'in')] }, now)).toBe(true);        // tipped 10 minutes ago: a five confirmed at the tip is still read
    expect(nba.lineupsLive({ date: today }, { games: [game(25, 'in')] }, now)).toBe(false);
    expect(nba.lineupsLive({ date: today }, { games: [game(25, 'in'), game(-90, 'pre')] }, now)).toBe(true);
    expect(nba.lineupsLive({ date: today }, { games: [game(10, 'post', true)] }, now)).toBe(false);
    expect(nba.lineupsLive({ date: today }, null, now)).toBe(true);
    expect(nba.lineupsLive({ date: '2026-10-20' }, { games: [game(-60, 'pre')] }, now)).toBe(false);
  });
});

describe('the NBA board is kept per slate files', () => {
  test('boardFor and shuffleFor build once for the same stored files; a finished OCR sheet reads through the cache', async () => {
    const nba = require('../lib/nba/store');
    const slate = { date: '2026-10-20' };
    const sched = { slate, games: [{ id: '401', date: '2026-10-21T00:00:00Z', away: 'BOS', home: 'NY', final: false, state: 'pre' }], fetchedAt: new Date().toISOString() };
    files.set('nba/2026-10-20/schedule.json', JSON.stringify(sched));
    const game = (n, pts) => ({ date: `2026-10-${String(n).padStart(2, '0')}`, season: 2026, type: 'REG', gameId: `g${n}`, opp: 'NY', pts, reb: 5, ast: 3, tpm: 1, min: 30 });
    const pf = { at: new Date().toISOString(), data: { players: [{ key: 'jayson tatum', name: 'Jayson Tatum', team: 'BOS', pos: 'SF', games: Array.from({ length: 12 }, (_, i) => game(i + 1, 25 + (i % 5))), props: [{ market: 'pts', line: 24.5, over: -110, under: -110 }] }], defense: null, injuries: { rows: [] } } };
    files.set('nba/2026-10-20/propfinder.json', JSON.stringify(pf));
    const sheet = { id: 's1', fileName: 'nba_2026-10-20.pdf', at: '2026-10-20T10:00:00Z', source: 'upload', slate, rows: [{ player: 'Jayson Tatum', key: 'jayson tatum', team: 'BOS', market: null, group: 'players' }], sheets: [], warnings: [], ocr: { status: 'done' } };
    files.set('nba/2026-10-20/sheets-index.json', JSON.stringify({ sheets: [{ id: 's1', fileName: sheet.fileName, at: sheet.at, source: 'upload', rows: 1, ocr: { status: 'done' } }] }));
    files.set('nba/2026-10-20/sheets/s1.json', JSON.stringify(sheet));
    const b1 = await nba.boardFor(slate, { refresh: false });
    const downloads = calls.download;
    const b2 = await nba.boardFor(slate, { refresh: false });
    expect(b2.games).toBe(b1.games);                 // the same board
    expect(calls.download).toBe(downloads + 1);      // the sheets index is read fresh (an OCR job's progress); the finished sheet was not
    const sh1 = await nba.shuffleFor(slate, 'pts');
    expect(await nba.shuffleFor(slate, 'pts')).toBe(sh1);
    expect(await nba.shuffleFor(slate, 'reb')).not.toBe(sh1);
    // A new pull is a new board.
    await nhlStore.writeJson('nba/2026-10-20/propfinder.json', pf);
    const b3 = await nba.boardFor(slate, { refresh: false });
    expect(b3.games).not.toBe(b1.games);
    expect(b3.calibration).toBeNull();
    // A calibration the season's scorecard stored: a new board, its rungs printed through it, the stated chance beside.
    const fit = { a: -0.4, b: 0.6, n: 2000, hits: 900, check: { from: '2026-10-18', n: 500, stated: 0.25, calibrated: 0.24 }, use: true };
    await nhlStore.writeJson('nba/meta/calibration.json', { at: '2026-10-20T09:00:00Z', from: '2026-10-08', to: '2026-10-19', nights: 12, plays: 4000, rungs: 30000, reads: { plays: {}, rungs: { pts: fit } } });
    const b4 = await nba.boardFor(slate, { refresh: false });
    expect(b4.games).not.toBe(b3.games);
    expect(b4.calibration).toMatchObject({ nights: 12, rungs: ['pts'] });
    const rung = b4.games[0].sides.BOS.players[0].ladders.pts.find((r) => r.main);
    expect(rung.raw).toBeGreaterThan(rung.p);
    expect((await nba.shuffleFor(slate, 'pts')).calibrated).toMatchObject({ a: -0.4, b: 0.6 });
    await nhlStore.writeJson('nba/meta/calibration.json', {});
    expect((await nba.boardFor(slate, { refresh: false })).calibration).toBeNull();
  });
  test('the admin’s injury override reaches the board, the shuffle and the card through the stored pull', async () => {
    const nba = require('../lib/nba/store');
    const slate = { date: '2026-10-22' };
    files.set('nba/2026-10-22/schedule.json', JSON.stringify({ slate, games: [{ id: '402', date: '2026-10-23T00:00:00Z', away: 'LAL', home: 'NY', final: false, state: 'pre' }], fetchedAt: new Date().toISOString() }));
    const game = (n, pts) => ({ date: `2026-10-${String(n).padStart(2, '0')}`, season: 2026, type: 'REG', gameId: `g${n}`, opp: 'NY', pts, reb: 5, ast: 8, tpm: 2, min: 34 });
    const logs = Array.from({ length: 6 }, (_, i) => game(i + 1, 30));
    const pf = { at: new Date().toISOString(), data: { players: [
      { id: 'p1', key: 'luka doncic', name: 'Luka Doncic', team: 'LAL', pos: 'PG', games: logs, props: [{ market: 'pts', line: 29.5, over: -110, under: -110 }], injury: 'Out', injuryDetail: 'calf', injuryFrom: 'report' },
      { id: 'p2', key: 'austin reaves', name: 'Austin Reaves', team: 'LAL', pos: 'SG', games: logs.map((g) => ({ ...g, pts: 20, ast: 5 })), props: [{ market: 'pts', line: 19.5, over: -110, under: -110 }] },
    ], defense: { teams: {}, ranks: {}, count: 0, league: {}, totals: { LAL: { for: { gp: 6, pts: 115, reb: 44, ast: 26, tpm: 13 } } }, leagueFor: { pts: 115, reb: 44, ast: 26, tpm: 13 } }, injuries: { rows: [{ id: 'p1', name: 'Luka Doncic', key: 'luka doncic', team: 'LAL', pos: 'PG', status: 'Out', detail: 'calf', raw: 'out', date: null }] } } };
    files.set('nba/2026-10-22/propfinder.json', JSON.stringify(pf));
    const before = await nba.boardFor(slate, { refresh: false });
    expect(before.games[0].out).toBe(1);
    // Luka's points handed over: the site's recipe as a factor on Reaves' rate (lib/picks/board.js CK.recipe.out), no lift.
    expect(before.games[0].sides.LAL.players.find((p) => p.key === 'austin reaves').ranges.pts.out).toBeGreaterThan(1);
    // Marked playing by hand: his rows come back, nothing is handed over, the card says who marked him.
    await nba.setOverride(slate, { team: 'LAL', key: 'luka doncic', status: 'Active', detail: 'set by hand', name: 'Luka Doncic' });
    expect((await nba.loadOverrides(slate)).players['LAL|luka doncic']).toMatchObject({ status: 'Active', detail: 'set by hand' });
    const after = await nba.boardFor(slate, { refresh: false });
    expect(after.games).not.toBe(before.games);
    expect(after.games[0].out).toBe(0);
    expect(after.games[0].sides.LAL.players.find((p) => p.key === 'luka doncic')).toMatchObject({ injury: 'Active', injuryFrom: 'override', out: false, health: 'In' });
    expect(after.games[0].sides.LAL.players.find((p) => p.key === 'austin reaves').ranges.pts.out).toBeNull();
    expect((await nba.shuffleFor(slate, 'pts')).players.find((p) => p.key === 'luka doncic')).toMatchObject({ health: 'In', injuryFrom: 'override' });
    const card = await nba.playerFor(slate, 'luka doncic');
    expect(card.player).toMatchObject({ injury: 'Active', injuryFrom: 'override', override: { status: 'Active' } });
    expect(card.teammates.map((t) => t.key)).toEqual(['austin reaves']);
    // Cleared: the report's word again. The same board object while nothing changes.
    await nba.setOverride(slate, { team: 'LAL', key: 'luka doncic', status: null });
    expect((await nba.boardFor(slate, { refresh: false })).games[0].out).toBe(1);
    const same = await nba.boardFor(slate, { refresh: false });
    expect((await nba.boardFor(slate, { refresh: false })).games).toBe(same.games);
  });
});

describe('a big file is stored gzipped', () => {
  test('writeJson with gzip stores gzip bytes and readJson reads them back as JSON', async () => {
    const value = { ok: true, data: { players: Array.from({ length: 200 }, (_, i) => ({ id: i, games: Array.from({ length: 20 }, (__, g) => ({ g, pts: g * 2 })) })) } };
    await nhlStore.writeJson('nfl/2026/8/propfinder.json', value, { gzip: true });
    const stored = files.get('nfl/2026/8/propfinder.json');
    expect(Buffer.isBuffer(stored)).toBe(true);
    expect([stored[0], stored[1]]).toEqual([0x1f, 0x8b]);
    expect(stored.length).toBeLessThan(JSON.stringify(value).length / 5);
    expect(await nhlStore.readJson('nfl/2026/8/propfinder.json')).toEqual(value);            // the copy cached on write
    expect(await nhlStore.readJson('nfl/2026/8/propfinder.json', { fresh: true })).toEqual(value);   // read back from the bytes
    await nhlStore.writeJson('nfl/2026/8/schedule.json', { games: [] });
    expect(typeof files.get('nfl/2026/8/schedule.json')).toBe('string');
    expect(await nhlStore.readJson('nfl/2026/8/schedule.json', { fresh: true })).toEqual({ games: [] });
  });
});
