# Usage: cd <dir> && python3 nfl_all_pages_fit.py  (rows.pkl from nfl_all_pages_rows.py). Each page's feature beside the no-vig price,
# a week left out at a time, errors clustered by game; the last column is its weight on the scorecard projection's residual.
import pickle,collections,numpy as np
R=pickle.load(open('rows.pkl','rb'))
G={'receiving':{'rec_yds','receptions'},'rushing':{'rush_yds','rush_att'},'passing':{'pass_yds','pass_att','pass_cmp','pass_td'},'anytime TD':{'anytime_td'},'first TD':{'first_td'}}
lg=lambda p:np.log(p/(1-p));sg=lambda z:1/(1+np.exp(-z))
def fit(X,y,ridge=1e-3):
    w=np.zeros(X.shape[1])
    for _ in range(30):
        p=sg(X@w);H=(X*(p*(1-p))[:,None]).T@X+ridge*np.eye(X.shape[1]);w=w+np.linalg.solve(H,X.T@(y-p)-ridge*w)
    return w
def clus(X,y,w,g):
    p=sg(X@w);H=np.linalg.inv((X*(p*(1-p))[:,None]).T@X+1e-3*np.eye(X.shape[1]));s=X*(y-p)[:,None];M=np.zeros_like(H)
    for k in set(g):
        v=s[g==k].sum(0);M+=np.outer(v,v)
    return np.sqrt(np.diag(H@M@H))
feats=sorted({k for r in R for k in r['f']})
print('ALL MAIN LINES  over% vs fair by group')
for n,ms in G.items():
    x=[r for r in R if r['m'] in ms];print(n,len(x),'landed over %.3f fair %.3f'%(np.mean([r['y'] for r in x]),np.mean([r['q'] for r in x])))
print('\nfeature | group | n games weeks | weight z | LOWO brier gain x1e4 | weeks won | z on resid of proj')
for f in feats:
    for n,ms in G.items():
        x=[r for r in R if r['m'] in ms and f in r['f']]
        if len(x)<100:
            if len(x)>20:print(f,n,'thin',len(x))
            continue
        q=lg(np.array([r['q'] for r in x]));v=np.array([r['f'][f] for r in x],float);y=np.array([r['y'] for r in x],float);wk=np.array([r['week'] for r in x]);g=np.array([r['game'] for r in x])
        X=np.c_[np.ones(len(x)),q,v];w=fit(X,y);z=w[2]/clus(X,y,w,g)[2]
        d=[];won=0;W=sorted(set(wk))
        for k in W:
            tr=wk!=k;te=~tr
            if te.sum()<5 or tr.sum()<60:continue
            a=fit(X[tr][:,:2],y[tr]);b=fit(X[tr],y[tr]);dd=(sg(X[te][:,:2]@a)-y[te])**2-(sg(X[te]@b)-y[te])**2;d+=list(dd);won+=dd.mean()>0
        # projection residual, scaled
        rz=''
        px=[(r['a']-r['proj'],r['f'][f]*max(r['proj'],1e-3),r['proj'],r['game']) for r in x if r['proj']]
        if len(px)>80 and n not in('anytime TD','first TD'):
            # standardise per market
            ms2=np.array([r['m'] for r in x if r['proj']]);A=np.array([[p[0],p[1],p[2]] for p in px]);gg=np.array([p[3] for p in px])
            for mm in set(ms2):A[ms2==mm]/=A[ms2==mm,2].mean()
            XX=A[:,1:];yy=A[:,0];H=np.linalg.inv(XX.T@XX);b=H@XX.T@yy;s=XX*(yy-XX@b)[:,None];M=sum(np.outer(s[gg==k].sum(0),s[gg==k].sum(0)) for k in set(gg));rz='%+.3f z%+.1f'%(b[0],b[0]/np.sqrt((H@M@H)[0,0]))
        print(f'{f:11s}{n:11s} {len(x):5d} {len(set(g)):3d} w{W[0]}-{W[-1]} | {w[2]:+.3f} z{z:+.1f} | {1e4*np.mean(d) if d else 0:+6.1f} | {won}/{len(W)} | {rz}')
print('\nTendencies lean >=.75 on every main line, by week')
for ws in ([11,12,13,14],[15,16],[11],[12],[13],[14],[15],[16]):
    x=[r for r in R if r['week'] in ws and abs(r['f'].get('tend',0))>=.75];h=[r['y'] if r['f']['tend']>0 else 1-r['y'] for r in x];q=[r['q'] if r['f']['tend']>0 else 1-r['q'] for r in x];print(ws,len(x),len({r['game'] for r in x}),'games landed %.3f fair %.3f'%(np.mean(h),np.mean(q)) if x else '')
