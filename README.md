# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/akbarsahid664-ctrl/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/akbarsahid664-ctrl/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: a Node 22 program that ranks 198 pre-token protocols by implied value from a sealed DefiLlama snapshot, with a sortable, filterable dashboard, a per-protocol detail view with its value breakdown, and a costed seven-step farm plan with a verdict for every protocol.

## How it works

`main.ts` reads `/input/snapshot.json` (758 protocols, 40 on the watchlist) and scores every
protocol that records no token with model **radar-7** — a comparables valuation times the fitted
12-month launch odds, computed from the snapshot's own figures, never a hand-kept list of names
(the value model is unchanged from radar-5; radar-7 changes the odds model and the farm display):

```
implied = fitted mcap(TVL, category) × growth × maturity × 12-mo launch odds
```

- **Size curve** — `log(market cap) = a + b·log(TVL)`, fit at run time from the protocols that
  already trade (Huber-robust regression, 128 listed comps), plus a category offset shrunk toward
  zero where few protocols trade there. No clamp: the board's TVL range sits inside the listed
  protocols' range. In-sample fit: median absolute log error 1.09, typical miss ×2.98 (the old
  median-multiple rule missed by ×3.51 on the same protocols).
- **Growth** — `1 + clamp(7d change, −50%, +150%) × 0.4`.
- **Maturity** — `0.7 + min(age, 1460 days) / 1460 × 0.5`. A protocol that has run longer with no
  token has proven it can hold value without one. Unknown age counts as 365 days.
- **Token odds** — a piecewise hazard model fit at run time from all 758 protocols, predicting
  whether a protocol records a token (market cap, CoinGecko id or symbol non-null — 416 do, 342
  do not). The launch rate is high in a protocol's first months and settles to a slow background
  rate after, so the model carries an early-decay term 1 / (1 + age/90d) (log-hazard +0.66 per
  standard deviation) beside the exposure offset log(age in years). The smooth term replaced
  the hard young band of radar-6 in radar-7: the band predicted 0.15 vs 0.30 actual for
  protocols under 90 days, while the smooth term predicts 0.28 vs 0.30 and raises held-out AUC
  (5-fold 0.7572 → 0.7637) and Brier (0.2013 → 0.1969). The board multiplies by the forward
  12-month chance of launching, which does not grow with age: an old protocol that still records
  no token is less likely to launch next year than a young one. In-sample (cumulative
  prediction): AUC 0.77, Brier 0.19 (always predicting the global rate scores 0.25). The old
  logistic model gave age a positive coefficient (+0.56 log-odds per year) because its label is
  cumulative, and maturity also rises with age, so age was rewarded twice — the same protocol
  was worth 5.2× more at 1845 days than at 90 days. The hazard model fixes that: the net age
  effect on the top rows is now 0.3–0.7×. The retired logistic model is kept as a comparator in
  the held-out tests.

## Held-out evidence

Every number below is computed at run time from the snapshot by `validateHeldOut` and shown on
the dashboard — never hardcoded. Design: 5-fold cross-validation (folds by hash of the slug);
time-split (fit on the oldest 70% of listing cohorts, tested on the youngest 30%); walk-forward
(three expanding windows — train the oldest 40/60/80% of cohorts, test the next-younger 20%
slice); placebos (labels or market caps shuffled, same test, mean over three fixed seeds).

- **Size curve** — 5-fold miss ×3.72 (in-sample ×2.98); time-split ×3.26; placebo (shuffled
  market caps) ×4.30. The curve beats noise, but the gap is modest: the comps are very
  heterogeneous.
- **Token odds (hazard)** — 5-fold AUC 0.76, Brier 0.20 (in-sample 0.77 / 0.19); time-split AUC
  0.63, Brier 0.26. The time-split is the weaker test, for a stated reason: fitting only on old
  cohorts leaves the early-launch shape almost unidentified — the early-decay term varies
  little among old protocols — so the 5-fold test, where every fold sees young protocols, is
  the fair comparison. The retired logistic model scores 5-fold AUC 0.77 / Brier 0.19 and
  time-split 0.70 / 0.21: it beats the hazard model on the time-split, and the hazard switch
  costs a little out-of-sample accuracy there while buying the age fix. Placebo (labels
  shuffled): hazard AUC 0.60 — not 0.50, because the cumulative prediction mechanically rises
  with age, so shuffled labels still score 0.60 on exposure alone; the fitted hazard lifts that
  to 0.76. The logistic placebo is 0.50.
- **Walk-forward** — three expanding windows, oldest cohorts teach, the next-younger 20% slice
  is scored. Hazard AUC 0.60 / 0.54 / 0.64 (Brier 0.24 / 0.23 / 0.21) against 5-fold 0.76; the
  curve miss ×1.80 / ×2.78 / ×5.84 (n=19 comps each) against 5-fold ×3.72; the logistic AUC
  0.62 / 0.58 / 0.74. Every window is weaker than the 5-fold test, and the weakest window is
  reported, not hidden: no training window contains a young protocol, so the early-decay shape
  is only weakly identified from old-only training, and each test slice is a single cohort, so
  a bad cohort stays bad. The walk-forward numbers are the honest time test; the 5-fold numbers
  remain the fair comparison for the early-launch shape.
- **Label sensitivity** — refitting with the strict label (a token means a market cap or a
  CoinGecko id, 158 protocols) moves the board by a mean of 21 ranks (Spearman 0.87); the top 10
  overlap 8/10 and the top protocol changes. The loose label stays: it is the complement of the
  board's own pre-token rule.
- **Calibration** — by age bucket, predicted vs actual token rate: 0–90 days 0.28 vs 0.30 (the
  smooth early-decay term replaced radar-6's hard young band, which predicted 0.15 vs 0.30),
  90–365 days 0.35 vs 0.34, older buckets track well.
- **Age-missing indicator** — dropping it from the logistic model costs 5-fold AUC 0.77 → 0.75,
  so it stays: protocols with no listing date really do record tokens more often.
- **Rank range** — every row shows where it ranks under the production model and under each
  of the five 5-fold models (each fit without one fifth of the protocols). It is a stability
  range, not a confidence interval: only the row's own fold is out-of-fold for that row. A
  narrow range means the rank survives refitting; a wide one means the row's value sits close
  to its neighbours.

## Farm plans, costed

Every row carries a seven-step farm plan with a verdict — FARM, MARGINAL or WAIT — priced
from its own implied value at run time. Each plan deploys $40–$200 of USDC (by TVL tier) for
45–90 days (by age) and pays bridge and gas fees. The verdict follows the break-even wallet
count: the airdrop pool, assumed 5% of the token supply to points farmers and split equally
among the wallets farming it, must cover the farm's all-in cost (fees plus the T-bill return
the same capital would earn over the hold, at an assumed 4% a year). FARM at 25,000 break-even
wallets or more, MARGINAL at 5,000–25,000, WAIT below 5,000. Net dollars and net dollars per
hour are shown at two wallet counts: a 5,000-wallet small program (the MARGINAL threshold) and
a 10,000-wallet reference scenario. A MARGINAL verdict means the farm pays in the small program;
at the reference size it pays only while fewer than its break-even count farm it — 63 of the 98
MARGINAL rows on this snapshot are net-negative at 10,000 wallets, so the board cell shows the
small-program net per hour for MARGINAL rows with the reference net beside it, and the verdict
step states both numbers with their wallet counts. On this snapshot: 9 FARM, 98 MARGINAL,
91 WAIT. The snapshot carries no gas prices and no farmer counts, so the fee figures (bridge
$3–$6, entry gas $4–$8, $2 a week), the 5% pool share, the 10,000-wallet reference, the 4%
T-bill rate and the verdict thresholds are stated assumptions — the per-protocol numbers they
produce are computed, never hardcoded. Sensitivity: at a 2% pool, 0 rows farm and 167 wait;
at a 10% pool, 31 farm and 37 wait. The verdict does not change the ranking: the board is
still ordered by implied value alone.

The board ranks 198 pre-token protocols (all 40 watchlist protocols covered, plus the rest the
watchlist rule keeps). 20 protocols that already trade are set aside on a separate live-tokens tab
with their market value — never mixed into the ranked board. Every row carries a seven-step farm
plan with concrete costs and times, derived from the protocol's category, chains, size, age and
its own implied value.

A protocol on the board **records no token** — that is what its DefiLlama record says, not proof
it has none. An implied value is this radar's expected value for a token that may never exist:
the conditional value times the fitted odds.

## Run it

```sh
node main.ts --input /input/snapshot.json --output /output
```

It writes `/output/board.json` (the ranked board), `/output/data.js` (the dashboard's data),
copies `dashboard/` and `screenshots/` to `/output`, and writes `/output/dossier.json`. Two runs
over the same snapshot write byte-identical outputs. Node 22, standard library only, no network.

---

<sub>Entered on [make.fun](https://make.fun/?ref=2126r770&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
