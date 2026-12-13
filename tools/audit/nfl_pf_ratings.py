# Usage: python3 -I tools/audit/nfl_pf_ratings.py <dir>  (<dir>/nflx/w<N>.json.gz = GET /api/nfl/propfinder?export=1&season=2026&week=<N>&type=2,
#        <dir>/nfl/w<N>.json = GET /api/nfl/scorecard?season=2026&from=<N>&to=<N>&rows=1); writes <dir>/pf_rows.json for nfl_pf_ratings_fit.py.
# Grade PropFinder's stored props lists (pfRating, its hit rates, the books' prices) against what landed.
# Pages of export week N describe week N+1 (pulled Tuesday before). Outcomes from the site's scorecard rows.
import gzip, json, math, re, sys, unicodedata, collections
S = sys.argv[1]
CAT = {'touchdowns': 'anytime_td', 'receivingYards': 'rec_yds', 'receivingReceptions': 'receptions', 'rushingYards': 'rush_yds',
       'rushingAttempts': 'rush_att', 'passingYards': 'pass_yds', 'rushingAndReceivingYards': 'rush_rec_yds',
       'passingCompletions': 'pass_cmp', 'passingAttempts': 'pass_att', 'passingAndRushingYards': 'pass_rush_yds', 'passingTouchdowns': 'pass_td'}
def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"[.'’]", '', s); s = re.sub(r'\b(jr|sr|ii|iii|iv|v)\b', '', s); return ' '.join(s.replace('-', ' ').split())
imp = lambda o: (100 / (o + 100)) if o > 0 else (-o / (-o + 100))
lg = lambda p: math.log(p / (1 - p))
rows = []
for w in (10, 11, 12, 13):
    d = json.loads(gzip.open(f'{S}/nflx/w{w}.json.gz').read())
    sc = json.load(open(f'{S}/nfl/w{w + 1}.json'))
    actual = {}
    ours = collections.defaultdict(dict)   # (key, market) -> {line: p over}
    for r in sc['rows']['rungs']:
        actual[(norm(r['key']), r['market'])] = r['actual']
        ours[(norm(r['key']), r['market'])][r['line']] = r['p']
    for x in sc['rows']['plays']:
        actual.setdefault((norm(x['key']), x['market']), x['actual'])
    for side in ('propsOver', 'propsUnder'):
        for it in (d['pages'].get(side) or {}).get('items', []):
            m = CAT.get(it['category'])
            if not m: continue
            k = (norm(it['name']), m)
            a = actual.get(k)
            if a is None: continue
            line = it['line']; under = it['overUnder'] == 'under'
            if a == line: continue
            hit = int(a < line) if under else int(a > line)
            prices = [mk['price'] for mk in it.get('markets') or [] if mk.get('points') == line and mk.get('price') is not None]
            best = (it.get('bestMarket') or {}).get('price')
            q = sorted(imp(p) for p in prices)[len(prices) // 2] if prices else None   # the median book's implied
            po = ours[k].get(line)
            p_ours = None if po is None else (1 - po if under else po)
            hr = lambda s: (lambda a, b: a / b if b else None)(*map(int, s.split('/'))) if s and '/' in s else None
            rows.append(dict(week=w + 1, market=m, side='under' if under else 'over', line=line, hit=hit, rating=it['pfRating'],
                             q=q, best=best, books=len(prices), ours=p_ours, l5=hr(it.get('hitRateL5')), l10=hr(it.get('hitRateL10')),
                             season=hr(it.get('hitRateSeason')), mrank=it.get('matchupRank')))
print(f'graded PropFinder props: {len(rows)} (weeks {sorted(set(r["week"] for r in rows))})')
print(collections.Counter((r['market'], r['side']) for r in rows).most_common(30))
json.dump(rows, open(f'{S}/pf_rows.json', 'w'))
def tbl(name, keyf, rs):
    print(f'\n{name}')
    g = collections.defaultdict(list)
    for r in rs: g[keyf(r)].append(r)
    for k in sorted(g, key=lambda z: (z is None, z)):
        L = g[k]; qs = [r['q'] for r in L if r['q']]
        print(f'  {str(k):>10}  n {len(L):5d}  landed {sum(r["hit"] for r in L) / len(L):6.1%}  price says {sum(qs) / len(qs) if qs else float("nan"):6.1%}  (priced {len(qs)})')
band = lambda r: None if r['rating'] is None else int(r['rating'] // 10 * 10)
for grp, f in (('touchdowns (anytime, over)', lambda r: r['market'] == 'anytime_td'), ('yards / volume overs', lambda r: r['market'] != 'anytime_td' and r['side'] == 'over'), ('yards / volume unders', lambda r: r['market'] != 'anytime_td' and r['side'] == 'under')):
    tbl(f'pfRating band → {grp}', band, [r for r in rows if f(r)])
