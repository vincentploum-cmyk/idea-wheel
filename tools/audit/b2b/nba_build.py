"""NBA player-games from the site's stored nights (nba/<date>/results/*.json), with each team's rest and the pre-tip book lines."""
# python3 -I tools/audit/b2b/nba_build.py [.nhl-data/b2b]   (after pull.py)
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DIR = sys.argv[1] if len(sys.argv) > 1 else ".nhl-data/b2b"
import json, os, re, unicodedata, pandas as pd
from datetime import date, timedelta
BASE = f'{DIR}/nba/results'
def norm(n):
    n = unicodedata.normalize('NFD', str(n or '')); n = ''.join(c for c in n if unicodedata.category(c) != 'Mn')
    n = re.sub(r"[.,'’`]", '', n.lower()); n = re.sub(r'\b(jr|sr|ii|iii|iv)\b', '', n); return re.sub(r'\s+', ' ', n.replace('-', ' ')).strip()
rows, games = [], []
for d in sorted(os.listdir(BASE)):
    for f in sorted(os.listdir(f'{BASE}/{d}')):
        if f.startswith('_'): continue
        g = json.load(open(f'{BASE}/{d}/{f}'))
        if not g.get('final'): continue
        games.append((d, g['id'], g['away'], g['home']))
        for p in g['players']:
            rows.append({'date': d, 'gameId': g['id'], 'team': p['team'], 'opp': g['home'] if p['team'] == g['away'] else g['away'], 'home': int(p['team'] == g['home']),
                         'espnId': p['espnId'], 'name': p['name'], 'key': norm(p['name']), 'pos': p.get('pos'), 'played': p.get('played'), 'starter': p.get('starter'),
                         **{k: p.get(k) for k in ['min', 'pts', 'reb', 'ast', 'tpm', 'tpa', 'fgm', 'fga', 'ftm', 'fta', 'stl', 'blk', 'tov', 'oreb', 'dreb']}})
df = pd.DataFrame(rows)
dates = {}
for d, gid, a, h in games:
    dates.setdefault(a, set()).add(d); dates.setdefault(h, set()).add(d)
def back(d, n): return (date.fromisoformat(d) - timedelta(days=n)).isoformat()
def rest(team, d):
    for i in range(1, 30):
        if back(d, i) in dates.get(team, ()): return i - 1
    return None
df['rest'] = [rest(t, d) for t, d in zip(df.team, df.date)]
df['opp_rest'] = [rest(t, d) for t, d in zip(df.opp, df.date)]
df['b2b'] = (df.rest == 0).astype(int); df['opp_b2b'] = (df.opp_rest == 0).astype(int)
df['g3in4'] = [int(sum(back(d, i) in dates.get(t, ()) for i in (1, 2, 3)) >= 2) for t, d in zip(df.team, df.date)]
# Pre-tip consensus lines: the last snapshot before tip per night.
lines = {}
for d in sorted(os.listdir(BASE)):
    p = f'{BASE}/{d}/_book-lines.json'
    try: bl = json.load(open(p))
    except Exception: continue
    snaps = [s for s in (bl.get('snapshots') or []) if s.get('beforeTip')]
    for s in sorted(snaps, key=lambda s: s.get('at') or ''):
        for pl in s.get('players') or []:
            for m, v in (pl.get('markets') or {}).items():
                c = v.get('consensus') or {}
                if c.get('line') is None: continue
                lines[(d, norm(pl.get('name')), m)] = (c['line'], c.get('fairOver'))
for m in ['pts', 'reb', 'ast', 'tpm', 'pra']:
    df[f'line_{m}'] = [lines.get((d, k, m), (None, None))[0] for d, k in zip(df.date, df.key)]
    df[f'fair_{m}'] = [lines.get((d, k, m), (None, None))[1] for d, k in zip(df.date, df.key)]
df['pra'] = df.pts + df.reb + df.ast
df.to_csv(f'{DIR}/nba/games.csv', index=False)
tg = df.drop_duplicates(['gameId', 'team'])
print(f"{len(df):,} player rows, {df.played.sum():,} played, {df.date.nunique()} nights {df.date.min()}..{df.date.max()}, {len(games)} games")
print(f"team-games {len(tg)}, 2nd night of a B2B {int(tg.b2b.sum())} ({tg.b2b.mean():.1%}); rest counts {tg.rest.value_counts().sort_index().head(5).to_dict()}")
print("rows with a pre-tip pts line:", int(df.line_pts.notna().sum()), " reb", int(df.line_reb.notna().sum()), " ast", int(df.line_ast.notna().sum()), " tpm", int(df.line_tpm.notna().sum()))
print("teams:", sorted(dates))
