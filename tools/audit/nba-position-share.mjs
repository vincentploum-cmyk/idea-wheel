#!/usr/bin/env node
// The position test's rows (docs/audits/2026-12-14-nba-position-share.md; Vincent, 2026-12-14: "store nightly positions
// then run the PG test"), off a copy of this season's stored nights (tools/audit/nba-night-fetch.sh): each night's
// positions built with the site's own `nightPositions` (lib/nba/night-positions.js, written beside the night as
// positions.json), the season's book as the card read it before (`positionBook` over every pull), and two files for
// tools/audit/nba_position_share.py:
//   <data>/pg.json    every player-game of the box scores: date, game, team, opp, key, the night's position and where it came
//                     from, the season book's, started, minutes, points, rebounds, assists
//   <data>/rows.json  every player the board projected (the site's /api/v1/picks/nba/<id>, cut to his ranges), joined to his
//                     box score, with the night's PropFinder table for his opponent: the cell at his spot (season, last ten),
//                     the league's at his spot, the opponent's total allowed (all positions, season and last ten), the league's
//
//   node --import ./tools/audit/register.mjs tools/audit/nba-position-share.mjs --data .nhl-data/audit/nba-nights
import fs from 'node:fs';
import path from 'node:path';
import { nightPositions } from '../../lib/nba/night-positions.js';
import { positionBook } from '../../lib/nba/vs-position.js';
import { normName } from '../../lib/nhl-data/model-key.js';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DATA = arg('--data', '.nhl-data/audit/nba-nights');
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const STATS = ['ast', 'reb', 'pts'];
const SPOT = { G: 'SG', F: 'SF' };

const dates = fs.readdirSync(DATA).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
const nights = [];
for (const date of dates) {
  const dir = path.join(DATA, date);
  const sched = read(path.join(dir, 'schedule.json'));
  const counted = (sched?.games || []).filter((g) => !g.preseason && (g.final || !(g.state === 'post' || /postpon|cancel/i.test(g.detail || ''))));
  const results = fs.existsSync(path.join(dir, 'results')) ? fs.readdirSync(path.join(dir, 'results')).map((f) => read(path.join(dir, 'results', f))).filter((r) => r?.final && counted.some((g) => String(g.id) === String(r.id))) : [];
  if (!results.length) continue;
  const pull = read(path.join(dir, 'pull.json'));
  const lineups = read(path.join(dir, 'lineups.json'));
  const firstTip = counted.map((g) => g.date || g.start || g.kickoff).filter(Boolean).sort()[0] || null;
  const night = nightPositions({ date, results, pull: pull ? { at: pull.at, data: { players: pull.players, depth: pull.depth } } : null, lineups: lineups?.teams ? lineups : null, at: new Date().toISOString() });
  if (night) fs.writeFileSync(path.join(dir, 'positions.json'), JSON.stringify(night));
  nights.push({ date, dir, results, pull, night, firstTip, games: counted.length, tips: Object.fromEntries(counted.map((g) => [String(g.id), g.date || null])) });
}
const book = positionBook(nights.map((n) => (n.pull ? { data: { players: n.pull.players, depth: n.pull.depth } } : null)).reverse());

const pg = [];
const rows = [];
let unmatched = 0;
for (const n of nights) {
  const box = new Map();
  for (const r of n.results) {
    for (const p of r.players || []) {
      if (p.played === false || !(Number(p.min) > 0)) continue;
      const key = normName(p.name);
      const opp = p.team === r.away ? r.home : r.away;
      const x = n.night?.players?.[key] || null;
      const b = book[key] || null;
      const row = { date: n.date, game: String(r.id), team: p.team, opp, key, name: p.name, espn: p.pos || null, night: x?.pos || null, nightFrom: x?.from || null, book: b?.pos || p.pos || null, bookFrom: b?.from || 'espn', starter: !!p.starter, min: Number(p.min) || 0, ast: p.ast ?? null, reb: p.reb ?? null, pts: p.pts ?? null };
      pg.push(row);
      box.set(`${p.team}|${key}`, row);
    }
  }
  const def = n.pull?.defense || null;
  const gdir = path.join(n.dir, 'games');
  for (const f of fs.existsSync(gdir) ? fs.readdirSync(gdir) : []) {
    const g = read(path.join(gdir, f));
    for (const side of Object.values(g?.sides || {})) {
      for (const p of side.players || []) {
        if (!p.ranges?.ast || p.out) continue;
        const b = box.get(`${side.team}|${p.key}`);
        if (!b) { unmatched++; continue; }
        const spot = SPOT[p.pos] || p.pos || null;
        const opp = side.opp;
        const cell = (tab, stat) => tab?.teams?.[opp]?.[spot]?.[stat] ?? null;
        const out = { date: n.date, game: String(g.id), team: side.team, opp, key: p.key, spot, night: b.night, nightFrom: b.nightFrom, book: b.book, starter: b.starter, min: b.min, depth: p.depth ?? null, slot: p.slot ?? null, pullAt: n.pull?.at || null, firstTip: n.firstTip, tip: n.tips[String(g.id)] || null };
        for (const stat of STATS) {
          const r = p.ranges[stat];
          if (!r) continue;
          out[stat] = b[stat];
          out[`${stat}_exp`] = r.exp; out[`${stat}_rate`] = r.rate; out[`${stat}_matchup`] = r.matchup; out[`${stat}_from`] = r.matchupFrom?.from || null; out[`${stat}_line`] = r.line;
          out[`${stat}_pos`] = cell(def, stat); out[`${stat}_posGp`] = def?.teams?.[opp]?.[spot]?.gp ?? null;
          out[`${stat}_posL10`] = cell(def?.l10, stat); out[`${stat}_posL10Gp`] = def?.l10?.teams?.[opp]?.[spot]?.gp ?? null;
          out[`${stat}_lgPos`] = def?.league?.[spot]?.[stat] ?? null;
          out[`${stat}_all`] = def?.totals?.[opp]?.against?.[stat] ?? null; out[`${stat}_allGp`] = def?.totals?.[opp]?.against?.gp ?? null;
          out[`${stat}_allL10`] = def?.totals?.[opp]?.l10?.against?.[stat] ?? null;
          out[`${stat}_lgAll`] = def?.leagueFor?.[stat] ?? null;
        }
        out.tpa_all = def?.totals?.[opp]?.against?.tpa ?? null; out.tpa_lgAll = def?.leagueFor?.tpa ?? null;
        rows.push(out);
      }
    }
  }
}
fs.writeFileSync(path.join(DATA, 'pg.json'), JSON.stringify(pg));
fs.writeFileSync(path.join(DATA, 'rows.json'), JSON.stringify(rows));
const from = {}; for (const r of pg) from[r.nightFrom || 'none'] = (from[r.nightFrom || 'none'] || 0) + 1;
console.log(JSON.stringify({ nights: nights.length, withPositions: nights.filter((n) => n.night).length, playerGames: pg.length, nightFrom: from, boardRows: rows.length, unmatched }));
