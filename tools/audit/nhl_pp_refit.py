"""The power plays a team should get tonight (`ST.elasticity`, `ST.K` in lib/nhl-data/special-teams.js), refitted on this
season alone (Vincent, 2027-01-02; CLAUDE.md "This season only").

  node tools/audit/nhl-pp-fetch.mjs 2026 1 660 .nhl-data/pp/2026
  python3 -I tools/audit/nhl_pp_refit.py .nhl-data/pp/2026 [the ShotPropz snapshot]

Every rate before a game uses the games before that date only. Each candidate is scored on games it was not fitted on:
walked forward a week at a time (fitted on the weeks before), and each half of the season on the other half's fit.
"""
import glob, json, math, sys
from collections import defaultdict
import numpy as np

LIVE = (10, 0.0, 0.4596, 0.4211)
G = []
for f in glob.glob(sys.argv[1] + '/*.json'):
    g = json.load(open(f)); pp = g['stats'].get('powerPlay')
    if not pp: continue
    a, h = (int(str(pp[k]).split('/')[1]) for k in ('away', 'home'))
    G.append((g['date'], g['away'], g['home'], a, h))
G.sort()
print(f'{len(G)} games, {G[0][0]} to {G[-1][0]}; power plays a team a game {np.mean([x for g in G for x in g[3:]]):.3f}')

if len(sys.argv) > 2:   # the counts against ShotPropz's boards (what the site reads live)
    B = json.load(open(sys.argv[2]))['boards']
    for board, stat, i in (('offense', 'ppo', 0), ('defense', 'ppoa', 1)):
        by = defaultdict(list)
        for d, a, h, pa, ph in G:
            by[a].append((pa, ph)[i]); by[h].append((ph, pa)[i])
        t = B[board]['all']['ytd'][stat]['teams']
        x = [np.mean(by[k]) for k in sorted(by)]; y = [t[k]['value'] for k in sorted(by)]
        print(f'  {stat}: r {np.corrcoef(x, y)[0, 1]:.3f}, largest gap {max(abs(p - q) for p, q in zip(x, y)):.2f}')

def feats(K, recent=None):
    """One row a team-game from each team's 6th game: date, got, the league to date (or its last `recent` team-games; 'l10' = every team's last ten, the site's ShotPropz last-10 board), log ratios, home."""
    H = defaultdict(lambda: [0, 0, 0]); last = defaultdict(list); seen = []; out = []; i = 0
    while i < len(G):
        j = i
        while j < len(G) and G[j][0] == G[i][0]: j += 1
        tot = np.mean(seen) if len(seen) >= 60 else 3.2
        L = np.mean([np.mean(v[-10:]) for v in last.values()]) if recent == 'l10' and len(seen) >= 60 else np.mean(seen[-recent:]) if recent and len(seen) >= 60 else tot
        def r(n, gp):
            w = gp / (gp + K)
            return math.log(max(0.2, w * (n / gp) / tot + 1 - w))
        for d, a, h, pa, ph in G[i:j]:
            for t, o, y, hm in ((a, h, pa, 0), (h, a, ph, 1)):
                if H[t][0] >= 5 and H[o][0] >= 5: out.append((d, y, L, r(H[t][1], H[t][0]), r(H[o][2], H[o][0]), hm))
        for d, a, h, pa, ph in G[i:j]:
            for t, f, g in ((a, pa, ph), (h, ph, pa)): H[t][0] += 1; H[t][1] += f; H[t][2] += g; last[t].append(f)
            seen += [pa, ph]
        i = j
    return out

def arr(R, const, home):
    y = np.array([r[1] for r in R], float); L = np.array([r[2] for r in R])
    X = np.array([[1] * const + [r[3], r[4]] + [r[5]] * home for r in R], float)
    return X, y, L
def fit(R, const=False, home=False):
    X, y, L = arr(R, const, home); b = np.zeros(X.shape[1])
    for _ in range(30):
        mu = L * np.exp(X @ b); I = X.T @ (X * mu[:, None]); b = b + np.linalg.solve(I, X.T @ (y - mu))
    return b, np.sqrt(np.diag(np.linalg.inv(I)))
def pred(R, b, const=False, home=False):
    X, _, L = arr(R, const, home); return L * np.exp(X @ b)
def dev(y, mu): return 2 * (np.where(y > 0, y * np.log(np.where(y > 0, y, 1) / mu), 0) - (y - mu))

live = feats(LIVE[0]); y = np.array([r[1] for r in live], float)
mid = live[len(live) // 2][0]; late = np.array([r[0] >= mid for r in live])
dates = sorted({r[0] for r in live}); start = dates[len(dates) // 4]; walk = np.array([r[0] >= start for r in live])
cuts = dates[dates.index(start)::7] + ['9']
def outside(R, **k):
    """(walk-forward predictions, other-half predictions)"""
    w = np.full(len(R), np.nan)
    for lo, hi in zip(cuts, cuts[1:]):
        b, _ = fit([r for r in R if r[0] < lo], **k); m = np.array([lo <= r[0] < hi for r in R]); w[m] = pred([r for r in R if lo <= r[0] < hi], b, **k)
    o = np.zeros(len(R))
    for side in (True, False):
        b, _ = fit([r for r, l in zip(R, late) if l != side], **k); o[late == side] = pred([r for r, l in zip(R, late) if l == side], b, **k)
    return w, o
rows = {'league rate': (np.array([r[2] for r in live]),) * 2, 'live (2025-26 fit)': (pred(live, np.array(LIVE[2:])),) * 2}
base = rows['live (2025-26 fit)']
for K in (5, 10, 15, 20, 30):
    R = feats(K); rows[f'K {K}'] = outside(R)
    b, se = fit(R); print(f'  K {K}: drawn {b[0]:.3f} ± {se[0]:.2f}, opponent gives {b[1]:.3f} ± {se[1]:.2f}', '| halves', *(np.round(fit([r for r, l in zip(R, late) if l == s])[0], 2) for s in (False, True)))
for K in (10, 20):
    rows[f'K {K} + const'] = outside(feats(K), const=True); rows[f'K {K} + const, home'] = outside(feats(K), const=True, home=True)
    for n in (200, 400): rows[f'K {K}, league over its last {n} team-games'] = outside(feats(K, n))
    rows[f'K {K}, league = the last-10 board'] = outside(feats(K, 'l10'))
l10 = pred(feats(10, 'l10'), np.array(LIVE[2:])); rows['live weights, league = the last-10 board'] = (l10, l10)
print(f'n {len(live)}; walked forward from {start} ({walk.sum()}); halves split at {mid}\n{"":44}walk dev  vs live (t)    miss | halves dev  vs live (t)   early / late')
for k, (w, o) in rows.items():
    dw = dev(y[walk], w[walk]); bw = dev(y[walk], base[0][walk]); do = dev(y, o); bo = dev(y, base[1])
    t = lambda d: f'{d.mean():+.4f} ({d.mean() / (d.std() / math.sqrt(len(d))):+.1f})' if d.std() else '      –       '
    print(f'{k:44}{dw.mean():.4f}  {t(dw - bw)}  {np.abs(y[walk] - w[walk]).mean():.3f} | {do.mean():.4f}  {t(do - bo)}  {(do - bo)[~late].mean():+.4f} / {(do - bo)[late].mean():+.4f}')
months = np.array([r[0][:7] for r in live])
for m in sorted(set(months)): i = months == m; print(m, f'got {y[i].mean():.2f}', *(f'| {k}: said {rows[k][1][i].mean():.2f}' for k in ('live (2025-26 fit)', 'K 10, league = the last-10 board')))
def fifths(mu, yy):
    q = np.array_split(np.argsort(mu), 5); return ' '.join(f'{mu[i].mean():.2f}→{yy[i].mean():.2f}' for i in q)
for k in ('live (2025-26 fit)', 'K 10', 'K 10, league = the last-10 board'): print(k, 'fifths, said→got:', fifths(rows[k][1], y))
b, se = fit(feats(10, 'l10')); print(f'KEPT: K 10 over the last-10 league, every game of the season: drawn {b[0]:.4f} ± {se[0]:.2f}, opponent gives {b[1]:.4f} ± {se[1]:.2f}')
