"""Grades the opponent's rank at a skater's line slot (the rink head's "#1 at that slot") on this season's games, from the
replay nhl_slot_rank.mjs writes (docs/audits/2026-12-20-nhl-slot-rank.md).

    python3 -I tools/audit/slot-rank/nhl_slot_rank.py [.nhl-data/b2b]

1. Lift by the opponent's rank at the slot, in bands of four: actual over his own rate (no opponent), over the study read
   (opponent's position table in it) and over the board's saved run; shots against the shots rank, goals against the goals rank.
2. The same on a Poisson fit: actual ~ offset(log read) + b log(slot cell / league), with the position cell beside it,
   95% intervals from a date-cluster bootstrap; early (to Nov 15) and late halves.
3. The two skaters the rink head names (the slots the opponent gives the most and the second most to).
4. How much of the spread between teams at a slot is real: the cells' variance against what their skater-games alone
   would scatter (reliability), split-half (odd / even games) correlation, slot cells beside position cells.
"""
import csv, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'b2b'))
from fe import boot  # noqa: E402

DIR = sys.argv[1] if len(sys.argv) > 1 else '.nhl-data/b2b'
rows = list(csv.DictReader(open(f'{DIR}/nhl/slot-rank.csv')))


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return np.nan


cols = ['sog', 'g', 'lamS_own', 'lamG_own', 'lamS', 'lamG', 'run_lamS', 'run_lamG', 'opp_gp', 'slotS_rank', 'slotS_ratio', 'slotS_n',
        'slotG_rank', 'slotG_ratio', 'slotG_n', 'slotS_most', 'slotS_next', 'slotG_most', 'slotG_next', 'posS_ratio', 'posG_ratio', 'slotS_of', 'slotG_of']
A = {c: np.array([f(r[c]) for r in rows]) for c in cols}
date = np.array([r['date'] for r in rows])
slot = np.array([r['slot'] for r in rows])
opp = np.array([r['opp'] for r in rows])
gid = np.array([r['gameId'] for r in rows])


def poisson(y, X, off, iters=40):
    """Poisson regression with an offset (log link), IRLS; X carries its own intercept column."""
    b = np.zeros(X.shape[1])
    for _ in range(iters):
        eta = off + X @ b
        mu = np.exp(eta)
        W = mu
        z = eta - off + (y - mu) / mu
        XtW = X.T * W
        nb = np.linalg.solve(XtW @ X + 1e-9 * np.eye(X.shape[1]), XtW @ z)
        if np.max(np.abs(nb - b)) < 1e-10:
            b = nb
            break
        b = nb
    return b


def band(rank):
    return int((rank - 1) // 4)


BANDS = ['1-4', '5-8', '9-12', '13-16', '17-20', '21-24', '25-28', '29-32']


def section1(metric, lo_date='0000'):
    y = A['sog'] if metric == 'S' else A['g']
    own = A['lamS_own'] if metric == 'S' else A['lamG_own']
    full = A['lamS'] if metric == 'S' else A['lamG']
    rank = A[f'slot{metric}_rank']
    ok = ~np.isnan(own) & ~np.isnan(full) & ~np.isnan(rank) & (date >= lo_date) & (A[f'slot{metric}_of'] >= 28)
    print(f'\n{"Shots" if metric == "S" else "Goals"} by the opponent\'s rank at the slot ({"shots" if metric == "S" else "goals"} allowed a skater a game), skater-games from {lo_date if lo_date > "0" else "the start"}:')
    print(f'{"rank":>6} {"n":>6} {"cell/lg":>8} {"actual":>7} {"own":>7} {"act/own":>8} {"board":>7} {"act/board":>9}')
    for k, name in enumerate(BANDS):
        m = ok & (np.floor((rank - 1) / 4) == k)
        print(f'{name:>6} {m.sum():>6} {np.median(A[f"slot{metric}_ratio"][m]):8.2f} {y[m].mean():7.3f} {own[m].mean():7.3f} {y[m].sum() / own[m].sum():8.3f} {full[m].mean():7.3f} {y[m].sum() / full[m].sum():9.3f}')
    for name, lo, hi in [('#1-3', 1, 3), ('#1-11', 1, 11), ('#12-21', 12, 21), ('#22-32', 22, 32)]:
        m = ok & (rank >= lo) & (rank <= hi)
        print(f'{name:>6} {m.sum():>6} {np.median(A[f"slot{metric}_ratio"][m]):8.2f} {y[m].mean():7.3f} {own[m].mean():7.3f} {y[m].sum() / own[m].sum():8.3f} {full[m].mean():7.3f} {y[m].sum() / full[m].sum():9.3f}')
    return ok


def section2(metric, lo_date='0000', hi_date='9999', label=''):
    y = A['sog'] if metric == 'S' else A['g']
    reads = {'own': A['lamS_own'] if metric == 'S' else A['lamG_own'], 'board': A['lamS'] if metric == 'S' else A['lamG']}
    sr = A[f'slot{metric}_ratio']; pr = A[f'pos{metric}_ratio']
    base = ~np.isnan(sr) & (sr > 0) & ~np.isnan(pr) & (pr > 0) & (date >= lo_date) & (date <= hi_date) & (A[f'slot{metric}_of'] >= 28)
    out = []
    for rname, read in reads.items():
        m = base & ~np.isnan(read) & (read > 0)
        idx = np.flatnonzero(m)
        ls, lp = np.log(sr[idx]), np.log(pr[idx])
        yy, off = y[idx], np.log(read[idx])

        def fit(ii, both):
            X = np.column_stack([np.ones(len(ii)), ls[ii]] + ([lp[ii]] if both else []))
            return poisson(yy[ii], X, off[ii])[1:]
        p1, l1, h1 = boot(lambda ii: fit(ii, False), date[idx], reps=300)
        p2, l2, h2 = boot(lambda ii: fit(ii, True), date[idx], reps=300)
        out.append((rname, len(idx), (p1[0], l1[0], h1[0]), (p2[0], l2[0], h2[0]), (p2[1], l2[1], h2[1])))
    print(f'\n{"Shots" if metric == "S" else "Goals"}: Poisson on log(slot cell / league) over each read{label}')
    print(f'{"read":>6} {"n":>6} {"slot alone":>24} {"slot, position beside":>24} {"position":>24}')
    for rname, n, a, b, c in out:
        fmt = lambda t: f'{t[0]:+.3f} [{t[1]:+.3f}, {t[2]:+.3f}]'
        print(f'{rname:>6} {n:>6} {fmt(a):>24} {fmt(b):>24} {fmt(c):>24}')
    return out


def section3(metric):
    from math import exp, factorial
    y = A['sog'] if metric == 'S' else A['g']
    full = A['lamS'] if metric == 'S' else A['lamG']
    ok = ~np.isnan(full) & (A[f'slot{metric}_of'] >= 28)
    print(f'\n{"Shots" if metric == "S" else "Goals"}: the skaters the rink head names, against the board\'s read')
    for name, m in [('most', A[f'slot{metric}_most'] == 1), ('2nd', A[f'slot{metric}_next'] == 1), ('rest', (A[f'slot{metric}_most'] == 0) & (A[f'slot{metric}_next'] == 0))]:
        mm = ok & m
        idx = np.flatnonzero(mm)
        p, lo, hi = boot(lambda ii: [y[idx][ii].sum() / full[idx][ii].sum()], date[idx], reps=400)
        if metric == 'G':
            said = (1 - np.exp(-full[mm])).mean(); landed = (y[mm] >= 1).mean(); what = '1+ goal'
        else:
            said = np.mean([1 - sum(exp(-l) * l ** k / factorial(k) for k in range(3)) for l in full[mm]]); landed = (y[mm] >= 3).mean(); what = '3+ SOG'
        halves = ' '.join(f'{y[mm & h].sum() / full[mm & h].sum():.3f}' for h in [date <= '2026-11-14', date >= '2026-11-15'])
        print(f'{name:>5} n {mm.sum():>6}  read {full[mm].mean():.3f}  act/board {p[0]:.3f} [{lo[0]:.3f}, {hi[0]:.3f}]  halves {halves}  {what} said {said:.3f}, landed {landed:.3f}')
    rank = A[f'slot{metric}_rank']
    for name, lo_, hi_ in [('#1', 1, 1), ('#1-3', 1, 3), ('#30-32', 30, 32)]:
        mm = ok & (rank >= lo_) & (rank <= hi_)
        halves = ' '.join(f'{y[mm & h].sum() / full[mm & h].sum():.3f} (n {(mm & h).sum()})' for h in [date <= '2026-11-14', date >= '2026-11-15'])
        print(f'{name:>6} at the slot, act/board by half: {halves}')


def section4():
    """Reliability of the cells on the season to Dec 19 (every row with a slot: the table the Dec 20 slate read), slot against
    position, odd / even games, and each slot's #1 cell shrunk by its reliability (what the cell says once its luck is out)."""
    print('\nHow much of the spread between teams is real (season to Dec 19, every skater-game with a slot):')
    y = {'S': A['sog'], 'G': A['g']}
    pos = np.array([r['pos'] for r in rows])
    order = {}
    for o in np.unique(opp):
        g = sorted(set(gid[opp == o]))
        order.update({(o, x): i for i, x in enumerate(g)})
    half = np.array([order[(o, x)] % 2 for o, x in zip(opp, gid)])
    for metric in ['S', 'G']:
        for kind, key in [('slot', slot), ('position', pos)]:
            names = []; rel = []; corr = []; wts = []; tops = []
            for k in [k for k in np.unique(key) if k]:
                mk = key == k
                s2 = y[metric][mk].var(); lg = y[metric][mk].mean()
                cells = []; a = []; b = []
                for o in np.unique(opp[mk]):
                    m = mk & (opp == o)
                    n = m.sum()
                    if n < 10:
                        continue
                    cells.append((o, y[metric][m].mean(), n))
                    m0, m1 = m & (half == 0), m & (half == 1)
                    if m0.sum() >= 5 and m1.sum() >= 5:
                        a.append(y[metric][m0].mean()); b.append(y[metric][m1].mean())
                if len(cells) < 20:
                    continue
                vals = np.array([c[1] for c in cells]); noise = np.array([s2 / c[2] for c in cells])
                true_var = max(0.0, vals.var(ddof=1) - noise.mean())
                names.append(k); rel.append(true_var / vals.var(ddof=1)); wts.append(mk.sum())
                corr.append(np.corrcoef(a, b)[0, 1] if len(a) > 10 else np.nan)
                o, v, n = max(cells, key=lambda c: c[1])
                w = true_var / (true_var + s2 / n)
                tops.append((k, o, v / lg, 1 + w * (v / lg - 1), n))
            print(f'  {"shots" if metric == "S" else "goals"} {kind:>8}: reliability {np.average(rel, weights=wts):.2f} (range {min(rel):.2f}-{max(rel):.2f}),'
                  f' odd / even games r {np.nanmean(corr):.2f}')
            print('      per cell: ' + ' '.join(f'{k} {r:.2f}' for k, r in zip(names, rel)))
            print('      the #1 team at each, raw / league -> shrunk: ' + ' · '.join(f'{k} {o} {raw:.2f}->{sh:.2f} ({n})' for k, o, raw, sh, n in tops))

for metric in ['S', 'G']:
    section1(metric)
    section1(metric, '2026-11-15')
for metric in ['S', 'G']:
    section2(metric)
    section2(metric, '0000', '2026-11-14', ' (to Nov 14)')
    section2(metric, '2026-11-15', '9999', ' (Nov 15 on)')
for metric in ['S', 'G']:
    section3(metric)
section4()
