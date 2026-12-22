# Do the patterns know anything the price does not? A rough first look (2026-12-22)

**Rough first look. It proves nothing and unlocks nothing.** The live log (`/nhl/price-gaps`) answers this properly once it has
600 lines over 21 nights.

**So far: no sign of it.** On 507 main shots lines over 14 nights (Dec 7–20) the weight the results give the patterns past the
price is c = −0.14, with a 95% interval of −0.53 to 0.42. Zero means the price already knows what the pattern knows. The
interval is wide: it rules out neither a small help nor a small harm.

| | Lines | Price said | Pattern said | Landed |
| --- | ---: | ---: | ---: | ---: |
| Every line | 507 | 45.2% | 43.9% | 45.8% |
| Filled pills alone | 187 | 48.3% | 52.3% | 48.1% |

The filled pills landed at the price's figure and not at the pattern's.

**Scored on later nights** (each night by a fit on the nights before it, 372 lines, 9 nights; lower is better):

| | Log loss | Brier |
| --- | ---: | ---: |
| The price alone | 0.6816 | 0.2442 |
| The price with the pattern | 0.6864 | 0.2466 |

The cuts say the same: over 2.5 alone (442 lines) c = −0.21 (−0.60 to 0.40); FanDuel's overs alone (457) c = −0.10 (−0.61 to 0.60).

## How

`tools/predictors/price-gap-firstlook.mjs`, on a mirror of the site's store.

- **No leakage from the rules.** Each night was read with the newest `patterns-rules.json` in git history built on games before
  it: through Dec 6 for Dec 7–14, through Dec 14 for Dec 15–20. Each skater's figures and the rules' live rates come from the
  games before that date.
- The test: logit(result) = a + logit(price) + c × (logit(pattern) − logit(price)). The interval resamples whole nights.
- Only prices stored before that game's start. Left out as too late: 205 skaters on Dec 8, 36 on Dec 18, 109 on Dec 20 and
  all 55 on Dec 21, so Dec 21 has no line.

## Why it is rough

- **The under's book was not stored.** The files name the over's book and give the best under beside it, FanDuel's first. The
  two are usually one book's pair but that cannot be checked, so the rule "both sides by the same named book" could not be
  met. Every line here carries that doubt.
- One morning price from one book (FanDuel on 457 of 507). No consensus and no closing price.
- Lines at 1.5, the most common main line, have no pattern (the rules start at 3+), so this covers lines at 2.5 and 3.5.
- A skater's line slot is the one stored with the box score: the last lineup read, not necessarily the morning's.
- The board's own chance was not tested. It is not stored per past night, and today's calibration has seen those nights.
- Goals were not tested: no stored night has a real two-sided fair chance for them.
