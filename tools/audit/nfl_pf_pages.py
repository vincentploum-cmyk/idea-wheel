# Usage: python3 -I tools/audit/nfl_pf_pages.py <dir>  (the same inputs as nfl_pf_ratings.py).
# The matchup pages as features beside the price: each prop's feature signed for its side (+ good for the over),
# landed ~ σ(a + b·logit(price) + c·feature), overs and unders pooled; fit weeks 11-12 read 13-14 and the reverse.
import gzip, json, math, re, sys, unicodedata, collections
S = sys.argv[1]
CAT = {'receivingYards': 'rec_yds', 'receivingReceptions': 'receptions', 'rushingYards': 'rush_yds', 'rushingAttempts': 'rush_att',
       'passingYards': 'pass_yds', 'rushingAndReceivingYards': 'rush_rec_yds', 'passingCompletions': 'pass_cmp', 'passingAttempts': 'pass_att',
       'passingTouchdowns': 'pass_td', 'touchdowns': 'anytime_td'}
def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"[.'’]", '', s); s = re.sub(r'\b(jr|sr|ii|iii|iv|v)\b', '', s); return ' '.join(s.replace('-', ' ').split())
imp = lambda o: (100 / (o + 100)) if o > 0 else (-o / (-o + 100))
lg = lambda p: math.log(p / (1 - p)); sg = lambda z: 1 / (1 + math.exp(-z))
rows = []
for w in (10, 11, 12, 13):
    d = json.loads(gzip.open(f'{S}/nflx/w{w}.json.gz').read()); P = d['pages']
    sc = json.load(open(f'{S}/nfl/w{w + 1}.json'))
    actual = {}
    for r in sc['rows']['rungs']: actual[(norm(r['key']), r['market'])] = r['actual']
    for x in sc['rows']['plays']: actual.setdefault((norm(x['key']), x['market']), x['actual'])
    # Alignment: the defense's weakness per bucket; the player's route mix.
    dweak = {(x['teamId'], x['bucket']): x.get('weaknessPercentile') for x in P['alignmentBoard']['defenses']}
    dypg = {(x['teamId'], x['bucket']): x.get('yardsPerGame') for x in P['alignmentBoard']['defenses']}
    mix = collections.defaultdict(dict)
    for x in P['alignmentBoard']['players']:
        if x['bucket'] != 'all' and x.get('routesRun'): mix[x['playerId']][x['bucket']] = x['routesRun']
    fun = {x['teamId']: x for x in P['defenseFunnels']['teams']}
    ten = {x['teamCode']: x for x in P['tendencies']['teams']}
    tre = {x['teamId']: x for x in P['trenchTeams']['teams']}
    rm = P['roleMatchups']
    for side in ('propsOver', 'propsUnder'):
        for it in P[side]['items']:
            m = CAT.get(it['category'])
            if not m: continue
            a = actual.get((norm(it['name']), m))
            if a is None or a == it['line']: continue
            under = it['overUnder'] == 'under'
            prices = [mk['price'] for mk in it.get('markets') or [] if mk.get('points') == it['line'] and mk.get('price') is not None]
            if not prices: continue
            q = sorted(imp(p) for p in prices)[len(prices) // 2]
            if not 0.03 < q < 0.97: continue
            sgn = -1 if under else 1
            f = {}
            pm = mix.get(it['playerId'])
            if pm:
                tot = sum(pm.values())
                ws = [(pm[b] / tot, dweak.get((it['opposingTeamId'], b))) for b in pm]
                if all(v is not None for _, v in ws): f['align'] = sgn * sum(s * (v - 50) / 50 for s, v in ws)
            fo = fun.get(it['opposingTeamId'])
            pos = it['position']
            if fo:
                if pos == 'TE' and fo.get('vsTeRank'): f['funnel'] = sgn * (fo['vsTeRank'] - 16.5) / 16
                elif pos == 'WR' and pm and fo.get('vsSlotRank') and fo.get('vsWideRank'):
                    sl = pm.get('slot', 0) / sum(pm.values()); f['funnel'] = sgn * (sl * (fo['vsSlotRank'] - 16.5) + (1 - sl) * (fo['vsWideRank'] - 16.5)) / 16
                elif pos == 'RB' and m in ('rush_yds', 'rush_att', 'rush_rec_yds') and fo.get('gapCenterYpcRank'):
                    f['funnel'] = sgn * (sum(fo[k] for k in ('gapLeftYpcRank', 'gapCenterYpcRank', 'gapRightYpcRank')) / 3 - 16.5) / 16
            to, td = ten.get(it['teamCode']), ten.get(it['opposingTeamCode'])
            if to and td:
                if m in ('pass_yds', 'pass_att', 'pass_cmp', 'pass_td', 'rec_yds', 'receptions'):
                    f['tend'] = sgn * ((to['proeRank'] and (16.5 - to['proeRank']) / 16) + (td['defEpaPassRank'] - 16.5) / 16)   # rank 1 = most pass-happy; def rank 32 = worst defense
                elif m in ('rush_yds', 'rush_att'):
                    f['tend'] = sgn * ((to['proeRank'] - 16.5) / 16 + (td['defEpaRushRank'] - 16.5) / 16)
                f['pace'] = sgn * ((16.5 - to['neutralPaceRank']) / 16 + (16.5 - td['neutralPaceRank']) / 16)
            tr = tre.get(it['opposingTeamId'])
            if tr:
                if m in ('rush_yds', 'rush_att') and tr.get('defStuffedRateRank'): f['trench'] = sgn * (tr['defStuffedRateRank'] - 16.5) / 16
                if m in ('pass_yds', 'pass_cmp', 'pass_td') and tr.get('pressureRateRank'): f['trench'] = sgn * (tr['pressureRateRank'] - 16.5) / 16
            rows.append(dict(week=w + 1, market=m, pos=pos, under=under, q=q, hit=int(a < it['line']) if under else int(a > it['line']), **f))
print('props', len(rows), collections.Counter(k for r in rows for k in r if k not in ('week', 'market', 'pos', 'under', 'q', 'hit')))
def fit(X, y, l2=1.0):
    n = len(X[0]); w = [0.0] * n
    for _ in range(40):
        g = [0.0] * n; H = [[0.0] * n for _ in range(n)]
        for xi, yi in zip(X, y):
            p = sg(sum(a * b for a, b in zip(w, xi))); r = p - yi; s = p * (1 - p)
            for j in range(n):
                g[j] += r * xi[j]
                for k in range(n): H[j][k] += s * xi[j] * xi[k]
        for j in range(1, n): g[j] += l2 * w[j]; H[j][j] += l2
        A = [H[j][:] + [g[j]] for j in range(n)]
        for c in range(n):
            pv = max(range(c, n), key=lambda r: abs(A[r][c])); A[c], A[pv] = A[pv], A[c]
            for r in range(n):
                if r != c:
                    t = A[r][c] / A[c][c]
                    for k in range(c, n + 1): A[r][k] -= t * A[c][k]
        w = [w[j] - A[j][n] / A[j][j] for j in range(n)]
    return w
br = lambda P, y: sum((p - t) ** 2 for p, t in zip(P, y)) / len(y)
GROUPS = {'receiving': lambda r: r['market'] in ('rec_yds', 'receptions'), 'rushing': lambda r: r['market'] in ('rush_yds', 'rush_att'),
          'passing': lambda r: r['market'] in ('pass_yds', 'pass_att', 'pass_cmp', 'pass_td'), 'anytime TD': lambda r: r['market'] == 'anytime_td'}
for gname, g in GROUPS.items():
    for feat in ('align', 'funnel', 'tend', 'pace', 'trench'):
        rs = [r for r in rows if g(r) and feat in r]
        if len(rs) < 200: continue
        out = []
        for tw, ew in (((11, 12), (13, 14)), ((13, 14), (11, 12))):
            tr = [r for r in rs if r['week'] in tw]; te = [r for r in rs if r['week'] in ew]
            b = fit([[1, lg(r['q'])] for r in tr], [r['hit'] for r in tr]); wf = fit([[1, lg(r['q']), r[feat]] for r in tr], [r['hit'] for r in tr])
            y = [r['hit'] for r in te]
            out.append(f'{br([sg(b[0] + b[1] * lg(r["q"])) for r in te], y):.4f}→{br([sg(wf[0] + wf[1] * lg(r["q"]) + wf[2] * r[feat]) for r in te], y):.4f} (w {wf[2]:+.2f}, n {len(te)})')
        print(f'{gname:11s} {feat:7s} n {len(rs):5d}   ' + '   |   '.join(out))
