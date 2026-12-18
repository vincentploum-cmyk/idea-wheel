"""Grade the rink head's named skater under Goals (Vincent, 2026-12-17: Kakko vs CBJ, then Fiala vs PIT).

The rule as asked: the skater the rink head names ("most to the LW1 · tonight Kakko", and "2nd the …"), with the
opponent's Goals/G allowed to his position on the L15 table in the top 5; then the variants (top 3 / 6 / 10, the slot's
own rank, the season and L10 tables, the team verdict, by line and by the size of the read).

Read = the board's goals read for that morning as the scorecard rebuilds it (`studyG`, the study's lambda, leak-free):
P(1+) = 1 - exp(-lambda). The book = the stored anytime price on the export (`goalOdds`, `goalImplied`) from BOOK_FROM:
the pulls of Dec 2 - 6 stored pick'em and prediction-market figures (Underdog, Prophet X, Pick 6 ...) as the goal and
shots prices, before the books' own odds were read (`withBookOdds`, 2026-12-07), so those nights are not a book.

  python3 -I tools/audit/nhl_named_slot.py --replay named-slot.csv --scorecard <dir of ?rows=1 JSON chunks> \
      [--pf <dir of PropFinder L15 history: <date>-<pos>-l15.json>]

The scorecard chunks: GET /api/nhl/data/scorecard?from=<d>&to=<d+4>&rows=1 (sync token), five days a call (a whole
season in one call runs past Cloudflare's 100 s). The PropFinder files: data/propfinder/history/<date>/opponents-<pos>-l15-<year>.json.
"""
import argparse, csv, glob, json, math, os, unicodedata

ap = argparse.ArgumentParser()
ap.add_argument('--replay', required=True)
ap.add_argument('--scorecard', required=True)
ap.add_argument('--pf', default=None)
args = ap.parse_args()
BOOK_FROM = '2026-12-07'


def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return ''.join(ch for ch in s if ch.isalnum())


sc = {}
for f in sorted(glob.glob(os.path.join(args.scorecard, '*.json'))):
    for r in json.load(open(f)).get('rows', []):
        sc[(r['date'], r['team'], norm(r['name']))] = r

rows, miss = [], 0
for r in csv.DictReader(open(args.replay)):
    s = sc.get((r['date'], r['team'], norm(r['name'])))
    if not s or s.get('studyG') is None:
        miss += 1
        continue
    r['lam'] = float(s['studyG'])
    r['p'] = 1 - math.exp(-r['lam'])
    r['goals'] = int(r['g'])
    r['hit'] = 1 if r['goals'] >= 1 else 0
    r['odds'], r['implied'] = s.get('goalOdds'), s.get('goalImplied')
    rows.append(r)


def payout(odds):
    o = float(odds)
    return o / 100 if o > 0 else 100 / -o


def summ(label, sel):
    n = len(sel)
    if not n:
        print(f'| {label} | 0 | | | | | |')
        return
    hits = sum(r['hit'] for r in sel)
    exp = sum(r['p'] for r in sel)
    var = sum(r['p'] * (1 - r['p']) for r in sel)
    z = (hits - exp) / math.sqrt(var) if var else 0
    priced = [r for r in sel if r['odds'] not in (None, '') and r['date'] >= BOOK_FROM]
    book = ''
    if priced:
        pnl = sum((payout(r['odds']) if r['hit'] else -1) for r in priced)
        book = (f"{len(priced)}: book {sum(float(r['implied']) for r in priced) / len(priced):.1%}, "
                f"hit {sum(r['hit'] for r in priced) / len(priced):.1%}, flat {pnl / len(priced):+.1%}")
    print(f'| {label} | {n} | {exp / n:.1%} | {hits / n:.1%} | x{hits / exp:.2f} | {z:+.2f} | {book} |')


def num(v):
    return float(v) if v not in ('', None) else None


def top(k, r, n=5):
    v = num(r[k])
    return v is not None and v <= n


named = lambda r: r['isMost'] == '1' or r['isNext'] == '1'
slot_top = lambda r, k: (r['isMost'] == '1' and top('mostRank', r, k)) or (r['isNext'] == '1' and top('nextRank', r, k))
MID = '2026-11-11'

GROUPS = [
    ('every graded skater-game', lambda r: True),
    ('named first ("most to the …")', lambda r: r['isMost'] == '1'),
    ('named second ("2nd the …")', lambda r: r['isNext'] == '1'),
    ('L15 Goals/G top 5 at his position, anyone', lambda r: top('gRankL15', r)),
    ('**RULE: named first + L15 Goals/G top 5**', lambda r: r['isMost'] == '1' and top('gRankL15', r)),
    ('named first or second + L15 top 5', lambda r: named(r) and top('gRankL15', r)),
    ('named first + L15 top 3', lambda r: r['isMost'] == '1' and top('gRankL15', r, 3)),
    ('named first + L15 top 6', lambda r: r['isMost'] == '1' and top('gRankL15', r, 6)),
    ('named first + L15 rank 6-32', lambda r: r['isMost'] == '1' and num(r['gRankL15']) and num(r['gRankL15']) > 5),
    ('named 1st/2nd + L15 top 10', lambda r: named(r) and top('gRankL15', r, 10)),
    ('named 1st/2nd at a slot ranked #1 (Fiala)', lambda r: slot_top(r, 1)),
    ('named 1st/2nd at a slot ranked top 3', lambda r: slot_top(r, 3)),
    ('named 1st/2nd, slot top 3 + L15 top 6', lambda r: slot_top(r, 3) and top('gRankL15', r, 6)),
    ('named first + season Goals/G top 5', lambda r: r['isMost'] == '1' and top('gRankSeason', r)),
    ('named first + L10 Goals/G top 5', lambda r: r['isMost'] == '1' and top('gRankL10', r)),
    ('named first + team verdict top 5 (L15 goals)', lambda r: r['isMost'] == '1' and top('teamGRankL15', r)),
    ('RULE, read under 20% (Kakko 14%)', lambda r: r['isMost'] == '1' and top('gRankL15', r) and r['p'] < 0.20),
    ('RULE, read 20-30%', lambda r: r['isMost'] == '1' and top('gRankL15', r) and 0.20 <= r['p'] < 0.30),
    ('RULE, read 30%+', lambda r: r['isMost'] == '1' and top('gRankL15', r) and r['p'] >= 0.30),
]

HEAD = '| group | games | read | scored | ratio | z | priced (sportsbooks, from Dec 7) |\n|---|---:|---:|---:|---:|---:|---|'
print(f'{len(rows)} skater-games with a board read ({miss} without: before the scorecard grades, or no read yet)\n')
for title, sel_rows in (('Whole season', rows), (f'Before {MID}', [r for r in rows if r['date'] < MID]), (f'From {MID}', [r for r in rows if r['date'] >= MID])):
    print(f'### {title}\n\n{HEAD}')
    for label, f in GROUPS:
        summ(label, [r for r in sel_rows if f(r)])
    print()
rule = [r for r in rows if r['isMost'] == '1' and top('gRankL15', r)]
print(f'### The rule by month\n\n{HEAD}')
for m in sorted(set(r['date'][:7] for r in rule)):
    summ(m, [r for r in rule if r['date'].startswith(m)])
n, hits, exp = len(rule), sum(r['hit'] for r in rule), sum(r['p'] for r in rule)
se = math.sqrt(sum(r['p'] * (1 - r['p']) for r in rule)) / n
print(f'\nThe rule: {n} games on {len(set(r["date"] for r in rule))} nights; scored {hits / n:.1%} against a {exp / n:.1%} read, '
      f'{(hits - exp) / n * 100:+.1f} points (95% range {((hits - exp) / n - 1.96 * se) * 100:+.1f} to {((hits - exp) / n + 1.96 * se) * 100:+.1f}); '
      f'a real +3 points needs about {round(4 * (exp / n) * (1 - exp / n) / 0.03 ** 2)} games to show at 2 standard errors.')

if args.pf:
    def pf_rank(date, opp, pos):
        f = os.path.join(args.pf, f'{date}-{pos.lower()}-l15.json')
        if not os.path.exists(f):
            return None
        return (json.load(open(f))['ranks'].get(opp) or {}).get('g')
    pf = []
    for r in rows:
        k = pf_rank(r['date'], r['opp'], r['pos'])
        if k is not None:
            r['pfG'] = k
            pf.append(r)
    if pf:
        print(f"\n### On PropFinder's own L15 tables ({min(r['date'] for r in pf)} – {max(r['date'] for r in pf)})\n\n{HEAD}")
        summ('every graded skater-game', pf)
        summ('named first', [r for r in pf if r['isMost'] == '1'])
        summ('PF L15 Goals/G top 5, anyone', [r for r in pf if r['pfG'] <= 5])
        summ('**RULE: named first + PF L15 top 5**', [r for r in pf if r['isMost'] == '1' and r['pfG'] <= 5])
        summ('named first or second + PF L15 top 5', [r for r in pf if named(r) and r['pfG'] <= 5])
