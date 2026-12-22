'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import SiteHeader from './SiteHeader';
import SignOutButton from './SignOutButton';
import ThemeToggle from './ThemeToggle';
import SportNav from '@/components/site/SportNav';
import { fmtOdds } from '@/lib/nfl/odds';

// The price-gap page (lib/nhl-data/price-gap.js; Vincent, 2026-12-22), read on a phone first: the verdict in a line, tonight's
// gaps, the record, whether the patterns add anything, the data's health. A figure too small to read says so, a failed load
// is never drawn as no gaps, and nothing here says what to stake.

const pct = (v, d = 0) => (v == null ? null : `${(v * 100).toFixed(d)}%`);
const signed = (v, d = 1) => (v == null ? null : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(d)}%`);
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) : '');
const stamp = (iso) => (iso ? `${new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} ET` : '');
const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MARKET = { sog: 'Shots', goal: 'Anytime goal', saves: 'Saves' };
const SHOWN = 10;

export function betText(r) {
  if (r.market === 'goal') return r.side === 'under' ? 'No goal' : 'To score';
  return `${r.side === 'under' ? 'Under' : 'Over'} ${r.line} ${r.market === 'saves' ? 'saves' : 'shots'}`;
}

/** The verdict in plain words: { head, sub }. "Promising" is about the price; the return stands beside it. */
export function verdictText(v, record) {
  if (!v) return { head: '', sub: '' };
  const ret = record?.ret != null ? `The actual return on them so far is ${signed(record.ret)} a unit.` : 'Too few are settled to show a return.';
  const ci = v.ci ? ` (95% range ${signed(v.ci[0])} to ${signed(v.ci[1])})` : '';
  if (v.state === 'locked') return { head: `Not enough yet: ${v.flags} of ${v.needFlags} gaps, ${v.nights} of ${v.needNights} nights.`, sub: 'A gap counts once it has a closing price to be held against.' };
  if (v.state === 'promising') return { head: 'Promising on price: the gaps beat the closing price.', sub: `Average value at the close ${signed(v.closeEv)}${ci}, and ${pct(v.held)} were still there at the next look. ${ret}` };
  if (v.state === 'none') return { head: 'No edge: the gaps do not beat the closing price.', sub: `Average value at the close ${signed(v.closeEv)}${ci}. ${ret}` };
  return { head: 'Not proven yet.', sub: `Average value at the close ${signed(v.closeEv)}${ci}${v.held != null ? `, and ${pct(v.held)} were still there at the next look` : ''}. ${ret}` };
}

export function patternText(v) {
  if (!v) return '';
  if (v.state === 'locked') return `Not enough yet: ${v.rows} of ${v.needRows} settled lines, ${v.nights} of ${v.needNights} nights.`;
  return v.state === 'adds' ? 'Yes: they add something the price does not already have.' : 'No: once the price is known, they add nothing we can measure.';
}

function Still({ r }) {
  if (!r.looked) return <span>no later look yet</span>;
  if (r.now == null) return <span className="is-gone">no longer listed</span>;
  return r.still ? <span className="is-there">still there{r.now !== r.price ? `, now ${fmtOdds(r.now)}` : ''}</span> : <span className="is-gone">gone, now {fmtOdds(r.now)}</span>;
}

function Gap({ r }) {
  const two = r.kind === 'two';
  return (
    <li className="ir-gap">
      <div className="ir-gap-main">
        <b className="ir-gap-who">{r.player}</b>
        <span className="ir-gap-game">{r.team} v {r.opp} · {time(r.start)}</span>
      </div>
      <div className="ir-gap-bet">
        <span>{betText(r)}</span>
        <span><b>{r.book} {fmtOdds(r.price)}</b>{two ? <> · fair {fmtOdds(r.fairPrice)}</> : null}</span>
      </div>
      <div className="ir-gap-val">
        {two ? <><b>{signed(r.ev)}</b><small>value</small></> : <><b>{signed(r.over, 0)}</b><small>over median</small></>}
      </div>
      <p className="ir-gap-notes">
        {two ? null : <span>price outlier, fair chance unknown</span>}
        <span>{plural(r.n, 'other book')}</span>
        <span>flagged {time(r.at)}</span>
        <Still r={r} />
        <span>{r.pattern != null ? `pattern ${pct(r.pattern)}${two ? `, fair ${pct(r.fair)}` : ''}` : r.market === 'saves' ? 'no pattern for saves' : r.patternWhy || 'no pattern read'}</span>
        {r.status ? <span>{r.status}</span> : null}
      </p>
    </li>
  );
}

const OTHERS = [
  ['watch', 'Watch', '2% to under 3% over fair.'],
  ['check', 'Check', 'More than 10% over fair: probably a stale price, or news the other books already have.'],
  ['outlier', 'One-sided goal prices', 'Pays at least 10% more than the other books’ median price. Too few books price both sides, so the fair chance is unknown.'],
];

// The list's market and order (Vincent, 2026-12-22). Every market stays one tap away; `default` is the server's own order.
const VIEWS = [['all', 'All'], ['sog', 'Shots'], ['goal', 'Goals'], ['saves', 'Saves']];
const SORTS = [['default', 'FanDuel first'], ['value', 'Best value'], ['start', 'Start time'], ['books', 'Most books'], ['price', 'Longest price'], ['new', 'Newest'], ['player', 'Player A–Z']];
const byValue = (a, b) => (b.ev ?? b.over ?? 0) - (a.ev ?? a.over ?? 0);
const ORDER = {
  value: byValue,
  start: (a, b) => a.start.localeCompare(b.start) || byValue(a, b),
  books: (a, b) => b.n - a.n || byValue(a, b),
  price: (a, b) => (b.price > 0) - (a.price > 0) || b.price - a.price || byValue(a, b),
  new: (a, b) => b.at.localeCompare(a.at) || byValue(a, b),
  player: (a, b) => a.player.localeCompare(b.player) || byValue(a, b),
};

/** The rows of one market (`all` keeps every one) in the order asked for; the list handed in is left as it is. */
export function gapsView(rows, market = 'all', sort = 'default') {
  const kept = market === 'all' ? [...rows] : rows.filter((r) => r.market === market);
  return ORDER[sort] ? kept.sort(ORDER[sort]) : kept;
}

function Tonight({ t, health }) {
  const [more, setMore] = useState(false);
  const [market, setMarket] = useState('all');
  const [sort, setSort] = useState('default');
  const gaps = gapsView(t.gaps, market, sort); const others = gapsView(t.others, market, sort);
  const hidden = Math.max(0, gaps.length - SHOWN) + others.length;
  let empty = null;
  if (!gaps.length) {
    if (t.games === 0) empty = 'No NHL games today.';
    else if (t.toStart === 0) empty = 'Every game today has started.';
    else if (!t.logged) empty = health?.error ? 'The prices could not be read today, so there is nothing to show yet.' : 'No prices read yet today.';
    else empty = t.gaps.length ? `No gaps on ${VIEWS.find(([k]) => k === market)[1].toLowerCase()} right now.` : 'No gaps right now.';
  }
  return (
    <section className="ir-gap-sec" aria-labelledby="gap-tonight">
      <h2 id="gap-tonight">Tonight’s gaps</h2>
      <p className="ir-gap-sub">One book paying 3% to 10% more than the others’ fair price.</p>
      {t.gaps.length || t.others.length ? (
        <div className="ir-gap-tools">
          <div className="nhlx-seg" role="group" aria-label="Market">
            {VIEWS.map(([k, label]) => <button key={k} type="button" className={`nhlx-seg-btn${market === k ? ' is-active' : ''}`} aria-pressed={market === k} onClick={() => setMarket(k)}>{label} {gapsView(t.gaps, k).length}</button>)}
          </div>
          <label>Sort <select className="nhlx-input nhlx-input-sm" value={sort} onChange={(e) => setSort(e.target.value)}>{SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        </div>
      ) : null}
      {empty ? <p className="ir-gap-none">{empty}</p> : <ul className="ir-gap-list">{(more ? gaps : gaps.slice(0, SHOWN)).map((r) => <Gap key={r.id} r={r} />)}</ul>}
      {hidden ? <button type="button" className="nhlx-btn nhlx-btn-ghost nhlx-btn-sm" aria-expanded={more} onClick={() => setMore((v) => !v)}>{more ? 'Show less' : `Show more (${hidden})`}</button> : null}
      {more ? OTHERS.map(([band, label, note]) => {
        const rows = others.filter((r) => r.band === band);
        return rows.length ? (
          <div key={band} className="ir-gap-other">
            <h3>{label} <small>{rows.length}</small></h3>
            <p className="ir-gap-sub">{note}</p>
            <ul className="ir-gap-list">{rows.slice(0, 25).map((r) => <Gap key={r.id} r={r} />)}</ul>
            {rows.length > 25 ? <p className="ir-gap-sub">The first 25 of {rows.length}.</p> : null}
          </div>
        ) : null;
      }) : null}
    </section>
  );
}

function Fig({ label, value, of, few }) {
  return <div className="ir-gap-fig"><dt>{label}</dt><dd>{value ?? <span className="is-few">too few</span>}{of != null ? <small>{value == null ? `${of} of ${few} needed` : `on ${of}`}</small> : null}</dd></div>;
}

const NAMES = { sog: 'Shots', goal: 'Anytime goal', saves: 'Saves', over: 'Over', under: 'Under', watch: 'Watch', gap: 'Gap', check: 'Check' };
function Group({ title, rows }) {
  if (!rows?.length) return null;
  return (
    <tbody>
      <tr className="ir-gap-grp"><th colSpan={6} scope="rowgroup">{title}</th></tr>
      {rows.map((r) => (
        <tr key={r.key}>
          <th scope="row">{NAMES[r.key] || r.key}</th><td>{r.n}</td>
          {r.few ? <td colSpan={4} className="is-few is-left">too few</td> : <><td>{pct(r.beat) ?? '—'}</td><td>{signed(r.closeEv) ?? '—'}</td><td>{signed(r.ret) ?? '—'}</td><td>{r.hit == null ? '—' : `${pct(r.hit)} / ${pct(r.needed)}`}</td></>}
        </tr>
      ))}
    </tbody>
  );
}

function Record({ rep }) {
  const r = rep.record;
  const out = [r.voids ? `${plural(r.voids, 'void')} (did not play)` : null, r.open ? `${r.open} not settled` : null].filter(Boolean).join(', ');
  return (
    <section className="ir-gap-sec" aria-labelledby="gap-record">
      <h2 id="gap-record">Track record</h2>
      <p className="ir-gap-sub">One gap a player and market, at the price first seen, since {day(rep.from)}. A flat unit each.{out ? ` ${out}.` : ''}</p>
      <dl className="ir-gap-figs">
        <Fig label="Gaps found" value={r.n} />
        <Fig label="Beat the close" value={pct(r.beat)} of={r.closed} few={rep.few} />
        <Fig label="Value at the close" value={signed(r.closeEv)} of={r.closed} few={rep.few} />
        <Fig label="Still there next look" value={pct(r.held)} of={r.looked} few={rep.few} />
        <Fig label="Return" value={signed(r.ret)} of={r.settled} few={rep.few} />
        <Fig label="Hit rate" value={r.hit == null ? null : `${pct(r.hit)}, needed ${pct(r.needed)}`} of={r.settled} few={rep.few} />
      </dl>
      {r.n ? (
        <details className="ir-gap-more">
          <summary>Details</summary>
          <p className="ir-gap-sub">The same rule for each market alone. Goals are priced both ways by a few exchanges only, so their fair price is the weakest of the three.</p>
          <ul className="ir-gap-plain">{rep.verdictByMarket.map((v) => <li key={v.key}><b>{MARKET[v.key]}</b> {verdictText(v, null).head}</li>)}</ul>
          <div className="nhlx-db-table-wrap ir-gap-scroll">
            <table className="ir-gap-table">
              <thead><tr><th scope="col">Group</th><th scope="col">Gaps</th><th scope="col">Beat close</th><th scope="col">Close value</th><th scope="col">Return</th><th scope="col">Hit / needed</th></tr></thead>
              <Group title="Market" rows={rep.groups.market} /><Group title="Value band" rows={rep.groups.band} /><Group title="Book" rows={rep.groups.book} /><Group title="Side" rows={rep.groups.side} /><Group title="Before the start" rows={rep.groups.hours} />
            </table>
          </div>
          <p className="ir-gap-sub">One-sided goal prices, kept apart: {rep.outliers.n} found{rep.outliers.ret != null ? `, return ${signed(rep.outliers.ret)} a unit on ${rep.outliers.settled}` : ', too few settled'}.</p>
        </details>
      ) : null}
    </section>
  );
}

function TestLines({ name, v }) {
  const t = v.test;
  if (!t) return <p><b>{name}</b>: {v.rows} of {v.needRows} settled lines, {v.nights} of {v.needNights} nights. No figure is shown before both are reached.</p>;
  return (
    <p>
      <b>{name}</b>: weight past the price {t.c}{t.ci ? ` (95% range ${t.ci[0]} to ${t.ci[1]})` : ''} on {t.n} lines, {t.nights} nights; 0 means the price already knows it.
      {t.later ? ` On later nights: log loss ${t.later.test.logLoss} against ${t.later.fair.logLoss} for the price alone, Brier ${t.later.test.brier} against ${t.later.fair.brier}.` : ''}
    </p>
  );
}

function Patterns({ rep }) {
  return (
    <section className="ir-gap-sec" aria-labelledby="gap-patterns">
      <h2 id="gap-patterns">Do patterns add anything?</h2>
      <p>{patternText(rep.patterns)}</p>
      <details className="ir-gap-more">
        <summary>Details</summary>
        <TestLines name="Patterns" v={rep.patterns} />
        <TestLines name="The board’s own chance" v={rep.board} />
        <p className="ir-gap-sub">Each player’s main line, with the pattern’s chance and the books’ fair chance saved at the first read. Until this passes, a pattern is only shown beside a gap: it never makes, removes or ranks one.</p>
      </details>
    </section>
  );
}

function Health({ h, rep }) {
  const why = Object.entries(rep.noClose || {}).map(([k, n]) => `${n} ${k}`).join(', ');
  const failing = h?.error && (!h.lastOk || h.errorAt > h.lastOk);
  return (
    <section className="ir-gap-sec" aria-labelledby="gap-health">
      <h2 id="gap-health">Data health</h2>
      <dl className="ir-gap-health">
        <div><dt>Last good pull</dt><dd>{h?.lastOk ? stamp(h.lastOk) : 'none today'}</dd></div>
        <div><dt>Books answering</dt><dd>{h?.lastOk ? `${Object.keys(h.books || {}).length} of ${h.asked}` : '—'}</dd></div>
        <div><dt>Unmatched players</dt><dd>{h?.lastOk ? h.unmatched.length : '—'}{h?.unmatched?.length ? <small>{h.unmatched.join(', ')}</small> : null}</dd></div>
        <div><dt>Gaps with no close</dt><dd>{rep.record.noClose}{why ? <small>{why}</small> : null}</dd></div>
        <div><dt>Last error</dt><dd className={failing ? 'is-bad' : ''}>{h?.error ? `${stamp(h.errorAt)}: ${h.error}` : 'none today'}{failing && h.backoffUntil ? <small>next try after {time(h.backoffUntil)}</small> : null}</dd></div>
      </dl>
    </section>
  );
}

export function PriceGapsView({ data }) {
  const v = verdictText(data.report.verdict, data.report.record);
  const h = data.health;
  const failing = h?.error && (!h.lastOk || h.errorAt > h.lastOk);
  return (
    <>
      <div className="ir-gap-verdict"><p>{v.head}</p><p className="ir-gap-sub">{v.sub}</p></div>
      {failing ? <div className="nhlx-alert" role="alert">The last pull failed{h.lastOk ? `, so these prices are from ${time(h.lastOk)}` : ''}: {h.error}</div> : null}
      <Tonight t={data.tonight} health={h} />
      <Record rep={data.report} />
      <Patterns rep={data.report} />
      <Health h={h} rep={data.report} />
    </>
  );
}

async function fetchPage() {
  const res = await fetch('/api/nhl/data/price-gap', { cache: 'no-store' });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.report) throw new Error(j?.detail || j?.error || `request failed (${res.status})`);
  return j;
}

export default function PriceGaps({ email }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => fetchPage().then((j) => { setData(j); setErr(''); }, (e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <SiteHeader sport="NHL" nav={<SportNav />} right={<><span className="nhlx-user">{email}</span><ThemeToggle /><SignOutButton /></>} />
      <main className="nhlx-section ir-gap-page">
        <div className="nhlx-wrap">
          <div className="ir-gap-head">
            <h1 className="nhlx-h2">Price gaps</h1>
            <span><Link href="/nhl">NHL picks</Link><button type="button" className="ir-gap-link" onClick={load}>Reload</button></span>
          </div>
          {err ? <div className="nhlx-alert" role="alert">The price gaps could not be loaded{data ? ', so this is the last good read' : ''}: {err}</div> : null}
          {data ? <PriceGapsView data={data} /> : err ? null : <div className="nhlx-empty">Loading the prices…</div>}
        </div>
      </main>
    </>
  );
}
