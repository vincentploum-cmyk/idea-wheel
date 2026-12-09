// The daily accuracy check (Vincent, 2026-12-09: "These are things you should see earlier and suggest to me. Goal is to
// improve our accuracy"). The board's own read (the study read the scorecard rebuilds leak-free for every graded game,
// `row.study`) graded by group over the trailing three weeks: the line, forward or defenseman, home or away, how big
// the read was, this season's shots against last season's, his last five against the read, the opponent and his own
// team. A group is flagged when it holds enough games, is off by more than 5% and the gap is more than 2.5 standard
// errors (3 for a team): the Stankoven kind of miss (skaters shooting 25%+ above last season read 7% low over 779 games) shows up
// here weeks before a big night makes it obvious. Grading only: no number on the board moves with it.
import { tailAtLeast, SHOTS_NB_SIZE } from './picks-pure';

// Some 400 group-by-market checks run each day: at two standard errors ~18 would flag by chance alone (27 did on Nov 17 -
// Dec 7), so a flag needs 2.5 (3 for the 64 team groups) and a tail with at least 20 expected landings (a 2+ goal cell
// expecting 4 is noise). Run on Nov 17 - Dec 7 on the read before 2026-12-09 it flagged the Stankoven kind of miss.
export const ACCURACY = { days: 21, minN: 300, minTeamN: 150, tol: 0.05, z: 2.5, teamZ: 3, minExpected: 20 };

// [key, label, stat, height | null (the mean)]
export const ACCURACY_MARKETS = [
  ['sog', 'Shots a game', 'sog', null],
  ['s3', '3+ SOG', 'sog', 3],
  ['s4', '4+ SOG', 'sog', 4],
  ['s5', '5+ SOG', 'sog', 5],
  ['g', 'Goals a game', 'g', null],
  ['g1', '1+ goal', 'g', 1],
  ['g2', '2+ goals', 'g', 2],
];

const band = (v, cuts) => { for (const [lo, hi, label] of cuts) if (v >= lo && v < hi) return label; return null; };
const LAM_BANDS = [[0, 1.2, 'under 1.2'], [1.2, 1.8, '1.2–1.8'], [1.8, 2.5, '1.8–2.5'], [2.5, 99, '2.5 and up']];
const GAP_BANDS = [[0.25, 99, '25%+ above last season'], [0.1, 0.25, '10–25% above'], [-0.1, 0.1, 'within 10%'], [-99, -0.1, '10%+ below last season']];
const FORM_BANDS = [[0.4, 99, 'last 5 above the read by 0.4+'], [-0.4, 0.4, 'last 5 near the read'], [-99, -0.4, 'last 5 below the read by 0.4+']];

// [key, label, the group a row falls in (or null), the games a group needs]
export const ACCURACY_GROUPS = [
  ['slot', 'Line', (r) => (r.pos && r.line ? `${r.pos === 'D' ? 'D' : 'F'}${r.line}` : null), ACCURACY.minN],
  ['pos', 'Forward or defenseman', (r) => (r.pos ? (r.pos === 'D' ? 'D' : 'F') : null), ACCURACY.minN],
  ['venue', 'Home or away', (r) => (r.venue === 'H' ? 'home' : r.venue === 'A' ? 'away' : null), ACCURACY.minN],
  ['level', 'Size of the shots read', (r) => band(r.study.lamS, LAM_BANDS), ACCURACY.minN],
  ['season', 'This season against last season (shots)', (r) => (r.study.base > 0 && r.study.cur != null ? band(r.study.cur / r.study.base - 1, GAP_BANDS) : null), ACCURACY.minN],
  ['form', 'His last five against the read (shots)', (r) => (r.own?.own5 ? band(r.own.own5.sog - r.study.lamS, FORM_BANDS) : null), ACCURACY.minN],
  ['opp', 'Opponent', (r) => r.opp || null, ACCURACY.minTeamN],
  ['team', 'His team', (r) => r.team || null, ACCURACY.minTeamN],
];

const lamOf = (r, stat) => (stat === 'sog' ? r.study?.lamS : r.study?.lamG);
const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);

/** One market over rows: expected, actual, actual / expected and the gap in standard errors. */
export function accuracyCell(rows, [, , stat, height]) {
  let exp = 0; let act = 0; let varSum = 0; let n = 0;
  for (const r of rows) {
    const lam = lamOf(r, stat);
    if (!(lam > 0)) continue;
    const y = Number(r.actual?.[stat]) || 0;
    n += 1;
    if (height == null) {
      exp += lam; act += y; varSum += stat === 'sog' ? lam + (lam * lam) / SHOTS_NB_SIZE : lam;
    } else {
      const p = tailAtLeast(stat, lam, height);
      exp += p; act += y >= height ? 1 : 0; varSum += p * (1 - p);
    }
  }
  if (!n || !(exp > 0)) return { n, expected: null, actual: null, ratio: null, z: null };
  return {
    n,
    expected: height == null ? r3(exp / n) : r3(exp),
    actual: height == null ? r3(act / n) : act,
    ratio: r3(act / exp),
    z: varSum > 0 ? Math.round(((act - exp) / Math.sqrt(varSum)) * 10) / 10 : null,
  };
}

const flagText = (g, group, m, c) => {
  const dir = c.ratio > 1 ? 'more' : 'fewer';
  const what = m[3] == null ? `${m[1].toLowerCase()}: read ${c.expected}, took ${c.actual}` : `${m[1]}: ${Math.round(c.expected)} expected, ${c.actual} landed`;
  return `${g[1]} · ${group}: ${Math.abs(Math.round((c.ratio - 1) * 100))}% ${dir} than the read (${what}; ${c.n} games, ${Math.abs(c.z)} standard errors)`;
};

/**
 * The trailing window's grade by group: { from, to, days, n, overall, groups: [{ key, label, rows: [{ group, cells }] }],
 * flags: [{ group: key, value, market, ratio, z, n, text }] } — flags most standard errors first. Rows without the
 * study's read are left out. `to` defaults to the last graded date.
 */
export function accuracyReport(rows, { to = null, days = ACCURACY.days } = {}) {
  const graded = (rows || []).filter((r) => r?.study && r.study.lamS > 0 && r.actual);
  const last = to || graded.reduce((m, r) => (r.date > m ? r.date : m), '');
  if (!last) return null;
  const start = new Date(`${last}T12:00:00Z`); start.setUTCDate(start.getUTCDate() - days + 1);
  const from = start.toISOString().slice(0, 10);
  const win = graded.filter((r) => r.date >= from && r.date <= last);
  const cells = (list) => Object.fromEntries(ACCURACY_MARKETS.map((m) => [m[0], accuracyCell(list, m)]));
  const groups = []; const flags = [];
  for (const g of ACCURACY_GROUPS) {
    const by = {};
    for (const r of win) { const k = g[2](r); if (k != null) (by[k] ||= []).push(r); }
    const out = [];
    for (const [k, list] of Object.entries(by)) {
      if (list.length < g[3]) continue;
      const c = cells(list);
      out.push({ group: k, n: list.length, cells: c });
      for (const m of ACCURACY_MARKETS) {
        const x = c[m[0]];
        if (x.ratio == null || x.z == null) continue;
        const zBar = g[3] === ACCURACY.minTeamN ? ACCURACY.teamZ : ACCURACY.z;
        const enough = m[3] == null || x.expected >= ACCURACY.minExpected;
        if (enough && Math.abs(x.ratio - 1) > ACCURACY.tol && Math.abs(x.z) >= zBar) flags.push({ group: g[0], value: k, market: m[0], ratio: x.ratio, z: x.z, n: x.n, text: flagText(g, k, m, x) });
      }
    }
    out.sort((a, b) => String(a.group).localeCompare(String(b.group), 'en', { numeric: true }));
    groups.push({ key: g[0], label: g[1], rows: out });
  }
  flags.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  return { from, to: last, days, n: win.length, overall: cells(win), groups, flags, markets: ACCURACY_MARKETS.map(([k, l]) => ({ key: k, label: l })) };
}
