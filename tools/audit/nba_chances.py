#!/usr/bin/env python3
"""Rebound chances and potential assists (PropFinder's game rows: rebCh, potAst) against the board.
"The volume is there, he just had a bad night": his last five games' chances at his own conversion against what he
got ("left" a game), and his chances a minute against his season's. Joined to the replay's rows by name and date.
python3 -I tools/audit/nba_chances.py --logs .nhl-data/audit/pf/logs.json --rows <rows.csv> [--rows <rows.csv>]"""
import json, sys, argparse, re, unicodedata
import pandas as pd, numpy as np
ap = argparse.ArgumentParser(); ap.add_argument('--logs'); ap.add_argument('--rows', action='append'); ap.add_argument('--out', default=None)
a = ap.parse_args()
norm = lambda s: re.sub(r'[^a-z ]', '', unicodedata.normalize('NFKD', str(s)).encode('ascii', 'ignore').decode().lower()).strip()
L = []
for p in json.load(open(a.logs)).values():
    for g in p['logs']:
        if g.get('type') != 'REG' or not (g.get('min') or 0) > 0: continue
        L.append(dict(key=norm(p['name']), date=g['date'], day=g.get('day') or g['date'], season=g['season'], min=g['min'], reb=g.get('reb') or 0, ast=g.get('ast') or 0,
                      rebCh=g.get('rebCh'), potAst=g.get('potAst'), passes=g.get('passes'), contested=g.get('contestedReb'), usg=g.get('usg')))
L = pd.DataFrame(L).drop_duplicates(['key', 'date']).sort_values(['key', 'date'])
print(len(L), 'game rows;', 'by season:', {int(s): f"{len(x)} rows, rebCh {100 * x.rebCh.notna().mean():.0f}%, potAst {100 * x.potAst.notna().mean():.0f}%" for s, x in L.groupby('season')})
ok = L[L.rebCh.notna() & (L.rebCh > 0)]; print(f"rebounds per chance {ok.reb.sum() / ok.rebCh.sum():.3f}; assists per potential assist {L[L.potAst > 0].ast.sum() / L[L.potAst > 0].potAst.sum():.3f}")
for stat, ch in (('reb', 'rebCh'), ('ast', 'potAst')):
    X = L[L[ch].notna()].copy(); g = X.groupby(['key', 'season'])
    for c in (stat, ch, 'min'):
        X['l5_' + c] = g[c].transform(lambda s: s.shift().rolling(5, min_periods=4).sum()); X['s_' + c] = g[c].transform(lambda s: s.shift().expanding(min_periods=8).sum())
    X = X.dropna(subset=['l5_' + stat, 's_' + stat])
    X['left'] = (X['l5_' + ch] * X['s_' + stat] / X['s_' + ch].clip(lower=1) - X['l5_' + stat]) / 5
    X['up'] = (X['l5_' + ch] / X.l5_min.clip(lower=1)) / (X['s_' + ch] / X.s_min.clip(lower=1)).replace(0, np.nan)
    X['conv5'] = X['l5_' + stat] / X['l5_' + ch].clip(lower=1); X['convS'] = X['s_' + stat] / X['s_' + ch].clip(lower=1)
    L = L.merge(X[['key', 'date', 'left', 'up', 'conv5', 'convS']].rename(columns={c: f'{stat}_{c}' for c in ('left', 'up', 'conv5', 'convS')}), on=['key', 'date'], how='left')
TH = {'reb': 6, 'ast': 6}
for f in a.rows:
    R = pd.read_csv(f, low_memory=False); R = R[(R.actualMin > 0) & R.market.isin(TH) & R.exp.notna()].copy(); R['key'] = R.player.map(norm)
    print('\n' + f)
    for stat in TH:
        Y = R[R.market == stat]
        # the log's date is the tip in UTC or local: try both
        M = Y.merge(L, left_on=['key', 'slate'], right_on=['key', 'day'], how='inner')
        if len(M) < 0.5 * len(Y): M = Y.merge(L, left_on=['key', 'slate'], right_on=['key', 'date'], how='inner')
        M['res'] = M.actual - M.exp; M['big'] = M.res >= TH[stat]
        print(f"  {stat}: {len(M)} of {len(Y)} board rows joined, {int(M[stat + '_left'].notna().sum())} with five earlier tracked games")
        for lab, col in ((f"left on his last five's chances (a game)", stat + '_left'), ('chances a minute, last five against his season', stat + '_up')):
            v = M[col].replace([np.inf, -np.inf], np.nan); okm = v.notna()
            if okm.sum() < 200: continue
            q = pd.qcut(v[okm], 5, labels=False, duplicates='drop').reindex(M.index)
            print(f"    {lab}: slope of the board's miss {np.polyfit(v[okm], M.res[okm], 1)[0]:+.3f}")
            for k in sorted(q.dropna().unique()):
                m = okm & (q == k); print(f"       fifth {int(k) + 1}: {v[m].mean():+.2f} -> board {M.exp[m].mean():.2f}, got {M.actual[m].mean():.2f}, miss {M.res[m].mean():+.2f} ± {M.res[m].std() / m.sum() ** .5:.2f} (n={m.sum()}), big games {100 * M.big[m].mean():.1f}%")
        if a.out: M.to_pickle(a.out + f"-{stat}.pkl")
