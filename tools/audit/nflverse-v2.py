#!/usr/bin/env python3
"""Offline research challenger. No production deployment or use of game outcomes as features.
Install pandas, pyarrow, scikit-learn. See README for limitations.
"""
import argparse, json
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor, HistGradientBoostingClassifier

BASE = 'https://github.com/nflverse/nflverse-data/releases/download/'
POS = {'QB','RB','FB','WR','TE'}
TEAM_ALIASES = {'LAR':'LA','JAC':'JAX','WSH':'WAS','WFT':'WAS','OAK':'LV','SD':'LAC','STL':'LA'}
def team_codes(s):
    return s.replace(TEAM_ALIASES)
KEY = ['game_id','player_id','team']
STATS = ['targets','carries','attempts','receiving','rushing','passing','rec_td','rush_td','rz_targets','rz_carries','goal_targets','goal_carries','early_carries','air_yards','yac','qb_hits']
TEAM_STATS = ['plays','pass_rate','neutral_pass_rate','rush_epa','pass_epa','qb_hit_rate']

def read_asset(group, name, cache):
    file = cache / name
    if not file.exists():
        import urllib.request
        tmp = file.with_suffix('.partial')
        try:
            with urllib.request.urlopen(BASE+group+'/'+name, timeout=120) as src, tmp.open('wb') as dst:
                import shutil
                shutil.copyfileobj(src,dst)
            # Validate before publishing a cache file.
            import pyarrow.parquet as pq
            pq.ParquetFile(tmp).metadata
            tmp.replace(file)
        finally:
            tmp.unlink(missing_ok=True)
    return pd.read_parquet(file)

def build_games(pbp, snaps, ids):
    required=['game_id','game_date','season','week','season_type','posteam','defteam','play_type','pass_attempt','rush_attempt','sack','qb_hit','yardline_100','down','qtr','score_differential','epa','passer_player_id','receiver_player_id','rusher_player_id','passing_yards','receiving_yards','rushing_yards','pass_touchdown','rush_touchdown','air_yards','yards_after_catch']
    missing=set(required)-set(pbp.columns)
    if missing: raise ValueError(f'PBP schema missing {sorted(missing)}')
    p=pbp[required].copy()
    p=p[(p.season_type=='REG') & p.posteam.notna() & p.defteam.notna() & p.play_type.isin(['pass','run','qb_kneel'])]
    p['date']=pd.to_datetime(p.game_date)
    p['posteam']=team_codes(p.posteam)
    p['defteam']=team_codes(p.defteam)
    # Exclude current-day rows entirely; snap counts provide the historical active-game population.
    p=p[p.date < pd.Timestamp.now(tz='UTC').tz_localize(None).normalize()]
    meta=p[['game_id','season','week','date','posteam','defteam']].drop_duplicates().rename(columns={'posteam':'team','defteam':'opp'})
    if meta.duplicated(['game_id','team']).any(): raise ValueError('Ambiguous game/team mapping')
    # ID mapping, never name joins. Exclude ambiguous IDs instead of assigning the wrong player.
    idmap=ids[['pfr_id','gsis_id']].dropna().drop_duplicates()
    idmap=idmap[~idmap.pfr_id.duplicated(keep=False)].rename(columns={'gsis_id':'player_id','pfr_id':'pfr_player_id'})
    active=snaps[snaps.position.isin(POS) & (snaps.offense_snaps>0)].copy()
    active['team']=team_codes(active.team)
    # Exclude postseason and today's incomplete records from the coverage denominator too.
    active=active[active.game_id.isin(meta.game_id)]
    eligible=len(active)
    active=active.merge(idmap,on='pfr_player_id',how='inner',validate='many_to_one')
    active['position']=active.position.replace({'FB':'RB'})
    active=active[['game_id','player_id','team','position','offense_pct']].drop_duplicates()
    if active.duplicated(KEY).any(): raise ValueError('Duplicate mapped snap rows')
    active['offense_pct']=pd.to_numeric(active.offense_pct,errors='coerce')
    active=active.merge(meta,on=['game_id','team'],validate='many_to_one')
    if not eligible or len(active)<0.85*eligible: raise ValueError(f'Snap/PBP ID coverage too low: {len(active)}/{eligible}')
    # Aggregate actual labels and prior-game usage. Sacks count as pressure but not pass attempts.
    parts=[]
    for idcol, fields, select in [
        ('receiver_player_id', {'targets':1,'receiving':'receiving_yards','rec_td':'pass_touchdown','rz_targets':p.yardline_100.le(20),'goal_targets':p.yardline_100.le(5),'air_yards':'air_yards','yac':'yards_after_catch'},p.pass_attempt.eq(1)&~p.sack.eq(1)),
        ('rusher_player_id', {'carries':1,'rushing':'rushing_yards','rush_td':'rush_touchdown','rz_carries':p.yardline_100.le(20),'goal_carries':p.yardline_100.le(5),'early_carries':p.down.le(2)},p.rush_attempt.eq(1)|p.play_type.eq('qb_kneel')),
        ('passer_player_id', {'attempts':(~p.sack.eq(1)).astype(int),'passing':'passing_yards','qb_hits':'qb_hit'},p.pass_attempt.eq(1))]:
        d=p.loc[select & p[idcol].notna(),['game_id','posteam',idcol]].rename(columns={'posteam':'team',idcol:'player_id'})
        for name, v in fields.items(): d[name]=p.loc[d.index,v].fillna(0) if isinstance(v,str) else v.loc[d.index].astype(float) if isinstance(v,pd.Series) else v
        parts.append(d.groupby(KEY,as_index=False).sum())
    for part in parts: active=active.merge(part,on=KEY,how='left',validate='one_to_one')
    active[STATS]=active[STATS].fillna(0)
    active['td']=((active.rec_td+active.rush_td)>0).astype(int)
    active['two_td']=((active.rec_td+active.rush_td)>=2).astype(int)
    # Historical team environment, never current game statistics as features.
    t=p.assign(plays=1,pass_rate=p.pass_attempt.fillna(0),neutral_pass_rate=p.pass_attempt.where(p.score_differential.abs().le(7)&p.qtr.le(3)),rush_epa=p.epa.where(p.rush_attempt.eq(1)),pass_epa=p.epa.where(p.pass_attempt.eq(1)),qb_hit_rate=p.qb_hit.where(p.pass_attempt.eq(1)))
    teams=t.groupby(['game_id','posteam'],as_index=False).agg({'plays':'sum','pass_rate':'mean','neutral_pass_rate':'mean','rush_epa':'mean','pass_epa':'mean','qb_hit_rate':'mean'}).rename(columns={'posteam':'team'}).merge(meta,on=['game_id','team'],validate='one_to_one')
    return active,teams,{'active_snap_rows':eligible,'matched_rows':len(active)}

def lagged(df, group, columns, prefix):
    df=df.sort_values(['date','game_id']).copy()
    # Regular-season teams/players have at most one game per week. Assert rather than allowing overlap.
    if df.duplicated([group,'season','week']).any(): raise ValueError(f'Multiple games per {group} / week')
    g=df.groupby(group,sort=False)
    for c in columns:
        for n in (3,5,10):
            df[f'{prefix}{c}_l{n}']=g[c].transform(lambda x: x.shift(1).rolling(n,min_periods=2).mean())
    return df

def features(active, teams):
    p=lagged(active,'player_id',STATS+['offense_pct','td','two_td'],'p_')
    p['history']=p.groupby('player_id').cumcount()
    o=lagged(teams,'team',TEAM_STATS,'o_')
    defense=lagged(teams.rename(columns={'team':'offense','opp':'team'}),'team',TEAM_STATS,'d_')
    p=p.merge(o[['game_id','team']+[c for c in o if c.startswith('o_')]],on=['game_id','team'],how='left',validate='many_to_one')
    p=p.merge(defense[['game_id','team']+[c for c in defense if c.startswith('d_')]],left_on=['game_id','opp'],right_on=['game_id','team'],how='left',validate='many_to_one',suffixes=('','_def'))
    # The defense table is keyed to the defense being faced (opp), not the player's team.
    for pos in ['QB','RB','WR','TE']: p['is_'+pos]=(p.position==pos).astype(int)
    return p

def evaluate(p, test_season):
    p=p[p.history>=3].copy()
    f=[c for c in p if c.startswith(('p_','o_','d_','is_')) or c=='history']
    result=[]
    for week in sorted(p.loc[p.season==test_season,'week'].unique()):
        early=p[(p.season<test_season)|((p.season==test_season)&(p.week<week))]
        late=p[(p.season==test_season)&(p.week==week)]
        for target, volume, positions in [('receiving','targets',['WR','TE','RB']),('rushing','carries',['RB','QB','WR']),('passing','attempts',['QB']),('td',None,['QB','RB','WR','TE']),('two_td',None,['QB','RB','WR','TE'])]:
            a=early[early.position.isin(positions)]; b=late[late.position.isin(positions)]
            if len(a)<300 or not len(b): continue
            x=a[f]; z=b[f]; actual=b[target].to_numpy(); base=b[f'p_{target}_l5'].to_numpy()
            if target in ('td','two_td'):
                if a[target].nunique()<2: continue
                mod=HistGradientBoostingClassifier(max_iter=100,max_leaf_nodes=7,l2_regularization=5,random_state=1,early_stopping=False).fit(x,a[target]); pred=mod.predict_proba(z)[:,1]
                for i, (_,r) in enumerate(b.iterrows()): result.append({'week':int(week),'game':r.game_id,'player_id':r.player_id,'position':r.position,'market':target,'actual':float(actual[i]),'l5':float(base[i]),'direct':float(pred[i])})
            else:
                mod=HistGradientBoostingRegressor(loss='absolute_error',max_iter=100,max_leaf_nodes=7,l2_regularization=5,random_state=1,early_stopping=False).fit(x,a[target]); pred=mod.predict(z)
                vm=HistGradientBoostingRegressor(loss='poisson',max_iter=100,max_leaf_nodes=7,l2_regularization=5,random_state=1,early_stopping=False).fit(x,a[volume]); vol=vm.predict(z)
                league=a[target].sum()/max(1,a[volume].sum()); vprev=b[f'p_{volume}_l10'].to_numpy(); yprev=b[f'p_{target}_l10'].to_numpy()
                eff=(10*yprev+10*league)/(10*vprev+10); joint=vol*eff
                for i, (_,r) in enumerate(b.iterrows()): result.append({'week':int(week),'game':r.game_id,'player_id':r.player_id,'position':r.position,'market':target,'actual':float(actual[i]),'l5':float(base[i]),'direct':float(pred[i]),'opportunity':float(joint[i]),'volume_actual':float(r[volume]),'volume_pred':float(vol[i])})
    out=pd.DataFrame(result)
    if out.empty: raise ValueError('No forward-test rows')
    summary={}
    for market,r in out.groupby('market'):
        cols=['l5','direct']+(['opportunity'] if market not in ('td','two_td') else [])
        valid=r.dropna(subset=cols+['actual']); scores={}
        for c in cols:
            err=valid[c]-valid.actual
            scores[c]=float((err**2).mean() if market in ('td','two_td') else err.abs().mean())
        summary[market]={'n':len(valid),'metric':'Brier' if market in ('td','two_td') else 'MAE','scores':scores}
    return out,summary

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--seasons',nargs='+',type=int,default=[2024,2025,2026]); ap.add_argument('--test-season',type=int,default=2026); ap.add_argument('--cache',type=Path,default=Path('.nhl-data/audit/nflverse-v2')); args=ap.parse_args()
    args.cache.mkdir(parents=True,exist_ok=True)
    ids=read_asset('players','players.parquet',args.cache)
    pbp=pd.concat([read_asset('pbp',f'play_by_play_{s}.parquet',args.cache) for s in args.seasons],ignore_index=True)
    snaps=pd.concat([read_asset('snap_counts',f'snap_counts_{s}.parquet',args.cache) for s in args.seasons],ignore_index=True)
    active,teams,coverage=build_games(pbp,snaps,ids); x=features(active,teams); predictions,summary=evaluate(x,args.test_season)
    predictions.to_csv(args.cache/'forward-predictions.csv',index=False)
    report={'population':'offensive snap participants with >=3 historical games; offensive TD only (no return TD)', 'coverage':coverage,'test_season':args.test_season,'baseline':'prior five games, NOT production model','summary':summary,'production_promotion':False}
    (args.cache/'report.json').write_text(json.dumps(report,indent=2,allow_nan=False)); print(json.dumps(report,indent=2))
if __name__=='__main__': main()
