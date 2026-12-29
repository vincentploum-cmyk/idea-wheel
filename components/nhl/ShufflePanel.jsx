'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardLoader } from '@/lib/site/saved-board';
import SavedNote from '@/components/site/SavedNote';
import { Headshot } from './media';
import { usePlayerCard } from './PlayerCard';
import { Flags } from './flags';
import ParlayBuilder from './ParlayBuilder';
import { LEAGUE_POS } from '@/lib/nhl-data/picks-pure';
import { NHL_BARS, READ_FROM, HEIGHTS, POSITIONS, atPosition, survivorsAt, fallenAt, curveOf, bestReadFrom, readFromOf, BEST_MIN, matchupTabs, matchupTabOf, matchupOf } from '@/lib/nhl-data/shuffle-pure';
import { shareText, verdictText } from '@/lib/nhl-data/board-weights-pure';

// The NHL shuffle (its own tab, with its own slate date): a bar for shots and one for goals. Raise
// it and the field falls away; what stays are the skaters whose chance of the bar holds over the
// floor, off the board's own λ (the Poisson tail further up the same ladder the 2+ / 3+ / 4+ columns
// read), each with his chance and break-even price, how often he has actually reached it, his
// projected shots or goals (the board's λ) and his figure once final. "Read from" moves the λ to the
// study's or a window of his own stored games. The Matchup column reads the opponent's PropFinder
// defense table, the one above each rink on Matchups, on the same tabs ("Matchup from", this season's
// by default), so its rank is the rank that tab shows there. Beside it a position filter (All · C ·
// LW · RW · D, Vincent's ask 2026-10-27: shuffle the defensemen or the left wings alone), and every row
// carries the skater's line slot (LW1, D2) as the rink chip does. One request a slate
// (/api/nhl/data/shuffle), every bar move local.

const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const num = (v, d = 2) => (v == null ? '—' : Number(v).toFixed(d));
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');
const FLOORS = [0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.7];
const FELL_MAX = 14;

function toneOf(rank, teams) {
  if (!rank || !teams) return 'none';
  const third = Math.ceil(teams / 3);
  return rank <= third ? 'soft' : rank > teams - third ? 'tough' : 'mid';
}

function Curve({ curve, height, onPick }) {
  const max = Math.max(1, ...curve.map((c) => c.n));
  return (
    <div className="ir-sh-curve" role="img" aria-label="How many skaters clear each height at the floor">
      {curve.map((c) => (
        <button type="button" key={c.height} className={`ir-sh-step${c.height === height ? ' is-on' : ''}`} style={{ height: `${Math.max(3, (c.n / max) * 100)}%` }} title={`${c.n} clear ${c.height}+`} onClick={() => onPick(c.height)} aria-label={`${c.height} and up: ${c.n} skaters`}>
          <i>{c.n}</i><span>{c.height}+</span>
        </button>
      ))}
    </div>
  );
}

const cardCache = { promise: null };   // the scorecard's predictors, one read a page load
const readLabel = (k) => READ_FROM.find(([key]) => key === k)?.[1] || k;

/** When a stored verdict was built: "Oct 27, 9:24 AM". */
const fmtWhen = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };

/**
 * What the scorecard says about the reads for the active bar, for the note under the tabs: the
 * verdict stored with the slate (`stored`, lib/nhl-data/best-read.js), the live card when one was
 * built here, or the state in between (`grading`: the first build under way).
 */
function readNote(card, best, market, from, { stored = null, grading = false } = {}) {
  const at = market === 'sog' ? '3+ SOG' : market === 'pts' ? '1+ point' : '1+ goal';
  const on = readLabel(from).toLowerCase();
  if (grading) return `Reading from ${on}. Grading the season’s games against the saved runs for the first time, a minute or so; the green tab follows.`;
  if (!card && !stored) return `Reading from ${on}. The History tab’s scorecard says which read has predicted best; the green tab follows it.`;
  if (card?.failed && !stored) return `Reading from ${on}. The scorecard could not be read, so no tab is marked.`;
  if (!best || best.best == null) return `Reading from ${on} until the scorecard can rank the reads for ${at}: ${best?.n ?? 0} skater-games graded this season, it needs ${BEST_MIN}.`;
  const b = best.scores[best.best]; const next = best.ranked[1]; const model = best.scores.model;
  const beside = best.best === 'model'
    ? (next ? `, next ${readLabel(next).toLowerCase()} at ${best.scores[next].brier.toFixed(3)}` : '')
    : (model ? `, the board’s λ ${model.brier.toFixed(3)}` : '');
  const verdict = `the scorecard rates it best for ${at} this season: Brier ${b.brier.toFixed(3)} over ${best.n} skater-games${beside} (lower is better; within .002 is a coin flip)`;
  // A stored verdict says when it was built; the morning refresh and the History tab's Grade renew it.
  const asOf = !card?.predictors && stored?.at ? ` · as of ${fmtWhen(stored.at)}, renewed each morning and by the History tab’s Grade` : '';
  if (from === best.best) return `Reading from ${on}, the green tab: ${verdict}${asOf}.`;
  return `Reading from ${on}, your pick. The green tab, ${readLabel(best.best).toLowerCase()}, is where ${verdict}${asOf}; press it to go back.`;
}

export default function ShufflePanel() {
  const open = usePlayerCard();
  const [date, setDate] = useState('');
  const [active, setActive] = useState('sog');
  const [bars, setBars] = useState(() => Object.fromEntries(NHL_BARS.map((b) => [b.market, b.start])));
  const [floors, setFloors] = useState(() => Object.fromEntries(NHL_BARS.map((b) => [b.market, b.floor])));
  const [picked, setPicked] = useState(null);   // the tab pressed this session; until then the panel follows the scorecard's verdict for the active bar
  const [matchupKey, setMatchupKey] = useState(null);   // the PropFinder tab the Matchup column reads; null = the Matchups tab's default for the bar (L10 shots, L15 goals)
  // Switching the bar puts the Matchup column back on that market's window, as the Matchups switch does.
  const [seenActive, setSeenActive] = useState(active);
  if (seenActive !== active) { setSeenActive(active); setMatchupKey(null); }
  const [pos, setPos] = useState('All');   // the position shuffled: every skater, or C / LW / RW / D alone
  const [data, setData] = useState(null);
  const [card, setCard] = useState(null);   // { predictors } from the History tab's scorecard, { failed } when it could not be read, null until read
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');
  const [savedAt, setSavedAt] = useState(null);   // the board shown is this browser's saved copy, from then
  const [read] = useState(() => boardLoader('nhl-shuffle'));

  // Today's slate (ET) first; the picker then names the date. The fetch sets state only in its
  // callbacks, so the first load can run from the effect.
  // Every load (the first, a pick, Reload) takes a number and only the newest one writes (as MatchupsPanel): the date
  // field stays live while a load runs, so an earlier, slower answer must not land over a later pick, nor end Loading….
  const seq = useRef(0);
  const load = useCallback((d) => {
    const n = ++seq.current;
    const show = (j, at) => { if (n !== seq.current) return; setData(j); setSavedAt(at); setDate(j.date); setErr(''); };
    return read(`/api/nhl/data/shuffle${d ? `?date=${d}` : ''}`, { first: !d, onSaved: show })
      .then((j) => show(j, null))
      .catch((e) => { if (n === seq.current) setErr(`Shuffle: ${e.message}`); })
      .finally(() => { if (n === seq.current) setBusy(false); });
  }, [read]);
  useEffect(() => { load(''); }, [load]);
  const pick = (d) => { setBusy(true); setErr(''); load(d); };
  const shift = (n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); pick(d.toISOString().slice(0, 10)); };
  const pretty = date ? new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';

  // The verdict stored with the slate (lib/nhl-data/best-read.js): which read the scorecard rates
  // best per bar, so the green tab is there on first paint.
  const stored = data?.bestRead || null;
  // The History tab's scorecard, live, only while nothing is stored yet (once a page load): the build
  // reads every stored game and run, tens of seconds on a cold server, and stores the verdict for next time.
  useEffect(() => {
    if (!data || stored) return undefined;
    let cancelled = false;
    (async () => {
      try {
        if (!cardCache.promise) {
          cardCache.promise = fetch('/api/nhl/data/scorecard', { cache: 'no-store' }).then(async (res) => {
            const j = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(j.detail || j.error || `${res.status}`);
            return j.predictors || null;
          });
        }
        const predictors = await cardCache.promise;
        if (!cancelled) setCard({ predictors });
      } catch {
        cardCache.promise = null;
        if (!cancelled) setCard({ predictors: null, failed: true });
      }
    })();
    return () => { cancelled = true; };
  }, [data, stored]);

  // The board's read prints through the calibration Best bets prints with (`data.calibration.fits`, shared by every row).
  const allRows = useMemo(() => { const cal = data?.calibration?.fits || null; return (data?.games || []).flatMap((g) => g.skaters.map((s) => ({ ...s, cal, game: g.id, start: g.startTimeUTC, final: g.final }))); }, [data]);
  // The position picked beside "Matchup from": the bars, the curve, the list and the fallen strip all read it.
  const rows = useMemo(() => atPosition(allRows, pos), [allRows, pos]);
  const bar = NHL_BARS.find((b) => b.market === active);
  const height = Math.min(bar.max, Math.max(bar.min, bars[active]));
  const floor = floors[active];
  // The read: the tab pressed this session, else the one the History tab's scorecard rates best for the active bar, else the board's λ.
  // The verdict is per bar: each bar's count reads its own (the inactive bar counted with the active bar's read, and its
  // number changed on a click that changed nothing else).
  const bestOf = useCallback((m) => (card?.predictors ? bestReadFrom(card.predictors, m) : stored?.bars?.[m] || null), [card, stored]);
  const best = useMemo(() => bestOf(active), [bestOf, active]);
  const grading = !!data && !stored && !card;   // the first build of the scorecard, under way here
  const from = readFromOf(picked, best);
  const survivors = useMemo(() => survivorsAt(rows, active, height, floor, from), [rows, active, height, floor, from]);
  const fallen = useMemo(() => fallenAt(rows, active, height, floor, from), [rows, active, height, floor, from]);
  const curve = useMemo(() => curveOf(rows, active, floor, from), [rows, active, floor, from]);
  const countAt = (m) => { const h = Math.min(8, Math.max(1, bars[m])); return curveOf(rows, m, floors[m], m === active ? from : readFromOf(picked, bestOf(m))).find((c) => c.height === h)?.n ?? null; };
  // The parlay builder reads shots and goals on each bar's read (as its count reads); its legs and floors are its own.
  const parlayFrom = useCallback((m) => readFromOf(picked, bestOf(m)), [picked, bestOf]);
  const rowsById = useMemo(() => new Map(allRows.map((r) => [r.id, r])), [allRows]);
  const fromLabel = readLabel(from);
  // The Matchup column's tabs: the opponents' PropFinder tables as Matchups draws them above the rinks.
  const mTabs = useMemo(() => matchupTabs(data?.defense), [data]);
  // Points read the goals table in the Matchup column: PropFinder's defense table has no points column.
  const mMarket = active === 'pts' ? 'g' : active;
  const mTab = matchupTabOf(matchupKey, mTabs, mMarket);
  const final = rows.some((r) => r.final);
  const statLabel = active === 'sog' ? 'shots' : active === 'pts' ? 'points' : 'goals';
  const mLabel = mMarket === 'sog' ? 'shots' : 'goals';
  // The board's λ is the projection column; the centre column shows only when the chance is read from somewhere else.
  const showCentre = from !== 'model';
  // Whose λ the board reads, per stat: the share of the study the graded nights say predicts best (`boardWeights` on the
  // payload, lib/nhl-data/board-weights-pure.js), the server env over it when set.
  const bw = data?.boardWeights || null;
  const blended = data?.studyWeight ? `${Math.round(data.studyWeight * 100)}%` : null;
  const blendedG = data?.studyWeightGoals ? `${Math.round(data.studyWeightGoals * 100)}%` : null;
  const fromText = (k) => (bw?.from?.[k] === 'env' ? 'set on the server' : bw?.from?.[k] === 'learned' ? 'the read that has predicted best on the graded nights' : 'the default');
  const modelTitle = data?.source === 'study' ? 'No run saved for the date: the study’s read stands in' : bw ? `As the board reads it: shots ${shareText(bw.w)} (${fromText('w')}); goals ${shareText(bw.wG)}${bw.wG >= 1 ? ' (his goal rate, chances and shots this season, home ice, the opponent at his position)' : ''} (${fromText('wG')}).${bw.learned ? ` ${verdictText(bw.learned, 'sog')} ${verdictText(bw.learned, 'g')}` : ''}` : 'The saved run’s λ, as the board reads it';

  return (
    <section className="nhlx-pk" aria-label="Shuffle">
      <div className="nhlx-today-head">
        <div>
          <div className="nhlx-today-date">{pretty || 'Loading…'}</div>
          <div className="nhlx-auto-sub"><SavedNote at={savedAt} failed={!!err} />
            {data ? `${data.games.length} game${data.games.length === 1 ? '' : 's'} · ${rows.length} skaters · ${data.source === 'model' ? `model run saved ${data.modelRun?.createdAt ? fmtTime(data.modelRun.createdAt) : ''}${blended ? ` · blended with the study at ${blended}` : ''}` : 'no model run yet: the study’s read'}` : ''}
          </div>
        </div>
        <div className="nhlx-auto-actions">
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(-1)} aria-label="Previous day">‹</button>
          <input type="date" className="nhlx-input nhlx-input-sm" value={date} onChange={(e) => e.target.value && pick(e.target.value)} aria-label="Slate date" />
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(1)} aria-label="Next day">›</button>
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={busy || !date} onClick={() => pick(date)}>{busy ? 'Loading…' : 'Reload'}</button>
        </div>
      </div>
      {err ? <div className="nhlx-alert">{err}</div> : null}
      <div className="ir-sh">
      <div className="ir-sh-head">
        <div>
          <p className="nhlx-auto-meta">A bar for shots, one for goals and one for points (the run’s λ points read straight, uncalibrated: its own 1+ figure ran high at the top). The list keeps the skaters whose chance of the bar holds over the floor, off the board’s own λ: the 3+ figure here is the board’s 3+ figure, and 5+ or 6+ is the same λ read further up. No price in the number; the break-even price sits under it.{data?.calibration ? ` The board’s chances are calibrated to what its stated chances have landed this season (${data.calibration.games} graded skater-games${data.calibration.to ? ` through ${data.calibration.to}` : ''}); hover a chance for the figure as stated.` : ''}</p>
        </div>
        <div className="ir-sh-floor">
          <label>Keep skaters at <select className="nhlx-input nhlx-input-sm" value={floor} onChange={(e) => setFloors((f) => ({ ...f, [active]: Number(e.target.value) }))} aria-label={`The ${statLabel} floor`}>{FLOORS.map((f) => <option key={f} value={f}>{Math.round(f * 100)}%</option>)}</select> or better <small className="nhlx-auto-meta">({bar.label.toLowerCase()})</small></label>
        </div>
      </div>
          <div className="nhlx-rk-toggle ir-sh-from">
            <small>Read from</small>
            <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="What the chance is read from">
              {READ_FROM.map(([k, l]) => {
                const what = k === 'model' ? modelTitle : k === 'modelOpp' ? 'The run’s goal λ with the opponent in it: his goal rate × what the opponent gives up at his position, his last five, his line and the pace, before the points step the board’s goal figure is read off. Shots stay on the board’s λ.' : k === 'study' ? 'The study’s plain-rate read: his blended rates, home ice, back-to-back and the opponent at his position' : `His average over his ${l.toLowerCase()} stored games as the λ`;
                const sc = best?.scores?.[k];
                return (
                  <button key={k} type="button" role="tab" aria-selected={from === k} className={`nhlx-tab${from === k ? ' is-active' : ''}${best?.best === k ? ' is-best' : ''}`} onClick={() => setPicked(k)} title={sc ? `${what} · scorecard, ${active === 'sog' ? '3+ SOG' : active === 'pts' ? '1+ point' : '1+ goal'}: Brier ${sc.brier.toFixed(3)} over ${sc.n} skater-games this season${best.best === k ? ' (the best so far: the panel opens on it)' : ''}` : what}>
                    {l}{best?.best === k ? <i>best</i> : null}
                  </button>
                );
              })}
            </div>
            {grading ? <i className="ir-sh-grading" role="status">grading the season’s games…</i> : null}
            <span className="nhlx-rk-toggle-note">{readNote(card, best, active, from, { stored, grading })} A window he does not have yet falls back to the board’s λ.{bw && data?.source === 'model' ? <> The board’s λ: <span title={modelTitle}>shots {shareText(bw.w)}, goals {shareText(bw.wG)}</span>{bw.learned ? ` — the reads that have predicted best on ${bw.learned.rows} graded skater-games (hover for every read’s score)` : bw.from?.w === 'env' || bw.from?.wG === 'env' ? ' (set on the server)' : ' (the defaults until the season’s scorecard has judged the reads)'}.</> : blended || blendedG ? ` The board’s λ: shots ${blended ? `the run’s blended with the study’s at ${blended}` : 'the run’s'}; goals ${blendedG === '100%' ? 'the study’s read' : blendedG ? `the run’s blended with the study’s at ${blendedG}` : 'the run’s'}.` : ''}</span>
          </div>
          <div className="nhlx-rk-toggle ir-sh-from">
            {mTabs.length ? (
              <>
                <small>Matchup from</small>
                <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="Which PropFinder table the Matchup column reads">
                  {mTabs.map((t) => (
                    <button key={t.key} type="button" role="tab" aria-selected={mTab?.key === t.key} className={`nhlx-tab${mTab?.key === t.key ? ' is-active' : ''}`} onClick={() => setMatchupKey(t.key)} title={`What each opponent allows a game to each position over ${t.text}: PropFinder’s table above the rinks on Matchups, its ${t.label} tab`}>{t.label}</button>
                  ))}
                </div>
              </>
            ) : null}
            <small>Position</small>
            <div className="nhlx-tabs nhlx-rk-tabs" role="tablist" aria-label="Which position the shuffle reads">
              {POSITIONS.map(([k, l]) => {
                const n = k === 'All' ? allRows.length : atPosition(allRows, k).length;
                return <button key={k} type="button" role="tab" aria-selected={pos === k} className={`nhlx-tab${pos === k ? ' is-active' : ''}`} onClick={() => setPos(k)} title={k === 'All' ? `Every skater on the slate (${n})` : `The ${n} skaters at ${k} tonight, by the lineup: the bars, the curve and the list read them alone`}>{l}</button>;
              })}
            </div>
            <span className="nhlx-rk-toggle-note">{mTabs.length ? `The Matchup column reads PropFinder’s defense table, the one above each rink on Matchups, on the same tab${mTab ? ` (${mTab.text})` : ''}: the rank is PropFinder’s, 1 = allows the most. Colour only; no number moves with the tab. ` : ''}{pos === 'All' ? 'Pick a position to shuffle its skaters alone; each row names his line slot tonight.' : `Shuffling the ${rows.length} skaters at ${pos} tonight; the bars’ counts, the curve and the list read them alone.`}</span>
          </div>
          <div className="ir-sh-grid">
            <div className="ir-sh-bars">
              {NHL_BARS.map((b) => {
                const h = Math.min(b.max, Math.max(b.min, bars[b.market]));
                const n = countAt(b.market);
                return (
                  <div className={`ir-sh-bar${b.market === active ? ' is-active' : ''}`} key={b.market}>
                    <button type="button" className="ir-sh-bar-label" onClick={() => setActive(b.market)}>{b.label}</button>
                    <input type="range" min={b.min} max={b.max} step={b.step} value={h} onChange={(e) => setBars((x) => ({ ...x, [b.market]: Number(e.target.value) }))} onFocus={() => setActive(b.market)} onPointerDown={() => setActive(b.market)} aria-label={`${b.label} bar`} />
                    <div className="ir-sh-bar-val"><b>{h}+</b><small>{b.unit}</small></div>
                    <div className="ir-sh-bar-count">{data ? <><b>{n}</b> of {rows.length} at {Math.round(floors[b.market] * 100)}%+</> : busy ? 'reading…' : <span>—</span>}</div>
                  </div>
                );
              })}
            </div>
            <div className="ir-sh-side">
              <div className="nhlx-auto-meta">How many clear the {statLabel} bar at {Math.round(floor * 100)}%+, as it rises · click a step to set the bar</div>
              {data ? <Curve curve={curve} height={height} onPick={(h) => setBars((x) => ({ ...x, [active]: h }))} /> : <div className="ir-sh-curve is-empty">{busy ? 'Reading the slate…' : 'No slate yet'}</div>}
            </div>
          </div>
          {data ? (
            <>
              <div className="nhlx-pfd-head" style={{ marginTop: 14 }}>
                <b>{height}+ {bar.unit}</b>
                <small className="nhlx-auto-meta">{survivors.length} of {rows.length} skaters{pos !== 'All' ? ` at ${pos}` : ''} · read from {fromLabel.toLowerCase()} · sorted by the projection, then the chance · click a skater for his card</small>
              </div>
              <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
                <table className="nhlx-db-table nhlx-pk-table ir-sh-table">
                  <thead>
                    <tr>
                      <th>Skater</th>
                      <th title={`What the opponent allows a game to his position in ${mLabel}${mTab ? ` over ${mTab.text}` : ''} and PropFinder’s rank (1 = allows the most): the table above the rink on Matchups, on the tab picked above; the stored per-skater table stands in, named in the hover, for a team without one`}>Matchup</th>
                      {showCentre ? <th className="is-num" title={`The λ ${statLabel} his chance is read from: ${fromLabel.toLowerCase()} (the board’s λ when he lacks the window)`}>Centre</th> : null}
                      <th className="is-num" title={`His chance of ${height}+ ${statLabel} and the break-even price under it`}>Chance at {height}+</th>
                      <th title="How often he reached the bar: his last ten stored games, and this season">Reached it</th>
                      <th className="is-num" title={`His projected ${statLabel} tonight: the board’s λ, the figure the rink chip and Best bets carry (${modelTitle.charAt(0).toLowerCase()}${modelTitle.slice(1)})`}>Projected</th>
                      {final ? <th className="is-num" title="The box-score figure">Got</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {survivors.length ? survivors.map(({ row: c, read: r }) => {
                      // The opponent at his position: PropFinder's table on the tab picked, else the study's per-skater table (named in the hover).
                      const m = matchupOf(c, data.defense, mTab?.key, mMarket);
                      const league = LEAGUE_POS[c.pos]?.[mMarket];
                      const tone = toneOf(m?.rank, m?.teams);
                      const dec = m?.source === 'propfinder' || mMarket === 'sog' ? 2 : 3;
                      const mTitle = !m ? `No defense table for ${c.opp} at ${c.pos}`
                        : m.source === 'propfinder' ? `${c.opp} allows ${num(m.value, dec)} ${mLabel} a game to ${c.pos} over ${m.tab.text}, #${m.rank} of ${m.teams} · PropFinder’s table, the ${m.tab.label} tab above the rink on Matchups${m.tab.stored ? ' (this window rolled from the stored box scores, as PropFinder counts it)' : ''}`
                        : `${c.opp} allows ${num(m.value, dec)} ${mLabel} per ${c.pos} a game, #${m.rank} of ${m.teams}${league != null ? ` (league ${num(league, dec)})` : ''} · the stored box scores, this season blended into last season’s, per skater at the position: ${c.opp} has no PropFinder ${m.missing && mTab ? `${mTab.label} ` : ''}table`;
                      const lam = active === 'sog' ? c.lamS : active === 'pts' ? c.points?.lam : c.lamG;
                      const stD = active === 'sog' ? c.st?.dS : active === 'g' ? c.st?.dG : null;
                      const windows = `${active === 'pts' ? '' : `study ${num(active === 'sog' ? c.study?.lamS : c.study?.lamG)} · `}last 5 ${num(c.own?.l5?.[active])} · last 10 ${num(c.own?.l10?.[active])} · season ${num(c.own?.season?.[active])} (${c.own?.season?.n ?? 0} games)`;
                      const grade = r.hit == null ? (c.final && c.actual === null ? ' is-dnp' : '') : r.hit ? ' is-hit' : ' is-miss';
                      return (
                        <tr key={c.id} className={`is-click${grade}`} onClick={() => open({ id: c.id, opp: c.opp, venue: c.venue, pos: c.pos, line: c.line, date })}>
                          <td>
                            <div className="nhlx-db-player">
                              <Headshot id={c.id} size={30} />
                              <span><b>{c.name}<Flags c={c} stat={mMarket} soft={false} /></b><small><span className={`nhlx-pos is-${String(c.pos || '').toLowerCase()}`} title={c.line ? `${c.pos}, line ${c.line} tonight${c.carried ? ' (carried from the last lineup)' : ''}` : `${c.pos || 'position unknown'}, no line slot in tonight’s lineup yet`}>{c.pos}{c.line || ''}</span> {c.team} · {c.venue === 'H' ? 'vs' : 'at'} {c.opp}{c.start ? ` · ${fmtTime(c.start)}` : ''}{c.carried ? ' · carried' : ''}</small></span>
                            </div>
                          </td>
                          <td>{m ? <span className={`ir-spot is-${tone}`} title={mTitle}>#{m.rank} {c.pos}</span> : <span className="ir-spot is-none" title={mTitle}>no table</span>}{m?.value != null ? <small className="nhlx-auto-meta" style={{ marginLeft: 6 }} title={mTitle}>{num(m.value, dec)}{m.source === 'stored' ? ' · stored' : ''}</small> : null}</td>
                          {showCentre ? <td className="is-num" title={`Board ${num(lam)} · ${windows}`}><b>{num(r.lambda)}</b>{r.fellBack ? <small>board’s</small> : null}</td> : null}
                          <td className="is-num is-lead" title={r.raw != null ? `The board's read as stated: ${pct(r.raw)}. Shown calibrated to what its stated chances have landed this season.` : undefined}><b>{pct(r.p)}</b><small>{r.fair}</small></td>
                          <td className="small">{r.cleared ? `${r.cleared.n} of last ${r.cleared.of}` : '—'}{r.season?.of ? <small className="nhlx-auto-meta"> · {pct(r.season.n / r.season.of)} this season ({r.season.of})</small> : null}</td>
                          <td className="is-num" title={`${modelTitle} · ${windows}${c.st && c.stTeam && stD ? ` · special teams ${stD > 0 ? '+' : ''}${stD.toFixed(2)} on his λ: ${c.team} should get about ${c.stTeam.ppFor.expected} power plays tonight (${c.stTeam.ppFor.usual} against an average opponent) and kill about ${c.stTeam.ppAgainst.expected} (${c.stTeam.ppAgainst.usual}); ${(active === 'sog' ? c.stTeam.shift.shots : c.stTeam.shift.goals) > 0 ? '+' : ''}${(active === 'sog' ? c.stTeam.shift.shots : c.stTeam.shift.goals).toFixed(2)} ${active === 'sog' ? 'shots' : 'power-play goals'} moved to the power-play units by slot (his slot ${Math.round(c.st.share * 100)}% of them), the side's total untouched` : ''}`}><b>{num(lam)}</b><small>{bar.unit}</small></td>
                          {final ? <td className="is-num nhlx-pk-got">{r.got === undefined ? <small>—</small> : r.got === null ? <small>DNP</small> : <><b>{r.got}</b><small>{bar.unit}</small></>}</td> : null}
                        </tr>
                      );
                    }) : <tr><td colSpan={5 + (showCentre ? 1 : 0) + (final ? 1 : 0)}><small className="ir-nfl-none">Nobody{pos !== 'All' ? ` at ${pos}` : ''} clears {height}+ at {Math.round(floor * 100)}% or better. Lower the bar or the floor{pos !== 'All' ? ', or pick another position' : ''}.</small></td></tr>}
                  </tbody>
                </table>
              </div>
              {fallen.length ? (
                <div className="ir-sh-fell" aria-label={`Under the floor at ${height}+`}>
                  <small className="nhlx-auto-meta">Fell off at {height}+ (his chance, the bar he still clears):</small>
                  {fallen.slice(0, FELL_MAX).map(({ row: c, read: r, thins }) => <span key={c.id} title={`${c.name} · ${pct(r.p)} for ${height}+${thins != null ? ` · still ${Math.round(floor * 100)}%+ at ${thins}+` : ''}`}>{c.name}<b>{pct(r.p)}</b>{thins != null ? <i> · {thins}+</i> : null}</span>)}
                  {fallen.length > FELL_MAX ? <span>… {fallen.length - FELL_MAX} more</span> : null}
                </div>
              ) : null}
            </>
          ) : null}
      </div>
      {data ? <ParlayBuilder date={date} rows={rows} fromOf={parlayFrom} rowsById={rowsById} posNote={pos !== 'All' ? `, the skaters at ${pos} alone` : ''} /> : null}
    </section>
  );
}
