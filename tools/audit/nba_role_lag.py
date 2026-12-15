"""How fast the board catches a role change: its rate a minute over a decayed memory across seasons, against shorter
memories, this season alone, and the opportunity behind the stat (potential assists, usage, rebound chances).

Vincent, 2026-12-14: "yes look at the role change lag", after the position test (2026-12-14-nba-position-share.md) found
the board under Immanuel Quickley's assists all season (5.8 projected, 7.6 got over 21 games; 9+ six straight while it
said 6.3-7.1).

Rows: the board's own projections on this season's stored nights (tools/audit/nba-position-share.mjs → rows.json). Logs:
each player's PropFinder game log from the latest stored pull that carries his team (the `players[].games` of
nba/<date>/propfinder.json, cut with tools/audit/nba_night_cut.py logs), every read built from the games before the
night (the log's `day`, the ET date). Each alternative swaps the board's rate a minute (board.js decayRate: half-life 15
games for points and assists, 20 for rebounds, across the seasons, regular season) and keeps everything else of the
projection: alt = the board's projection × alt rate / the board's rate. Fitted on the nights before --split, scored
unchanged after it.

  # the latest pulls that carry every team (here Dec 10 - 13), cut to the logs:
  for d in 2026-12-10 2026-12-11 2026-12-12 2026-12-13; do curl -sS -o raw.json "https://ideareels.io/api/nhl/data/store?path=nba/$d/propfinder.json" && python3 -I tools/audit/nba_night_cut.py logs raw.json <logs>/$d.json; done
  python3 -I tools/audit/nba_role_lag.py --rows <data>/rows.json --logs <dir of cut pulls> --split 2026-11-24 --out docs/audits/2026-12-15-nba-role-lag-tables.md
Needs numpy.
"""
import argparse, glob, json, math, os
from collections import defaultdict
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('--rows', required=True)
ap.add_argument('--logs', required=True)
ap.add_argument('--split', default='2026-11-24')
ap.add_argument('--season', type=int, default=2026)
ap.add_argument('--out', default=None)
a = ap.parse_args()
SEASON = a.season
HL = {'ast': 15, 'pts': 15, 'reb': 20}
OPP = {'ast': 'potAst', 'reb': 'rebCh', 'pts': 'usg'}
out = []
say = lambda s='': out.append(s)

# ── logs: the latest pull that carries each player ──────────────────────────────────────────────────────────────
logs = {}
for f in sorted(glob.glob(os.path.join(a.logs, '*.json'))):   # oldest first: a later pull replaces an earlier one
    doc = json.load(open(f))
    for p in doc.get('players') or []:
        if p.get('key'): logs[p['key']] = p
REG = lambda g: g.get('type') in ('REG', None)

def before(key, date):
    """His regular-season games before the night, newest first."""
    p = logs.get(key)
    if not p: return None
    gs = [g for g in p['games'] if REG(g) and (g.get('day') or g.get('date') or '') < date and (g.get('min') or 0) > 0]
    return sorted(gs, key=lambda g: g.get('day') or g.get('date'), reverse=True)

def decay(gs, stat, hl, per='min'):
    d = 0.5 ** (1 / hl); w = 1.0; x = 0.0; m = 0.0
    for g in gs:
        v = g.get(stat); mn = g.get(per) if per != 1 else 1
        if v is None or not (mn and mn > 0): continue
        x += w * v; m += w * mn; w *= d
        if w < 1e-4: break
    return x / m if m > 0 else None

def minutes(gs, hl=3):
    d = 0.5 ** (1 / hl); w = 1.0; x = 0.0; ws = 0.0; n = 0; last = []
    for g in gs:
        mn = g.get('min') or 0
        if g.get('season') == SEASON: x += w * mn; ws += w; w *= d; n += 1
        elif g.get('season') == SEASON - 1: last.append(mn)
    la = sum(last) / len(last) if last else None
    if not n: return la
    t = x / ws
    if la is None: return t
    k = n / (n + 0.5)
    return k * t + (1 - k) * la

rows = json.load(open(a.rows))

def poisson_fit(y, off, X):
    n = len(y)
    Z = np.column_stack([np.ones(n)] + ([X] if X is not None and X.size else []))
    beta = np.zeros(Z.shape[1]); beta[0] = math.log(max(1e-9, y.mean())) - off.mean()
    for _ in range(60):
        eta = off + Z @ beta; mu = np.exp(eta)
        A = Z.T @ (Z * mu[:, None]); b = Z.T @ (mu * (eta - off) + (y - mu))
        nb = np.linalg.solve(A + 1e-9 * np.eye(len(beta)), b)
        if np.max(np.abs(nb - beta)) < 1e-10: beta = nb; break
        beta = nb
    mu = np.exp(off + Z @ beta)
    return beta, np.sqrt(np.diag(np.linalg.inv(Z.T @ (Z * mu[:, None]))))

def dev(y, mu):
    with np.errstate(divide='ignore', invalid='ignore'):
        t = np.where(y > 0, y * np.log(y / mu), 0.0)
    return 2 * (t - (y - mu))

say('# Tables: the role-change lag (2026-12-15)')
say()
for stat, label in (('ast', 'Assists'), ('pts', 'Points'), ('reb', 'Rebounds')):
    hl = HL[stat]; ofield = OPP[stat]
    R = []
    for r in rows:
        if r.get(stat) is None or not r.get(f'{stat}_exp') or r[f'{stat}_exp'] <= 0: continue
        gs = before(r['key'], r['date'])
        if not gs: continue
        cur = [g for g in gs if g.get('season') == SEASON]; prev = [g for g in gs if g.get('season') == SEASON - 1]
        rx = decay(gs, stat, hl)
        if not rx or rx <= 0: continue
        mins = minutes(gs)
        x = dict(r)
        x.update(n=len(cur), nPrev=len(prev), rx=rx, mins=mins,
                 rs=decay(cur, stat, hl) if cur else None, rp=decay(prev, stat, 1e9) if prev else None,
                 r8=decay(gs, stat, 8), r5=decay(gs, stat, 5),
                 l5=decay(cur[:5], stat, 1e9) if len(cur) >= 5 else None,
                 # The opportunity behind the stat: potential assists and rebound chances a minute, usage (a share) a game.
                 o15=decay(gs, ofield, hl, per=1 if ofield == 'usg' else 'min'), o5=decay(cur[:5], ofield, 1e9, per=1 if ofield == 'usg' else 'min') if len(cur) >= 5 else None,
                 last5=[g.get(stat) for g in cur[:5]])
        R.append(x)
    y = np.array([x[stat] for x in R], float)
    E = np.array([x[f'{stat}_exp'] for x in R], float)
    rx = np.array([x['rx'] for x in R]); n = np.array([x['n'] for x in R]); npv = np.array([x['nPrev'] for x in R])
    rs = np.array([x['rs'] if x['rs'] else np.nan for x in R]); rp = np.array([x['rp'] if x['rp'] else np.nan for x in R])
    fit = np.array([x['date'] < a.split for x in R]); chk = ~fit
    dates = np.array([x['date'] for x in R])
    rep = np.array([x['rx'] * x['mins'] if x['mins'] else np.nan for x in R]); brd = np.array([x[f'{stat}_rate'] or np.nan for x in R], float)
    ok = ~np.isnan(rep) & ~np.isnan(brd)
    say(f'## {label}')
    say()
    say(f'{len(R):,} projected player-games with a log ({fit.sum():,} before {a.split}, {chk.sum():,} from it). The board\'s rate rebuilt from the logs '
        f'(rate a minute, half-life {hl}, across seasons × this season\'s minutes) against the board\'s own `rate`: correlation {np.corrcoef(rep[ok], brd[ok])[0,1]:.3f}, '
        f'mean {np.nanmean(rep[ok]):.2f} against {np.nanmean(brd[ok]):.2f}.')
    say()
    # Where the memory sits: the weight on last season's games.
    wprev = np.array([1 - 0.5 ** (x['n'] / hl) if x['nPrev'] else 1.0 for x in R])
    say(f'The weight the board\'s memory puts on this season\'s games: {100*np.mean(wprev[fit]):.0f}% on the fit nights, {100*np.mean(wprev[chk]):.0f}% on the check nights (the rest is last season and before).')
    say()

    # ── alternatives: the rate a minute swapped ──
    def season_only(k):
        """This season's decayed rate, last season's whole rate standing in at k games' worth until he has played."""
        out_ = np.empty(len(R))
        for i, x in enumerate(R):
            s, p, m = x['rs'], x['rp'], x['n']
            if s is None and p is None: out_[i] = x['rx']
            elif s is None: out_[i] = p
            elif p is None or k == 0: out_[i] = s
            else: out_[i] = (m * s + k * p) / (m + k)
        return out_
    def hl_across(h):
        return np.array([decay(before(x['key'], x['date']), stat, h) or x['rx'] for x in R])
    variants = [('The board (half-life %d, across seasons)' % hl, rx)]
    for h in (10, 8, 5):
        variants.append((f'Half-life {h}, across seasons', hl_across(h)))
    for k in (3, 5, 10, 20):
        variants.append((f'This season only, last season at {k} games\' weight', season_only(k)))
    say('| Rate a minute | Fit: deviance gain vs the board, ‰ | Check: deviance gain, ‰ | ± (95%, by night) | Check MAE | Check bias |')
    say('| --- | --- | --- | --- | --- | --- |')
    d0f = dev(y[fit], E[fit]); d0c = dev(y[chk], E[chk])
    nights = sorted(set(dates[chk]))
    for name, alt in variants:
        P = E * alt / rx
        df_, dc = dev(y[fit], P[fit]), dev(y[chk], P[chk])
        per = np.array([(d0c[dates[chk] == d] - dc[dates[chk] == d]).sum() for d in nights])
        ci = 1.96 * per.std(ddof=1) * math.sqrt(len(per)) / d0c.sum() * 1000
        say(f'| {name} | {(d0f.sum()-df_.sum())/d0f.sum()*1000:+.1f} | {(d0c.sum()-dc.sum())/d0c.sum()*1000:+.1f} | {ci:.1f} | {np.abs(y[chk]-P[chk]).mean():.3f} | {(y[chk]-P[chk]).mean():+.3f} |')
    say()

    # ── what the board's miss follows: Poisson on the board's projection ──
    def lg(v): return np.log(np.clip(v, 1e-6, None))
    feats = {
        'this season over the memory': np.where(np.isnan(rs), 0, lg(np.nan_to_num(rs, nan=1)) - lg(rx)),
        'his last five over the memory': np.array([math.log(x['l5'] / x['rx']) if x['l5'] and x['l5'] > 0 else 0 for x in R]),
        f'{ofield} last five over its memory': np.array([math.log(x['o5'] / x['o15']) if x['o5'] and x['o15'] and x['o5'] > 0 else 0 for x in R]),
    }
    say('What the board\'s miss follows (Poisson, the board\'s projection as the offset, each read alone; the elasticity is how much of the gap the board leaves on the table):')
    say()
    say('| Read | Elasticity on the fit (z) | Check: deviance gain, ‰ | ± | Elasticity on every night (z) |'); say('| --- | --- | --- | --- | --- |')
    off = np.log(E)
    for name, X in feats.items():
        b, se = poisson_fit(y[fit], off[fit], X[fit][:, None])
        mu = np.exp(off[chk] + b[0] + b[1] * X[chk])
        dc = dev(y[chk], mu)
        per = np.array([(d0c[dates[chk] == d] - dc[dates[chk] == d]).sum() for d in nights])
        ci = 1.96 * per.std(ddof=1) * math.sqrt(len(per)) / d0c.sum() * 1000
        ba, sa = poisson_fit(y, off, X[:, None])
        say(f'| {name} | {b[1]:+.2f} ({b[1]/se[1]:+.1f}) | {(d0c.sum()-dc.sum())/d0c.sum()*1000:+.1f} | {ci:.1f} | {ba[1]:+.2f} ({ba[1]/sa[1]:+.1f}) |')
    say()

    # ── the role changers: this season's rate far from last season's ──
    say('The board\'s miss by how far this season\'s rate a minute sits from last season\'s (players with 8+ games this season and 20+ last season), every night:')
    say()
    say('| This season over last | Player-games | Players | Board projection | Got | Miss | Miss, check nights |'); say('| --- | --- | --- | --- | --- | --- | --- |')
    ratio = rs / rp
    has = (n >= 8) & (npv >= 20) & ~np.isnan(ratio)
    for lo, hi, nm in ((0, 0.8, 'under 0.8'), (0.8, 0.9, '0.8–0.9'), (0.9, 1.1, '0.9–1.1'), (1.1, 1.25, '1.1–1.25'), (1.25, 99, '1.25 and up')):
        m = has & (ratio >= lo) & (ratio < hi)
        if not m.any(): continue
        mc = m & chk
        say(f'| {nm} | {m.sum():,} | {len({R[i]["key"] for i in np.where(m)[0]})} | {E[m].mean():.2f} | {y[m].mean():.2f} | {(y[m]-E[m]).mean():+.2f} | {(y[mc]-E[mc]).mean():+.2f} ({mc.sum()}) |')
    say()
    # ── the next game after a surge: his last five (rate a minute) over the board's memory, and the opportunity's ──
    say('The next game after a run: the board\'s miss by his last five over its memory (rate a minute; 5+ games this season), every night and the check nights:')
    say()
    say('| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss | Opportunity\'s last five over its memory, same bins: n | miss |')
    say('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    l5r = np.array([x['l5'] / x['rx'] if x['l5'] is not None and x['rx'] else np.nan for x in R])
    o5r = np.array([x['o5'] / x['o15'] if x['o5'] is not None and x['o15'] else np.nan for x in R])
    for lo, hi, nm in ((0, 0.6, 'under 0.6'), (0.6, 0.8, '0.6–0.8'), (0.8, 1.25, '0.8–1.25'), (1.25, 1.5, '1.25–1.5'), (1.5, 99, '1.5 and up')):
        m = (l5r >= lo) & (l5r < hi); mc = m & chk; mo = (o5r >= lo) & (o5r < hi)
        if not m.any(): continue
        say(f'| {nm} | {m.sum():,} | {E[m].mean():.2f} | {y[m].mean():.2f} | {(y[m]-E[m]).mean():+.2f} | {mc.sum():,} | {(y[mc]-E[mc]).mean():+.2f} | {mo.sum():,} | {(y[mo]-E[mo]).mean() if mo.any() else float("nan"):+.2f} |')
    say()
    # The same for the players the board leans on most (the top quarter by projection): a creator's run, Quickley's kind.
    top = E >= np.quantile(E, 0.75)
    say(f'The top quarter by projection alone (projected {np.quantile(E, 0.75):.1f}+):')
    say()
    say('| Last five over the memory | Player-games | Board projection | Got | Miss | Check: n | Check: miss |'); say('| --- | --- | --- | --- | --- | --- | --- |')
    for lo, hi, nm in ((0, 0.8, 'under 0.8'), (0.8, 1.15, '0.8–1.15'), (1.15, 1.3, '1.15–1.3'), (1.3, 99, '1.3 and up')):
        m = top & (l5r >= lo) & (l5r < hi); mc = m & chk
        if not m.any(): continue
        say(f'| {nm} | {m.sum():,} | {E[m].mean():.2f} | {y[m].mean():.2f} | {(y[m]-E[m]).mean():+.2f} | {mc.sum():,} | {(y[mc]-E[mc]).mean():+.2f} |')
    say()
    # ── does a player's miss persist? his miss on the fit nights against his miss on the check nights ──
    by = defaultdict(list)
    for i, x in enumerate(R): by[x['key']].append(i)
    pf, pc, wts = [], [], []
    for key, idx in by.items():
        fi = [i for i in idx if fit[i]]; ci_ = [i for i in idx if chk[i]]
        if len(fi) >= 8 and len(ci_) >= 5:
            pf.append(np.mean(y[fi] - E[fi]) / max(0.5, np.mean(E[fi]))); pc.append(np.mean(y[ci_] - E[ci_]) / max(0.5, np.mean(E[ci_]))); wts.append(len(ci_))
    pf, pc = np.array(pf), np.array(pc)
    slope = np.polyfit(pf, pc, 1)[0] if len(pf) > 2 else float('nan')
    say(f'A player\'s miss on the fit nights against his miss on the check nights (as a share of his projection; {len(pf)} players with 8+ and 5+ games): correlation {np.corrcoef(pf, pc)[0,1]:+.2f}, slope {slope:+.2f}. '
        f'The third most under-projected on the fit nights (got {100*np.mean(pf[pf >= np.quantile(pf, 2/3)]):+.0f}% over the board) got {100*np.mean(pc[pf >= np.quantile(pf, 2/3)]):+.0f}% on the check nights; '
        f'the third most over-projected ({100*np.mean(pf[pf <= np.quantile(pf, 1/3)]):+.0f}%) got {100*np.mean(pc[pf <= np.quantile(pf, 1/3)]):+.0f}%.')
    say()
    # ── his own running miss as a correction: f = (got + K) / (projected + K) over his projected games this season before the night ──
    order = np.argsort(dates, kind='stable')
    say('His own running miss as a correction (the board × (got + K) / (projected + K) over his projected games this season before the night; K in the stat\'s units):')
    say()
    say('| K | Fit: deviance gain, ‰ | Check: deviance gain, ‰ | ± | Check MAE | Check bias |'); say('| --- | --- | --- | --- | --- | --- |')
    for K in (5, 10, 20, 40, 80, 160):
        sy = defaultdict(float); se_ = defaultdict(float); P = E.copy()
        for d in sorted(set(dates)):
            idx = np.where(dates == d)[0]
            for i in idx:
                k = R[i]['key']; P[i] = E[i] * (sy[k] + K) / (se_[k] + K)
            for i in idx:
                k = R[i]['key']; sy[k] += y[i]; se_[k] += E[i]
        df_, dc = dev(y[fit], P[fit]), dev(y[chk], P[chk])
        per = np.array([(d0c[dates[chk] == d] - dc[dates[chk] == d]).sum() for d in nights])
        ci = 1.96 * per.std(ddof=1) * math.sqrt(len(per)) / d0c.sum() * 1000
        say(f'| {K} | {(d0f.sum()-df_.sum())/d0f.sum()*1000:+.1f} | {(d0c.sum()-dc.sum())/d0c.sum()*1000:+.1f} | {ci:.1f} | {np.abs(y[chk]-P[chk]).mean():.3f} | {(y[chk]-P[chk]).mean():+.3f} |')
    say()
    if stat == 'ast':
        say('The largest misses by player this season (projected player-games, his total got − projected, then a game):')
        say()
        say('| Player | Games | Projected a game | Got a game | Miss a game | This season / last, rate a minute | Last five a game |'); say('| --- | --- | --- | --- | --- | --- | --- |')
        by = defaultdict(list)
        for i, x in enumerate(R): by[x['key']].append(i)
        worst = sorted(by.items(), key=lambda kv: -abs(sum(y[i] - E[i] for i in kv[1])))[:15]
        for key, idx in worst:
            last = R[idx[-1]]
            rr = (last['rs'] / last['rp']) if last['rs'] and last['rp'] else None
            l5 = [v for v in last['last5'] if v is not None]
            say(f'| {key} | {len(idx)} | {np.mean(E[idx]):.1f} | {np.mean(y[idx]):.1f} | {np.mean(y[idx]-E[idx]):+.1f} | {"—" if rr is None else f"{rr:.2f}"} | {np.mean(l5) if l5 else float("nan"):.1f} |')
        say()

text = '\n'.join(out) + '\n'
if a.out: open(a.out, 'w').write(text)
print(text)
