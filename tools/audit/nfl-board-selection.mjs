// The NFL board's shown plays against what landed, and what the site's own calibration (lib/picks/calibration.js: the
// stated-only fit and the book anchor, the NBA's since 2026-11-20) would have printed instead, walk-forward: each week
// through the fits learned on the weeks before it. Input: a directory of the scorecard's weeks, one file a week,
//   curl "https://ideareels.io/api/nfl/scorecard?season=2026&from=<w>&to=<w>&rows=1" > <dir>/w<w>.json
// Usage: node --import ./tools/audit/register.mjs tools/audit/nfl-board-selection.mjs <dir> [--min-weeks 3]
import fs from 'node:fs';
import path from 'node:path';
import { calibrationOf, playChance, playKey, fitAnchor } from '../../lib/picks/calibration.js';
import { impliedProb } from '../../lib/nfl/odds.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/audit/nfl-board-selection.mjs <dir of w<week>.json>'); process.exit(1); }
const argOf = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : dflt; };
const MIN_WEEKS = argOf('--min-weeks', 3);

const weeks = fs.readdirSync(dir).map((f) => f.match(/^w(\d+)\.json$/)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b);
const pad = (w) => `w${String(w).padStart(2, '0')}`;   // padded as the store's slate keys ("2026/w06"), so the weeks sort in order
const graded = [];
for (const w of weeks) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, `w${w}.json`), 'utf8'));
  const plays = (d.rows?.plays || []).map((x) => ({ ...x, week: w, implied: x.odds != null ? impliedProb(x.odds) : null }));
  if (plays.length) graded.push({ key: pad(w), week: w, plays, rungs: d.rows?.rungs || [] });
}

const GROUP = (m) => (/_td$/.test(m) || m === 'two_td' ? 'touchdowns' : /^(h1|h2|q1)_/.test(m) ? 'periods' : /^def_|^kick|^fg_|^xp_/.test(m) ? 'defense / kicking' : 'yards / volume');
const score = (list, f) => {
  const ok = list.filter((x) => f(x) != null);
  if (!ok.length) return null;
  const n = ok.length; const said = ok.reduce((s, x) => s + f(x), 0) / n; const hit = ok.reduce((s, x) => s + x.hit, 0) / n;
  return { n, said, hit, brier: ok.reduce((s, x) => s + (f(x) - x.hit) ** 2, 0) / n };
};
const pct = (v) => (v == null ? '  -  ' : `${(v * 100).toFixed(1)}%`);
const line = (label, s) => (s ? `${label.padEnd(34)} n ${String(s.n).padStart(5)}  said ${pct(s.said)}  landed ${pct(s.hit)}  Brier ${s.brier.toFixed(4)}` : `${label.padEnd(34)} -`);
const payout = (odds) => (odds > 0 ? odds / 100 : 100 / -odds);
const roi = (list) => (list.length ? list.reduce((s, x) => s + (x.hit ? payout(x.odds) : -1), 0) / list.length : null);

// Walk forward: week W through the calibration of the weeks before it.
const test = [];
const fitsBy = {}; const pooledBy = {};
const lg = (v) => Math.log(v / (1 - v)); const sg = (z) => 1 / (1 + Math.exp(-z));
const pooledOf = (pool, x) => { const f = pool[GROUP(x.market)]; return f && x.implied > 0 && x.implied < 1 && x.p > 0 && x.p < 1 ? sg(f.a + f.wBook * lg(x.implied) + f.wModel * (lg(x.p) - lg(x.implied))) : null; };
for (let i = MIN_WEEKS; i < graded.length; i++) {
  const cal = calibrationOf(graded.slice(0, i));
  // The same anchor fitted on a whole group's priced plays (a market's few hundred a week are thin), no held-out gate.
  const pool = {};
  for (const g of graded.slice(0, i)) for (const x of g.plays) if (x.implied > 0 && x.implied < 0.8) (pool[GROUP(x.market)] ||= []).push([x.p, x.implied, x.hit]);
  for (const k of Object.keys(pool)) pool[k] = fitAnchor(pool[k]);
  pooledBy[graded[i].week] = pool;
  fitsBy[graded[i].week] = cal;
  for (const x of graded[i].plays) {
    const key = playKey(x.market, x.side);
    const stated = cal.reads.plays[key]; const anchor = cal.reads.anchor.plays[key];
    test.push({ ...x, group: GROUP(x.market), pooled: pooledOf(pool, x), printed: playChance(cal, x.market, x.side, x.p, x.implied), via: anchor?.use && x.implied > 0 && x.implied < 1 ? 'anchor' : stated?.use ? 'calibrated' : 'stated' });
  }
}
const testWeeks = graded.slice(MIN_WEEKS).map((g) => g.week);
console.log(`Weeks ${weeks.join(', ')}; ${graded.reduce((s, g) => s + g.plays.length, 0)} plays. Walk-forward on weeks ${testWeeks.join(', ')} (${test.length} plays).\n`);

const views = [['As stated', (x) => x.p], ['The price (vigged)', (x) => x.implied], ['Printed (site calibration)', (x) => x.printed], ['Anchor pooled by group', (x) => x.pooled]];
const blocks = [['Every play', test], ['Shown on the board', test.filter((x) => x.onBoard)], ...['yards / volume', 'touchdowns', 'periods', 'defense / kicking'].map((g) => [`Board: ${g}`, test.filter((x) => x.onBoard && x.group === g)])];
for (const [name, list] of blocks) { console.log(name); for (const [label, f] of views) console.log('  ' + line(label, score(list, f))); }

console.log('\nShown on the board, by the stated chance');
for (const [lo, hi] of [[0, 0.2], [0.2, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 1.01]]) {
  const list = test.filter((x) => x.onBoard && x.p >= lo && x.p < hi);
  const s = score(list, (x) => x.p); const q = score(list, (x) => x.printed); const b = score(list, (x) => x.implied);
  if (s) console.log(`  ${`${Math.round(lo * 100)}–${Math.round(Math.min(hi, 1) * 100)}%`.padEnd(8)} n ${String(s.n).padStart(4)}  stated ${pct(s.said)}  price ${pct(b?.said)}  printed ${pct(q?.said)}  landed ${pct(s.hit)}`);
}

console.log('\nEvery play, by the printed chance');
for (const [lo, hi] of [[0, 0.2], [0.2, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 1.01]]) {
  const list = test.filter((x) => x.printed != null && x.printed >= lo && x.printed < hi);
  const s = score(list, (x) => x.printed);
  if (s) console.log(`  ${`${Math.round(lo * 100)}–${Math.round(Math.min(hi, 1) * 100)}%`.padEnd(8)} n ${String(s.n).padStart(5)}  printed ${pct(s.said)}  landed ${pct(s.hit)}`);
}

console.log('\nHow each test play was printed');
for (const via of ['anchor', 'calibrated', 'stated']) { const list = test.filter((x) => x.via === via); console.log('  ' + line(via, score(list, (x) => x.printed)) + `  (stated ${score(list, (x) => x.p)?.brier.toFixed(4) ?? '-'})`); }

console.log('\nEdges over the price (chance − implied), priced plays, flat one-unit stakes');
for (const [label, f] of [['stated', (x) => x.p], ['printed', (x) => x.printed]]) {
  for (const min of [0, 0.03, 0.08]) {
    const list = test.filter((x) => x.odds != null && x.implied != null && f(x) != null && f(x) - x.implied > min);
    const s = score(list, f);
    console.log(`  ${label.padEnd(8)} edge > ${String(min).padEnd(4)} ${s ? `n ${String(s.n).padStart(5)}  said ${pct(s.said)}  landed ${pct(s.hit)}  ROI ${(roi(list) * 100).toFixed(1)}%` : '-'}`);
  }
}

console.log('\nBy half of the test weeks (board plays): stated → printed Brier');
const mid = testWeeks[Math.floor(testWeeks.length / 2)];
for (const [label, keep] of [[`weeks < ${mid}`, (x) => x.week < mid], [`weeks ≥ ${mid}`, (x) => x.week >= mid]]) {
  const list = test.filter((x) => x.onBoard && keep(x)); const a = score(list, (x) => x.p); const b = score(list, (x) => x.printed); const c = score(list, (x) => x.implied);
  const e = score(list, (x) => x.pooled);
  if (a) console.log(`  ${label.padEnd(12)} n ${a.n}  stated ${a.brier.toFixed(4)} (said ${pct(a.said)})  price ${c.brier.toFixed(4)}  printed ${b.brier.toFixed(4)} (said ${pct(b.said)})  pooled ${e.brier.toFixed(4)} (said ${pct(e.said)})  landed ${pct(a.hit)}`);
}
console.log('\nBy week (board plays)');
for (const w of testWeeks) { const list = test.filter((x) => x.onBoard && x.week === w); const a = score(list, (x) => x.p); const b = score(list, (x) => x.printed); if (a) console.log(`  week ${String(w).padStart(2)}  n ${String(a.n).padStart(4)}  stated ${pct(a.said)}  printed ${pct(b.said)}  landed ${pct(a.hit)}  Brier ${a.brier.toFixed(4)} → ${b.brier.toFixed(4)}`); }

console.log('\nThe pooled anchor per test week (fitted on the weeks before): a, wModel');
for (const w of testWeeks) console.log(`  week ${w}: ` + Object.entries(pooledBy[w]).map(([k, f]) => (f ? `${k} a ${f.a} w ${f.wModel} (n ${f.n})` : `${k} -`)).join(' · '));
console.log('\nShown on the board, by the pooled anchor\'s chance');
for (const [lo, hi] of [[0, 0.2], [0.2, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 1.01]]) { const s = score(test.filter((x) => x.onBoard && x.pooled != null && x.pooled >= lo && x.pooled < hi), (x) => x.pooled); if (s) console.log(`  ${`${Math.round(lo * 100)}–${Math.round(Math.min(hi, 1) * 100)}%`.padEnd(8)} n ${String(s.n).padStart(4)}  said ${pct(s.said)}  landed ${pct(s.hit)}`); }
{ const list = test.filter((x) => x.odds != null && x.pooled != null && x.pooled - x.implied > 0); console.log(`  pooled edge > 0: n ${list.length}${list.length ? `  landed ${pct(list.reduce((s, x) => s + x.hit, 0) / list.length)}  ROI ${(roi(list) * 100).toFixed(1)}%` : ''}`); }

// The last fit's anchors: what the model's read is worth beside the price, per market.
const last = calibrationOf(graded);
console.log(`\nThe anchor on every week (${last.nights} weeks): the model's weight beside the price (wModel 0 = the price alone)`);
for (const [k, f] of Object.entries(last.reads.anchor.plays)) console.log(`  ${k.padEnd(18)} n ${String(f.n).padStart(5)}  a ${String(f.a).padStart(7)}  wModel ${String(f.wModel).padStart(6)}  use ${f.use}${f.check ? `  check ${f.check.stated} → ${f.check.anchored}` : ''}`);
