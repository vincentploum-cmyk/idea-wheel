// Joins each slate's newest stored model run (the board's shots / goals / points reads) to the night's box-score rows and
// the B2B flag from the replay CSV. Output: one CSV row per graded skater-game.
//   node --import ./tools/audit/register.mjs tools/audit/b2b/nhl_runs.mjs [.nhl-data/b2b]   (after nhl_replay.mjs)
import fs from 'node:fs';
import { modelKey } from '../../../lib/nhl-data/model-key.js';
const BASE = process.argv[2] || '.nhl-data/b2b';
const CSV = `${BASE}/nhl/b2b.csv`; const DIR = `${BASE}/nhl/runs`; const OUT = `${BASE}/nhl/runs-b2b.csv`;
const lines = fs.readFileSync(CSV, 'utf8').trim().split('\n');
const head = lines[0].split(',');
const parse = (l) => { const out = []; let cur = ''; let q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
const box = {};
for (const l of lines.slice(1)) { const v = parse(l); const o = Object.fromEntries(head.map((k, i) => [k, v[i]])); box[`${o.date}|${modelKey(o.team, o.name)}`] = o; }
const index = JSON.parse(fs.readFileSync(`${DIR}/index.json`, 'utf8'));
const out = ['date,team,pos,line,venue,b2b,opp_b2b,sog,g,a,toi,lambdaS,lambdaG,lambdaP,p1p,p2p,p3s,p4s,p1g,pfPointsMode'];
let matched = 0; let total = 0;
for (const { date } of index) {
  const rows = JSON.parse(fs.readFileSync(`${DIR}/${date}.results.json`, 'utf8'));
  for (const r of Array.isArray(rows) ? rows : []) {
    total++;
    const b = box[`${date}|${modelKey(r.team, r.name)}`];
    if (!b) continue;
    matched++;
    const n = (v) => (v == null || !Number.isFinite(Number(v)) ? '' : Number(v));
    out.push([date, b.team, b.pos, b.line, b.venue, b.b2b, b.opp_b2b, b.sog, b.g, b.a, b.toi, n(r.lambdaS), n(r.lambdaG), n(r.lambdaP), n(r.p1p), n(r.p2p), n(r.p3s), n(r.p4s), n(r.p1g), r.pfPointsMode || ''].join(','));
  }
}
fs.writeFileSync(OUT, out.join('\n') + '\n');
console.log(`${index.length} slates, ${total} run rows, ${matched} joined to a box score`);
