"""NBA: do players do less on the 2nd night of a back-to-back? 2026-27, the site's stored box scores (nba/<date>/results)."""
# python3 -I tools/audit/b2b/nba.py [.nhl-data/b2b]   (after nba_build.py)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DIR = sys.argv[1] if len(sys.argv) > 1 else ".nhl-data/b2b"
import numpy as np, pandas as pd
from fe import fe_poisson, boot
df = pd.read_csv(f'{DIR}/nba/games.csv')
pct = lambda b: (np.exp(b) - 1) * 100
P = df[(df.played == True) & (df['min'] > 0)].copy().reset_index(drop=True)
# each player's season minutes (all his games) to tier him
avgmin = P.groupby('espnId')['min'].mean(); P['avgmin'] = P.espnId.map(avgmin); df['avgmin'] = df.espnId.map(avgmin)
P['b2b_road'] = P.b2b * (1 - P.home); P['b2b_home'] = P.b2b * P.home
print(f"{len(P):,} player-games played (min > 0), {int(P.b2b.sum()):,} on the 2nd night of a B2B; {P.date.nunique()} nights")
pid = pd.factorize(P.espnId)[0]
print("\n== 1. Each player against himself: B2B vs his other games (home and the opponent's B2B held) ==")
print(f"{'stat':5} {'all':>22} {'road B2B':>22} {'home B2B':>22}   raw rested / B2B")
for stat in ['min', 'pts', 'reb', 'ast', 'tpm', 'tpa', 'fga', 'fgm', 'fta', 'tov', 'pra']:
    y = P[stat].values.astype(float)
    X1 = np.c_[P.b2b, P.home, P.opp_b2b]; X2 = np.c_[P.b2b_road, P.b2b_home, P.home, P.opp_b2b]
    f = lambda idx: np.r_[fe_poisson(y[idx], X1[idx], pid[idx])[0], fe_poisson(y[idx], X2[idx], pid[idx])[:2]]
    pt, lo, hi = boot(f, P.date.values, reps=300)
    c = lambda j: f"{pct(pt[j]):+5.1f}% [{pct(lo[j]):+5.1f},{pct(hi[j]):+5.1f}]"
    print(f"{stat:5} {c(0):>22} {c(1):>22} {c(2):>22}   {P.loc[P.b2b==0, stat].mean():.2f} / {P.loc[P.b2b==1, stat].mean():.2f}")
# shooting: FG% and 3P% (made with attempts as exposure: log offset)
for made, att in [('fgm', 'fga'), ('tpm', 'tpa'), ('ftm', 'fta')]:
    S = P[P[att] > 0].reset_index(drop=True); p2 = pd.factorize(S.espnId)[0]; X = np.c_[S.b2b, S.home, S.opp_b2b]
    y = S[made].values.astype(float); off = np.log(S[att].values.astype(float))
    pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], p2[idx], offset=off[idx])[:1], S.date.values, reps=300)
    print(f"{made}/{att} (make rate)  {pct(pt[0]):+5.1f}% [{pct(lo[0]):+5.1f},{pct(hi[0]):+5.1f}]")
print("\n== 1b. By group: minutes, points, rebounds, assists, threes ==")
for name, mask in [('starters', P.starter == True), ('bench', P.starter != True), ('30+ min a game', P.avgmin >= 30), ('20-30 min', (P.avgmin >= 20) & (P.avgmin < 30)), ('<20 min', P.avgmin < 20),
                   ('Oct 20 - Nov 19', P.date <= '2026-11-19'), ('Nov 20 - Dec 19', P.date > '2026-11-19')]:
    S = P[mask].reset_index(drop=True); p2 = pd.factorize(S.espnId)[0]; X = np.c_[S.b2b, S.home, S.opp_b2b]
    cells = []
    for stat in ['min', 'pts', 'reb', 'ast', 'tpm']:
        y = S[stat].values.astype(float)
        pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], p2[idx])[:1], S.date.values, reps=200)
        cells.append(f"{stat} {pct(pt[0]):+5.1f}% [{pct(lo[0]):+.0f},{pct(hi[0]):+.0f}]")
    print(f"{name:16} n_b2b={int(S.b2b.sum()):4}  " + "  ".join(cells))
print("\n== 1c. Rest: 3 in 4 nights on top of the B2B, and 2+ days off, against one day off ==")
R = P[P.rest.notna()].reset_index(drop=True); p2 = pd.factorize(R.espnId)[0]
R['r0'] = (R.rest == 0).astype(int); R['r2'] = (R.rest >= 2).astype(int); R['g3'] = R.g3in4 * R.r0
X = np.c_[R.r0, R.g3, R.r2, R.home, R.opp_b2b]
for stat in ['min', 'pts', 'reb', 'ast']:
    y = R[stat].values.astype(float)
    pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], p2[idx])[:3], R.date.values, reps=200)
    print(f"{stat:4} B2B {pct(pt[0]):+5.1f}% [{pct(lo[0]):+.1f},{pct(hi[0]):+.1f}]  extra 3-in-4 {pct(pt[1]):+5.1f}% [{pct(lo[1]):+.1f},{pct(hi[1]):+.1f}]  2+ days off {pct(pt[2]):+5.1f}% [{pct(lo[2]):+.1f},{pct(hi[2]):+.1f}]")
print("\n== 2. Sitting out: rotation players (20+ min a game) who did not play, B2B vs rested ==")
Q = df[df.avgmin >= 20].copy(); Q['dnp'] = ((Q.played != True) | (Q['min'].fillna(0) <= 0)).astype(int)
for lab, m in [('30+ min', Q.avgmin >= 30), ('20-30 min', Q.avgmin < 30)]:
    q = Q[m]; print(f"  {lab}: DNP on a B2B {q[q.b2b==1].dnp.mean():.1%} (n {int((q.b2b==1).sum())}) vs rested {q[q.b2b==0].dnp.mean():.1%} (n {int((q.b2b==0).sum())})")
print("   (box-score DNPs only: a player listed inactive before the game is not in the stored box score)")
print("\n== 3. The market: pre-tip consensus lines (Nov 24 - Dec 17), over landed vs the books' fair over ==")
for m in ['pts', 'reb', 'ast', 'tpm', 'pra']:
    L = P[P[f'line_{m}'].notna() & P[f'fair_{m}'].notna()].copy()
    L['over'] = (L[m] > L[f'line_{m}']).astype(int); L['diff'] = L[m] - L[f'line_{m}']
    def f(idx):
        s = L.iloc[idx]; b = s[s.b2b == 1]; n = s[s.b2b == 0]
        return [b.over.mean() - b[f'fair_{m}'].mean(), n.over.mean() - n[f'fair_{m}'].mean(), b['diff'].mean(), n['diff'].mean()]
    pt, lo, hi = boot(f, L.date.values, reps=400)
    b = L[L.b2b == 1]; n = L[L.b2b == 0]
    print(f"  {m:4} B2B n={len(b):4}: over {b.over.mean():.1%} vs fair {b[f'fair_{m}'].mean():.1%} ({pt[0]*100:+.1f} pts [{lo[0]*100:+.1f},{hi[0]*100:+.1f}]), vs line {pt[2]:+.2f} [{lo[2]:+.2f},{hi[2]:+.2f}]"
          f"  |  rested n={len(n):4}: over {n.over.mean():.1%} vs fair {n[f'fair_{m}'].mean():.1%} ({pt[1]*100:+.1f} [{lo[1]*100:+.1f},{hi[1]*100:+.1f}]), vs line {pt[3]:+.2f}")
    print(f"       did the books shade the B2B? line / player's own season avg: B2B {(b[f'line_{m}']/b.espnId.map(P.groupby('espnId')[m].mean())).median():.3f}, rested {(n[f'line_{m}']/n.espnId.map(P.groupby('espnId')[m].mean())).median():.3f}")
