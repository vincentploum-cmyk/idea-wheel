// Thin clients for the free public NHL endpoints the automation uses.
import { previewLineupTeams } from './lineups';

const WEB = 'https://api-web.nhle.com/v1';
const FORGE = 'https://forge-dapi.d3.nhle.com/v2/content/en-us';
const UA = { 'User-Agent': 'Mozilla/5.0 (nhl-model; +https://ideareels.io)', Accept: 'application/json' };

async function getJson(url, { tries = 3, timeoutMs = 8000 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

/** A game's two shift reports off NHL.com, { away, home } as HTML; null for a page not posted (or not answering) yet. */
export async function fetchShiftReports(id, season) {
  const page = async (side) => {
    try {
      const res = await fetch(`https://www.nhl.com/scores/htmlreports/${season}/${side}${String(id).slice(4)}.HTM`, { headers: { ...UA, Accept: 'text/html' }, cache: 'no-store', signal: AbortSignal.timeout(15000) });
      return res.ok ? await res.text() : null;
    } catch { return null; }
  };
  const [away, home] = await Promise.all([page('TV'), page('TH')]);
  return { away, home };
}

const scheduleMemo = new Map(); // date → { at, day }
const SCHEDULE_MEMO_MS = 10 * 60 * 1000;

/** Games scheduled on one date (YYYY-MM-DD); regular season + playoffs by default (1 = preseason).
 *  `quick` answers from a 10-minute memo and gives up fast, for request paths a page load waits on. */
export async function fetchSchedule(date, { types = [2, 3], quick = false } = {}) {
  const hit = scheduleMemo.get(date);
  let j;
  // Only the quick readers: a full read decides what to ingest from the game states, never from a ten-minute-old copy.
  if (quick && hit && Date.now() - hit.at < SCHEDULE_MEMO_MS) j = hit.day;
  else {
    j = await getJson(`${WEB}/schedule/${date}`, quick ? { tries: 1, timeoutMs: 3000 } : {});
    scheduleMemo.set(date, { at: Date.now(), day: j });
  }
  const day = (j?.gameWeek || []).find((d) => d.date === date);
  return (day?.games || [])
    .filter((g) => types.includes(g.gameType))
    .map((g) => ({
      id: g.id,
      season: g.season,
      gameType: g.gameType,
      date,
      startTimeUTC: g.startTimeUTC,
      state: g.gameState, // FUT, PRE, LIVE, CRIT, FINAL, OFF
      // Named only when the game is not on as scheduled (PPD, CNCL, SUSP, TBD).
      ...(g.gameScheduleState && g.gameScheduleState !== 'OK' ? { scheduleState: g.gameScheduleState } : {}),
      away: g.awayTeam?.abbrev,
      home: g.homeTeam?.abbrev,
      // The score as the feed carries it (absent before the game starts).
      awayScore: Number.isFinite(g.awayTeam?.score) ? g.awayTeam.score : null,
      homeScore: Number.isFinite(g.homeTeam?.score) ? g.homeTeam.score : null,
    }));
}

export const isFinal = (state) => state === 'OFF' || state === 'FINAL';

/** League standings (all teams, with conference/division and splits). */
export const fetchStandings = () => getJson(`${WEB}/standings/now`);

/** Scoring leaders: { points: [...], goals: [...], assists: [...] }. */
export const fetchLeaders = (categories = ['points', 'goals', 'assists'], limit = 30) =>
  getJson(`${WEB}/skater-stats-leaders/current?categories=${categories.join(',')}&limit=${limit}`);

export const fetchBoxscore = (id) => getJson(`${WEB}/gamecenter/${id}/boxscore`);
/** A game's right rail: the referees (`gameInfo`, once assigned) and the team stats (the power plays, once played). */
export const fetchRightRail = (id) => getJson(`${WEB}/gamecenter/${id}/right-rail`, { tries: 2 });
export const fetchPlayByPlay = (id) => getJson(`${WEB}/gamecenter/${id}/play-by-play`);

/**
 * NHL.com game preview story (holds the projected lineups). A game can carry more than one story slugged
 * "game-preview": NHL.com's own ("edmonton-oilers-new-york-islanders-game-preview-october-31-2026", both teams'
 * projected lineups) and a club site's ("game-preview-islanders-vs-oilers-oct-31-2026", its own lines under a bare
 * "PROJECTED LINEUP"). The list comes newest first, so the club's story, posted later, came back first and neither
 * team got NHL.com's lines (EDM @ NYI, 2026-10-31). The story naming the most teams' lineups wins; the first stands in.
 */
export async function fetchPreview(gameId) {
  const list = await getJson(`${FORGE}/stories?tags.slug=gameid-${gameId}&$limit=20`);
  const items = (list?.items || []).filter((i) => /game-preview/.test(i.slug || '')).slice(0, 4);
  let best = null;
  for (const item of items) {
    const story = await getJson(`${FORGE}/stories/${item.slug}`).catch(() => null);
    if (!story) continue;
    const markdown = (story.parts || [])
      .filter((p) => p.type === 'markdown' && typeof p.content === 'string')
      .map((p) => p.content)
      .join('\n\n');
    const teams = previewLineupTeams(markdown);
    const p = { slug: item.slug, title: story.title, updated: story.lastUpdatedDate || story.contentDate, markdown, teams };
    if (!best || teams > best.teams) best = p;
    if (teams >= 2) break;
  }
  return best;
}
