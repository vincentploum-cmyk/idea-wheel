import fs from 'fs';
import { boardTail } from '../../lib/nba/big.js';
import { countTail } from '../../lib/picks/projection.js';
import { COCKTAIL } from '../../lib/nba/picks.js';
const ADD = { pts: 10, reb: 6, ast: 6, tpm: 4 }; const MIN = { pts: 6, reb: 2.5, ast: 1.5, tpm: 0.8 };
const CT = new Set(Array.isArray(COCKTAIL.countTail) ? COCKTAIL.countTail : Object.keys(COCKTAIL.countTail || {}));
console.log('count tails', [...CT]);
function load(f) {
  const L = fs.readFileSync(f, 'utf8').split('\n'); const H = L[0].split(','); const ix = (k) => H.indexOf(k);
  const out = [];
  for (const l of L.slice(1)) { if (!l) continue; const c = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''));
    const m = c[ix('market')]; if (!ADD[m]) continue; const exp = +c[ix('exp')], sd = +c[ix('sd')], act = +c[ix('actual')], am = +c[ix('actualMin')], mt = +c[ix('minTonight')];
    if (!(am > 0) || !(sd > 0) || exp < MIN[m] || !(mt >= 12)) continue;
    const mark = Math.ceil(exp + ADD[m] - 1e-9); const raw = CT.has(m) ? countTail(mark - 0.5, exp, sd) : boardTail(exp, sd, mark);
    if (raw == null) continue; out.push({ m, slate: c[ix('slate')], raw: Math.min(1 - 1e-4, Math.max(1e-4, raw)), y: act >= mark ? 1 : 0 }); }
  return out;
}
const A = load('.nhl-data/audit/out25/nba-2026-04-12-nogo-rows.csv'), B = load('.nhl-data/audit/out/nba-2026-12-05-nogo-rows.csv');
const lg = (q) => Math.log(q / (1 - q)), sg = (z) => 1 / (1 + Math.exp(-z));
for (const m of Object.keys(ADD)) {
  const a = A.filter((r) => r.m === m); let pa = -1, pb = 1;
  for (let it = 0; it < 4000; it++) { let ga = 0, gb = 0; for (const r of a) { const e = sg(pa + pb * lg(r.raw)) - r.y; ga += e; gb += e * lg(r.raw); } pa -= 0.5 * ga / a.length; pb -= 0.05 * gb / a.length; }
  const rep = (X, nm) => { const x = X.filter((r) => r.m === m).map((r) => ({ ...r, p: sg(pa + pb * lg(r.raw)) })); const by = {}; for (const r of x) (by[r.slate] ||= []).push(r);
    let n = 0, h = 0, ps = 0; for (const d of Object.values(by)) for (const r of d.sort((u, v) => v.p - u.p).slice(0, 10)) { n++; h += r.y; ps += r.p; }
    const avg = (f) => x.reduce((s, r) => s + f(r), 0) / x.length;
    return `${nm}: n=${x.length} hit ${(100 * avg((r) => r.y)).toFixed(1)}% raw ${(100 * avg((r) => r.raw)).toFixed(1)}% fitted ${(100 * avg((r) => r.p)).toFixed(1)}% | top 10 a night: said ${(100 * ps / n).toFixed(1)}% hit ${(100 * h / n).toFixed(1)}%`; };
  console.log(m, `a ${pa.toFixed(4)} b ${pb.toFixed(4)}`, '|', rep(A, '2025-26'), '|', rep(B, '2026-27'));
}
