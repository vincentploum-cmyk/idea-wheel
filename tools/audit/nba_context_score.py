import pandas as pd, numpy as np, itertools
ST=['pts','reb','ast','tpm']
def reads(D,tau,rho,H=20.0):
    out={k:np.zeros(len(D)) for k in ['cmin','pmin','neff']+['c_'+s for s in ST]+['p_'+s for s in ST]}
    for i,r in enumerate(D.itertuples(index=False)):
        rec=0.5**(r.age/H); w=rec*np.exp(-(1-r.sim)/tau)*np.where(r.role,1.0,rho)
        out['cmin'][i]=(w*r.h_min).sum()/w.sum(); out['pmin'][i]=(rec*r.h_min).sum()/rec.sum(); out['neff'][i]=w.sum()**2/(w**2).sum()
        for s in ST:
            h=getattr(r,'h_'+s); out['c_'+s][i]=(w*h).sum()/w.sum(); out['p_'+s][i]=(rec*h).sum()/rec.sum()
    return out
def rows(f):
    r=pd.read_csv(f,low_memory=False); r=r[r.actualMin>0][['game','espnId','market','exp','actual','outM','minTonight','actualMin','lineup']]; r['game']=r.game.astype(str); r['espnId']=r.espnId.astype(str); return r
A=pd.read_pickle('.nhl-data/audit/out/context-2025.pkl'); B=pd.read_pickle('.nhl-data/audit/out/context-2026.pkl')
RA=rows('.nhl-data/audit/out25/nba-2026-04-12-base-rows.csv'); RB=rows('.nhl-data/audit/out/nba-2026-12-05-base-rows.csv')
def score(D,R,rd,K,cap=(0.6,1.7),drop_out=False,verbose=None):
    D=D.assign(**rd); res={}
    sh=D.neff/(D.neff+K) if K>0 else 1.0
    for s in ST+['pra','min']:
        if s=='min':
            x=R[R.market=='pts'].merge(D[['game','espnId','cmin','pmin','neff']],on=['game','espnId']); ratio=(x.cmin/x.pmin.clip(lower=1)).clip(*cap)
            shx=x.neff/(x.neff+K) if K>0 else 1.0
            new=x.minTonight*ratio**shx; res[s]=((x.actualMin-x.minTonight).abs().mean(),(x.actualMin-new).abs().mean()); continue
        if s=='pra': c=D.c_pts+D.c_reb+D.c_ast; p=D.p_pts+D.p_reb+D.p_ast
        else: c=D['c_'+s]; p=D['p_'+s]
        D['ratio']=((c+0.3)/(p+0.3)).clip(*cap)**sh
        x=R[R.market==s].merge(D[['game','espnId','ratio','recent_sim','start']],on=['game','espnId'])
        base=x.exp/(x.outM.fillna(1) if drop_out else 1.0)
        new=base*x.ratio
        res[s]=((x.actual-x.exp).abs().mean(),(x.actual-new).abs().mean(),((x.actual-x.exp)**2).mean()**.5,((x.actual-new)**2).mean()**.5)
        if verbose and s in ('pts','reb','pra'):
            for nm,mk in (('company says 10%+ more',x.ratio>=1.10),('5-10% more',(x.ratio>=1.05)&(x.ratio<1.10)),('5-10% less',(x.ratio<=0.95)&(x.ratio>0.90)),('10%+ less',x.ratio<=0.90)):
                y=x[mk]; print(f"      {s} {nm:24s} n={len(y):5d} board {y.exp.mean():6.2f} company {(base*x.ratio)[mk].mean():6.2f} got {y.actual.mean():6.2f} | MAE board {(y.actual-y.exp).abs().mean():.3f} company {(y.actual-(base*x.ratio)[mk]).abs().mean():.3f}")
    return res
best=[]
for tau,rho in itertools.product([0.05,0.1,0.2,0.4],[0.3,1.0]):
    ra=reads(A,tau,rho); rb=reads(B,tau,rho)
    for K in [0,3,8,20]:
        for drop in (False,True):
            a=score(A,RA,ra,K,drop_out=drop); b=score(B,RB,rb,K,drop_out=drop)
            best.append((tau,rho,K,drop,a,b))
            print(f"tau {tau} role {rho} K {K} {'in place of the out lift' if drop else 'on top':24s} | 2025-26 "+' '.join(f"{s} {a[s][0]:.3f}->{a[s][1]:.3f}" for s in ST+['pra','min'])+" | 2026-27 "+' '.join(f"{s} {b[s][0]:.3f}->{b[s][1]:.3f}" for s in ST+['pra','min']))
import pickle; pickle.dump(best,open('.nhl-data/audit/out/context-grid.pkl','wb'))
