"""His games in tonight's company (Vincent, 2026-12-07: "we know players are out … those players were out before, so what was
his performance back then … basketball is about minutes, team mates you play with (role) and matchup").

For every player-game of ESPN's box scores (`nba-fetch.mjs`'s games/): each of his earlier games this season for this team
is weighed by how much its company looks like tonight's — which rotation teammates played and which sat (each by his minutes,
his own group double), whether he started as he does tonight — and his minutes and production a minute in that company are set
beside the same over all his games. The ratio (company over plain) is what tonight's company says; `--rows` joins the replayed
board's projections so the ratio can be scored on top of them (the board's matchup stays as it is).

  python3 -I tools/audit/nba_context.py --raw .nhl-data/audit/nba25 --out .nhl-data/audit/out/context-2025.pkl
"""
import argparse, glob, json, os
from collections import defaultdict
import numpy as np, pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument('--raw', required=True); ap.add_argument('--out', required=True)
args = ap.parse_args()
ROT = 12.0; HL = 3.0
STATS = ['pts', 'reb', 'ast', 'tpm']


def num(v):
    try: return float(str(v).split('-')[0])
    except (TypeError, ValueError): return 0.0


games = []
for f in glob.glob(os.path.join(args.raw, 'games', '*.json')):
    j = json.load(open(f)); c = j['header']['competitions'][0]
    if j['header']['season'].get('type') != 2 or not c['status']['type'].get('completed'): continue
    g = {'id': j['header']['id'], 'date': c['date'], 'teams': {}}
    for t in j['boxscore'].get('players', []):
        s = (t.get('statistics') or [None])[0]
        if not s: continue
        L = s['labels']; ps = []
        for a in s['athletes']:
            if not a.get('athlete', {}).get('id'): continue
            st = a.get('stats') or []
            v = (lambda k: num(st[L.index(k)]) if st else 0.0)
            ps.append({'id': a['athlete']['id'], 'name': a['athlete']['displayName'], 'pos': (a['athlete'].get('position') or {}).get('abbreviation'),
                       'min': v('MIN'), 'start': bool(a.get('starter')), 'pts': v('PTS'), 'reb': v('REB'), 'ast': v('AST'), 'tpm': v('3PT')})
        g['teams'][t['team']['abbreviation']] = ps
    if len(g['teams']) == 2: games.append(g)
games.sort(key=lambda g: g['date'])

hist = defaultdict(list); team_n = defaultdict(int); seen = defaultdict(dict); last_team = {}
played = defaultdict(lambda: defaultdict(set))
rows = []
for g in games:
    for ab, ps in g['teams'].items():
        n = team_n[ab]
        active = {p['id']: p for p in ps if p['min'] > 0}
        pool = {}
        for pid, lastg in seen[ab].items():
            if last_team.get(pid) != ab or n - lastg > 25: continue
            h = hist[pid]; mins = [x['min'] for x in h[-10:]]
            w = 0.5 ** (np.arange(len(mins))[::-1] / HL); d = float((np.array(mins) * w).sum() / w.sum())
            mp = sum(x['min'] for x in h[-20:]) or 1; rr = sum(x['reb'] for x in h[-20:]) / mp
            big = h[-1]['pos'] == 'C' or (h[-1]['pos'] == 'F' and rr >= 0.22)
            pool[pid] = {'dec': d, 'grp': 'B' if big else ('G' if h[-1]['pos'] == 'G' else 'W')}
        rot = {k: v for k, v in pool.items() if v['dec'] >= ROT}
        for pid, p in active.items():
            me = pool.get(pid); h = [x for x in hist[pid] if x['team'] == ab]
            if not me or len(h) < 5: continue
            mates = [(k, v['dec'] * (2 if v['grp'] == me['grp'] else 1)) for k, v in rot.items() if k != pid]
            if not mates: continue
            wsum = sum(w for _, w in mates)
            tonight = {k: (k in active) for k, _ in mates}
            sim = np.array([sum(w for k, w in mates if (x['g'] in played[ab][k]) == tonight[k]) / wsum for x in h])
            # the company's change against his recent games: the share of the rotation (by minutes) in another state than in his last five
            rows.append({'game': g['id'], 'espnId': str(pid), 'player': p['name'], 'team': ab, 'date': g['date'][:10], 'start': int(p['start']), 'grp': me['grp'],
                         'min': p['min'], **{s: p[s] for s in STATS}, 'sim': sim, 'role': np.array([x['start'] == p['start'] for x in h]),
                         'age': np.array([n - x['g'] for x in h], dtype=float), 'h_min': np.array([x['min'] for x in h]),
                         **{f'h_{s}': np.array([x[s] for x in h]) for s in STATS}, 'recent_sim': float(sim[-5:].mean()),
                         'outs': [k for k, _ in mates if not tonight[k]]})
    for ab, ps in g['teams'].items():
        n = team_n[ab]
        for p in ps:
            if p['min'] > 0:
                hist[p['id']].append({'g': n, 'team': ab, **{k: p[k] for k in ['min', 'start', 'pos', 'pts', 'reb', 'ast', 'tpm']}})
                seen[ab][p['id']] = n; last_team[p['id']] = ab; played[ab][p['id']].add(n)
        team_n[ab] = n + 1
D = pd.DataFrame(rows); D.to_pickle(args.out); print(len(D), 'player-games', args.out)
