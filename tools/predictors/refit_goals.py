"""Refit the board's goal formula (lib/nhl-data/picks-pure.js `project`) on this season alone, with the site's own
definitions, walked forward a week at a time against today's GOALS_FIT.
  python3 -I tools/predictors/refit_goals.py .nhl-data/predictors <out frame.pkl>   (after tools/predictors/run.sh 2026)
"""
import sys, glob, json, math, warnings
from collections import defaultdict
import numpy as np, pandas as pd, statsmodels.api as sm
warnings.filterwarnings('ignore')
root = sys.argv[1]
POS = ['C', 'LW', 'RW', 'D']
LEAGUE_G = {'C': 0.23, 'LW': 0.21, 'RW': 0.215, 'D': 0.077}
OLD = dict(const=-1.0539, g=0.3735, iscf=0.4356, sog=0.4007, home=0.0682, pos=0.4448, b2b=-0.0677)
SHRINK = 8; K_OPP = 5
lg = lambda v: math.log(max(v, 0.05))
games = []
for f in sorted(glob.glob(f'{root}/2026/games-pos/*.json')): games += [g for g in json.load(open(f))['games'] if g.get('gameType', 2) == 2]
games.sort(key=lambda g: (g['date'], g['id']))
by_date = defaultdict(list)
for g in games: by_date[g['date']].append(g)
own = defaultdict(list); last5 = defaultdict(list)
cell = defaultdict(lambda: [0.0, 0.0, 0, set()])   # (opp, pos) -> iscf, g, skater-games, game ids
last_game = {}
rows = []
for d in sorted(by_date):
    # this season's table as of the morning: per skater-game at the position, and the league's mean per position
    lgm = {}
    for pos in POS:
        vals = [(c[0] / c[2], c[1] / c[2]) for (t, p), c in cell.items() if p == pos and c[2]]
        lgm[pos] = (np.mean([v[0] for v in vals]), np.mean([v[1] for v in vals])) if vals else (None, None)
    prev_day = (pd.Timestamp(d) - pd.Timedelta(days=1)).strftime('%Y-%m-%d')
    for g in by_date[d]:
        for s in g['skaters']:
            if s['pos'] not in POS: continue
            h = own[s['id']]; n = len(h)
            if n < 5: continue
            c = cell.get((s['opp'], s['pos']))
            if not c or not c[2] or lgm[s['pos']][0] is None: continue
            m = lambda k: np.mean([x[k] for x in h])
            gr = m('g'); w = n / (n + SHRINK); g_rate = w * gr + (1 - w) * LEAGUE_G[s['pos']]
            games_c = len(c[3]); L_iscf = lgm[s['pos']][0]
            opp_iscf = c[0] / c[2]
            ratio = ((opp_iscf * games_c + L_iscf * K_OPP) / (games_c + K_OPP)) / L_iscf
            pp = [x['ppSog'] for x in h if x.get('ppSog') is not None]
            rows.append(dict(date=d, pid=s['id'], name=s['name'], team=s['team'], opp=s['opp'], pos=s['pos'], y=s['g'] or 0,
                             f_g=math.log(g_rate + 0.05), f_iscf=lg(m('iscf')), f_sog=lg(m('sog')), f_toi5=lg(np.mean([x['toi'] for x in h[-5:]])), f_toi=lg(m('toi')),
                             f_pp=lg(np.mean(pp)) if len(pp) >= 5 else lg(0.0), home=int(s['venue'] == 'H'), b2b=int(last_game.get(s['team']) == prev_day),
                             f_opp=math.log(min(1.6, max(0.6, ratio))), isD=int(s['pos'] == 'D'),
                             f_posg_old=math.log(max(c[1] / c[2], 0) + 0.1)))
    for g in by_date[d]:
        for s in g['skaters']:
            if s['pos'] not in POS: continue
            own[s['id']].append(dict(g=s['g'] or 0, iscf=s.get('iscf') or 0, sog=s['sog'] or 0, toi=s['toi'] or 0, ppSog=s.get('ppSog')))
            c = cell[(s['opp'], s['pos'])]; c[0] += s.get('iscf') or 0; c[1] += s['g'] or 0; c[2] += 1; c[3].add(g['id'])
        last_game[g['away']['abbrev']] = d; last_game[g['home']['abbrev']] = d
df = pd.DataFrame(rows); df['y1'] = (df.y > 0).astype(int)
df['old'] = np.exp(OLD['const'] + OLD['g'] * df.f_g + OLD['iscf'] * df.f_iscf + OLD['sog'] * df.f_sog + OLD['home'] * df.home + OLD['pos'] * df.f_posg_old + OLD['b2b'] * df.b2b)
print(f'skater-games {len(df)} ({df.date.min()} .. {df.date.max()}), scored {df.y1.mean():.3f}')
SETS = {
    'refit, today\'s inputs': ['f_g', 'f_iscf', 'f_sog', 'home', 'b2b', 'f_posg_old'],
    'rates + minutes + chances allowed': ['f_g', 'f_iscf', 'f_sog', 'f_toi5', 'f_toi', 'home', 'b2b', 'f_opp', 'isD'],
    '... + PP shots': ['f_g', 'f_iscf', 'f_sog', 'f_toi5', 'f_toi', 'f_pp', 'home', 'b2b', 'f_opp', 'isD'],
}
weeks = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-04']
pred = {k: pd.Series(np.nan, index=df.index) for k in SETS}
for a, b in zip(weeks[:-1], weeks[1:]):
    tr = df[df.date < a]; te = df[(df.date >= a) & (df.date < b)]
    for k, cols in SETS.items():
        m = sm.GLM(tr.y, sm.add_constant(tr[cols]), family=sm.families.Poisson()).fit()
        pred[k].loc[te.index] = m.predict(sm.add_constant(te[cols], has_constant='add')).values
t = df[df.date >= '2026-11-01'].copy()
def grade(lam, name):
    p = 1 - np.exp(-lam); y = t.y1
    ll = -np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)); br = np.mean((p - y) ** 2)
    tt = t.assign(p=p)
    t10 = tt.groupby('date', group_keys=False).apply(lambda x: x.nlargest(10, 'p')).y1.mean()
    t20 = tt.groupby('date', group_keys=False).apply(lambda x: x.nlargest(20, 'p')).y1.mean()
    hi = tt[tt.p >= .3]
    print(f'| {name} | {ll:.4f} | {br:.4f} | {t10:.1%} | {t20:.1%} | {len(hi)} · {hi.p.mean():.0%} · {hi.y1.mean():.0%} | {p.mean():.1%} |')
print(f'\nGraded Nov 1 - Dec 3 ({len(t)} skater-games, {t.date.nunique()} nights, {t.y1.mean():.1%} scored); each week fitted on this season\'s nights before it')
print('| Goal formula | log loss | Brier | top 10 a night scored | top 20 | rated 30%+: n · said · scored | avg said |')
print('| --- | --- | --- | --- | --- | --- | --- |')
grade(t.old.values, "today's GOALS_FIT (fitted on 2024-26)")
for k in SETS: grade(pred[k].loc[t.index].values, k)
for k in ('rates + minutes + chances allowed', '... + PP shots'):
    m = sm.GLM(df.y, sm.add_constant(df[SETS[k]]), family=sm.families.Poisson()).fit()
    print(f'\nFit on the whole season, {k}:')
    print('  ' + ' · '.join(f'{c} {m.params[c]:+.4f} (z {m.tvalues[c]:+.1f})' for c in m.params.index))
x = df[(df.date == '2026-12-03') & (df.team == 'NYR') & (df.pos != 'D')].copy()
m = sm.GLM(df[df.date < '2026-12-03'].y, sm.add_constant(df[df.date < '2026-12-03'][SETS['rates + minutes + chances allowed']]), family=sm.families.Poisson()).fit()
x['new'] = 1 - np.exp(-m.predict(sm.add_constant(x[SETS['rates + minutes + chances allowed']], has_constant='add')))
x['today'] = 1 - np.exp(-x.old)
print('\nNYR vs SJS Dec 3 (fitted through Dec 2):'); print(x.sort_values('new', ascending=False)[['name', 'pos', 'y', 'today', 'new']].round(2).head(7).to_string(index=False))
df.to_pickle(sys.argv[2])
