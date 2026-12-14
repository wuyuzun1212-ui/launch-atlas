# Launch Atlas — a token launch radar priced by peers

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wuyuzun1212-ui/launch-atlas/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wuyuzun1212-ui/launch-atlas/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

What would a token be worth if it launched today at the multiple the market
already pays for protocols like it? Launch Atlas answers that for every
protocol in the sealed DefiLlama snapshot that records no token — all 197
eligible ones, not a cherry-picked shortlist — and gives each a concrete
90-day farm plan.

## The model

```
implied = TVL × peerMultiple(category) × growthFactor × ageFactor × breadthFactor
```

- **Peer multiple** — the median market-cap/TVL of tokenized protocols in the
  same category, computed from the snapshot itself (128 priced peers).
  Ratios are winsorised to [0.01, 4] and shrunk toward the global median
  (0.21×) in log space by peer count, so one odd peer cannot price a whole
  category. Categories with no priced peer use the global median and are
  flagged with a wide band.
- **Growth** — `1 + 0.35·tanh(change_7d / 25)`, bounded so one hot week
  cannot dominate a ranking.
- **Age** — `0.72 + 0.28·(1 − exp(−ageDays/730))`: time tracked with no
  token recorded is evidence of staying power.
- **Breadth** — `1 + 0.02·min(chains−1, 10)`.
- **Band** — the peer interquartile range, shrunk the same way.
- **Confidence (A/B/C)** grades the evidence — peer count, known listing
  date, reported growth, scale — never the upside.

Wrapped, staked, bridged and CEX products of tokens that already trade, and
versioned redeployments, are excluded with the same rule that built the
watchlist. The 40 watchlist protocols are all covered; the board is the whole
eligible field below that floor too. Protocols whose token already trades
are never ranked — they appear in a separate "Already trading" view at the
market's own values, because they are the pricing evidence.

"Records no token" is a snapshot record, not proof, and no implied value is a
promise that a token or an airdrop will ever exist. Farm plans state costs
and cadence and are sized to each protocol; they build a genuine usage
record and guarantee nothing.

## The dashboard

Static, offline, no framework: `dashboard/index.html` + `app.css` + `app.js`
reading `data.js` (written by `main.ts` beside it). Board with search,
category / min-TVL / confidence filters and sortable columns; a detail view
per protocol with a value-breakdown waterfall, its priced peers, and the
farm-plan timeline; hash routing (`#/p/<slug>`, `#/?cat=RWA`) so views are
linkable.

## Running it

Node 22+, standard library only:

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` (via `vendor/makefun-board.ts`) to the output directory.
Deterministic: same snapshot bytes in, same bytes out.

## Layout

| File | Job |
|---|---|
| `main.ts` | Entrypoint: read snapshot, write board/data/dashboard/screenshots/dossier |
| `lib/model.ts` | Peer-multiple model, eligibility rule, farm playbooks, board self-check |
| `dashboard/` | The Atlas page (board, detail, already-trading) |
| `vendor/makefun-board.ts` | make.fun dossier library, copied unchanged from the kit |
| `screenshots/` | Board, detail and filtered renders of the real page |
