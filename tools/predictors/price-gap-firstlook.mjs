// The rough first look at the patterns against the price (docs/audits/2026-12-22-nhl-patterns-vs-price-first-look.md): the
// stored morning prices of past nights, each night read with the pattern rules that were built before it.
//   node --import ./tools/audit/register.mjs tools/predictors/price-gap-firstlook.mjs [--from 2026-12-07] [--to 2026-12-21] [--store .nhl-data]
// --store is a mirror of the site's store (data/rows, data/positions, data/propfinder/skater-props). Reads git history for the rules.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { patternTable, patternRecord, pillsFor } from '../../lib/nhl-data/patterns-pure.js';
import { patternMarkOf } from '../../lib/nhl-data/price-gap-pure.js';
import { rulesBefore, runTest } from '../../lib/nhl-data/price-gap-grade.js';
import { skaterPropFor } from '../../lib/nhl-data/skater-props.js';
import { isDfsBook } from '../../lib/nhl-data/prop-lines.js';
import { isStaleBook, realPair } from '../../lib/picks/prices.js';
import { noVigOf } from '../../lib/picks/mispriced.js';
import { rowObj } from '../../lib/nhl-data/ingest.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const from = arg('from', '2026-12-07'); const to = arg('to', '2026-12-21'); const store = arg('store', '.nhl-data');
const json = (p) => { try { return JSON.parse(fs.readFileSync(path.join(store, p), 'utf8')); } catch { return null; } };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const FILE = 'lib/nhl-data/patterns-rules.json';
const versions = git('log', '--format=%h', '--', FILE).trim().split('\n').map((sha) => ({ sha, ...JSON.parse(git('show', `${sha}:${FILE}`)) }));
const y = Number(from.slice(0, 4)); const season = Number(from.slice(5, 7)) >= 7 ? `${y}${y + 1}` : `${y - 1}${y}`;
const rows = json(`data/rows/${season}.json`).rows.map(rowObj).filter((r) => r.date <= to);
// Each row's features come from the games before its date (patternTable walks the season a date at a time).
const table = patternTable(rows).rows;

const lines = []; const nights = [];
for (const date of [...new Set(table.map((r) => r.date))].filter((d) => d >= from && d <= to).sort()) {
  const props = json(`data/propfinder/skater-props/${date}.json`); const starts = json(`data/positions/${date}.json`)?.games || {};
  const rules = rulesBefore(versions, date);
  const night = { date, rules: rules?.builtThrough || null, kept: 0, noPattern: 0, oneSided: 0, late: 0 };
  nights.push(night);
  if (!props || !rules) { night.skipped = !props ? 'no stored prices' : 'no rules built before it'; continue; }
  const rates = patternRecord(table.filter((r) => r.date < date), rules).rates;
  for (const r of table) {
    if (r.date !== date) continue;
    const sog = skaterPropFor(props, r.name, r.team)?.sog;
    if (!sog || !sog.book || isDfsBook(sog.book) || isStaleBook(sog.book)) continue;
    const start = Date.parse(starts[r.gameId]?.startTimeUTC || '');
    if (!(Date.parse(props.at) < start)) { night.late += 1; continue; }
    const pair = realPair(sog.odds, sog.underOdds); const fair = noVigOf(pair.odds, pair.underOdds);
    if (fair == null) { night.oneSided += 1; continue; }
    const mark = patternMarkOf('sog', sog.line);
    if (!mark) { night.noPattern += 1; continue; }
    const pill = pillsFor(r.f, rules, rates)[mark];
    lines.push({ date, fair, p: pill.p, filled: pill.selected, book: sog.book, line: sog.line, hit: r.o.sog > sog.line ? 1 : 0 });
    night.kept += 1;
  }
}
const say = (label, xs) => { const t = runTest(xs); console.log(label, JSON.stringify(t)); return t; };
console.table(nights);
const count = (f) => lines.reduce((m, l) => { m[f(l)] = (m[f(l)] || 0) + 1; return m; }, {});
console.log('over’s book', count((l) => l.book), 'line', count((l) => l.line));
const avg = (xs, f) => (xs.reduce((a, x) => a + f(x), 0) / xs.length).toFixed(3);
console.log('all lines: fair', avg(lines, (l) => l.fair), 'pattern', avg(lines, (l) => l.p), 'landed', avg(lines, (l) => l.hit));
const on = lines.filter((l) => l.filled);
if (on.length) console.log('filled pills', on.length, ': fair', avg(on, (l) => l.fair), 'pattern', avg(on, (l) => l.p), 'landed', avg(on, (l) => l.hit));
say('patterns, every line', lines);
say('patterns, over 2.5 alone', lines.filter((l) => l.line === 2.5));
say('patterns, FanDuel’s over alone', lines.filter((l) => /fan\s*duel/i.test(l.book)));
