"""Cuts a stored NBA night's big files to what the position test reads (tools/audit/nba-night-fetch.sh).

  python3 -I tools/audit/nba_night_cut.py pull <propfinder.json> <out>   the positions (roster, depth chart) and the defense table
  python3 -I tools/audit/nba_night_cut.py game <picks.json> <out>        both sides' players with their pts / reb / ast ranges
  python3 -I tools/audit/nba_night_cut.py logs <propfinder.json> <out>    every player's game log, the fields nba_role_lag.py reads
"""
import json, sys

mode, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    doc = json.load(open(src))
except Exception as e:
    print(f'{mode} unreadable', src, e); sys.exit(0)

if mode == 'pull':
    d = doc.get('data') or {}
    df = d.get('defense') or {}
    cut = {
        'at': doc.get('at'),
        'players': [{'key': x.get('key'), 'name': x.get('name'), 'team': x.get('team'), 'pos': x.get('pos')} for x in (d.get('players') or [])],
        'depth': d.get('depth') or {},
        'defense': {
            'teams': df.get('teams'), 'league': df.get('league'), 'count': df.get('count'),
            'totals': df.get('totals'), 'leagueFor': df.get('leagueFor'),
            'l10': ((df.get('windows') or {}).get('l10') or {}),
        },
    }
elif mode == 'logs':
    F = ('date', 'day', 'season', 'type', 'min', 'ast', 'reb', 'pts', 'tpm', 'potAst', 'usg', 'starter', 'passes', 'rebCh', 'team', 'opp')
    cut = {'at': doc.get('at'), 'players': [{'key': x.get('key'), 'name': x.get('name'), 'team': x.get('team'), 'pos': x.get('pos'), 'games': [{k: g.get(k) for k in F} for g in (x.get('games') or [])]} for x in (doc.get('data') or {}).get('players') or []]}
else:
    KEEP = ('exp', 'base', 'rate', 'matchup', 'matchupFrom', 'team', 'out', 'env', 'line', 'p', 'model', 'lineup', 'minutes', 'lift')
    sides = {}
    for team, s in (doc.get('sides') or {}).items():
        players = []
        for x in s.get('players') or []:
            rg = x.get('ranges') or {}
            players.append({
                'key': x.get('key'), 'player': x.get('player'), 'pos': x.get('pos'), 'slot': x.get('slot'), 'depth': x.get('depth'),
                'out': x.get('out'), 'thin': x.get('thin'), 'minutes': x.get('minutes'),
                'ranges': {m: {k: rg[m].get(k) for k in KEEP} for m in ('ast', 'reb', 'pts') if rg.get(m)},
            })
        sides[team] = {'team': s.get('team'), 'opp': s.get('opp'), 'venue': s.get('venue'), 'players': players}
    cut = {'id': doc.get('id'), 'away': doc.get('away'), 'home': doc.get('home'), 'final': doc.get('final'), 'generatedAt': doc.get('generatedAt'), 'sides': sides}
json.dump(cut, open(dst, 'w'))
