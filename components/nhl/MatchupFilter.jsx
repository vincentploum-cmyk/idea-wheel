'use client';

import { FILTER_POS, MAX_RULES, NEW_RULE } from '@/lib/nhl-data/defense-filter';
import { rankTone } from './pf-ui';

const Pick = ({ label, value, options, onChange }) => (
  <select className="nhlx-input nhlx-input-sm" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
  </select>
);

/**
 * The filter at the top of the Matchups tab: each row reads as a sentence ("L5 · Goals · to centers · over · 2.0 a game")
 * off the opponent's PropFinder table; the defenses that meet every row follow, a press going to the game; with none, the closest three.
 */
export function MatchupFilter({ rules, onRules, tabs, stats, result, onJump }) {
  if (!tabs.length || !stats.length) return null;
  const set = (i, patch) => onRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const figures = (h) => <><b>{h.opp}</b>{h.cells.map((c, i) => <span key={i}>{c.value.toFixed(2)}{c.rank ? <i className={`nhlx-mf-rank ${rankTone(c.rank, c.of)}`}>#{c.rank}</i> : null}</span>)}<small>vs {h.team}</small></>;
  return (
    <section className="nhlx-mf" aria-label="Filter the matchups">
      {rules.map((r, i) => (
        <div key={i} className="nhlx-mf-row">
          <span className="nhlx-mf-word">{i ? 'and allows' : 'Opponent allows'}</span>
          <Pick label="Window" value={r.tab} options={tabs} onChange={(tab) => set(i, { tab })} />
          <Pick label="Stat allowed" value={r.stat} options={stats} onChange={(stat) => set(i, { stat })} />
          <Pick label="To position" value={r.pos} options={FILTER_POS.map(([k, l]) => [k, `to ${l}`])} onChange={(pos) => set(i, { pos })} />
          <Pick label="Over or under" value={r.dir} options={[['over', 'over'], ['under', 'under']]} onChange={(dir) => set(i, { dir })} />
          <input className="nhlx-input nhlx-input-sm nhlx-mf-num" type="text" inputMode="decimal" placeholder="2.0" value={r.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Number a game" />
          <span className="nhlx-mf-word">a game</span>
          {i ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" onClick={() => onRules(rules.filter((_, j) => j !== i))} aria-label="Remove this filter">×</button> : null}
        </div>
      ))}
      <div className="nhlx-mf-foot">
        {rules.length < MAX_RULES ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => onRules([...rules, { ...NEW_RULE, tab: rules[rules.length - 1].tab }])}>Add filter</button> : null}
        {result.active || rules.length > 1 ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => onRules([NEW_RULE])}>Clear</button> : null}
        {result.active ? (
          <p role="status">
            {result.hits.length
              ? `${result.hits.length} defense${result.hits.length === 1 ? '' : 's'} match${result.hits.length === 1 ? 'es' : ''}`
              : result.closest.length ? 'No defense matches. Closest:' : 'No defense matches.'}
            {result.missing.length ? ` No figure for ${result.missing.join(', ')}.` : ''}
          </p>
        ) : null}
      </div>
      {result.active && (result.hits.length || result.closest.length) ? <div className="nhlx-mf-hits">
        {result.hits.map((h) => <button key={`${h.gameId}|${h.opp}`} type="button" className="nhlx-mf-hit" onClick={() => onJump(h)}>{figures(h)}</button>)}
        {result.closest.map((h) => <span key={`${h.gameId}|${h.opp}`} className="nhlx-mf-hit is-static">{figures(h)}</span>)}
      </div> : null}
    </section>
  );
}
