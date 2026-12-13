'use client';

import { useEffect, useMemo, useState } from 'react';
import { teamLogo } from '@/lib/nfl/teams';
import { fmtOdds } from '@/lib/nfl/odds';
import { LEAN, LEAN_RECORD } from '@/lib/nfl/tendencies';
import { useNow } from '@/components/site/use-now';

// The Lean tab (Vincent, 2026-12-13: "The season is almost done and you are telling me to wait"): Team Tendencies' lean on
// the week's yards / volume lines (lib/nfl/tendencies.js, `board.leans`), the side it leans, the best book's price for it,
// the books' no-vig chance and the lean's read; the graded record of the rows logged before each kickoff beside the audit's
// (GET /api/nfl/leans). Games not yet started only; the started ones are graded in the record.

const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const MARKET = { rec_yds: 'Rec yds', receptions: 'Receptions', rush_yds: 'Rush yds', rush_att: 'Rush att', pass_yds: 'Pass yds', pass_att: 'Pass att', pass_cmp: 'Completions', pass_td: 'Pass TDs' };
const KIND = [['all', 'All'], ['under', 'Unders'], ['over', 'Overs']];
const fmtKick = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const rec = (s) => (s?.n ? `${s.hits}/${s.n} landed (${pct(s.landed)}) against ${pct(s.implied)} priced, ${s.ret >= 0 ? '+' : ''}${Math.round(s.ret * 100)}% a unit` : 'none graded yet');

function Record() {
  const [r, setR] = useState(null);
  useEffect(() => {
    let live = true;
    fetch('/api/nfl/leans?rows=0', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).then((j) => { if (live) setR(j); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const s = r?.summary;
  return (
    <p className="nhlx-auto-meta ir-bd-legend">
      <b>Logged before kickoff this season:</b> {rec(s)}{s?.n ? <> · unders {rec(s.unders)} · overs {rec(s.overs)}</> : null}.{' '}
      <b>Audit, weeks {LEAN_RECORD.weeks}:</b> {LEAN_RECORD.props} lines landed {pct(LEAN_RECORD.landed)} against {pct(LEAN_RECORD.price)} priced; unders {pct(LEAN_RECORD.unders.landed)} of {LEAN_RECORD.unders.props}, overs {pct(LEAN_RECORD.overs.landed)} of {LEAN_RECORD.overs.props}.
    </p>
  );
}

export default function NflLeans({ board, now: at = null }) {
  const [kind, setKind] = useState('all');
  const tick = useNow();
  const now = at ?? tick;   // null on the first render: every row stands until the clock is read
  const rows = useMemo(() => (board?.leans || []).filter((r) => !(now != null && r.start && Date.parse(r.start) <= now) && (kind === 'all' || r.side === kind)), [board, kind, now]);
  return (
    <>
      <p className="nhlx-auto-meta ir-bd-legend">
        PropFinder’s <b>Team Tendencies</b>: how pass-heavy each offense plays over what the down and distance expect, and the EPA each
        defense allows a pass and a rush. A line is listed when the lean reaches {LEAN.strong} on its side; <b>Read</b> is the books’
        no-vig chance moved by the lean, <b>Edge</b> the read over the best price. A team-level read: a game’s lines move together.
      </p>
      <Record />
      <div className="nhlx-tabs is-pills is-small" role="tablist" aria-label="Side">
        {KIND.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={kind === k} className={`nhlx-tab${kind === k ? ' is-active' : ''}`} onClick={() => setKind(k)}>{label}</button>)}
      </div>
      {!rows.length ? <p className="nhlx-auto-meta ir-ml-empty">No line leans that far before the next kickoff{board?.leans ? '' : ' (the week’s pull carries no Team Tendencies page)'}.</p> : (
        <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
          <table className="nhlx-db-table nhlx-pk-table ir-ml-table">
            <thead><tr>
              <th className="ir-slate-rank">#</th><th>Player</th><th>Game</th><th>Line</th>
              <th className="is-num" title="The best book’s price for the side">Price</th>
              <th className="is-num" title="The books’ no-vig chance of the side">No-vig</th>
              <th className="is-num" title="The no-vig chance moved by the lean">Read</th>
              <th className="is-num" title="The read over the best price’s implied chance">Edge</th>
              <th className="is-num" title="The lean’s strength (0.75 lists a line)">Lean</th>
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className="ir-slate-rank">{i + 1}</td>
                  <td><div className="nhlx-db-player"><img src={teamLogo(r.team)} alt="" width="24" height="24" loading="lazy" className="ir-nfl-logo" /><span><b>{r.player}</b><small>{r.team}{r.pos ? ` · ${r.pos}` : ''}</small></span></div></td>
                  <td><small>{r.home ? 'vs' : '@'} {r.opp} · {fmtKick(r.start)}</small></td>
                  <td><b>{r.side === 'under' ? 'u' : 'o'}{r.line}</b> <small>{MARKET[r.market] || r.market}</small></td>
                  <td className="is-num"><b>{fmtOdds(r.odds)}</b><small>{r.book}</small></td>
                  <td className="is-num">{pct(r.fair)}</td>
                  <td className="is-num"><b>{pct(r.read)}</b></td>
                  <td className="is-num">{r.edge == null ? '—' : `${r.edge >= 0 ? '+' : ''}${Math.round(r.edge * 1000) / 10}`}</td>
                  <td className="is-num">{r.lean.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
