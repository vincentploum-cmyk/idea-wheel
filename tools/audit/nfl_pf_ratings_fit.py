# Usage: python3 -I tools/audit/nfl_pf_ratings_fit.py <dir>/pf_rows.json (from nfl_pf_ratings.py).
# Does pfRating (or its hit rates, or our chance) add to the price? landed ~ σ(a + b·logit(price) + c·x), fit on one half, read on the other.
import json, math, sys
rows = json.load(open(sys.argv[1]))
lg = lambda p: math.log(p / (1 - p)); sg = lambda z: 1 / (1 + math.exp(-z))
def fit(X, y, l2=1.0, it=60):
    n = len(X[0]); w = [0.0] * n
    for _ in range(it):
        g = [0.0] * n; H = [[0.0] * n for _ in range(n)]
        for xi, yi in zip(X, y):
            p = sg(sum(a * b for a, b in zip(w, xi))); r = p - yi; s = p * (1 - p)
            for j in range(n):
                g[j] += r * xi[j]
                for k in range(n): H[j][k] += s * xi[j] * xi[k]
        for j in range(1, n): g[j] += l2 * w[j]; H[j][j] += l2
        # solve H d = g
        A = [H[j][:] + [g[j]] for j in range(n)]
        for c in range(n):
            pv = max(range(c, n), key=lambda r: abs(A[r][c])); A[c], A[pv] = A[pv], A[c]
            for r in range(n):
                if r != c:
                    f = A[r][c] / A[c][c]
                    for k in range(c, n + 1): A[r][k] -= f * A[c][k]
        w = [w[j] - A[j][n] / A[j][j] for j in range(n)]
    return w
brier = lambda P, y: sum((p - t) ** 2 for p, t in zip(P, y)) / len(y)
def run(name, rs, feats):
    rs = [r for r in rs if r['q'] and 0.02 < r['q'] < 0.98 and all(f(r) is not None for _, f in feats)]
    if len(rs) < 150: print(f'{name}: too few ({len(rs)})'); return
    out = []
    for tr_w, te_w in (((11, 12), (13, 14)), ((13, 14), (11, 12))):
        tr = [r for r in rs if r['week'] in tr_w]; te = [r for r in rs if r['week'] in te_w]
        y = [r['hit'] for r in tr]; yt = [r['hit'] for r in te]
        base = fit([[1, lg(r['q'])] for r in tr], y)
        wf = fit([[1, lg(r['q'])] + [f(r) for _, f in feats] for r in tr], y)
        pb = [sg(base[0] + base[1] * lg(r['q'])) for r in te]
        pf = [sg(sum(a * b for a, b in zip(wf, [1, lg(r['q'])] + [f(r) for _, f in feats]))) for r in te]
        out.append(f'fit {tr_w} read {te_w}: n {len(te)}  price {brier(pb, yt):.4f} → +{",".join(n for n, _ in feats)} {brier(pf, yt):.4f}  weights {[round(v, 3) for v in wf[2:]]}')
    print(f'{name} (n {len(rs)})'); [print('   ', o) for o in out]
TD = lambda r: r['market'] == 'anytime_td' and r['side'] == 'over'
YO = lambda r: r['market'] != 'anytime_td' and r['side'] == 'over'
YU = lambda r: r['market'] != 'anytime_td' and r['side'] == 'under'
rating = ('rating', lambda r: None if r['rating'] is None else (r['rating'] - 50) / 25)
ours = ('ours', lambda r: None if r['ours'] is None or not 0.01 < r['ours'] < 0.99 else lg(r['ours']) - lg(r['q']))
l10 = ('l10', lambda r: r['l10'] - 0.5 if r['l10'] is not None else None)
season = ('season', lambda r: r['season'] - 0.5 if r['season'] is not None else None)
mrank = ('mrank', lambda r: (r['mrank'] - 16.5) / 16 if r['mrank'] is not None else None)
for gname, g in (('Anytime TD overs', TD), ('Yards / volume overs', YO), ('Yards / volume unders', YU)):
    rs = [r for r in rows if g(r)]
    for feats in ([rating], [l10], [season], [mrank], [ours], [rating, ours]):
        run(f'{gname}: {"+".join(n for n, _ in feats)}', rs, feats)
    print()
