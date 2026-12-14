'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SiteHeader from '@/components/nhl/SiteHeader';
import SignOutButton from '@/components/nhl/SignOutButton';
import ThemeToggle from '@/components/nhl/ThemeToggle';
import SportNav from '@/components/site/SportNav';
import TabBar from '@/components/site/TabBar';
import { useHashTab } from '@/components/site/hash-tab';
import NbaGuide from './NbaGuide';
import NbaSources from './NbaSources';
import NbaSearch from './NbaSearch';
import NbaFirstBasket from './NbaFirstBasket';
import NbaBigGames from './NbaBigGames';
import NbaOutBoosts from './NbaOutBoosts';
import { BoardMispriced } from '@/components/picks/Mispriced';
import { labelOf as nbaLabelOf } from '@/lib/nba/markets';
import { teamLogo as nbaLogo } from '@/lib/nba/teams';
import { NbaGames, NbaStatList, useNbaShuffles } from './NbaGames';

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');
const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '');
const fmtDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

// The NBA page laid out as the NFL's (Vincent, 2026-11-01: "for nba, I need the same layout as nfl with as addition the
// propfinder tables for each game when clicking on the game"): plain tabs drawn as pills — the games first, each opening
// on PropFinder's tables and its players' ladders, the same lists across the night per stat, the big games, the first
// basket and the data sources. The Best plays board (EV, juice, the floors), the Boards, the Cheat sheet and the Shuffle
// tabs are off the page; their components and routes stay, and an old #board / #shuffle link opens Games.
const TABS = [
  ['matchups', 'Games'],
  ['pts', 'Points'],
  ['reb', 'Rebounds'],
  ['ast', 'Assists'],
  ['tpm', 'Threes'],
  ['pra', 'PRA'],
  ['mispriced', 'Mispriced'],
  ['big', 'Big games'],
  ['out', 'Teammates out'],
  ['firstbasket', 'First basket'],
  ['guide', 'Cheat sheet'],
  ['sources', 'Data sources'],
];
const STAT_TABS = ['pts', 'reb', 'ast', 'tpm', 'pra'];
const TAB_KEYS = TABS.map(([key]) => key);
// What the evidence behind the market read says (docs/audits/2026-12-14-nba-beat-the-books.md), above the Mispriced table;
// the closing-line log's own line (GET /api/nba/clv `record`, lib/picks/clv.js) follows it once a logged pick has a close.
const NBA_MISPRICED_RECORD = 'Why Ours leans on the books: over Nov 14 – Dec 13 the model alone was worth about a third of its disagreement with the price. On Dec 14, prices 2–4 points over the morning consensus kept +2.0 points at the evening’s (73% beat the close); the average book price lost 6.7%.';
const LINEUP_POLL_MS = 5 * 60 * 1000;   // the open page's look for confirmed lineups

/**
 * The NBA page, pill tabs over one date picker: Games (the night's games, each opening on PropFinder's tables for both
 * teams and the players' ladders per stat), the same ladders across the night per stat, Big games, First basket and
 * Data sources (the cheat sheets, the pulls).
 */
export default function NbaApp({ email }) {
  const [tab, mounted] = useHashTab(TAB_KEYS, 'matchups');
  const [date, setDate] = useState('');
  const [board, setBoard] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pull, setPull] = useState({ busy: false, msg: '' });
  const [gameId, setGameId] = useState('');   // the game picked in the head's dropdown ('' = every game; Vincent, 2026-10-31)
  // The closing-line log's line for the Mispriced tab (GET /api/nba/clv: the last 14 nights' best bets against the close),
  // read once the tab opens; nothing shows while it loads or before a logged pick has a close.
  const [clvLine, setClvLine] = useState(null);
  const clvOpen = mounted('mispriced');
  useEffect(() => {
    if (!clvOpen) return undefined;
    let live = true;
    fetch('/api/nba/clv', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).then((j) => { if (live && j?.record) setClvLine(j.record); }).catch(() => {});
    return () => { live = false; };
  }, [clvOpen]);

  // The loads are numbered and the newest wins (the date box fires a change per valid date typed; the override and the
  // pulls reload on their own): only its answer is drawn, only it clears `busy`. `on` holds the day on the page and the
  // day a load in flight asked for, so a pull that ends after the user moved on leaves the page where it is (`still`).
  const seq = useRef(0);
  const on = useRef({ shown: '', asked: null });
  // The fetch sets state only in its callbacks, so the first load can run from the effect.
  const load = useCallback((d) => {
    const mine = ++seq.current;
    on.current.asked = d || '';
    return fetch(`/api/nba/picks${d ? `?date=${d}` : ''}`, { cache: 'no-store' })
      .then(async (res) => { const j = await res.json(); if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`); return j; })
      .then((j) => { if (mine !== seq.current) return; on.current.shown = j.date; setBoard(j); setDate(j.date); setGameId((cur) => (cur && (j.games || []).some((g) => g.id === cur) ? cur : '')); })
      .catch((e) => { if (mine === seq.current) setErr(`Couldn’t load the slate: ${e.message}`); })
      .finally(() => { if (mine === seq.current) { on.current.asked = null; setBusy(false); } });
  }, []);
  const still = useCallback((d) => (on.current.asked ?? on.current.shown) === d, []);
  useEffect(() => { load(''); }, [load]);
  // An injury override set on a card (POST /api/nba/injuries): the board reads the pull through it, so reload the day.
  useEffect(() => {
    const onMark = (e) => { const d = e.detail?.date || date; if (d && still(d)) load(d); };
    window.addEventListener('nba:injury-override', onMark);
    return () => window.removeEventListener('nba:injury-override', onMark);
  }, [load, still, date]);
  // While a game is still to start and a five is not confirmed, the open page reads the board again every 5 minutes (the
  // server's watch reads RotoWire as often, lib/schedule-jobs.js WATCHES): "Lineup confirmed" arrives without a reload
  // (Vincent, 2026-12-06). A hidden tab waits; it reads once when it is shown again.
  const awaiting = useMemo(() => {
    const teams = board?.lineups?.teams;
    if (!teams) return false;
    return (board.games || []).some((g) => !g.final && (!g.state || g.state === 'pre') && [g.away, g.home].some((t) => teams[t] && teams[t].status !== 'confirmed'));
  }, [board]);
  useEffect(() => {
    if (!awaiting || !date) return undefined;
    let last = Date.now();
    const look = () => { if (document.visibilityState !== 'visible' || Date.now() - last < LINEUP_POLL_MS - 1000 || !still(date)) return; last = Date.now(); load(date); };
    const id = setInterval(look, LINEUP_POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', look); };
  }, [awaiting, date, load, still]);
  const go = (d) => { setBusy(true); setErr(''); load(d); };
  // A pull's answer names its night when the page has moved on to another.
  const named = (source, d) => (still(d) ? source : `${source} (${fmtDate(d)})`);
  // The PropFinder pull from the board head (the same call as under Data sources): lines, logs, defenses and depth charts for the night.
  const pullNow = async () => {
    const pulled = date;
    setPull({ busy: true, msg: '' });
    try {
      const res = await fetch(`/api/nba/refresh?only=propfinder&date=${pulled}&force=1`, { method: 'POST', cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`);
      const p = j.propfinder || {};
      const src = named('PropFinder', pulled);
      setPull({ busy: false, msg: p.ok ? `${src}: ${p.players} players, ${p.withProps} with lines, ${p.defenseTeams} defenses, ${p.depthCharts ?? 0} depth charts.` : `${src}: ${p.skipped || p.error || 'not pulled'}` });
      if (still(pulled)) go(pulled);
    } catch (e) { setPull({ busy: false, msg: `${named('PropFinder', pulled)}: ${e.message}` }); }
  };
  // RotoWire's starting lineups read now (Vincent, 2026-11-13: "a button to pull the rotowire nba lineups"); the scheduled
  // reads come every 5 minutes before the tips (the server's watch). RotoWire lists tonight alone.
  const [luBusy, setLuBusy] = useState(false);
  const pullLineups = async () => {
    const pulled = date;
    setLuBusy(true);
    setPull((p) => ({ ...p, msg: '' }));
    let msg;
    try {
      const res = await fetch(`/api/nba/refresh?only=lineups&date=${pulled}`, { method: 'POST', cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`);
      const l = j.lineups || {};
      const read = l.at ? ` (read ${fmtTime(l.at)})` : '';
      const src = named('RotoWire', pulled);
      msg = !l.live ? `${src}: lineups are read for tonight's games before tip only${l.teams ? `; the last read${read} stays` : ''}.`
        : l.fetched ? `${src}: ${l.teams} teams, ${l.confirmed} lineup${l.confirmed === 1 ? '' : 's'} confirmed.`
          : `${src}: the read failed${l.teams ? `; the last read${read} stays` : ''}.`;
      if (l.fetched && still(pulled)) go(pulled);
    } catch (e) { msg = `${named('RotoWire', pulled)}: ${e.message}`; }
    setLuBusy(false);
    setPull((p) => ({ ...p, msg }));
  };
  const shift = (n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); go(d.toISOString().slice(0, 10)); };
  const pretty = date ? new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';

  // The slate's shuffle per stat, read again with every load of the board (Reload, the pulls, an injury override) and
  // shared by Games and the stat tabs (the ladders' round marks).
  const shuffles = useNbaShuffles(board?.games?.length ? date : null, board);
  const games = board?.games || [];
  const finals = games.filter((g) => g.final).length;
  const src = board?.sources;

  // The slate head, the same on every tab: the date and its figures, the picker, the PropFinder pull; on the board
  // the game dropdown first (the Matchups tab's `nhlx-mu-gamepick`; Vincent, 2026-10-31: "I need to be able to
  // select the games from a dropdown on top of the screen"), a pick showing that game alone with its plays.
  const head = ({ games: withGames = false } = {}) => (
    <div className="nhlx-today-head">
      <div>
        <div className="nhlx-today-date">{pretty || 'Loading…'}</div>
        <div className="nhlx-auto-sub">
          {board ? [`${games.length} game${games.length === 1 ? '' : 's'}`, finals ? `${finals} final` : null, src?.sheets?.length ? `${src.sheets.length} cheat sheet${src.sheets.length === 1 ? '' : 's'}` : null, src?.propfinder ? `PropFinder ${fmtDay(src.propfinder.at)} ${fmtTime(src.propfinder.at)}` : 'PropFinder not pulled'].filter(Boolean).join(' · ') : ''}
        </div>
      </div>
      <div className="nhlx-auto-actions">
        {/* Search a player on the slate (Vincent, 2026-11-01): a pick opens his card. */}
        {board ? <NbaSearch board={board} /> : null}
        {withGames ? (
          <select className="nhlx-input nhlx-input-sm nhlx-mu-gamepick" value={gameId} onChange={(e) => { setGameId(e.target.value); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-label="Game" disabled={!games.length}>
            <option value="">All games{games.length ? ` (${games.length})` : ''}</option>
            {games.map((g) => (
              <option key={g.id} value={String(g.id)}>{g.away} @ {g.home}{g.final ? ` · final ${g.awayScore}–${g.homeScore}` : g.state === 'in' ? ` · live ${g.awayScore}–${g.homeScore}` : g.date ? ` · ${fmtTime(g.date)}` : ''}</option>
            ))}
          </select>
        ) : null}
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(-1)} aria-label="Previous day">‹</button>
        <input type="date" className="nhlx-input nhlx-input-sm" value={date} onChange={(e) => e.target.value && go(e.target.value)} aria-label="Slate date" />
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(1)} aria-label="Next day">›</button>
        {/* Reload stays open after a failed first load (no date yet): go('') asks for today's slate again. */}
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={busy || (!date && !err)} onClick={() => go(date)}>{busy ? 'Loading…' : 'Reload'}</button>
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={luBusy || busy || !date} onClick={pullLineups} title="Read RotoWire's starting lineups now (expected until confirmed; the board reads them every 10 minutes before tip)">{luBusy ? 'Pulling…' : 'Pull lineups'}</button>
        <button type="button" className="nhlx-btn nhlx-btn-sm" disabled={pull.busy || busy || !date} onClick={pullNow} title="Pull tonight's lines, logs, defense tables and depth charts from PropFinder now (the scheduled run does it at 9:47 AM and 5:23 PM ET)">{pull.busy ? 'Pulling…' : 'Pull PropFinder'}</button>
      </div>
    </div>
  );
  // Under the head on every tab that draws it: the last pull's answer and the slate's load error.
  const notes = () => (
    <>
      {pull.msg ? <p className="nhlx-auto-msg">{pull.msg}</p> : null}
      {err ? <div className="nhlx-alert">{err}</div> : null}
    </>
  );

  return (
    <>
      <SiteHeader sport="NBA" nav={<SportNav />} right={<><span className="nhlx-user">{email}</span><ThemeToggle /><SignOutButton /></>} />
      <main>
        <TabBar tabs={TABS} tab={tab} pills />

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="matchups" role="tabpanel" aria-labelledby="tab-matchups" hidden={tab !== 'matchups'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Games">
              {head({ games: true })}
              {notes()}
              {board ? <NbaGames board={board} shuffles={shuffles} game={gameId || null} /> : !err ? <div className="nhlx-empty">Loading the slate…</div> : null}
            </section>
          </div>
        </section>

        {STAT_TABS.map((key) => (
          <section key={key} className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id={key} role="tabpanel" aria-labelledby={`tab-${key}`} hidden={tab !== key}>
            <div className="nhlx-wrap">
              <section className="nhlx-pk" aria-label={TABS.find(([k]) => k === key)[1]}>
                {head()}
                {notes()}
                {mounted(key) ? (board ? <NbaStatList board={board} shuffles={shuffles} market={key} /> : !err ? <div className="nhlx-empty">Loading the slate…</div> : null) : null}
              </section>
            </div>
          </section>
        ))}

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="mispriced" role="tabpanel" aria-labelledby="tab-mispriced" hidden={tab !== 'mispriced'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Mispriced">
              {head()}
              {notes()}
              {mounted('mispriced') ? (board ? <BoardMispriced board={board} labelOf={nbaLabelOf} logoOf={nbaLogo} record={[NBA_MISPRICED_RECORD, clvLine]} marketOnly /> : !err ? <div className="nhlx-empty">Loading the slate…</div> : null) : null}
            </section>
          </div>
        </section>

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="big" role="tabpanel" aria-labelledby="tab-big" hidden={tab !== 'big'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Big games">
              {head({ games: true })}
              {notes()}
              {mounted('big') ? (board ? <NbaBigGames board={board} game={gameId || null} /> : !err ? <div className="nhlx-empty">Loading the slate…</div> : null) : null}
            </section>
          </div>
        </section>

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="out" role="tabpanel" aria-labelledby="tab-out" hidden={tab !== 'out'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Teammates out">
              {head({ games: true })}
              {notes()}
              {mounted('out') ? (board ? <NbaOutBoosts board={board} game={gameId || null} /> : !err ? <div className="nhlx-empty">Loading the slate…</div> : null) : null}
            </section>
          </div>
        </section>

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="firstbasket" role="tabpanel" aria-labelledby="tab-firstbasket" hidden={tab !== 'firstbasket'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="First basket">
              {head()}
              {notes()}
              {mounted('firstbasket') && date ? <NbaFirstBasket date={date} stamp={board} /> : null}
            </section>
          </div>
        </section>

        {/* The cheat sheet (Vincent, 2026-11-04): what predicts rebounds, assists and threes, and what to ignore. */}
        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="guide" role="tabpanel" aria-labelledby="tab-guide" hidden={tab !== 'guide'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Cheat sheet">
              <NbaGuide />
            </section>
          </div>
        </section>

        <section className="nhlx-bench nhlx-tabpanel ir-nfl-panel" id="sources" role="tabpanel" aria-labelledby="tab-sources" hidden={tab !== 'sources'}>
          <div className="nhlx-wrap">
            <section className="nhlx-pk" aria-label="Data sources">
              {head()}
              {notes()}
              {date ? <NbaSources date={date} stamp={board} onChange={() => { if (still(date)) go(date); }} /> : null}
            </section>
          </div>
        </section>
      </main>
      <footer className="nhlx-footer">
        <div className="nhlx-wrap">
          <span>ideareels · NBA picks</span>
          <span>Schedule, box scores and injuries from ESPN · lines, logs and defense tables from PropFinder</span>
        </div>
      </footer>
    </>
  );
}
