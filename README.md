# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/akbarsahid664-ctrl/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/akbarsahid664-ctrl/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: a Node 22 program that ranks 198 pre-token protocols by implied value from a sealed DefiLlama snapshot, with a sortable, filterable dashboard, a per-protocol detail view with its value breakdown, and a concrete six-step farm plan for every protocol.

## How it works

`main.ts` reads `/input/snapshot.json` (758 protocols, 40 on the watchlist) and scores every
protocol that records no token with model **radar-2** — a comparables valuation computed from the
snapshot's own figures, never a hand-kept list of names:

```
implied = TVL × category multiple × growth × maturity
```

- **Category multiple** — the median market-cap-to-TVL ratio of the protocols that already trade
  in the same category (at least 3 of them); where fewer than 3 trade there, the median across every
  listed protocol is used instead. Clamped to 0.05 – 1.50.
- **Growth** — `1 + clamp(7d change, −50%, +150%) × 0.4`.
- **Maturity** — `0.7 + min(age, 1460 days) / 1460 × 0.5`. A protocol that has run longer with no
  token has proven it can hold value without one. Unknown age counts as 365 days.

The board ranks 198 pre-token protocols (all 40 watchlist protocols covered, plus the rest the
watchlist rule keeps). 20 protocols that already trade are set aside on a separate live-tokens tab
with their market value — never mixed into the ranked board. Every row carries a six-step farm
plan with concrete costs and times, derived from the protocol's category, chains, size and age.

A protocol on the board **records no token** — that is what its DefiLlama record says, not proof
it has none. An implied value is this radar's own claim about a token that may never exist.

## Run it

```sh
node main.ts --input /input/snapshot.json --output /output
```

It writes `/output/board.json` (the ranked board), `/output/data.js` (the dashboard's data),
copies `dashboard/` and `screenshots/` to `/output`, and writes `/output/dossier.json`. Two runs
over the same snapshot write byte-identical outputs. Node 22, standard library only, no network.

---

<sub>Entered on [make.fun](https://make.fun/?ref=2126r770&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
