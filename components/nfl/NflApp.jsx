'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardLoader } from '@/lib/site/saved-board';
import SavedNote from '@/components/site/SavedNote';
import SiteHeader from '@/components/nhl/SiteHeader';
import SignOutButton from '@/components/nhl/SignOutButton';
import ThemeToggle from '@/components/nhl/ThemeToggle';
import SportNav from '@/components/site/SportNav';
import TabBar from '@/components/site/TabBar';
import { useHashTab } from '@/components/site/hash-tab';
import { weekLabel, shiftWeek } from '@/lib/nfl/week';
import { NflMatchups, NflList, NflBigGames, NflTightEnds } from './NflBoards';
import NflSources from './NflSources';
import { BoardMispriced } from '@/components/picks/Mispriced';
import { nflMispricedRows, NFL_MISPRICED_SKIP } from '@/lib/nfl/mispriced';
import { labelOf as nflLabelOf } from '@/lib/nfl/markets';
import NflPlayer from './NflPlayer';
import PlayerSearch from '@/components/picks/PlayerSearch';
import { nflSearchList } from '@/lib/picks/player-search';
import { teamLogo } from '@/lib/nfl/teams';
import { headshotUrl } from '@/lib/nfl/espn';

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');
const MARKET_WORD = { pass_yds: 'pass yds', rush_yds: 'rush yds', rec_yds: 'rec yds', receptions: 'rec', anytime_td: 'TD' };
const moveText = (m) => (m.market === 'anytime_td' ? `${Math.round(m.from * 100)}% → ${Math.round(m.to * 100)}%` : `${m.from} → ${m.to}`);
const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '');

// Vincent, 2026-11-01: "way too complicated … I just need a simple list of games and per game, players listed with their
// ladders": the games first, the same lists across the week, the data sources last. The Best plays board (EV, juice, the
// floors) and the shuffle are off the NFL page; their routes and components stay.
// The tabs as pills, a sportsbook's games page the form (Vincent, the same day). The Lean tab (NflLeans.jsx) is hidden since
// 2026-12-27: 44.8% of 576 lines landed live. Its rows are still logged and graded (GET /api/nfl/leans).
const TABS = [
  ['matchups', 'Games'],
  ['mispriced', 'Mispriced'],
  ['tds', 'TDs'],
  ['passing', 'Pass Yards'],
  ['receiving', 'Receiving Yards'],
  ['rushing', 'Rushing Yards'],
  ['te', 'Tight Ends'],
  ['big', 'Big games'],
  ['sources', 'Data sources'],
];
const LIST_TABS = [['matchups', null], ['mispriced', 'mispriced'], ['tds', 'td'], ['passing', 'passing'], ['receiving', 'receiving'], ['rushing', 'rushing'], ['te', 'te'], ['big', 'big']];
const TAB_KEYS = TABS.map(([key]) => key);
// Historical priced-board results describe the old engine, not the new projection source.
const NFL_MISPRICED_RECORD = [
  'Updated projections: passing, rushing and receiving yards, receptions and the four TD scorer markets. Other markets retain the original model. Covered lines without a valid forecast (including whole-number lines that can push) are omitted.',
  'Original model, weeks 6–14: 3,536 positive-edge plays, 38.8% predicted vs 29.0% actual, −16.9% per unit. The updated probabilities have not yet been validated on future games.',
];
const keyOf = (w) => (w ? `${w.season}|${w.week}|${w.type}` : '');

/**
 * The NFL page, six hash tabs over one week picker: Games (the week's games, each opening on its TDs, pass, receiving and
 * rushing lists), the same four lists across the week (lib/nfl/projections.js) and Data sources (the cheat sheets, the pulls).
 */
export default function NflApp({ email }) {
  const [tab, mounted] = useHashTab(TAB_KEYS, 'matchups');
  const [wk, setWk] = useState(null);     // { season, week, type }
  const [board, setBoard] = useState(null);
  const [err, setErr] = useState('');
  const [savedAt, setSavedAt] = useState(null);   // the board shown is this browser's saved copy, from then
  const [read] = useState(() => boardLoader('nfl'));
  const [busy, setBusy] = useState(false);
  const [inj, setInj] = useState({ busy: false, msg: '', changes: null });

  // As the NBA page (components/nba/NbaApp.jsx): the loads are numbered and the newest wins (the injuries pull and Data
  // sources reload on their own), only its answer is drawn, only it clears `busy`. `on` holds the week on the page and
  // the week a load in flight asked for, so a pull that ends after the user moved on leaves the page where it is (`still`).
  const seq = useRef(0);
  const on = useRef({ shown: '', asked: null });
  // The fetch sets state only in its callbacks, so the first load can run from the effect.
  const load = useCallback((w) => {
    const mine = ++seq.current;
    on.current.asked = keyOf(w);
    const q = w ? `?season=${w.season}&week=${w.week}&type=${w.type}` : '';
    const show = (j, at) => { if (mine !== seq.current) return; on.current.shown = keyOf(j); setSavedAt(at); setBoard(j); setWk({ season: j.season, week: j.week, type: j.type }); };
    return read(`/api/nfl/picks${q}`, { first: !w, onSaved: show })
      .then((j) => show(j, null))
      .catch((e) => { if (mine === seq.current) setErr(`Couldn’t load the week: ${e.message}`); })
      .finally(() => { if (mine === seq.current) { on.current.asked = null; setBusy(false); } });
  }, [read]);
  const still = useCallback((w) => (on.current.asked ?? on.current.shown) === keyOf(w), []);
  useEffect(() => { load(null); }, [load]);
  const go = (w) => { setBusy(true); setErr(''); load(w); };
  // ESPN's injury feed read now (it is read every 20 minutes on its own while the week has a game to play): the board's
  // projections follow it (the out off the lists, their teammates' without splits and vacated lifts in), then the week
  // reloads and the head says who changed status and which projections moved. Its answer names its week when the page
  // has moved on to another, and then reloads nothing.
  const pullInjuries = async () => {
    const pulled = wk;
    const src = (what) => (still(pulled) ? what : `${what} (${weekLabel(pulled)})`);
    setInj({ busy: true, msg: '', changes: null });
    try {
      const res = await fetch(`/api/nfl/refresh?only=injuries&season=${pulled.season}&week=${pulled.week}&type=${pulled.type}`, { method: 'POST', cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`);
      const c = j.changes?.counts || {};
      const read = j.injuries?.fetched ? `read ${fmtTime(j.injuries.fetchedAt)}, ${j.injuries.rows} listed league-wide` : 'not read again (the week is played, or ESPN did not answer): the stored copy stands';
      const what = c.status || c.moved
        ? [c.out ? `${c.out} now out` : null, c.dtd ? `${c.dtd} now questionable / doubtful` : null, c.back ? `${c.back} back in` : null, `${c.moved} projection${c.moved === 1 ? '' : 's'} moved`].filter(Boolean).join(' · ')
        : 'no change to the board';
      setInj({ busy: false, msg: `${src('ESPN injuries')} ${read}: ${what}.`, changes: c.status || c.moved ? j.changes : null });
      if (still(pulled)) go(pulled);
    } catch (e) { setInj({ busy: false, msg: `${src('Injuries')}: ${e.message}`, changes: null }); }
  };

  // The head's player search (Vincent, 2026-11-01: "I should be able to search on players for both nba and nfl"): the week's
  // projection rows, a pick opening his panel.
  const searchList = useMemo(() => nflSearchList(board), [board]);
  const [found, setFound] = useState(null);
  const games = board?.games || [];
  const span = games.length ? `${fmtDay(games[0].date)} – ${fmtDay(games[games.length - 1].date)}` : '';
  const finals = games.filter((g) => g.final).length;
  const src = board?.sources;

  // The week head, the same on both tabs: the week and its figures, the picker.
  const head = () => (
    <div className="nhlx-today-head">
      <div>
        <div className="nhlx-today-date">{wk ? `${weekLabel(wk)} · ${wk.season}` : 'Loading…'}</div>
        <div className="nhlx-auto-sub">
          <SavedNote at={savedAt} failed={!!err} />
          {board ? [`${games.length} game${games.length === 1 ? '' : 's'}`, span, finals ? `${finals} final` : null, src?.sheets?.length ? `${src.sheets.length} cheat sheet${src.sheets.length === 1 ? '' : 's'}` : null, src?.propfinder ? `PropFinder ${fmtDay(src.propfinder.at)} ${fmtTime(src.propfinder.at)}` : 'PropFinder not pulled', board.injuriesFetchedAt ? `injuries ${fmtTime(board.injuriesFetchedAt)}` : null, board.byes?.length ? `bye: ${board.byes.join(', ')}` : null].filter(Boolean).join(' · ') : ''}
        </div>
      </div>
      <div className="nhlx-auto-actions">
        {searchList.length ? <PlayerSearch players={searchList} teamLogo={teamLogo} headshotUrl={headshotUrl} placeholder="Search a player this week" onPick={(p) => setFound(p.ref)} /> : null}
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !wk} onClick={() => go(shiftWeek(wk, -1))} aria-label="Previous week">‹</button>
        <span className="ir-nfl-weekpick">{wk ? weekLabel(wk) : ''}</span>
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !wk} onClick={() => go(shiftWeek(wk, 1))} aria-label="Next week">›</button>
        <button type="button" className="nhlx-btn nhlx-btn-sm" disabled={inj.busy || busy || !wk} onClick={pullInjuries} title="Read ESPN's injury report now and rebuild the projections on it (it is read every 20 minutes on its own while the week has a game to play)">{inj.busy ? 'Pulling…' : 'Pull injuries'}</button>
        {/* Open without a week too: after a failed first load it asks for this week again. */}
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={busy} onClick={() => go(wk)}>{busy ? 'Loading…' : 'Reload'}</button>
      </div>
    </div>
  );

  // What the last "Pull injuries" changed: who moved between In / DTD / Out, the projections that moved with them.
  const injNote = () => (inj.msg ? (
    <div className="nhlx-auto-msg">
      <p>{inj.msg}</p>
      {inj.changes ? (
        <details className="ir-nfl-injdiff">
          <summary>What changed</summary>
          {inj.changes.status.length ? (
            <ul>
              {inj.changes.status.map((s) => (
                <li key={`${s.team}|${s.name}`}><strong>{s.name}</strong> ({s.team}{s.pos ? ` ${s.pos}` : ''}): {s.from} → {s.to}{s.injury ? ` · ${s.injury}` : ''}{s.detail ? `, ${s.detail}` : ''}</li>
              ))}
            </ul>
          ) : null}
          {inj.changes.moved.length ? (
            <ul>
              {inj.changes.moved.slice(0, 15).map((m) => (
                <li key={`${m.team}|${m.name}|${m.market}`}>{m.name} ({m.team}) {MARKET_WORD[m.market] || m.market}: {moveText(m)}</li>
              ))}
              {inj.changes.moved.length > 15 ? <li>… and {inj.changes.moved.length - 15} more</li> : null}
            </ul>
          ) : null}
        </details>
      ) : null}
    </div>
  ) : null);

  return (
    <>
      <SiteHeader sport="NFL" nav={<SportNav />} right={<><span className="nhlx-user">{email}</span><ThemeToggle /><SignOutButton /></>} />
      <main>
        <TabBar tabs={TABS} tab={tab} pills />

        {LIST_TABS.map(([key, kind]) => (
          <section key={key} className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id={key} role="tabpanel" aria-labelledby={`tab-${key}`} hidden={tab !== key}>
            <div className="nhlx-wrap">
              <section className="nhlx-pk" aria-label={TABS.find(([k]) => k === key)[1]}>
                {head()}
                {injNote()}
                {err ? <div className="nhlx-alert">{err}</div> : null}
                {mounted(key) ? (board ? (kind === 'mispriced' ? <BoardMispriced board={board} labelOf={nflLabelOf} logoOf={teamLogo} record={NFL_MISPRICED_RECORD} yesLabel="TD scorer" skip={NFL_MISPRICED_SKIP} rowBuilder={nflMispricedRows} gameFilter forecastSources={!!board.projections?.constants?.FORECAST_V2} /> : kind === 'big' ? <NflBigGames board={board} /> : kind === 'te' ? <NflTightEnds board={board} /> : kind ? <NflList board={board} kind={kind} /> : <NflMatchups board={board} />) : !err ? <div className="nhlx-empty">Loading the week…</div> : null) : null}
              </section>
            </div>
          </section>
        ))}

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="sources" role="tabpanel" aria-labelledby="tab-sources" hidden={tab !== 'sources'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Data sources">
              {head()}
              {injNote()}
              {err ? <div className="nhlx-alert">{err}</div> : null}
              {wk ? <NflSources wk={wk} stamp={board} onChange={() => go(wk)} /> : null}
            </section>
          </div>
        </section>
      </main>
      {found ? <NflPlayer row={found} onClose={() => setFound(null)} /> : null}
      <footer className="nhlx-footer">
        <div className="nhlx-wrap">
          <span>ideareels · NFL picks</span>
          <span>Schedule, box scores and injuries from ESPN · lines, logs and defense tables from PropFinder</span>
        </div>
      </footer>
    </>
  );
}
