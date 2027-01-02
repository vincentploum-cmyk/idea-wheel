'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Headshot, TeamLogo } from './media';
import { DefenseAllowed, PosBadge, PfTable } from './pf-ui';
import TeamGameLog from './TeamGameLog';
import { PlayerCardContext, GoalieCardContext, usePlayerCard } from './player-card-context';
import { GoalieCard } from './GoalieCard';
import { Pct, TonightOdds, RateTile, Histogram, num, mdy } from './card-parts';
import { PERIOD_LINES, periodLabel, togglePeriod, withPeriodShots } from '@/lib/nhl-data/period-shots-pure';
import { expectedToiAt, expectedToiText } from '@/lib/nhl-data/expected-toi-pure';

// Any table can open a player's profile: const open = usePlayerCard(); open({ id, opp, venue, pos, line, date }).
// The card's badge and the opponent's defense panel follow the night's lineup slot (RW, 1):
// the `pos` / `line` the opener passed when it carries a line, else the position snapshot for
// `date` (the panel's slate date, today by default); the roster position is noted when it differs.
export { usePlayerCard };
export { useGoalieCard } from './player-card-context';
export { TonightOdds };

// [key, tab label, prop label, stat key, lines, default line] — PropFinder's market order.
const MARKETS = [
  ['goals', 'Goals', 'Goals', 'g', [0.5, 1.5], 0.5],
  ['shots', 'Shots on Goal', 'Shots on Goal', 'sog', [1.5, 2.5, 3.5, 4.5, 5.5], 2.5],
  ['points', 'Points', 'Points', 'pts', [0.5, 1.5, 2.5], 0.5],
  ['assists', 'Assists', 'Assists', 'a', [0.5, 1.5], 0.5],
  ['blocks', 'Blocked Shots', 'Blocked Shots', 'blk', [0.5, 1.5, 2.5], 0.5],
  ['hits', 'Hits', 'Hits', 'hits', [0.5, 1.5, 2.5, 3.5], 1.5],
];
const STAT_COLS = [['gp', 'GP'], ['toi', 'TOI'], ['g', 'G'], ['a', 'A'], ['pts', 'PTS'], ['sog', 'SOG'], ['icf', 'iCF'], ['iff', 'iFF'], ['iscf', 'iSCF'], ['ihdcf', 'iHDCF'], ['hits', 'HIT'], ['blk', 'BLK']];
// '25-'26 for a game dated in the 2025-26 season.
const seasonTag = (date) => {
  if (!date) return 'Season';
  const y = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 7 ? y : y - 1;
  return `'${String(start).slice(2)}-'${String(start + 1).slice(2)}`;
};

/**
 * Hot / cold chip. `kind` names what the read measures ("shots": 3+ / 4+ SOG nights over the
 * last five; "goals": games with a goal), so a scorer on a cold shooting run reads "Cold
 * shots" next to "Hot goals", never a bare "Cold". `hideNeutral` draws nothing for Neutral.
 */
export function FormChip({ tag, kind, small, hideNeutral }) {
  if (!tag || (hideNeutral && tag === 'Neutral')) return null;
  const cls = tag === 'Hot' ? 'is-hot' : tag === 'Cold' ? 'is-cold' : '';
  const what = kind === 'shots' ? ' shots' : kind === 'goals' ? ' goals' : '';
  const title = kind === 'shots' ? 'Shot form: how often he reached 3+ and 4+ shots over his last five games' : kind === 'goals' ? 'Goal form: games with a goal over his last five, against his usual rate' : undefined;
  return <span className={`nhlx-form ${cls}${small ? ' is-small' : ''}`} title={title}>{tag === 'Hot' ? '🔥 ' : tag === 'Cold' ? '🧊 ' : ''}{tag}{what}</span>;
}

// What the host keeps of an open(): everything the card reads (the opener's slot and the panel's date included).
export const cardRequest = (r) => ({ id: r.id, opp: r.opp || null, venue: r.venue || null, pos: r.pos || null, line: r.line ?? null, date: r.date || null });

// The night's lineup slot. The opener's (the rink chip's, the slate's skater: `pos` with a `line`) wins, so the card
// reads the slot the rink drew — 2026-10-31 the rink had Chinakhov at LW2 and the card said "RW tonight" off a
// snapshot read that landed on his roster entry; then the snapshot's entry (read by the server for the panel's date,
// for an opener that knows no slot: the database, a league table, a bare position), so a skater the lineup leaves
// out still reads "not in the lineup"; the opener's bare position only when the snapshot has nothing.
export function tonightOf(req, snap) {
  const mine = req.pos ? { pos: req.pos, line: req.line ?? null, date: req.date || snap?.date || null, source: null, inLineup: true } : null;
  return mine?.line ? { ...(snap || {}), ...mine, source: snap && snap.pos === mine.pos && snap.line === mine.line ? snap.source : null }
    : snap || mine;
}

/**
 * The games a split's graph draws, from the profile's last stored games. The season tile is the season of his last
 * game alone: the stored games carry last season's regular season too, and the tile's label is one season.
 */
export function graphGames(p, span, venue) {
  if (!p) return [];
  if (span === 'h2h') return p.h2hGames || [];
  if (span === 'season' || span === 'tonight') { const tag = seasonTag(p.last?.date); return p.games.filter((g) => seasonTag(g.date) === tag && (span === 'season' || g.venue === venue)); }
  return p.games.slice(-Number(span.slice(1)));
}

const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const similarWhat = (market) => (market === 'shots' ? 'shots' : 'scoring chances');
/** "4th to 12th": the ranks that count as similar. */
export const similarRange = (s) => `${nth(s.band[0])} to ${nth(s.band[1])}`;

/** The set of similar-defense games a market reads: shots allowed for shots, chances allowed for goals, points and assists. */
export const similarFor = (p, market) => p?.similar?.[market === 'shots' ? 'shots' : ['goals', 'points', 'assists'].includes(market) ? 'goals' : ''] || null;
/** The card's profile over those games alone: the graph, the average, the tiles and the splits table read it. */
export const overSimilar = (p, sim) => (sim ? { ...p, stats: sim.stats, hits: sim.hits, periodHits: sim.periodHits, games: sim.games, h2hGames: sim.h2hGames } : p);

/** What the "Back-to-back" box is showing, his average on those nights beside his other games this season. */
export function b2bNote(b2b, over, market, both = false) {
  const n = over.games.length;
  if (both) return `Both boxes: ${n} of those games ${n === 1 ? 'was' : 'were'} also the second night of a back-to-back.`;
  const [, , , key] = MARKETS.find((m) => m[0] === market);
  const [a, b] = [b2b.stats.season?.[key], b2b.rest?.[key]];
  const dp = ['goals', 'points', 'assists'].includes(market) ? 2 : 1;
  return `${n} game${n === 1 ? '' : 's'} on the second night of a back-to-back this season${a != null && b != null && b2b.rest.gp ? `: ${num(a, dp)} ${market} a game, ${num(b, dp)} in his other ${b2b.rest.gp}` : ''}.`;
}

function Card({ req, onClose }) {
  const [full, setP] = useState(null);
  const [err, setErr] = useState('');
  const [market, setMarket] = useState('shots');
  // The line picked per market (PropFinder keeps one per tab).
  const [lines, setLines] = useState(() => Object.fromEntries(MARKETS.map(([k, , , , , d]) => [k, d])));
  // Which games the graph draws: the split tile that is pressed. The card opens on the last 5
  // (his form first; H2H is one tile away when he was opened from a slate).
  const [pickedSpan, setSpan] = useState('l5');
  const [showTotal, setShowTotal] = useState(false);
  // "Similar defense": the card over his games this season against defenses like tonight's.
  const [similarOn, setSimilarOn] = useState(false);
  const sim = similarFor(full, market);
  const similar = similarOn && sim?.games.length ? sim : null;
  // "Back-to-back": the card over his games this season the night after another game of his team's; with both boxes ticked,
  // the games that were both.
  const [b2bOn, setB2bOn] = useState(false);
  const back = b2bOn && full?.b2b?.games.length ? full.b2b : null;
  const over = back ? (similar ? similar.b2b : back) : similar;
  const p = useMemo(() => overSimilar(full, over), [full, over]);
  // The periods ticked on the Shots tab ('' = the whole game): the graph, the line, the average and the split tiles read
  // his shots in those periods. The line is its own: a period's shots sit far under a game's.
  const [periodSet, setPeriodSet] = useState('');
  const [periodLine, setPeriodLine] = useState(PERIOD_LINES[0]);
  // The night's lineup slot (tonightOf above).
  const snap = p?.tonight?.pos ? p.tonight : null;
  const tonight = tonightOf(req, snap);
  // A player the lineup leaves out: the badge keeps his position, the line says so (a roster-only capture places nobody).
  const scratched = !!tonight && tonight.inLineup === false && ['gamedaytweets', 'lineup', 'dailyfaceoff', 'propfinder'].includes(tonight.source);

  // Tonight's projected minutes: his recent games, the line he is posted on, his power-play unit, the teammates missing.
  const exp = scratched ? null : expectedToiAt(p?.expToi, tonight?.pos, tonight?.line);
  const expTitle = expectedToiText(p?.expToi, exp);

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ id: String(req.id) });
    if (req.opp) q.set('opp', req.opp);
    if (req.venue) q.set('venue', req.venue);
    if (req.date) q.set('date', req.date);
    if (req.pos && req.line) q.set('pos', req.pos);
    fetch(`/api/nhl/data/player?${q}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((j) => { if (live) setP(j); })
      .catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [req]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('nhlx-modal-open');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('nhlx-modal-open'); };
  }, [onClose]);

  // A split with no games falls back to the last 10 (PropFinder greys that tile out).
  const picked = pickedSpan;
  const span = !p ? picked : (picked === 'h2h' ? p.h2hGames?.length : picked === 'tonight' ? p.stats.tonight?.gp : p.stats[picked]?.gp) ? picked : 'l10';

  const def = MARKETS.find((m) => m[0] === market);
  const periods = def[3] === 'sog' ? periodSet : '';
  const statKey = periods ? 'per' : def[3];
  const line = periods ? periodLine : lines[market] ?? def[5];
  const unit = periods ? `Shots in ${periodLabel(periods)}` : def[2];
  const games = useMemo(() => { const list = graphGames(p, span, req.venue); return periods ? withPeriodShots(list, periods) : list; }, [p, span, req.venue, periods]);
  const hit = periods ? p?.periodHits?.[periods]?.[line] : p?.hits?.[market]?.[line];
  const graphAvg = games.length ? games.reduce((s, g) => s + (Number(g[statKey]) || 0), 0) / games.length : null;
  const seasonLabel = seasonTag(p?.last?.date);
  const splits = p ? [
    ['season', seasonLabel],
    ...(req.opp ? [['h2h', 'H2H']] : []),
    ...(req.venue ? [['tonight', req.venue === 'H' ? 'Home' : 'Away']] : []),
    ['l5', 'L5'], ['l10', 'L10'], ['l20', 'L20'],
  ] : [];

  return (
    <div className="nhlx-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="nhlx-modal-card nhlx-pc" onClick={(e) => e.stopPropagation()}>
        {err && <div className="nhlx-alert" style={{ margin: 16 }}>⚠ Couldn’t load this player: {err}</div>}
        {!p && !err && <div className="nhlx-empty" style={{ margin: 16 }}>Loading player…</div>}
        {p && (
          <>
            <div className="nhlx-pc-top is-five">
              <button type="button" className="nhlx-pc-back" onClick={onClose} aria-label="Close">←</button>
              <div className="nhlx-pc-id">
                <span className="nhlx-pc-avatar">
                  <Headshot id={p.id} size={48} />
                  {p.team ? <span className="nhlx-pc-avatar-logo"><TeamLogo abbr={p.team} size={18} /></span> : null}
                </span>
                <h3>{p.name}</h3>
                <PosBadge pos={tonight?.pos || p.pos} />
                {p.number != null ? <span className="nhlx-pc-num">#{p.number}</span> : null}
                {tonight ? <span className="nhlx-pc-slot" title={`Lineup position for ${tonight.date || 'tonight'}${tonight.source ? ` (${tonight.source === 'gamedaytweets' ? 'beat writers' : tonight.source === 'lineup' ? 'NHL.com' : tonight.source})` : ''}${p.pos && p.pos !== tonight.pos ? `; listed as ${p.pos} on the roster` : ''}`}>{scratched ? `${tonight.pos} · not in the lineup` : `${tonight.pos}${tonight.line || ''} tonight`}{p.pos && p.pos !== tonight.pos ? ` · ${p.pos} on the roster` : ''}</span> : null}
              </div>
              <div className="nhlx-pc-stat" title="How often he reached 3+ and 4+ shots over his last five games">
                <small>Shot form</small>
                <b className={p.form.shots === 'Hot' ? 'is-good' : p.form.shots === 'Cold' ? 'is-bad' : ''}>{p.form.shots}</b>
              </div>
              <div className="nhlx-pc-stat" title="Games with a goal over his last five, against his usual rate">
                <small>Goal form</small>
                <b className={p.form.goals === 'Hot' ? 'is-good' : p.form.goals === 'Cold' ? 'is-bad' : ''}>{p.form.goals || '—'}</b>
              </div>
              <div className="nhlx-pc-stat">
                <small>Graph avg</small>
                <b className="is-accent">{graphAvg == null ? '—' : num(graphAvg, 1)}</b>
              </div>
              <div className="nhlx-pc-stat">
                <small>Avg TOI</small>
                <b className="is-accent">{full.stats.season?.gp ? num(full.stats.season.toi, 1) : '—'}</b>
              </div>
              <div className="nhlx-pc-stat" title={expTitle}>
                <small>Exp TOI</small>
                <b className="is-accent">{exp ? num(exp.toi, 1) : '—'}</b>
              </div>
            </div>

            <div className="nhlx-pc-body">
              <section className="nhlx-pc-pane nhlx-pc-left">
                <div className="nhlx-pc-markets" role="tablist" aria-label="Market">
                  {MARKETS.map(([k, l]) => {
                    const r = p.hits?.[k]?.[lines[k]]?.[span]?.rate;
                    return (
                      <button key={k} type="button" role="tab" aria-selected={market === k} className={`nhlx-pc-market${market === k ? ' is-active' : ''}`} onClick={() => setMarket(k)}>
                        {l} <Pct rate={r} />
                      </button>
                    );
                  })}
                </div>

                <TonightOdds odds={p.odds} market={market} line={periods ? null : line} onPick={(m, l) => { setMarket(m); setPeriodSet(''); setLines((cur) => ({ ...cur, [m]: l })); }} />

                <div className="nhlx-pc-prop">
                  <span className="nhlx-pc-over">OVER</span>
                  <b>{line} {unit}</b>
                  <label className="nhlx-sel nhlx-pc-line">
                    <small>Line</small>
                    <select value={line} onChange={(e) => (periods ? setPeriodLine(Number(e.target.value)) : setLines({ ...lines, [market]: Number(e.target.value) }))}>
                      {(periods ? PERIOD_LINES : def[4]).map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </label>
                </div>

                {(def[3] === 'sog' || sim || full.b2b) && (
                  <div className="nhlx-pc-chips nhlx-pc-checks" role="group" aria-label="What the graph shows">
                    {sim ? (
                      <label className={`nhlx-pc-check is-similar${sim.games.length ? '' : ' is-off'}`} title={`His games this season against teams that ranked ${similarRange(sim)} in ${similarWhat(market)} allowed to his position at the time, the nine nearest to ${sim.opp}`}>
                        <input type="checkbox" checked={!!similar} disabled={!sim.games.length} onChange={(e) => { setSimilarOn(e.target.checked); setSpan(e.target.checked || back ? 'season' : 'l5'); }} /> Similar defense ({sim.games.length})
                      </label>
                    ) : null}
                    {full.b2b ? (
                      <label className={`nhlx-pc-check is-b2b${full.b2b.games.length ? '' : ' is-off'}`} title="His games this season on the second night of a back-to-back: his team had played the night before">
                        <input type="checkbox" checked={!!back} disabled={!full.b2b.games.length} onChange={(e) => { setB2bOn(e.target.checked); setSpan(e.target.checked || similar ? 'season' : 'l5'); }} /> Back-to-back ({full.b2b.games.length})
                      </label>
                    ) : null}
                    {def[3] === 'sog' && ['1', '2', '3'].map((d) => (
                      <label key={d} className="nhlx-pc-check" title={`His shots on goal in period ${d}; tick more than one to add them up`}>
                        <input type="checkbox" aria-label={`Shots in period ${d}`} checked={periodSet.includes(d)} onChange={() => { setPeriodSet(togglePeriod(periodSet, d)); setShowTotal(false); }} /> P{d}
                      </label>
                    ))}
                    {/* The attempts are the whole game's, so the box and the periods' take turns. */}
                    {def[3] === 'sog' && <label className="nhlx-pc-check">
                      <input type="checkbox" checked={showTotal} onChange={(e) => { setShowTotal(e.target.checked); setPeriodSet(''); }} /> Total shots
                    </label>}
                  </div>
                )}
                {similar ? <p className="nhlx-auto-meta nhlx-pc-note">{similar.opp} allows the {nth(similar.rank)} most {similarWhat(market)} to {similar.pos} over its last {similar.window}. These are his games this season against teams ranked {similarRange(similar)}.</p> : null}
                {back ? <p className="nhlx-auto-meta nhlx-pc-note">{b2bNote(full.b2b, over, market, !!similar)}</p> : null}

                {games.length ? (
                  <Histogram games={games} statKey={statKey} line={line} avgValue={graphAvg} showTotal={showTotal} unit={unit} showSlot />
                ) : (
                  <div className="nhlx-empty">{periods && graphGames(p, span, req.venue).length ? 'These games were stored without shots by period.' : span === 'h2h' ? `No stored games vs ${req.opp} yet.` : back && similar ? 'None of his games against similar defenses was the second night of a back-to-back.' : 'No stored games for this player yet.'}</div>
                )}

                <div className="nhlx-rates">
                  {splits.map(([k, label]) => {
                    const h = hit?.[k];
                    return <RateTile key={k} label={label} hit={h} active={span === k} disabled={!h?.gp} onClick={() => setSpan(k)} />;
                  })}
                </div>
                {span === 'season' && hit?.season?.gp > games.length ? <p className="nhlx-auto-meta nhlx-pc-note">Graph shows the last {games.length} of {hit.season.gp} games; the tile counts all of them.</p> : null}

                <PfTable className="nhlx-pc-stats">
                  <thead><tr><th>Split</th>{STAT_COLS.map(([k, l]) => <th key={k}>{l}{k !== 'gp' && k !== 'toi' ? '/G' : ''}</th>)}</tr></thead>
                  <tbody>
                    {[['l5', 'Last 5'], ['l10', 'Last 10'], ['l20', 'Last 20'], ['season', 'Season'], ['home', 'Home'], ['away', 'Away'], ...(req.opp ? [['h2h', `vs ${req.opp}`]] : [])].map(([k, l]) => {
                      const s = p.stats[k];
                      return (
                        <tr key={k} className={span === k || (k === 'h2h' && span === 'h2h') ? 'is-active' : ''}>
                          <td><b>{l}</b></td>
                          {STAT_COLS.map(([c]) => <td key={c}>{c === 'gp' ? s.gp : s.gp ? num(s[c], c === 'toi' ? 1 : 2) : '—'}</td>)}
                        </tr>
                      );
                    })}
                    {[['propfinder', (r) => `PropFinder ${r.season}-${String(r.season + 1).slice(2)}`], ['propfinderL5', () => 'PropFinder last 5'], ['propfinderL5Home', () => 'PropFinder last 5 home'], ['propfinderL5Away', () => 'PropFinder last 5 away']].map(([k, label]) => p[k] && (
                      <tr key={k}>
                        <td><b>{label(p[k])}</b><small title={`All strengths, pulled ${p[k].asOf}`}>{p.propfinderBehind ? `before the ${mdy(p.propfinderBehind.date).slice(0, -3)} game ${p.propfinderBehind.venue === 'H' ? 'vs' : '@'} ${p.propfinderBehind.opp}` : `all strengths · as of ${p[k].asOf}`}{p[k].status ? ` · ${p[k].status}` : ''}</small></td>
                        {STAT_COLS.map(([c]) => <td key={c}>{c === 'gp' ? p[k].gp : p[k][c] == null ? '—' : num(p[k][c], c === 'toi' ? 1 : 2)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </PfTable>
              </section>

              <section className="nhlx-pc-pane nhlx-pc-right">
                {req.opp && p.defense ? (
                  <DefenseAllowed abbr={req.opp} data={p.defense} pos={tonight?.pos || p.pos} />
                ) : (
                  <div className="nhlx-empty">{req.opp ? `No PropFinder defense table for ${req.opp} yet.` : 'Open this player from a slate to see what tonight’s opponent allows.'}</div>
                )}
                {/* The box scores of every skater at tonight's position (the lineup slot's position, else the
                    roster's; the badge and the Defense Allowed panel read the same) against tonight's opponent
                    (the team page's log), opened at tonight's venue; shots or goals and the line follow the market tab. */}
                {req.opp ? (
                  <TeamGameLog
                    key={`${req.opp}-${p.id}-${tonight?.pos || p.pos || ''}`}
                    abbr={req.opp}
                    compact
                    initial={{ slot: tonight?.pos || p.pos || '', venue: req.venue || '' }}
                    stat={statKey === 'g' ? 'g' : 'sog'}
                    line={statKey === 'g' ? (lines.goals ?? 0.5) : statKey === 'sog' ? (lines.shots ?? 2.5) : 2.5}
                    highlightId={p.id}
                  />
                ) : null}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function PlayerCardHost({ children }) {
  const [req, setReq] = useState(null);
  const open = useCallback((r) => { if (r?.id) setReq(cardRequest(r)); }, []);
  const close = useCallback(() => setReq(null), []);
  const [goalie, setGoalie] = useState(null);
  const openGoalie = useCallback((r) => { if (r?.id || r?.name) setGoalie(r); }, []);
  const closeGoalie = useCallback(() => setGoalie(null), []);
  return (
    <PlayerCardContext.Provider value={open}>
     <GoalieCardContext.Provider value={openGoalie}>
      {children}
      {goalie && <GoalieCard key={`${goalie.id || goalie.name}|${goalie.vs || ''}|${goalie.date || ''}`} req={goalie} onClose={closeGoalie} />}
      {/* Keyed by what the card fetches: another skater (a row of the game log inside the card) mounts a fresh card,
          with its loading state, the default tab, line and split, and no error carried over. */}
      {req && <Card key={`${req.id}|${req.opp || ''}|${req.venue || ''}|${req.date || ''}`} req={req} onClose={close} />}
     </GoalieCardContext.Provider>
    </PlayerCardContext.Provider>
  );
}
