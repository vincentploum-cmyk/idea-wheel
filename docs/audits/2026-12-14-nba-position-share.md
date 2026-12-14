# The position split, tested on this season's nights (2026-12-14)

Vincent, 2026-12-14, on Immanuel Quickley's assists at CHA (PropFinder: CHA gives PGs 9.3 a game, #9 of 30; the board's
matchup ×0.964): *why to all positions? That doesn't make sense. If we look at how many rebounds they give up on average,
then per player, we should calculate how many rebounds this player should get. In other words, his share... in this case,
the share to PG should be higher because that is a weakness.* Then: *are we storing the final lineup after each game to
find out if those positions really held true?* and *store nightly positions then run the PG test*.

The 2026-11-03 study (`2026-11-03-nba-stat-drivers.md`) had already put the board on the opponent's all-positions table,
but on ESPN's box scores, which place a player only as G / F / C: PG and SG were one group, and PropFinder's five
positions could not be tested. This test uses the site's own stored nights and PropFinder's five positions.

## What was built

- **Each night's positions are stored** (`lib/nba/night-positions.js`, `nba/<date>/positions.json`; `docs/claude/nba.md`,
  "Each night's positions, stored"). A starter RotoWire named gets RotoWire's position that night. Everyone else gets that
  night's depth-chart slot, then the roster position, then ESPN's group. The card's "What PGs did against …" reads them.
- **The data**: the 52 stored nights of Oct 20 – Dec 13 copied through the site's store window
  (`tools/audit/nba-night-fetch.sh`), the board's own projections per game (`/api/v1/picks/nba/<id>`, 6,994 projected
  player-games that played), each night's PropFinder table as stored with its pull, and the box scores
  (`tools/audit/nba-position-share.mjs` → `tools/audit/nba_position_share.py`). 240 rows whose stored pull came after the
  game could have ended were left out.
- **The test**: a Poisson fit with the board's projection without its matchup as the offset, each opponent read as
  log(read / league) shrunk toward 1 at gp / (gp + 10). It was fitted on Oct 20 – Nov 23 (4,779 player-games) and scored
  unchanged on Nov 24 – Dec 13 (2,215), with deviance compared against the board as shipped and an interval by night.
  Tables: `2026-12-14-nba-position-share-tables.md`.

## What it found

1. **The positions did not hold all season.** The night's position differs from the one-position-a-season book the card
   used on 26% of player-games, and on 25% of starters' games (SF ↔ SG, PF ↔ SF, SG → PG most). Read from the nightly
   positions, each defense's PG column matches PropFinder's more closely (correlation 0.92, against 0.87 for the book).
   CHA gives up **9.7 assists a game to PGs** (53 PG player-games, 4.2 each, 15 over 6.5). The card had said 8.8. That is
   37.9% of what CHA allows, the 5th-highest share; the league share is 33.7%.
2. **The PG weakness is real but does not predict the next game.** Given the board's projection, the opponent's share at
   his spot adds nothing:
   - Elasticity on top of the board −0.05 (z −0.4) with PropFinder's table and 0.00 with the nightly table. Check gain
     +0.2 ± 0.4 per 1,000.
   - At PG alone: −0.36 (z −1.4) and −0.06 (z −0.2).
   - Split into thirds by the opponent's share at their spot, PGs beat the board by +0.10 assists in the low third,
     +0.15 in the middle and −0.02 in the high third. The defenses that funnel assists to PGs did not give the next PG more.
3. **All positions still beats the cell at his spot.** Own read × all positions: elasticity +0.83 (z +3.1) on the fit,
   +0.97 (z +4.8) on every night. Own read × the PG / SG / … cell: +0.22 (z +2.2), and worse on the check (−6.6 per 1,000
   against −3.5). This holds with the nightly positions (+0.23) and at PG alone. The cell is a smaller, noisier slice of the
   same information.
4. **The board as shipped is the best read on the check nights.** No refit beat it: all positions plus share −3.5, the cell
   −6.6, nightly-position cell −7.1, no matchup at all −7.8 per 1,000. Its small dose of the position's last ten (×^0.18)
   is the share effect at the size the data supports.
5. **Rebounds: the same.** The share adds nothing on top of the board (+0.13, z +1.4 PropFinder; +0.01 nightly) and nothing
   at C (+0.03).

## What changes

- **The number: nothing.** The board keeps the all-positions read. A PG facing a defense that gives PGs a big share is not
  lifted beyond the ×^0.18 of the position's last ten it already reads.
- **The card**: its "What PGs did against …" rows and per-game figure now use each night's position (CHA: 9.7 to PGs, not 8.8).
- **Quickley himself**, the case that started it: the board has run under his assists all season, 5.8 projected against 7.6
  over 21 games. That is not a PG bias (PGs as a whole: 4.02 actual against 4.05 projected since Nov 24). It is his role:
  9+ in six straight games (14, 14, 9, 10, 11, 11) while the board said 6.3–7.1, its 15-game memory catching up. That is a
  question for the rate's memory after a role change, not for the matchup.
