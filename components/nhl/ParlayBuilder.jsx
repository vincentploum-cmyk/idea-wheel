'use client';

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { buildParlays, parlayRules, legKey, parlayHit, legHit, parlayText, placedOf, expectedHits, legTypesOf, legsFor, legLabel, MARKET_UNIT, LEG_FLOORS, PARLAY_CAP, PARLAY_SIZES, PARLAY_DEFAULTS } from '@/lib/nhl-data/parlays-pure';

// The parlay builder under the shuffle (Vincent, 2026-12-01: "help me control the number of parlays and avoid
// duplicates"). The legs come from its own menu (3+ / 4+ / 5+ SOG, 1+ / 2+ G, 1+ / 2+ points, each with a floor),
// read on the shuffle's read and the position picked; the menu and the rules (how many parlays, legs in each, skaters two parlays may share, parlays a skater may
// be in, legs from one game) are kept on the device, and so are the parlays marked placed, per slate date: they
// count toward the total and the rules, so a rebuild after a bar moves never hands back a ticket already on.
// lib/nhl-data/parlays-pure.js builds them.

const RULES_KEY = 'ir:nhl:parlay-rules';
const PLACED_KEY = (date) => `ir:nhl:parlays:${date}`;
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const pct1 = (v) => (v == null ? '—' : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`);
const unitOf = (m) => MARKET_UNIT[m] || m;

// localStorage through useSyncExternalStore, as the picks boards keep their value floors (components/picks/value-filters.js):
// the server render and the first client render agree on the defaults, the stored copy taking over on the client.
const listeners = new Set();
const notify = () => { for (const l of listeners) l(); };
const subscribe = (l) => { listeners.add(l); window.addEventListener('storage', l); return () => { listeners.delete(l); window.removeEventListener('storage', l); }; };
const readRaw = (key) => { try { return window.localStorage.getItem(key) || ''; } catch { return ''; } };
const writeJson = (key, v) => { try { if (v == null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage off */ } notify(); };
const parseJson = (raw, fallback) => { if (!raw) return fallback; try { return JSON.parse(raw) ?? fallback; } catch { return fallback; } };
function useStored(key, fallback) {
  const raw = useSyncExternalStore(subscribe, useCallback(() => (key ? readRaw(key) : ''), [key]), () => '');
  return useMemo(() => parseJson(raw, fallback), [raw]);   // eslint-disable-line react-hooks/exhaustive-deps
}

function Picker({ label, value, options, onChange, title, fmt = (v) => v }) {
  return (
    <label className="ir-pl-rule" title={title}>
      <small>{label}</small>
      <select className="nhlx-input nhlx-input-sm" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}>
        {options.map((o) => <option key={o} value={o}>{fmt(o)}</option>)}
      </select>
    </label>
  );
}

function Leg({ l, hit }) {
  const tone = hit === true ? ' is-hit' : hit === false ? ' is-miss' : '';
  return (
    <span className={`ir-pl-leg${tone}`} title={`${l.name} (${l.team}${l.opp ? ` ${l.venue === 'H' ? 'vs' : 'at'} ${l.opp}` : ''}) · ${l.height}+ ${unitOf(l.market)} · ${pct(l.p)}${l.fair ? `, break-even ${l.fair}` : ''}${hit === true ? ' · landed' : hit === false ? ' · missed' : ''}`}>
      <b>{l.name}</b> {l.height}+ {unitOf(l.market)} <i>{pct(l.p)}</i>
    </span>
  );
}

/**
 * `rows` the slate's skaters on the position picked; `fromOf(market)` the shuffle's read for shots and goals; `rowsById`
 * every skater on the slate by id (his box score once final grades the legs); `date` the slate's.
 */
export default function ParlayBuilder({ date, rows, fromOf, rowsById, posNote = '' }) {
  const storedRules = useStored(RULES_KEY, null);
  const rules = useMemo(() => parlayRules({ ...PARLAY_DEFAULTS, ...(storedRules || {}) }), [storedRules]);
  const types = useMemo(() => legTypesOf(storedRules?.legs), [storedRules]);
  const legChoices = Object.fromEntries(types.map((t) => [t.key, { on: t.on, floor: t.floor }]));
  const setRules = (patch) => writeJson(RULES_KEY, { ...rules, legs: legChoices, ...patch });
  const setLeg = (key, patch) => setRules({ legs: { ...legChoices, [key]: { ...legChoices[key], ...patch } } });
  const placedRaw = useStored(date ? PLACED_KEY(date) : null, []);
  const placedList = useMemo(() => (Array.isArray(placedRaw) ? placedRaw : []), [placedRaw]);
  const [copied, setCopied] = useState('');
  const [now] = useState(() => Date.now());

  // The pool: every leg type switched on, the skaters holding its floor; a game under way is out once any game is
  // still to start (a past slate keeps every game, to read back what the rules would have built).
  const { legs: allLegs, counts } = useMemo(() => legsFor(rows, types, fromOf), [rows, types, fromOf]);
  const hasPoints = rows.some((r) => r.points);
  const anyAhead = allLegs.some((l) => !l.start || Date.parse(l.start) > now);
  const legs = useMemo(() => (anyAhead ? allLegs.filter((l) => !l.start || Date.parse(l.start) > now) : allLegs), [allLegs, anyAhead, now]);
  const started = allLegs.length - legs.length;
  const out = useMemo(() => buildParlays(legs, rules, placedList), [legs, rules, placedList]);
  const shown = [...out.placed.map((p) => ({ ...p, isPlaced: true })), ...out.built];
  const total = out.placed.length + out.room;   // what the rules allow, placed included
  const short = rules.count > out.placed.length + out.built.length;

  const actualOf = useCallback((id) => { const r = rowsById.get(id); return r && r.final ? r.actual : undefined; }, [rowsById]);
  const graded = shown.map((p) => parlayHit(p, actualOf));
  const landed = graded.filter((h) => h === true).length;
  const missed = graded.filter((h) => h === false).length;
  const skaters = out.uses.length;
  const topUses = out.uses.filter((u) => u.n > 1);

  const place = (p) => writeJson(PLACED_KEY(date), [...placedList, placedOf(p)]);
  const unplace = (p) => { const next = placedList.filter((x) => x.key !== p.key); writeJson(PLACED_KEY(date), next.length ? next : null); };
  const clearPlaced = () => writeJson(PLACED_KEY(date), null);
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1600); } catch { setCopied('fail'); }
  };
  const allText = shown.map((p, i) => `${i + 1}. ${parlayText(p)} (${pct1(p.p)}, ${p.fair})`).join('\n');

  const countOpts = Array.from({ length: PARLAY_CAP }, (_, i) => i + 1);
  const usesOpts = Array.from({ length: 10 }, (_, i) => i + 1);
  const sharedOpts = Array.from({ length: rules.size }, (_, i) => i);
  const gameOpts = Array.from({ length: rules.size }, (_, i) => i + 1);
  const onText = types.filter((t) => t.on).map((t) => `${legLabel(t)} at ${Math.round(t.floor * 100)}%`).join(', ') || 'no leg type on';

  return (
    <section className="ir-sh ir-pl" aria-label="Parlays">
      <div className="ir-sh-head">
        <div>
          <h3 className="ir-sh-title">Parlays<small>{shown.length} of {rules.count}{out.placed.length ? ` · ${out.placed.length} placed` : ''} · room for {total} under these rules</small></h3>
          <p className="nhlx-auto-meta">Built from the legs picked below ({onText}{posNote}; shots and goals on the shuffle’s read, points on the saved run’s own figures): each parlay the likeliest the rules still allow against the ones before it, the legs’ chances multiplied as if apart. Never the same parlay twice; the rules below set how far two may overlap and how often one skater may appear. Mark a parlay placed and it stays, counts toward the total and the rules, and is never built again for this date.</p>
        </div>
      </div>

      <div className="ir-pl-rules">
        <div className="ir-pl-rule ir-pl-types-rule">
          <small>Legs from · tap to switch on, the floor under each</small>
          <div className="ir-pl-types" role="group" aria-label="Which legs go in the pool">
            {types.map((t) => {
              const noPts = t.market === 'pts' && !hasPoints;
              return (
                <div key={t.key} className={`ir-pl-type${t.on ? ' is-on' : ''}`}>
                  <button type="button" aria-pressed={t.on} onClick={() => setLeg(t.key, { on: !t.on })} title={noPts ? 'No saved model run for this slate: points need the run’s own figures' : `${counts[t.key] ?? 0} skaters at ${legLabel(t)} with a chance of ${Math.round(t.floor * 100)}% or better${t.market === 'pts' ? ' (the saved run’s figure as stated)' : ''}`}>
                    {legLabel(t)}<i>{noPts ? '—' : counts[t.key] ?? 0}</i>
                  </button>
                  <select className="nhlx-input" value={t.floor} onChange={(e) => setLeg(t.key, { floor: Number(e.target.value) })} aria-label={`Floor for ${legLabel(t)}`}>
                    {LEG_FLOORS.map((f) => <option key={f} value={f}>{Math.round(f * 100)}%+</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
        <Picker label="Parlays" value={rules.count} options={countOpts} onChange={(v) => setRules({ count: v })} title="How many parlays you want for the slate, placed ones included" />
        <Picker label="Legs each" value={rules.size} options={PARLAY_SIZES} onChange={(v) => setRules({ size: v, maxShared: Math.min(rules.maxShared, v - 1), maxPerGame: Math.min(rules.maxPerGame, v) })} title="Legs in every parlay" />
        <Picker label="Shared skaters" value={rules.maxShared} options={sharedOpts} onChange={(v) => setRules({ maxShared: v })} fmt={(v) => (v === 0 ? 'none' : `up to ${v}`)} title="The most skaters any two parlays may have in common: none keeps every parlay apart; one less than the legs only stops exact repeats" />
        <Picker label="Skater in" value={Math.min(rules.maxUses, 10)} options={usesOpts} onChange={(v) => setRules({ maxUses: v })} fmt={(v) => `${v} parlay${v === 1 ? '' : 's'} max`} title="The most parlays one skater may be in: his one bad night sinks every parlay he is in" />
        <Picker label="Legs a game" value={rules.maxPerGame} options={gameOpts} onChange={(v) => setRules({ maxPerGame: v })} fmt={(v) => `${v} max`} title="The most legs from one game in a parlay: legs in one game move together, which the multiplied chance does not see" />
        <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => writeJson(RULES_KEY, null)} title={`Back to ${PARLAY_DEFAULTS.count} parlays of ${PARLAY_DEFAULTS.size}, up to ${PARLAY_DEFAULTS.maxShared} shared, ${PARLAY_DEFAULTS.maxUses} a skater, ${PARLAY_DEFAULTS.maxPerGame} a game`}>Reset</button>
      </div>

      <p className="ir-pl-sum">
        <b>{shown.length}</b> parlay{shown.length === 1 ? '' : 's'} · {skaters} skater{skaters === 1 ? '' : 's'} from a pool of {out.pool} leg{out.pool === 1 ? '' : 's'}
        {shown.length ? <> · expected to land <b title="The sum of the parlays’ chances: how many of them should land on an average night, whatever they share">{expectedHits(shown).toFixed(2)}</b> of {shown.length}</> : null}
        {landed || missed ? <> · <span className="ir-pl-hit">{landed} landed</span>, <span className="ir-pl-miss">{missed} missed</span></> : null}
        {started ? <small className="nhlx-auto-meta"> · {started} leg{started === 1 ? '' : 's'} left out: the game is under way</small> : null}
      </p>
      {short ? (
        <p className="nhlx-auto-meta ir-pl-short">
          {out.pool < rules.size ? `The pool has ${out.pool} leg${out.pool === 1 ? '' : 's'}, fewer than a parlay needs: switch more legs on or lower a floor.` : `The rules leave room for ${total}, not ${rules.count}: allow more shared skaters, more parlays a skater or more legs a game, use fewer legs, or switch more legs on or lower a floor for a bigger pool.`}
        </p>
      ) : null}
      {out.capped ? <p className="nhlx-auto-meta">A search ran long on this pool: the later parlays are the best found, not proven the best.</p> : null}

      {shown.length ? (
        <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
          <table className="nhlx-db-table nhlx-pk-table ir-pl-table">
            <thead>
              <tr>
                <th className="is-num">#</th>
                <th>Legs</th>
                <th className="is-num" title="The legs’ chances multiplied, and the break-even price under it: take the parlay only at a longer price">Chance</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((p, i) => {
                const hit = graded[i];
                return (
                  <tr key={p.key} className={hit === true ? 'is-hit' : hit === false ? 'is-miss' : ''}>
                    <td className="is-num">{i + 1}</td>
                    <td>
                      <div className="ir-pl-legs">{p.legs.map((l) => <Leg key={legKey(l)} l={l} hit={legHit(l, actualOf)} />)}</div>
                    </td>
                    <td className="is-num is-lead"><b>{pct1(p.p)}</b><small>{p.fair}</small></td>
                    <td className="ir-pl-acts">
                      {p.isPlaced
                        ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm is-on" aria-pressed="true" onClick={() => unplace(p)} title={`Placed${p.placedAt ? ` ${new Date(p.placedAt).toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''}: kept for this date and never built again. Press to take it off`}>Placed</button>
                        : <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" aria-pressed="false" onClick={() => place(p)} title="Keep this parlay for the date: it counts toward the total and the rules, and no rebuild hands it back">Place</button>}
                      <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => copy(parlayText(p), p.key)} title={parlayText(p)}>{copied === p.key ? 'Copied' : 'Copy'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {topUses.length ? (
        <div className="ir-sh-fell" aria-label="Skaters in more than one parlay">
          <small className="nhlx-auto-meta">In more than one parlay (at most {rules.maxUses}):</small>
          {topUses.map((u) => <span key={u.player}>{u.name}<b className="ir-pl-uses">×{u.n}</b></span>)}
        </div>
      ) : null}

      {shown.length ? (
        <div className="ir-pl-foot">
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => copy(allText, 'all')}>{copied === 'all' ? 'Copied' : `Copy all ${shown.length}`}</button>
          {out.placed.length ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={clearPlaced}>Clear placed</button> : null}
          {copied === 'fail' ? <small className="nhlx-auto-meta">The clipboard is off in this browser.</small> : null}
        </div>
      ) : null}
    </section>
  );
}
