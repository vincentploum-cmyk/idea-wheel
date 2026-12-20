// Use the very same live NFL projections as the Games / TD / yards tabs.
// Shared NBA and NHL selection engines are not changed. Pure, also used by
// the prospective accuracy snapshot so the logged price and chance match the UI.
import { mispricedRows } from '../picks/mispriced';
import { activeForecast } from './forecast-v2';
import { chanceAtMark, residFor } from './projections';

export const NFL_MISPRICED_SKIP = new Set(['def_tkl', 'def_ast', 'def_tkl_ast']);
const YARDS = new Set(['rec_yds', 'rush_yds', 'pass_yds', 'receptions']);
const TD = { anytime_td: 'p', h1_anytime_td: 'p1h', first_td: 'pFirst', two_td: 'p2' };
const prob = p => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1;
const round = p => Math.round(p * 1000) / 1000;

/** Undefined: another market/rollback. Null: covered, but not safely priceable. */
export function nflForecastProbability(projections, { game, team, player, market, line, side }) {
  const constants = projections?.constants;
  if (!activeForecast(constants?.FORECAST_V2, game?.date) || (!YARDS.has(market) && !Object.hasOwn(TD, market))) return undefined;
  const row = projections.rows?.[`${player.key}|${team}`];
  if (!row || row.team !== team || String(row.game) !== String(game.id) || row.final || row.backup) return null;
  const over = side === 'over' || side === 'yes';
  if (!over && side !== 'under' && side !== 'no') return null;
  let p;
  if (YARDS.has(market)) {
    // A whole-number book line can push. The board's binary EV is not valid
    // for such a line. Only price half-integer lines, not a made-up push model.
    if ((side !== 'over' && side !== 'under') || typeof line !== 'number' || !Number.isInteger(line - .5)) return null;
    const y = row.yards?.[market], mark = line + .5;
    if (!Number.isFinite(y?.proj) || !(y.sd > 0)) return null;
    // Preserve the exact displayed probability at any Strong/Lean/Thin rung.
    const tier = Object.values(y.tiers || {}).find(t => t?.mark === mark && prob(t.p));
    p = tier?.p ?? chanceAtMark(y, mark, market, residFor(market, row.pos, constants.RESID, constants.RESID_POS));
  } else {
    // Scorer lines represent 1+ (or 2+) TDs, not passing touchdowns or
    // a different number/period. Never reinterpret another prop.
    if (line !== (market === 'two_td' ? 1.5 : .5)) return null;
    p = row.td?.[TD[market]];
  }
  return prob(p) ? round(over ? p : 1 - p) : null;
}

export function nflMispricedRows(board, options = {}) {
  return mispricedRows(board, {
    skip: NFL_MISPRICED_SKIP, ...options,
    forecastOf: ctx => nflForecastProbability(board?.projections, ctx),
  });
}
