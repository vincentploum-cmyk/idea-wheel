#!/usr/bin/env python3
"""Was the volume there on a bad night? His last five games' shots at his season's conversion against what he scored
("left" a game), and his shots a minute against his season's: does the board miss the bounce?
Reads nba_blowups.py's --out pickles. python3 -I tools/audit/nba_volume_luck.py <blowups.pkl> ..."""
import sys
import pandas as pd, numpy as np
for f in sys.argv[1:]:
    R = pd.read_pickle(f)
    P = R[R.market == 'pts'][['game', 'espnId', 'slate', 'exp', 'actual', 'actualMin', 'fga', 'fgm', 'tpa', 'fta', 'big']].rename(columns={'actual': 'pts', 'exp': 'e_pts', 'big': 'big_pts'})
    T = R[R.market == 'tpm'][['game', 'espnId', 'exp', 'actual', 'big']].rename(columns={'actual': 'tpm', 'exp': 'e_tpm', 'big': 'big_tpm'})
    X = P.merge(T, on=['game', 'espnId'], how='left').sort_values('slate'); X['tsa'] = X.fga + 0.44 * X.fta; X['fg2a'] = X.fga - X.tpa
    g = X.groupby('espnId')
    for c in ('pts', 'tsa', 'tpm', 'tpa', 'actualMin', 'fg2a'):
        X['l5_' + c] = g[c].transform(lambda s: s.shift().rolling(5, min_periods=3).sum()); X['s_' + c] = g[c].transform(lambda s: s.shift().expanding(min_periods=8).sum())
    X = X.dropna(subset=['l5_pts', 's_pts'])
    X['luck_pts'] = (X.l5_tsa * X.s_pts / X.s_tsa.clip(lower=1) - X.l5_pts) / 5
    X['luck_tpm'] = (X.l5_tpa * X.s_tpm / X.s_tpa.clip(lower=1) - X.l5_tpm) / 5
    per = lambda c: (X['l5_' + c] / X.l5_actualMin.clip(lower=1)) / (X['s_' + c] / X.s_actualMin.clip(lower=1)).replace(0, np.nan)
    X['vol_up'] = per('tsa'); X['vol3_up'] = per('tpa'); X['vol2_up'] = per('fg2a')
    print(f, len(X), 'player-games')
    tests = (('points: cold on his shots, last five (points a game left)', 'luck_pts', X.pts - X.e_pts, 'big_pts'), ('threes: cold on his attempts, last five (threes a game left)', 'luck_tpm', X.tpm - X.e_tpm, 'big_tpm'),
             ('points: shots a minute, last five against his season', 'vol_up', X.pts - X.e_pts, 'big_pts'), ('points: two-point attempts a minute, last five against his season', 'vol2_up', X.pts - X.e_pts, 'big_pts'),
             ('threes: attempts a minute, last five against his season', 'vol3_up', X.tpm - X.e_tpm, 'big_tpm'))
    for lab, col, res, big in tests:
        v = X[col].replace([np.inf, -np.inf], np.nan); ok = v.notna() & res.notna(); q = pd.qcut(v[ok], 5, labels=False, duplicates='drop').reindex(X.index)
        print(f"  {lab}: slope of the board's miss {np.polyfit(v[ok], res[ok], 1)[0]:+.3f}")
        for k in sorted(q.dropna().unique()):
            m = ok & (q == k); print(f"     fifth {int(k) + 1}: {v[m].mean():+.2f} -> board miss {res[m].mean():+.2f} ± {res[m].std() / m.sum() ** .5:.2f} (n={m.sum()}), big games {100 * X[big][m].mean():.1f}%")
