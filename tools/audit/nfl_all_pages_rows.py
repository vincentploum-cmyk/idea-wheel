# Usage: cd <dir> && python3 nfl_all_pages_rows.py  (<dir>/data/exp<N>.json = GET /api/nfl/propfinder?export=1&season=2026&week=<N>&type=2, N 9-16;
#        <dir>/data/sc.json = GET /api/nfl/scorecard?season=2026&from=9&to=16&rows=1); writes rows.pkl for nfl_all_pages_fit.py.
# Every main line of export week N's pull (the games of week N+1) with a feature from each PropFinder page; outcomes from week 16's logs.
import json,collections,math,re,unicodedata,datetime as dt,pickle
import numpy as np
def norm(s):
    s=unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower();s=re.sub(r"[.'’]",'',s);s=re.sub(r'\b(jr|sr|ii|iii|iv|v)\b','',s);return ' '.join(s.replace('-',' ').split())
imp=lambda o:100/(o+100) if o>0 else -o/(-o+100)
lg=lambda p:math.log(p/(1-p))
E={}
import gzip
def load(w):
    b=open(f'data/exp{w}.json','rb').read();return json.loads(gzip.decompress(b) if b[:2]==b'\x1f\x8b' else b)
last=load(16);final={p['id']:p for p in last['pull']['data']['players']}
sc=json.load(open('data/sc.json'));proj={}
for r in sc['rows']['rungs']:
    if r.get('proj') is not None: proj[(int(r['slate'].split('w')[1]),norm(r['key']),r['market'])]=r['proj']
F={'rec_yds':'recYds','receptions':'rec','rush_yds':'rushYds','rush_att':'rushAtt','pass_yds':'passYds','pass_att':'passAtt','pass_cmp':'passCmp','pass_td':'passTd','anytime_td':'td','first_td':'firstTd'}
PASS={'pass_yds','pass_att','pass_cmp','pass_td'};REC={'rec_yds','receptions'};RUSH={'rush_yds','rush_att'}
num=lambda v:v if isinstance(v,(int,float)) else None
rows=[]
for w in range(9,16):
    d=load(w);P=d['pages'];at=d['pull']['at'];codes={t['teamId']:t['code'] for t in P['coverageTeams']['teams']}
    print(w,at)
    cov={t['code']:t for t in P['coverageTeams']['teams']}
    ten={t['teamCode']:t for t in (P.get('tendencies') or {}).get('teams',[])}
    tre={t['code']:t for t in (P.get('trenchTeams') or {}).get('teams',[])}
    fun={t['code']:t for t in (P.get('defenseFunnels') or {}).get('teams',[])}
    dw={};mix=collections.defaultdict(dict)
    for x in (P.get('alignmentBoard') or {}).get('defenses',[]):dw[codes.get(x['teamId']),x['bucket']]=x.get('weaknessPercentile')
    for x in (P.get('alignmentBoard') or {}).get('players',[]):
        if x['bucket']!='all' and x.get('routesRun'):mix[x['playerId']][x['bucket']]=x['routesRun']
    qb=collections.defaultdict(dict)
    for x in (P.get('coverageQbSplits') or {}).get('players',[]):qb[x['playerId']][x['coverage']]=x
    qball={x['playerId']:x for x in (P.get('coverageQbSplits') or {}).get('baselines',[])}
    # league per-shell epa/yds
    lea=collections.defaultdict(lambda:[0,0,0,0])
    for q in qb.values():
        for c,x in q.items():
            l=lea[c];l[0]+=x['yardsSb'];l[1]+=x['attempts'];l[2]+=x['epaSum'] or 0;l[3]+=x['epaDenominator'] or 0
    sec=collections.defaultdict(lambda:collections.defaultdict(lambda:[0,0,0]))
    for x in (P.get('coveragePlayers') or {}).get('players',[]):
        for g in {x['position'],'all'}:
            s=sec[x['teamCode']][g];n=x.get('defenderTargeted') or 0;s[0]+=n;s[1]+=n*(x.get('targetedYardsRate') or 0);s[2]+=n*(x.get('defenderEpaPerTarget') or 0)
    secL={g:sum(t[g][1] for t in sec.values())/max(1,sum(t[g][0] for t in sec.values())) for g in('CB','SAF','all')}
    fo={};fd={}
    for t in (P.get('firstTdMatchups') or {}).get('leagueTeamStats',[]):(fo if t['side']=='Offense' else fd)[codes.get(t['teamId']),t['window']]=t
    fpos={}
    for g in (P.get('firstTdMatchups') or {}).get('games',[]):
        for s in('home','away'):
            t=g[s];n=t.get('firstTdAllowedGames') or 0
            fpos[t['abbrev']]={q['position']:q['count']/n for q in t.get('firstTdAllowedByPosition') or []} if n else {}
    own={t['code']:t['stats'] for t in (P.get('teamDefenseTeam') or {}).get('rows',[]) if t.get('stats')}
    l3={t['code']:t['stats'] for t in (P.get('teamDefenseOpponentL3') or {}).get('rows',[]) if t.get('stats')}
    opp0={t['code']:t['stats'] for t in (P.get('teamDefenseOpponent') or {}).get('rows',[]) if t.get('stats')}
    share={x['playerId']:x for x in (P.get('teamShare') or {}).get('rows',[])}
    tot={x['playerId']:x for x in (P.get('playerSeasonTotals') or {}).get('players',[])}
    role={}
    for g in (P.get('roleMatchups') or {}).get('games',[]):
        for s in('home','away'):
            t=g.get(s) or {}
            for a in t.get('allowed',[]):
                for m,v in a['stats'].items():role[t['code'],a['role'],m]=v.get('rank')
    wr={}
    for g in (P.get('wrCbMatchupsNext') or {}).get('games',[]):
        for r in g['receivers']:
            wr[r['playerId']]=r
    if w==14:print({k:v for k,v in list(wr.values())[0].items() if k not in('stats','alignments','seasonLine')}.__repr__()[:1500])
    edge=collections.defaultdict(list)
    for x in (P.get('edgesBoard') or {}).get('rows',[]):edge[x['playerId']].append(x)
    slate=w+1; lo=at[:10];hi=(dt.date.fromisoformat(lo)+dt.timedelta(days=7)).isoformat()
    for p in d['pull']['data']['players']:
        if not p.get('props') or p['id'] not in final:continue
        g=[g for g in final[p['id']]['games'] if lo<g['date']<hi]
        if not g:continue
        g=g[0]
        if not((g.get('tgt')or 0)+(g.get('rushAtt')or 0)+(g.get('passAtt')or 0)+(g.get('rec')or 0)):continue
        t,o,pos,pid=p['team'],g['opp'],p['pos'],p['id'];key=norm(p['key'])
        for pr in p['props']:
            m=pr['market']
            if m not in F or pr.get('isMain') is False:continue
            a=g.get(F[m]);
            if a is None or a==pr['line'] or pr.get('odds') is None:continue
            fair=pr.get('fair')
            if fair is None and pr.get('underOdds') is not None:fair=imp(pr['odds'])/(imp(pr['odds'])+imp(pr['underOdds']))
            one=fair is None
            q=fair if not one else imp(pr['odds'])
            if one and m not in('anytime_td','first_td'):continue
            if not .01<q<.97:continue
            if m not in('anytime_td','first_td') and not .2<=q<=.8:continue
            f={};r16=lambda v:(v-16.5)/16
            x,y=ten.get(t),ten.get(o);k='pass' if m in PASS|REC else 'rush' if m in RUSH else 'td'
            if x and y:
                if k=='pass':f['tend']=-r16(x['proeRank'])+r16(y['defEpaPassRank']);f['proe']=-r16(x['proeRank']);f['offEpa']=-r16(x['offEpaPassRank'])
                elif k=='rush':f['tend']=r16(x['proeRank'])+r16(y['defEpaRushRank']);f['proe']=r16(x['proeRank']);f['offEpa']=-r16(x['offEpaRushRank'])
                else:f['offEpa']=-r16(x['offEpaPassRank']+x['offEpaRushRank'])/2-.5;f['defEpa']=r16((y['defEpaPassRank']+y['defEpaRushRank'])/2)
                if k!='td':f['pace']=-(r16(x['neutralPaceRank'])+r16(y['neutralPaceRank']))/1
            pm=mix.get(pid)
            if pm and k in('pass','td') and pos!='QB':
                T=sum(pm.values());ws=[(n/T,dw.get((o,b))) for b,n in pm.items()]
                if all(v is not None for _,v in ws):f['align']=sum(s*(v-50)/50 for s,v in ws)
            u=fun.get(o)
            if u:
                if k=='pass' and pos=='TE':f['funnel']=-r16(u['vsTeRank'])
                elif k=='pass' and pos=='WR' and pm:
                    sl=pm.get('slot',0)/sum(pm.values());f['funnel']=-(sl*r16(u['vsSlotRank'])+(1-sl)*r16(u['vsWideRank']))
                elif k=='rush' and pos=='RB':f['funnel']=-r16(sum(u[z] for z in('gapLeftYpcRank','gapCenterYpcRank','gapRightYpcRank'))/3)
            v=tre.get(o);v2=tre.get(t)
            if v and v2:
                if k=='rush' and num(v.get('defStuffedRateRank')) and num(v2.get('offStuffedRateRank')):f['trench']=r16(v.get('defStuffedRateRank'))-r16(v2.get('offStuffedRateRank'))
                if m in PASS and num(v.get('pressureRateRank')) and num(v2.get('pressureAllowedRateRank')):f['trench']=r16(v.get('pressureRateRank'))-r16(v2.get('pressureAllowedRateRank'))
            c=cov.get(o);me=qb.get(pid);ba=qball.get(pid)
            if m in PASS and c and me and ba and ba['attempts']>=80:
                num_=den=0;by=ba['yardsSb']/ba['attempts'];Ly=sum(l[0] for l in lea.values())/sum(l[1] for l in lea.values())
                for z in c.get('schemes') or c['topSchemes']:
                    s=me.get(z['category']);n=s['attempts'] if s else 0;yy=s['yardsSb'] if s else 0
                    L=lea[z['category']];pri=by*((L[0]/L[1])/Ly if L[1]>200 else 1)
                    num_+=z['playPerc']*(yy+40*pri)/(n+40);den+=z['playPerc']
                if den>50:f['qbcov']=(num_/den/by-1)*10
            if c and k=='pass' and pos in('WR','TE','QB'):
                G='CB' if pos=='WR' else 'SAF' if pos=='TE' else 'all';s=sec.get(o,{}).get(G)
                if s and s[0]>=40:f['covplayers']=((s[1]+60*secL[G])/(s[0]+60)/secL[G]-1)*5
            if own.get(t):
                gp=own[t]['gamesPlayed'];f['ownTd']=0
                if k=='td':f['ownTd']=math.log(((own[t]['touchdownsPass']+own[t]['touchdownsRush']+8*2.4)/(gp+8))/2.4)*3
                else:f.pop('ownTd')
            if l3.get(o) and opp0.get(o):
                kk='receivingYardsPerGame' if k=='pass' else 'rushingYardsPerGame' if k=='rush' else None
                if kk and num(l3[o].get(kk+'Rank')) and num(opp0[o].get(kk+'Rank')):
                    z=[t2[kk] for t2 in l3.values()];f['l3def']=(l3[o][kk]-np.mean(z))/np.std(z);z=[t2[kk] for t2 in opp0.values()];f['szndef']=(opp0[o][kk]-np.mean(z))/np.std(z)
            s=share.get(pid)
            if s and pos in('WR','TE','RB') and k=='pass' and s['gamesPlayed']>=3 and num(s.get('routeShare')) is not None and s.get('routesRun') is not None:f['routes']=(s['routeShare']-60)/25;f['tprr']=(s['receivingTargets']/max(20,s['routesRun'])-.2)/.07 if s['routesRun']>=60 else None
            s=tot.get(pid)
            if s and num(s['totals'].get('offSnapPct')) and pos in('WR','TE','RB'):f['snaps']=(100*s['totals']['offSnapPct']/max(1,s['totals'].get('offSnapPctGames') or s['games'])-55)/25
            rm={'rec_yds':'recYds','receptions':'rec','rush_yds':'rushYds','rush_att':'carries','pass_yds':'passYds','pass_att':'passAtt','pass_cmp':'passComp','pass_td':'passTd'}.get(m)
            r=role.get((o,pos,rm))
            if num(r):f['role']=-r16(r)
            if wr.get(pid) and m in REC:
                rr=wr[pid];adv=rr.get('advantageScore',rr.get('advantage'))
                if isinstance(adv,dict):adv=adv.get('score')
                if num(adv) is not None:f['wrcb']=adv*10
            for z in edge.get(pid,[]):
                if (z['marketGroup'][:4]=='rush')==(k=='rush') and k!='td':f['edges']=(1 if z['direction']=='over' else -1)
            if k=='td' and fo.get((t,'Drive1')) and fd.get((o,'Drive1')):
                A=fo[t,'Drive1'];B=fd[o,'Drive1'];f['ftdOff']=(A['firstTdOfGame']/A['games']-.5)*4;f['ftdDef']=(B['firstTdOfGame']/B['games']-.5)*4
                f['drive1']=((A['endTouchdown']+A['endFieldGoal']*.4)/A['games']+(B['endTouchdown']+B['endFieldGoal']*.4)/B['games']-.8)*2
                if pos in fpos.get(o,{}) or fpos.get(o):
                    ps=fpos[o].get(pos,0);av=np.mean([z.get(pos,0) for z in fpos.values() if z]);f['ftdPos']=(ps-av)*4
            rows.append(dict(week=slate,game='-'.join(sorted((t,o)))+str(slate),pid=pid,name=p['name'],pos=pos,team=t,opp=o,m=m,line=pr['line'],q=q,odds=pr['odds'],under=pr.get('underOdds'),books=pr.get('books'),a=a,y=int(a>pr['line']),proj=proj.get((slate,key,m)),f={a:b for a,b in f.items() if b is not None}))
pickle.dump(rows,open('rows.pkl','wb'))
print(len(rows),collections.Counter(r['week'] for r in rows),collections.Counter(r['m'] for r in rows));print(collections.Counter(k for r in rows for k in r['f']))
print('proj have',sum(r['proj'] is not None for r in rows))
