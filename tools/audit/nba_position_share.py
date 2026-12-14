"""Does the opponent's position split predict a player's assists (and rebounds) beyond what the board reads?

Vincent, 2026-12-14, on Quickley's assists against CHA (PropFinder: CHA gives PGs 9.3 a game, #9; the board's matchup
x0.964): "why to all positions? ... the share to PG should be higher because that is a weakness", then "are we storing
the final lineup after each game to find out if those positions really held true?" and "store nightly positions then
run the PG test".

Reads the rows of tools/audit/nba-position-share.mjs (the site's stored nights of this season, the board's own
projections per player from /api/v1/picks/nba/<id>, each night's positions from lib/nba/night-positions.js):
  1. How the positions held: the night's position against the season's book the card used.
  2. The opponent's assists to each position per game, from the nightly positions, against PropFinder's table.
  3. The test: a Poisson fit with the board's projection without its matchup as the offset, each opponent read as
     log(read / league), shrunk toward 1 at gp / (gp + 10) as the board does; fitted on the early nights, scored
     unchanged on the later ones (deviance against the board as shipped, by night with its standard error).

  python3 -I tools/audit/nba_position_share.py --data .nhl-data/audit/nba-nights --split 2026-11-24 --out docs/audits/2026-12-14-nba-position-share-tables.md
Needs numpy.
"""
import argparse, json, math, os, glob
from collections import defaultdict
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('--data', required=True)
ap.add_argument('--split', default='2026-11-24')
ap.add_argument('--out', default=None)
ap.add_argument('--k', type=float, default=10.0)
a = ap.parse_args()

rows = json.load(open(os.path.join(a.data, 'rows.json')))
pg = json.load(open(os.path.join(a.data, 'pg.json')))
POS = ['PG', 'SG', 'SF', 'PF', 'C']
WIDE = {'G': ['PG', 'SG'], 'F': ['SF', 'PF']}
out = []
say = lambda s='': out.append(s)
f1 = lambda x: '—' if x is None or (isinstance(x, float) and math.isnan(x)) else f'{x:.1f}'
f2 = lambda x: '—' if x is None or (isinstance(x, float) and math.isnan(x)) else f'{x:.2f}'
f3 = lambda x: '—' if x is None or (isinstance(x, float) and math.isnan(x)) else f'{x:.3f}'

say('# Tables: the position split, tested (2026-12-14)')
say()
dates = sorted({r['date'] for r in pg})
say(f'This season\'s stored nights {dates[0]} – {dates[-1]} ({len(dates)} nights with box scores), {len(pg):,} player-games, {len(rows):,} of them projected by the board.')
say()

# ── 1. How the positions held ────────────────────────────────────────────────────────────────────────────────────
say('## 1. The night\'s position against the season\'s book')
say()
say('Where each player-game\'s position came from that night (lib/nba/night-positions.js): RotoWire\'s five for a starter it named, else the night\'s depth chart, else the roster position, else ESPN\'s group.')
say()
by = defaultdict(int)
for r in pg: by[r['nightFrom'] or 'none'] += 1
say('| From | Player-games | Share |'); say('| --- | --- | --- |')
for k in ['lineup', 'depth', 'roster', 'espn', 'none']:
    if by[k]: say(f'| {k} | {by[k]:,} | {100*by[k]/len(pg):.1f}% |')
say()
both = [r for r in pg if r['night'] in POS and r['book'] in POS]
diff = [r for r in both if r['night'] != r['book']]
say(f'Placed at one of the five spots both ways: {len(both):,} player-games; the night\'s position differs from the season book\'s on {len(diff):,} ({100*len(diff)/max(1,len(both)):.1f}%).')
say()
say('| Season book → night | Player-games | Minutes a game | Assists a game |'); say('| --- | --- | --- | --- |')
pairs = defaultdict(list)
for r in diff: pairs[(r['book'], r['night'])].append(r)
for (b, n), xs in sorted(pairs.items(), key=lambda kv: -len(kv[1]))[:12]:
    say(f'| {b} → {n} | {len(xs)} | {np.mean([x["min"] for x in xs]):.1f} | {np.mean([x["ast"] or 0 for x in xs]):.1f} |')
say()
st = [r for r in pg if r['starter']]
st_diff = [r for r in st if r['night'] in POS and r['book'] in POS and r['night'] != r['book']]
say(f'Starters: {len(st):,} player-games, {len(st_diff):,} at another spot than the book\'s ({100*len(st_diff)/max(1,len(st)):.1f}%).')
say()
# RotoWire's five against who started.
same = defaultdict(int)
for f in sorted(glob.glob(os.path.join(a.data, '*', 'positions.json'))):
    night = json.load(open(f))
    for t in night.get('teams', {}).values():
        same[{True: 'same five', False: 'another five', None: 'no five on record'}[t.get('sameFive')]] += 1
say('RotoWire\'s last five against the box score\'s starters, team-nights: ' + ', '.join(f'{k} {v}' for k, v in same.items()) + '.')
say()

# ── 2. The opponent's assists to each position ───────────────────────────────────────────────────────────────────
def tables(through, key):
    """Opponent → spot → stat totals and games, from the player-games before `through`, placed by `key` (night / book)."""
    tot = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))
    games = defaultdict(set)
    for r in pg:
        if r['date'] >= through: continue
        games[r['opp']].add(r['game'])
        pos = r[key]
        spots = [pos] if pos in POS else WIDE.get(pos, [])
        for s in spots:
            for stat in ('ast', 'reb', 'pts'):
                tot[r['opp']][s][stat] += (r[stat] or 0) / len(spots)
        for stat in ('ast', 'reb', 'pts'):
            tot[r['opp']]['ALL'][stat] += r[stat] or 0
    return tot, {t: len(g) for t, g in games.items()}

end = '9999-12-31'
tn, gn = tables(end, 'night')
tb, gb = tables(end, 'book')
last_pull = None
for d in sorted(os.listdir(a.data), reverse=True):
    p = os.path.join(a.data, d, 'pull.json')
    if os.path.exists(p):
        last_pull = json.load(open(p)); break
pf = (last_pull or {}).get('defense', {}).get('teams', {}) or {}
say('## 2. What each defense gives up per game to each spot, assists')
say()
say(f'The season to {dates[-1]}: from the nightly positions, from the season book the card used, and PropFinder\'s table in the last stored pull.')
say()
say('| Spot | League a game (nightly) | Correlation with PropFinder\'s, nightly | Correlation, the book | Spread across teams (sd), nightly | PropFinder\'s sd |')
say('| --- | --- | --- | --- | --- | --- |')
for s in POS:
    teams = sorted(t for t in gn if t in pf and s in pf[t])
    xn = np.array([tn[t][s]['ast'] / gn[t] for t in teams]); xb = np.array([tb[t][s]['ast'] / gb[t] for t in teams])
    xp = np.array([pf[t][s]['ast'] for t in teams])
    say(f'| {s} | {xn.mean():.2f} | {np.corrcoef(xn, xp)[0,1]:.2f} | {np.corrcoef(xb, xp)[0,1]:.2f} | {xn.std():.2f} | {xp.std():.2f} |')
say()
say('The share of a defense\'s assists allowed that goes to its PGs, nightly positions (league share = the league\'s PG assists over all):')
say()
lg_pg = sum(tn[t]['PG']['ast'] for t in gn) / sum(tn[t]['ALL']['ast'] for t in gn)
say(f'League: {100*lg_pg:.1f}%.')
say()
say('| Team | Games | All a game | To PGs a game (nightly) | Share | The book\'s | PropFinder\'s PG |'); say('| --- | --- | --- | --- | --- | --- | --- |')
order = sorted(gn, key=lambda t: -tn[t]['PG']['ast'] / max(1e-9, tn[t]['ALL']['ast']))
for t in order:
    g = gn[t]
    say(f'| {t} | {g} | {tn[t]["ALL"]["ast"]/g:.1f} | {tn[t]["PG"]["ast"]/g:.1f} | {100*tn[t]["PG"]["ast"]/tn[t]["ALL"]["ast"]:.1f}% | {tb[t]["PG"]["ast"]/gb[t]:.1f} | {f1(pf.get(t,{}).get("PG",{}).get("ast"))} |')
say()

# ── 3. The test ──────────────────────────────────────────────────────────────────────────────────────────────────
def shrink(ratio, gp, k):
    if ratio is None or gp is None or not (ratio > 0): return 1.0
    w = gp / (gp + k)
    return 1 + (ratio - 1) * w

# The night's tables from the nightly positions, before each date (memoised per date).
memo = {}
def ours(date):
    if date not in memo:
        t, g = tables(date, 'night')
        lg = {}
        for s in POS + ['ALL']:
            for stat in ('ast', 'reb'):
                n = sum(g.values())
                lg[(s, stat)] = sum(t[x][s][stat] for x in g) / n if n else None
        memo[date] = (t, g, lg)
    return memo[date]

def ms(t):
    from datetime import datetime
    try: return datetime.fromisoformat(t.replace('Z', '+00:00')).timestamp()
    except Exception: return None

def leaked(r):
    """The night's stored pull came after this game could have ended (tip + 2.5 h): its logs and tables may hold the game."""
    p, t = ms(r.get('pullAt') or ''), ms(r.get('tip') or '')
    return p is not None and t is not None and p > t + 2.5 * 3600

def poisson_fit(y, off, X):
    """IRLS with an offset and an intercept. Returns beta, se."""
    n = len(y)
    Z = np.column_stack([np.ones(n)] + ([X] if X is not None and X.size else []))
    beta = np.zeros(Z.shape[1]); beta[0] = math.log(max(1e-9, y.mean())) - off.mean()
    for _ in range(50):
        eta = off + Z @ beta; mu = np.exp(eta)
        W = mu; zz = eta - off + (y - mu) / mu
        A = Z.T @ (Z * W[:, None]); b = Z.T @ (W * zz)
        nb = np.linalg.solve(A + 1e-9 * np.eye(len(beta)), b)
        if np.max(np.abs(nb - beta)) < 1e-9: beta = nb; break
        beta = nb
    mu = np.exp(off + Z @ beta)
    cov = np.linalg.inv(Z.T @ (Z * mu[:, None]))
    return beta, np.sqrt(np.diag(cov))

def predict(beta, off, X):
    n = len(off)
    Z = np.column_stack([np.ones(n)] + ([X] if X is not None and X.size else []))
    return np.exp(off + Z @ beta)

def dev(y, mu):
    with np.errstate(divide='ignore', invalid='ignore'):
        t = np.where(y > 0, y * np.log(y / mu), 0.0)
    return 2 * (t - (y - mu))

for stat, label in (('ast', 'Assists'), ('reb', 'Rebounds')):
    R = [r for r in rows if r.get(stat) is not None and r.get(f'{stat}_exp') and r.get(f'{stat}_matchup') and r[f'{stat}_exp'] > 0 and r['spot'] in POS]
    # A pull stored after the game could have ended may carry it in his logs and the tables: those rows are left out.
    late = sum(1 for r in R if leaked(r))
    R = [r for r in R if not leaked(r)]
    y = np.array([r[stat] for r in R], dtype=float)
    exp_ = np.array([r[f'{stat}_exp'] for r in R], dtype=float)
    m = np.array([r[f'{stat}_matchup'] for r in R], dtype=float)
    base = np.log(exp_ / m)
    K = a.k
    allr = np.array([math.log(shrink((r[f'{stat}_all'] or 0) / r[f'{stat}_lgAll'] if r.get(f'{stat}_lgAll') else None, r.get(f'{stat}_allGp'), K)) for r in R])
    posr = np.array([math.log(shrink((r[f'{stat}_pos'] or 0) / r[f'{stat}_lgPos'] if r.get(f'{stat}_lgPos') else None, r.get(f'{stat}_posGp'), K)) for r in R])
    posl10 = np.array([math.log(shrink((r[f'{stat}_posL10'] or 0) / r[f'{stat}_lgPos'] if r.get(f'{stat}_lgPos') and r.get(f'{stat}_posL10') is not None else None, r.get(f'{stat}_posL10Gp'), K / 2)) for r in R])
    on = []; oa = []
    for r in R:
        t, g, lg = ours(r['date'])
        gp = g.get(r['opp'], 0)
        if gp and lg[(r['spot'], stat)]:
            on.append(math.log(shrink((t[r['opp']][r['spot']][stat] / gp) / lg[(r['spot'], stat)], gp, K)))
            oa.append(math.log(shrink((t[r['opp']]['ALL'][stat] / gp) / lg[('ALL', stat)], gp, K)))
        else:
            on.append(0.0); oa.append(0.0)
    on = np.array(on); oa = np.array(oa)
    tilt = posr - allr; tilt_o = on - oa
    fit = np.array([r['date'] < a.split for r in R]); chk = ~fit
    spots = np.array([r['spot'] for r in R])
    say(f'## 3{"a" if stat == "ast" else "b"}. {label}: what predicts beyond the board')
    say()
    say(f'{len(R):,} projected player-games ({fit.sum():,} on the fit nights before {a.split}, {chk.sum():,} on the check nights from it). '
        f'{late:,} more were left out: the night\'s stored pull came after the game could have ended (tip + 2.5 h). The board\'s matchup on these rows: mean x{m.mean():.3f}, sd {m.std():.3f}.')
    say()
    variants = [
        ('The board as shipped (offset: its projection)', np.log(exp_), None, []),
        ('Its own read, no matchup', base, None, []),
        ('Own read × all positions (PropFinder, season)', base, allr[:, None], ['all']),
        ('Own read × his spot (PropFinder\'s cell, season)', base, posr[:, None], ['spot']),
        ('Own read × all × the spot\'s share (PropFinder)', base, np.column_stack([allr, tilt]), ['all', 'share']),
        ('Own read × all × the spot\'s last ten', base, np.column_stack([allr, posl10]), ['all', 'spot L10']),
        ('Own read × his spot (nightly positions, ours)', base, on[:, None], ['spot (ours)']),
        ('Own read × all × the spot\'s share (nightly positions, ours)', base, np.column_stack([oa, tilt_o]), ['all (ours)', 'share (ours)']),
        ('The board as shipped × the spot\'s share (PropFinder)', np.log(exp_), tilt[:, None], ['share']),
        ('The board as shipped × the spot\'s share (ours)', np.log(exp_), tilt_o[:, None], ['share (ours)']),
    ]
    ref = None
    say('| Read | Elasticities on the fit (z) | Check: deviance gain vs the board, ‰ | ± (95%, by night) | Check MAE | Check MAE at PG | Elasticities on every night (z) |')
    say('| --- | --- | --- | --- | --- | --- | --- |')
    by_night = np.array([r['date'] for r in R])
    for name, off, X, names in variants:
        Xf = X[fit] if X is not None else None
        beta, se = poisson_fit(y[fit], off[fit], Xf)
        mu = predict(beta, off[chk], X[chk] if X is not None else None)
        d = dev(y[chk], mu)
        if ref is None: ref = d
        gain = (ref.sum() - d.sum()) / ref.sum() * 1000
        nights = sorted(set(by_night[chk]))
        per = np.array([(ref[by_night[chk] == n] - d[by_night[chk] == n]).sum() for n in nights])
        ci = 1.96 * per.std(ddof=1) * math.sqrt(len(per)) / ref.sum() * 1000 if len(per) > 1 else float('nan')
        mae = np.abs(y[chk] - mu).mean()
        pgm = spots[chk] == 'PG'
        mae_pg = np.abs(y[chk][pgm] - mu[pgm]).mean() if pgm.any() else float('nan')
        el = ', '.join(f'{n} {beta[i+1]:+.2f} ({beta[i+1]/se[i+1]:+.1f})' for i, n in enumerate(names)) or '—'
        ba, sa = poisson_fit(y, off, X)
        ea = ', '.join(f'{n} {ba[i+1]:+.2f} ({ba[i+1]/sa[i+1]:+.1f})' for i, n in enumerate(names)) or '—'
        say(f'| {name} | {el} | {gain:+.1f} | {ci:.1f} | {mae:.3f} | {mae_pg:.3f} | {ea} |')
    say()
    # At PG alone (and the guards): the share's elasticity on the rows where it should matter most.
    for group, mask in (('PG', spots == 'PG'), ('PG and SG', np.isin(spots, ['PG', 'SG'])), ('C', spots == 'C')):
        if mask.sum() < 200: continue
        say(f'**{group} alone** ({mask.sum():,} player-games, {(mask & fit).sum():,} on the fit):')
        say()
        say('| Read | Elasticities on the fit (z) | Check: deviance gain vs the board, ‰ | ± | Check MAE |'); say('| --- | --- | --- | --- | --- |')
        refg = None
        for name, off, X, names in variants:
            if name.startswith('Own read × all × the spot\'s last ten'): continue
            fm = mask & fit; cm = mask & chk
            beta, se = poisson_fit(y[fm], off[fm], X[fm] if X is not None else None)
            mu = predict(beta, off[cm], X[cm] if X is not None else None)
            d = dev(y[cm], mu)
            if refg is None: refg = d
            gain = (refg.sum() - d.sum()) / refg.sum() * 1000
            nights = sorted(set(by_night[cm]))
            per = np.array([(refg[by_night[cm] == n] - d[by_night[cm] == n]).sum() for n in nights])
            ci = 1.96 * per.std(ddof=1) * math.sqrt(len(per)) / refg.sum() * 1000 if len(per) > 1 else float('nan')
            el = ', '.join(f'{n} {beta[i+1]:+.2f} ({beta[i+1]/se[i+1]:+.1f})' for i, n in enumerate(names)) or '—'
            say(f'| {name} | {el} | {gain:+.1f} | {ci:.1f} | {np.abs(y[cm] - mu).mean():.3f} |')
        say()
    # The residual against the share: does the board run low where the opponent's split favours his spot?
    say(f'The board\'s miss ({label.lower()} − its projection) by third of the spot\'s share (PropFinder\'s, season), all nights:')
    say()
    say('| Share third | Player-games | Share (×) | Board projection | Actual | Miss | At PG: n | At PG: miss |'); say('| --- | --- | --- | --- | --- | --- | --- | --- |')
    q = np.quantile(tilt, [1/3, 2/3])
    for i, (lo, hi) in enumerate(((-9, q[0]), (q[0], q[1]), (q[1], 9))):
        mk = (tilt > lo) & (tilt <= hi)
        pk = mk & (spots == 'PG')
        say(f'| {["low", "middle", "high"][i]} | {mk.sum():,} | {np.exp(tilt[mk]).mean():.3f} | {exp_[mk].mean():.2f} | {y[mk].mean():.2f} | {(y[mk] - exp_[mk]).mean():+.2f} | {pk.sum():,} | {(y[pk] - exp_[pk]).mean():+.2f} |')
    say()

text = '\n'.join(out) + '\n'
if a.out:
    open(a.out, 'w').write(text)
print(text)
