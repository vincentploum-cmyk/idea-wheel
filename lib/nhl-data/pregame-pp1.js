// The first power-play unit as known when a run is saved, on every run's rows (`pregamePP1`): the scorecard replays the
// study's shots with it (a defenseman on the unit reads x1.10), and never joins a unit read after the game. The server's
// own runs carried it from 2026-12-17; the runs a browser saves did not, and one saved minutes before puck drop is the run
// that is graded: 238 rows of 2026-12-19 and 12-21 had no unit (fixed 2026-12-22, stamped by POST /api/nhl/runs).
import { teamAbbrFromText } from './teams';
import { onPowerPlayUnit } from './picks-pure';

/** RotoWire's stored page (data/rotowire/<date>.json) → { [team]: sorted first-unit names }, teams in order (a run's fingerprint reads it). */
export function firstUnits(page) {
  return Object.fromEntries(Object.entries(page?.teams || {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([team, data]) => [team, (data.pp1 || []).map((p) => p.name).filter(Boolean).sort()]));
}

/** Sets `pregamePP1` on each row in place: true / false, null for a team without a stored unit. Returns the rows. */
export function stampPregamePP1(rows, units) {
  const teammates = new Map();
  for (const r of rows) {
    if (!teammates.has(r.team)) teammates.set(r.team, []);
    teammates.get(r.team).push(r.name);
  }
  for (const r of rows) {
    const names = units[teamAbbrFromText(r.team) || r.team];
    r.pregamePP1 = names?.length ? onPowerPlayUnit(names, r.name, teammates.get(r.team)) : null;
  }
  return rows;
}
