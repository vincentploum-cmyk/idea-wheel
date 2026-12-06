# The NFL game's expected score: the line against a season-form model (2026-12-06)

Vincent, 2026-12-06: "I don't see the game predictions anymore in terms of total points etc … This is for nfl".

**What was missing.** Until the games list took a sportsbook's form (Nov 1), each game head printed each team's
touchdowns expected and its implied points. The list since shows the spread and the total only. The board's own team
read cannot fill it: PropFinder's team rows have no `for` row in any pull from week 7 to 13, so `teamProj` is empty, the
matchup profile's pill never shows and the touchdown engine (`teamTd`) runs on the line alone.

**Data.** ESPN's 2026 regular-season scoreboards, weeks 1–13 (180 played games), and each game's summary `pickcenter`
(DraftKings' closing total and spread; every game has one). Script: `tools/audit/nfl_game_points.py --fetch 13`.
(The team scores rebuilt from PropFinder's player logs, 6 × touchdowns + kicking points, run 2.2 points a game under
ESPN's finals: no defensive scores, safeties or two-point tries, and current-team labels on traded players. ESPN's
scores are used instead.)

**The model.** Each team's points for and against a game this season before the game (decayed 0.9 a week), shrunk to
the league mean by 6 games; expected = league × (for / league)^0.6 × (opponent's against / league)^0.4. Home edge 0 (the
season's home margin is +0.4). The grid fitted on weeks 3–8 (`K`, `a`, `b`, home, decay); read on 9–13.

| | Games | Team points MAE: model | Line | Total MAE: model | Line | Margin MAE: model | Line |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Weeks 3–8 (fit) | 89 | 7.37 | **6.95** | 11.28 | **10.41** | 9.28 | **8.87** |
| Weeks 9–13 | 59 | 7.83 | **7.17** | 10.89 | **10.16** | 10.63 | **8.73** |

Against the closing spread the model's side won 47 of 86 (weeks 3–8, in-sample) and 21 of 58 (9–13): 68 of 144, 47%.
Its totals 43 of 89 and 33 of 59. Where it disagreed with the line by more than 4 points: 22 of 31 then 5 of 22. A
quarter of the model blended into the line: 6.98 and 7.27, worse than the line alone.

**Shipped.** The game row prints the expected score from the line (each team's implied points, the total) and the
touchdown engine's touchdowns, as information (`expectedScore` in `components/nfl/NflBoards.jsx`; the hover carries
these numbers). No model score of our own: on this season it is a worse read of the score than the line and no edge on
the side or the total.

**Next.** If PropFinder's team rows come back with `for`, the touchdown engine averages them with the line again
(`LINE_WEIGHT`). A game model worth printing beside the line would need more than points for and against (the
quarterbacks, injuries, pace); measure it on this script before it goes on the page.
