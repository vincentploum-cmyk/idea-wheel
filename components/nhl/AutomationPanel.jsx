'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Slots the automation can fill, in upload-grid order.
export const AUTO_SLOTS = [
  { key: 'season', label: 'Season matchups', source: 'PropFinder · API or folder sync' },
  { key: 'l5', label: 'L5 matchups', source: 'PropFinder · API or folder sync' },
  { key: 'lineups', label: 'Lineups', source: 'the position snapshot (beat writers, NHL.com previews, Daily Faceoff)' },
  { key: 'hist', label: 'Historical profiles', source: 'NHL API box scores' },
  { key: 'playerStats', label: 'Home / away stats', source: 'NHL API play-by-play' },
  { key: 'pace', label: 'Pace', source: 'MoneyPuck team pace (attempts for + against per 60)' },
  { key: 'rankings', label: 'Defense rankings', source: 'PropFinder defense blocks' },
  { key: 'boxScores', label: 'Box scores', source: 'NHL API (after games end)' },
];

function fmt(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function slotDetail(key, v) {
  if (!v) return null;
  if (key === 'season' || key === 'l5') return `${v.name} · ${fmt(v.receivedAt)}`;
  if (key === 'lineups') {
    return v.complete
      ? `${v.games}/${v.of} games · ${fmt(v.fetchedAt)}`
      : `${v.games}/${v.of} games so far · held back until both teams of every game have lines (the model skips players missing from the lineups)`;
  }
  if (key === 'boxScores') return `${v.games} games · ${fmt(v.fetchedAt)}`;
  if (key === 'rankings') return `${v.teams} teams · ${fmt(v.updatedAt)}`;
  if (key === 'pace') return `${v.teams} teams · MoneyPuck ${v.year ? `${v.year}-${String(v.year + 1).slice(2)}` : ''} · ${fmt(v.updatedAt)}`;
  return `through ${v.asOf}`;
}

/** "Last automatic run started 11:43 PM: saved (291 players)." or how far a dead one got. */
function attemptText(a) {
  const when = fmt(a.startedAt);
  if (a.finishedAt && a.runId) return `Last automatic run started ${when}: saved${a.players ? ` (${a.players} players)` : ''}${a.peakRssMb ? `, peak memory ${a.peakRssMb} MB` : ''}.`;
  if (a.finishedAt) return `Last automatic run started ${when}: ${a.error ? `failed (${a.error})` : `skipped (${a.skipped || 'no reason recorded'})`}.`;
  const last = a.stages?.[a.stages.length - 1];
  return `Last automatic run started ${when} did not finish${last ? `; it got as far as "${last.name}" at ${last.rssMb} MB` : ' before its first step'}. The process was probably restarted; it is retried on the next deploy or when the lines change.`;
}

async function post(url) {
  const res = await fetch(url, { method: 'POST' });
  let j = {};
  try { j = await res.json(); } catch {}
  if (!res.ok || j.ok === false) throw new Error(j.error || j.detail || `${res.status} ${res.statusText}`);
  return j;
}

const num = (v) => Number(v || 0).toLocaleString();

/** The stored sources the morning run keeps fresh, as one line each, from /api/nhl/data/setup. */
function healthRows(h) {
  if (!h) return [];
  const st = h.steps;
  const season = (s) => `${s.slice(0, 4)}-${s.slice(6)}`;
  return [
    {
      key: 'rosters', label: 'Rosters', ok: st.rosters.done, action: 'rosters',
      text: st.rosters.teams
        ? `${st.rosters.teams} teams, ${num(st.rosters.players)} players · ${fmt(st.rosters.at)}${st.rosters.incomplete.length ? ` · incomplete: ${st.rosters.incomplete.join(', ')}` : ''}${st.rosters.failed.length ? ` · failed: ${st.rosters.failed.join(', ')}` : ''}`
        : 'Nothing loaded yet',
    },
    {
      key: 'media', label: 'Logos & photos', ok: st.media.done, action: st.media.done ? null : 'media',
      text: `${num(st.media.logos)} logos, ${num(st.media.headshots)} photos${st.media.remaining ? ` · ${num(st.media.remaining)} still to copy` : ''}`,
    },
    {
      key: 'history', label: 'Game history', ok: st.history.done, action: 'history',
      text: `${season(st.history.previous.season)}: ${num(st.history.previous.games)} games (a full season is ~1,312) · ${season(st.history.current.season)}: ${num(st.history.current.games)}${st.history.current.last ? ` through ${st.history.current.last}` : ''}`,
    },
    {
      key: 'league', label: 'League tables', ok: st.league.done,
      text: st.league.teams ? `${st.league.teams} teams · ${fmt(st.league.updatedAt)}` : 'Not loaded yet',
    },
    {
      key: 'moneypuck', label: 'MoneyPuck', ok: st.moneypuck.done, action: 'moneypuck',
      text: st.moneypuck.teams
        ? `${st.moneypuck.teams} teams · ${fmt(st.moneypuck.updatedAt)}${st.moneypuck.splits ? ` · home/away splits from ${num(st.moneypuck.splits.rows)} game rows, ${fmt(st.moneypuck.splits.updatedAt)}` : ' · no home/away splits yet'}`
        : 'Not loaded yet',
    },
    {
      key: 'shotpropz', label: 'ShotPropz', ok: st.shotpropz?.done ?? false, action: 'shotpropz',
      text: st.shotpropz?.teams
        ? `${st.shotpropz.teams} teams · ${st.shotpropz.pages} of 12 boards (offense / defense × all / home / away × season / last 10) · pulled ${fmt(st.shotpropz.updatedAt)}${st.shotpropz.pageUpdated ? ` · site updated ${st.shotpropz.pageUpdated}` : ''}${st.shotpropz.failed?.length ? ` · failed: ${st.shotpropz.failed.map((f) => `${f.board} ${f.location} ${f.span}`).join(', ')}` : ''}`
        : 'Not pulled yet · the team offense and defense boards behind the matchup profile',
    },
  ];
}

/** The repair button of a stored-data row (history has its own two). */
export function fixLabel(action) {
  return { rosters: 'Update now', media: 'Copy missing', shotpropz: 'Pull the boards', moneypuck: 'Load game logs' }[action] || 'Load';
}

/**
 * What a slate load asks of the model: run it or not, replay a saved run or not, and the meta its summary carries.
 * A past slate is run for viewing and never saved (`noSave`, read by NhlApp.onRunComplete): a run saved after the
 * games would replace the pre-game run that date's rinks and Best bets read, the rule `autoRunModel` keeps on the
 * server (lib/nhl-data/autorun.js). `status` is /api/nhl/data/status, `files` the slot files fetched.
 */
export function autoLoadRequest(status, runs, files, { runIfReady = true } = {}) {
  const s = status;
  const ready = !!(files.season && files.l5);
  const autoKey = [s.date, s.slots.season?.receivedAt, s.slots.l5?.receivedAt, s.slots.lineups?.fetchedAt, s.slots.boxScores?.fetchedAt].join('|');
  const existing = (runs || []).find((r) => r.autoKey === autoKey) || null;
  const past = !!(s.date && s.today && s.date < s.today);
  return { ready, existing, run: ready && runIfReady, runId: existing?.id || null, meta: { autoKey, source: 'auto', ...(past ? { noSave: true } : {}) } };
}

async function fetchSlotFile(slot, date) {
  const res = await fetch(`/api/nhl/data/file?slot=${slot}&date=${date}`, { cache: 'no-store' });
  if (!res.ok) return null;
  const blob = await res.blob();
  const name = decodeURIComponent(res.headers.get('X-File-Name') || `${slot}-${date}.xlsx`);
  return new File([blob], name, { type: blob.type });
}

// `holdAuto`: the slate date of a run Run history is opening into Best bets as this panel mounts ('' when the run
// has none), else null. Read once, at the first visit.
export default function AutomationPanel({ runs, onLoad, busy: parentBusy, holdAuto = null }) {
  const [date, setDate] = useState('');
  const [status, setStatus] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [backfill, setBackfill] = useState({ from: '', to: '', running: false, done: 0, total: 0, log: '' });
  const [health, setHealth] = useState(null);
  const [healthMsg, setHealthMsg] = useState('');
  const [fixing, setFixing] = useState('');
  const cancelFix = useRef(false);
  const autoStarted = useRef(false);
  const held = useRef(holdAuto);
  const cancelBackfill = useRef(false);
  // Every slate load takes a number and only the newest one writes (as NhlApp's loadBoard): the date field stays
  // live while a load runs (typing a day fires a change per digit), so an earlier, slower load must not hand the
  // model its slate after a later pick.
  const slateSeq = useRef(0);

  // `current` says whether the caller still wants the answer (a superseded slate load does not).
  const loadStatus = useCallback(async (d, current = () => true) => {
    const res = await fetch(`/api/nhl/data/status${d ? `?date=${d}` : ''}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const s = await res.json();
    if (!current()) return s;
    setStatus(s);
    if (!d) setDate(s.date);
    return s;
  }, []);

  const loadSlate = useCallback(async (d, { runIfReady = true } = {}) => {
    const mine = ++slateSeq.current;
    const current = () => slateSeq.current === mine;
    setBusy(true);
    setMsg('Loading inputs…');
    try {
      const s = await loadStatus(d, current);
      if (!current()) return;
      const usable = (k) => !!s.slots[k] && (k !== 'lineups' || s.slots[k].complete);
      const available = AUTO_SLOTS.filter((x) => usable(x.key)).map((x) => x.key);
      const entries = await Promise.all(available.map(async (k) => [k, await fetchSlotFile(k, s.date)]));
      if (!current()) return;
      const files = Object.fromEntries(entries.filter(([, f]) => f));
      const { ready, existing, run, runId, meta } = autoLoadRequest(s, runs, files, { runIfReady });
      onLoad({ files, run, runId, meta, autoSlots: files });
      setMsg(ready && existing ? 'Reopened your saved run for this slate.' : '');
    } catch (err) {
      if (current()) setMsg(`Couldn’t load automatic inputs: ${err.message}`);
    } finally {
      // A superseded load does not release the buttons while the newest is still running.
      if (current()) setBusy(false);
    }
  }, [loadStatus, onLoad, runs]);

  // First visit: pull whatever the automation has for today. Not when the visit is Run history opening a saved
  // slate ("Open slate" switches to this tab): today's load always started after it and replaced the opened run, so
  // the panel then only shows that slate's date and status and hands the model nothing.
  useEffect(() => {
    if (autoStarted.current || runs === null) return;
    autoStarted.current = true;
    if (held.current != null) {
      if (held.current) setDate(held.current);
      loadStatus(held.current).catch(() => {});
      return;
    }
    loadSlate('', { runIfReady: true });
  }, [runs, loadSlate, loadStatus]);

  // The two server pulls reload the slate they were pressed on, unless a slate load started meanwhile (the date field
  // stays live): the reload put the earlier date back over the one picked, and the pull's reload ran the model on it.
  // `pressed` is slateSeq at the press; a moved number means the panel has gone on, and that load owns msg and busy.
  const refreshNow = async () => {
    const pressed = slateSeq.current;
    const moved = () => slateSeq.current !== pressed;
    setBusy(true);
    setMsg('Pulling fresh NHL data…');
    try {
      const res = await fetch(`/api/nhl/data/refresh?date=${date}`, { method: 'POST' });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || `refresh ${res.status}`);
      if (!moved()) await loadSlate(date, { runIfReady: false });
      if (health) loadHealth();
    } catch (err) {
      if (moved()) return;
      setMsg(`Refresh failed: ${err.message}`);
      setBusy(false);
    }
  };

  const pullPropfinder = async () => {
    const pressed = slateSeq.current;
    const moved = () => slateSeq.current !== pressed;
    setBusy(true);
    setMsg('Pulling today’s slate from PropFinder…');
    try {
      const res = await fetch(`/api/nhl/data/propfinder/pull?date=${date}`, { method: 'POST' });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || j.result?.error || j.result?.skipped || `pull ${res.status}`);
      const r = j.result;
      if (moved()) return;
      setBusy(false);
      await loadSlate(date);
      if (slateSeq.current !== pressed + 1) return;   // another date was picked while this one reloaded
      setMsg(`PropFinder pulled: ${r.games} games, ${r.players} players, ${r.teamTables} team tables.${r.injuries?.source ? ` Injury report: ${r.injuries.slate} on the slate, ${r.injuries.out} out.` : r.injuries?.error ? ` Injury report not read (${r.injuries.error}).` : ''}${r.goalieProps ? ` Saves lines on ${r.goalieProps.withLines} of ${r.goalieProps.goalies} goalies.` : ''}${r.skaterProps ? ` The book’s lines on ${r.skaterProps.withSog} shooters and ${r.skaterProps.withGoal} scorers.` : ''}${j.model?.ran ? ` Model run saved (${j.model.players} players).` : j.model?.skipped ? ` Model not run yet: ${j.model.skipped}.` : ''}`);
    } catch (err) {
      if (moved()) return;
      setMsg(`PropFinder pull failed: ${err.message}`);
      setBusy(false);
    }
  };

  const newToken = async () => {
    if (status?.syncToken && !window.confirm('Create a new sync token? The old one stops working.')) return;
    const res = await fetch('/api/nhl/data/token', { method: 'POST' });
    const j = await res.json();
    if (j.token) setToken(j.token);
    loadStatus(date);
  };

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/nhl/data/setup', { cache: 'no-store' });
      if (!res.ok) throw new Error(`${res.status}`);
      setHealth(await res.json());
    } catch (err) {
      setHealthMsg(`Couldn’t check the stored data: ${err.message}`);
    }
  }, []);

  // Repairs for a source the morning run should have kept fresh; the morning
  // run itself is "Refresh NHL data" above.
  const fix = async (what) => {
    setFixing(what);
    cancelFix.current = false;
    try {
      if (what === 'rosters') {
        setHealthMsg('Pulling all 32 rosters from the NHL…');
        const j = await post('/api/nhl/data/rosters');
        setHealthMsg(`Rosters: ${j.result.teams} teams, ${num(j.result.players)} players${j.result.failed?.length ? `; failed: ${j.result.failed.join(', ')}` : ''}.`);
      } else if (what === 'media') {
        let total = 0;
        for (let i = 0; i < 12 && !cancelFix.current; i++) {
          setHealthMsg(`Copying logos and photos… ${num(total)} so far`);
          const j = await post('/api/nhl/data/media');
          total += j.result.downloaded;
          if (j.result.remaining === 0 || j.result.downloaded === 0) {
            setHealthMsg(`${num(j.result.logos)} logos, ${num(j.result.headshots)} photos stored${j.result.remaining ? `, ${j.result.remaining} could not be fetched` : ''}.`);
            break;
          }
        }
      } else if (what === 'shotpropz') {
        setHealthMsg('Reading the ShotPropz team boards (12 pages)…');
        const j = await post('/api/nhl/data/shotpropz');
        setHealthMsg(`ShotPropz: ${j.result.teams} teams over ${j.result.pages} boards${j.result.pageUpdated ? `, the site's tables updated ${j.result.pageUpdated}` : ''}${j.result.failed?.length ? `; failed: ${j.result.failed.map((f) => `${f.board} ${f.location} ${f.span}`).join(', ')}` : ''}.`);
      } else if (what === 'moneypuck') {
        setHealthMsg('Pulling the MoneyPuck season summary and all 32 game logs…');
        const j = await post('/api/nhl/data/moneypuck?games=1');
        setHealthMsg(`MoneyPuck: ${j.result.teams} teams, ${num(j.result.gameRows)} game rows for home/away splits${j.result.failed?.length ? `; failed: ${j.result.failed.join(', ')}` : ''}.`);
      }
    } catch (err) {
      setHealthMsg(`Failed: ${err.message}`);
    }
    setFixing('');
    loadHealth();
  };

  const runBackfill = async () => {
    const { from, to } = backfill;
    if (!from || !to || from > to) return;
    const dates = [];
    for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      dates.push(d.toISOString().slice(0, 10));
    }
    cancelBackfill.current = false;
    setBackfill((b) => ({ ...b, running: true, done: 0, total: dates.length, log: '' }));
    let games = 0;
    for (let i = 0; i < dates.length; i++) {
      if (cancelBackfill.current) break;
      try {
        const res = await fetch(`/api/nhl/data/backfill?date=${dates[i]}`, { method: 'POST' });
        const j = await res.json();
        games += j.result?.ingested || 0;
        setBackfill((b) => ({ ...b, done: i + 1, log: `${dates[i]}: ${j.ok ? `${j.result.ingested} new games` : j.error}` }));
      } catch (err) {
        setBackfill((b) => ({ ...b, done: i + 1, log: `${dates[i]}: ${err.message}` }));
      }
    }
    setBackfill((b) => ({ ...b, running: false, log: `Done. ${games} games added.` }));
    loadStatus(date);
    loadHealth();
  };

  const slots = status?.slots || {};
  const disabled = busy || parentBusy;

  const shiftDate = (n) => {
    const d = new Date(`${date || status?.date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    const next = d.toISOString().slice(0, 10);
    setDate(next);
    loadSlate(next);
  };

  const uploadMatchups = async (fileList) => {
    const files = [...fileList].filter((f) => /\.xlsx$/i.test(f.name));
    if (!files.length) return;
    setBusy(true);
    setMsg(`Uploading ${files.length} file${files.length === 1 ? '' : 's'}…`);
    try {
      const form = new FormData();
      form.append('date', date);
      files.forEach((f) => form.append('file', f, f.name));
      const res = await fetch('/api/nhl/data/matchups', { method: 'POST', body: form });
      const j = await res.json();
      const bad = (j.results || []).filter((r) => r.error);
      const good = (j.results || []).filter((r) => !r.error);
      if (!good.length) throw new Error(bad[0]?.error || 'upload failed');
      const d = good[0].date;
      setDate(d);
      setBusy(false);
      await loadSlate(d);
      if (bad.length) setMsg((m) => `${m} Skipped: ${bad.map((b) => b.file).join(', ')}.`);
    } catch (err) {
      setMsg(`Upload failed: ${err.message}`);
      setBusy(false);
    }
  };

  const prettyDate = (date || status?.date)
    ? new Date(`${date || status.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : '';

  const auto = ['lineups', 'hist', 'playerStats', 'pace', 'rankings'];
  const autoReady = auto.filter((k) => slots[k] && (k !== 'lineups' || slots[k].complete)).length;
  const lineupState = !slots.lineups ? 'No projected lineups yet (the beat writers and NHL.com post them on game-day morning).'
    : slots.lineups.complete ? `${slots.lineups.games}/${slots.lineups.of} games have a projected lineup.`
      : `${slots.lineups.games}/${slots.lineups.of} games have a lineup so far; the model waits for all of them.`;
  const filesReady = !!(slots.season && slots.l5);
  const pf = status?.propfinder || null;
  const pfLast = pf?.last;
  const pfLastLine = !pfLast ? ''
    : pfLast.ok ? `Last pull ${fmt(pfLast.at)} for ${pfLast.date}: ${pfLast.games} games, ${pfLast.players} players, season ${pfLast.season}-${String((pfLast.season || 0) + 1).slice(2)}.${pfLast.injuries?.source ? ` Injury report: ${pfLast.injuries.slate} on the slate, ${pfLast.injuries.out} out.` : pfLast.injuries?.error ? ` Injury report not read (${pfLast.injuries.error}).` : ''}${pfLast.goalieProps ? ` Saves lines on ${pfLast.goalieProps.withLines} of ${pfLast.goalieProps.goalies} goalies${pfLast.goalieProps.withLines ? '' : ' (none read: the items’ spellings are stored in data/propfinder/goalie-props.json as sample)'}.` : ''}`
      : `Last pull ${fmt(pfLast.at)} failed: ${pfLast.error || pfLast.skipped}.`;
  const pfPages = pf?.pages;
  const pfPageList = Object.entries(pfPages?.pages || {});
  const pfPagesBad = pfPageList.filter(([, p]) => p.error);
  const pfPagesLine = !pfPageList.length ? ''
    : ` Cheat-sheet pages kept for ${pfPages.date}: ${pfPageList.length - pfPagesBad.length} of ${pfPageList.length}${pfPagesBad.length ? ` (not read: ${pfPagesBad.map(([k]) => k).join(', ')})` : ''}${pfPages.games && pfPages.games.listed < pfPages.games.slate ? `, ${pfPages.games.listed} of ${pfPages.games.slate} games listed` : ''}.`;
  const fileRow = (key, label, hint) => (
    <div key={key} className={`nhlx-gd-file${slots[key] ? ' is-ready' : ''}`}>
      <span className="nhlx-auto-dot" aria-hidden />
      <div>
        <div className="nhlx-auto-label">{label}</div>
        <div className="nhlx-auto-meta">{slots[key] ? `${slots[key].name} · received ${fmt(slots[key].receivedAt)}` : hint}</div>
      </div>
    </div>
  );

  return (
    <div className="nhlx-today">
      <div className="nhlx-today-head">
        <div>
          <div className="nhlx-today-date">{prettyDate}</div>
          <div className="nhlx-auto-sub">
            {!status ? 'Checking today’s data…'
              : filesReady ? `Both PropFinder files are in${autoReady === auto.length ? ' and the NHL data is ready' : ''}.`
                : status?.propfinder?.configured ? 'The PropFinder files for this slate are not in yet; they are pulled each morning, or pull them now below.'
                  : 'One thing to do on game day: drop the two PropFinder files below. Everything else loads itself.'}
            {status?.lastRefresh ? ` NHL data refreshed ${fmt(status.lastRefresh)}.` : ''}
          </div>
        </div>
        <div className="nhlx-auto-actions">
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={disabled || !date} onClick={() => shiftDate(-1)} aria-label="Previous day">‹</button>
          <input
            type="date"
            className="nhlx-input nhlx-input-sm"
            value={date}
            onChange={(e) => { setDate(e.target.value); if (e.target.value) loadSlate(e.target.value); }}
            aria-label="Slate date"
          />
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={disabled || !date} onClick={() => shiftDate(1)} aria-label="Next day">›</button>
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={disabled || !date} onClick={refreshNow}>
            Refresh NHL data
          </button>
        </div>
      </div>

      <ol className="nhlx-gd">
        <li className={`nhlx-gd-step${autoReady === auto.length ? ' is-done' : autoReady ? ' is-partial' : ''}`}>
          <span className="nhlx-gd-num">1</span>
          <div>
            <div className="nhlx-gd-title">NHL data <em>automatic</em></div>
            <p className="nhlx-auto-meta">
              Lineups, history, home/away splits and box scores come from the NHL by themselves (9:17 ET and twice an hour through the game day).
              {' '}{status ? lineupState : ''}
              {status && !slots.hist ? ' No stored games yet: run a backfill under “Data sources” once.' : ''}
            </p>
          </div>
        </li>
        <li className={`nhlx-gd-step${filesReady ? ' is-done' : slots.season || slots.l5 ? ' is-partial' : ''}`}>
          <span className="nhlx-gd-num">2</span>
          <div>
            <div className="nhlx-gd-title">Your two PropFinder files <em>{pf?.configured ? 'automatic' : 'you upload'}</em></div>
            {pf?.configured ? (
              <p className="nhlx-auto-meta">
                Pulled from your PropFinder account every morning (9:17 ET) and again whenever lines are read while the files are missing:
                the season and last-5 skater tables, the team and opponent tables, and the two matchup workbooks for the slate.
                {' '}{pfLastLine}{pfPagesLine}
              </p>
            ) : (
              <p className="nhlx-auto-meta">
                In PropFinder export today’s NHL goal matchups twice: <b>Season</b> and <b>Last 5</b>. Keep the file names PropFinder gives them
                (<code>NHL-Goal-Matchups-{date || 'YYYY-MM-DD'}.xlsx</code>); the date in the name picks the slate, the contents tell Season from L5.
                Drop both here, or save them in <code>Desktop/NHL</code> on your Mac and the sync uploads them.
                {' '}Set <code>PROPFINDER_EMAIL</code> and <code>PROPFINDER_PASSWORD</code> in the server environment and the site pulls them itself.
              </p>
            )}
            <div className="nhlx-gd-files">
              {fileRow('season', 'Season matchups', 'Missing · the “Season” export')}
              {fileRow('l5', 'L5 matchups', 'Missing · the “Last 5 games” export')}
            </div>
            {!filesReady && (
              <label
                className={`nhlx-drop${dragOver ? ' is-over' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); uploadMatchups(e.dataTransfer.files); }}
              >
                <span className="nhlx-drop-icon" aria-hidden>↓</span>
                <span className="nhlx-drop-title">{slots.season || slots.l5 ? 'Drop the other file here' : 'Drop both .xlsx files here'}</span>
                <span className="nhlx-drop-sub">or click to choose them · any order, together or one at a time</span>
                <input type="file" multiple accept=".xlsx" style={{ display: 'none' }} disabled={disabled} onChange={(e) => { uploadMatchups(e.target.files); e.target.value = ''; }} />
              </label>
            )}
            <div className="nhlx-auto-actions" style={{ marginTop: 10 }}>
              {pf?.configured && (
                <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={disabled || !date} onClick={pullPropfinder}>
                  {filesReady ? 'Pull again from PropFinder' : 'Pull from PropFinder now'}
                </button>
              )}
              {filesReady && (
                <label className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" style={{ cursor: 'pointer' }}>
                  Replace a file
                  <input type="file" multiple accept=".xlsx" style={{ display: 'none' }} disabled={disabled} onChange={(e) => { uploadMatchups(e.target.files); e.target.value = ''; }} />
                </label>
              )}
            </div>
          </div>
        </li>
        <li className={`nhlx-gd-step${filesReady ? ' is-done' : ''}`}>
          <span className="nhlx-gd-num">3</span>
          <div>
            <div className="nhlx-gd-title">Run <em>automatic</em></div>
            <p className="nhlx-auto-meta">
              The model runs the moment both files are in and saves the run to history. Results appear below; after the games, box scores attach themselves for grading.
              {status?.autorun ? ` ${attemptText(status.autorun)}` : ''}
            </p>
          </div>
        </li>
      </ol>

      {msg && <p className="nhlx-auto-msg" role="status">{msg}</p>}

      <details className="nhlx-auto-tools" onToggle={(e) => { if (e.currentTarget.open && !health) loadHealth(); }}>
        <summary>Data sources, folder sync and backfill</summary>
        <div className="nhlx-auto-label" style={{ marginTop: 14 }}>Stored data</div>
        <p className="nhlx-auto-meta">
          Rosters, logos, league tables and MoneyPuck refresh with the morning run (9:17 ET; MoneyPuck game logs on Sundays), finished games are stored the next morning.
          {' '}“Refresh NHL data” above runs the whole morning job now.
        </p>
        {!health && !healthMsg && <p className="nhlx-auto-meta">Checking the stored data…</p>}
        <div className="nhlx-health">
          {healthRows(health).map((r) => (
            <div key={r.key} className={`nhlx-auto-item${r.ok ? ' is-ready' : ' is-partial'}`}>
              <span className="nhlx-auto-dot" aria-hidden />
              <div>
                <div className="nhlx-auto-label">{r.label}</div>
                <div className="nhlx-auto-meta">{r.text}</div>
              </div>
              {r.action === 'history' ? (
                <div className="nhlx-auto-actions">
                  <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={backfill.running} onClick={() => setBackfill((b) => ({ ...b, from: health.steps.history.previous.from, to: health.steps.history.previous.to }))}>Last season →</button>
                  <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={backfill.running} onClick={() => setBackfill((b) => ({ ...b, from: health.steps.history.current.from, to: health.steps.history.current.to }))}>This season →</button>
                </div>
              ) : r.action ? (
                <div className="nhlx-auto-actions">
                  {fixing === r.action && r.action === 'media'
                    ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => { cancelFix.current = true; }}>Stop</button>
                    : <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={!!fixing} onClick={() => fix(r.action)}>{fixLabel(r.action)}</button>}
                </div>
              ) : null}
            </div>
          ))}
        </div>
        {healthMsg && <p className="nhlx-auto-msg" role="status">{healthMsg}</p>}
        <div className="nhlx-auto-grid">
          {AUTO_SLOTS.map((s) => (
            <div key={s.key} className={`nhlx-auto-item${slots[s.key] && (s.key !== 'lineups' || slots[s.key].complete) ? ' is-ready' : slots[s.key] ? ' is-partial' : ''}`}>
              <span className="nhlx-auto-dot" aria-hidden />
              <div>
                <div className="nhlx-auto-label">{s.label}</div>
                <div className="nhlx-auto-meta">{slots[s.key] ? slotDetail(s.key, slots[s.key]) : `Waiting · ${s.source}`}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="nhlx-auto-tools-grid">
          <div>
            <div className="nhlx-auto-label">PropFinder folder sync</div>
            <p className="nhlx-auto-meta">
              Your Mac uploads any <code>NHL-Goal-Matchups-*.xlsx</code> saved in Desktop/NHL.
              {status?.syncToken ? ` Token created ${fmt(status.syncToken.createdAt)}.` : ' No token yet.'}
            </p>
            <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={newToken}>
              {status?.syncToken ? 'Replace sync token' : 'Create sync token'}
            </button>
            {token && (
              <div className="nhlx-token">
                <p className="nhlx-auto-meta">Copy it now, it won’t be shown again:</p>
                <code>{token}</code>
              </div>
            )}
          </div>
          <div>
            <div className="nhlx-auto-label">Backfill past games</div>
            <p className="nhlx-auto-meta">Loads finished games and lineups into the database so history and home/away stats have depth; one day at a time (a season takes 20–30 minutes), days already stored are skipped, stop and continue any time. The “Last season →” and “This season →” buttons above fill in the dates.</p>
            <div className="nhlx-auto-actions">
              <input type="date" className="nhlx-input nhlx-input-sm" value={backfill.from} onChange={(e) => setBackfill((b) => ({ ...b, from: e.target.value }))} aria-label="From" />
              <input type="date" className="nhlx-input nhlx-input-sm" value={backfill.to} onChange={(e) => setBackfill((b) => ({ ...b, to: e.target.value }))} aria-label="To" />
              {backfill.running ? (
                <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => { cancelBackfill.current = true; }}>Stop</button>
              ) : (
                <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={runBackfill} disabled={!backfill.from || !backfill.to}>Backfill</button>
              )}
            </div>
            {backfill.total > 0 && (
              <p className="nhlx-auto-meta">{backfill.done}/{backfill.total} days · {backfill.log}</p>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
