# NHL price gaps: what the odds route answers (2026-12-22)

One look through the probe route (`/api/nhl/data/propfinder/probe`) at 12:03 PM ET, 11 games all still to start. The
question: is there a real consensus to compare one book's price with? **Yes for shots.** 199 of 258 priced skaters (77%)
have 4 or more independent books pricing both sides of the main shots line. The bar was "most".

## 1. The books

- `GET /NHL/odds` with no book filter answers: 43 names, 123,955 items, 75 MB, 9.4 s. Every market, every period.
- The five names of `PF_BOOKS`: 21,739 items, 14.7 MB, 3.7 s.
- The filter takes lower-case names without spaces. Seen to answer: `prophetx`, `novig`, `thescore`, `hardrock`, `betparx`,
  `pinnacle`, `kalshi`, `betway`, `fliff`, `bovada`, `betano`, `polymarketusa`, `bet365`, `betonline`. `circa` and `onyx` answered
  nothing (their spelling is not known).
- No market filter was found. `market=Player Saves` answered an empty list; `markets=saves` and `categoryMapping=saves` were
  ignored.

**Many of the names are one operator's prices repeated.** Counted as separate books they would fake a consensus, and leaving
the tested book out would leave its own copy in. Same price on every shared shots, goals and saves quote (98–100%):

| Priced by | Repeats it |
| --- | --- |
| DraftKings | Courtside; Onyx Odds on goals and saves (never on shots: 0 of 1,182) |
| BetMGM | Borgata, bwin |
| Caesars | William Hill |
| betPARX | Bally Bet, betJACK, Unibet, BetRivers, SugarHouse, TwinSpires, Four Winds |

The tracker reads one name per operator, 17 in all: DraftKings, FanDuel, BetMGM, Caesars, Fanatics, betPARX, theScore,
Hard Rock, Betway, Betano, Bovada, Pinnacle, Fliff, Prophet X, Novig, Kalshi, Polymarket (USA). bet365 and BetOnline priced no
main shots line both ways and are left out.

## 2. How many price a line, and how many both sides

The 17 books, pairs that are no price dropped (an overround past 30%), the main line the one most books flag:

| Market | Players | 3+ books both sides | 4+ books both sides | FanDuel prices it | FanDuel both sides |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shots on goal, main line | 258 | 204 | 199 (77%) | 110 | 81 |
| Anytime goal (over 0.5) | 407 | 343 | 299 (73%) | 369 | 57 |
| Goalie saves, main line | 13 | 11 | 10 | 11 | 9 |

- Shots: the median skater has about 12 books both ways. Most of the rest (49) have one or two.
- All 1,237 shots lines, alternates included: 230 have 4+ books both ways, so the comparison is a main-line one.
- Anytime goal both ways comes from Betway, Novig, Kalshi, Prophet X, Polymarket (USA) and Pinnacle, mostly exchanges. The big US
  books price the "yes" alone, so their margin cannot be removed, but they can be held against the others' fair price.

## 3. What an item carries

`id`, `gameId` (PropFinder's own), `playerId` (skater and goalie props), `sportsbook`, `market`, `categoryMapping`, `selection` (the
player's name), `selectionLine` (over / under), `points` (the line), `price`, `isMain` (only when true), `lastUpdated`, three deep links,
sometimes `teamId`.

- **Last-updated time: yes**, on every item. Median age on shots from 13 minutes (Fanatics) to 5 hours (BetMGM); the oldest item
  was 17 hours old. Whether it is the last change or the last check is not known.
- **Game id: yes, PropFinder's.** It has to be tied to the NHL's game through the players' teams.
- **Start time: no.** It comes from the NHL schedule.

## 4. Size

The 17 books are 66,264 items, 45 MB, of which 28,064 are shots, goals or saves. The server stood at 810 MB of a 1,711 MB heap,
so the tracker asks for a few books at a time, one call after the other, and keeps only the three markets' prices.

The fixture `__tests__/fixtures/propfinder-nhl-odds.json` is this answer cut to three players of one game, deep links removed.

## Limits

One look, at midday. Books add lines through the afternoon, so the counts near puck drop are likely higher, but that is
not measured here.
