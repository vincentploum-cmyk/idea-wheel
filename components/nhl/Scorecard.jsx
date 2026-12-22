'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PfTable } from './pf-ui';

// The scorecard on the History tab: the saved runs graded against the stored box
// scores (/api/nhl/data/scorecard). Tables only; colour marks where the calls landed
// above or below what the model said.

const pct = (v, d = 0) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const num = (v, d = 2) => (v == null ? '—' : Number(v).toFixed(d));
const signed = (v, d = 2) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(d)}`);
const fmtDate = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');

/** Hit rate against what the model said, in points; tinted once there is a sample. */
function Diff({ s }) {
  if (!s || !s.n || s.avg == null || s.hit == null) return <td className="is-num">—</td>;
  const d = (s.hit - s.avg) * 100;
  const cls = s.n >= 20 && Math.abs(d) >= 5 ? (d > 0 ? ' is-over' : ' is-under') : '';
  return <td className={`is-num${cls}`} title={`Hit rate minus the model's average probability (${s.n} calls)`}>{d > 0 ? '+' : ''}{d.toFixed(0)} pts</td>;
}

const HitCell = ({ s }) => <td className="is-num">{s?.n ? <><b>{pct(s.hit)}</b><small>{s.n}</small></> : '—'}</td>;

function MarketsTable({ markets }) {
  return (
    <div className="nhlx-db-table-wrap">
      <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
        <thead>
          <tr>
            <th>Market</th>
            <th className="is-num" title="Player-games with a probability for this market">Calls</th>
            <th className="is-num" title="The model's average probability over those calls">Model said</th>
            <th className="is-num" title="How often the stat line was reached">Hit</th>
            <th className="is-num" title="Hit minus said: positive means the calls came in more often than promised">Diff</th>
            <th className="is-num" title="Brier score: mean squared error of the probabilities (0 is perfect, 0.25 is a coin flip)">Brier</th>
            <th className="is-num" title="Calls with the model's gate open">Gate open</th>
            <th className="is-num" title="Calls with the gate closed">Gate closed</th>
            <th className="is-num" title="Players whose best bet was this market">Best-bet calls</th>
          </tr>
        </thead>
        <tbody>
          {markets.map((m) => (
            <tr key={m.key}>
              <td><b>{m.label}</b></td>
              <td className="is-num">{m.n}</td>
              <td className="is-num">{pct(m.avg)}</td>
              <td className="is-num"><b>{pct(m.hit)}</b></td>
              <Diff s={m} />
              <td className="is-num">{m.brier == null ? '—' : m.brier.toFixed(3)}</td>
              <HitCell s={m.gate.open} />
              <HitCell s={m.gate.closed} />
              <HitCell s={m.best} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BoardsTable({ picks }) {
  return (
    <div className="nhlx-db-table-wrap">
      <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
        <thead>
          <tr><th>Board</th><th className="is-num">Plays</th><th className="is-num">3+ SOG</th><th className="is-num">4+ SOG</th><th className="is-num">1+ goal</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><b>Top 5 shots plays</b> <small>per slate</small></td>
            <td className="is-num">{picks.shots.n}</td>
            <HitCell s={picks.shots.s3} />
            <HitCell s={picks.shots.s4} />
            <td className="is-num">—</td>
          </tr>
          <tr>
            <td><b>Top 5 goal plays</b> <small>per slate</small></td>
            <td className="is-num">{picks.goals.n}</td>
            <td className="is-num">—</td>
            <td className="is-num">—</td>
            <HitCell s={picks.goals.g1} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function ScoreRows({ rows, label }) {
  return (
    <div className="nhlx-db-table-wrap">
      <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
        <thead><tr><th>{label}</th><th className="is-num">Calls</th><th className="is-num">Said</th><th className="is-num">Hit</th><th className="is-num">Diff</th></tr></thead>
        <tbody>
          {rows.map(([k, s]) => (
            <tr key={k} className={s.n ? '' : 'is-muted'}>
              <td>{k}</td>
              <td className="is-num">{s.n}</td>
              <td className="is-num">{pct(s.avg)}</td>
              <td className="is-num"><b>{pct(s.hit)}</b></td>
              <Diff s={s} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The 1+ point calibration experiment (lib/nhl-data/points-calibration.js, the flag NEXT_PUBLIC_NHL_P1P_CALIBRATION):
 * the model's figure and the calibrated one on the same player-games, the buckets side by side, and the picks that move.
 */
export function P1pExperiment({ x }) {
  if (!x?.n) return <div className="nhlx-empty">No graded 1+ point calls in this range.</div>;
  const better = (k, lower = true) => (x.base[k] == null || x.cal[k] == null ? null : (lower ? x.cal[k] < x.base[k] : x.cal[k] > x.base[k]) ? 'cal' : 'base');
  const bBrier = better('brier');
  const bLog = better('logLoss');
  const rows = [['base', 'Model’s figure', 'original 1+ probability'], ['cal', 'Calibrated', 'sigmoid(−0.117 + 0.53 × logit p)']];
  return (
    <>
      <div className="nhlx-db-table-wrap">
        <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
          <thead>
            <tr>
              <th>1+ point</th>
              <th className="is-num">Calls</th>
              <th className="is-num">Said</th>
              <th className="is-num">Hit</th>
              <th className="is-num">Diff</th>
              <th className="is-num" title="Mean squared error of the probabilities (lower is better)">Brier</th>
              <th className="is-num" title="Mean log loss of the probabilities (lower is better)">Log loss</th>
              <th className="is-num" title="Skaters with the flame (1+ point ≥ 50%, 2.0+ iSCF/G, 16+ min), graded on 1+ point">Flame</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, label, how]) => (
              <tr key={k}>
                <td><b>{label}</b> <small>{how}</small></td>
                <td className="is-num">{x[k].n}</td>
                <td className="is-num">{pct(x[k].avg)}</td>
                <td className="is-num"><b>{pct(x[k].hit)}</b></td>
                <Diff s={x[k]} />
                <td className={`is-num${bBrier === k ? ' is-best' : ''}`}>{x[k].brier == null ? '—' : x[k].brier.toFixed(4)}</td>
                <td className={`is-num${bLog === k ? ' is-best' : ''}`}>{x[k].logLoss == null ? '—' : x[k].logLoss.toFixed(4)}</td>
                <HitCell s={x.fire[k]} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="nhlx-sc-grid">
        <ScoreRows label="Model’s figure" rows={x.buckets.map((b) => [b.label, b.base])} />
        <ScoreRows label="Calibrated" rows={x.buckets.map((b) => [b.label, b.cal])} />
      </div>
      <p className="nhlx-auto-meta">
        {x.logged} of {x.n} calls come from runs that carried the calibrated figure themselves; the rest are the same fixed curve applied here to the run’s figure, which gives the same number. The audit fitted the curve on seven slates of last month, so judge it on the slates since it went in. The calibrated figure moved the calls by {signed(x.meanShift * 100, 1)} points on average. 2+ points sits above the calibrated 1+ on {x.twoOverOne} call{x.twoOverOne === 1 ? '' : 's'}. The best-bet market changes on {x.best.changed} player-game{x.best.changed === 1 ? '' : 's'} ({x.best.toPoint} to 1+ point, {x.best.fromPoint} away from it): those calls hit {pct(x.best.base.hit)} as the model picks them and {pct(x.best.cal.hit)} as the calibrated figure would.
      </p>
    </>
  );
}

/**
 * The predicted scores, graded: the stored pre-game projection (the board's blend before puck drop), the run's Σ λ goals
 * and the study's Σ λ per side, each against the finals — the bias and the miss per team, the total's, how often the
 * winner was called and the Brier of the home-win chance.
 */
function ScoresTable({ scores }) {
  const reads = [
    ['stored', 'Projected score', 'the board’s blend stored before puck drop: the skaters’ λ added up, the team reads, home ice, special teams'],
    ['run', 'Run’s Σ λ goals', 'the saved run’s λ goals added over each side’s graded skaters'],
    ['study', 'Study’s Σ λ goals', 'the study’s λ goals the same way, as it stood that morning'],
  ];
  const rows = reads.map(([k, label, how]) => [k, label, how, scores?.[k]]).filter(([, , , s]) => s);
  return (
    <>
      <div className="nhlx-db-table-wrap">
        <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
          <thead>
            <tr>
              <th>Read</th>
              <th className="is-num" title="Games graded">Games</th>
              <th className="is-num" title="Projected minus actual goals, per team (plus = over)">Team bias</th>
              <th className="is-num" title="Mean absolute error per team, in goals">Team MAE</th>
              <th className="is-num" title="Projected goals in the game, average">Total said</th>
              <th className="is-num" title="Actual goals in the game, average">Total</th>
              <th className="is-num" title="Mean absolute error on the total">Total MAE</th>
              <th className="is-num" title="How often the side given the better chance won">Winner called</th>
              <th className="is-num" title="Brier of the home side’s chance to win (0.25 = a coin flip)">Brier</th>
              <th className="is-num" title="The home side’s chance as said, and how often it won">Home said · won</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, label, how, s]) => (
              <tr key={k} className={k === 'stored' ? 'is-model' : ''}>
                <td><b>{label}</b> <small>{how}</small></td>
                <td className="is-num">{s.n || 0}</td>
                <td className="is-num">{s.n ? signed(s.team.bias) : '—'}</td>
                <td className="is-num">{s.n ? num(s.team.mae) : '—'}</td>
                <td className="is-num">{s.n ? num(s.total.projected, 1) : '—'}</td>
                <td className="is-num">{s.n ? num(s.total.actual, 1) : '—'}</td>
                <td className="is-num">{s.n ? num(s.total.mae) : '—'}</td>
                <td className="is-num">{s.winner ? <><b>{pct(s.winner.called)}</b><small>{s.winner.n}</small></> : '—'}</td>
                <td className="is-num">{s.winner ? s.winner.brier.toFixed(3) : '—'}</td>
                <td className="is-num">{s.winner ? `${pct(s.winner.homeSaid)} · ${pct(s.winner.homeWon)}` : '—'}</td>
              </tr>
            ))}
            {!rows.length || rows.every(([, , , s]) => !s.n) ? <tr><td colSpan={10}><small>No game graded yet: the projections are stored before puck drop from today on, and the run’s sums need {scores?.minGraded ?? 14} graded skaters a side.</small></td></tr> : null}
          </tbody>
        </table>
      </div>
      {scores?.games?.length ? (
        <div className="nhlx-db-table-wrap">
          <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
            <thead>
              <tr><th>Game</th><th className="is-num">Final</th><th className="is-num" title="The stored pre-game projection">Projected</th><th className="is-num" title="The run’s Σ λ goals per side">Run</th><th className="is-num" title="The study’s Σ λ goals per side">Study</th><th className="is-num" title="The home side’s chance to win, off the projected score (the run’s without one)">Home win</th></tr>
            </thead>
            <tbody>
              {scores.games.map((g) => {
                const won = g.final.home > g.final.away;
                const sc = (e) => (e ? `${e[g.away].toFixed(1)} – ${e[g.home].toFixed(1)}` : '—');
                return (
                  <tr key={`${g.date}-${g.gameId}`}>
                    <td><b>{g.away} @ {g.home}</b> <small>{fmtDate(g.date)}</small></td>
                    <td className="is-num"><b>{g.final.away} – {g.final.home}</b></td>
                    <td className="is-num">{sc(g.stored)}</td>
                    <td className="is-num">{sc(g.run)}</td>
                    <td className="is-num">{sc(g.study)}</td>
                    <td className={`is-num${g.homeWin == null ? '' : (g.homeWin >= 0.5) === won ? ' is-over' : ' is-under'}`}>{pct(g.homeWin)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}

/** A return per unit staked, tinted. */
const Ret = ({ s }) => <td className={`is-num${s?.n >= 20 && s.ret != null ? (s.ret > 0 ? ' is-over' : s.ret < 0 ? ' is-under' : '') : ''}`} title="A flat stake on every play at the book’s price: the return per unit (+0.05 = five cents won per unit staked)">{s?.n ? signed(s.ret) : '—'}</td>;

function EdgeRows({ label, rows }) {
  return (
    <div className="nhlx-db-table-wrap">
      <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
        <thead>
          <tr><th>{label}</th><th className="is-num" title="Priced skater-games">Plays</th><th className="is-num" title="The board’s chance, on average">Board said</th><th className="is-num" title="What the book’s prices implied, on average: the break-even">Book asked</th><th className="is-num" title="How often the line was cleared">Landed</th><th className="is-num" title="Landed minus asked: positive means a flat stake made money">vs asked</th><th className="is-num" title="Return per unit staked at the book’s price">Return</th></tr>
        </thead>
        <tbody>
          {rows.map(([k, s]) => (
            <tr key={k}>
              <td><b>{k}</b></td>
              <td className="is-num">{s?.n || 0}</td>
              <td className="is-num">{s?.n ? pct(s.said) : '—'}</td>
              <td className="is-num">{s?.n ? pct(s.implied) : '—'}</td>
              <td className="is-num"><b>{s?.n ? pct(s.hit) : '—'}</b></td>
              <td className={`is-num${s?.n >= 20 && s.hit != null ? (s.hit > s.implied ? ' is-over' : ' is-under') : ''}`}>{s?.n ? `${s.hit - s.implied > 0 ? '+' : ''}${((s.hit - s.implied) * 100).toFixed(0)} pts` : '—'}</td>
              <Ret s={s} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The edge over the book, per market: overall and the board's plays, by the edge the board saw, by what the book asked, and up the board's chance. */
function EdgeTable({ edges }) {
  if (!edges) return null;
  return (
    <>
      {['sog', 'g'].map((k) => {
        const e = edges[k];
        if (!e) return null;
        const label = k === 'sog' ? 'Shots at the book’s line' : 'Anytime goal';
        return (
          <div key={k}>
            <h4 className="nhlx-sc-h">{label} <small>{e.n ? `${e.n} priced skater-games · ${e.reliable ? `plays have paid from a board chance of ${pct(e.reliable.step)} (${e.reliable.n} plays landed ${pct(e.reliable.hit)} against ${pct(e.reliable.implied)} asked, ${signed(e.reliable.ret)} a unit)` : `no chance step with ${e.min} plays at or over it has paid yet`}` : 'no priced skater-game graded yet: the book’s lines are stored with the pull from 2026-10-31 on'}</small></h4>
            {e.n ? (
              <div className="nhlx-sc-grid">
                <EdgeRows label="The board’s plays" rows={[['Every priced skater-game', e], ['An edge over the book (the board’s plays)', e.plays]]} />
                <EdgeRows label="By the edge the board saw" rows={e.byEdge.map((b) => [b.label, b])} />
                <EdgeRows label="By what the book asked" rows={e.byImplied.map((b) => [b.label, b])} />
                <EdgeRows label="From a board chance of" rows={e.steps.filter((x) => x.n).map((x) => [`${pct(x.step)} and up${x.ok ? ' ✓' : ''}`, x])} />
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

const POS_ORDER = ['C', 'LW', 'RW', 'D'];
const slotOrder = (a, b) => {
  const pa = POS_ORDER.indexOf(a.replace(/\d+$/, ''));
  const pb = POS_ORDER.indexOf(b.replace(/\d+$/, ''));
  return pa - pb || a.localeCompare(b, undefined, { numeric: true });
};

function Calibration({ market }) {
  const byPos = POS_ORDER.filter((p) => market.byPos[p]).map((p) => [p, market.byPos[p]]);
  const bySlot = Object.keys(market.bySlot).sort(slotOrder).map((k) => [k, market.bySlot[k]]);
  return (
    <div className="nhlx-sc-grid">
      <ScoreRows label="Model said" rows={market.buckets.map((b) => [b.label, b])} />
      <ScoreRows label="Position" rows={byPos} />
      <ScoreRows label="Line slot" rows={bySlot} />
    </div>
  );
}

function PredictorsTable({ report }) {
  const list = report.common.predictors;
  const withN = list.filter((p) => p.n);
  const bestMae = withN.length ? Math.min(...withN.map((p) => p.mae)) : null;
  const bestBrier = withN.length ? Math.min(...withN.map((p) => p.brier)) : null;
  const unit = report.stat === 'sog' ? 'shots' : 'goals';
  return (
    <div className="nhlx-db-table-wrap">
      <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
        <thead>
          <tr>
            <th>Predictor</th>
            <th className="is-num" title={`Average projected ${unit} per game`}>Projected</th>
            <th className="is-num" title={`Average actual ${unit} per game on the same rows`}>Actual</th>
            <th className="is-num" title="Projected minus actual, per game">Bias</th>
            <th className="is-num" title={`Mean absolute error in ${unit} per game (lower is better)`}>MAE</th>
            <th className="is-num" title={`${report.market} odds the predictor implies (Poisson)`}>{report.market} said</th>
            <th className="is-num" title={`How often ${report.market} came in on these rows`}>Hit</th>
            <th className="is-num" title="Brier score of those odds (lower is better)">Brier</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.key} className={p.key === 'model' ? 'is-model' : p.key === 'blend' ? 'is-blend' : ''}>
              <td><b>{p.label}</b> <small>{p.source === 'own' ? 'stored games' : p.source === 'propfinder' ? 'PropFinder' : p.source === 'study' ? 'plain-rate read' : p.source === 'blend' ? 'half model, half study' : p.source === 'modelOpp' ? 'the run’s goal λ with the opponent in it' : 'saved run'}</small></td>
              <td className="is-num">{num(p.avg)}</td>
              <td className="is-num">{num(p.actual)}</td>
              <td className="is-num">{signed(p.bias)}</td>
              <td className={`is-num${p.n && p.mae === bestMae ? ' is-best' : ''}`}>{num(p.mae)}</td>
              <td className="is-num">{pct(p.prob)}</td>
              <td className="is-num">{pct(p.hit)}</td>
              <td className={`is-num${p.n && p.brier === bestBrier ? ' is-best' : ''}`}>{p.brier == null ? '—' : p.brier.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SlatesTable({ slates }) {
  return (
    <div className="nhlx-db-table-wrap">
      <table className="nhlx-db-table nhlx-mu-table nhlx-sc-table">
        <thead>
          <tr>
            <th>Slate</th>
            <th className="is-num" title="Games graded / games stored for the date">Games</th>
            <th className="is-num" title="Projected skaters found in a box score">Players</th>
            <th className="is-num" title="Projected skaters not in the box score (scratched, or a name the box score spells differently)">Not dressed</th>
            <th className="is-num">3+ SOG</th>
            <th className="is-num">4+ SOG</th>
            <th className="is-num">1+ goal</th>
            <th className="is-num">1+ point</th>
            <th className="is-num" title="Mean absolute error of λ shots">SOG MAE</th>
            <th className="is-num" title="λ shots minus actual shots, per player-game">SOG bias</th>
          </tr>
        </thead>
        <tbody>
          {slates.map((s) => (
            <tr key={s.date} className={s.players ? '' : 'is-muted'}>
              <td><b>{fmtDate(s.date)}</b> <small>{s.date}</small></td>
              <td className="is-num">{s.graded}/{s.games}</td>
              <td className="is-num">{s.players}</td>
              <td className="is-num">{s.missing}</td>
              <HitCell s={s.s3} />
              <HitCell s={s.s4} />
              <HitCell s={s.g1} />
              <HitCell s={s.p1} />
              <td className="is-num">{num(s.sogMae)}</td>
              <td className="is-num">{signed(s.sogBias)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CAL_MARKETS = ['s3', 's4', 'g1', 'p1'];

function toCsv(rows) {
  if (!rows?.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}

/**
 * The CSV download of a `rows=1` answer: { name, csv }. Throws what the route said when it failed (its error bodies
 * are JSON too: a 500's detail, the 401 of an expired session) or when the range graded nothing, so the panel's alert
 * shows it; an empty file named nhl_scorecard_undefined_undefined.csv was saved instead.
 */
export function csvDownloadOf(res, body) {
  if (!res.ok) throw new Error(body?.detail || body?.error || `Request failed (${res.status})`);
  if (!body?.rows?.length) throw new Error('No graded rows to export for this range.');
  return { name: `nhl_scorecard_${body.from}_${body.to}.csv`, csv: toCsv(body.rows) };
}

/**
 * The accuracy check (lib/nhl-data/accuracy-pure.js): the board's read graded by group over the last three weeks,
 * the groups off by more than 5% and two standard errors listed first, every group's actual over expected below.
 */
function AccuracyCheck({ a }) {
  const [open, setOpen] = useState(false);
  if (!a) return null;
  const flagged = new Set(a.flags.map((f) => `${f.group}|${f.value}|${f.market}`));
  const cell = (g, row, k) => {
    const c = row.cells[k];
    if (c?.ratio == null) return <td key={k}>—</td>;
    const on = flagged.has(`${g.key}|${row.group}|${k}`);
    const pctOff = Math.round((c.ratio - 1) * 100);
    return (
      <td key={k} className={on ? (c.ratio > 1 ? 'nhlx-acc-over' : 'nhlx-acc-under') : ''} title={`${c.expected} expected · ${c.actual} actual · ${c.z} standard errors`}>
        {pctOff > 0 ? '+' : ''}{pctOff}%
      </td>
    );
  };
  return (
    <>
      <h3 className="nhlx-sc-h">Accuracy check <small>the board’s read by group, {a.from} to {a.to} ({a.n} player-games): flagged when off by more than 5% and 2.5 standard errors (3 for a team)</small></h3>
      {a.flags.length ? (
        <ul className="nhlx-acc-flags">
          {a.flags.map((f) => <li key={`${f.group}|${f.value}|${f.market}`} className={f.ratio > 1 ? 'is-over' : 'is-under'}>{f.text}</li>)}
        </ul>
      ) : <p className="nhlx-auto-meta">Nothing off: every group with enough games landed within 5% of the read, or too close to call.</p>}
      <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" onClick={() => setOpen((o) => !o)}>{open ? 'Hide the groups' : 'Show every group'}</button>
      {open ? (
        <PfTable>
          <thead><tr><th>Group</th><th>Games</th>{a.markets.map((m) => <th key={m.key}>{m.label}</th>)}</tr></thead>
          <tbody>
            <tr><td><b>All</b></td><td>{a.n}</td>{a.markets.map((m) => cell({ key: 'all' }, { group: 'all', cells: a.overall }, m.key))}</tr>
            {a.groups.flatMap((g) => [
              <tr key={`h-${g.key}`}><td colSpan={2 + a.markets.length} className="nhlx-acc-group">{g.label}</td></tr>,
              ...g.rows.map((row) => <tr key={`${g.key}-${row.group}`}><td>{row.group}</td><td>{row.n}</td>{a.markets.map((m) => cell(g, row, m.key))}</tr>),
            ])}
          </tbody>
        </PfTable>
      ) : null}
    </>
  );
}

/** The watch tags (Low xG, PP boost, line and power-play moves: lib/nhl-data/tags-pure.js) against the rest of the board, from the day they went live. */
export function TagsTable({ tags }) {
  const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
  const row = (t, name, r) => (
    <tr key={`${t.key}-${t.unit}-${name}`}>
      <td>{name}</td><td>{r.n}</td><td>{r.n ? `${r.expected.toFixed(1)} ${t.unit}` : '—'}</td><td>{r.n ? r.actual : '—'}</td>
      <td>{r.ratio == null ? '—' : `${r.ratio > 1 ? '+' : ''}${Math.round((r.ratio - 1) * 100)}%`}</td>
      <td title={`${t.market}: the average chance the board gave, and how often it landed`}>{r.said == null ? '—' : `${pct(r.said)} said, ${pct(r.hit)} hit`}</td>
    </tr>
  );
  return (
    <>
      <h3 className="nhlx-sc-h">Watch tags <small>{tags ? `players tagged before puck drop, ${tags.from} to ${tags.to}` : 'Low xG, PP boost, line and power-play moves, graded from the first night they are stored'}</small></h3>
      {tags ? (
        <PfTable>
          <thead><tr><th>Group</th><th>Games</th><th>Expected</th><th>Actual</th><th>Difference</th><th>Chance</th></tr></thead>
          <tbody>{tags.tags.flatMap((t) => [row(t, t.label, t.tagged), row(t, `Without ${t.label}`, t.rest)])}</tbody>
        </PfTable>
      ) : <p className="nhlx-auto-meta">No tagged night graded yet. The first rows come with the morning after the tags’ first slate.</p>}
    </>
  );
}

export default function Scorecard() {
  const [card, setCard] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true); // the first grade runs on mount
  const [range, setRange] = useState({ from: '', to: '' });
  const [cal, setCal] = useState('s3');
  const [stat, setStat] = useState('sog');

  const query = useCallback((r) => {
    const q = new URLSearchParams();
    if (r.from) q.set('from', r.from);
    if (r.to) q.set('to', r.to);
    return q.toString() ? `?${q}` : '';
  }, []);

  // Fetch only: callers flip `busy` themselves (the first load starts busy).
  const load = useCallback((r) => {
    return fetch(`/api/nhl/data/scorecard${query(r)}`, { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.detail || body?.error || `Request failed (${res.status})`);
        setCard(body);
      })
      .catch((e) => setErr(e.message))
      .finally(() => setBusy(false));
  }, [query]);

  useEffect(() => { load({ from: '', to: '' }); }, [load]);
  const grade = () => { setBusy(true); setErr(''); load(range); };

  const exportCsv = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/nhl/data/scorecard${query(range)}${query(range) ? '&' : '?'}rows=1`, { cache: 'no-store' });
      const { name, csv } = csvDownloadOf(res, await res.json().catch(() => null));
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }, [query, range]);

  const market = useMemo(() => card?.markets?.find((m) => m.key === cal) || null, [card, cal]);

  return (
    <div className="nhlx-sc">
      <div className="nhlx-today-head">
        <div>
          <div className="nhlx-today-date">Scorecard</div>
          <div className="nhlx-auto-sub">
            {card ? `${card.slates} slate${card.slates === 1 ? '' : 's'} · ${card.games} game${card.games === 1 ? '' : 's'} · ${card.players} player-games graded · ${card.missing} projected skaters not in a box score${card.unverified ? ` · ${card.unverified} games without a verified start excluded` : ''} · ${fmtDate(card.from)} – ${fmtDate(card.to)}` : busy ? 'Grading saved runs…' : ''}
          </div>
        </div>
        <div className="nhlx-auto-actions">
          <input type="date" className="nhlx-input nhlx-input-sm" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} aria-label="From" />
          <input type="date" className="nhlx-input nhlx-input-sm" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} aria-label="To" />
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={busy} onClick={grade}>Grade</button>
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" disabled={busy || !card?.players} onClick={exportCsv}>Export CSV</button>
        </div>
      </div>
      <p className="nhlx-auto-meta nhlx-fg-how">
        Each stored game is graded against the newest run saved before its puck drop; a run saved after the game never counts. A call is one player-game with a probability for the market. “Said” is the model’s average probability, “Hit” how often the line was reached: the two should match. Brier is the squared error of the probabilities (0 perfect, 0.25 a coin flip). Below, the same player-games score the study’s plain-rate read (the skater’s rate, attempts and ice time, home ice, back-to-back, what the opponent allows per skater at his position, all as they stood that morning), a half-and-half blend of the model’s λ and the study’s, and the plain windows — a skater’s own last 5 / 10 / 15 stored games and season to date, and PropFinder’s L5 and season rates as the run saw them — beside the model’s λ, so the sources, the blend and the windows can be compared on identical rows.
      </p>
      {err ? <div className="nhlx-alert">{err}</div> : null}
      {card && !card.players ? (
        <div className="nhlx-empty">Nothing graded yet. The first rows appear once a slate has a run saved before puck drop and its box scores stored by the morning run.</div>
      ) : null}
      {card?.players ? (
        <>
          <AccuracyCheck a={card.accuracy} />
          <TagsTable tags={card.tags} />

          <h3 className="nhlx-sc-h">Markets</h3>
          <MarketsTable markets={card.markets} />

          <h3 className="nhlx-sc-h">The Model tab’s boards <small>the five shots plays and five goal plays each slate</small></h3>
          <BoardsTable picks={card.picks} />

          <h3 className="nhlx-sc-h">Calibration <small>where the calls landed, by what the model said, position and line slot</small></h3>
          <div className="nhlx-tabs" role="tablist" aria-label="Market">
            {CAL_MARKETS.map((k) => {
              const m = card.markets.find((x) => x.key === k);
              return <button key={k} type="button" role="tab" aria-selected={cal === k} className={`nhlx-tab${cal === k ? ' is-active' : ''}`} onClick={() => setCal(k)}>{m?.label || k}</button>;
            })}
          </div>
          {market ? <Calibration market={market} /> : null}

          {card.experiments?.points?.length > 0 && (
            <>
              <h3 className="nhlx-sc-h">Skater points <small>Same players and games. Lower Brier scores mean more accurate probabilities.</small></h3>
              <div className="nhlx-sc-grid">
                {card.experiments.points.map(({ min, base, fit }) => (
                  <ScoreRows key={min} label={`${min}+ points`} rows={[
                    [`Original · Brier ${base.brier.toFixed(4)}`, base],
                    [`PropFinder fit · Brier ${fit.brier.toFixed(4)}`, fit],
                  ]} />
                ))}
              </div>
            </>
          )}
          {card.experiments?.p1p ? (
            <>
              <h3 className="nhlx-sc-h">Experiment: 1+ point calibrated <small>the model’s 1+ point figure against the audit’s calibration, on the same player-games</small></h3>
              <P1pExperiment x={card.experiments.p1p} />
            </>
          ) : null}

          <h3 className="nhlx-sc-h">Windows and sources <small>on the {card.predictors[stat].common.n} player-games every predictor covers</small></h3>
          <div className="nhlx-tabs" role="tablist" aria-label="Stat">
            {[['sog', 'Shots'], ['g', 'Goals']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={stat === k} className={`nhlx-tab${stat === k ? ' is-active' : ''}`} onClick={() => setStat(k)}>{l}</button>)}
          </div>
          <PredictorsTable report={card.predictors[stat]} />
          <p className="nhlx-auto-meta">
            The blend wins when its Brier (and MAE) sits under the model’s on these rows; the board carries it only once that holds. Own L5 / L10 / L15 need the full window of stored games (across seasons: in October the last five are last season’s); own season needs three games this season; PropFinder’s season rate is carried on runs saved from now on. Coverage on all rows: {card.predictors[stat].each.map((p) => `${p.label} ${p.n}`).join(' · ')}.
          </p>

          <h3 className="nhlx-sc-h">The edge over the book <small>every priced skater-game: the board’s chance at the book’s line against the price, and whether a flat stake paid</small></h3>
          <EdgeTable edges={card.edges} />
          <p className="nhlx-auto-meta">
            The book’s main shots line and anytime-goal price on each skater come from PropFinder’s pull, stored with the slate before puck drop (lib/nhl-data/skater-props.js). “Board said” is the chance as the board prints it for that line — the λ at the board’s weights through the calibration as it stands now —, “Book asked” the break-even the price implies, and the return a flat stake at the price. A market is reliable from the lowest chance step at which 25 plays or more have landed at least their break-even; Best bets rings a Book cell that clears it. The run’s own stated chance rides on the CSV export beside the board’s.
          </p>

          <h3 className="nhlx-sc-h">Projected scores <small>each team’s goals as projected before the game against the final</small></h3>
          <ScoresTable scores={card.scores} />
          <p className="nhlx-auto-meta">
            The projected score is the board’s blend (lib/nhl-data/score.js): the skaters’ λ goals added up, the team’s goals a game, the opponent’s goals allowed, home ice and the special teams, at the weights fitted on 2025-26’s box scores; it is stored by the lineup reads before puck drop and graded here as stored. The run’s and the study’s sums are the two goals reads added over the graded skaters, a check on the sums alone.
          </p>

          <h3 className="nhlx-sc-h">By slate</h3>
          <SlatesTable slates={card.bySlate} />
        </>
      ) : null}
    </div>
  );
}
