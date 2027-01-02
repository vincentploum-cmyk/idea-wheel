// Where a rink's lines came from, in one word: the beat writers' tweet from the warm-up window or
// the game itself (the final word), an earlier tweet (projected lines), NHL.com's projected
// lineup, Daily Faceoff's line combinations, or a guess (PropFinder's depth chart, the roster, the last known lineup). The slate puts
// `lineupRead` on every side as `lineup` and the rink draws it as a pill under the team; the
// lineup audit's verdicts (`lineup-audit.js`) read the same rule. Pure: the client bundles it.

/** A tweet this close to puck drop (minutes), or during the game, is the writers' final word. */
export const GDT_FINAL_WORD_MIN = 90;
/** A tweet posted this long after puck drop (minutes) still belongs to the game; later it is the next game's. */
export const TWEET_AFTER_MAX_MIN = 4 * 60;

export const VERDICT = {
  settled: 'settled',          // Daily Faceoff's chart, or a tweet, set from 90 min before puck drop on (a tweet to 4 h after it)
  early: 'early-tweet',        // a tweet from earlier on game day or the day before: projected lines
  preview: 'preview',          // NHL.com's projected lineup, no tweet
  dailyfaceoff: 'daily-faceoff', // Daily Faceoff's line combinations: no tweet, no NHL.com lineup
  none: 'no-lineup',           // PropFinder's depth chart or the roster
  missing: 'no-snapshot',      // the game was never snapshotted
};

/** Daily Faceoff's chart ({ at, lastGame }) set from the warm-up on, or the lines as played ("Last Game"). */
export function dfFinal(meta, startTimeUTC) {
  const at = Date.parse(meta?.at || ''); const start = Date.parse(startTimeUTC || '');
  return !!meta?.lastGame || (Number.isFinite(at) && Number.isFinite(start) && at >= start - GDT_FINAL_WORD_MIN * 60000);
}

/**
 * The verdict for a snapshot team ({ source, meta: { gdtAt } }) against the game's start:
 * { verdict, tweetMinutes (the tweet's time from puck drop, negative before it), finalWord }.
 */
export function lineupVerdict(team, startTimeUTC) {
  const start = Date.parse(startTimeUTC || '');
  const gdtAt = Date.parse(team?.meta?.gdtAt || team?.meta?.at || '');
  const minutes = Number.isFinite(gdtAt) && Number.isFinite(start) ? Math.round((gdtAt - start) / 60000) : null;
  const finalWord = team?.source === 'dailyfaceoff'
    ? !!team.meta?.dfGameDay && dfFinal({ at: team.meta.dfAt, lastGame: team.meta.dfLastGame }, startTimeUTC)
    : team?.source === 'gamedaytweets' && minutes != null && minutes >= -GDT_FINAL_WORD_MIN && minutes <= TWEET_AFTER_MAX_MIN;
  const verdict = !team ? VERDICT.missing : finalWord ? VERDICT.settled : team.source === 'gamedaytweets' ? VERDICT.early : team.source === 'lineup' ? VERDICT.preview : team.source === 'dailyfaceoff' ? VERDICT.dailyfaceoff : VERDICT.none;
  return { verdict, tweetMinutes: minutes, finalWord };
}

const et = (iso) => (iso ? `${new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} ET` : null);

/** "18 min before puck drop", "4 h 50 before puck drop", "35 min into the game", "3 h after puck drop". */
export function minutesWord(minutes) {
  if (minutes == null) return null;
  const abs = Math.abs(minutes);
  const span = abs >= 60 ? `${Math.floor(abs / 60)} h${abs % 60 ? ` ${String(abs % 60).padStart(2, '0')}` : ''}` : `${abs} min`;
  if (minutes <= 0) return `${span} before puck drop`;
  return minutes <= TWEET_AFTER_MAX_MIN ? `${span} into the game` : `${span} after puck drop`;
}

/**
 * A slate side ({ source, sourceMeta, carried }) → what the rink says about its lines:
 * { verdict, tone ('ok' | 'warn' | 'bad'), label (the pill), note (beside it), title (the hover),
 *   tweetMinutes, finalWord, handle, at, url, date, confirmed, changed, carried, pictured (lines read off a lineup graphic) }.
 */
export function lineupRead(side, startTimeUTC) {
  const m = side?.sourceMeta || {};
  const team = side ? { source: side.source || 'roster', meta: m } : null;
  const { verdict, tweetMinutes, finalWord } = lineupVerdict(team, startTimeUTC);
  const handle = m.handle ? `@${m.handle}` : null;
  const at = m.gdtAt || m.at || null;
  const when = minutesWord(tweetMinutes);
  const carried = side?.carried?.count ? `${side.carried.count} slot${side.carried.count === 1 ? '' : 's'} carried from the last known lineup${side.carried.date ? ` (${side.carried.date})` : ''}` : null;
  const confirmed = !!m.gdtConfirmed;
  const changed = m.gdtChanged || 0;
  const pictured = !!m.gdtImage;
  const graphic = pictured ? ' Read off the tweet\'s lineup graphic (OCR), not its text.' : '';
  let tone; let label; let note; let title;
  if (verdict === VERDICT.settled && side.source === 'dailyfaceoff') {
    tone = 'ok';
    label = 'Daily Faceoff';
    note = m.dfLastGame ? 'the lines as played' : [`updated ${et(m.dfAt)}`, m.dfBy ? `via ${m.dfBy}` : null, 'confirmed'].filter(Boolean).join(' · ');
    title = m.dfLastGame ? "Daily Faceoff's line combinations: the lines as played in this game." : `Daily Faceoff's line combinations, set ${et(m.dfAt)}${m.dfBy ? ` from ${m.dfBy}'s report` : ''}, at the warm-up or after it: the confirmed lines.`;
  } else if (verdict === VERDICT.settled) {
    tone = 'ok';
    label = `GameDayTweets ${handle || ''}`.trim();
    note = [et(at), when, pictured ? 'graphic' : null].filter(Boolean).join(' · ');
    title = `Lines from the beat writers via GameDayTweets${handle ? ` (${handle})` : ''}, posted ${et(at)}, ${when}: the warm-up or game lines${confirmed ? ' ("same lineup", the lines of the tweet before it)' : changed ? ` (a line-change tweet applied onto the lines before it, ${changed} change${changed === 1 ? '' : 's'})` : ''}.${graphic}`;
  } else if (verdict === VERDICT.early) {
    tone = 'warn';
    label = `GameDayTweets ${handle || ''}`.trim();
    note = [at ? et(at) : m.date || null, when ? `${when} · projected` : 'projected', pictured ? 'graphic' : null].filter(Boolean).join(' · ');
    title = `Lines from an earlier GameDayTweets post${handle ? ` (${handle})` : ''}${at ? `, ${et(at)}, ${when}` : m.date ? `, ${m.date}` : ''}: projected lines, not the warm-up's. The read runs again every 15 minutes from an hour before puck drop.${graphic}`;
  } else if (verdict === VERDICT.preview) {
    tone = 'warn';
    label = 'NHL.com projected';
    note = [m.nhlUpdated ? `updated ${et(m.nhlUpdated)}` : null, handle ? `older tweet ${handle}${at ? ` ${et(at)}` : ''}${pictured ? ' (graphic)' : ''}` : null].filter(Boolean).join(' · ');
    title = `Lines from NHL.com's projected lineup${m.nhlUpdated ? ` (updated ${et(m.nhlUpdated)})` : ''}; no beat-writer tweet from the warm-up window yet${handle ? ` (an older tweet from ${handle}${at ? `, ${et(at)}` : ''})` : ''}.${m.nhlRevised ? ` NHL.com revised these lines at ${et(m.nhlRevised)}.` : ''}`;
  } else if (verdict === VERDICT.dailyfaceoff) {
    // Daily Faceoff's line combinations: a line chart its editors keep from the writers' reports, not tonight's warm-up.
    const day = m.dfAt ? new Date(m.dfAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }) : null;
    tone = 'warn';
    label = 'Daily Faceoff';
    note = [m.dfAt ? `updated ${day}, ${et(m.dfAt)}` : null, m.dfBy ? `via ${m.dfBy}` : null, 'projected'].filter(Boolean).join(' · ');
    title = `Lines from Daily Faceoff's line combinations${m.dfAt ? `, last set ${day} at ${et(m.dfAt)}` : ''}${m.dfBy ? ` from ${m.dfBy}'s report` : ''}: ${m.dfGameDay ? "set on the game day, before the warm-up. The page is read again until the warm-up lines are on it." : m.dfEve ? "the lineup used the day before a game. On the game day the beat writers' tweets and NHL.com take over." : "no newer lines yet, so these stand in. Projected lines, not the warm-up's."}`;
  } else {
    tone = 'bad';
    label = 'A guess';
    note = side?.source === 'propfinder' ? `PropFinder’s depth chart${m.pfAt ? `, pulled ${et(m.pfAt)}` : ''}`
      : carried ? `the last known lineup${side.carried.date ? ` (${side.carried.date})` : ''}`
        : 'the roster, by projected shots';
    title = `No lines yet: ${note}. No beat-writer tweet and no NHL.com projected lineup${m.capturedAt ? `; last checked ${et(m.capturedAt)}` : ''}.`;
  }
  // A line read short of a name: its skaters kept the slots they had (positions.js keepKnownSlots).
  if (m.slotsKept) title += ` ${m.slotsKept === 1 ? 'One line was' : `${m.slotsKept} lines were`} read short of a name and completed from ${[...new Set((m.completed || []).map((c) => c.from))].join(' and ') || 'the last lineup'}${(m.completed || []).some((c) => c.added?.length) ? ` (${(m.completed || []).flatMap((c) => c.added || []).join(', ')} added)` : ''}.`;
  if (carried && verdict !== VERDICT.none) { note = note ? `${note} · ${carried}` : carried; title += ` ${carried[0].toUpperCase()}${carried.slice(1)}.`; }
  return { verdict, tone, label, note: note || null, title, tweetMinutes, finalWord, handle, at, url: (side?.source === 'dailyfaceoff' ? m.dfUrl : m.url) || null, date: m.date || m.gdtDate || null, confirmed, changed, carried: side?.carried || null, pictured };
}

/** The skaters taken off as reported out (reported-out.js): "Evgeni Malkin (RW2) and Samuel Girard (D2)" */
export function removedText(removed) {
  const names = (removed || []).map((r) => `${r.name} (${r.pos}${r.line})`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
}
