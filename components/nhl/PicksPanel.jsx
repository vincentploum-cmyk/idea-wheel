'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { boardLoader } from '@/lib/site/saved-board';
import SavedNote from '@/components/site/SavedNote';
import { shareText, verdictText } from '@/lib/nhl-data/board-weights-pure';
import { Headshot, TeamLogo } from './media';
import { usePlayerCard } from './PlayerCard';
import { SlateDateContext } from './player-card-context';
import { fairOdds, hitOf, SOFT_TOP, SOFT_SPOT_MIN_SOG, SOFT_SPOT_MAX_LINE, topSpotText } from '@/lib/nhl-data/picks-pure';
import { fmtOdds } from '@/lib/nfl/odds';
import { ALLOWED_ICF, OWN_ICF } from '@/lib/nhl-data/shots-checks';
import { shotsPriceRead, bookShort } from '@/lib/nhl-data/board-reads';
import { SAVES_MARKS, SAVES_LEAD, SAVES_FLOOR, savesHit } from '@/lib/nhl-data/goalies-pure';
import { Flags, WatchTag } from './flags';
import { callOf } from '@/lib/nhl-data/tonight-call';
import { TONIGHT_STATS } from '@/lib/nhl-data/tonight-picks-pure';

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const last = (name) => String(name || '').split(' ').slice(-1)[0];

/** A probability with its break-even price under it; once the box score is in, green when the skater reached the market's floor, red when he fell short. */
// Whose λ the board reads, per stat (`boardWeights` on the payload, lib/nhl-data/board-weights-pure.js): the share of the
// study the graded nights say predicts best, walked forward with the calibration on top; the server env over it when set.
function BoardRead({ bw }) {
  const from = (k) => (bw.from?.[k] === 'env' ? 'set on the server' : bw.from?.[k] === 'learned' ? 'the read that has predicted best on the graded nights' : 'the default until the season’s scorecard has judged the reads');
  const title = `Shots: ${shareText(bw.w)} (${from('w')}). Goals: ${shareText(bw.wG)} (${from('wG')}).${bw.learned ? ` ${verdictText(bw.learned, 'sog')} ${verdictText(bw.learned, 'g')}` : ''}`;
  return <span title={title}>shots {shareText(bw.w)}, goals {shareText(bw.wG)}{bw.learned ? ` (learned on ${bw.learned.rows} graded skater-games)` : ''}</span>;
}

// A chance as the board prints it: calibrated to what its stated chances have landed this season (lib/nhl-data/calibration.js),
// the figure as stated on the hover.
function Prob({ p, raw = null, lead = false, wide = false, hit = null }) {
  return <td className={`is-num${lead ? ' is-lead' : ''}${wide ? ' is-wide' : ''}${hit == null ? '' : hit ? ' is-hit' : ' is-miss'}`} title={raw != null ? `As stated: ${pct(raw)}. Shown calibrated to what such calls have landed this season.` : undefined}><b>{pct(p)}</b><small>{fairOdds(p)}</small></td>;
}

// The row's own grade follows its table's lead market (3+ SOG, 1+ G); a skater with no box-score row reads DNP.
const rowGrade = (c, stat, min) => (c.actual === undefined ? '' : c.actual === null ? ' is-dnp' : hitOf(c, stat, min) ? ' is-hit' : ' is-miss');
const rowTitle = (c, stat, min, unit) => (c.actual === undefined ? null : c.actual === null ? 'Did not play' : `${hitOf(c, stat, min) ? 'Hit' : 'Miss'}: ${c.actual[stat]} ${unit} in the box score`);
// The special-teams read on the row (lib/nhl-data/special-teams.js): what tonight's power plays do to his λ, in words.
const stTitle = (c, stat) => {
  if (!c.st || !c.stTeam) return null;
  const d = stat === 'sog' ? c.st.dS : c.st.dG;
  if (!d) return null;
  const moved = stat === 'sog' ? c.stTeam.shift.shots : c.stTeam.shift.goals;
  return `Special teams: ${d > 0 ? '+' : ''}${d.toFixed(2)} ${stat === 'sog' ? 'shots' : 'goals'} on his λ. ${c.team} should get about ${c.stTeam.ppFor.expected} power plays tonight (${c.stTeam.ppFor.usual} against an average opponent) and kill about ${c.stTeam.ppAgainst.expected} (${c.stTeam.ppAgainst.usual}): ${moved > 0 ? '+' : ''}${moved.toFixed(2)} ${stat === 'sog' ? 'shots' : 'power-play goals'} moved to its power-play units by slot (his slot ${Math.round(c.st.share * 100)}% of the units), the same off everyone evenly — the side's total is untouched, the opponent's penalties being in the shots it allows already.`;
};

// The book's line on him and the board's edge at it (`book` on the row, lib/nhl-data/edge-pure.js): the chance at the book's
// mark with the price, the edge under it, green on an edge and ringed when the chance clears the market's reliable threshold
// (the edge audit's verdict, `reliable` on the payload); once the game is stored, hit or miss at the book's mark.
function BookCell({ b, stat, c, reliable }) {
  if (!b) return <td className="is-num nhlx-pk-book"><small>—</small></td>;
  const mark = stat === 'sog' ? b.mark : 1;
  const hit = c.actual === undefined ? null : c.actual === null ? null : hitOf(c, stat, mark);
  const ok = reliable?.step != null && b.p != null && b.p >= reliable.step;
  const edgeText = b.edge == null ? '—' : `${b.edge > 0 ? '+' : ''}${Math.round(b.edge * 100)}% edge`;
  const title = `${stat === 'sog' ? `The book's main shots line o${b.line} (${mark}+)` : 'The book’s anytime-goal price'}${b.book ? ` at ${b.book}` : ''}${b.books > 1 ? ` (${b.books} books)` : ''}: ${fmtOdds(b.odds)} implies ${pct(b.implied)}; the board gives ${pct(b.p)}, an edge of ${b.edge == null ? '—' : `${Math.round(b.edge * 100)} points`}.${reliable?.step != null ? ` ${stat === 'sog' ? 'Shots at the book’s line' : 'Anytime goal'} plays have paid from ${pct(reliable.step)} this season (${reliable.n} priced plays landed ${pct(reliable.hit)} against ${pct(reliable.implied)} asked).` : ' No reliable threshold yet for this market.'}${hit == null ? '' : hit ? ' Hit.' : ' Missed.'}`;
  return (
    <td className={`is-num nhlx-pk-book${b.edge > 0 ? ' is-edge' : b.edge != null ? ' is-noedge' : ''}${ok ? ' is-reliable' : ''}${hit == null ? '' : hit ? ' is-hit' : ' is-miss'}`} title={title}>
      <b>{stat === 'sog' ? `${mark}+ ${pct(b.p)} · ` : ''}{fmtOdds(b.odds)}</b><small>{edgeText}</small>
    </td>
  );
}

/**
 * Best bets' shots against the book, one cell a rung (Vincent, 2026-12-15: "Will I see the shot's edges per game on the
 * best bet view?"): over (min - 0.5) shots at FanDuel's price, else the best sportsbook's, never a pick'em figure
 * (`shotsPriceRead` in board-reads.js, the prices the strip above the rinks reads), and under it the edge: the board's
 * chance at min, as the table prints it, minus what the price implies. Green on an edge, red without; graded at min.
 */
const BOOK_RUNGS = [3, 4];
function ShotsBookCell({ c, min, reliable }) {
  const p = min === 3 ? c.p3 : c.p4;
  const r = shotsPriceRead(c.book, min, p);
  if (!r) return <td className="is-num nhlx-pk-book" title={`No sportsbook price on over ${min - 0.5} shots yet`}><small>—</small></td>;
  const hit = c.actual == null ? null : hitOf(c, 'sog', min);
  const ok = reliable?.step != null && p != null && p >= reliable.step;
  const edgeText = r.edge == null ? '—' : `${r.edge > 0 ? '+' : ''}${Math.round(r.edge * 100)}% edge`;
  const title = `Over ${min - 0.5} shots (${min}+) at ${r.book || 'the book'}: ${fmtOdds(r.odds)} implies ${pct(r.implied)}; the board gives ${pct(p)}, an edge of ${r.edge == null ? '—' : `${Math.round(r.edge * 100)} points`}.${reliable?.step != null ? ` Shots at the book’s line have paid from ${pct(reliable.step)} this season.` : ''}${hit == null ? '' : hit ? ' Hit.' : ' Missed.'}`;
  return (
    <td className={`is-num nhlx-pk-book${r.edge > 0 ? ' is-edge' : r.edge != null ? ' is-noedge' : ''}${ok ? ' is-reliable' : ''}${hit == null ? '' : hit ? ' is-hit' : ' is-miss'}`} title={title}>
      <b>{bookShort(r.book)} {fmtOdds(r.odds)}</b><small>{edgeText}</small>
    </td>
  );
}
const bookHead = (min) => <th key={min} className="is-num" title={`Over ${min - 0.5} shots (${min}+): the price, FanDuel’s first, else the best sportsbook’s (never a pick’em figure), and under it the edge: the board’s ${min}+ chance minus what the price implies`}>Book {min}+</th>;

/** Finished game: the skater's box-score figure for the table's stat. */
function Got({ c, stat, unit }) {
  if (c.actual === undefined) return null;
  return <td className="is-num nhlx-pk-got">{c.actual === null ? <small>DNP</small> : <><b>{c.actual[stat]}</b><small>{unit}</small></>}</td>;
}

function Player({ c, stat, plain = false }) {
  const open = usePlayerCard();
  return (
    <td className="is-click" onClick={() => open({ id: c.id, opp: c.opp, venue: c.venue, pos: c.pos, line: c.line })}>
      <div className="nhlx-db-player">
        <Headshot id={c.id} size={30} />
        <span><b>{c.name}{plain ? null : <><Flags c={c} stat={stat} /><WatchTag tags={c.tags} stat={stat} /></>}</b><small>{c.team} · {c.pos}{c.line ? c.line : ''} · {c.venue === 'H' ? 'vs' : 'at'} {c.opp}{c.carried ? ' · carried' : ''}{c.icf ? <> · <span className={`nhlx-pk-icf${c.icf.over ? ' is-over' : ''}`} title={c.icf.text}>{c.icf.value} ICF</span></> : null}</small></span>
      </div>
    </td>
  );
}

/**
 * The predicted score beside the game head (lib/nhl-data/score.js, `projected` on the game): before the game the live
 * projection with the home side's chance; once final, the projection stored before puck drop (the one the scorecard
 * grades), green when it called the winner, red when not — the live rebuild after the game would read the game's own rows.
 */
function ProjectedLine({ g }) {
  const p = g.projected;
  if (!p?.exp) return null;
  const f1 = (v) => (v == null ? '—' : Number(v).toFixed(1));
  if (g.final) {
    const s = p.stored;
    if (!s?.exp) return <span title={`${p.title} Rebuilt after the game: the live read now carries the game's own rows, so it is not graded.`}> · projected {g.away} {f1(p.exp[g.away])} – {f1(p.exp[g.home])} {g.home} (rebuilt after the game)</span>;
    const tone = s.final?.called == null ? '' : s.final.called ? ' is-hit' : ' is-miss';
    return <span className={`nhlx-pk-proj${tone}`} title={`${s.title || ''} Stored ${new Date(s.at).toLocaleString()}, before puck drop.`}> · projected <b>{g.away} {f1(s.exp[g.away])} – {f1(s.exp[g.home])} {g.home}</b>{s.final ? ` · ${s.final.called ? 'winner called' : 'winner missed'}, total off by ${s.final.err.total > 0 ? '+' : ''}${s.final.err.total.toFixed(1)}` : ''}</span>;
  }
  return <span className="nhlx-pk-proj" title={p.title}> · projected <b>{g.away} {f1(p.exp[g.away])} – {f1(p.exp[g.home])} {g.home}</b> · {g.home} {Math.round((p.win?.[g.home] ?? 0.5) * 100)}%</span>;
}

/** "3 of 4 shots plays hit, 1 of 3 goal plays" for a finished game: the rows over the floor, on their lead market. */
function tally(g) {
  const count = (list, stat, min) => { const rows = list.filter((c) => !c.under && c.actual); return rows.length ? `${rows.filter((c) => hitOf(c, stat, min)).length} of ${rows.length}` : null; };
  const s = count(g.shots || [], 'sog', 3); const go = count(g.goals || [], 'g', 1);
  const sv = (() => { const rows = (g.saves || []).filter((r) => !r.under && r.actual); return rows.length ? `${rows.filter((r) => savesHit(r)).length} of ${rows.length}` : null; })();
  return [s ? `${s} shots plays hit` : null, go ? `${go} goal plays hit` : null, sv ? `${sv} saves plays hit` : null].filter(Boolean).join(', ');
}

const pct3 = (v) => (v == null ? '—' : `.${String(Math.round(v * 1000)).padStart(3, '0')}`);

/**
 * The Saves table: each side's likely starter, the shots he is expected to face and, with the book's saves line
 * from PropFinder's pull, the over — o27.5, his chance of clearing it, the price and the edge over it (the play
 * when the edge is positive; Vincent, 2026-10-31: "over x saves with a %"); without a line the chance of 25 /
 * 30 / 35 saves (25+ the play without a book line, SAVES_LEAD); his line once final.
 */
function SavesTable({ g }) {
  const rows = g.saves || [];
  if (!rows.length) return null;
  const lined = rows.some((r) => r.line != null);
  const edgeText = (r) => (r.edge == null ? null : `${r.edge > 0 ? '+' : ''}${Math.round(r.edge * 100)}`);
  return (
    <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
      <table className="nhlx-db-table nhlx-pk-table">
        <thead>
          <tr>
            <th>Saves{rows.every((r) => r.under) ? <i className="nhlx-fg-rank"> {lined ? 'no edge over the book' : `nobody over ${Math.round(SAVES_FLOOR * 100)}% for ${SAVES_LEAD}`}: best available</i> : null}</th>
            {lined
              ? <th className="is-num is-lead" title="The book’s saves line on him (PropFinder, the main line), his chance of clearing it, and under it the price with the edge: his chance minus what the price implies">Over</th>
              : SAVES_MARKS.map((k) => <th key={k} className={`is-num${k === SAVES_LEAD ? '' : ' is-wide'}`} title={`${k}+ saves: the chance, and the break-even price under it`}>{k}+</th>)}
            <th className="is-num" title="The saves projected: the shots his team is expected to allow (both teams’ shot rates, home ice) × the 97% a starter faces × his save percentage">Proj</th>
            {g.final ? <th className="is-num" title="Saves on shots against in the box score">Got</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const hit = savesHit(r);
            const title = [
              `${r.name}: ${r.starter === 'likely' ? 'likely in net' : 'in net'} (${r.reason})${r.other ? ` · the other way: ${r.other.name}, ${r.other.starts} start${r.other.starts === 1 ? '' : 's'}` : ''}`,
              `${r.shots} shots expected against ${r.team} (${r.shotsFrom}) × 97% faced by the starter = ${r.faced ?? r.shots} × ${pct3(r.svPct)} = ${r.lam} saves${r.boardShots != null ? ` · the board’s λ over the ${r.opp} lineup: ${r.boardShots}` : ''} · ${r.starts} start${r.starts === 1 ? '' : 's'} this season${r.pct != null ? `, ${pct3(r.pct)} shrunk to ${pct3(r.svPct)}` : ''}${r.savesPerStart != null ? `, ${r.savesPerStart} saves a start` : ''}${r.held ? ' · last season’s goalies, no game this season yet' : ''}`,
              r.line != null ? `Book: over ${r.line} saves at ${fmtOdds(r.odds)}${r.underOdds != null ? ` / under ${fmtOdds(r.underOdds)}` : ''}${r.book ? ` (${r.book}${r.books > 1 ? ` and ${r.books - 1} more` : ''})` : ''} · ${pct(r.pLine)} to clear it against ${r.implied != null ? `${pct(r.implied)} implied: edge ${edgeText(r)} points` : 'no price'}${r.lines?.length > 1 ? ` · lines ${r.lines.map((l) => `${l.line}${l.odds != null ? ` ${fmtOdds(l.odds)}` : ''}`).join(', ')}` : ''}` : lined ? 'No saves line on him in the pull' : null,
              r.under ? (r.line != null ? 'No edge over the book: listed for the read' : `Under the ${Math.round(SAVES_FLOOR * 100)}% floor for ${SAVES_LEAD} saves: listed for the read`) : null,
              r.actual === undefined ? null : r.actual == null ? 'No goalie line in the box score' : r.played === false ? `${r.startedBy || 'Another goalie'} played instead: ${r.actual.sv} saves on ${r.actual.sa}` : `${hit ? 'Hit' : 'Miss'}: ${r.actual.sv} saves on ${r.actual.sa} shots`,
            ].filter(Boolean).join(' · ');
            return (
              <tr key={r.id} className={`${r.under ? 'is-under' : ''}${r.actual === undefined ? '' : r.played === false ? ' is-dnp' : hit ? ' is-hit' : ' is-miss'}`} title={title}>
                <td>
                  <div className="nhlx-db-player">
                    <Headshot id={r.id} size={30} />
                    <span><b>{r.name}</b><small>{r.team} · G{r.starter === 'likely' ? ' · likely' : ''}{r.b2b ? ' · b2b' : ''} · {r.venue === 'H' ? 'vs' : 'at'} {r.opp} · {pct3(r.svPct)} · faces ~{Math.round(r.faced ?? r.shots)}</small></span>
                  </div>
                </td>
                {lined
                  ? (r.line != null
                    ? <td className={`is-num is-lead${hit == null ? '' : hit ? ' is-hit' : ' is-miss'}`}><b>o{r.line} · {pct(r.pLine)}</b><small>{fmtOdds(r.odds)}{r.edge != null ? ` · edge ${edgeText(r)}` : ''}</small></td>
                    : <td className={`is-num is-lead${hit == null ? '' : hit ? ' is-hit' : ' is-miss'}`}><b>{SAVES_LEAD}+ · {pct(r[`p${SAVES_LEAD}`])}</b><small>no line · {fairOdds(r[`p${SAVES_LEAD}`])}</small></td>)
                  : SAVES_MARKS.map((k) => <Prob key={k} p={r[`p${k}`]} lead={k === SAVES_LEAD} wide={k !== SAVES_LEAD} hit={savesHit(r, k)} />)}
                <td className="is-num"><b>{r.lam}</b><small>saves</small></td>
                {g.final ? <td className="is-num nhlx-pk-got">{r.actual == null ? <small>—</small> : <><b>{r.actual.sv}</b><small>of {r.actual.sa}{r.played === false ? ` · ${String(r.startedBy || '').split(' ').slice(-1)[0]}` : ''}</small></>}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ShotsTable({ g, reliable = null }) {
  const booked = g.shots.some((c) => c.book?.sog);
  return (
    <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
      <table className="nhlx-db-table nhlx-pk-table">
        <thead>
          <tr>
            <th>Shots{g.shotsFallback ? <i className="nhlx-fg-rank"> nobody over 50%: best available</i> : null}</th>
            <th className="is-num is-wide" title="2+ shots: the chance, and the break-even price under it">2+</th>
            <th className="is-num" title="3+ shots: the chance, and the break-even price under it">3+</th>
            <th className="is-num" title="4+ shots: the chance, and the break-even price under it">4+</th>
            {booked ? BOOK_RUNGS.map(bookHead) : null}
            {g.final ? <th className="is-num" title="Shots on goal in the box score">Got</th> : null}
          </tr>
        </thead>
        <tbody>
          {g.shots.map((c) => (
            <tr key={c.id} className={`${c.under ? 'is-under' : ''}${rowGrade(c, 'sog', 3)}`} title={[c.under ? 'Under the 50% floor for 3+ shots: listed to make three' : null, rowTitle(c, 'sog', 3, 'SOG'), stTitle(c, 'sog')].filter(Boolean).join(' · ') || undefined}>
              <Player c={c} stat="sog" />
              <Prob p={c.p2} raw={c.raw?.p2} wide hit={hitOf(c, 'sog', 2)} /><Prob p={c.p3} raw={c.raw?.p3} lead hit={hitOf(c, 'sog', 3)} /><Prob p={c.p4} raw={c.raw?.p4} hit={hitOf(c, 'sog', 4)} />
              {booked ? BOOK_RUNGS.map((m) => <ShotsBookCell key={m} c={c} min={m} reliable={reliable} />) : null}
              {g.final ? <Got c={c} stat="sog" unit="SOG" /> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {g.nextShots.length ? <p className="nhlx-pk-next">Next: {g.nextShots.map((c) => `${last(c.name)} ${pct(c.p3)}`).join(' · ')}</p> : null}
    </div>
  );
}

/**
 * Who to pick tonight (Vincent, 2026-12-27): `tonight` on the payload (tonight-picks-pure.js), the slate's five likeliest
 * scorers and five likeliest for 3+ shots in the board's order, each with his last ten, the matchup and his games in
 * similar ones. No price here: the game tables below carry them.
 */
const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const TONIGHT_WORDS = {
  goals: { title: 'To score', heights: [['p1g', '1+ G', 1]], allowed: 'scoring chances', unit: 'G' },
  shots: { title: 'Shots', heights: [['p3', '3+', 3], ['p4', '4+', 4], ['p5', '5+', 5]], allowed: 'shots', unit: 'SOG' },
};
const CALL_TIPS = {
  p3: 'Strong: 64% or more for 3+ shots (that landed 7 in 10 this season). Lean: 57% or more (6 in 10)',
  p4: 'The chance of 4+ shots',
  p5: 'Ceiling: 29% or more for 5+ shots, who can have a huge night (that landed 1 in 3)',
  p1g: 'Strong: 48% or more to score (that landed 6 in 10 this season, few games). Lean: 38% or more, one of the likelier scorers (4 in 10)',
};
function TonightTable({ rows, kind }) {
  const W = TONIGHT_WORDS[kind]; const S = TONIGHT_STATS[kind];
  const final = rows.some((c) => c.actual !== undefined);
  return (
    <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
      <table className={`nhlx-db-table nhlx-pk-table${final ? ' is-final' : ''}`}>
        <thead>
          <tr>
            <th>{W.title}</th>
            {W.heights.map(([f, head]) => <th key={f} className={`is-num is-${f}`} title={CALL_TIPS[f]}>{head}</th>)}
            <th className="is-num is-form" title={`His last ten games: how many had ${S.min}+ ${W.unit}`}>Last 10</th>
            <th className="is-num" title={`Where the opponent ranks in ${W.allowed} allowed to his position over its last ten games, 1st = the most`}>Matchup</th>
            <th className="is-num is-similar" title="His own games this season against the nine ranks nearest to tonight's opponent">Similar</th>
            {final ? <th className="is-num" title="What he did">Got</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const k = c.case || {};
            return (
              <tr key={`${c.gameId}-${c.id}`} className={rowGrade(c, S.stat, S.min)}>
                <Player c={c} stat={S.stat} plain />
                {W.heights.map(([f, head, min], i) => {
                  const call = callOf(c[f], f);
                  return <td key={f} className={`is-num is-${f} nhlx-pk-call${i ? '' : ' is-lead'}${c.actual && (!i || call) ? (hitOf(c, S.stat, min) ? ' is-hit' : ' is-miss') : ''}`} title={`${head}: ${call ? `${call}, ` : ''}a ${pct(c[f])} chance`}>{call ? <><b>{call}</b><small>{pct(c[f])}</small></> : <span>{pct(c[f])}</span>}</td>;
                })}
                <td className="is-num is-form" title={k.form ? `${W.unit}, oldest first: ${k.form.last.join(', ')}` : undefined}>{k.form ? <><b>{k.form.hits}</b><small>of {k.form.games}</small></> : '—'}</td>
                <td className="is-num" title={k.matchup ? `${c.opp} allows the ${k.matchup.rank === 1 ? '' : `${nth(k.matchup.rank)} `}most ${W.allowed} to ${c.pos} over its last ${k.matchup.games}: ${k.matchup.value} a game, of ${k.matchup.teams} teams` : undefined}>{k.matchup ? <><b>{nth(k.matchup.rank)}</b><small>to {c.pos}</small></> : '—'}</td>
                <td className="is-num is-similar" title={k.similar ? k.similar.last.map((g) => `${g.date.slice(5)} ${g.opp} ${g.v}`).join(' · ') : undefined}>{k.similar ? <><b>{k.similar.hits}</b><small>of {k.similar.games}</small></> : '—'}</td>
                {final ? (c.actual === undefined ? <td /> : <Got c={c} stat={S.stat} unit={W.unit} />) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function TonightPicks({ tonight }) {
  if (!tonight?.goals?.length && !tonight?.shots?.length) return null;
  return (
    <article className="nhlx-mu-game is-first nhlx-pk-tonight">
      <div className="nhlx-mu-game-head"><b>Who to pick tonight</b><small>Best chance first. Strong and Lean are the picks; Ceiling can have a huge night.</small></div>
      <div className="nhlx-pk-grid">
        {tonight.goals?.length ? <TonightTable rows={tonight.goals} kind="goals" /> : null}
        {tonight.shots?.length ? <TonightTable rows={tonight.shots} kind="shots" /> : null}
      </div>
    </article>
  );
}

/**
 * Soft spots (Vincent, 2026-11-10): the slate's regulars facing a top-SOFT_TOP defense at their position on shots
 * (`softSpots` on the payload, softSpotPlays in picks-pure.js), the board's own 2+ / 3+ / 4+ and the book's line,
 * graded on 3+ once the game is final. SOFT_ROWS shown, then the rest on "Show all". Since 2026-12-31 the board's expected
 * shots, the ICF the opponent allows his position this season (ticked at its bar) and "Passes all 3", which lists the
 * skaters clearing his own ICF, his line and the opponent's (`allThree` on the payload, shots-checks.js).
 */
const SOFT_ROWS = 12;
export function SoftSpotsTable({ rows: spots, allThree = null, reliable = null }) {
  const [all, setAll] = useState(false);
  const [only, setOnly] = useState(false);
  if (!spots?.length && !allThree?.length) return null;
  const rows = only ? allThree || [] : spots || [];
  const shown = all ? rows : rows.slice(0, SOFT_ROWS);
  const booked = rows.some((c) => c.book?.sog);
  const final = rows.some((c) => c.actual !== undefined);
  const graded = rows.filter((c) => c.actual != null);
  const hits = graded.filter((c) => hitOf(c, 'sog', 3)).length;
  return (
    <article className="nhlx-mu-game is-first nhlx-pk-soft">
      <div className="nhlx-mu-game-head">
        <b>Soft spots</b>
        <small>
          {only ? `${rows.length} skater${rows.length === 1 ? ' passes' : 's pass'} all three` : <>{rows.length} regular{rows.length === 1 ? '' : 's'} facing a top-{SOFT_TOP} defense at his position on shots</>}
          {graded.length ? <> · 3+ hit {hits} of {graded.length}</> : null}
        </small>
        {allThree ? (
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm ir-slate-soft nhlx-pk-soft-only" aria-pressed={only} onClick={() => setOnly((v) => !v)}>
            Passes all 3 ({allThree.length})
          </button>
        ) : null}
      </div>
      <p className="nhlx-auto-meta nhlx-pk-soft-how">
        {only ? <>All three: his own ICF (shot attempts) is {OWN_ICF.F}+ a game ({OWN_ICF.D}+ for a defenseman), he is on line 1 or 2 (the top pair), and the opponent allows his position enough ICF this season: C {ALLOWED_ICF.C}+, LW {ALLOWED_ICF.LW}+, RW {ALLOWED_ICF.RW}+, D {ALLOWED_ICF.D}+. It picks the names; the chances are the board’s own.</> : <>The opponent allows one of the {SOFT_TOP} most shots to his position on PropFinder’s table above the rink (the tab it opens on; the stored box scores for a team without one), and he takes {SOFT_SPOT_MIN_SOG}+ shots a game on line {SOFT_SPOT_MAX_LINE === 2 ? '1 or 2' : `${SOFT_SPOT_MAX_LINE} or better`}. The chances are the board’s own: a top-{SOFT_TOP} spot adds a few percent to a skater’s shots, which the board already reads, so most of these are plus-money tries rather than favourites.</>}
      </p>
      <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
        <table className="nhlx-db-table nhlx-pk-table">
          <thead>
            <tr>
              <th>Skater</th>
              <th className="is-spot" title="The opponent's rank at his position for shots allowed, 1 = the most">Spot</th>
              <th className="is-num" title={`ICF (shot attempts) the opponent allows his position a game this season; ticked from C ${ALLOWED_ICF.C}, LW ${ALLOWED_ICF.LW}, RW ${ALLOWED_ICF.RW}, D ${ALLOWED_ICF.D}`}>Allows</th>
              <th className="is-num" title="The shots on goal the board expects from him tonight, the matchup in it">Expected</th>
              <th className="is-num is-wide" title="His shots a game (this season, last season's before five games)">Rate</th>
              <th className="is-num is-wide" title="2+ shots: the chance, and the break-even price under it">2+</th>
              <th className="is-num" title="3+ shots: the chance, and the break-even price under it">3+</th>
              <th className="is-num" title="4+ shots: the chance, and the break-even price under it">4+</th>
              {booked ? BOOK_RUNGS.map(bookHead) : null}
              {final ? <th className="is-num" title="Shots on goal in the box score">Got</th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={`${c.gameId}-${c.id}`} className={rowGrade(c, 'sog', 3)} title={[rowTitle(c, 'sog', 3, 'SOG')].filter(Boolean).join(' · ') || undefined}>
                <Player c={c} stat="sog" />
                {c.softSpot ? <td className="nhlx-pk-soft-spot is-spot" title={topSpotText(c, 'sog')}><b>#{c.softSpot.rank}</b><small>to {c.pos}</small></td> : <td className="is-spot" title={`${c.opp} is outside the top ${SOFT_TOP} for shots to ${c.pos}`}>—</td>}
                <td className={`is-num nhlx-pk-allows${c.shotChecks?.opp.ok ? ' is-over' : ''}`} title={c.shotChecks?.text}><b>{c.shotChecks?.opp.value != null ? c.shotChecks.opp.value.toFixed(1) : '—'}{c.shotChecks?.opp.ok ? ' ✓' : ''}</b><small>ICF to {c.pos}</small></td>
                <td className="is-num"><b>{c.lamS != null ? Number(c.lamS).toFixed(1) : '—'}</b><small>shots</small></td>
                <td className="is-num is-wide"><b>{c.rates?.sog != null ? Number(c.rates.sog).toFixed(2) : '—'}</b><small>a game</small></td>
                <Prob p={c.p2} raw={c.raw?.p2} wide hit={hitOf(c, 'sog', 2)} /><Prob p={c.p3} raw={c.raw?.p3} lead hit={hitOf(c, 'sog', 3)} /><Prob p={c.p4} raw={c.raw?.p4} hit={hitOf(c, 'sog', 4)} />
                {booked ? BOOK_RUNGS.map((m) => <ShotsBookCell key={m} c={c} min={m} reliable={reliable} />) : null}
                {final ? (c.actual === undefined ? <td /> : <Got c={c} stat="sog" unit="SOG" />) : null}
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={12} className="nhlx-auto-meta">Nobody passes all three on this slate.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {rows.length > SOFT_ROWS ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-pk-soft-more" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}
    </article>
  );
}

/**
 * Goal value (Vincent, 2026-12-07): the skaters whose sportsbook price to score pays more than the board's chance asks,
 * whatever the chance (`goalValue` on the payload, goalValuePlays in picks-pure.js) — the longshots the Goals tables,
 * which start at 35%, can never show. VALUE_ROWS shown, then the rest on "Show all".
 */
const VALUE_ROWS = 12;
export function GoalValueTable({ rows }) {
  const [all, setAll] = useState(false);
  if (!rows?.length) return null;
  const shown = all ? rows : rows.slice(0, VALUE_ROWS);
  const final = rows.some((c) => c.actual !== undefined);
  const graded = rows.filter((c) => c.actual != null);
  const hits = graded.filter((c) => hitOf(c, 'g', 1)).length;
  const won = graded.reduce((t, c) => t + (hitOf(c, 'g', 1) ? (c.book.goal.odds > 0 ? c.book.goal.odds / 100 : 100 / -c.book.goal.odds) : -1), 0);
  return (
    <article className="nhlx-mu-game nhlx-pk-soft nhlx-pk-value">
      <div className="nhlx-mu-game-head">
        <b>Goal value</b>
        <small>
          {rows.length} skater{rows.length === 1 ? '' : 's'} priced longer than the board’s chance asks
          {graded.length ? <> · scored {hits} of {graded.length} · {won >= 0 ? '+' : ''}{won.toFixed(1)} units at a unit each</> : null}
        </small>
      </div>
      <p className="nhlx-auto-meta nhlx-pk-soft-how">
        Every skater a sportsbook prices to score, with no minimum chance: the board’s chance of a goal against the price, FanDuel’s when it prices him and the best book’s otherwise. A defenseman at 9% is a play at +1300 (which asks 7%) and none at +600 (which asks 14%). Most of these miss on any one night; the price is what pays.
      </p>
      <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
        <table className="nhlx-db-table nhlx-pk-table">
          <thead>
            <tr>
              <th>Skater</th>
              <th className="is-num" title="The board’s chance of a goal, and the break-even price under it">Chance</th>
              <th className="is-num is-wide" title="The price to score and the book it is from">Price</th>
              <th className="is-num is-wide" title="The chance the price asks for to break even">Asks</th>
              <th className="is-num" title="What a unit staked returns at this price if the board’s chance is right">Value</th>
              {final ? <th className="is-num" title="Goals in the box score">Got</th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => {
              const b = c.book.goal;
              const others = (b.prices || []).filter((x) => x.book !== b.book).map((x) => `${x.book} ${fmtOdds(x.odds)}`).join(' · ');
              return (
                <tr key={`${c.gameId}-${c.id}`} className={rowGrade(c, 'g', 1)} title={[rowTitle(c, 'g', 1, 'G'), others ? `Also ${others}` : null].filter(Boolean).join(' · ') || undefined}>
                  <Player c={c} stat="g" />
                  <Prob p={b.p} lead hit={hitOf(c, 'g', 1)} />
                  <td className="is-num is-wide"><b>{fmtOdds(b.odds)}</b><small>{b.book || 'book'}</small></td>
                  <td className="is-num is-wide"><b>{pct(b.implied)}</b><small>to break even</small></td>
                  <td className="is-num nhlx-pk-book is-edge"><b>+{Math.round(b.ret * 100)}%</b><small>a unit</small></td>
                  {final ? (c.actual === undefined ? <td /> : <Got c={c} stat="g" unit="G" />) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > VALUE_ROWS ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-pk-soft-more" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}
    </article>
  );
}

function GoalsTable({ g, reliable = null }) {
  const booked = g.goals.some((c) => c.book?.goal);
  return (
    <div className="nhlx-db-table-wrap nhlx-pk-table-wrap">
      <table className="nhlx-db-table nhlx-pk-table">
        <thead>
          <tr>
            <th>Goals{g.goalsFallback ? <i className="nhlx-fg-rank"> nobody over 35%: best available</i> : null}</th>
            <th className="is-num" title="1+ goal: the chance, and the break-even price under it">1+ G</th>
            {booked ? <th className="is-num" title="The book’s anytime-goal price (PropFinder’s pull), and under it the edge: the board’s 1+ G chance minus what the price implies">Book</th> : null}
            {g.final ? <th className="is-num" title="Goals in the box score">Got</th> : null}
          </tr>
        </thead>
        <tbody>
          {g.goals.map((c) => (
            <tr key={c.id} className={`${c.under ? 'is-under' : ''}${rowGrade(c, 'g', 1)}`} title={[c.under ? 'Under the 35% floor for a goal: listed to make three' : null, rowTitle(c, 'g', 1, 'G'), stTitle(c, 'g')].filter(Boolean).join(' · ') || undefined}>
              <Player c={c} stat="g" />
              <Prob p={c.p1g} raw={c.raw?.p1g} lead hit={hitOf(c, 'g', 1)} />
              {booked ? <BookCell b={c.book?.goal || null} stat="g" c={c} reliable={reliable} /> : null}
              {g.final ? <Got c={c} stat="g" unit="G" /> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {g.nextGoals.length ? <p className="nhlx-pk-next">Next: {g.nextGoals.map((c) => `${last(c.name)} ${pct(c.p1g)}`).join(' · ')}</p> : null}
    </div>
  );
}

export default function PicksPanel() {
  const [date, setDate] = useState('');
  const [board, setBoard] = useState(null);
  const [err, setErr] = useState('');
  const [savedAt, setSavedAt] = useState(null);   // the board shown is this browser's saved copy, from then
  const [read] = useState(() => boardLoader('nhl-picks'));
  const [busy, setBusy] = useState(false);

  // Every load takes a number and only the newest one writes (as MatchupsPanel): the date field stays live while a
  // load runs (typing a day fires a change per digit), so an earlier, slower answer must not land over a later pick,
  // nor release the arrows while the newest is still out.
  const seq = useRef(0);
  const load = useCallback((d) => {
    const n = ++seq.current;
    const show = (j, at) => { if (n !== seq.current) return; setBoard(j); setSavedAt(at); setDate(j.date); setErr(''); };
    return read(`/api/nhl/data/picks${d ? `?date=${d}` : ''}`, { first: !d, onSaved: show })
      .then((j) => show(j, null))
      .catch((e) => { if (n === seq.current) setErr(`Couldn’t load tonight’s picks: ${e.message}`); })
      .finally(() => { if (n === seq.current) setBusy(false); });
  }, [read]);
  useEffect(() => { load(''); }, [load]);
  const pickDate = (d) => { setBusy(true); setErr(''); load(d); };
  const shift = (n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); pickDate(d.toISOString().slice(0, 10)); };
  const pretty = date ? new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';

  return (
    <SlateDateContext.Provider value={date}>
    <section className="nhlx-pk" aria-label="Tonight’s picks">
      <div className="nhlx-today-head">
        <div>
          <div className="nhlx-today-date">{pretty || 'Loading…'}</div>
          <div className="nhlx-auto-sub"><SavedNote at={savedAt} failed={!!err} />
            {board ? <>{board.games.length} game{board.games.length === 1 ? '' : 's'} · {board.source === 'model' ? `model run saved ${board.modelRun?.createdAt ? fmtTime(board.modelRun.createdAt) : ''}` : 'no model run yet: own rates'}{board.source === 'model' && board.boardWeights ? <> · <BoardRead bw={board.boardWeights} /></> : null}{board.calibration ? ` · chances calibrated on ${board.calibration.games} graded skater-games${board.calibration.to ? ` through ${board.calibration.to}` : ''} (hover one for the figure as stated)` : ''}{board.book ? ` · the book’s lines on ${board.book.withSog} shooters and ${board.book.withGoal} scorers${board.book.at ? `, prices at ${fmtTime(board.book.at)}` : ''}` : ''}{board.reliable ? <> · <span title={`The edge audit (the History tab’s scorecard): the lowest chance from which 25 priced plays or more landed at least the break-even their prices asked, ${board.reliable.n.sog} priced shots plays and ${board.reliable.n.g} goal plays graded${board.reliable.to ? ` through ${board.reliable.to}` : ''}.`}>reliable from · shots {board.reliable.sog ? pct(board.reliable.sog.step) : 'not yet'} · goals {board.reliable.g ? pct(board.reliable.g.step) : 'not yet'}</span></> : null}</> : ''}
          </div>
        </div>
        <div className="nhlx-auto-actions">
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(-1)} aria-label="Previous day">‹</button>
          <input type="date" className="nhlx-input nhlx-input-sm" value={date} onChange={(e) => e.target.value && pickDate(e.target.value)} aria-label="Slate date" />
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(1)} aria-label="Next day">›</button>
        </div>
      </div>
      {err ? <div className="nhlx-alert">{err}</div> : null}
      {board && !board.games.length ? <div className="nhlx-empty">No games on this date.</div> : null}
      {board?.games?.length ? <TonightPicks tonight={board.tonight} /> : null}
      {board?.softSpots?.length || board?.allThree?.length ? <SoftSpotsTable rows={board.softSpots} allThree={board.allThree} reliable={board.reliable?.sog || null} /> : null}
      {board?.goalValue?.length ? <GoalValueTable rows={board.goalValue} /> : null}
      {board && board.games.map((g, i) => (
        <article key={g.id} className={`nhlx-mu-game${i === 0 && !board.softSpots?.length && !board.allThree?.length ? ' is-first' : ''}`}>
          <div className="nhlx-mu-game-head">
            <TeamLogo abbr={g.away} size={28} />
            <b>{g.away} @ {g.home}</b>
            <TeamLogo abbr={g.home} size={28} />
            <small>
              {g.final ? <>Final · <b className="nhlx-mu-score">{g.away} {g.score.away} – {g.home} {g.score.home}</b>{tally(g) ? <> · {tally(g)}</> : null}</> : fmtTime(g.startTimeUTC)}
              <ProjectedLine g={g} />
            </small>
          </div>
          {g.skaters ? <div className={`nhlx-pk-grid${g.saves?.length ? ' has-saves' : ''}`}><ShotsTable g={g} reliable={board.reliable?.sog || null} /><GoalsTable g={g} reliable={board.reliable?.g || null} /><SavesTable g={g} /></div> : <p className="nhlx-auto-meta">{board.source === 'model' ? 'The run projected nobody in this game.' : 'No lineups yet.'}</p>}
        </article>
      ))}
      {board?.notes?.length ? (
        <div className="nhlx-pk-notes">
          <h3>Notes on tonight</h3>
          <ul>{board.notes.map((n, i) => <li key={`${n.kind}-${i}`}>{n.text}</li>)}</ul>
        </div>
      ) : null}
    </section>
    </SlateDateContext.Provider>
  );
}
