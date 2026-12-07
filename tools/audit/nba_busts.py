#!/usr/bin/env python3
"""The unders, reverse-engineered (the mirror of nba_blowups.py, on its --out pickles): the games a player fell well short
of the board (at most 60% of it and 6 points / 3 rebounds / 3 assists / 2 threes under), where the shortfall came from,
and which things known before the tip were more common than in all games. Prints the conditions that repeat in every
pickle given. python3 -I tools/audit/nba_busts.py <blowups-2025.pkl> <blowups-2026.pkl>"""
import sys
import pandas as pd, numpy as np
TH = {'pts': 6, 'reb': 3, 'ast': 3, 'tpm': 2}; FLOOR = {'pts': 10, 'reb': 5, 'ast': 4, 'tpm': 2}
out = {}
for f in sys.argv[1:]:
    R = pd.read_pickle(f); R = R[R.market.isin(TH)].copy(); R['th'] = R.market.map(TH)
    R = R[R.exp >= R.market.map(FLOOR)]                                   # a number worth an under
    R['bust'] = (R.actual <= 0.6 * R.exp) & (R.exp - R.actual >= R.th)
    print(f"\n##### {f}")
    for m in TH:
        X = R[R.market == m]; B = X[X.bust]; base = X.bust.mean()
        print(f"\n=== {m}: {len(B)} of {len(X)} ({100 * base:.1f}%) | board {B.exp.mean():.1f}, got {B.actual.mean():.1f}")
        print(f"  minutes {B.minTonight.mean():.1f} -> {B.actualMin.mean():.1f} ({B.minOver.mean():+.1f}); of the {B.res.mean():+.1f}, minutes gave {B.fromMin.mean():+.1f}, his rate {B.fromRate.mean():+.1f}")
        print(f"  played 6+ minutes under the board: {100 * (B.minOver <= -6).mean():.0f}% (all games {100 * (X.minOver <= -6).mean():.0f}%); 10+ under: {100 * (B.minOver <= -10).mean():.0f}% ({100 * (X.minOver <= -10).mean():.0f}%); within 3: {100 * (B.minOver.abs() < 3).mean():.0f}%")
        print(f"  the game: lost or won by 15+ {100 * (B.margin.abs() >= 15).mean():.0f}% ({100 * (X.margin.abs() >= 15).mean():.0f}%); 5+ fouls {100 * (B.pf >= 5).mean():.0f}% ({100 * (X.pf >= 5).mean():.0f}%)")
        if m == 'pts': print(f"  shots a minute {(B.fga / B.actualMin.clip(lower=1)).mean():.2f} (all {(X.fga / X.actualMin.clip(lower=1)).mean():.2f}); made {100 * B.fgm.sum() / max(B.fga.sum(), 1):.0f}% ({100 * X.fgm.sum() / X.fga.sum():.0f}%)")
        if m == 'tpm': print(f"  attempts {B.tpa.mean():.1f} (all {X.tpa.mean():.1f}); made {100 * B.actual.sum() / max(B.tpa.sum(), 1):.0f}% ({100 * X.actual.sum() / max(X.tpa.sum(), 1):.0f}%)")
        if m == 'reb': print(f"  missed shots in the game {B.rebch.mean():.1f} (all {X.rebch.mean():.1f})")
        same = lambda n: ((X.grp == 'B') & (X.outB >= n)) | ((X.grp == 'G') & (X.outG >= n)) | ((X.grp == 'W') & (X.outW >= n))
        sc = lambda c: X[c].fillna(0)
        conds = {
            'starter': X.start == 1, 'bench': X.start == 0, 'promoted to the five': X.role == 'promoted', 'moved to the bench': X.role == 'demoted',
            'big': X.grp == 'B', 'guard': X.grp == 'G', 'wing': X.grp == 'W',
            'board minutes 32+': X.minTonight >= 32, 'board minutes under 24': X.minTonight < 24,
            'board minutes over his last five by 2+': X.minTonight > X.prevMin + 2, 'board minutes under his last five by 2+': X.minTonight < X.prevMin - 2,
            'back from 3+ games out': sc('scen_back') < 0, 'a teammate of his group back': sc('scen_returns') < 0, 'back-to-back, 32+ minutes': sc('scen_b2b') < 0,
            'full rotation dressed': sc('scen_deep') < 0, 'short-handed': sc('scen_short') > 0,
            'favourite by 10+': X.spread <= -10, 'favourite by 6-10': (X.spread <= -6) & (X.spread > -10), 'underdog by 10+': X.spread >= 10, 'underdog by 6-10': (X.spread >= 6) & (X.spread < 10), 'close line (within 3)': X.spread.abs() <= 3,
            'total 235+': X.total >= 235, 'total under 222': X.total < 222,
            'his team: nobody out': X.outN == 0, 'his team: 3+ out': X.outN >= 3, 'nobody of his group out': ~same(1) & X.outN.notna(), '2+ of his group out': same(2),
            'opponent: 3+ out': X.o_outN >= 3, 'opponent: nobody out': X.o_outN == 0,
            'out lift on the board (1.05+)': X.outM >= 1.05, 'team ceiling cut (under 0.97)': X.teamScale < 0.97,
            'board matchup 1.05+': X.matchup >= 1.05, 'board matchup under 0.95': X.matchup < 0.95,
            'opponent bottom fifth: pace': X.opp_poss <= X.opp_poss.quantile(0.2), 'opponent bottom fifth: allows (points)': X.opp_pts_allowed <= X.opp_pts_allowed.quantile(0.2),
            'opponent bottom fifth: rebounds allowed': X.opp_reb_allowed <= X.opp_reb_allowed.quantile(0.2), 'opponent bottom fifth: assists allowed': X.opp_ast_allowed <= X.opp_ast_allowed.quantile(0.2),
            'opponent bottom fifth: threes allowed (attempts)': X.opp_tpa_allowed <= X.opp_tpa_allowed.quantile(0.2),
            'board over his season average by 15%+': X.exp >= 1.15 * X.ownSeason, 'board under his season average by 15%+': X.exp <= 0.85 * X.ownSeason,
            'last five over his season by 20%+ (hot)': X.ownL5 >= 1.2 * X.ownSeason, 'last five under his season by 20%+ (cold)': X.ownL5 <= 0.8 * X.ownSeason,
            'company unlike his recent games': X.recent_sim < 0.75, 'home': X.venue == 'H', 'fewer than 10 games this season': X.prevN < 10,
            'wide range (his spread top fifth for the number)': (X.sd / X.exp) >= (X.sd / X.exp).quantile(0.8),
        }
        for k, mk in conds.items():
            mk = mk.fillna(False).astype(bool); n = int(mk.sum())
            if n < 60: continue
            r = X[mk].bust.mean(); se = (base * (1 - base) / n) ** .5
            out.setdefault((m, k), []).append((r / base, n, int(X[mk].bust.sum()), (r - base) / se, X[mk].res.mean(), 100 * r, 100 * base))
print('\n\n##### What was known before the tip: the conditions that lean the same way in every season given (|z| 1.5+ in one, same side in all)')
for m in TH:
    print(f"\n=== {m}")
    rows = [(k, v) for (mm, k), v in out.items() if mm == m and len(v) == len(sys.argv) - 1 and (all(x[0] > 1.05 for x in v) or all(x[0] < 0.95 for x in v)) and max(abs(x[3]) for x in v) >= 1.5 and min(abs(x[3]) for x in v) >= 0.8]
    for k, v in sorted(rows, key=lambda r: -np.mean([x[0] for x in r[1]])):
        print(f"  {k:48s} " + ' | '.join(f"{x[5]:4.1f}% vs {x[6]:4.1f}% (x{x[0]:.2f}, n={x[1]}, z {x[3]:+.1f}, avg miss {x[4]:+.2f})" for x in v))
