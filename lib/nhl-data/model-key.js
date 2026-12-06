// The key a skater's model row is joined on everywhere a run meets the site's data (the slate's
// chips, the scorecard, the board reads): team abbreviation + the normalised name. Pure, with no
// store import, so the client bundles (the Model tab overlaying the board's chances on its rows)
// can key their rows the same way the server does.
import { teamAbbrFromText } from './teams';

/** Same normalisation as the model's normalizePlayerName() (components/nhl/model-core.js). */
export function normName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(?:C|LW|RW|D)\b$/i, '')
    .replace(/\b(?:JR|SR|III|II|IV)\b/gi, '')
    .replace(/[-]/g, ' ')
    .replace(/[.,'’‘`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const modelKey = (team, name) => `${teamAbbrFromText(team) || String(team || '').toUpperCase()}|${normName(name)}`;

/**
 * A lineup name that is only a surname ("Hryckowian", as a lines tweet writes him when the read could not tie the
 * token to the team's roster) or an initial and a surname ("J. Hryckowian") → the one player in `players`
 * ([{ id, name }], one team's) whose full name it ends, or null: no match, two players who share it, or a full name
 * (those are matched exactly where they are read). The rink's chip of 2026-12-05 (Dallas at Vancouver) read
 * "did not play" for Hryckowian, 16:22 and two shots, because its chip had neither his id nor his full name.
 */
export function surnameMatcher(players) {
  const list = [];
  const seen = new Set();
  for (const p of players || []) {
    const n = normName(p?.name);
    if (!n.includes(' ')) continue;
    const key = p.id != null ? `id:${p.id}` : `nm:${n}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ p, n });
  }
  return (name) => {
    const t = normName(name);
    if (!t) return null;
    const im = t.match(/^([a-z]) (.+)$/);
    const tail = ` ${im ? im[2] : t}`;
    const hits = list.filter(({ n }) => n.endsWith(tail) && (!im || n[0] === im[1]));
    return hits.length === 1 ? hits[0].p : null;
  };
}
