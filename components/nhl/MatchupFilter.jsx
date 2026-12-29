'use client';

import { FILTER_POS, NEW_RULE, ruleValue } from '@/lib/nhl-data/defense-filter';
import { rankTone } from './pf-ui';

const Pick = ({ label, value, options, onChange }) => (
  <select className="nhlx-input nhlx-input-sm" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
  </select>
);

/**
 * The filter at the top of the Matchups tab, one sentence ("Opponent allows · L5 · Goals · to centers · at least · 2.0 a game")
 * off the opponent's PropFinder table; the defenses that match follow, a press going to the game; with none, the closest
 * three. One filter only (Vincent, 2026-12-29: "I don't need the and allows").
 */
export function MatchupFilter({ rule, onRule, tabs, stats, result, onJump }) {
  if (!tabs.length || !stats.length) return null;
  const set = (patch) => onRule({ ...rule, ...patch });
  const used = !!(rule.tab || rule.stat || rule.value);
  const todo = [rule.tab ? null : 'pick a window', rule.stat ? null : 'pick a stat', ruleValue(rule) == null ? 'type a number' : null].filter(Boolean);
  const figures = (h) => <><b>{h.opp}</b><span>{h.cell.value.toFixed(2)}{h.cell.rank ? <i className={`nhlx-mf-rank ${rankTone(h.cell.rank, h.cell.of)}`}>#{h.cell.rank}</i> : null}</span><small>vs {h.team}</small></>;
  return (
    <section className="nhlx-mf" aria-label="Filter the matchups">
      <div className="nhlx-mf-row">
        <span className="nhlx-mf-word">Opponent allows</span>
        <Pick label="Window" value={rule.tab} options={[['', 'Window'], ...tabs]} onChange={(tab) => set({ tab })} />
        <Pick label="Stat allowed" value={rule.stat} options={[['', 'Stat'], ...stats]} onChange={(stat) => set({ stat })} />
        <Pick label="To position" value={rule.pos} options={FILTER_POS.map(([k, l]) => [k, `to ${l}`])} onChange={(pos) => set({ pos })} />
        <Pick label="At least or at most" value={rule.dir} options={[['over', 'at least'], ['under', 'at most']]} onChange={(dir) => set({ dir })} />
        <input className="nhlx-input nhlx-input-sm nhlx-mf-num" type="text" inputMode="decimal" placeholder="2.0" value={rule.value} onChange={(e) => set({ value: e.target.value })} aria-label="Number a game" />
        <span className="nhlx-mf-word">a game</span>
      </div>
      {used ? (
        <>
          <div className="nhlx-mf-foot">
            <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => onRule(NEW_RULE)}>Clear</button>
            <p role="status">
              {!result.active
                ? `To filter the games, ${todo.join(' and ')}.`
                : result.hits.length
                ? `${result.hits.length} defense${result.hits.length === 1 ? '' : 's'} match${result.hits.length === 1 ? 'es' : ''}`
                : result.closest.length ? 'No defense matches. Closest:' : 'No defense matches.'}
              {result.missing.length ? ` No figure for ${result.missing.join(', ')}.` : ''}
            </p>
          </div>
          {result.active ? <div className="nhlx-mf-hits">
            {result.hits.map((h) => <button key={`${h.gameId}|${h.opp}`} type="button" className="nhlx-mf-hit" onClick={() => onJump(h)}>{figures(h)}</button>)}
            {result.closest.map((h) => <span key={`${h.gameId}|${h.opp}`} className="nhlx-mf-hit is-static">{figures(h)}</span>)}
          </div> : null}
        </>
      ) : null}
    </section>
  );
}
