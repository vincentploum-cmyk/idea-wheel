"""The board's own run reads (newest stored run per slate) graded on B2B vs rested skater-games."""
# python3 -I tools/audit/b2b/nhl_board.py [.nhl-data/b2b]   (after nhl_runs.mjs)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DIR = sys.argv[1] if len(sys.argv) > 1 else ".nhl-data/b2b"
import numpy as np, pandas as pd
from fe import boot
r = pd.read_csv(f'{DIR}/nhl/runs-b2b.csv')
r['pts'] = r.g + r.a
r['s3'] = (r.sog >= 3).astype(int); r['s4'] = (r.sog >= 4).astype(int); r['g1'] = (r.g >= 1).astype(int)
r['p1'] = (r.pts >= 1).astype(int); r['p2'] = (r.pts >= 2).astype(int)
print(f"{len(r):,} graded skater-games on {r.date.nunique()} slates ({r.date.min()} .. {r.date.max()}); B2B {int(r.b2b.sum()):,}")
M = [('shots a game', 'sog', 'lambdaS'), ('3+ SOG', 's3', 'p3s'), ('4+ SOG', 's4', 'p4s'), ('goals a game', 'g', 'lambdaG'), ('1+ goal', 'g1', 'p1g'),
     ('points a game', 'pts', 'lambdaP'), ('1+ point', 'p1', 'p1p'), ('2+ points', 'p2', 'p2p')]
def f(idx):
    s = r.iloc[idx]; o = []
    for _, a, e in M:
        t = s[s[e].notna()]
        b = t[t.b2b == 1]; n = t[t.b2b == 0]
        o += [b[a].sum() / b[e].sum(), n[a].sum() / n[e].sum()]
    return o
pt, lo, hi = boot(f, r.date.values, reps=400)
print(f"{'market':14} {'B2B landed/said':>24} {'rested landed/said':>24}   B2B said -> landed     rested said -> landed")
for j, (lab, a, e) in enumerate(M):
    t = r[r[e].notna()]; b = t[t.b2b == 1]; n = t[t.b2b == 0]
    print(f"{lab:14} {pt[2*j]:.3f} [{lo[2*j]:.3f},{hi[2*j]:.3f}]   {pt[2*j+1]:.3f} [{lo[2*j+1]:.3f},{hi[2*j+1]:.3f}]   {b[e].mean():.3f} -> {b[a].mean():.3f}       {n[e].mean():.3f} -> {n[a].mean():.3f}")
def gap(idx):
    s = r.iloc[idx]; o = []
    for _, a, e in M:
        t = s[s[e].notna()]; b = t[t.b2b == 1]; n = t[t.b2b == 0]
        o.append((b[a].sum() / b[e].sum()) / (n[a].sum() / n[e].sum()))
    return o
pt, lo, hi = boot(gap, r.date.values, reps=400)
print("\nB2B over rested (1.00 = the board already prices the B2B):")
for j, (lab, a, e) in enumerate(M): print(f"  {lab:14} {pt[j]:.3f} [{lo[j]:.3f},{hi[j]:.3f}]")
print("\nThe same, by half and by road / home B2B (points a game, 1+ point, goals a game):")
for name, mask in [('Oct 4 - Nov 15', r.date <= '2026-11-15'), ('Nov 16 - Dec 19', r.date > '2026-11-15'),
                   ('road B2B vs rested', (r.b2b == 0) | (r.venue != 'H')), ('home B2B vs rested', (r.b2b == 0) | (r.venue == 'H')),
                   ('forwards', r.pos != 'D'), ('defensemen', r.pos == 'D')]:
    s0 = r[mask].reset_index(drop=True)
    def g2(idx, s0=s0):
        s = s0.iloc[idx]; o = []
        for a, e in [('pts', 'lambdaP'), ('p1', 'p1p'), ('g', 'lambdaG'), ('sog', 'lambdaS')]:
            t = s[s[e].notna()]; b = t[t.b2b == 1]; n = t[t.b2b == 0]
            o.append((b[a].sum() / b[e].sum()) / (n[a].sum() / n[e].sum()))
        return o
    pt, lo, hi = boot(g2, s0.date.values, reps=300)
    print(f"  {name:20} B2B n={int(s0.b2b.sum()):5}  pts {pt[0]:.3f} [{lo[0]:.3f},{hi[0]:.3f}]  1+pt {pt[1]:.3f} [{lo[1]:.3f},{hi[1]:.3f}]  goals {pt[2]:.3f} [{lo[2]:.3f},{hi[2]:.3f}]  shots {pt[3]:.3f} [{lo[3]:.3f},{hi[3]:.3f}]")
# Skaters facing a team on its 2nd night, against the board's run and the study read (the tired defense, 2026-11-23).
s = pd.read_csv(f'{DIR}/nhl/b2b.csv'); s = s[s.lamS.notna()].reset_index(drop=True)
print("\nFacing a team on its 2nd night, over facing a rested one (1.00 = priced):")
for lab, d0, a, e in [('run shots', r, 'sog', 'lambdaS'), ('study read shots', s, 'sog', 'lamS'), ('run points', r, 'pts', 'lambdaP'), ('run goals', r, 'g', 'lambdaG'), ('study read goals', s, 'g', 'lamG')]:
    def f(idx, d0=d0, a=a, e=e):
        t = d0.iloc[idx]; t = t[t[e].notna()]; b = t[t.opp_b2b == 1]; n = t[t.opp_b2b == 0]
        return [(b[a].sum() / b[e].sum()) / (n[a].sum() / n[e].sum())]
    pt, lo, hi = boot(f, d0.date.values, reps=300)
    print(f"  {lab:18} {pt[0]:.3f} [{lo[0]:.3f},{hi[0]:.3f}]  (n facing {int(d0.opp_b2b.sum())})")

# Goalies on the 2nd night: who starts, and each starter against his own other starts.
import json
from fe import fe_poisson
d = json.load(open(f'{DIR}/nhl/goalie-rows.json')); G = pd.DataFrame(d['rows'], columns=d['fields'])
G = G[(G.starter == 1) & (G.toi >= 40) & (G.gameId // 10000 % 100 == 2)].copy()
G = G.merge(pd.read_csv(f'{DIR}/nhl/b2b.csv')[['gameId', 'team', 'b2b', 'opp_b2b']].drop_duplicates(), on=['gameId', 'team'], how='inner')
top = G.groupby(['team', 'playerId']).size().rename('starts').reset_index().sort_values('starts', ascending=False).drop_duplicates('team').set_index('team').playerId
G['no1'] = (G.playerId == G.team.map(top)).astype(int); G['home'] = (G.venue == 'H').astype(int); gid = pd.factorize(G.playerId)[0]
print(f"\nGoalie starts {len(G)}, {int(G.b2b.sum())} on the 2nd night; the team's No. 1 in net: rested {G[G.b2b==0].no1.mean():.0%}, 2nd night {G[G.b2b==1].no1.mean():.0%}")
pc = lambda b: (np.exp(b) - 1) * 100
for lab, y, off in [('saves', G.sv.values.astype(float), None), ('shots against', G.sa.values.astype(float), None), ('goals against a shot', G.ga.values.astype(float), np.log(G.sa.clip(lower=1).values.astype(float)))]:
    X = np.c_[G.b2b, G.home, G.opp_b2b]
    pt, lo, hi = boot(lambda idx: fe_poisson(y[idx], X[idx], gid[idx], offset=None if off is None else off[idx]), G.date.values, reps=300)
    print(f"  {lab:20} own 2nd night {pc(pt[0]):+5.1f}% [{pc(lo[0]):+.1f},{pc(hi[0]):+.1f}]")
sv = lambda t: 1 - t.ga.sum() / t.sa.sum()
b = G[G.b2b == 1]; n = G[G.b2b == 0]
print(f"  save %: 2nd night {sv(b):.3f} (No. 1 {sv(b[b.no1==1]):.3f}, other {sv(b[b.no1==0]):.3f}); rested {sv(n):.3f}")
