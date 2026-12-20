"""NHL: do skaters do less on the second night of a back-to-back? 2026-27 regular season, the site's stored rows.

1. Each skater against himself (player fixed effects): minutes, shots, attempts, goals, assists, points, hits, blocks,
   B2B beside home ice and the opponent's own B2B. 95% intervals from a bootstrap over dates.
2. The board's read (the shipped formula, B2B term included) against what B2B skaters did: is the -2.6% shots /
   -6.9% goals term the right size this season?
"""
# python3 -I tools/audit/b2b/nhl.py [.nhl-data/b2b]   (after nhl_replay.mjs)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DIR = sys.argv[1] if len(sys.argv) > 1 else ".nhl-data/b2b"
import numpy as np, pandas as pd
from fe import fe_poisson, boot

df = pd.read_csv(f'{DIR}/nhl/b2b.csv')
df['home'] = (df.venue == 'H').astype(int)
df['pts'] = df.g + df.a
df['F'] = (df.pos != 'D').astype(int)
df['b2b_road'] = df.b2b * (1 - df.home)
df['b2b_home'] = df.b2b * df.home
pid = pd.factorize(df.playerId)[0]
dates = df.date.values
pct = lambda b: (np.exp(b) - 1) * 100

print(f"2026-27 regular season: {len(df):,} skater-games, {df.date.nunique()} dates, {df.date.min()} .. {df.date.max()}")
tg = df.drop_duplicates(['gameId', 'team'])
print(f"team-games {len(tg):,}; on the 2nd night of a B2B {int(tg.b2b.sum())} ({tg.b2b.mean():.1%}); of those on the road {int((tg.b2b * (tg.venue != 'H')).sum())}; "
      f"both teams on a B2B {int((tg.b2b * tg.opp_b2b).sum())}; skater-games on a B2B {int(df.b2b.sum()):,}")
print("rest days before a game (team-games):", tg.rest.value_counts().sort_index().head(6).to_dict())

print("\n== 1. Each skater against himself: B2B (2nd night) vs his other games; home ice and the opponent's B2B held ==")
print(f"{'stat':8} {'B2B':>22} {'B2B road':>22} {'B2B home':>22}  raw means rested / B2B")
for stat in ['toi', 'sog', 'icf', 'g', 'a', 'pts', 'hits', 'blk', 'ppSog']:
    y = df[stat].fillna(0).values
    X1 = np.c_[df.b2b, df.home, df.opp_b2b]
    X2 = np.c_[df.b2b_road, df.b2b_home, df.home, df.opp_b2b]
    f = lambda idx: np.r_[fe_poisson(y[idx], X1[idx], pid[idx])[0], fe_poisson(y[idx], X2[idx], pid[idx])[:2]]
    pt, lo, hi = boot(f, dates, reps=300)
    cell = lambda j: f"{pct(pt[j]):+5.1f}% [{pct(lo[j]):+5.1f},{pct(hi[j]):+5.1f}]"
    m0 = df.loc[df.b2b == 0, stat].mean(); m1 = df.loc[df.b2b == 1, stat].mean()
    print(f"{stat:8} {cell(0):>22} {cell(1):>22} {cell(2):>22}  {m0:.3f} / {m1:.3f}")

print("\n== 1b. By group (shots, points, TOI), B2B vs his other games ==")
for name, mask in [('forwards', df.F == 1), ('defensemen', df.F == 0), ('lines 1-2 F / pair 1', ((df.F == 1) & df.line.isin([1, 2])) | ((df.F == 0) & (df.line == 1))),
                   ('lines 3-4 F / pairs 2-3', ((df.F == 1) & df.line.isin([3, 4])) | ((df.F == 0) & df.line.isin([2, 3]))),
                   ('Sep 29 - Nov 15', df.date <= '2026-11-15'), ('Nov 16 - Dec 19', df.date > '2026-11-15')]:
    sub = df[mask]; p = pd.factorize(sub.playerId)[0]; X = np.c_[sub.b2b, sub.home, sub.opp_b2b]
    cells = []
    for stat in ['toi', 'sog', 'pts', 'g']:
        y = sub[stat].values
        pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], p[idx])[:1], sub.date.values, reps=200)
        cells.append(f"{stat} {pct(pt[0]):+5.1f}% [{pct(lo[0]):+5.1f},{pct(hi[0]):+5.1f}]")
    print(f"{name:24} n_b2b={int(sub.b2b.sum()):5}  " + "  ".join(cells))

print("\n== 1c. Rest beyond the B2B: 3 in 4 nights, and 2+ days off, against one day off (shots, TOI, points) ==")
d = df[df.rest.notna()].copy()
d['r0'] = (d.rest == 0).astype(int); d['r2'] = (d.rest >= 2).astype(int); d['g3'] = d.g3in4 * d.r0
p = pd.factorize(d.playerId)[0]; X = np.c_[d.r0, d.g3, d.r2, d.home, d.opp_b2b]
for stat in ['sog', 'toi', 'pts']:
    y = d[stat].values
    pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], p[idx])[:3], d.date.values, reps=200)
    print(f"{stat:5} B2B {pct(pt[0]):+5.1f}% [{pct(lo[0]):+.1f},{pct(hi[0]):+.1f}]  extra for 3-in-4 {pct(pt[1]):+5.1f}% [{pct(lo[1]):+.1f},{pct(hi[1]):+.1f}]  2+ days off {pct(pt[2]):+5.1f}% [{pct(lo[2]):+.1f},{pct(hi[2]):+.1f}]")

print("\n== 2. The board's read against what happened (rows with a read: his 5th game on) ==")
r = df[df.lamS.notna()].copy()
from math import exp, factorial
def pge(lam, k):
    return 1 - sum(np.exp(-lam) * lam ** j / factorial(j) for j in range(k))
r['p3'] = pge(r.lamS.values, 3); r['p3_0'] = pge(r.lamS0.values, 3)
r['p1g'] = 1 - np.exp(-r.lamG); r['p1g_0'] = 1 - np.exp(-r.lamG0)
r['s3'] = (r.sog >= 3).astype(int); r['g1'] = (r.g >= 1).astype(int)
print(f"{len(r):,} skater-games with a read; {int(r.b2b.sum()):,} on a B2B")
def ratios(idx):
    s = r.iloc[idx]; o = []
    for flag in [1, 0]:
        t = s[s.b2b == flag]
        o += [t.sog.sum() / t.lamS.sum(), t.sog.sum() / t.lamS0.sum(), t.g.sum() / t.lamG.sum(), t.g.sum() / t.lamG0.sum(),
              t.s3.sum() / t.p3.sum(), t.g1.sum() / t.p1g.sum()]
    return o
pt, lo, hi = boot(ratios, r.date.values, reps=300)
lab = ['shots / read', 'shots / read without the B2B term', 'goals / read', 'goals / read without the B2B term', '3+ SOG landed / said', '1+ goal landed / said']
for j, l in enumerate(lab):
    print(f"{l:36}  B2B {pt[j]:.3f} [{lo[j]:.3f},{hi[j]:.3f}]   rested {pt[j+6]:.3f} [{lo[j+6]:.3f},{hi[j+6]:.3f}]   gap B2B/rested {pt[j]/pt[j+6]:.3f}")
rr = lambda idx: [ (lambda s: (s[s.b2b==1].sog.sum()/s[s.b2b==1].lamS.sum())/(s[s.b2b==0].sog.sum()/s[s.b2b==0].lamS.sum()))(r.iloc[idx]),
                   (lambda s: (s[s.b2b==1].g.sum()/s[s.b2b==1].lamG.sum())/(s[s.b2b==0].g.sum()/s[s.b2b==0].lamG.sum()))(r.iloc[idx]) ]
pt, lo, hi = boot(rr, r.date.values, reps=400)
print(f"residual left after the shipped term, B2B over rested: shots {pt[0]:.3f} [{lo[0]:.3f},{hi[0]:.3f}]  goals {pt[1]:.3f} [{lo[1]:.3f},{hi[1]:.3f}]")
b3 = r[r.b2b == 1]; n3 = r[r.b2b == 0]
print(f"3+ SOG on a B2B: said {b3.p3.mean():.1%} landed {b3.s3.mean():.1%}  |  rested: said {n3.p3.mean():.1%} landed {n3.s3.mean():.1%}")
print(f"1+ goal on a B2B: said {b3.p1g.mean():.1%} landed {b3.g1.mean():.1%}  |  rested: said {n3.p1g.mean():.1%} landed {n3.g1.mean():.1%}")

print("\n== 3. Team level: a team's shots, goals and shots allowed on the 2nd night (team fixed effects) ==")
T = df.groupby(['gameId', 'date', 'team', 'opp', 'venue', 'b2b', 'opp_b2b'], as_index=False)[['sog', 'g']].sum()
A = T[['gameId', 'team', 'sog', 'g']].rename(columns={'team': 'opp', 'sog': 'sa', 'g': 'ga'})
T = T.merge(A, on=['gameId', 'opp'])
T['home'] = (T.venue == 'H').astype(int)
tid = pd.factorize(T.team)[0]; X = np.c_[T.b2b, T.home, T.opp_b2b]
for stat in ['sog', 'g', 'sa', 'ga']:
    y = T[stat].values
    pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], tid[idx]), T.date.values, reps=300)
    print(f"{stat:4} own B2B {pct(pt[0]):+5.1f}% [{pct(lo[0]):+.1f},{pct(hi[0]):+.1f}]   opponent's B2B {pct(pt[2]):+5.1f}% [{pct(lo[2]):+.1f},{pct(hi[2]):+.1f}]")
print(f"team-games: {len(T)}, B2B {int(T.b2b.sum())}")
