// The board's plain-rate read replayed leak-free over 2026-27 on the site's stored rows (data/rows/*.json), the way
// lib/nhl-data/scorecard.js `studyRead` does it, once with the shipped back-to-back term and once without, so each
// skater-game carries: who he is, whether his team / the opponent played the night before, what he did, and the read.
//
//   node --import ./tools/audit/register.mjs tools/audit/b2b/nhl_replay.mjs [.nhl-data/b2b]   (after pull.py)
import fs from 'node:fs';
import { blendRates, project, positionAllowed, shotsAllowed, isBackToBack, seasonYearOf } from '../../../lib/nhl-data/picks-pure.js';

const DIR = process.argv[2] || '.nhl-data/b2b';
const PREV = `${DIR}/nhl/rows-20252026.json`; const CUR = `${DIR}/nhl/rows-20262027.json`; const OUT = `${DIR}/nhl/b2b.csv`;
const load = (p) => { const d = JSON.parse(fs.readFileSync(p, 'utf8')); return d.rows.map((r) => Object.fromEntries(d.fields.map((k, i) => [k, r[i]]))); };
const gameType = (id) => Math.floor(Number(id) / 10000) % 100;   // 2026020001 -> 2 (regular), 3 playoffs, 1 preseason
const STUDY_POS = ['C', 'LW', 'RW', 'D'];
const prevRows = load(PREV).filter((r) => gameType(r.gameId) === 2);   // last season's regular season only (rowsBefore)
const curAll = load(CUR);
const curRows = curAll.filter((r) => gameType(r.gameId) === 2);
const season = seasonYearOf(curRows[0].date);
const rows = [...prevRows, ...curRows].filter((r) => r.playerId != null && STUDY_POS.includes(r.pos)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

// Every team's game dates this season (all positions, so a team's night is never missed), for the B2B truth.
const teamDates = {};
for (const r of curAll.filter((x) => gameType(x.gameId) === 2)) (teamDates[r.team] ||= new Set()).add(r.date);
const dayBefore = (d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
const daysBack = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
const gamesInLast = (team, d, n) => { let k = 0; for (let i = 1; i <= n; i++) if (teamDates[team]?.has(daysBack(d, i))) k++; return k; };
const restOf = (team, d) => { for (let i = 1; i <= 30; i++) if (teamDates[team]?.has(daysBack(d, i))) return i - 1; return null; };

const cur = {}; const prev = {}; const cR = []; const pR = []; const lastGame = {};
let i = 0; let table = null; let teams = null;
const absorb = (date) => {
  while (i < rows.length && rows[i].date < date) {
    const r = rows[i]; i += 1;
    const thisSeason = seasonYearOf(r.date) === season;
    ((thisSeason ? cur : prev)[r.playerId] ||= []).push(r);
    (thisSeason ? cR : pR).push(r);
    if (thisSeason && r.team && (!lastGame[r.team] || r.date > lastGame[r.team])) lastGame[r.team] = r.date;
    table = null; teams = null;
  }
};

const out = ['date,gameId,playerId,name,team,opp,venue,pos,line,toi,sog,icf,g,a,hits,blk,ppSog,b2b,b2b_model,opp_b2b,rest,opp_rest,g3in4,n,cur_sog,lamS,lamG,lamS0,lamG0'];
const dates = [...new Set(curRows.map((r) => r.date))].sort();
let noRead = 0; let mismatch = 0;
for (const date of dates) {
  absorb(date);
  if (!table) table = positionAllowed(cR, pR);
  if (!teams) teams = shotsAllowed(cR);
  for (const s of curRows.filter((r) => r.date === date && STUDY_POS.includes(r.pos))) {
    const b2b = teamDates[s.team]?.has(dayBefore(date)) ? 1 : 0;
    const b2bModel = isBackToBack(lastGame, s.team, date) ? 1 : 0;
    if (b2b !== b2bModel) mismatch++;
    const oppB2b = teamDates[s.opp]?.has(dayBefore(date)) ? 1 : 0;
    const rates = blendRates(cur[s.playerId] || [], prev[s.playerId] || []);
    let lamS = '', lamG = '', lamS0 = '', lamG0 = '', n = '', curSog = '';
    if (rates) {
      const t = teams.teams[s.opp];
      const opts = { home: s.venue === 'H', oppPos: table.read(s.opp, s.pos), pos: s.pos, line: s.line ?? null, pp1: false, oppTeam: t ? { sog: t.sog, games: t.games, league: teams.league, iscf15: t.iscf15 ?? null, iscf15League: teams.iscf15League ?? null, iscfRanks: t.iscfRanks ?? null, goalsRecent: t.goalsRecent ?? null } : null, shotLane: false };
      const p1 = project(rates, { ...opts, b2b: b2bModel === 1 });
      const p0 = project(rates, { ...opts, b2b: false });
      lamS = p1.lamS; lamG = p1.lamG; lamS0 = p0.lamS; lamG0 = p0.lamG; n = rates.n ?? ''; curSog = rates.curSog ?? '';
    } else noRead++;
    const q = (v) => (v == null ? '' : String(v).includes(',') ? `"${v}"` : v);
    out.push([date, s.gameId, s.playerId, q(s.name), s.team, s.opp, s.venue, s.pos, s.line ?? '', s.toi, s.sog, s.icf, s.g, s.a, s.hits, s.blk, s.ppSog ?? '', b2b, b2bModel, oppB2b, restOf(s.team, date) ?? '', restOf(s.opp, date) ?? '', gamesInLast(s.team, date, 3) >= 2 ? 1 : 0, n, curSog, lamS, lamG, lamS0, lamG0].join(','));
  }
}
fs.writeFileSync(OUT, out.join('\n') + '\n');
console.log(`season ${season}: ${out.length - 1} skater-games, ${dates.length} dates, ${noRead} without a read, ${mismatch} B2B flags where the model's lastGame disagrees with the schedule`);
