"""His minutes by scenario (Vincent, 2026-12-07, of Aday Mara's 26 minutes at 20 said: "we need to be better at predicting
minutes like this. Look at the past, think of scenarios").

Every player-game of ESPN's box scores (`nba-fetch.mjs`'s games/) with what was known before it, the starters as tonight's five
and the players who did not play as tonight's outs (what the report and the confirmed lineup say by the tip), beside the
board's own minutes from the replay's rows (`nba-audit.mjs` → -rows.csv, `minTonight`). Writes the player-games as a pickle and
prints, per season: the board's miss by scenario, and a model fitted on the first season scored on the second.

  python3 -I tools/audit/nba_minutes_scenarios.py --season .nhl-data/audit/nba25:.nhl-data/audit/out25/nba-2026-04-12-rows.csv \
      --season .nhl-data/audit/nba:.nhl-data/audit/out/nba-2026-12-05-rows.csv --out .nhl-data/audit/out/minutes-scenarios.pkl
"""
import argparse, glob, json, os
from collections import defaultdict
import numpy as np, pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument('--season', action='append', required=True, help='<raw dir>:<rows csv>, the fit season first')
ap.add_argument('--out', default=None)
args = ap.parse_args()

HL = 3.0          # the board's decay of his minutes (games)
ROT = 12.0        # a rotation player: his decayed minutes


def num(v):
    try: return float(v)
    except (TypeError, ValueError): return 0.0


def load(raw):
    games = []
    for f in glob.glob(os.path.join(raw, 'games', '*.json')):
        j = json.load(open(f)); c = j['header']['competitions'][0]
        if j['header']['season'].get('type') != 2 or not c['status']['type'].get('completed'): continue
        pc = (j.get('pickcenter') or [{}])[0]
        home = next(x for x in c['competitors'] if x['homeAway'] == 'home'); away = next(x for x in c['competitors'] if x['homeAway'] == 'away')
        spread = pc.get('spread')   # the home team's
        g = {'id': j['header']['id'], 'date': c['date'], 'total': pc.get('overUnder'), 'teams': {}}
        for t in j['boxscore'].get('players', []):
            s = (t.get('statistics') or [None])[0]
            if not s: continue
            L = s['labels']; ab = t['team']['abbreviation']
            is_home = t['team']['id'] == home['team']['id']
            ps = []
            for a in s['athletes']:
                if not a.get('athlete', {}).get('id'): continue
                st = a.get('stats') or []
                mins = num(st[L.index('MIN')]) if st else 0.0
                ps.append({'id': a['athlete']['id'], 'name': a['athlete']['displayName'], 'pos': (a['athlete'].get('position') or {}).get('abbreviation'),
                           'min': mins, 'start': bool(a.get('starter')), 'reb': num(st[L.index('REB')]) if st else 0.0,
                           'pts': num(st[L.index('PTS')]) if st else 0.0, 'ast': num(st[L.index('AST')]) if st else 0.0})
            g['teams'][ab] = {'players': ps, 'spread': (spread if is_home else -spread) if spread is not None else None,
                              'margin': (num(home['score']) - num(away['score'])) * (1 if is_home else -1)}
        if len(g['teams']) == 2: games.append(g)
    games.sort(key=lambda g: g['date'])
    return games


def dec_of(mins):
    """His minutes decayed at HL games, newest last."""
    if not mins: return None
    w = 0.5 ** (np.arange(len(mins))[::-1] / HL)
    return float((np.array(mins) * w).sum() / w.sum())


def build(raw, label):
    games = load(raw)
    hist = defaultdict(list)        # player → [{g: team game index, min, start, reb}] (games he played)
    team_n = defaultdict(int)       # team → games played
    team_last = {}                  # team → last game's date
    last_team = {}                  # player → his team
    seen = defaultdict(dict)        # team → {player: last team-game index he played}
    played_idx = defaultdict(lambda: defaultdict(set))   # team → player → set of team-game indexes he played
    rows = []
    for g in games:
        day = pd.Timestamp(g['date']).tz_convert('America/New_York').date()
        for ab, t in g['teams'].items():
            n = team_n[ab]
            b2b = ab in team_last and (day - team_last[ab]).days == 1
            active = {p['id']: p for p in t['players'] if p['min'] > 0}
            # The team's rotation before tonight: who played for it in its last 15 games (or is on it), his decayed minutes.
            pool = {}
            for pid, lastg in seen[ab].items():
                if last_team.get(pid) != ab or n - lastg > 25: continue
                h = hist[pid]
                d = dec_of([x['min'] for x in h[-10:]])
                if d is None: continue
                mp = sum(x['min'] for x in h[-20:]) or 1
                rr = sum(x['reb'] for x in h[-20:]) / mp
                pool[pid] = {'dec': d, 'missed': n - 1 - lastg, 'pos': h[-1]['pos'], 'big': h[-1]['pos'] == 'C' or (h[-1]['pos'] == 'F' and rr >= 0.22),
                             'share': np.mean([x['start'] for x in h[-10:]])}
            grp = lambda x: 'B' if x['big'] else ('G' if x['pos'] == 'G' else 'W')
            outs = {pid: x for pid, x in pool.items() if pid not in active and x['dec'] >= ROT}
            backs = {pid: x for pid, x in pool.items() if pid in active and x['missed'] >= 1 and x['dec'] >= ROT}
            avail = sum(1 for pid, x in pool.items() if pid in active and x['dec'] >= ROT)
            for pid, p in active.items():
                me = pool.get(pid); h = hist[pid]
                if not me or len(h) < 3: continue
                mins = [x['min'] for x in h]
                mygrp = grp(me)
                new_same = sum(x['dec'] for q, x in outs.items() if x['missed'] == 0 and grp(x) == mygrp)
                new_other = sum(x['dec'] for q, x in outs.items() if x['missed'] == 0 and grp(x) != mygrp)
                old_same = sum(x['dec'] for q, x in outs.items() if x['missed'] >= 1 and grp(x) == mygrp)
                old_other = sum(x['dec'] for q, x in outs.items() if x['missed'] >= 1 and grp(x) != mygrp)
                ret_same = sum(x['dec'] for q, x in backs.items() if q != pid and grp(x) == mygrp)
                ret_other = sum(x['dec'] for q, x in backs.items() if q != pid and grp(x) != mygrp)
                # The scenario's own past: his minutes in the team's games the biggest out player of his group missed, and the
                # ones he played (this season, on this team), when tonight that player is out.
                wo = wi = None; wo_n = wi_n = 0
                same_out = sorted([(x['dec'], q) for q, x in outs.items() if grp(x) == mygrp], reverse=True)
                any_out = sorted([(x['dec'], q) for q, x in outs.items()], reverse=True)
                key_out = (same_out or any_out or [(0, None)])[0][1]
                if key_out:
                    theirs = played_idx[ab][key_out]
                    a = [x['min'] for x in h if x['team'] == ab and x['g'] not in theirs]; b = [x['min'] for x in h if x['team'] == ab and x['g'] in theirs]
                    wo_n, wi_n = len(a), len(b)
                    wo = float(np.mean(a[-10:])) if a else None; wi = float(np.mean(b[-10:])) if b else None
                share = float(np.mean([x['start'] for x in h[-10:]]))
                role = 'promoted' if p['start'] and share < 0.5 else 'demoted' if not p['start'] and share >= 0.5 else 'starter' if p['start'] else 'bench'
                rows.append({
                    'season': label, 'game': g['id'], 'date': str(day), 'team': ab, 'espnId': str(pid), 'player': p['name'], 'grp': mygrp, 'n': len(h),
                    'min': p['min'], 'reb': p['reb'], 'pts': p['pts'], 'ast': p['ast'],
                    'dec': me['dec'], 'l10': float(np.mean(mins[-10:])), 'last': mins[-1], 'szn': float(np.mean(mins)), 'mx10': float(np.max(mins[-10:])),
                    'sd10': float(np.std(mins[-10:])), 'share': share, 'start': int(p['start']), 'role': role,
                    'missed': me['missed'], 'new_same': new_same, 'new_other': new_other, 'old_same': old_same, 'old_other': old_other,
                    'ret_same': ret_same, 'ret_other': ret_other, 'avail': avail, 'n_out': len(outs), 'b2b': int(b2b),
                    'spread': t['spread'], 'total': g['total'], 'margin': t['margin'],
                    'wo': wo, 'wi': wi, 'wo_n': wo_n, 'wi_n': wi_n, 'key_same': int(bool(same_out)),
                })
        for ab, t in g['teams'].items():
            n = team_n[ab]
            for p in t['players']:
                if p['min'] > 0:
                    hist[p['id']].append({'g': n, 'team': ab, 'min': p['min'], 'start': p['start'], 'reb': p['reb'], 'pos': p['pos']})
                    seen[ab][p['id']] = n; last_team[p['id']] = ab; played_idx[ab][p['id']].add(n)
            team_n[ab] = n + 1; team_last[ab] = pd.Timestamp(g['date']).tz_convert('America/New_York').date()
    return pd.DataFrame(rows)


frames = []
for i, spec in enumerate(args.season):
    raw, rows_csv = spec.split(':')
    d = build(raw, i)
    b = pd.read_csv(rows_csv, low_memory=False)
    b = b[b.market == 'pts'][['game', 'espnId', 'minTonight', 'minBase', 'role']].rename(columns={'role': 'boardRole', 'minTonight': 'board'})
    b['game'] = b.game.astype(str); b['espnId'] = b.espnId.astype(str)
    d = d.merge(b, on=['game', 'espnId'], how='left')
    frames.append(d)
D = pd.concat(frames, ignore_index=True)
if args.out: D.to_pickle(args.out)
print(D.groupby('season').agg(n=('min', 'size'), board=('board', 'count'), mins=('min', 'mean')))

# ---- 1. the board's miss by scenario (the players the replay rated, 5+ games this season) ----
D = D[D.board.notna() & (D.board > 0) & (D.n >= 5)].copy()
D['res'] = D['min'] - D.board
def line(name,m):
    out=f"{name:46s}"
    for s in (0,1):
        g=D[m&(D.season==s)]
        if len(g)<15: out+=f" | n={len(g):5d} {'':31s}"; continue
        out+=f" | n={len(g):5d} said {g.board.mean():5.1f} got {g['min'].mean():5.1f} {g.res.mean():+5.2f}±{g.res.std()/len(g)**.5:.2f}"
    print(out)
T=pd.Series(True,index=D.index); bench=D.start==0; st=D.start==1
print(f"{'scenario':46s} | 2025-26 {'':34s} | 2026-27"); line('all',T); line('starters',st); line('bench',bench)
print('-- a rotation player of his group newly out (played the last game)')
for lo,hi in [(0,0.1),(12,25),(25,40),(40,200)]:
    m=(D.new_same>=lo)&(D.new_same<hi); line(f' new same-group out {lo}-{hi} min, bench',m&bench); line(f' new same-group out {lo}-{hi} min, starter',m&st)
print('-- newly out, another group'); 
for lo,hi in [(12,30),(30,60),(60,300)]: m=(D.new_other>=lo)&(D.new_other<hi)&(D.new_same==0); line(f' new other-group out {lo}-{hi}, bench',m&bench); line(f' new other-group out {lo}-{hi}, starter',m&st)
print('-- out for a while at his group (missed the last game too)')
for lo,hi in [(12,30),(30,60),(60,300)]: m=(D.old_same>=lo)&(D.old_same<hi)&(D.new_same==0); line(f' old same-group out {lo}-{hi}, bench',m&bench); line(f' old same-group out {lo}-{hi}, starter',m&st)
print('-- a rotation player of his group back tonight')
for lo,hi in [(12,25),(25,200)]: m=(D.ret_same>=lo)&(D.ret_same<hi); line(f' same-group back {lo}-{hi}, bench',m&bench); line(f' same-group back {lo}-{hi}, starter',m&st)
m=(D.ret_same>=12)&(D.old_same>=25); line(' same-group back, others of it still out, bench',m&bench)
m=(D.ret_same>=12)&(D.old_same<12); line(' same-group back, group whole, bench',m&bench)
print('-- his own return'); 
for lo,hi in [(1,3),(3,10),(10,99)]: m=(D.missed>=lo)&(D.missed<hi); line(f' he missed {lo}-{hi-1} games, starter',m&st); line(f' he missed {lo}-{hi-1} games, bench',m&bench)
print('-- short-handed (rotation players dressed)')
for a in [(0,7),(7,8),(8,9),(9,10),(10,99)]: m=(D.avail>=a[0])&(D.avail<a[1]); line(f' {a[0]}-{a[1]-1} rotation players, bench',m&bench); line(f' {a[0]}-{a[1]-1} rotation players, starter',m&st)
print('-- back-to-back'); line(' b2b starter 32+',(D.b2b==1)&st&(D.board>=32)); line(' b2b bench',(D.b2b==1)&bench); line(' rest, starter 32+',(D.b2b==0)&st&(D.board>=32))
print('-- the spread'); sp=D.spread
for nm,m in [('fav by 10+',sp<=-10),('fav 5-9.5',(sp>-10)&(sp<=-5)),('within 4.5',sp.abs()<5),('dog 5-9.5',(sp>=5)&(sp<10)),('dog by 10+',sp>=10)]:
    line(f' {nm}, starter 30+',m&st&(D.board>=30)); line(f' {nm}, bench',m&bench)
print('-- role'); 
for r in ['promoted','demoted']:
    m=D.role==r; line(f' {r}',m); line(f' {r}, same-group out 25+ (new or old)',m&((D.new_same+D.old_same)>=25)); line(f' {r}, same-group whole',m&((D.new_same+D.old_same)<12))
print('-- his last game against his decayed minutes'); d=D['last']-D.dec
for nm,m in [('last 6+ over',d>=6),('last 3-6 over',(d>=3)&(d<6)),('last 3-6 under',(d<=-3)&(d>-6)),('last 6+ under',d<=-6)]: line(f' {nm}',m)
print('-- the scenario seen before: the key out player of his group, his minutes without him (3+ such games)')
m=(D.key_same==1)&(D.wo_n>=3)&(D.wi_n>=3); g=D[m]; 
for s in (0,1):
    x=g[g.season==s]; print(f"  season {s}: n={len(x)} board {x.board.mean():.1f} without-him avg {x.wo.mean():.1f} with-him avg {x.wi.mean():.1f} got {x['min'].mean():.1f} | MAE board {(x['min']-x.board).abs().mean():.2f} wo {(x['min']-x.wo).abs().mean():.2f} half {(x['min']-(x.board+x.wo)/2).abs().mean():.2f}")
    for lo,hi in [(-99,-3),(-3,3),(3,6),(6,99)]:
        y=x[((x.wo-x.board)>=lo)&((x.wo-x.board)<hi)]; print(f"    without-him minus board {lo}..{hi}: n={len(y)} board {y.board.mean():.1f} wo {y.wo.mean():.1f} got {y['min'].mean():.1f} res {y.res.mean():+.2f}")

# ---- 2. the correction: least squares on the board's miss, fitted on the first season and scored on the second,
#         then on both (the cocktail's `scenario.w`); each part's average is the `center` of the parts the stats follow ----
from sklearn.linear_model import LinearRegression
b = (D.start == 0).astype(int); s = D.start
X=pd.DataFrame({
 'back1':((D.missed>=1)&(D.missed<3)).astype(int), 'back3':((D.missed>=3)&(D.missed<10)).astype(int), 'back10':(D.missed>=10).astype(int),
 'short_b':(9-D.avail).clip(lower=0,upper=4)*b, 'short_s':(9-D.avail).clip(lower=0,upper=4)*s, 'deep_b':(D.avail-9).clip(lower=0,upper=3)*b, 'deep_s':(D.avail-9).clip(lower=0,upper=3)*s,
 'newSame_b':D.new_same.clip(upper=60)/10*b, 'newSame_s':D.new_same.clip(upper=60)/10*s, 'retSame_b':D.ret_same.clip(upper=60)/10*b, 'retSame_s':D.ret_same.clip(upper=60)/10*s,
 'b2b_hi':D.b2b*(D.board>=32), 'fav10_s':((D.spread<=-10)&(s==1)).astype(int), 'dog10_s':((D.spread>=10)&(s==1)).astype(int), 'dog10_b':((D.spread>=10)&(b==1)).astype(int),
 'hi':(D.board-30).clip(lower=0), 'lastd':(D['last']-D.dec).clip(-12,12), 'bench':b,
},index=D.index).astype(float)
A=D.season==0; B=D.season==1
m=LinearRegression().fit(X[A],D.res[A])
print('intercept',round(m.intercept_,2)); print({c:round(v,2) for c,v in zip(X.columns,m.coef_)})
D['d']=m.predict(X); D['adj']=D.board+D.d
for nm,k in (('2025-26 in sample',A),('2026-27 held out',B)):
    g=D[k]; print(f"{nm}: minutes MAE board {g.res.abs().mean():.3f} -> {(g['min']-g.adj).abs().mean():.3f}; level only {(g.res-D.res[A].mean()).abs().mean():.3f}")
# refit on both seasons for the shipped numbers
m2=LinearRegression().fit(X,D.res); print('both seasons: intercept',round(m2.intercept_,2),{c:round(v,2) for c,v in zip(X.columns,m2.coef_)})

import json
print('scenario.w =', json.dumps({'a': round(float(m2.intercept_), 3), **{c: round(float(v), 3) for c, v in zip(X.columns, m2.coef_)}}))
c=dict(zip(X.columns,m2.coef_)); parts={'back':['back1','back3','back10'],'short':['short_b','short_s'],'deep':['deep_b','deep_s'],'out':['newSame_b','newSame_s'],'returns':['retSame_b','retSame_s'],'b2b':['b2b_hi'],'favourite':['fav10_s'],'underdog':['dog10_s','dog10_b'],'level':['hi','lastd','bench']}
print({k:round(float(sum((X[f]*c[f]).mean() for f in v)),3) for k,v in parts.items()})
