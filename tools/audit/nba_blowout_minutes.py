#!/usr/bin/env python3
"""Three reads on the minutes (on nba_blowups.py's --out pickles; ESPN's box scores and closing lines, not the site's store):
1. the line before the tip → a blowout → the starters' minutes; 2. his own minutes in blowouts so far this season, as a
split of his own; 3. his minutes by who is out on the other team. python3 -I tools/audit/nba_blowout_minutes.py <pkl> ..."""
import sys
import pandas as pd, numpy as np
for f in sys.argv[1:]:
    R = pd.read_pickle(f); X = R[R.market == 'pts'].copy().sort_values('slate'); P = R[R.market == 'pra'] if (R.market == 'pra').any() else None
    X['blow'] = X.margin.abs() >= 15; X['mres'] = X.actualMin - X.minTonight; X['res'] = X.actual - X.exp; X['aspr'] = X.spread.abs()
    print(f"\n##### {f}: {len(X)} player-games, {X.spread.notna().mean():.0%} with a line")
    print('1. The line and the blowout (a game decided by 15+)')
    for lab, lo, hi in (('0-3', 0, 3.01), ('3.5-6', 3.01, 6.01), ('6.5-9.5', 6.01, 9.99), ('10-13.5', 9.99, 13.99), ('14+', 13.99, 99)):
        g = X[(X.aspr >= lo) & (X.aspr < hi)]
        if not len(g): continue
        line = f"   spread {lab:8s} games {g.game.nunique():4d}: blowout {100 * g.drop_duplicates('game').blow.mean():3.0f}%"
        for nm, mk in (('favourite starters', (g.spread < 0) & (g.start == 1) & (g.minTonight >= 28)), ('underdog starters', (g.spread > 0) & (g.start == 1) & (g.minTonight >= 28)), ('favourite bench', (g.spread < 0) & (g.start == 0)), ('underdog bench', (g.spread > 0) & (g.start == 0))):
            y = g[mk]; line += f" | {nm}: minutes {y.minTonight.mean():.1f} -> {y.actualMin.mean():.1f} ({y.mres.mean():+.1f}), points miss {y.res.mean():+.2f} (n={len(y)})"
        print(line)
    # 2. his own blowout split, from earlier games this season
    g = X.groupby('espnId')
    def prior(mask_col, val_col, want):
        v = X[val_col].where(X[mask_col] == want); return g[val_col].transform(lambda s: 0) * 0 + v.groupby(X.espnId).transform(lambda s: s.shift().expanding().mean())
    X['m_blow'] = prior('blow', 'actualMin', True); X['m_close'] = prior('blow', 'actualMin', False)
    X['n_blow'] = X.blow.astype(float).groupby(X.espnId).transform(lambda s: s.shift().expanding().sum())
    X['cut'] = X.m_blow - X.m_close
    print('2. His own minutes in blowouts so far this season (3+ of them) against his other games, starters at 28+ board minutes')
    S = X[(X.start == 1) & (X.minTonight >= 28) & (X.n_blow >= 3) & X.cut.notna()]
    q = pd.qcut(S.cut, 4, labels=False, duplicates='drop')
    for k in sorted(q.dropna().unique()):
        y = S[q == k]; yb = y[y.blow]; yh = y[y.aspr >= 8]
        print(f"   his split {y.cut.mean():+5.1f} min (n={len(y)}): in tonight's blowouts he played {yb.mres.mean():+.1f} against the board (n={len(yb)}); with a line of 8+ {yh.mres.mean():+.1f}, points miss {yh.res.mean():+.2f} (n={len(yh)}); other games {y[y.aspr < 8].mres.mean():+.1f}")
    ok = S[S.aspr >= 8]; 
    if len(ok) > 100: print(f"   lines of 8+: slope of his minutes' miss on his own split {np.polyfit(ok.cut, ok.mres, 1)[0]:+.2f} (1 = his split comes true in full); correlation {np.corrcoef(ok.cut, ok.mres)[0, 1]:+.2f}")
    # 3. who is out on the other team
    print("3. His minutes and points against the board by who is out on the other team")
    for grp, gl in (('B', 'bigs'), ('G', 'guards'), ('W', 'wings')):
        for og, ol in (('o_outB', 'their bigs out'), ('o_outG', 'their guards out')):
            line = f"   {gl:6s} | {ol}: "
            for k, kl in ((0, '0'), (1, '1'), (2, '2+')):
                y = X[(X.grp == grp) & (X.minTonight >= 18) & ((X[og] == k) if k < 2 else (X[og] >= 2))]
                line += f"{kl}: minutes {y.mres.mean():+.2f}, points {y.res.mean():+.2f} (n={len(y)}); "
            print(line)
    y0 = X[(X.minTonight >= 18) & (X.o_outN <= 1)]; y1 = X[(X.minTonight >= 18) & (X.o_outN >= 4)]
    print(f"   everyone | other team 0-1 out: minutes {y0.mres.mean():+.2f}, points {y0.res.mean():+.2f} (n={len(y0)}); 4+ out: minutes {y1.mres.mean():+.2f}, points {y1.res.mean():+.2f} (n={len(y1)})")
