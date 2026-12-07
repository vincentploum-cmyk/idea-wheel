#!/usr/bin/env python3
"""Reverse-engineer the games where a player beat the board by a lot (points +10, rebounds +6, assists +6, threes +4).
For each: where the extra came from (minutes or rate; shots, makes, chances), and which things known before the tip
were more common than in all games. python3 -I tools/audit/nba_blowups.py --raw .nhl-data/audit/nba --rows <site-rows.csv> --context <context.pkl>"""
import json, glob, os, sys, argparse
import pandas as pd, numpy as np
ap = argparse.ArgumentParser(); ap.add_argument('--raw'); ap.add_argument('--rows'); ap.add_argument('--context'); ap.add_argument('--out', default=None)
a = ap.parse_args()
TH = {'pts': 10, 'reb': 6, 'ast': 6, 'tpm': 4}

def pair(s):
    try: m, t = s.split('-'); return int(m), int(t)
    except Exception: return 0, 0
box, team = [], []
for f in glob.glob(os.path.join(a.raw, 'games', '*.json')):
    d = json.load(open(f)); gid = os.path.basename(f)[:-5]
    comp = (d.get('header', {}).get('competitions') or [{}])[0]
    cs = {c['team']['abbreviation']: c for c in comp.get('competitors', [])}
    if len(cs) != 2: continue
    per = max(len(c.get('linescores') or []) for c in cs.values())
    pc = (d.get('pickcenter') or [{}])[0]
    for t in d['boxscore'].get('teams', []):
        ab = t['team']['abbreviation']; st = {s.get('label'): s.get('displayValue') for s in t.get('statistics', [])}
        fg = pair(st.get('FG', '')); tp = pair(st.get('3PT', '')); ft = pair(st.get('FT', ''))
        team.append(dict(game=gid, team=ab, score=float(cs[ab].get('score') or 0), home=cs[ab].get('homeAway') == 'home', periods=per,
                         fgm=fg[0], fga=fg[1], tpa_t=tp[1], fta_t=ft[1], reb_t=float(st.get('Rebounds') or 0), ast_t=float(st.get('Assists') or 0), to_t=float(st.get('Total Turnovers') or st.get('Turnovers') or 0),
                         total=pc.get('overUnder'), spread_home=pc.get('spread')))
    for p in d['boxscore'].get('players', []):
        ab = p['team']['abbreviation']
        for blk in p.get('statistics', []):
            nm = blk['names']
            for at in blk.get('athletes', []):
                if not at.get('stats') or not at.get('athlete', {}).get('id'): continue
                s = dict(zip(nm, at['stats'])); fg = pair(s.get('FG', '')); tp = pair(s.get('3PT', '')); ft = pair(s.get('FT', ''))
                box.append(dict(game=gid, team=ab, espnId=str(at['athlete']['id']), fga=fg[1], fgm=fg[0], tpa=tp[1], fta=ft[1], oreb=float(s.get('OREB') or 0), pf=float(s.get('PF') or 0), tov=float(s.get('TO') or 0)))
box = pd.DataFrame(box); T = pd.DataFrame(team)
O = T.rename(columns={c: 'o_' + c for c in T.columns if c not in ('game',)}); T = T.merge(O, on='game'); T = T[T.team != T.o_team]
T['margin'] = T.score - T.o_score; T['ot'] = T.periods > 4
T['spread'] = np.where(T.home, T.spread_home, -T.spread_home.astype(float)) if T.spread_home.notna().any() else np.nan
T['poss'] = T.fga + 0.44 * T.fta_t + T.to_t
T['rebch'] = (T.fga - T.fgm) + (T.o_fga - T.o_fgm)          # missed shots in the game: his rebound chances

R = pd.read_csv(a.rows, low_memory=False); R['game'] = R.game.astype(str); R['espnId'] = R.espnId.astype(str)
R = R[(R.actualMin > 0) & R.market.isin(TH) & R.exp.notna()]
R = R.merge(box, on=['game', 'team', 'espnId'], how='left').merge(T[['game', 'team', 'margin', 'ot', 'spread', 'total', 'poss', 'rebch', 'o_fga', 'o_fgm', 'fga', 'fgm', 'o_tpa_t', 'o_to_t', 'score', 'o_score']].rename(columns={'fga': 't_fga', 'fgm': 't_fgm'}), on=['game', 'team'], how='left')
R['slate'] = pd.to_datetime(R.slate)
# things known before the tip, from earlier games only
T = T.merge(R[['game', 'slate']].drop_duplicates(), on='game').sort_values('slate')
for c, src in (('opp_rebch', 'rebch'), ('opp_poss', 'poss'), ('opp_tpa_allowed', 'o_tpa_t'), ('opp_ast_allowed', 'o_ast_t'), ('opp_reb_allowed', 'o_reb_t'), ('opp_pts_allowed', 'o_score')):
    T[c] = T.groupby('team')[src].transform(lambda s: s.shift().expanding().mean())
opp = T[['game', 'team', 'opp_rebch', 'opp_poss', 'opp_tpa_allowed', 'opp_ast_allowed', 'opp_reb_allowed', 'opp_pts_allowed']].rename(columns={'team': 'o_abbr'})
tm = T[['game', 'team', 'o_team']].rename(columns={'o_team': 'o_abbr'})
R = R.merge(tm, on=['game', 'team'], how='left').merge(opp, on=['game', 'o_abbr'], how='left')
for c in ('opp_rebch', 'opp_poss', 'opp_tpa_allowed', 'opp_ast_allowed', 'opp_reb_allowed', 'opp_pts_allowed'):
    R[c + '_hi'] = R[c] >= R.groupby('slate')[c].transform('median').fillna(R[c].median())
    q = R[c].quantile(0.8); R[c + '_top'] = R[c] >= q
# outs by group, his team and the opponent
C = pd.read_pickle(a.context); C['game'] = C.game.astype(str); C['espnId'] = C.espnId.astype(str)
grp = C.groupby('espnId').grp.agg(lambda s: s.mode().iat[0]).to_dict()
G = C.groupby(['game', 'team']).outs.first().reset_index()
for g in 'BGW': G['out' + g] = G.outs.map(lambda o: sum(grp.get(str(x)) == g for x in o))
G['outN'] = G.outs.map(len)
R = R.merge(G.drop(columns='outs'), on=['game', 'team'], how='left').merge(G.drop(columns='outs').rename(columns={'team': 'o_abbr', **{c: 'o_' + c for c in ('outB', 'outG', 'outW', 'outN')}}), on=['game', 'o_abbr'], how='left')
R = R.merge(C[['game', 'espnId', 'grp', 'start', 'recent_sim']], on=['game', 'espnId'], how='left')
# his own earlier games: how often he has done it, how wide he runs
R = R.sort_values('slate'); R['res'] = R.actual - R.exp
g = R.groupby(['espnId', 'market'])
R['prevMax'] = g.actual.transform(lambda s: s.shift().expanding().max()); R['prevSd'] = g.actual.transform(lambda s: s.shift().expanding().std()); R['prevN'] = g.cumcount()
R['prevMin'] = g.actualMin.transform(lambda s: s.shift().rolling(5, min_periods=1).mean()); R['prevMinMax'] = g.actualMin.transform(lambda s: s.shift().expanding().max())
R['th'] = R.market.map(TH); R['big'] = R.res >= R.th
R['reach'] = R.prevMax >= R.exp + R.th                     # he has already had a game that would clear it
R['minOver'] = R.actualMin - R.minTonight
R['rateExp'] = R.exp / R.minTonight.clip(lower=1); R['fromMin'] = R.minOver * R.rateExp; R['fromRate'] = R.res - R.fromMin
if a.out: R.to_pickle(a.out)

n_pg = R.groupby(['game', 'espnId']).ngroups
print(f"{n_pg} player-games this season; " + ', '.join(f"{m} +{t}: {int(R[(R.market == m)].big.sum())}" for m, t in TH.items()))
for m, t in TH.items():
    X = R[R.market == m]; B = X[X.big]; base = len(B) / len(X)
    print(f"\n=== {m} +{t}: {len(B)} of {len(X)} ({100 * base:.2f}%) | board {B.exp.mean():.1f}, got {B.actual.mean():.1f}")
    print(f"  where it came from: minutes {B.minTonight.mean():.1f} -> {B.actualMin.mean():.1f} ({B.minOver.mean():+.1f}); of the +{B.res.mean():.1f}, minutes gave {B.fromMin.mean():+.1f}, his rate {B.fromRate.mean():+.1f}")
    print(f"  minutes over the board: 6+ {100 * (B.minOver >= 6).mean():.0f}% (all games {100 * (X.minOver >= 6).mean():.0f}%), within 3 {100 * (B.minOver.abs() < 3).mean():.0f}%; overtime {100 * B.ot.mean():.0f}% ({100 * X.ot.mean():.0f}%)")
    if m == 'reb': print(f"  missed shots in the game {B.rebch.mean():.1f} (all {X.rebch.mean():.1f}); his offensive rebounds {B.oreb.mean():.1f} of {B.actual.mean():.1f}")
    if m == 'pts': print(f"  shots {B.fga.mean():.1f} FGA, {B.fta.mean():.1f} FTA; per minute {(B.fga / B.actualMin).mean():.2f} FGA (all {(X.fga / X.actualMin.clip(lower=1)).mean():.2f})")
    if m == 'tpm': print(f"  attempts {B.tpa.mean():.1f} for {B.actual.mean():.1f} made ({100 * B.actual.sum() / B.tpa.sum():.0f}%); all games {100 * X.actual.sum() / max(X.tpa.sum(), 1):.0f}%")
    conds = {
        'starter': X.start == 1, 'bench': X.start == 0, 'promoted': X.role == 'promoted', 'demoted': X.role == 'demoted',
        'big': X.grp == 'B', 'guard': X.grp == 'G', 'wing': X.grp == 'W',
        'board minutes 30+': X.minTonight >= 30, 'board minutes 22-30': (X.minTonight >= 22) & (X.minTonight < 30), 'board minutes <22': X.minTonight < 22,
        'board number top fifth': X.exp >= X.exp.quantile(0.8), 'board number bottom half': X.exp < X.exp.median(),
        'he has reached it before': X.reach == True, 'never reached it (5+ games)': (X.reach == False) & (X.prevN >= 5),
        'his team: 3+ out': X.outN >= 3, 'his team: a big out': X.outB >= 1, 'his team: 2+ bigs out': X.outB >= 2, 'his team: a guard out': X.outG >= 1, 'his team: 2+ guards out': X.outG >= 2,
        'same group out on his team': ((X.grp == 'B') & (X.outB >= 1)) | ((X.grp == 'G') & (X.outG >= 1)) | ((X.grp == 'W') & (X.outW >= 1)),
        '2+ of his group out': ((X.grp == 'B') & (X.outB >= 2)) | ((X.grp == 'G') & (X.outG >= 2)) | ((X.grp == 'W') & (X.outW >= 2)),
        'opponent: a big out': X.o_outB >= 1, 'opponent: 2+ bigs out': X.o_outB >= 2, 'opponent: 3+ out': X.o_outN >= 3, 'opponent: 5+ out': X.o_outN >= 5,
        'favourite by 6+': X.spread <= -6, 'underdog by 6+': X.spread >= 6, 'close line (within 3)': X.spread.abs() <= 3,
        'total 235+': X.total >= 235, 'total under 222': X.total < 222,
        'opponent top fifth: missed shots per game': X.opp_rebch_top, 'opponent top fifth: pace': X.opp_poss_top, 'opponent top fifth: threes allowed (attempts)': X.opp_tpa_allowed_top,
        'opponent top fifth: assists allowed': X.opp_ast_allowed_top, 'opponent top fifth: rebounds allowed': X.opp_reb_allowed_top, 'opponent top fifth: points allowed': X.opp_pts_allowed_top,
        'board matchup 1.05+': X.matchup >= 1.05, 'board matchup under 0.95': X.matchup < 0.95,
        'out lift on the board (1.05+)': X.outM >= 1.05, 'team ceiling cut (under 0.97)': X.teamScale < 0.97,
        'company unlike his recent games': X.recent_sim < 0.75, 'home': X.venue == 'H',
        'board minutes under his last five': X.minTonight < X.prevMin - 2, 'board minutes over his last five': X.minTonight > X.prevMin + 2,
    }
    out = []
    for k, mk in conds.items():
        mk = mk.fillna(False).astype(bool); n = int(mk.sum())
        if n < 80: continue
        r = X[mk].big.mean(); se = (base * (1 - base) / n) ** .5
        out.append((r / base, k, n, int(X[mk].big.sum()), (r - base) / se, X[mk].res.mean()))
    for lift, k, n, hits, z, bias in sorted(out, reverse=True):
        if abs(z) >= 1.6: print(f"  {k:46s} {hits:4d} of {n:5d}  x{lift:.2f}  (z {z:+.1f}; average miss {bias:+.2f})")
    L = B.sort_values('res', ascending=False).head(12)
    for r in L.itertuples(): print(f"    {str(r.slate)[:10]} {r.player:24s} {r.team} v {r.o_abbr}: board {r.exp:.1f} got {r.actual:.0f}, minutes {r.minTonight:.0f} -> {r.actualMin:.0f}, {'start' if r.start == 1 else 'bench'}, his outs {r.outN:.0f} / theirs {r.o_outN:.0f}")
