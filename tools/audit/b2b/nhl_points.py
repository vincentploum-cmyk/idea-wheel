"""Out of sample: once the 1+ / 2+ point and 1+ goal reads are levelled on rested skaters, does a B2B factor fitted on one half help the other?"""
# python3 -I tools/audit/b2b/nhl_points.py [.nhl-data/b2b]   (after nhl_runs.mjs)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DIR = sys.argv[1] if len(sys.argv) > 1 else ".nhl-data/b2b"
import numpy as np, pandas as pd
r = pd.read_csv(f'{DIR}/nhl/runs-b2b.csv'); r['pts'] = r.g + r.a
r['p1'] = (r.pts >= 1).astype(int); r['p2'] = (r.pts >= 2).astype(int); r['g1'] = (r.g >= 1).astype(int)
def scale(p, k): return 1 - (1 - np.clip(p, 0, 0.999)) ** k          # a rate multiplier k carried onto P(1+)
def scale2(p, k): return np.clip(p, 0, 0.999) * k ** 2 / (1 + (k ** 2 - 1) * np.clip(p, 0, 0.999))   # 2+ moves ~k^2 for a small p (odds form)
def solve(p, y, f):
    lo, hi = 0.3, 3.0
    for _ in range(60):
        m = (lo + hi) / 2
        if f(p, m).mean() < y.mean(): lo = m
        else: hi = m
    return (lo + hi) / 2
def ll(p, y): p = np.clip(p, 1e-4, 1 - 1e-4); return -np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))
halves = [('fit Oct 4 - Nov 15, test Nov 16 - Dec 19', r.date <= '2026-11-15', r.date > '2026-11-15'),
          ('fit Nov 16 - Dec 19, test Oct 4 - Nov 15', r.date > '2026-11-15', r.date <= '2026-11-15')]
for col, y, f in [('p1p', 'p1', scale), ('p2p', 'p2', scale2), ('p1g', 'g1', scale)]:
    print(f"== {col} -> {y}")
    for name, fit, test in halves:
        F = r[fit & r[col].notna()]; T = r[test & r[col].notna()].copy()
        k_rest = solve(F[F.b2b == 0][col].values, F[F.b2b == 0][y].values, f)
        k_all_b2b = solve(F[F.b2b == 1][col].values, F[F.b2b == 1][y].values, f)
        k_b2b = k_all_b2b / k_rest
        T['lev'] = f(T[col].values, k_rest)
        T['fix'] = np.where(T.b2b == 1, f(T[col].values, k_rest * k_b2b), T.lev)
        B = T[T.b2b == 1]
        print(f"  {name}: level x{k_rest:.3f}, B2B x{k_b2b:.3f} on top | test B2B rows n={len(B)} landed {B[y].mean():.3f}: "
              f"levelled said {B.lev.mean():.3f} Brier {np.mean((B.lev-B[y])**2):.4f} logloss {ll(B.lev.values,B[y].values):.4f}  ->  "
              f"with B2B said {B.fix.mean():.3f} Brier {np.mean((B.fix-B[y])**2):.4f} logloss {ll(B.fix.values,B[y].values):.4f}")
    # whole-sample factor for the proposal
    A = r[r[col].notna()]
    kr = solve(A[A.b2b == 0][col].values, A[A.b2b == 0][y].values, f); kb = solve(A[A.b2b == 1][col].values, A[A.b2b == 1][y].values, f)
    print(f"  whole season: B2B rate factor relative to rested x{kb/kr:.3f}")
