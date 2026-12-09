'use client';

import { useEffect, useMemo, useState } from 'react';
import { Headshot, TeamLogo } from './media';
import { PfTable, PosBadge } from './pf-ui';
import { Pct, TonightOdds, RateTile, Histogram, num, pct, mdy } from './card-parts';

const pct3 = (v) => (v == null ? '—' : Number(v).toFixed(3).replace(/^0/, ''));
const range = (from, to) => Array.from({ length: Math.round(to - from) + 1 }, (_, i) => from + i);

// [key, tab label, prop label, stat key, lines, default line]: the player card's market tabs, a goalie's three counts.
const MARKETS = [
  ['saves', 'Saves', 'Saves', 'sv', range(17.5, 39.5), 24.5],
  ['shots', 'Shots Against', 'Shots Against', 'sa', range(19.5, 41.5), 27.5],
  ['goals', 'Goals Against', 'Goals Against', 'ga', range(0.5, 5.5), 2.5],
];
// '26-'27 for a game dated in the 2026-27 season.
const seasonTag = (date) => {
  if (!date) return 'Season';
  const y = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 7 ? y : y - 1;
  return `'${String(start).slice(2)}-'${String(start + 1).slice(2)}`;
};

// Saves against the line: green over it, red under it, plain on it.
const saveTone = (sv, line) => (line == null || sv === line ? '' : sv > line ? 'is-over' : 'is-under');

/** The games a split draws, newest first (`games` is the read's list). */
export function splitGames(games, span, { vs, venue } = {}) {
  if (!games?.length) return [];
  if (span === 'h2h') return games.filter((x) => x.opp === vs);
  if (span === 'tonight') return games.filter((x) => x.venue === venue);
  if (span === 'home') return games.filter((x) => x.venue === 'H');
  if (span === 'away') return games.filter((x) => x.venue === 'A');
  if (span === 'season') { const tag = seasonTag(games[0].date); return games.filter((x) => seasonTag(x.date) === tag); }
  return games.slice(0, Number(span.slice(1)));
}

/** How often a split's games went over the line: { hits, gp, rate }. */
export function hitOf(games, statKey, line) {
  const gp = games.length;
  const hits = games.filter((x) => Number(x[statKey]) > line).length;
  return { hits, gp, rate: gp ? hits / gp : null };
}

const goalieTip = (x) => [
  `${x.date} · ${x.venue === 'H' ? 'vs' : '@'} ${x.opp}${x.decision ? ` · ${x.decision}` : ''}`,
  `${x.sv} saves on ${x.sa} shots · ${x.ga} GA · ${pct3(x.pct)} · ${x.starter ? 'started' : 'in relief'}`,
];

function GameTable({ games, empty, line }) {
  if (!games?.length) return <div className="nhlx-empty">{empty}</div>;
  return (
    <PfTable>
      <thead><tr><th>Date</th><th>Opp</th><th>SV</th><th>SA</th><th>GA</th><th>SV%</th><th></th></tr></thead>
      <tbody>
        {games.map((x) => (
          <tr key={`${x.date}-${x.opp}`}>
            <td>{mdy(x.date)}</td>
            <td>{x.venue === 'A' ? '@' : 'vs'} {x.opp}</td>
            <td><b className={`nhlx-gc-sv ${saveTone(x.sv, line)}`}>{x.sv}</b></td>
            <td>{x.sa}</td>
            <td>{x.ga}</td>
            <td>{pct3(x.pct)}</td>
            <td className="nhlx-gc-flag">{x.starter ? (x.decision || 'start') : 'relief'}</td>
          </tr>
        ))}
      </tbody>
    </PfTable>
  );
}

/** How tonight's projected saves are built: the shots his team should allow × the share a starter faces × his save percentage. */
function Projection({ proj, name, team }) {
  if (!proj) return <div className="nhlx-empty">No saves projection for {name} on this date: {team || 'his team'} has no game on the board, or no shots read yet.</div>;
  return (
    <div className="nhlx-gc-proj">
      <h4>Projected saves tonight</h4>
      <dl>
        <div><dt>Shots {team} should allow</dt><dd>{num(proj.shots, 1)}</dd></div>
        <div><dt>He faces (a starter’s 97%)</dt><dd>{num(proj.faced, 1)}</dd></div>
        <div><dt>His save % (pulled to the league’s)</dt><dd>{pct3(proj.svPct)}</dd></div>
        <div className="is-total"><dt>Projected saves</dt><dd>{num(proj.saves, 1)}</dd></div>
        {proj.line != null ? <div><dt>Over {proj.line}{proj.book ? ` (${proj.book})` : ''}</dt><dd>{pct(proj.pLine)}</dd></div> : null}
        {proj.actual ? <div><dt>What he did</dt><dd>{proj.actual.sv} of {proj.actual.sa}</dd></div> : null}
      </dl>
      {proj.shotsFrom ? <p className="nhlx-auto-meta">{proj.shotsFrom}</p> : null}
      <p className="nhlx-auto-meta">The Saves table’s read on Best bets{proj.boardStarter ? '' : `; the board has ${proj.likely || 'another goalie'} as the likely starter, so this is the same shots read with ${name}’s own save %`}.</p>
    </div>
  );
}

/** The opposing goalie, laid out as the player card: tonight's projected saves, his games against the line, his splits and head to head. */
export function GoalieCard({ req, onClose }) {
  const [g, setG] = useState(null);
  const [err, setErr] = useState('');
  const [market, setMarket] = useState('saves');
  const [lines, setLines] = useState(() => Object.fromEntries(MARKETS.map(([k, , , , , d]) => [k, d])));
  const [pickedSpan, setSpan] = useState('l5');
  useEffect(() => {
    let live = true;
    const q = new URLSearchParams();
    if (req.id) q.set('id', String(req.id));
    if (req.name) q.set('name', req.name);
    if (req.team) q.set('team', req.team);
    if (req.vs) q.set('vs', req.vs);
    if (req.date) q.set('date', req.date);
    fetch(`/api/nhl/data/goalie?${q}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((j) => {
        if (!live) return;
        setG(j);
        // The card opens on the book's saves line when there is one.
        if (j?.line != null) setLines((cur) => ({ ...cur, saves: j.line }));
      })
      .catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [req]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('nhlx-modal-open');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('nhlx-modal-open'); };
  }, [onClose]);

  const name = g?.name || req.name;
  const team = g?.team || req.team;
  const proj = g?.proj || null;
  const venue = proj?.venue || null;
  const def = MARKETS.find((m) => m[0] === market);
  const statKey = def[3];
  const line = lines[market] ?? def[5];
  const lineOptions = def[4].includes(line) ? def[4] : [...def[4], line].sort((a, b) => a - b);
  const where = useMemo(() => ({ vs: req.vs, venue }), [req.vs, venue]);
  const all = g?.games;
  // A split with no games falls back to the last 10, as on the player card.
  const span = !all || splitGames(all, pickedSpan, where).length ? pickedSpan : 'l10';
  // The graph reads left to right, oldest first.
  const games = useMemo(() => splitGames(all, span, where).slice().reverse(), [all, span, where]);
  const graphAvg = games.length ? games.reduce((s, x) => s + (Number(x[statKey]) || 0), 0) / games.length : null;
  const hitFor = (k, sk = statKey, l = line) => hitOf(splitGames(all, k, where), sk, l);
  const hit = all ? hitFor(span) : null;
  const splits = all ? [
    ['season', seasonTag(all[0]?.date)],
    ...(req.vs ? [['h2h', 'H2H']] : []),
    ...(venue ? [['tonight', venue === 'H' ? 'Home' : 'Away']] : []),
    ['l5', 'L5'], ['l10', 'L10'], ['l20', 'L20'],
  ] : [];
  const pModel = market === 'saves' ? proj?.ladder?.[line] : null;
  const fairOf = (p) => (p > 0 && p < 1 ? (p >= 0.5 ? `-${Math.round((100 * p) / (1 - p))}` : `+${Math.round((100 * (1 - p)) / p)}`) : '—');

  return (
    <div className="nhlx-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="nhlx-modal-card nhlx-pc nhlx-gc" onClick={(e) => e.stopPropagation()}>
        {err && <div className="nhlx-alert" style={{ margin: 16 }}>⚠ Couldn’t load this goalie: {err}</div>}
        {!g && !err && <div className="nhlx-empty" style={{ margin: 16 }}>Loading goalie…</div>}
        {g && (
          <>
            <div className="nhlx-pc-top is-five">
              <button type="button" className="nhlx-pc-back" onClick={onClose} aria-label="Close">←</button>
              <div className="nhlx-pc-id">
                <span className="nhlx-pc-avatar">
                  {req.id ? <Headshot id={req.id} size={48} /> : null}
                  {team ? <span className="nhlx-pc-avatar-logo"><TeamLogo abbr={team} size={18} /></span> : null}
                </span>
                <h3>{name}</h3>
                <PosBadge pos="G" />
                <span className="nhlx-pc-slot">{team}{req.vs ? ` · vs ${req.vs}` : ''}</span>
              </div>
              <div className="nhlx-pc-stat" title={proj ? `Projected saves tonight: ${num(proj.shots, 1)} shots ${team} should allow × the 97% a starter faces × his ${pct3(proj.svPct)} save percentage` : 'No saves projection for this date'}>
                <small>Proj saves</small>
                <b className="is-accent">{proj ? num(proj.saves, 1) : '—'}</b>
              </div>
              <div className="nhlx-pc-stat" title={g.line != null ? `The book’s saves line on him tonight${g.lineBook ? ` (${g.lineBook})` : ''}` : 'No saves line from the book for tonight'}>
                <small>Saves line</small>
                <b className={g.line != null && proj ? (proj.saves > g.line ? 'is-good' : proj.saves < g.line ? 'is-bad' : '') : ''}>{g.line ?? '—'}</b>
              </div>
              <div className="nhlx-pc-stat">
                <small>Graph avg</small>
                <b className="is-accent">{graphAvg == null ? '—' : num(graphAvg, 1)}</b>
              </div>
              <div className="nhlx-pc-stat" title="The shots he should face tonight: his team’s expected shots against × the 97% a starter faces">
                <small>Exp shots</small>
                <b className="is-accent">{proj ? num(proj.faced, 1) : '—'}</b>
              </div>
              <div className="nhlx-pc-stat" title="His save percentage over this season’s stored games">
                <small>Save %</small>
                <b className="is-accent">{pct3(g.splits?.season?.pct)}</b>
              </div>
            </div>

            {!g.found ? <div className="nhlx-empty" style={{ margin: 16 }}>No stored games for {name} yet.</div> : (
              <div className="nhlx-pc-body">
                <section className="nhlx-pc-pane nhlx-pc-left">
                  <div className="nhlx-pc-markets" role="tablist" aria-label="Market">
                    {MARKETS.map(([k, l, , sk]) => (
                      <button key={k} type="button" role="tab" aria-selected={market === k} className={`nhlx-pc-market${market === k ? ' is-active' : ''}`} onClick={() => setMarket(k)}>
                        {l} <Pct rate={hitFor(span, sk, lines[k]).rate} />
                      </button>
                    ))}
                  </div>

                  <TonightOdds odds={proj ? { rows: proj.rows } : null} market={market} line={line} onPick={(m, l) => { setMarket(m); setLines((cur) => ({ ...cur, [m]: l })); }} />

                  <div className="nhlx-pc-prop">
                    <span className="nhlx-pc-over">OVER</span>
                    <b>{line} {def[2]}</b>
                    <label className="nhlx-sel nhlx-pc-line">
                      <small>Line</small>
                      <select value={line} onChange={(e) => setLines({ ...lines, [market]: Number(e.target.value) })}>
                        {lineOptions.map((l) => <option key={l} value={l}>{l}</option>)}
                      </select>
                    </label>
                  </div>

                  <div className="nhlx-pc-chips">
                    {req.vs ? <span className="nhlx-pc-chip"><b>{venue === 'H' ? 'Home' : venue === 'A' ? 'Away' : 'Next'}</b> {venue === 'A' ? '@' : 'vs'} <TeamLogo abbr={req.vs} size={18} /></span> : null}
                    <span className="nhlx-pc-chip"><b>GP</b> {g.all.games}</span>
                    {hit?.gp ? <span className="nhlx-pc-chip"><b>Hit</b> {hit.hits}/{hit.gp}</span> : null}
                    {proj && market === 'saves' ? <span className="nhlx-pc-chip" title="Tonight’s projected saves"><b>Proj</b> {num(proj.saves, 1)}</span> : null}
                    {pModel != null ? <span className="nhlx-pc-chip" title={`The model’s chance he makes more than ${line} saves tonight, and the least price it is worth taking at`}><b>Model</b> {pct(pModel)} · min {fairOf(pModel)}</span> : null}
                  </div>

                  {games.length ? (
                    <Histogram games={games} statKey={statKey} line={line} avgValue={graphAvg} unit={def[2]} tip={goalieTip} />
                  ) : (
                    <div className="nhlx-empty">No stored games for this goalie yet.</div>
                  )}

                  <div className="nhlx-rates">
                    {splits.map(([k, label]) => {
                      const h = hitFor(k);
                      return <RateTile key={k} label={label} hit={h} active={span === k} disabled={!h.gp} onClick={() => setSpan(k)} />;
                    })}
                  </div>

                  <PfTable className="nhlx-pc-stats">
                    <thead><tr><th>Split</th><th>GP</th><th>SV/G</th><th>SA/G</th><th>GA/G</th><th>SV%</th></tr></thead>
                    <tbody>
                      {[['l5', 'Last 5'], ['l10', 'Last 10'], ['l20', 'Last 20'], ['season', 'Season'], ['home', 'Home'], ['away', 'Away'], ...(req.vs ? [['h2h', `vs ${req.vs}`]] : [])].map(([k, l]) => {
                        const s = g.splits[k];
                        return (
                          <tr key={k} className={span === k || (k === (venue === 'H' ? 'home' : 'away') && span === 'tonight') ? 'is-active' : ''}>
                            <td><b>{l}</b></td>
                            <td>{s.games}</td>
                            <td>{s.games ? num(s.svPerGame, 1) : '—'}</td>
                            <td>{s.games ? num(s.saPerGame, 1) : '—'}</td>
                            <td>{s.games ? num(s.ga / s.games, 2) : '—'}</td>
                            <td>{pct3(s.pct)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </PfTable>
                </section>

                <section className="nhlx-pc-pane nhlx-pc-right nhlx-gc-right">
                  <Projection proj={proj} name={name} team={team} />
                  <h4>Last {g.recent.length} games</h4>
                  <GameTable games={g.recent} line={lines.saves} empty="No games." />
                  <h4>Head to head{req.vs ? ` vs ${req.vs}` : ''}</h4>
                  <GameTable games={g.h2h} line={lines.saves} empty={`${name} has no stored game against ${req.vs || 'this team'} (this season and last).`} />
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
