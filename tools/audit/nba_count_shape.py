"""The NBA's rebounds, assists and threes rungs: the stated chance against what landed, and the shape that fits
(docs/audits/2026-12-02-nba-reb-ast-tpm-calibration.md; Vincent, 2026-12-02: "now do a calibration on rebounds, assists
and threes").

  tools/audit/nba-live-fetch.sh 2026-10-21 2026-12-01 .nhl-data/audit/live
  python3 -I tools/audit/nba_count_shape.py --live .nhl-data/audit/live

Reads the scorecard's graded rungs (`sc-*.json`: line, stated chance, tail, record, price, centre, hit) and each board's
ladders (`games/<date>-<id>.json`: the spread and the tail's weight the rung read at), rebuilds the stated chance (the
negative binomial at the centre and spread, the record blended in, the high-line fit's move kept), then grids the tail's
share and the spread × below / × above the centre on the nights before Nov 11 (A) and scores the pick on the rest (B):
Brier, log loss, landed against stated by the line's distance from the centre, and the plus-money priced rungs.
Needs numpy, pandas, scipy.
"""
import argparse, glob, json, os
import numpy as np, pandas as pd
from scipy.stats import nbinom, poisson

ap = argparse.ArgumentParser(); ap.add_argument('--live', default='.nhl-data/audit/live'); ap.add_argument('--split', default='2026-11-11')
A = ap.parse_args()
MARKETS = ['reb', 'ast', 'tpm']

rows = {}
for f in sorted(glob.glob(os.path.join(A.live, 'sc-*.json'))):
    for r in json.load(open(f))['rows']['rungs']:
        if r['market'] in MARKETS and r.get('p') is not None and r.get('hit') in (0, 1) and r.get('proj') is not None:
            rows[(r['slate'], r['key'], r['market'], r['line'])] = r
R = pd.DataFrame(rows.values())
lad = {}
for f in sorted(glob.glob(os.path.join(A.live, 'games', '*.json'))):
    slate = os.path.basename(f)[:10]
    try: d = json.load(open(f))
    except Exception: continue
    for s in (d.get('sides') or {}).values():
        for p in s.get('players', []):
            for mk in MARKETS:
                l = (p.get('ladders') or {}).get(mk)
                if l and l[0].get('sd') is not None: lad[(slate, p['key'], mk)] = (l[0]['sd'], l[0].get('wModel'))
R['sd'] = [lad.get((a, b, c), (np.nan, np.nan))[0] for a, b, c in zip(R.slate, R.key, R.market)]
R['wModel'] = [lad.get((a, b, c), (np.nan, np.nan))[1] for a, b, c in zip(R.slate, R.key, R.market)]
R = R[R.sd.notna() & R.wModel.notna() & R.model.notna()].copy()
R['half'] = np.where(R.slate < A.split, 'A', 'B')

def tail(line, mu, sd):
    L = np.floor(line + 1e-9); mu = np.maximum(mu, 1e-6); v = sd ** 2
    q = np.clip(mu / np.maximum(v, mu * 1.0001), 1e-9, 1 - 1e-9); n = mu * q / (1 - q)
    return np.where(v <= mu * 1.0001, poisson.sf(L, mu), nbinom.sf(L, n, q))

R['s1'] = np.where(R.emp.notna(), R.wModel * R.model + (1 - R.wModel) * R.emp, R.model)
print('rungs %d, nights %d; the stated chance rebuilt within %.4f (mean |diff|; the rest the high-line fit, kept as a move)'
      % (len(R), R.slate.nunique(), np.abs(tail(R.line.values, R.proj.values, R.sd.values) - R.model).mean()))
br = lambda p, y: float(np.mean((p - y) ** 2))
ll = lambda p, y: float(-np.mean(y * np.log(np.clip(p, 1e-4, 1)) + (1 - y) * np.log(np.clip(1 - p, 1e-4, 1))))

def shaped(q, below, above, share):
    lo = q.line.values < q.proj.values
    m = tail(q.line.values, q.proj.values, q.sd.values * np.where(lo, below, above))
    w = q.wModel.values if share is None else np.full(len(q), share)
    s = np.where(q.emp.notna(), w * m + (1 - w) * q.emp.fillna(0).values, m) + (q.p.values - q.s1.values)
    return np.clip(s, 0.001, 0.999)

ZONES = [-99, -3, -1.5, -0.5, 0.5, 1.5, 3, 99]; ZL = ['<=-3', '-3..-1.5', '-1.5..-.5', 'near', '.5..1.5', '1.5..3', '3+']
for mk in MARKETS:
    q = R[R.market == mk].copy(); y = q.hit.values; a = (q.half == 'A').values; b = ~a
    grid = []
    for below in [0.6, 0.7, 0.8, 0.9, 1.0]:
        for above in [0.7, 0.8, 0.9, 1.0, 1.1]:
            for share in [None, 0.85, 1.0]:
                s = shaped(q, below, above, share); grid.append((below, above, share, br(s[a], y[a]), br(s[b], y[b]), ll(s[b], y[b])))
    grid.sort(key=lambda g: g[3])
    print('\n=== %s  rungs %d   stated: Brier A %.4f B %.4f, log loss B %.4f' % (mk, len(q), br(q.p.values[a], y[a]), br(q.p.values[b], y[b]), ll(q.p.values[b], y[b])))
    for g in grid[:6]: print('  below x%.1f above x%.1f share %-4s  Brier A %.4f B %.4f  log loss B %.4f' % g)
    q['zone'] = pd.cut(q.line - q.proj, ZONES, labels=ZL)
    for below, above in [(1, 1), (0.9, 1), (0.9, 0.8), (0.8, 0.8)]:
        q['new'] = shaped(q, below, above, 1.0)
        t = q.groupby('zone', observed=True).agg(hit=('hit', 'mean'), stated=('p', 'mean'), new=('new', 'mean'))
        pm = q[q.odds.notna() & (q.odds >= 100)]
        print('  tail alone, below x%.1f above x%.1f: Brier A %.4f B %.4f | plus-money priced (n %d) landed %.3f stated %.3f new %.3f'
              % (below, above, br(q.new.values[a], y[a]), br(q.new.values[b], y[b]), len(pm), pm.hit.mean(), pm.p.mean(), pm.new.mean()))
        print('    landed/stated/new by line - centre: ' + '  '.join('%s %.3f/%.3f/%.3f' % (z, h, s, n) for z, h, s, n in zip(t.index, t.hit, t.stated, t.new)))
