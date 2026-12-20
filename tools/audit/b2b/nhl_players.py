"""Which skaters shoot less on the second night of a back-to-back? (Vincent, 2026-12-20: "Are there particular players that
have a significant reduction in [number] of shots when on a b/b? If so, we should label them as b/b".)

Each skater against himself, this season: his second nights' shots against what his other nights say he would take
there. His rested ratio k = rested shots / the study read without its B2B term (`lamS0` of nhl_replay.mjs: the
opponent, home ice, his line already in), so expected = k x the read summed over his second nights. Then:

  1. a permutation p-value per skater (his own games, the same count relabelled at random, 4,000 draws): how often
     chance alone gives a drop as large;
  2. how many skaters clear p < 0.05 / 0.01 against what chance gives (each p is uniform under the null), and the
     Benjamini-Hochberg q-values;
  3. whether there is a real spread between skaters at all: each skater's ratio in units of his own chance spread
     (variance 1 when only chance moves it), and which tail any excess sits in;
  4. whether a drop repeats: the skaters' ratios to Nov 15 against after;
  5. the shots read's own size (heavier shooters, heavier minutes) as groups, where a real effect would pool.

    python3 -I tools/audit/b2b/nhl_players.py [.nhl-data/b2b]   (after nhl_replay.mjs)
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DIR = sys.argv[1] if len(sys.argv) > 1 else ".nhl-data/b2b"
import numpy as np, pandas as pd
from fe import fe_poisson, boot

MIN_B2B, MIN_REST, DRAWS = 4, 10, 4000
rng = np.random.default_rng(20261220)
d = pd.read_csv(f'{DIR}/nhl/b2b.csv')
d = d[d.lamS0.notna() & (d.lamS0 > 0)].copy()
print(f"2026-27, skater-games with a read (his 5th game on): {len(d):,}; on a second night {int(d.b2b.sum()):,}")

out = []
for pid, g in d.groupby('playerId'):
    nb = int(g.b2b.sum()); nr = len(g) - nb
    if nb < MIN_B2B or nr < MIN_REST: continue
    y = g.sog.values.astype(float); lam = g.lamS0.values.astype(float); b = g.b2b.values.astype(bool)
    def ratio(mask):
        k = y[~mask].sum() / lam[~mask].sum()
        e = k * lam[mask].sum()
        return y[mask].sum() / e if e > 0 else np.nan, e
    obs, exp = ratio(b)
    # the same number of his games called second nights at random
    n = len(y); draws = np.empty(DRAWS)
    for i in range(DRAWS):
        m = np.zeros(n, bool); m[rng.choice(n, nb, replace=False)] = True
        draws[i] = ratio(m)[0]
    p = (np.sum(draws <= obs) + 1) / (DRAWS + 1)
    lr = np.log(np.clip(draws, 1e-3, None))
    z = (obs - draws.mean()) / draws.std() if draws.std() > 0 else np.nan   # his drop in his own chance spread
    out.append(dict(playerId=pid, name=g.name.iloc[-1], team=g.team.iloc[-1], pos=g.pos.iloc[-1], games=n, b2b=nb,
                    shots_b2b=y[b].sum(), exp_b2b=round(exp, 1), sog_rest=round(y[~b].mean(), 2), sog_b2b=round(y[b].mean(), 2),
                    toi_rest=round(g.toi[~b].mean(), 1), toi_b2b=round(g.toi[b].mean(), 1),
                    ratio=round(obs, 3), p=p, z=z, lr=np.log(max(obs, 1e-3)), lr_var=lr.var(), lr_null_mean=lr.mean(),
                    h1=(lambda m: ratio(m)[0] if m.sum() >= 2 and (~m).sum() else np.nan)(b & (g.date.values <= '2026-11-15')),
                    h2=(lambda m: ratio(m)[0] if m.sum() >= 2 and (~m).sum() else np.nan)(b & (g.date.values > '2026-11-15'))))
P = pd.DataFrame(out).sort_values('p')
N = len(P)
print(f"skaters with {MIN_B2B}+ second nights and {MIN_REST}+ other games: {N}")

# 2. how many clear the bar, against chance
for a in (0.05, 0.01, 0.001):
    k = int((P.p < a).sum()); print(f"  p < {a}: {k} skaters; chance alone gives {a * N:.1f} (a drop that large in {a:.1%} of skaters)")
P['q'] = np.minimum.accumulate((P.p.values * N / np.arange(1, N + 1))[::-1])[::-1]
print(f"  Benjamini-Hochberg: the smallest q is {P.q.min():.2f}; skaters at q < 0.10: {int((P.q < 0.10).sum())}, q < 0.25: {int((P.q < 0.25).sum())}")

# 3. a real spread between skaters? Each skater's ratio in his own chance spread (z: the ratio less the mean of his
# relabelled draws, over their sd) has variance 1 when only chance moves it; a real per-skater B2B effect adds to it.
zs = P.z.dropna()
bz = []
for _ in range(2000):
    s = zs.sample(len(zs), replace=True, random_state=int(rng.integers(1e9)))
    bz.append(s.var())
print(f"  each skater's drop in units of his own chance spread: variance {zs.var():.2f} [{np.percentile(bz, 2.5):.2f}, {np.percentile(bz, 97.5):.2f}] "
      f"(chance alone: 1.00), mean {zs.mean():+.2f}; below -1.96 {int((zs < -1.96).sum())}, above +1.96 {int((zs > 1.96).sum())} "
      f"(chance ~{0.025 * len(zs):.1f} each side)")
print(f"  the average skater on a second night: ratio {np.exp(P.lr.mean() - P.lr_null_mean.mean()):.3f} of what his other nights say (permutation-centred)")

# 4. does a drop repeat?
H = P.dropna(subset=['h1', 'h2'])
if len(H) >= 20:
    r = np.corrcoef(np.log(np.clip(H.h1, 0.05, None)), np.log(np.clip(H.h2, 0.05, None)))[0, 1]
    lo = H[H.h1 <= H.h1.quantile(0.25)]
    print(f"  to Nov 15 against after (2+ second nights in each, {len(H)} skaters): r = {r:+.2f}; "
          f"the quarter with the biggest early drop (ratio {lo.h1.median():.2f}) took {lo.h2.median():.2f} of their read after")

print("\nThe 15 biggest drops (shots on second nights against what his other nights say):")
cols = ['name', 'team', 'pos', 'games', 'b2b', 'shots_b2b', 'exp_b2b', 'sog_rest', 'sog_b2b', 'toi_rest', 'toi_b2b', 'ratio', 'p', 'q']
print(P[cols].head(15).to_string(index=False, formatters={'p': '{:.4f}'.format, 'q': '{:.2f}'.format}))

# 5. groups where a real effect would pool (each skater against himself, home and the opponent's B2B held)
print("\nBy group (shots, second night vs his other games):")
d['rest_sog'] = d.playerId.map(d[d.b2b == 0].groupby('playerId').sog.mean())
d['rest_toi'] = d.playerId.map(d[d.b2b == 0].groupby('playerId').toi.mean())
d['home'] = (d.venue == 'H').astype(int)
for name, m in [('3+ shots a game rested', d.rest_sog >= 3), ('2-3', (d.rest_sog >= 2) & (d.rest_sog < 3)), ('under 2', d.rest_sog < 2),
                ('20+ minutes rested', d.rest_toi >= 20), ('under 20 minutes', d.rest_toi < 20)]:
    s = d[m].reset_index(drop=True); pid = pd.factorize(s.playerId)[0]; X = np.c_[s.b2b, s.home, s.opp_b2b]; y = s.sog.values
    pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], pid[idx])[:1], s.date.values, reps=300)
    pc = lambda v: (np.exp(v) - 1) * 100
    print(f"  {name:24} {s.playerId.nunique():4} skaters, {int(s.b2b.sum()):5} second nights: {pc(pt[0]):+5.1f}% [{pc(lo[0]):+.1f}, {pc(hi[0]):+.1f}]")
P.drop(columns=['lr', 'lr_var', 'lr_null_mean']).to_csv(f'{DIR}/nhl/b2b-players.csv', index=False)
