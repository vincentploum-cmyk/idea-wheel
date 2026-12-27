// Daily Faceoff's line combinations (https://www.dailyfaceoff.com/teams/<slug>/line-combinations): a team's even-strength
// lines and pairs as its editors last set them, with when ("updatedAt") and whose report they follow ("sourceName", a
// beat writer, and the post's link). Vincent, 2026-11-14: RotoWire's lineups page carries the goalie, the power-play
// units and the injuries but no lines, so the fallback for lines when no beat writer has tweeted and NHL.com has no
// projected lineup is this page, ahead of PropFinder's depth chart. The page is a Next.js build: everything read is in
// its __NEXT_DATA__ JSON (pageProps.combinations.players: positionIdentifier lw / c / rw / ld / rd, groupIdentifier
// f1–f4 / d1–d3, categoryIdentifier "ev"). Checked 2026-11-14: 200 to a browser user agent from the workspace.
// Since 2026-12-27 it is the first choice for lines, not the fallback, once set on the game day (`dfConfirmed`; Vincent: "Why can't
// we simply not look at the confirmed lineups!"). Whether
// the site's own server is served is reported on every lineup read (`dailyfaceoff` in the refresh response).
import { normName } from './model-key';
import { getText } from '../picks/http';
import { dfFinal } from './lineup-read';

export const DF_SLUGS = {
  ANA: 'anaheim-ducks', BOS: 'boston-bruins', BUF: 'buffalo-sabres', CGY: 'calgary-flames', CAR: 'carolina-hurricanes', CHI: 'chicago-blackhawks',
  COL: 'colorado-avalanche', CBJ: 'columbus-blue-jackets', DAL: 'dallas-stars', DET: 'detroit-red-wings', EDM: 'edmonton-oilers', FLA: 'florida-panthers',
  LAK: 'los-angeles-kings', MIN: 'minnesota-wild', MTL: 'montreal-canadiens', NSH: 'nashville-predators', NJD: 'new-jersey-devils', NYI: 'new-york-islanders',
  NYR: 'new-york-rangers', OTT: 'ottawa-senators', PHI: 'philadelphia-flyers', PIT: 'pittsburgh-penguins', SJS: 'san-jose-sharks', SEA: 'seattle-kraken',
  STL: 'st-louis-blues', TBL: 'tampa-bay-lightning', TOR: 'toronto-maple-leafs', UTA: 'utah-mammoth', VAN: 'vancouver-canucks', VGK: 'vegas-golden-knights',
  WSH: 'washington-capitals', WPG: 'winnipeg-jets',
};
export const dfUrl = (abbr) => (DF_SLUGS[abbr] ? `https://www.dailyfaceoff.com/teams/${DF_SLUGS[abbr]}/line-combinations` : null);
/** Lines older than this many days before the game are not used: a chart nobody has touched is no better than a guess. */
export const DF_MAX_AGE_DAYS = 5;

const POS = { lw: 'LW', c: 'C', rw: 'RW', ld: 'D', rd: 'D' };

/**
 * The page read: { team (the page's own code), at (ISO, when the lines were last set), by (whose report), url (the post),
 * players: { normName → { name, pos, line } } } — the even-strength skaters only, twelve forwards and six defensemen on
 * a full page; null when the page carries no line combinations.
 */
export function parseLineCombinations(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html || ''));
  if (!m) return null;
  let c;
  try { c = JSON.parse(m[1])?.props?.pageProps?.combinations; } catch { return null; }
  if (!c || !Array.isArray(c.players)) return null;
  const players = {};
  for (const p of c.players) {
    if (p?.categoryIdentifier !== 'ev' || !p.name) continue;
    const pos = POS[p.positionIdentifier]; const g = /^([fd])([1-4])$/.exec(p.groupIdentifier || '');
    if (!pos || !g || (g[1] === 'd') !== (pos === 'D')) continue;
    const key = normName(p.name);
    if (key && !players[key]) players[key] = { name: p.name, pos, line: Number(g[2]) };
  }
  if (!Object.keys(players).length) return null;
  return { team: c.teamAbbreviation || null, at: c.updatedAt || null, by: c.sourceName || null, url: c.source || null, players };
}

/** One team's page: { players, meta: { at, date (ET), by, url, page } } or null (no page, or no lines on it). */
export async function fetchDfTeam(abbr) {
  const page = dfUrl(abbr);
  if (!page) return null;
  const read = parseLineCombinations(await getText(page, { tries: 2, timeoutMs: 12000 }));
  if (!read) return null;
  // "Last Game (2026-12-22)", set the day after: the lines as played that day.
  const lastGame = /^Last Game \((\d{4}-\d{2}-\d{2})\)/.exec(read.by || '')?.[1] || null;
  const date = lastGame || (read.at ? new Date(read.at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : null);
  return { players: read.players, meta: { at: read.at, date, by: read.by, url: read.url, page, ...(lastGame ? { lastGame: true } : {}) } };
}

/** The teams' pages, one at a time with a gap: { ABBR: { players, meta } | { none } | { error } }, each stamped `fetchedAt`. */
export async function fetchDfLines(abbrs, fetchedAt = new Date().toISOString()) {
  const out = {};
  for (const abbr of abbrs || []) {
    if (Object.keys(out).length) await new Promise((r) => setTimeout(r, 400));
    try {
      const t = await fetchDfTeam(abbr);
      out[abbr] = t ? { ...t, meta: { ...t.meta, fetchedAt } } : { none: true, fetchedAt };
    } catch (err) {
      out[abbr] = { error: String(err?.message || err), fetchedAt };
    }
  }
  return out;
}

/**
 * Re-read teams replace their entry; a read that failed never erases lines read earlier, nor does a chart already set for a
 * later day (`date` = the game's: a post-game read the next morning).
 */
export function mergeDf(prev, fresh, date = null) {
  const df = { ...(prev || {}) };
  for (const [abbr, v] of Object.entries(fresh || {})) if (!df[abbr]?.players || (v?.players && !(date && v.meta?.date > date))) df[abbr] = v;
  return df;
}

/**
 * Whether a stored read may stand for `date`'s game: lines set on or before the game day (ET) and no more than
 * DF_MAX_AGE_DAYS before it (a read made after a later game must not lend that game's lines to an earlier one).
 */
export function dfUsable(entry, date) {
  const d = entry?.players && entry.meta?.date;
  if (!d || d > date) return false;
  return (Date.parse(`${date}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86400000 <= DF_MAX_AGE_DAYS;
}

/**
 * Whether the chart is the game's lineup, ahead of every other source: a whole one (fifteen skaters at least) set on the
 * game day from a report (not one the page itself calls "Projected"); when a warm-up tweet is in (`warmupTweet`), only one set from the warm-up on.
 */
export function dfConfirmed(entry, date, startTimeUTC, warmupTweet = false) {
  return !!entry?.players && Object.keys(entry.players).length >= 15 && entry.meta?.date === date
    && !/^projected/i.test(entry.meta.by || '') && (!warmupTweet || dfFinal(entry.meta, startTimeUTC));
}

/** { asked, withLines, errors } for the refresh response: says at once whether the server is being served. */
export function dfSummary(fresh) {
  const v = Object.values(fresh || {});
  return { asked: v.length, withLines: v.filter((x) => x.players).length, none: v.filter((x) => x.none).length, errors: [...new Set(v.filter((x) => x.error).map((x) => x.error.replace(/https?:\/\/\S+/g, '').trim()))].slice(0, 3) };
}
