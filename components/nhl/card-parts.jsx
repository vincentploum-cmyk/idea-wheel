'use client';

// The pieces the player card and the goalie card share: the hit-rate badge, the Tonight strip, the split tiles and
// the per-game bar graph.
import { useLayoutEffect, useRef, useState } from 'react';
import { shotPickKey, SHOT_PICK_MIN } from '@/lib/nhl-data/player-odds';

export const num = (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d));
export const pct = (rate) => (rate == null ? '—' : `${Math.round(rate * 100)}%`);
export const mdy = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(2, 4)}` : '');

const gameHead = (g) => `${g.date} · ${g.venue === 'H' ? 'vs' : '@'} ${g.opp}${g.result ? ` · ${g.result}` : ''}`;
const skaterTip = (g) => [gameHead(g), `${g.g} G · ${g.a} A · ${g.sog} SOG${g.sp1 != null ? ` (P1 ${g.sp1}, P2 ${g.sp2}, P3 ${g.sp3})` : ''} · ${g.icf} iCF · ${g.iscf} iSCF · ${g.hits ?? 0} HIT · ${g.blk ?? 0} BLK · ${num(g.toi)} min · ${g.pos}${g.line ? g.line : ''}`];

/** Hit-rate badge: green from 50% up, red below (PropFinder's colouring). */
export function Pct({ rate }) {
  if (rate == null) return <span className="nhlx-pct is-none">—</span>;
  return <span className={`nhlx-pct ${rate >= 0.5 ? 'is-good' : 'is-bad'}`}>{pct(rate)}</span>;
}

/**
 * Tonight's five heights (1+ / 2+ goals, 3+ / 4+ / 5+ shots): the chance Best bets prints for him and under it the
 * least price that chance is worth taking at (`odds` in the player payload, lib/nhl-data/player-odds.js). The book's
 * price is not printed (Vincent, 2026-12-07: "I will see the book price myself"). A cell opens its market at its line.
 * A cell with a call (Strong / Lean / Ceiling, `callOf`, 2026-12-28) leads with the word and prints the chance under it; the rest keep the chance.
 * The highest shots height at 60% or more is washed green, the shots pick to take (`shotPickKey`, 2026-12-12).
 */
export function TonightOdds({ odds, market, line, onPick }) {
  if (!odds?.rows?.length) return null;
  const pick = shotPickKey(odds.rows);
  return (
    <div className="nhlx-pc-odds" role="group" aria-label="Tonight: the model's chance and the minimum odds it is worth">
      {odds.rows.map((r) => (
        <button
          key={r.key}
          type="button"
          className={`nhlx-pc-odd${market === r.market && line === r.line ? ' is-active' : ''}${r.key === pick ? ' is-pick' : ''}`}
          aria-pressed={market === r.market && line === r.line}
          onClick={() => onPick(r.market, r.line)}
          title={`${r.label}: ${r.call ? `${r.call}, ` : ''}${r.p == null ? 'no model read for this date' : `${pct(r.p)} on the board${odds.calibrated ? ' (calibrated)' : ''}, worth taking at ${r.fair || '—'} or better`}${r.key === pick ? ` · the shots pick: the highest shots height at ${Math.round(SHOT_PICK_MIN * 100)}% or more (that rule landed 63% this season)` : ''}`}
        >
          <small>{r.label}</small>
          <b className={r.call ? 'is-call' : undefined}>{r.call || pct(r.p)}</b>
          {r.call ? <span className="nhlx-pc-odd-p">{pct(r.p)}</span> : null}
          <span className="nhlx-pc-odd-min">{r.fair || '—'}</span>
        </button>
      ))}
    </div>
  );
}

/** One split tile: hits/games over the % — click to draw those games. */
export function RateTile({ label, hit, active, onClick, disabled }) {
  const rate = hit?.rate;
  const cls = disabled ? 'is-none' : rate == null ? 'is-none' : rate >= 0.5 ? 'is-good' : 'is-bad';
  return (
    <button type="button" className={`nhlx-rate ${cls}${active ? ' is-active' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={active}>
      <small>{label}</small>
      <b>{hit?.gp ? `${hit.hits}/${hit.gp}` : '—'}</b>
      <span>{hit?.gp ? pct(rate) : ''}</span>
    </button>
  );
}

/**
 * Per-game columns against the line (`tip(game)` → [head, detail] words the hover; the skater's by default), drawn PropFinder's way: a flat bar per game, green
 * over the line and red under, the value inside, shot attempts (iCF) as an outline when
 * "Total shots" is on, the average as a line with its pill at the right. `showSlot`: the position and line he played that
 * night under each bar ("C2", `slotOf`), on every split of the player card's graph (Vincent, 2026-12-16: "When we see the
 * h2h per player can we also display the position he played during those games?", then "show the positions under the
 * graph for the others L10, L10 etc as well"); the goalie card leaves it off.
 */
export const slotOf = (g) => (g?.pos ? `${g.pos}${g.line ? g.line : ''}` : '');
export function Histogram({ games, statKey, line, avgValue, showTotal, unit, tip = skaterTip, showSlot = false }) {
  const [hover, setHover] = useState(null);
  // The bars share the pane's width (a slot per game, 28px at the least, scrolling beyond that).
  const box = useRef(null);
  const [width, setWidth] = useState(720);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const read = () => setWidth(el.clientWidth || 720);
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const n = games.length;
  const padL = 30; const padR = 70; const padB = showSlot ? 50 : 36; const padT = 18; const H = showSlot ? 244 : 230;
  const slot = Math.max(28, Math.min(120, Math.floor((width - padL - padR) / Math.max(n, 1))));
  const W = padL + n * slot + padR;
  const totalKey = statKey === 'sog' ? 'icf' : null;
  const vals = games.map((g) => Number(g[statKey]) || 0);
  const tots = showTotal && totalKey ? games.map((g) => Number(g[totalKey]) || 0) : [];
  const max = Math.max(Math.ceil(line) + 1, ...vals, ...tots, 1);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const step = max <= 8 ? 1 : max <= 16 ? 2 : 5;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const bw = Math.max(8, slot * 0.78);
  return (
    <div className="nhlx-hist">
      <div className="nhlx-hist-scroll" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: W, minWidth: '100%' }} role="img" aria-label={`${unit} per game, ${n} games`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR + 10} y1={y(t)} y2={y(t)} className="nhlx-hist-grid" />
              <text x={padL - 8} y={y(t) + 4} className="nhlx-hist-tick" textAnchor="end">{t}</text>
            </g>
          ))}
          <line x1={padL} x2={W - padR + 10} y1={y(0)} y2={y(0)} className="nhlx-hist-base" />
          {games.map((g, i) => {
            const v = vals[i];
            const x = padL + i * slot + (slot - bw) / 2;
            const top = y(v);
            const h = Math.max(0, y(0) - top);
            const over = v > line;
            const tot = tots[i];
            return (
              <g key={`${g.gameId}-${i}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={padL + i * slot} y={padT} width={slot} height={H - padT - padB} fill="transparent" />
                {tot != null && tot > v && (
                  <>
                    <rect x={x} y={y(tot)} width={bw} height={y(0) - y(tot)} className="nhlx-hist-total" />
                    <text x={x + bw / 2} y={y(tot) - 5} className="nhlx-hist-totlbl" textAnchor="middle">T:{tot}</text>
                  </>
                )}
                {v > 0 ? <rect x={x} y={top} width={bw} height={h} className={over ? 'nhlx-hist-over' : 'nhlx-hist-under'} /> : <rect x={x} y={y(0) - 3} width={bw} height={3} className="nhlx-hist-under" />}
                {v > 0 && h > 16 ? <text x={x + bw / 2} y={top + 14} className="nhlx-hist-val" textAnchor="middle">{v}</text>
                  : <text x={x + bw / 2} y={top - 5} className="nhlx-hist-val is-out" textAnchor="middle">{v}</text>}
                {(slot >= 40 || i % 2 === 0) && (
                  <>
                    <text x={x + bw / 2} y={H - padB + 14} className="nhlx-hist-x" textAnchor="middle">{g.venue === 'H' ? 'vs' : '@'} {g.opp}</text>
                    <text x={x + bw / 2} y={H - padB + 27} className="nhlx-hist-x nhlx-hist-date" textAnchor="middle">{mdy(g.date)}</text>
                  </>
                )}
                {/* The slot fits a 28px column, so every bar carries it, even where the opponent and date skip one. */}
                {showSlot && slotOf(g) ? <text x={x + bw / 2} y={H - padB + 41} className="nhlx-hist-x nhlx-hist-slot" textAnchor="middle">{slotOf(g)}</text> : null}
              </g>
            );
          })}
          <line x1={padL} x2={W - padR + 10} y1={y(line)} y2={y(line)} className="nhlx-hist-line" />
          {avgValue != null && (
            <g>
              <line x1={padL} x2={W - padR + 10} y1={y(avgValue)} y2={y(avgValue)} className="nhlx-hist-avg" />
              <rect x={W - padR + 12} y={y(avgValue) - 10} width={56} height={20} rx={4} className="nhlx-hist-avgpill" />
              <text x={W - padR + 40} y={y(avgValue) + 4} className="nhlx-hist-avgtxt" textAnchor="middle">{num(avgValue, 1)} AVG</text>
            </g>
          )}
        </svg>
      </div>
      {hover != null && games[hover] && (
        <div className="nhlx-hist-tip">
          <b>{tip(games[hover])[0]}</b>
          <span>{tip(games[hover])[1]}</span>
        </div>
      )}
    </div>
  );
}

