'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import SiteHeader from './SiteHeader';
import SignOutButton from './SignOutButton';
import { teamLogo, slotLabel } from './run-summary';
import AutomationPanel from './AutomationPanel';
import DatabasePanel from './DatabasePanel';
import MatchupsPanel from './MatchupsPanel';
import FirstGoalPanel from './FirstGoalPanel';
import PicksPanel from './PicksPanel';
import MispricedPanel from './MispricedPanel';
import ShufflePanel from './ShufflePanel';
import PatternsPanel from './PatternsPanel';
import LeaguePanel from './LeaguePanel';
import DefensePanel from './DefensePanel';
import { PlayerCardHost } from './PlayerCard';
import ThemeToggle from './ThemeToggle';
import Scorecard from './Scorecard';
import SportNav from '@/components/site/SportNav';
import TabBar from '@/components/site/TabBar';
import { useHashTab } from '@/components/site/hash-tab';

const TABS = [
  ['teams', 'Teams & players'],
  ['matchups', 'Matchups'],
  ['defense', 'Defense'],
  ['firstgoal', '1st goal'],
  ['model', 'Best bets'],
  ['mispriced', 'Mispriced'],
  ['shuffle', 'Shuffle'],
  ['patterns', 'Patterns'],
  ['league', 'League'],
  ['history', 'Run history'],
];
const TAB_KEYS = TABS.map(([key]) => key);
const DEFAULT_TAB = 'matchups';

// The model is ~10k lines plus SheetJS; load it on the client only.
const NhlModel = memo(dynamic(() => import('./NhlModel'), {
  ssr: false,
  loading: () => <div className="nhlx-empty">Loading model…</div>,
}));

const MAX_RESULTS_BYTES = 12 * 1024 * 1024;

async function api(path, init) {
  const res = await fetch(path, { cache: 'no-store', ...init });
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok) throw new Error(body?.detail || body?.error || `Request failed (${res.status})`);
  return body;
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function RunCard({ run, active, busy, onLoad, onDelete }) {
  const games = run.games || [];
  return (
    <article className={`nhlx-run${active ? ' is-active' : ''}`}>
      <div className="nhlx-run-meta">
        <span>Slate <b>{run.slateDate || '—'}</b></span>
        <span>Saved <b>{fmtDate(run.createdAt)}</b></span>
        {run.files?.boxScores && <span className="nhlx-run-flag">Box scores attached</span>}
      </div>
      <div className="nhlx-run-title">
        {games.length} game{games.length === 1 ? '' : 's'} · {run.playerCount ?? '—'} players
      </div>
      {games.length > 0 && (
        <div className="nhlx-run-logos">
          {games.map((g, i) => (
            <span className="nhlx-run-game" key={`${g.label}-${i}`} title={g.label}>
              {teamLogo(g.away) ? <img src={teamLogo(g.away)} alt={g.away} width="22" height="22" /> : <span>{g.away}</span>}
              <i>@</i>
              {teamLogo(g.home) ? <img src={teamLogo(g.home)} alt={g.home} width="22" height="22" /> : <span>{g.home}</span>}
            </span>
          ))}
        </div>
      )}
      {run.topPicks?.length > 0 && (
        <div className="nhlx-run-picks">
          {run.topPicks.slice(0, 4).map((p, i) => (
            <div className="nhlx-run-pick" key={`${p.name}-${i}`}>
              <b>{p.name}</b>
              <em title="The run as it stated this when saved. Best bets, the rinks and the Model tab print the board’s read of the run: the goals the study’s read, every chance calibrated to what such calls have landed this season.">{Math.round((p.prob || 0) * 100)}% {p.market}</em>
            </div>
          ))}
        </div>
      )}
      <div className="nhlx-run-files">
        {Object.entries(run.files || {}).map(([slot, f]) => (
          <a
            key={slot}
            className="nhlx-run-file"
            href={`/api/nhl/runs/${run.id}/file?slot=${slot}`}
            title={`Download ${f.name}`}
          >
            {slotLabel(slot)}
          </a>
        ))}
      </div>
      <div className="nhlx-run-actions">
        <button type="button" className="nhlx-btn nhlx-btn-sm" disabled={busy} onClick={() => onLoad(run)}>
          {active ? 'Reload slate' : 'Open slate'}
        </button>
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-danger" disabled={busy} onClick={() => onDelete(run)}>
          Delete
        </button>
      </div>
    </article>
  );
}

export default function NhlApp({ email }) {
  const [runs, setRuns] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const [activeRunId, setActiveRunId] = useState(null);
  const [loadRequest, setLoadRequest] = useState(null);
  const [save, setSave] = useState({ state: 'idle', text: '' });
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState(null);
  const [autoSlots, setAutoSlots] = useState(null);
  // The board's read of the run shown (`/api/nhl/data/reads`, lib/nhl-data/board-reads.js): the chances as Best bets
  // prints them, keyed by the model's key, so the Model tab prints one figure per skater with the site (Vincent,
  // 2026-10-31: the dashboard said McDavid 61% for a goal while Best bets said 30%). { state: 'loading' | 'ready' |
  // 'error', runId, date, matches (the board's newest run is the one shown), reads, calibration, modelRun }.
  const [board, setBoard] = useState(null);
  const boardSeq = useRef(0);
  // The URL hash is the tab state (`#teams/BUF` is the Teams tab with a team picked, see links.jsx);
  // a visited panel stays mounted so the model keeps its loaded files when you switch away.
  const [tab, mounted] = useHashTab(TAB_KEYS, DEFAULT_TAB);
  const activeRunRef = useRef(null);
  useEffect(() => { activeRunRef.current = activeRunId; }, [activeRunId]);
  const prevFilesRef = useRef({});
  const replayingRef = useRef(false);

  const refresh = useCallback(() => api('/api/nhl/runs')
    .then(({ runs }) => { setRuns(runs || []); setHistoryError(''); })
    .catch((err) => { setHistoryError(err.message); setRuns((r) => r || []); }), []);

  useEffect(() => { refresh(); }, [refresh]);

  // Read the board for the run shown. A run just saved reaches the board within a minute (the runs route and the
  // board hold their own copy of the run index), so a fresh save is asked again every few seconds until the
  // board names it; a replayed run is asked once (it is the board's only when it is the newest for its date).
  const loadBoard = useCallback(async (date, runId, { tries = 14, delayMs = 5000 } = {}) => {
    const seq = ++boardSeq.current;
    if (!date) { setBoard(null); return; }
    setBoard({ state: 'loading', date, runId });
    for (let i = 0; i < tries; i++) {
      if (boardSeq.current !== seq) return;
      try {
        const b = await api(`/api/nhl/data/reads?date=${encodeURIComponent(date)}`);
        if (boardSeq.current !== seq) return;
        const matches = !!runId && b.modelRun?.id === runId;
        if (matches || i === tries - 1) { setBoard({ ...b, state: 'ready', date, runId, matches }); return; }
      } catch (err) {
        if (boardSeq.current !== seq) return;
        if (i === tries - 1) { setBoard({ state: 'error', date, runId, matches: false, error: err.message, reads: {} }); return; }
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }, []);

  const onRunComplete = useCallback(async ({ files, results, summary, runId }) => {
    setLatest(summary);
    if (runId) {
      // Replayed from history: nothing new to store; the board's read is asked once.
      setActiveRunId(runId);
      setSave({ state: 'ok', text: 'Loaded from history' });
      loadBoard(summary?.slateDate, runId, { tries: 1 });
      return;
    }
    // A new run: the poll still out for the previous run stops here, or its board would be drawn over this run's rows.
    const mine = ++boardSeq.current;
    setBoard(null);
    if (summary?.noSave) {
      // A past slate (AutomationPanel's autoLoadRequest): shown as the run states it, never stored, so the run that
      // stood before the puck drop stays that date's run on the boards.
      setActiveRunId(null);
      setSave({ state: 'ok', text: 'Past slate: shown, not saved' });
      return;
    }
    setSave({ state: 'busy', text: 'Saving run to Supabase…' });
    try {
      const form = new FormData();
      for (const [slot, file] of Object.entries(files)) if (file) form.append(slot, file, file.name);
      form.append('summary', JSON.stringify(summary));
      try {
        const json = JSON.stringify(results);
        if (json.length <= MAX_RESULTS_BYTES) form.append('results', new Blob([json], { type: 'application/json' }), 'results.json');
      } catch (e) {
        console.warn('Results not serializable; saving inputs only.', e);
      }
      const { run } = await api('/api/nhl/runs', { method: 'POST', body: form });
      setRuns((prev) => [run, ...(prev || []).filter((r) => r.id !== run.id)]);
      // Another run, or a replaced core file, while this one was saved: the screen is that one's now (its rows, its save
      // note, the run a box-score upload attaches to), so this save only joins Run history.
      if (boardSeq.current !== mine) return;
      setActiveRunId(run.id);
      setSave({ state: 'ok', text: 'Saved to run history' });
      loadBoard(run.slateDate || summary?.slateDate, run.id);
    } catch (err) {
      if (boardSeq.current === mine) setSave({ state: 'err', text: `Not saved: ${err.message}` });
    }
  }, [loadBoard]);

  // Inputs added after a run (box scores, rankings) are attached to that run.
  const onFileAdded = useCallback(async (slot, file) => {
    const id = activeRunRef.current;
    if (!id) return;
    setSave({ state: 'busy', text: `Attaching ${slotLabel(slot)}…` });
    try {
      const form = new FormData();
      form.append(slot, file, file.name);
      const { run } = await api(`/api/nhl/runs/${id}`, { method: 'PATCH', body: form });
      setRuns((prev) => (prev || []).map((r) => (r.id === run.id ? run : r)));
      setSave({ state: 'ok', text: `${slotLabel(slot)} attached to this run` });
    } catch (err) {
      setSave({ state: 'err', text: `Attach failed: ${err.message}` });
    }
  }, []);

  const onFilesChange = useCallback((files) => {
    // A new core input means a new slate; the next run saves as a new entry.
    const core = ['season', 'l5', 'hist', 'playerStats', 'lineups', 'pace'];
    const prev = prevFilesRef.current;
    if (!replayingRef.current && core.some((k) => files[k] !== prev[k])) {
      setActiveRunId(null);
      setLatest(null);
      setSave({ state: 'idle', text: '' });
      // The results on screen are cleared with it: no board read of the run before may land on what comes next.
      boardSeq.current += 1;
      setBoard(null);
    }
    prevFilesRef.current = files;
    replayingRef.current = false;
  }, []);

  const loadRun = useCallback(async (run) => {
    setBusy(true);
    setSave({ state: 'busy', text: 'Downloading slate files…' });
    try {
      const entries = await Promise.all(
        Object.entries(run.files || {}).map(async ([slot, meta]) => {
          const res = await fetch(`/api/nhl/runs/${run.id}/file?slot=${slot}`, { cache: 'no-store' });
          if (!res.ok) throw new Error(`${meta.name}: ${res.status}`);
          const blob = await res.blob();
          return [slot, new File([blob], meta.name, { type: blob.type })];
        }),
      );
      replayingRef.current = true;
      setAutoSlots(null);
      setActiveRunId(run.id);
      setLoadRequest({ files: Object.fromEntries(entries), runId: run.id, slateDate: run.slateDate || '', at: Date.now() });
      window.location.hash = 'model';
    } catch (err) {
      setSave({ state: 'err', text: `Could not load run: ${err.message}` });
    } finally {
      setBusy(false);
    }
  }, []);

  const loadAuto = useCallback(({ files, run, runId, meta, autoSlots: auto }) => {
    replayingRef.current = true;
    setAutoSlots(auto || null);
    if (runId) setActiveRunId(runId);
    else if (run) setActiveRunId(null);
    setLoadRequest({ files, run, runId, meta, at: Date.now() });
  }, []);

  const deleteRun = useCallback(async (run) => {
    if (!window.confirm(`Delete the ${run.slateDate || ''} run and its files? This can't be undone.`)) return;
    setBusy(true);
    try {
      await api(`/api/nhl/runs/${run.id}`, { method: 'DELETE' });
      setRuns((prev) => (prev || []).filter((r) => r.id !== run.id));
      if (activeRunRef.current === run.id) setActiveRunId(null);
    } catch (err) {
      setHistoryError(err.message);
    } finally {
      setBusy(false);
    }
  }, []);


  const status = useMemo(() => (save.text ? (
    <span className={`nhlx-status nhlx-status-${save.state === 'err' ? 'err' : save.state === 'busy' ? 'busy' : 'ok'}`} role="status">
      {save.text}
    </span>
  ) : null), [save]);

  return (
    <PlayerCardHost>
      <SiteHeader
        sport="NHL"
        nav={<SportNav />}
        right={(
          <>
            <span className="nhlx-user">{email}</span>
            <ThemeToggle />
            <SignOutButton />
          </>
        )}
      />

      <main>
        <TabBar tabs={TABS} tab={tab} />
        <div className="nhlx-wrap"><a href="/nhl/price-gaps" className="ir-gap-from">Price gaps: one book out of line with the others</a></div>

        <section className="nhlx-section nhlx-tabpanel" id="teams" role="tabpanel" aria-labelledby="tab-teams" hidden={tab !== 'teams'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Supabase</span>
            <h2 className="nhlx-h2">Teams &amp; <span>players</span></h2>
            <p className="nhlx-lede">Pick a team to see who is on its roster. Rosters refresh from the NHL each morning; edit anything the feed hasn&apos;t caught up with yet.</p>
            <div style={{ marginTop: 28 }}>{mounted('teams') && <DatabasePanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="matchups" role="tabpanel" aria-labelledby="tab-matchups" hidden={tab !== 'matchups'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Tonight</span>
            <h2 className="nhlx-h2">Matchups by <span>position</span></h2>
            <p className="nhlx-lede">Who is shooting into a soft spot tonight: every skater’s lineup position against what the opposing defense allows to that position at this venue.</p>
            <div style={{ marginTop: 28 }}>{mounted('matchups') && <MatchupsPanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="defense" role="tabpanel" aria-labelledby="tab-defense" hidden={tab !== 'defense'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Rankings</span>
            <h2 className="nhlx-h2">Defense <span>by position</span></h2>
            <p className="nhlx-lede">What every team gives up to each position, softest first, and tonight’s matchups read off the same tables. Rank 1 allows the most.</p>
            <div style={{ marginTop: 28 }}>{mounted('defense') && <DefensePanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="firstgoal" role="tabpanel" aria-labelledby="tab-firstgoal" hidden={tab !== 'firstgoal'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Tonight</span>
            <h2 className="nhlx-h2">First <span>goal</span></h2>
            <p className="nhlx-lede">Who scores a game’s first goal: each skater’s own first-goal record, what the opponent gives up to his position and line at this venue, his head-to-head record, and the model’s 1+ goal odds.</p>
            <div style={{ marginTop: 28 }}>{mounted('firstgoal') && <FirstGoalPanel />}</div>
          </div>
        </section>

        <section className="nhlx-bench nhlx-tabpanel" id="model" role="tabpanel" aria-labelledby="tab-model" hidden={tab !== 'model'}>
          <div className="nhlx-wrap">
            <div className="nhlx-bench-head">
              <div>
                <span className="nhlx-eyebrow">Model 3.0</span>
                <h1>Today&apos;s <span>best bets</span></h1>
                <p>{latest ? `${latest.games.length} games · ${latest.playerCount ?? '—'} players projected` : 'NHL data loads itself. Add the two PropFinder files and the model ranks the plays.'}</p>
              </div>
            </div>

            {mounted('model') && (
              <>
                <PicksPanel />
                <AutomationPanel runs={runs} onLoad={loadAuto} busy={busy} holdAuto={loadRequest ? loadRequest.slateDate || '' : null} />
                <div className="nhlx-light">
                  <NhlModel
                    loadRequest={loadRequest}
                    autoSlots={autoSlots}
                    board={board}
                    onRunComplete={onRunComplete}
                    onFileAdded={onFileAdded}
                    onFilesChange={onFilesChange}
                    statusSlot={status}
                  />
                </div>
              </>
            )}
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="mispriced" role="tabpanel" aria-labelledby="tab-mispriced" hidden={tab !== 'mispriced'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Tonight</span>
            <h2 className="nhlx-h2">Mispriced <span>lines</span></h2>
            <p className="nhlx-lede">Every shots line, anytime goal and saves line the books price tonight where the board’s chance is higher than the price says: the same chances as Best bets, against the best price.</p>
            <div style={{ marginTop: 28 }}>{mounted('mispriced') && <MispricedPanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="shuffle" role="tabpanel" aria-labelledby="tab-shuffle" hidden={tab !== 'shuffle'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Tonight</span>
            <h2 className="nhlx-h2">The <span>shuffle</span></h2>
            <p className="nhlx-lede">Raise the bar and the field falls away. A bar for shots and one for goals; the list keeps the skaters whose chance of the bar holds over the floor, off the same λ as Best bets, so a skater’s 1+ goal chance here is his Best bets figure and the order is the order of the chance.</p>
            <div style={{ marginTop: 28 }}>{mounted('shuffle') && <ShufflePanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="patterns" role="tabpanel" aria-labelledby="tab-patterns" hidden={tab !== 'patterns'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">Tonight</span>
            <h2 className="nhlx-h2">The <span>patterns</span></h2>
            <p className="nhlx-lede">Every line a skater can go over, 3+ to 6+ shots and 1+ to 3+ goals, read from what his numbers, his venue split, his streaks and tonight’s opponent have said this season. A filled pill is a pick.</p>
            <div style={{ marginTop: 28 }}>{mounted('patterns') && <PatternsPanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-tabpanel" id="league" role="tabpanel" aria-labelledby="tab-league" hidden={tab !== 'league'}>
          <div className="nhlx-wrap">
            <span className="nhlx-eyebrow">NHL</span>
            <h2 className="nhlx-h2">Standings &amp; <span>top scorers</span></h2>
            <div style={{ marginTop: 28 }}>{mounted('league') && <LeaguePanel />}</div>
          </div>
        </section>

        <section className="nhlx-section nhlx-history nhlx-tabpanel" id="history" role="tabpanel" aria-labelledby="tab-history" hidden={tab !== 'history'}>
          <div className="nhlx-wrap">
            <div className="nhlx-history-head">
              <div>
                <span className="nhlx-eyebrow">Saved in Supabase</span>
                <h2 className="nhlx-h2">Run <span>history</span></h2>
              </div>
              <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={refresh} disabled={busy}>
                Refresh
              </button>
            </div>
            {mounted('history') && <Scorecard />}
            {historyError && <div className="nhlx-alert" style={{ marginTop: 20 }}>⚠ {historyError}</div>}
            {runs === null ? (
              <div className="nhlx-empty">Loading saved runs…</div>
            ) : runs.length === 0 ? (
              <div className="nhlx-empty">No saved runs yet. Run the model and the slate is stored here with its input files.</div>
            ) : (
              <div className="nhlx-history-grid">
                {runs.map((run) => (
                  <RunCard
                    key={run.id}
                    run={run}
                    active={run.id === activeRunId}
                    busy={busy}
                    onLoad={loadRun}
                    onDelete={deleteRun}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="nhlx-footer">
        <div className="nhlx-wrap">
          <span>NHL Model 3.0 · Shot Supply Engine</span>
          <span>Runs and input files are stored in Supabase Storage</span>
        </div>
      </footer>
    </PlayerCardHost>
  );
}
