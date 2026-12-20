// Does the opponent's rank at a skater's line slot ("most to the C3 (0.38 a game, #1 at that slot)" in the rink head) say
// anything about his night? Replays this season night by night on the site's stored rows (data/rows/2026-27, pulled by
// tools/audit/b2b/pull.py): the slot table as the slate built it that morning (`defenseBySlot` + `slotBoard`, this
// season's games before the date, both venues, a cell from 3 skater-games, rank 1 = gives the most), the position table
// beside it (`positionAllowed`, what the board's λ reads), the rink head's verdict (`teamAllowsBook`, last 15), and three
// reads of the skater: his own rate alone (no opponent: `project` without oppPos / oppTeam), the study read with the
// opponent in it, and the board's saved run (the newest run per slate, joined by `modelKey`). One CSV row a skater-game.
//
//   node --import ./tools/audit/register.mjs tools/audit/slot-rank/nhl_slot_rank.mjs [.nhl-data/b2b]
import fs from 'node:fs';
import { blendRates, project, positionAllowed, shotsAllowed, isBackToBack, seasonYearOf } from '../../../lib/nhl-data/picks-pure.js';
import { defenseBySlot } from '../../../lib/nhl-data/defense.js';
import { slotBoard, teamAllowsBook, ALLOWS_LAST_N } from '../../../lib/nhl-data/defense-board.js';
import { modelKey } from '../../../lib/nhl-data/model-key.js';

const DIR = process.argv[2] || '.nhl-data/b2b';
const OUT = `${DIR}/nhl/slot-rank.csv`;
const load = (p) => { const d = JSON.parse(fs.readFileSync(p, 'utf8')); return d.rows.map((r) => Object.fromEntries(d.fields.map((k, i) => [k, r[i]]))); };
const gameType = (id) => Math.floor(Number(id) / 10000) % 100;
const POS = ['C', 'LW', 'RW', 'D'];
const prevRows = load(`${DIR}/nhl/rows-20252026.json`).filter((r) => gameType(r.gameId) === 2);
const curRows = load(`${DIR}/nhl/rows-20262027.json`).filter((r) => gameType(r.gameId) === 2);
const season = seasonYearOf(curRows[0].date);
const rows = [...prevRows, ...curRows].filter((r) => r.playerId != null && POS.includes(r.pos)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

// The board's saved run per slate (what the page showed): λ shots, λ goals, 1+ point, keyed by date | modelKey(team, name).
const run = {};
const index = JSON.parse(fs.readFileSync(`${DIR}/nhl/runs/index.json`, 'utf8'));
for (const { date } of index) {
  const res = JSON.parse(fs.readFileSync(`${DIR}/nhl/runs/${date}.results.json`, 'utf8'));
  for (const r of Array.isArray(res) ? res : []) run[`${date}|${modelKey(r.team, r.name)}`] = r;
}

const cur = {}; const prev = {}; const cR = []; const pR = []; const lastGame = {};
let i = 0;
const absorb = (date) => {
  while (i < rows.length && rows[i].date < date) {
    const r = rows[i]; i += 1;
    const thisSeason = seasonYearOf(r.date) === season;
    ((thisSeason ? cur : prev)[r.playerId] ||= []).push(r);
    (thisSeason ? cR : pR).push(r);
    if (thisSeason && r.team && (!lastGame[r.team] || r.date > lastGame[r.team])) lastGame[r.team] = r.date;
  }
};
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? '' : Number(v));
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const cellCols = (m) => [`${m}_val`, `${m}_n`, `${m}_rank`, `${m}_of`, `${m}_ratio`, `${m}_most`, `${m}_next`, `${m}_softest`, `${m}_lg`];
const out = [['date', 'gameId', 'playerId', 'name', 'team', 'opp', 'venue', 'pos', 'line', 'slot', 'toi', 'sog', 'g', 'a', 'b2b', 'n',
  'lamS_own', 'lamG_own', 'lamS', 'lamG', 'run_lamS', 'run_lamG', 'run_p1p', 'opp_gp',
  ...cellCols('slotS'), ...cellCols('slotG'), 'posS_ratio', 'posS_rank', 'posG_ratio', 'posG_rank', 'pos_games', 'teamS_rank', 'teamG_rank', 'team_of'].join(',')];
const dates = [...new Set(curRows.map((r) => r.date))].sort();
let joined = 0;
for (const date of dates) {
  absorb(date);
  const before = cR.slice();   // this season's rows before the date: what the slate read that morning
  const slots = defenseBySlot(before, { season });
  const boards = { S: slotBoard(slots, { metric: 'sog' }), G: slotBoard(slots, { metric: 'g' }) };
  const byAbbr = { S: Object.fromEntries(boards.S.teams.map((t) => [t.abbr, t])), G: Object.fromEntries(boards.G.teams.map((t) => [t.abbr, t])) };
  const table = positionAllowed(cR, pR);
  const teams = shotsAllowed(cR);
  const allows = teamAllowsBook(before, season, { lastN: ALLOWS_LAST_N });
  // League mean per position for the position cell's ratio, over the teams with a cell this season.
  const lgPos = {};
  for (const pos of POS) {
    const list = Object.values(table.teams).map((t) => t[pos]).filter((c) => c && !c.held);
    lgPos[pos] = list.length ? { sog: list.reduce((s, c) => s + c.sog, 0) / list.length, g: list.reduce((s, c) => s + c.g, 0) / list.length } : null;
  }
  for (const s of curRows) {
    if (s.date !== date || !POS.includes(s.pos)) continue;
    const slot = s.line ? `${s.pos}${s.line}` : '';
    const rates = blendRates(cur[s.playerId] || [], prev[s.playerId] || []);
    let own = null; let full = null;
    if (rates) {
      const t = teams.teams[s.opp];
      const b2b = isBackToBack(lastGame, s.team, date);
      const opts = { home: s.venue === 'H', pos: s.pos, line: s.line ?? null, pp1: false, shotLane: false, b2b };
      own = project(rates, { ...opts, oppPos: null, oppTeam: null });
      full = project(rates, { ...opts, oppPos: table.read(s.opp, s.pos), oppTeam: t ? { sog: t.sog, games: t.games, league: teams.league, iscf15: t.iscf15 ?? null, iscf15League: teams.iscf15League ?? null, iscfRanks: t.iscfRanks ?? null, goalsRecent: t.goalsRecent ?? null } : null });
    }
    const cell = (m) => {
      const t = byAbbr[m][s.opp]; const c = slot && t ? t.cells[slot] : null;
      if (!c) return ['', '', '', '', '', '', '', '', boards[m].league[slot] ?? ''];
      return [c.value, c.n, c.rank, c.of, c.ratio, t.most?.slot === slot ? 1 : 0, t.next?.slot === slot ? 1 : 0, t.softest?.slot === slot ? 1 : 0, boards[m].league[slot] ?? ''];
    };
    const pc = table.read(s.opp, s.pos);
    const live = pc && !pc.held;
    const m = run[`${date}|${modelKey(s.team, s.name)}`] || null;
    if (m) joined++;
    const tr = allows.teams[s.opp];
    out.push([date, s.gameId, s.playerId, q(s.name), s.team, s.opp, s.venue, s.pos, s.line ?? '', slot, s.toi, s.sog, s.g, s.a, isBackToBack(lastGame, s.team, date) ? 1 : 0, rates?.n ?? '',
      own?.lamS ?? '', own?.lamG ?? '', full?.lamS ?? '', full?.lamG ?? '', num(m?.lambdaS), num(m?.lambdaG), num(m?.p1p), byAbbr.S[s.opp]?.gp ?? 0,
      ...cell('S'), ...cell('G'),
      live && lgPos[s.pos] ? +(pc.sog / lgPos[s.pos].sog).toFixed(4) : '', live ? pc.rankSog : '', live && lgPos[s.pos] ? +(pc.g / lgPos[s.pos].g).toFixed(4) : '', live ? pc.rankG : '', pc?.games ?? '',
      tr?.rank?.sog ?? '', tr?.rank?.g ?? '', tr?.of ?? ''].join(','));
  }
}
fs.writeFileSync(OUT, out.join('\n') + '\n');
console.log(`${dates.length} nights, ${out.length - 1} skater-games, ${joined} joined to the board's run -> ${OUT}`);
