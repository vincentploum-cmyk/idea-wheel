# The NBA against the books: the market read, the closing-line log (2026-12-14)

Vincent, 2026-12-14: "for NBA, I see that our model is just copying whatever the books know because our projected are always
around the -110 odds... We should be smarter and find ways to beat the books for NBA".

He was right about what the page showed, and it had two causes. (1) The printed chance was the book anchor's
(`lib/picks/calibration.js` `anchored`). It reads the price first and gives the board's own read a small weight: 0.44 on
points, 0.07–0.09 on rebounds, assists, threes and PRA in the stored fit of Dec 11. So the Mispriced tab's **Ours** sat on
the price by construction. (2) The points centre moved three quarters of the way to the book's line (`LINE_BLEND_PRICED`),
and PRA half way.

The question underneath was whether the board's own number knows anything the price does not. If it does, how much, and
where can it be bet?

**Data.** The site's own stored data only:
- Every graded main line of Nov 14 – Dec 13 (28 nights, out of sample for the learned trees) from the scorecard
  (`/api/nba/scorecard?rows=1`), with each game's board (`/api/v1/picks/nba/<game>`) for the projection's parts: 12,645
  player-market rows.
- The night's stored pulls of Dec 14 (`nba/2026-12-14/propfinder.json`, `book-lines.json`, the 9:47 AM and 5:33 PM ET
  pulls).
- Tonight's board rebuilt from a mirror of the store with both cocktails.

Scripts (scratch, not kept): the logistic fits and the market test below.

## 1. Does the board's own number beat one book's price? A third of its disagreement

Until Dec 13 the stored main lines were one book's overs at −145 to −168 (implied 59–63%). The overs landed 55.7% on points,
55.9% on rebounds, 55.9% on assists, 50.7% on threes and 52.7% on PRA. Blind overs returned −9% to −15% a unit. The test was
a logistic of the result on the price, with the board's chance added beyond it:
logit P(over) = a + logit(implied) + c · (logit(ours) − logit(implied)).

`c` is the weight the results give our read past the price:
- c = 0: it adds nothing.
- c = 1: the price adds nothing beyond our read.

The table reads `c` two ways:
- *Ladder*: the board's own ladder chance.
- *Normal*: a normal at the board's own centre and spread.

| Market | Ladder c (all / 1st half / 2nd half) | Normal c (all / 1st / 2nd) |
| --- | --- | --- |
| Points | 0.45 ± 0.21 / 0.51 / 0.40 | 0.37 ± 0.14 / 0.31 / 0.47 |
| Rebounds | 0.41 ± 0.12 / 0.48 / 0.30 | 0.54 ± 0.14 / 0.62 / 0.39 |
| Assists | 0.62 ± 0.11 / 0.73 / 0.40 | 0.61 ± 0.12 / 0.73 / 0.33 |
| Threes | 0.40 ± 0.13 / 0.40 / 0.40 | 0.32 ± 0.15 / 0.37 / 0.24 |
| PRA | 0.51 ± 0.15 / 0.71 / 0.24 | 0.34 ± 0.13 / 0.52 / 0.12 |

The board's own read is information. Every `c` is over 0, on both halves. But it is a third to a half of the disagreement,
never all of it, and it fades in the second half of the window. Taking our chance at full trust against the price
(`c` = 1, what the old best bets' `own` did) bought the books' side of every disagreement:
- The overs where the ladder's own chance beat the price by 4+ points returned −2% on rebounds, −16% on threes and −1% on
  PRA.
- Only the biggest gaps (8–12+ points) paid, and not on both halves (rebounds +18% on 44 bets; threes −59% on 7).

On the stated chance as the scorecard grades it, the fitted weights were points 0.36, rebounds 0.27, assists 0.34, threes 0.16
(halves 0.02 / 0.38), PRA 0.34, steals 0.27 and blocks 0.26.

The points centre: the line's MAE 4.95, the board's own 4.89, the blend 4.85 (same rows). The blend wins the centre by
0.04; the chance is where the money is read.

## 2. The market itself: 30 books, two sides, one day

From Dec 13 the odds route gives every book both ways (`docs/claude/nba.md`, "Every book's odds"), so the market's own
chance can be read: each book's pair with its margin out, averaged (`fair` → `noVig`). On Dec 14, over the 578
player-markets in both pulls:
- **Every single book's price** averaged −6.7% EV against the leave-one-out consensus (the vig). Holds: Novig 5%, Kalshi
  5.5%, most books 6.7–8%.
- **The best price across the books** on main lines averaged −2.1% EV against the consensus. 17% of sides sat above fair:
  99 sides by 2%+ and 40 by 4%+.
- **Line shopping holds against the close.** Prices 2–4% over the morning consensus kept +2.0% against the evening
  consensus, and 73% beat it. Prices 4–7% over kept +2.8% (78%). This is the one signal that held across the day, and it is
  the market's, not ours.
- **Polymarket's international exchange** quoted lines 50% over the consensus from morning to evening (stale, nobody
  trading). Its prices topped the old best-bets list at +142 to +177 on lines the market had at −130.
- Pinnacle appears only in the evening pull. The morning sources closest to its evening price were Kalshi, Polymarket (USA),
  Fliff and FanDuel (mean gap ~0.015), ahead of the consensus median (0.0186). One day: not a weighting to ship.

## 3. The anchor misread the new prices

The anchor learned its margin (`a` ≈ −0.22 to −0.25) on one book's vigged −150 overs. Read against the best of 30 books'
prices, which carry far less margin, it printed rebounds' overs 5.7 points and threes' overs 6.0 points under the market's
no-vig chance. Points sat within 3 points of the market on 60% of lines. Every one of those gaps was a fake under edge on
the Mispriced tab and in the best bets: 64 of the 77 best bets on tonight's slate under the old cocktail were unders.

## What shipped

1. **The market read** (`MARKET_READ` in `lib/nba/picks.js`; `marketChance`, `fitMarketRead`, `marketReadChecked` and
   `marketTrust` in `lib/picks/calibration.js`; `ladderOf` in `lib/picks/board.js`). A rung the books price both ways, with 5+
   books (`minBooks`), prints
   p = σ(a + logit(noVig) + trust · (logit(stated) − logit(noVig))).
   That is the books' no-vig chance moved toward the board's own by the trust the graded nights earned. The audit's trusts
   are the scorecard weights × 0.75, shrunk because they were measured against one book's over and not the consensus:

   | Market | pts | reb | ast | tpm | pra | stl | blk |
   | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
   | Trust | 0.25 | 0.20 | 0.25 | 0.10 | 0.25 | 0.20 | 0.20 |

   Both sides read (the market's chance is two-sided). A play on that line prints the rung's chance (`marketReadPlay`).
   A rung priced one way, or by fewer books, keeps the anchor.
2. **The trust learns itself.** The nightly relearn (`calibrationOf` with `meta.marketRead`) fits (a, trust) on the graded
   two-sided rungs, pulled toward the audit's trust. Its conditions:
   - It needs 600 rungs over 7 nights (`MARKET_MIN`).
   - It is checked on the 3 held-out nights against the audit's trust.
   - It is used only where it beats it.
   - A negative trust falls to 0, one over 1 to 1.

   These rungs no longer teach the anchor.
3. **Best bets only where the market reads** (`edgePickOf`):
   - The edge is the market read against the best price.
   - The floor is 3 points (`MARKET_READ.edgeMin`).
   - A side the read gives under half is no bet.
   - A line without the consensus makes none.
4. **Prices that cannot be taken are none** (`NO_BET_BOOK` / `STALE_BOOK` in `lib/picks/prices.js`).
   - Offshore and international books never set the best price: Bovada, Pinnacle, Stake, bwin, Betano, Unibet, William Hill
     (Caesars' international brand, the same items as Caesars), and Polymarket's international exchange. They still count in
     the consensus; Pinnacle's prices are the sharpest there are.
   - Polymarket counts in neither (`STALE_BOOK`).
   - At the pull (`priced` in `lib/picks/propfinder.js`, the NFL's too) and on stored rungs and plays (`betPair` in
     `board.js`). A pull stored before this keeps no next-best price: that side is simply unpriced.
5. **No line blend.** The projection shown is the board's own number (`lineBlend: null`). The price enters once, through the
   market read, and not twice.
6. **The Mispriced tab** (`marketOnly` on the NBA):
   - The rows the market read printed.
   - A **Model** column (the board's own chance).
   - The books' consensus with how many books priced both sides.
   - The book behind each price.
   - Unders on alternates too.
   - *Check news* where Model is 25+ points off the books.

   The player card shows *Books · Model* beside the line.
7. **The closing-line log** (`lib/picks/clv.js`, `logClv` / `clvReport` in `lib/nba/store.js`, `GET /api/nba/clv`). Each
   game's market-read main lines are kept as first read and as last read before the tip, with the best bets at the price
   they first showed, at `clv/nba/<date>.json`. It is graded:
   - The picks against the closing no-vig price (beat rate, points, value at the close, the record), by market, edge band
     and side.
   - Whether the market moved toward the board's own number where it disagreed (agree rate, slope).
   - Every price by its edge at the first read (`floor`), to set the best bets' floor from the close and not from one day.
   - The chances against the results.

   The Mispriced tab prints its line once a pick has a close from a later pull.

## Tonight (2026-12-14), the same stored pull, both cocktails

| Main lines, 5+ books | pts | reb | ast | tpm | pra | stl | blk |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lines | 149 | 149 | 134 | 128 | 127 | 130 | 92 |
| \|printed − books\|, before | 0.033 | 0.053 | 0.052 | 0.059 | 0.047 | 0.065 | 0.079 |
| \|printed − books\|, market read | 0.013 | 0.013 | 0.013 | 0.005 | 0.014 | 0.017 | 0.020 |
| \|Model − books\| | 0.053 | 0.056 | 0.052 | 0.042 | 0.060 | 0.079 | 0.084 |

Best bets:
- **Before:** 77. Then 71 once Polymarket left, and 41 once only US books priced: 6 overs and 35 unders, mean edge 11
  points, at prices the market had nowhere near.
- **Market read:** 2.
  - Draymond Green u5.5 assists +123 at Prophet X: the books 46%, the model 65%, ours 51%, +5.9 points.
  - Sam Hauser u3.5 rebounds +111 at Courtside: books 50%, model 57%, ours 51%, +4.0.

  The stored pull's offshore best prices have no US next-best stored. A new pull prices the US books directly, so more lines
  will have a price to read.

**The board's own number runs low.** Our own chance sits under the books' on most main lines tonight: 58% of points lines,
66–68% of rebounds and assists, 83% of blocks (mean −0.05 to −0.13 logit, −0.32 on blocks). On the graded nights it read low
against the results by 0.01–0.08 logit: points 0.08, assists 0.08, PRA 0.04, threes 0.03, rebounds 0.01. At the audit's
trusts that passes 0–0.5 point into the printed chance, under the 3-point floor; the fit's `a` takes it once it holds. The
skew is the next thing to fix in the board itself: count markets whose mean sits on the line put the median under it.

## Caveats

- The trusts were measured against one book's over price (−145 to −168), not the 30-book consensus. Shrunk × 0.75 until the
  fit on two-sided rungs holds (7 nights from Dec 13: about Dec 20).
- One day of 30-book market data: the line-shopping test is a direction, not a size.
- The 3-point floor is set before any close was logged. The log's `floor` bands say where the close holds; move the floor
  there.
- A best price at an exchange (Prophet X, Novig, Kalshi) can be thin: the price may not hold for size.
