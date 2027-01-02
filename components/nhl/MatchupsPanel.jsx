'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardLoader } from '@/lib/site/saved-board';
import SavedNote from '@/components/site/SavedNote';
import { Headshot, TeamLogo, rankClass } from './media';
import { usePlayerCard, FormChip } from './PlayerCard';
import { SlateDateContext } from './player-card-context';
import { PfTable, PosBadge, SortTh, Tag } from './pf-ui';
import { Flags, B2bBadge, restMark } from './flags';
import { TeamLink } from './links';
import { oppClass } from './MoneyPuck';
import { Rink } from './Rink';
import { MatchupProfile } from './MatchupProfile';
import { MatchupFilter } from './MatchupFilter';
import { NEW_RULE, alignSide, filterMatchups, filterStats, filterTabs } from '@/lib/nhl-data/defense-filter';
import { defenseCardFromTabs } from '@/lib/nhl-data/propfinder-csv';

const POS = ['LW', 'C', 'RW', 'D'];
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');
const signed = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}%`);
const num = (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d));

function EdgeChip({ v }) {
  if (v == null) return <span className="nhlx-edge">—</span>;
  const cls = v >= 10 ? 'is-soft' : v <= -10 ? 'is-tough' : '';
  return <span className={`nhlx-edge ${cls}`}>{signed(v)}</span>;
}

/** A game head's team by the schedule (`restMark`), off its side even when the filter hides it. */
const restOf = (g, team) => { const s = (g.allSides || g.sides)?.find((x) => x.team === team); return restMark(team, s?.b2b, s?.oppB2b); };

/** What `side.opp` allows to each position when it plays at `defVenue`. */
function MpLine({ mp, opp, venue }) {
  if (!mp?.situations?.['5on5']?.[opp]) return null;
  const ven = venue === 'A' ? 'H' : 'A';
  const v = mp.byVenue?.['5on5']?.[ven]?.[opp];
  const t = v || mp.situations['5on5'][opp];
  const r = v ? (mp.venueRanks?.['5on5']?.[ven]?.[opp] || {}) : (mp.ranks?.['5on5']?.[opp] || {});
  const n = v ? Object.keys(mp.byVenue['5on5'][ven]).length : Object.keys(mp.situations['5on5']).length;
  const cell = (k, label, d) => <span className={`nhlx-mp-pill ${oppClass(r[k], n)}`}>{label} <b>{num(t[k], d)}</b>{r[k] ? <i>#{r[k]}</i> : null}</span>;
  return (
    <div className="nhlx-mp-line">
      <small>5-on-5 {v ? (ven === 'H' ? 'at home' : 'away') : 'season'} · MoneyPuck{v ? '' : ' (no venue split yet)'} · {t.gp} GP</small>
      <div>{cell('xga60', 'xGA/60', 2)}{cell('sa60', 'SA/60', 1)}{cell('hdsa60', 'HD agst/60', 1)}{cell('cfPct', 'CF%', 1)}</div>
    </div>
  );
}

/** The slots a team's first goals allowed came from, most first: "LW1 ×3, LW2 ×1". */
export function slotBreakdown(bySlot) {
  return Object.entries(bySlot || {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ×${n}`).join(', ');
}

/** First goals given up to one position: "4/12" with the line slots behind it, ranked like the other columns. */
function FirstGoalCell({ fg, pos, opp, venue, teamCount }) {
  if (!fg?.games) return <td>—</td>;
  const slots = slotBreakdown(fg.bySlot);
  const title = `${opp} gave up the first goal to ${pos === 'All' ? 'anyone' : pos} in ${fg.allowed} of ${fg.games} games at ${venue} with a first goal on record (${Math.round(fg.share * 100)}%${fg.league != null ? `, league ${Math.round(fg.league * 100)}%` : ''})${slots ? ` · by line: ${slots}` : ''}${fg.rank ? ` · rank ${fg.rank} of ${fg.teamCount}` : ''}`;
  return (
    <td className={rankClass(fg.rank, fg.teamCount || teamCount)} title={title}>
      {fg.allowed}/{fg.games}{fg.rank ? <i>#{fg.rank}</i> : null}{slots ? <small className="nhlx-fg-slots">{slots}</small> : null}
    </td>
  );
}

/**
 * The defense card under a rink (in "Defense tables and all skaters"): what `side.opp` allows per
 * game to each position on PropFinder's table, the one above the rink, on the tab the rink is on
 * (`pfKey`; else the metric's, L10 under Shots and L15 under Goals) with PropFinder's ranks, the L10 column off its L10 tab; the
 * first goals given up at tonight's venue stay the stored games' (PropFinder has none). The stored
 * venue table stands in, named, for a team without a PropFinder table.
 */
function DefenseCard({ side, teamCount, mp, pfKey = null, metric = 'sog' }) {
  const defVenue = side.venue === 'A' ? 'home' : 'away';
  const card = defenseCardFromTabs(side.propfinder?.tabs, pfKey, metric);
  const n = card?.tab?.count || teamCount;
  const fg = side.defense.All?.firstGoal;
  const fgText = fg?.games ? ` · first goal given up in ${fg.allowed} of ${fg.games} games at ${defVenue} (${slotBreakdown(fg.bySlot) || 'no line on record'})` : '';
  return (
    <div className="nhlx-defcard">
      <div className="nhlx-defcard-head">
        <TeamLogo abbr={side.opp} size={28} />
        <div>
          <b>{side.opp} defense{card ? '' : ` at ${defVenue}`}</b>
          <small>{card ? `Allowed per game to each position over ${card.text} · PropFinder’s table above the rink, the tab the rink is on · rank 1 = most permissive of ${n}` : `Allowed per game to each position · the stored box scores at ${defVenue} (no PropFinder table for ${side.opp}) · rank 1 = most permissive of ${teamCount}`}</small>
        </div>
      </div>
      <table className="nhlx-deftable">
        <thead>
          <tr><th>Pos</th><th>SOG</th><th>Goals</th><th>Chances</th><th title={card ? (card.l10 ? 'PropFinder’s L10 tab' : 'No L10 tab for this team') : 'The stored last 10 games'}>L10 SOG</th><th title="First goals of the game given up to this position at this venue, out of the games whose first goal is on record; the line slots they came from (the stored games)">1st goal</th></tr>
        </thead>
        <tbody>
          {POS.map((pos) => {
            const d = side.defense[pos];
            const b = card ? card.rows[pos].band : null;
            const s = card ? b?.season : d?.season;
            const r = (card ? b?.rank : d?.rank) || {};
            const cnt = card ? n : d?.teamCount || teamCount;
            const l10 = card ? card.rows[pos].l10?.season : d?.l10;
            const rl10 = (card ? card.rows[pos].l10?.rank : d?.l10Rank) || {};
            const nl10 = card ? card.l10?.count || n : teamCount;
            return (
              <tr key={pos}>
                <td><b>{pos}</b>{!card && d?.source === 'propfinder' ? <i title={`PropFinder ${d.seasonLabel}`}> PF</i> : null}</td>
                <td className={rankClass(r.sog, cnt)}>{s?.gp ? `${num(s.sog)} ` : '—'}{r.sog ? <i>#{r.sog}</i> : null}</td>
                <td className={rankClass(r.g, cnt)}>{s?.gp && s.g != null ? `${num(s.g, 2)} ` : '—'}{r.g ? <i>#{r.g}</i> : null}</td>
                <td className={rankClass(r.iscf, cnt)}>{s?.gp && s.iscf != null ? `${num(s.iscf)} ` : '—'}{r.iscf ? <i>#{r.iscf}</i> : null}</td>
                <td className={rankClass(rl10.sog, nl10)}>{l10?.gp ? `${num(l10.sog)} ` : '—'}{rl10.sog ? <i>#{rl10.sog}</i> : null}</td>
                <FirstGoalCell fg={d?.firstGoal} pos={pos} opp={side.opp} venue={defVenue} teamCount={teamCount} />
              </tr>
            );
          })}
        </tbody>
      </table>
      <small className="nhlx-auto-meta">
        {card ? `${card.tab.rows?.All?.gp ?? 0} GP on PropFinder’s ${card.tab.label} tab${card.tab.source === 'stored' ? ' (rolled from the stored box scores, as PropFinder counts it)' : ''}` : `${side.defense.All?.season?.gp || 0} games at ${defVenue} this season`}{fgText}
        {!card && POS.some((p) => side.defense[p]?.source === 'propfinder') ? ` · positions marked PF use PropFinder's ${POS.map((p) => side.defense[p]?.seasonLabel).find(Boolean)} table until 10 games are stored` : ''}
      </small>
      <MpLine mp={mp} opp={side.opp} venue={side.venue} />
    </div>
  );
}

function SkaterRows({ skaters, showTeam, teamCount, sort, card = null }) {
  const open = usePlayerCard();
  const sorted = sort === 'shotScore' ? skaters : [...skaters].sort((a, b) => ((b[sort] ?? -Infinity) - (a[sort] ?? -Infinity)));
  // Opp S/G: PropFinder's table on the tab the rink is on (the defense card beside the table reads the same cell), else the slate's edge read.
  const oppOf = (p) => { const b = card?.rows?.[p.pos]?.band; return b ? { allowed: b.season.sog, rank: b.rank.sog, n: card.tab.count || teamCount } : p.vs?.sog ? { allowed: p.vs.sog.allowed, rank: p.vs.sog.rank, n: teamCount } : null; };
  return sorted.map((p) => (
    <tr key={`${p.team}-${p.name}`} className={`${p.inLineup ? '' : 'is-muted'}${p.id ? ' is-click' : ''}`} onClick={() => p.id && open({ id: p.id, opp: p.opp, venue: p.venue, pos: p.pos, line: p.line })}>
      <td className="is-left">
        <div className="nhlx-pft-player">
          <Headshot id={p.id} size={30} />
          <b>{p.name}</b>
          <PosBadge pos={p.pos} />
          {p.line ? <Tag>L{p.line}</Tag> : !p.inLineup ? <Tag>no lineup</Tag> : null}
          {p.carried ? <Tag>carried</Tag> : null}
          <FormChip tag={p.form?.shots} kind="shots" small hideNeutral />
          <FormChip tag={p.form?.goals} kind="goals" small hideNeutral />
          {showTeam ? <small className="nhlx-pft-sub">{p.team} {p.venue === 'H' ? 'vs' : '@'} {p.opp}</small> : null}
        </div>
      </td>
      <td>{p.gp || 0}</td>
      <td>{p.toi != null ? num(p.toi, 2) : '—'}</td>
      <td className={sort === 'g' ? 'is-sorted' : ''}>{num(p.g, 2)}</td>
      <td className={sort === 'sog' ? 'is-sorted' : ''}><b>{num(p.sog, 2)}</b></td>
      <td>{p.l5Sog != null ? num(p.l5Sog, 2) : '—'}<Flags c={p} stat="sog" /></td>
      <td>{p.iscf != null ? num(p.iscf, 2) : '—'}</td>
      {(() => { const o = oppOf(p); return <td className={rankClass(o?.rank, o?.n || teamCount)}>{o ? num(o.allowed, 2) : '—'}{o?.rank ? <span className="nhlx-rank">#{o.rank}</span> : null}</td>; })()}
      <td><EdgeChip v={p.shotEdge} /></td>
      <td><EdgeChip v={p.goalEdge} /></td>
      <td className={sort === 'projSog' ? 'is-sorted' : ''}><b>{num(p.projSog, 2)}</b></td>
      <td className={sort === 'projG' ? 'is-sorted' : ''}><b>{num(p.projG, 2)}</b></td>
      <td>{p.hit?.s3 != null ? `${Math.round(p.hit.s3 * 100)}%` : '—'}</td>
      <td><FormChip tag={p.form?.goals} kind="goals" small /><Flags c={p} stat="g" /></td>
    </tr>
  ));
}

/**
 * The game-total read and the two defense verdicts under a game head. With the matchup profile
 * above them they fold away (the profile is the digest; these are the numbers it was read
 * from); without it they stand open as before.
 */
function GameNumbers({ folded, children }) {
  if (!folded) return children;
  return (
    <details className="nhlx-mu-numbers">
      <summary>The numbers behind the reads</summary>
      {children}
    </details>
  );
}

/** Finished game: every skater's pre-game position, box line, and the defense bucket it fed. */
function PositionLog({ game }) {
  const open = usePlayerCard();
  const [team, setTeam] = useState(game.away);
  const rows = game.log.skaters.filter((s) => s.team === team);
  const lineup = rows.filter((s) => s.posSource !== 'box').length;
  return (
    <details className="nhlx-db-details nhlx-poslog">
      <summary>Position log · final {game.away} {game.log.score.away} – {game.home} {game.log.score.home}</summary>
      <p className="nhlx-auto-meta">
        Each row is one skater in this game at the position and line slot the latest lineup read gives him (LW1 … RW4, D1 … D3; a read after the game still corrects it); his shots and goals count against the opponent’s
        <b> {rows[0]?.bucket.venue === 'H' ? 'home' : 'away'}</b> defense for that position, and are logged per line. {lineup}/{rows.length} positions came from the lineup{lineup < rows.length ? `, ${rows.length - lineup} from the box-score roster code (no line)` : ''}.
      </p>
      <div className="nhlx-tabs" role="tablist">
        {[game.away, game.home].map((t) => (
          <button key={t} type="button" role="tab" aria-selected={team === t} className={`nhlx-tab${team === t ? ' is-active' : ''}`} onClick={() => setTeam(t)}>{t} skaters</button>
        ))}
      </div>
      <div className="nhlx-db-table-wrap">
        <table className="nhlx-db-table nhlx-mu-table">
          <thead>
            <tr><th>Player</th><th title="Line slot from the lineup read for the game: forward line 1–4, defense pair 1–3">Line</th><th title="Position from the lineup read for the game">Pos</th><th title="Position code in the NHL box score">Box</th><th>Source</th><th>TOI</th><th>G</th><th>A</th><th>SOG</th><th>iCF</th><th>iSCF</th><th>Counts against</th></tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={`${s.team}-${s.id}`} className={s.id ? 'is-click' : ''} onClick={() => s.id && open({ id: s.id, opp: s.opp, venue: s.venue, pos: s.pos, line: s.line })}>
                <td><div className="nhlx-db-player"><Headshot id={s.id} size={26} /><span><b>{s.name}</b></span></div></td>
                <td>{s.slot ? <span className="nhlx-chip">{s.slot}</span> : <span className="nhlx-auto-meta">—</span>}</td>
                <td><b>{s.pos}</b></td>
                <td className={s.boxPos !== s.pos ? 'is-diff' : ''}>{s.boxPos}</td>
                <td><span className={`nhlx-chip ${s.posSource === 'box' ? '' : 'nhlx-chip-blue'}`}>{s.posSource === 'box' ? 'box score' : 'lineup'}</span></td>
                <td>{num(s.toi)}</td><td>{s.g}</td><td>{s.a}</td><td><b>{s.sog}</b></td><td>{s.icf}</td><td>{s.iscf}</td>
                <td className="nhlx-auto-meta">{s.bucket.team} {s.bucket.venue === 'H' ? 'home' : 'away'} vs {s.bucket.pos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function SkaterTable({ skaters, showTeam = false, teamCount, card = null }) {
  // Default order is the slate's shot score (volume × matchup); a column header re-sorts.
  const [sort, setSort] = useState('shotScore');
  const th = (k, label, title) => <SortTh k={k} label={label} sort={sort} onSort={(c) => setSort(sort === c ? 'shotScore' : c)} title={title} />;
  return (
    <PfTable className="nhlx-mu-skaters">
      <thead>
        <tr>
          <th className="is-left">Player</th>
          {th('gp', 'GP', 'Games stored at this venue (all games when fewer than 5)')}
          {th('toi', 'TOI/G')}
          {th('g', 'Goals/G')}
          {th('sog', 'S/G')}
          {th('l5Sog', 'L5 S/G', 'Shots per game over the last 5')}
          {th('iscf', 'iSCF/G', 'Scoring chances per game')}
          <th title={card ? `Shots the opponent allows per game to this position over ${card.text} on PropFinder’s table, the tab the rink is on (rank 1 = most)` : 'Shots the opponent allows per game to this position at this venue, from the stored games (rank 1 = most)'}>Opp S/G</th>
          <th title="Opponent's shots allowed to this position vs the league average on PropFinder's season table (the stored games at this venue for a team without one)">Shot edge</th>
          <th title="Opponent's goals allowed to this position vs the league average on PropFinder's season table (the stored games at this venue for a team without one)">Goal edge</th>
          {th('projSog', 'Proj S', "Player's S/G × opponent's shot ratio (PropFinder's season table)")}
          {th('projG', 'Proj G', "Player's G/G × opponent's goal ratio (PropFinder's season table)")}
          <th title="How often the player had 3+ shots over the window">3+</th>
          <th title="Goal form over the last 5 games">Goals</th>
        </tr>
      </thead>
      <tbody><SkaterRows skaters={skaters} showTeam={showTeam} teamCount={teamCount} sort={sort} card={card} /></tbody>
    </PfTable>
  );
}

export default function MatchupsPanel() {
  const [date, setDate] = useState('');
  const [slate, setSlate] = useState(null);
  const [err, setErr] = useState('');
  const [savedAt, setSavedAt] = useState(null);   // the board shown is this browser's saved copy, from then
  const [read] = useState(() => boardLoader('nhl-slate'));
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState('');
  const [minGp, setMinGp] = useState(5);
  // One game from the dropdown at the top, or '' for the whole slate (reset on every date change).
  const [gameId, setGameId] = useState('');
  // What tints every rink on the slate: the shots or the goals the opponent allows (one switch, all rinks follow).
  const [metric, setMetric] = useState('sog');
  // The PropFinder tab each rink is on (game | team → tab key; null = the tab it opens on), so the defense card and skater table under it read the same tab.
  const [pfKeys, setPfKeys] = useState({});
  // Shots opens every table on its last 10 games, Goals on its last 15 (defaultDefenseTab): a switch drops the tabs pressed before.
  const pickMetric = (k) => { setMetric(k); setPfKeys({}); };
  // The filter on what the opponents allow (defense-filter.js): a game stays while a defense in it matches it, with only
  // the rink facing that defense. Only while it is in use (Vincent, 2026-12-29) does every rink, its head, its table and
  // the cards under it stand on its window, and on Shots or Goals when that is its stat; Clear puts the page's own back.
  const [rule, setRule] = useState(NEW_RULE);
  const pickRule = (next) => {
    setRule(next);
    if (next.tab !== rule.tab) setPfKeys({});
    if (next.stat !== rule.stat && ['sog', 'g', ''].includes(next.stat)) pickMetric(next.stat || 'sog');
  };

  // Every slate load and every "Refresh lines" takes a number; only the newest one writes. The date field stays
  // live while a load runs (typing a day fires a change per digit), so an earlier, slower answer must not land
  // over a later pick, and a refresh's poll stops once another date (or another refresh) was asked for.
  const seq = useRef(0);
  const load = useCallback((d) => {
    const n = ++seq.current;
    const show = (j, at) => { if (n !== seq.current) return; setSlate(j); setSavedAt(at); setDate(j.date); setErr(''); setGameId(''); };
    return read(`/api/nhl/data/slate${d ? `?date=${d}` : ''}`, { first: !d, onSaved: show })
      .then((j) => show(j, null))
      .catch((e) => { if (n === seq.current) setErr(`Couldn’t load the slate: ${e.message}`); })
      .finally(() => { if (n === seq.current) setBusy(false); });
  }, [read]);
  useEffect(() => { load(''); }, [load]);
  // Picking another date from the controls (a refresh's message belongs to the date it was pressed on).
  const pickDate = (d) => { setBusy(true); setErr(''); setLineMsg(''); load(d); };

  // The newest GameDayTweets page delivery on the slate (every side's snapshot carries when its
  // team's page was fetched), so the header can say how fresh the beat writers' lines are.
  const deliveredAt = (s) => (s?.games || []).flatMap((g) => g.sides.map((x) => x.sourceMeta?.gdtFetchedAt || null)).filter(Boolean).sort().pop() || null;
  const etTime = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

  // Pull the beat writers' lines (GameDayTweets) and NHL.com's lineups for this date right now.
  // The server reads NHL.com itself; the GameDayTweets pages come from a GitHub run it starts
  // (the site is refused there), so after the refresh the slate is polled until they land.
  const [lineMsg, setLineMsg] = useState('');
  // A fingerprint of what a refresh changes on the slate: the run, each side's capture and
  // the beat writers' delivery. Polled when the request outlives the gateway.
  const slateMark = (s) => JSON.stringify([s?.modelRun?.createdAt || null, ...(s?.games || []).flatMap((g) => g.sides.map((x) => [x.sourceMeta?.capturedAt || null, x.sourceMeta?.gdtFetchedAt || null]))]);
  const refreshLines = async () => {
    const my = ++seq.current;
    const left = () => seq.current !== my;
    setBusy(true);
    setLineMsg('Reading GameDayTweets and NHL.com lineups…');
    const markBefore = slateMark(slate);
    // Watch the slate until a capture, a delivery or a run changes it (up to six minutes).
    const waitForChange = async (intro) => {
      if (left()) return;
      setLineMsg(`${intro} Waiting for the slate to change…`);
      setBusy(false);
      for (let i = 0; i < 18; i++) {
        await new Promise((ok) => setTimeout(ok, 20000));
        if (left()) return;
        const fresh = await fetch(`/api/nhl/data/slate?date=${date}`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        if (left()) return;
        if (fresh && slateMark(fresh) !== markBefore) {
          setSlate(fresh); setSavedAt(null);
          const run = fresh.modelRun?.createdAt && fresh.modelRun.createdAt !== slate?.modelRun?.createdAt ? ` · model run saved ${etTime(fresh.modelRun.createdAt)} ET (${fresh.modelRun.players} players)` : '';
          const gdt = deliveredAt(fresh);
          setLineMsg(`Lines updated at ${etTime(new Date().toISOString())} ET${gdt ? ` · beat writers' pages delivered ${etTime(gdt)} ET` : ''}${run}. Each rink says when its source last changed.`);
          return;
        }
      }
      setLineMsg('No change on the slate in six minutes. Reload the page; if the rinks still show the old time, check the "NHL lineups (pre-game)" run on GitHub.');
    };
    try {
      // The server answers at once and reads in the background (NHL.com, the re-stamp, the model run
      // can outlive the gateway's 100-second limit); the GitHub run for the GameDayTweets pages is
      // started first. A non-JSON reply (the gateway's own page, or the host restarting for a deploy)
      // means the same thing: still working.
      const res = await fetch(`/api/nhl/data/refresh?only=lineups&date=${date}&dispatch=1&background=1`, { method: 'POST' });
      const text = await res.text();
      let j = null;
      try { j = JSON.parse(text); } catch { j = null; }
      if (!j) { await waitForChange(`The server did not answer in time (${res.status}); the read continues there.`); return; }
      if (!res.ok || !j.ok) throw new Error(j.error || j.reason || `${res.status}`);
      const d = j.result?.dispatch;
      const dispatch = d?.ok
        ? ' GameDayTweets pages requested from GitHub: they land in about a minute, and the run keeps reading every 15 minutes from an hour before each puck drop until the lineups are in.'
        : d?.skipped ? ` GitHub run not started: ${d.skipped}.` : d?.error ? ` GitHub run not started: ${d.error}.` : '';
      await waitForChange(`Reading NHL.com's lineups and running the model on the server.${dispatch}`);
    } catch (e) {
      if (!left()) setLineMsg(`Couldn’t update the lines: ${e.message}`);
    } finally {
      // A refresh left behind does not release the controls under the newer load.
      if (!left()) setBusy(false);
    }
  };

  const shift = (n) => {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    pickDate(d.toISOString().slice(0, 10));
  };

  const found = useMemo(() => filterMatchups(slate?.games, rule), [slate, rule]);
  const tabs = useMemo(() => filterTabs(slate?.games), [slate]);
  const stats = useMemo(() => filterStats(slate?.games), [slate]);
  // The tab a rink is on: the one pressed on it, else the filter's window while it has one, else the metric's own.
  const pfKeyOf = useCallback((g, s) => pfKeys[`${g.id}|${s.team}`] ?? (rule.tab || null), [pfKeys, rule.tab]);
  const filtered = useMemo(() => {
    const aligned = (g) => (rule.tab ? g.sides.map((s) => alignSide(s, pfKeyOf(g, s))) : g.sides);
    if (!slate) return [];
    return found.games.filter((g) => !gameId || String(g.id) === gameId).map((g) => [g, aligned(g)]).map(([g, sides]) => ({
      ...g,
      // The rinks show every skater and dim the rest; the tables filter.
      rinkSides: sides,
      sides: sides.map((s) => ({ ...s, skaters: s.skaters.filter((p) => (!pos || p.pos === pos) && (p.gp || 0) >= minGp) })),
    }));
  }, [slate, found, pos, minGp, gameId, rule.tab, pfKeyOf]);
  const [jump, setJump] = useState(null);
  const jumpTo = (h) => { setGameId(''); setJump({ id: h.gameId }); }; // a new object each press, so the same game scrolls again
  useEffect(() => {
    if (jump) document.getElementById(`game-${jump.id}`)?.scrollIntoView({ block: 'start' });
  }, [jump]);

  const rinksOf = (g) => (
    <div className="nhlx-rink-pair">
      {g.rinkSides.map((s) => <Rink key={s.team} side={s} teamCount={slate.teamCount} posFilter={pos} minGp={minGp} log={g.log} modelRun={slate.modelRun} startTimeUTC={g.startTimeUTC || null} metric={metric} onMetric={pickMetric} windowKey={rule.tab ? pfKeyOf(g, s) : null} pfKey={pfKeyOf(g, s)} onPfKey={(k) => setPfKeys((m) => ({ ...m, [`${g.id}|${s.team}`]: k }))} />)}
    </div>
  );

  const pretty = date ? new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';

  return (
    <SlateDateContext.Provider value={date}>
    <div className="nhlx-mu">
      <div className="nhlx-today-head">
        <div>
          <div className="nhlx-today-date">{pretty || 'Loading…'}</div>
          <div className="nhlx-auto-sub"><SavedNote at={savedAt} failed={!!err} />
            {slate ? `${slate.games.length} game${slate.games.length === 1 ? '' : 's'} · defense tables from ${slate.gamesStored} stored games · positions from the latest lineup read (re-read after the game)${deliveredAt(slate) ? ` · beat writers' pages delivered ${etTime(deliveredAt(slate))} ET` : ' · no GameDayTweets delivery yet today'}` : ''}
          </div>
        </div>
        <div className="nhlx-auto-actions">
          <select className="nhlx-input nhlx-input-sm nhlx-mu-gamepick" value={gameId} onChange={(e) => { setGameId(e.target.value); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-label="Game" disabled={!slate?.games?.length}>
            <option value="">All games{slate?.games?.length ? ` (${slate.games.length})` : ''}</option>
            {(slate?.games || []).map((g) => (
              <option key={g.id} value={String(g.id)}>{g.away} @ {g.home}{g.log?.score ? ` · final ${g.log.score.away}–${g.log.score.home}` : g.startTimeUTC ? ` · ${fmtTime(g.startTimeUTC)}` : ''}</option>
            ))}
          </select>
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(-1)} aria-label="Previous day">‹</button>
          <input type="date" className="nhlx-input nhlx-input-sm" value={date} onChange={(e) => e.target.value && pickDate(e.target.value)} aria-label="Slate date" />
          <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm nhlx-btn-icon" disabled={busy || !date} onClick={() => shift(1)} aria-label="Next day">›</button>
          <select className="nhlx-input nhlx-input-sm" value={pos} onChange={(e) => setPos(e.target.value)} aria-label="Position">
            <option value="">All positions</option>
            {POS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select className="nhlx-input nhlx-input-sm" value={minGp} onChange={(e) => setMinGp(Number(e.target.value))} aria-label="Minimum games">
            {[1, 5, 10].map((n) => <option key={n} value={n}>{n}+ GP</option>)}
          </select>
          <button type="button" className="nhlx-btn nhlx-btn-sm" disabled={busy || !date} onClick={refreshLines} title="Read the beat writers' lines on GameDayTweets and NHL.com's projected lineups for this date now">Refresh lines</button>
        </div>
      </div>
      {lineMsg && <p className="nhlx-auto-msg" role="status">{lineMsg}</p>}

      {err && <div className="nhlx-alert">⚠ {err}</div>}
      {!slate && !err && <div className="nhlx-empty">Loading tonight’s matchups…</div>}
      {slate && !slate.games.length && <div className="nhlx-empty">No games on this date.</div>}
      {slate && slate.games.length > 0 ? <MatchupFilter rule={rule} onRule={pickRule} tabs={tabs} stats={stats} result={found} onJump={jumpTo} /> : null}
      {slate && slate.games.length > 0 && !filtered.length && (!found.active || (gameId && found.games.length > 0)) && <div className="nhlx-empty">{found.active ? 'The game picked above does not match the filter. Set it to All games to see the ones that do.' : 'That game is no longer on this slate.'}</div>}

      {slate && slate.games.length > 0 && (
        <>
          {filtered.map((g, i) => (
            <article key={g.id} className={`nhlx-mu-game${i === 0 ? ' is-first' : ''}`} id={`game-${g.id}`}>
              <div className="nhlx-mu-game-head">
                <TeamLink abbr={g.away} logo={34} />
                <b><TeamLink abbr={g.away} {...restOf(g, g.away)}>{g.away}</TeamLink>{' '}<B2bBadge team={g.away} b2b={(g.allSides || g.sides)?.find((x) => x.team === g.away)?.b2b} venue="A" /> @ <TeamLink abbr={g.home} {...restOf(g, g.home)}>{g.home}</TeamLink>{' '}<B2bBadge team={g.home} b2b={(g.allSides || g.sides)?.find((x) => x.team === g.home)?.b2b} venue="H" /></b>
                <TeamLink abbr={g.home} logo={34} />
                <small>
                  {g.log?.score
                    ? <>Final · <b className="nhlx-mu-score">{g.away} {g.log.score.away} – {g.home} {g.log.score.home}</b>{g.startTimeUTC ? ` · ${fmtTime(g.startTimeUTC)}` : ''}{g.projected?.stored?.exp ? <span title={g.projected.stored.title || undefined}> · projected {g.away} {g.projected.stored.exp[g.away]?.toFixed(1)} – {g.projected.stored.exp[g.home]?.toFixed(1)} {g.home} before puck drop</span> : null}</>
                    : <>{fmtTime(g.startTimeUTC)}{g.projected?.exp ? <span title={g.projected.title || undefined}> · projected {g.away} {g.projected.exp[g.away]?.toFixed(1)} – {g.projected.exp[g.home]?.toFixed(1)} {g.home}</span> : null}</>}
                </small>
              </div>
              {/* Filtered: the matching defense's PropFinder table and the rink come first (Vincent, 2026-12-29), the profile after. */}
              {found.active ? rinksOf(g) : null}
              {g.profile ? <MatchupProfile profile={g.profile} projected={g.projected} final={g.log?.score || null} /> : null}
              {(g.total || (g.verdicts && Object.values(g.verdicts).some(Boolean))) && (
              <GameNumbers folded={!!g.profile}>
              {g.total && (
                <div className="nhlx-mu-verdict nhlx-mu-total">
                  <div className="nhlx-mu-verdict-head">
                    <b>Game total</b>
                    <span className={`nhlx-edge ${g.total.tier === 'high' ? 'is-soft' : g.total.tier === 'low' ? 'is-tough' : ''}`}>{g.total.headline}</span>
                    {g.log?.score ? <small>actual {g.log.score.away + g.log.score.home}</small> : null}
                  </div>
                  <ul>
                    {g.total.lines.map((l) => <li key={l.key} className={l.tone || undefined}>{l.text}</li>)}
                  </ul>
                  {g.total.h2h?.games?.length ? <small className="nhlx-auto-meta">Meetings: {g.total.h2h.games.map((m) => `${m.score} (${m.total})`).join(' · ')}. Expected goals and pace © MoneyPuck.com.</small> : <small className="nhlx-auto-meta">Expected goals and pace © MoneyPuck.com.</small>}
                </div>
              )}
              {g.verdicts && Object.values(g.verdicts).some(Boolean) && (
                <div className="nhlx-mu-verdicts">
                  {/* Above each rink: the read on the defense its skaters face (the away rink carries the home team's). */}
                  {g.sides.map((s) => {
                    const v = g.verdicts[s.opp];
                    return (
                      <div key={s.team} className="nhlx-mu-verdict">
                        <div className="nhlx-mu-verdict-head">
                          <TeamLink abbr={s.opp} logo={22} {...restMark(s.opp, s.oppB2b, s.b2b)}><b>{s.opp}</b></TeamLink>
                          {v ? <span className={`nhlx-edge ${v.tier === 'leaky' ? 'is-soft' : v.tier === 'tight' ? 'is-tough' : ''}`}>{v.headline}</span> : <small>No read yet</small>}
                        </div>
                        {v && (
                          <ul>
                            {v.lines.map((l) => <li key={l.key} className={l.tone || undefined}>{l.text}</li>)}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              </GameNumbers>
              )}
              {found.active ? null : rinksOf(g)}
              {g.log && <PositionLog game={g} />}
              <details className="nhlx-db-details nhlx-mu-details">
                <summary>Defense tables and all skaters</summary>
                {g.sides.map((s) => (
                  <div key={s.team} className="nhlx-mu-side">
                    <div className="nhlx-mu-side-head">
                      <TeamLink abbr={s.team} logo={22} {...restMark(s.team, s.b2b, s.oppB2b)}><b>{s.team} skaters</b></TeamLink>
                      <small>{s.venue === 'H' ? 'home' : 'away'} · positions from {{ lineup: 'the NHL.com projected lineup', gamedaytweets: 'the beat writers’ lines', propfinder: 'PropFinder’s depth chart' }[s.source] || 'the roster (no lineup yet)'}</small>
                    </div>
                    <div className="nhlx-mu-grid">
                      <DefenseCard side={s} teamCount={slate.teamCount} mp={slate.moneypuck} pfKey={pfKeyOf(g, s)} metric={metric} />
                      {s.skaters.length ? <SkaterTable skaters={s.skaters} teamCount={slate.teamCount} card={defenseCardFromTabs(s.propfinder?.tabs, pfKeyOf(g, s), metric)} /> : <p className="nhlx-auto-meta">No skaters match the filter.</p>}
                    </div>
                  </div>
                ))}
              </details>
            </article>
          ))}
        </>
      )}
    </div>
    </SlateDateContext.Provider>
  );
}
