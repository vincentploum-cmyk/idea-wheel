// The saves read on the second night, replayed (docs/audits/2026-12-20-b2b.md, "Shipped"): for every start this season the
// shots the team was expected to allow that morning (`shotsAgainst` on `teamShotBook` of the stored skater rows before
// the date, the slate's read), against the shots it allowed, the second nights apart. Prints shots and the read, the
// ratio on and off the second night, and the same with the SAVES_B2B lift in.
//
//   node --import ./tools/audit/register.mjs tools/audit/b2b/nhl_saves.mjs [.nhl-data/b2b]   (after pull.py)
import fs from 'node:fs';
import { teamShotBook, shotsAgainst, SAVES_B2B, goalieRowObj } from '../../../lib/nhl-data/goalies-pure.js';

const DIR = process.argv[2] || '.nhl-data/b2b';
const load = (p) => { const d = JSON.parse(fs.readFileSync(p, 'utf8')); return d.rows.map((r) => Object.fromEntries(d.fields.map((k, i) => [k, r[i]]))); };
const regular = (r) => Math.floor(Number(r.gameId) / 10000) % 100 === 2;
const rows = [...load(`${DIR}/nhl/rows-20252026.json`), ...load(`${DIR}/nhl/rows-20262027.json`)].filter(regular).sort((a, b) => (a.date < b.date ? -1 : 1));
const g = JSON.parse(fs.readFileSync(`${DIR}/nhl/goalie-rows.json`, 'utf8'));
const starts = g.rows.map((r) => (g.fields ? Object.fromEntries(g.fields.map((k, i) => [k, r[i]])) : goalieRowObj(r))).filter((r) => r.starter === 1 && regular(r));
const dates = {}; for (const r of rows) if (r.date >= '2026-09-01') (dates[r.team] ||= new Set()).add(r.date);
const dayBefore = (d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

let i = 0; const before = []; let book = null; let at = null;
const acc = { b2b: { n: 0, sa: 0, read: 0, lift: 0 }, rested: { n: 0, sa: 0, read: 0, lift: 0 } };
const halves = {};
for (const s of starts.sort((a, b) => (a.date < b.date ? -1 : 1))) {
  if (s.date < '2026-10-10') continue;   // the read needs a few games of this season
  if (at !== s.date) { while (i < rows.length && rows[i].date < s.date) before.push(rows[i++]); book = teamShotBook([...before], 2026); at = s.date; }
  const b2b = !!dates[s.team]?.has(dayBefore(s.date));
  const read = shotsAgainst(book, s.team, s.opp, s.venue).shots;
  const lift = shotsAgainst(book, s.team, s.opp, s.venue, { b2b }).shots;
  for (const k of [b2b ? 'b2b' : 'rested', `${s.date <= '2026-11-15' ? 'h1' : 'h2'}:${b2b ? 'b2b' : 'rested'}`]) {
    const a = (acc[k] ||= { n: 0, sa: 0, read: 0, lift: 0 });
    a.n++; a.sa += Number(s.sa) || 0; a.read += read; a.lift += lift;
  }
}
const f = (a) => `${a.n} starts, allowed ${(a.sa / a.n).toFixed(2)}, read ${(a.read / a.n).toFixed(2)} (${(a.sa / a.read).toFixed(3)}), with the lift ${(a.lift / a.n).toFixed(2)} (${(a.sa / a.lift).toFixed(3)})`;
console.log(`SAVES_B2B ${JSON.stringify(SAVES_B2B)}`);
for (const k of ['b2b', 'rested', 'h1:b2b', 'h1:rested', 'h2:b2b', 'h2:rested']) if (acc[k]) console.log(`${k.padEnd(10)} ${f(acc[k])}`);
const gap = (b, r) => (b.sa / b.read) / (r.sa / r.read);
console.log(`second night over rested, actual / read: ${gap(acc.b2b, acc.rested).toFixed(3)} (Oct 10 - Nov 15 ${gap(acc['h1:b2b'], acc['h1:rested']).toFixed(3)}, Nov 16 on ${gap(acc['h2:b2b'], acc['h2:rested']).toFixed(3)})`);
