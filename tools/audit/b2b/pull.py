"""Copies what the back-to-back study reads out of the site's store, read-only, through /api/nhl/data/store
(docs/audits/2026-12-20-b2b.md). Resumable: a file already on disk is skipped.

    NHL_SYNC_TOKEN=... python3 -I tools/audit/b2b/pull.py [.nhl-data/b2b]

  nhl/rows-20252026.json, nhl/rows-20262027.json   the skater rows (data/rows/<season>.json)
  nhl/goalie-rows.json                             the goalie rows (data/goalie-rows/2026.json)
  nhl/runs/<date>.results.json, nhl/runs/index.json  the newest saved run with results per slate (what latestModelRun serves)
  nba/results/<date>/<gameId>.json, _schedule.json, _book-lines.json   every stored NBA night
"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

SITE = os.environ.get('SITE', 'https://ideareels.io') + '/api/nhl/data/store'
OUT = sys.argv[1] if len(sys.argv) > 1 else '.nhl-data/b2b'
AUTH = ['-H', f"Authorization: Bearer {os.environ['NHL_SYNC_TOKEN']}"] if os.environ.get('NHL_SYNC_TOKEN') else []


def get(q, dest=None):
    """One store read (?list= or ?path=), parsed; written to `dest` when given. Three tries; None when it never parses."""
    if dest and os.path.exists(dest) and os.path.getsize(dest) > 0:
        return json.load(open(dest))
    for _ in range(3):
        r = subprocess.run(['curl', '-s', '-m', '120', *AUTH, f'{SITE}?{q}'], capture_output=True)
        try:
            value = json.loads(r.stdout)
        except ValueError:
            continue
        if dest:
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            open(dest, 'wb').write(r.stdout)
        return value
    return None


def names(folder):
    return (get(f'list={folder}') or {}).get('names', [])


# NHL rows and goalies
for season in ['20252026', '20262027']:
    get(f'path=data/rows/{season}.json', f'{OUT}/nhl/rows-{season}.json')
get('path=data/goalie-rows/2026.json', f'{OUT}/nhl/goalie-rows.json')

# NHL runs: manifests, then the newest run with results per slate date
ids = [i for i in names('runs') if i >= '20261005']
def manifest(i):
    return i, get(f'path=runs/{i}/manifest.json', f'{OUT}/nhl/runs/{i}.manifest.json')
with ThreadPoolExecutor(6) as ex:
    mans = dict(ex.map(manifest, ids))
best = {}
for i, m in mans.items():
    if m and m.get('hasResults') and m.get('slateDate'):
        d = m['slateDate']
        if d not in best or str(m.get('createdAt')) > str(best[d][1].get('createdAt')):
            best[d] = (i, m)
def results(item):
    d, (i, m) = item
    get(f'path=runs/{i}/results.json', f'{OUT}/nhl/runs/{d}.results.json')
    return {'date': d, 'id': i, 'createdAt': m.get('createdAt'), 'source': m.get('source')}
with ThreadPoolExecutor(4) as ex:
    index = list(ex.map(results, sorted(best.items())))
json.dump(index, open(f'{OUT}/nhl/runs/index.json', 'w'), indent=0)
print(f'NHL: {len(ids)} runs listed, {len(index)} slates with a run')

# NBA nights
nights = [n for n in names('nba') if n[:2] == '20']
total = 0
for d in nights:
    get(f'path=nba/{d}/schedule.json', f'{OUT}/nba/results/{d}/_schedule.json')
    get(f'path=nba/{d}/book-lines.json', f'{OUT}/nba/results/{d}/_book-lines.json')
    games = names(f'nba/{d}/results')
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda g: get(f'path=nba/{d}/results/{g}', f'{OUT}/nba/results/{d}/{g}'), games))
    total += len(games)
print(f'NBA: {len(nights)} nights, {total} results files')
