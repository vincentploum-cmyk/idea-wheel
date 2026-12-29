import { authorize, todayET, addDays, DATE_RE } from '@/lib/nhl-data/util';
import { readJson } from '@/lib/nhl-store';
import { positionsPath, slotOnSnapshot } from '@/lib/nhl-data/positions';
import { loadRows } from '@/lib/nhl-data/build';
import { loadPlayers } from '@/lib/nhl-data/rosters';
import { playerProfile, propfinderBehind } from '@/lib/nhl-data/profile';
import { loadPropfinder, loadOpponentTables, propfinderDefenseTabs, skaterFor } from '@/lib/nhl-data/propfinder';
import { seasonYear } from '@/lib/nhl-data/propfinder-csv';
import { buildPicks } from '@/lib/nhl-data/picks';
import { boardReadsOf } from '@/lib/nhl-data/board-reads';
import { modelKey } from '@/lib/nhl-data/model-key';
import { skaterPropsPath, skaterPropFor } from '@/lib/nhl-data/skater-props';
import { livePricesPath, withLivePrices } from '@/lib/nhl-data/live-prices';
import { playerOdds, readFor } from '@/lib/nhl-data/player-odds';
import { rotowirePath } from '@/lib/nhl-data/rotowire';
import { loadShotpropz } from '@/lib/nhl-data/shotpropz';
import { ppUnitOf } from '@/lib/nhl-data/pp-units';
import { specialTeamsRead } from '@/lib/nhl-data/special-teams';
import { similarDefense } from '@/lib/nhl-data/similar-defense';
import { centerRoles } from '@/lib/nhl-data/center-role';
import { expectedToiRead, gamesBefore, openMinutes, pastUnits } from '@/lib/nhl-data/expected-toi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Admin: one player's game log, splits, hit rates and form (?id=&opp=&venue=&date=); `tonight` is his
// lineup slot on the date's position snapshot (today by default), the same read the rink draws; `odds` is the
// date's 1+ / 2+ goal and 3+ / 4+ / 5+ shot chances as Best bets prints them (the board's read, kept per store state:
// the slate has paid for it) beside the book's stored price on each line (lib/nhl-data/player-odds.js); `expToi` his
// projected minutes on every line, with his power-play unit and the teammates missing (lib/nhl-data/expected-toi.js).
export async function GET(request) {
  const auth = await authorize(request);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));
  const opp = url.searchParams.get('opp') || null;
  const venue = url.searchParams.get('venue') || null;
  if (!id) return Response.json({ error: 'bad id' }, { status: 400 });
  const date = DATE_RE.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : todayET();
  const [rows, ref, pf, snapshot, props, picks, rotowire, shotpropz, livePrices] = await Promise.all([loadRows(addDays(todayET(), 1)), loadPlayers(), loadPropfinder().catch(() => ({ skaters: null })), readJson(positionsPath(date)).catch(() => null), readJson(skaterPropsPath(date)).catch(() => null),
    buildPicks(date, { withSkaters: true }).catch((err) => { console.error('[nhl-data] player: the picks board failed:', err); return null; }),
    readJson(rotowirePath(date)).catch(() => null), loadShotpropz().catch(() => null), readJson(livePricesPath(date)).catch(() => null)]);
  const mine = rows.filter((r) => r.playerId === id);
  const p = ref.players[id] || null;
  const oppAbbr = /^[A-Z]{3}$/.test(opp || '') ? opp : null;
  const profile = playerProfile(mine, { opp: oppAbbr, venue: ['H', 'A'].includes(venue) ? venue : null });
  // The card's right-hand panel: what tonight's opponent allows per position (PropFinder's
  // tables, this season's plus last season's and the recent-games windows), as above the rinks.
  let defense = null;
  if (oppAbbr) {
    const pfSeason = pf.opponents?.season ?? Object.values(pf.opponentsByPos || {})[0]?.season ?? null;
    const prev = pfSeason && pfSeason >= seasonYear() ? await loadOpponentTables(pfSeason - 1).catch(() => null) : null;
    defense = propfinderDefenseTabs(pf, oppAbbr, prev, { rows });
  }
  const name = p?.name || profile.last?.name || String(id);
  const team = p?.team || profile.last?.team || null;
  const tonight = slotOnSnapshot(snapshot, { id, name, team });
  const odds = playerOdds(readFor(picks ? boardReadsOf(picks) : null, { id, key: modelKey(team, name) }), skaterPropFor(withLivePrices(props, livePrices, 'skaters', date), name, team));
  // Every line's projected minutes for him (the card picks tonight's slot): his games before the date, the minutes the
  // lineup leaves open, his power-play unit against the one he had in his last five games.
  const before = gamesBefore(mine, date);
  const lastReads = await Promise.all(before.slice(-5).map(async (g) => ({ team: g.team, read: await readJson(rotowirePath(g.date)).catch(() => null) })));
  const side = team ? Object.values(snapshot?.games || {}).find((g) => g.teams?.[team])?.teams[team] : null;
  const expToi = expectedToiRead({
    games: before, open: side ? openMinutes(side, rows, team, date) : null,
    unit: ppUnitOf(rotowire?.teams?.[team], name), ppKnown: !!rotowire?.teams?.[team]?.pp1?.length, units: pastUnits(lastReads, name),
    ppFor: oppAbbr && team ? specialTeamsRead(shotpropz, team, oppAbbr)?.ppFor || null : null,
  });
  // Tonight's listed centers by recent minutes (center-role.js): "C2 tonight · playing as C1".
  const centers = Object.values(side?.players || {}).filter((x) => x.pos === 'C' && x.line && x.inLineup !== false);
  const centerRole = centerRoles(centers, rows, date).get(id) || null;
  // His games against defenses like tonight's, at the position the card shows (the opener's slot when it sends one).
  const slotPos = url.searchParams.get('pos');
  const similar = similarDefense(rows, mine, { opp: oppAbbr, venue: ['H', 'A'].includes(venue) ? venue : null, date, pos: ['C', 'LW', 'RW', 'D'].includes(slotPos) ? slotPos : tonight?.pos || p?.pos || profile.last?.pos || null });
  const propfinder = skaterFor(pf.skaters, { name, team });
  return Response.json({
    id,
    name,
    team,
    pos: p?.pos || profile.last?.pos || null,
    number: p?.number ?? null,
    onRoster: !!p?.onRoster,
    opp: oppAbbr, venue,
    tonight,
    expToi,
    centerRole,
    odds: odds ? { ...odds, date, pricedAt: props?.at || null } : null,
    ...profile,
    similar,
    defense,
    // PropFinder's own season rates for the same player (null until an export names them).
    propfinder,
    // The first stored game its rows have not counted (pulled the morning of the slate): the card says so on them.
    propfinderBehind: propfinderBehind(mine, propfinder),
    propfinderL5: skaterFor(pf.skatersL5, { name, team }),
    propfinderL5Home: skaterFor(pf.skatersL5Home, { name, team }),
    propfinderL5Away: skaterFor(pf.skatersL5Away, { name, team }),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
