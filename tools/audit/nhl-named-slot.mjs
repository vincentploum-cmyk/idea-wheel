// The rink head's goals read replayed leak-free over the season with the site's own code (Vincent, 2026-12-17, after
// Kakko scored as "most to the LW1 · tonight Kakko" against CBJ, its L15 Goals/G to LW #3; then Fiala at the LW2 vs PIT).
// For every regular-season date of the season: the stored rows strictly before it (`rowsBefore`), the by-line board under
// Goals (`slotBoard` → `linesOf`: the slot the opponent gives the most goals to and the second most), the L15 table by
// position rolled from the stored box scores (`storedWindowTables`, what stands in for PropFinder's on the page), the
// L10 and season tables and the team verdict (`teamAllowsBook`, L15). One CSV row per skater-game on that date; his
// slot tonight and the outcome are the game's own stored row (`pos`, `line` from the lineup read).
//
// Inputs: the store's season row files (GET /api/nhl/data/store?path=data/rows/<season>.json, sync token):
//   node --import ./tools/audit/register.mjs tools/audit/nhl-named-slot.mjs \
//     --cur .nhl-data/store/data/rows/20262027.json --prev .nhl-data/store/data/rows/20252026.json \
//     --out .nhl-data/audit/out/named-slot.csv
// Grade with tools/audit/nhl_named_slot.py (the scorecard's ?rows=1 export carries the board's read and the price).
import { readFileSync, writeFileSync } from 'node:fs';
import { rowsBefore } from '../../lib/nhl-data/build';
import { defenseBySlot, defenseByPosition } from '../../lib/nhl-data/defense';
import { slotBoard, linesOf, teamAllowsBook, ALLOWS_LAST_N } from '../../lib/nhl-data/defense-board';
import { storedWindowTables } from '../../lib/nhl-data/propfinder';
import { rowObj } from '../../lib/nhl-data/ingest';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const cur = JSON.parse(readFileSync(arg('cur'), 'utf8'));
const prev = JSON.parse(readFileSync(arg('prev'), 'utf8'));
const out = arg('out', 'named-slot.csv');
const season = Number(String(cur.season).slice(0, 4));
const regular = (r) => String(r[1]).slice(4, 6) === '02';
const dates = [...new Set(cur.rows.filter(regular).map((r) => r[0]))].sort();

const head = ['date', 'gameId', 'playerId', 'name', 'team', 'opp', 'venue', 'pos', 'line', 'slot', 'posSrc', 'toi', 'g', 'sog', 'iscf',
  'mostSlot', 'mostVal', 'mostRank', 'mostN', 'nextSlot', 'nextVal', 'nextRank', 'nextN', 'isMost', 'isNext',
  'gRankL15', 'gValL15', 'iscfRankL15', 'sogRankL15', 'l15Count', 'l15Gp', 'gRankL10', 'gRankSeason', 'gValSeason', 'teamGRankL15', 'teamGL15', 'oppGames'];
const lines = [];
for (const date of dates) {
  const rows = rowsBefore([cur, prev], date);
  const slots = defenseBySlot(rows, { season });
  const board = { g: slotBoard(slots, { metric: 'g' }), sog: slotBoard(slots, { metric: 'sog' }) };
  const l15 = storedWindowTables(rows, 'l15', { season });
  const l10 = storedWindowTables(rows, 'l10', { season });
  const seasonDef = defenseByPosition(rows, { season });
  const allows = teamAllowsBook(rows, season, { lastN: ALLOWS_LAST_N });
  for (const r of cur.rows.filter((x) => x[0] === date && regular(x)).map(rowObj)) {
    if (!['LW', 'C', 'RW', 'D'].includes(r.pos)) continue;
    const read = linesOf(board, r.opp)?.g || null;
    const slot = r.line ? `${r.pos}${r.line}` : '';
    const most = read?.most || null;
    const next = read?.most ? read?.next || null : null; // the head draws "2nd the …" only beside the raw leader
    const t15 = l15?.[r.pos];
    const sVal = seasonDef?.teams?.[r.opp]?.ALL?.[r.pos]?.g;
    const a = allows.teams[r.opp];
    lines.push([date, r.gameId, r.playerId, r.name, r.team, r.opp, r.venue, r.pos, r.line ?? '', slot, r.posSrc, r.toi, r.g, r.sog, r.iscf,
      most?.slot ?? '', most?.value ?? '', most?.rank ?? '', most?.n ?? '', next?.slot ?? '', next?.value ?? '', next?.rank ?? '', next?.n ?? '',
      most && slot === most.slot ? 1 : 0, next && slot === next.slot ? 1 : 0,
      t15?.ranks?.[r.opp]?.g ?? '', t15?.teams?.[r.opp]?.g ?? '', t15?.ranks?.[r.opp]?.iscf ?? '', t15?.ranks?.[r.opp]?.sog ?? '', t15?.count ?? '', t15?.teams?.[r.opp]?.gp ?? '',
      l10?.[r.pos]?.ranks?.[r.opp]?.g ?? '', seasonDef?.ranks?.[r.opp]?.ALL?.[r.pos]?.g ?? '', typeof sVal === 'number' ? +sVal.toFixed(3) : '',
      a?.rank?.g ?? '', a?.g ?? '', a?.gp ?? '']);
  }
}
const esc = (v) => (typeof v === 'string' && /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
writeFileSync(out, [head, ...lines].map((r) => r.map(esc).join(',')).join('\n'));
console.log(`${lines.length} skater-games, ${dates.length} dates (${dates[0]} – ${dates.at(-1)}) → ${out}`);
