"""The NFL game's expected score: the book's line against a season-form model, on 2026's played games
(docs/audits/2026-12-06-nfl-game-points.md; Vincent, 2026-12-06: "I don't see the game predictions anymore in terms of
total points").

  python3 -I tools/audit/nfl_game_points.py --dir .nhl-data/audit/nfl-espn --fetch 13

--fetch N downloads ESPN's regular-season scoreboards for weeks 1..N and each played game's summary (its `pickcenter`:
the closing DraftKings total and spread). The model: each team's points for and against a game this season (weeks before
the game, decayed by `rec` a week), shrunk to the league mean by K games; expected = league × (for / league)^a ×
(opponent's against / league)^b, ± half a home edge. Fitted on weeks 3-8, read on 9 to the last.
"""
import argparse, itertools, json, os, statistics as st, urllib.request
ap = argparse.ArgumentParser(); ap.add_argument('--dir', default='.nhl-data/audit/nfl-espn'); ap.add_argument('--fetch', type=int, default=0)
A = ap.parse_args(); E = A.dir; os.makedirs(os.path.join(E, 'sum'), exist_ok=True)
SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'
get = lambda u: json.load(urllib.request.urlopen(u, timeout=30))
if A.fetch:
    for w in range(1, A.fetch + 1):
        d = get(f'{SITE}/scoreboard?week={w}&seasontype=2&dates=2026&limit=100'); json.dump(d, open(f'{E}/w{w}.json', 'w'))
        for e in d['events']:
            if e['competitions'][0]['status']['type'].get('completed') and not os.path.exists(f"{E}/sum/{e['id']}.json"):
                json.dump({'pc': get(f"{SITE}/summary?event={e['id']}").get('pickcenter')}, open(f"{E}/sum/{e['id']}.json", 'w'))
G=[]
for w in sorted(int(f[1:-5]) for f in os.listdir(E) if f.startswith('w') and f.endswith('.json')):
    for e in json.load(open(f'{E}/w{w}.json'))['events']:
        c=e['competitions'][0]
        if not c['status']['type'].get('completed'): continue
        t={x['homeAway']:(x['team']['abbreviation'],int(x['score'])) for x in c['competitors']}
        pc=(json.load(open(f"{E}/sum/{e['id']}.json"))['pc'] or [None])[0]
        tot=sp=None
        if pc and pc.get('overUnder') is not None: tot=float(pc['overUnder']); sp=float(pc['spread']) if pc.get('spread') is not None else 0.0  # home spread
        G.append(dict(w=w,date=e['date'],home=t['home'][0],away=t['away'][0],hs=t['home'][1],as_=t['away'][1],tot=tot,sp=sp,neutral=c.get('neutralSite')))
G.sort(key=lambda g:g['date'])
print('games',len(G),'with lines',sum(g['tot'] is not None for g in G),'avg pts',round(st.mean([g['hs'] for g in G]+[g['as_'] for g in G]),2),'home edge',round(st.mean(g['hs']-g['as_'] for g in G),2))
def tg(g): return [(g['home'],g['away'],g['hs'],g['as_'],1),(g['away'],g['home'],g['as_'],g['hs'],-1)]
def pred(g,hist,K,a,b,h,rec):
    L=st.mean([x['hs'] for x in hist]+[x['as_'] for x in hist])
    def rate(team,which):
        num=den=0.0
        for x in hist:
            for t,o,pf,pa,_ in tg(x):
                if t==team:
                    wt=rec**(g['w']-x['w']); num+=wt*(pf if which=='f' else pa); den+=wt
        return (num+K*L)/(den+K)
    out={}
    for t,o,_,_,hs in tg(g):
        hf=0 if g['neutral'] else hs*h/2
        out[t]=L*(rate(t,'f')/L)**a*(rate(o,'a')/L)**b+hf
    return out
def run(p,lo,hi):
    r=[]
    for g in G:
        if lo<=g['w']<=hi:
            h=[x for x in G if x['date']<g['date']]; r.append((g,pred(g,h,*p)))
    return r
def score(r):
    te=[abs(m[g['home']]-g['hs']) for g,m in r]+[abs(m[g['away']]-g['as_']) for g,m in r]
    return st.mean(te)
grid=list(itertools.product([2,4,6],[0.6,0.8,1.0],[0.4,0.6,0.8,1.0],[0,1.5,2.5],[1.0,0.9]))
fit=sorted((score(run(p,3,8)),p) for p in grid); best=fit[0][1]; print('fit weeks 3-8 best',best,'MAE %.2f'%fit[0][0], 'next',fit[1:3])
for lo,hi in [(3,8),(9,13)]:
    r=run(best,lo,hi); wl=[(g,m) for g,m in r if g['tot'] is not None]
    bk=lambda g:{g['home']:g['tot']/2-g['sp']/2,g['away']:g['tot']/2+g['sp']/2}
    tm=st.mean([abs(m[g['home']]-g['hs']) for g,m in wl]+[abs(m[g['away']]-g['as_']) for g,m in wl])
    tb=st.mean([abs(bk(g)[g['home']]-g['hs']) for g,m in wl]+[abs(bk(g)[g['away']]-g['as_']) for g,m in wl])
    totm=st.mean(abs(m[g['home']]+m[g['away']]-g['hs']-g['as_']) for g,m in wl); totb=st.mean(abs(g['tot']-g['hs']-g['as_']) for g,m in wl)
    marm=st.mean(abs((m[g['home']]-m[g['away']])-(g['hs']-g['as_'])) for g,m in wl); marb=st.mean(abs(-g['sp']-(g['hs']-g['as_'])) for g,m in wl)
    # bets: model vs book side / total, by disagreement size
    for thr in [0,2,4]:
        ats=[((m[g['home']]-m[g['away']])>-g['sp'])==((g['hs']-g['as_'])>-g['sp']) for g,m in wl if abs((m[g['home']]-m[g['away']])+g['sp'])>thr and (g['hs']-g['as_'])!=-g['sp']]
        ou=[((m[g['home']]+m[g['away']])>g['tot'])==((g['hs']+g['as_'])>g['tot']) for g,m in wl if abs(m[g['home']]+m[g['away']]-g['tot'])>thr and g['hs']+g['as_']!=g['tot']]
        print(f'  weeks {lo}-{hi} disagree>{thr}: ATS {sum(ats)}/{len(ats)}  O/U {sum(ou)}/{len(ou)}')
    print(f'weeks {lo}-{hi} games {len(wl)}: team pts MAE model {tm:.2f} book {tb:.2f} | total MAE model {totm:.2f} book {totb:.2f} | margin MAE model {marm:.2f} book {marb:.2f}')
    for wgt in [0.25,0.5]:
        bl=st.mean(abs((1-wgt)*bk(g)[t]+wgt*m[t]-pts) for g,m in wl for t,pts in [(g['home'],g['hs']),(g['away'],g['as_'])])
        print(f'   blend {wgt} model: team MAE {bl:.2f}')

