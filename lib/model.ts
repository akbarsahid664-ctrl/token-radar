// Token Radar's model, radar-6: one snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every pre-token protocol the house's own watchlist rule keeps: no token recorded,
// not a wrapped, staked or bridged product of a token that already trades, not an exchange, not a
// versioned pool. The watchlist is the floor, never the ceiling: the board carries all 40 of its
// slugs plus every other protocol the rule keeps, 198 rows on this snapshot.
//
// Implied value is a comparables valuation times the fitted 12-month launch odds, computed from
// the snapshot itself at run time — never from a hardcoded list of names.
// The size curve is fit from the protocols that already trade:
//
//   log(mcap) = a + b*log(TVL) + offset(category)
//     a, b fit by Huber-robust regression (IRLS, c = 1.345, MAD scale) over the listed
//     protocols with a known, positive market cap and TVL (128 on this snapshot; 144 record a
//     market cap, 16 of them zero or negative and unusable in log space)
//     offset(category) = the Huber-weighted mean residual of the category's listed protocols,
//     shrunk toward 0 by n_eff/(n_eff + 3) — a category with no listed protocols gets offset 0
//   base      = exp(a + b*log(TVL) + offset)   (the fitted market cap at this protocol's size)
//   growth    = clamp(change_7d, -50, +150) per cent
//   growthMult = 1 + (growth / 100) x 0.4
//   maturity  = 0.7 + min(age_days, 1460) / 1460 x 0.5   (age unknown: 365 days)
//   conditional = base x growthMult x maturity   (what the token would be worth IF it launches)
//   odds      = P(launches a token in the next 12 months | no token yet), from a piecewise
//               hazard model fit on all 758 protocols at run time (see below)
//   implied   = max(1, round(conditional x odds))   (the expected value)
//
// Each row also carries a rank range: its rank under the production model and under
// each of the five 5-fold models (each fit without one fifth of the protocols). It is
// a stability range, not a confidence interval — only the row's own fold is out-of-fold
// for that row — and the dashboard says so where it shows it.
//
// The slope b is below 1 (0.55 on this snapshot): market cap grows slower than TVL, so the
// effective multiple base/TVL falls as protocols get bigger — the size effect a single median
// multiple ignores. No clamp is put on the fitted multiple: the board's TVL range ($5M–$13.8B)
// lies inside the listed comps' TVL range ($5M–$26.3B), so the curve interpolates, never
// extrapolates. Fit quality is reported in-sample and held-out (5-fold and time-split, in
// validateHeldOut) — the dashboard shows both, never in-sample alone.
//
// The odds model is a complementary log-log hazard model on the snapshot's own 758 protocols.
// Its label is whether a protocol records a token at all (mcap, gecko_id or symbol non-null —
// the complement of this file's isPreToken). The hazard is piecewise: a protocol's launch rate
// is high in its first months and settles to a slow background rate after, so the model carries
// an early-decay term 1 / (1 + age/90d) alongside the exposure offset log(age in years).
// Under a constant hazard, P(records a token by age t) = 1 - exp(-lambda x t); the board
// multiplies by the forward 12-month chance 1 - exp(-lambda), which — unlike the cumulative
// chance — does not grow with age. That is the point: an old protocol that still records no
// token is less likely to launch next year than a young one, so age now works against the odds
// while maturity still rewards it, and the net age effect is honest instead of doubled (see the
// age counterfactuals in the held-out panel). The snapshot carries no launch dates, so the
// hazard shape is an assumption, stated here and on the dashboard: the smooth decay replaced a
// hard young band in radar-7 (stage 7), because the band predicted only 0.15 vs 0.30 actual for
// protocols under 90 days while the smooth term predicts 0.28 vs 0.30 and raises held-out AUC
// (5-fold 0.7572 -> 0.7637) and Brier (0.2013 -> 0.1969). The 90-day decay scale is a chosen
// scale, not fitted.
//
// Features are snapshot fields only: log TVL, the category's token rate, the 7-day change, the
// early-decay term, and the number of chains. The 7-day change is clamped to the same
// [-50%, +150%] window the growth multiplier uses: a single +4448% print would otherwise zero
// a protocol's odds and inflate the feature's scale. The category rate is the category's
// empirical token rate shrunk toward the global rate, computed leave-one-out so no protocol's
// own label leaks into its own feature. Age and 7-day change carry missing indicators: an
// unknown listed_at is imputed at the median known age and an unknown 7-day change at the
// median known (clamped) change, and the indicator says the value was imputed. The fit is
// deterministic (IRLS from a zero start, a fixed iteration cap and tolerance, a small ridge for
// stability) and uses no randomness, no clock and no network.
//
// The retired logistic model (radar-4) is kept as a comparator inside validateHeldOut only:
// its held-out AUC and Brier sit next to the hazard model's, so the switch is judged on
// out-of-sample numbers, not on a story.
//
// A protocol that records no token is said to record none, never to have none: its DefiLlama record
// may simply not carry the token. The dashboard states the model and shows the fitted curve,
// its fit statistics and every category offset it used.
//
// The farm plan is costed per protocol from its own implied value, not templated. Each plan
// deploys $40–$200 of USDC (by TVL tier) for 45–90 days (by age), pays bridge and gas fees, and
// is judged two ways: the break-even wallet count — how many wallets can farm it equally before
// the expected airdrop stops covering the all-in cost — and the net dollars and net dollars per
// hour at two wallet counts: a small program of 5,000 wallets (the MARGINAL threshold — the
// largest program a MARGINAL farm is judged against) and the 10,000-wallet reference scenario.
// A MARGINAL verdict means the farm pays in the small program but not at the reference size;
// the board cell shows the small-program net per hour for MARGINAL rows, with the reference net
// beside it, so a negative reference net never sits unqualified next to the label. The airdrop
// pool is assumed 5% of the token supply to points farmers; the T-bill hurdle is 4% a year on
// the same capital for the same hold; the verdict thresholds are 25,000 wallets (FARM) and
// 5,000 (MARGINAL), below which WAIT. The snapshot carries no gas prices and no farmer counts,
// so the fee figures, the pool share, the reference count, the T-bill rate and the thresholds
// are stated assumptions in MODEL — the per-protocol numbers they produce are computed at run
// time. The verdict does not change the ranking: the board is still ordered by implied value
// alone.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. huber_c and shrink_k are explicit
 *  modelling assumptions, not fitted: 1.345 is the standard Huber tuning constant, and 3 is the
 *  prior weight (in effective comps) pulling a category's offset toward zero. odds_shrink_k is
 *  the prior weight (in protocols) pulling a category's token rate toward the global rate;
 *  odds_ridge is the small L2 penalty that keeps the odds fits stable; odds_max_iter and
 *  odds_tol bound the deterministic IRLS fits. hazard_early_scale_days is the decay scale of
 *  the early-launch term 1 / (1 + age/scale) in the hazard model: launches cluster in the first
 *  months after listing, so the hazard starts high and decays smoothly toward the background
 *  rate instead of jumping at a hard band cut. The scale is a chosen assumption, not fitted.
 *  The farm_* constants are the stated assumptions behind every costed farm plan: the snapshot
 *  carries no gas prices and no farmer counts, so the airdrop-pool share, the reference wallet
 *  count, the T-bill rate and the verdict thresholds are chosen here and printed on the
 *  dashboard, never presented as measured facts. farm_verdict_farm_min and
 *  farm_verdict_marginal_min are break-even wallet counts: a farm whose expected airdrop covers
 *  its all-in cost with at least that many wallets farming it equally earns FARM, then
 *  MARGINAL, then WAIT. */
export interface ModelConstants {
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  huber_c: number;
  shrink_k: number;
  odds_shrink_k: number;
  odds_ridge: number;
  odds_max_iter: number;
  odds_tol: number;
  hazard_early_scale_days: number;
  farm_airdrop_share: number;
  farm_reference_farmers: number;
  farm_tbill_rate: number;
  farm_verdict_farm_min: number;
  farm_verdict_marginal_min: number;
}

export const MODEL: ModelConstants = {
  growth_floor: -50,
  growth_cap: 150,
  growth_weight: 0.4,
  maturity_floor: 0.7,
  maturity_range: 0.5,
  maturity_days: 1460,
  unknown_age_days: 365,
  huber_c: 1.345,
  shrink_k: 3,
  odds_shrink_k: 10,
  odds_ridge: 1,
  odds_max_iter: 100,
  odds_tol: 1e-10,
  hazard_early_scale_days: 90,
  farm_airdrop_share: 0.05,
  farm_reference_farmers: 10000,
  farm_tbill_rate: 0.04,
  farm_verdict_farm_min: 25000,
  farm_verdict_marginal_min: 5000,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-7';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 20;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One protocol's farm economics: the costed verdict behind its farm plan. All of it is
 *  computed at run time from the protocol's own implied value and the stated farm
 *  assumptions in MODEL — nothing is hardcoded per protocol.
 *  The verdict rests on the break-even wallet count: the airdrop pool (an assumed share
 *  of the token supply, split equally among the wallets farming it) must cover the farm's
 *  all-in cost. breakeven_wallets is the wallet count at which it exactly does. The
 *  reference scenario (farm_reference_farmers equal wallets) prices the same farm as a
 *  net dollar amount and a net hourly rate, so the verdict can be read two ways and
 *  checked against each other. The small program (farm_verdict_marginal_min equal wallets)
 *  is the second scenario: the largest program a MARGINAL farm is judged against. A
 *  MARGINAL verdict means the farm pays in the small program but not at the reference size,
 *  so both nets are carried and the board shows them side by side with their wallet counts.
 *  fees_usd are the bridge and gas the steps assume; tbill_return_usd is the T-bill return
 *  the same capital would earn over the hold — the hurdle the farm must beat. */
export interface FarmEconomics {
  verdict: 'FARM' | 'MARGINAL' | 'WAIT';
  capital_usd: number;
  hold_days: number;
  bridge_fee_usd: number;
  entry_gas_usd: number;
  weekly_gas_total_usd: number;
  fees_usd: number;
  tbill_return_usd: number;
  costs_usd: number;
  breakeven_wallets: number;
  reference_farmers: number;
  gross_reference_usd: number;
  net_reference_usd: number;
  hours: number;
  net_per_hour_usd: number;
  small_farmers: number;
  gross_small_usd: number;
  net_small_usd: number;
  net_small_per_hour_usd: number;
}

/** One row of board.json: the ranked board's row. implied_value_usd is the expected value:
 *  the conditional value (what the token would be worth if it launches) times the fitted
 *  12-month launch odds. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  conditional_value_usd: number;
  model: {
    comp_multiple: number;
    comp_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    odds: number;
  };
  farm_steps: string[];
  farm: FarmEconomics;
}

/** The dashboard's compact view of one row, with the farm plan carried in full. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  conditional_value_usd: number;
  comp_multiple: number;
  comp_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  odds: number;
  rank_lo: number;
  rank_hi: number;
  farm_steps: string[];
  farm_verdict: 'FARM' | 'MARGINAL' | 'WAIT';
  farm_net_per_hour: number;
  farm_net_small_per_hour: number;
  farm_breakeven_wallets: number;
  farm_costs: number;
  farm_net: number;
  farm_net_small: number;
  farm_hours: number;
  watchlist: boolean;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One category's fitted offset, as the methodology table shows it: the shrunk log-points
 *  shift the size curve gets in that category, from its listed protocols. */
export interface CategoryOffset {
  category: string;
  comps: number;
  offset: number;
}

/** The fitted size curve and its in-sample fit statistics, as the dashboard shows them.
 *  All errors are in-sample only: the curve is scored on the same listed protocols it was
 *  fit from. mult_miss is exp(median_abs_log_err): the typical factor by which the fitted
 *  market cap misses the real one. old_* scores the retired radar-2 median-multiple rule on
 *  the same comps, for an honest comparison. */
export interface SizeCurveStats {
  intercept: number;
  slope: number;
  scale: number;
  comps: number;
  huber_c: number;
  shrink_k: number;
  median_abs_log_err: number;
  mult_miss: number;
  mean_abs_log_err: number;
  old_median_abs_log_err: number;
  old_mult_miss: number;
}

/** One fitted logistic coefficient, on the standardized scale the fit runs on: a one
 *  standard-deviation move in the feature moves the log-odds by beta. */
export interface OddsCoefficient {
  feature: string;
  beta: number;
}

/** One category's token rate, as the methodology table shows it: the shrunk empirical rate
 *  (positives + shrink_k x global rate) / (protocols + shrink_k). */
export interface CategoryRate {
  category: string;
  protocols: number;
  token: number;
  rate: number;
}

/** The fitted token-odds model and its statistics, as the dashboard shows them. This is the
 *  piecewise hazard model: auc and brier score the model's cumulative prediction
 *  P(records a token by its age) in-sample — the Mann-Whitney area under the ROC curve (ties
 *  count half) and the mean squared error of the fitted probabilities, base_brier the same for
 *  always predicting the global rate. The board multiplies by the forward 12-month chance
 *  instead (see forward1y_*): the chance a protocol with no token yet launches one in the next
 *  year, which does not grow with age. early_coef is the fitted early-decay coefficient (the
 *  log-hazard multiplier per standard deviation of the term 1 / (1 + age/early_scale_days)). */
export interface OddsStats {
  intercept: number;
  coefficients: OddsCoefficient[];
  feature_means: { log_tvl: number; cat_logit: number; change_7d: number; early_decay: number; log_chains: number };
  feature_sds: { log_tvl: number; cat_logit: number; change_7d: number; early_decay: number; log_chains: number };
  impute_age_days: number;
  impute_change_7d: number;
  shrink_k: number;
  ridge_lambda: number;
  positives: number;
  negatives: number;
  global_rate: number;
  age_missing: number;
  change_missing: number;
  early_scale_days: number;
  early_coef: number;
  auc: number;
  brier: number;
  base_brier: number;
  iterations: number;
  forward1y_min: number;
  forward1y_p25: number;
  forward1y_median: number;
  forward1y_p75: number;
  forward1y_max: number;
}

/** Everything the dashboard needs: the board, the live set, the fitted curve and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  curve: SizeCurveStats;
  category_offsets: CategoryOffset[];
  odds: OddsStats;
  category_rates: CategoryRate[];
  held_out: HeldOutStats;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** One held-out score for the size curve: the error of predictions on protocols the fit never
 *  saw. mult_miss is exp(median_abs_log_err): the typical factor by which the fitted market
 *  cap misses the real one. */
export interface FoldScore {
  n: number;
  median_abs_log_err: number;
  mult_miss: number;
  mean_abs_log_err: number;
}

/** One held-out score for an odds model: the AUC and Brier score of predictions on protocols
 *  the fit never saw. */
export interface ClassScore {
  n: number;
  auc: number;
  brier: number;
}

/** One age bucket's calibration: the mean predicted cumulative token rate against the actual
 *  rate, on the full fit. */
export interface CalibrationBucket {
  label: string;
  n: number;
  predicted: number;
  actual: number;
}

/** The age counterfactual for one board row: the net age multiplier (maturity x forward odds)
 *  at the row's own age, at 90 days and at 1845 days, everything else held fixed. */
export interface AgeCounterfactual {
  slug: string;
  name: string;
  age_days: number | null;
  net_now: number;
  net_at_90d: number;
  net_at_1845d: number;
  old_over_young: number;
}

/** One board row's rank range across refits: its rank under the production model and
 *  under each of the five 5-fold models (each fit without one fifth of the protocols).
 *  A stability range, not a confidence interval: only the row's own fold is out-of-fold
 *  for that row — the other four folds saw its label in training. */
export interface RankRange {
  slug: string;
  lo: number;
  hi: number;
}

/** Every held-out test, computed at run time from the snapshot by validateHeldOut. Nothing
 *  here is hardcoded: folds come from a hash of the slug, placebos from seeded shuffles, the
 *  time splits from the snapshot's own listing dates. */
export interface HeldOutStats {
  design: { folds: number; placebo_seeds: number[]; time_split_fraction: number };
  size_curve: {
    kfold: FoldScore;
    time_split: FoldScore & { train: number; test: number; cutoff_age_days: number };
    placebo: FoldScore;
    walk_forward: WalkForwardScore[];
  };
  hazard: {
    kfold: ClassScore;
    time_split: ClassScore & { train: number; test: number; cutoff_age_days: number };
    placebo: ClassScore;
    calibration: CalibrationBucket[];
    forward1y: { min: number; p25: number; median: number; p75: number; max: number };
    walk_forward: WalkForwardScore[];
  };
  logistic: {
    kfold: ClassScore;
    time_split: ClassScore & { train: number; test: number; cutoff_age_days: number };
    placebo: ClassScore;
    age_missing_off_kfold: ClassScore;
    walk_forward: WalkForwardScore[];
  };
  label_sensitivity: {
    strict_positives: number;
    strict_kfold: ClassScore;
    mean_abs_rank_shift: number;
    median_abs_rank_shift: number;
    max_abs_rank_shift: number;
    spearman: number;
    top10_overlap: number;
    top1_same: boolean;
  };
  age_counterfactuals: AgeCounterfactual[];
  rank_ranges: RankRange[];
}

/** One rolling walk-forward window: the expanding train set is the oldest cohorts, the test
 *  set the next-younger slice. test_age_lo/hi are the test slice's age range in days; the
 *  curve scores only listed comps, so its train/test counts are smaller than the odds
 *  models'. miss is the curve's multiplicative miss; auc/brier the odds models' scores.
 *  Walk-forward is the honest time test k-fold is not: a model fit on 2023 cohorts and
 *  scored on 2024 ones cannot lean on the future. Its weakness is stated on the dashboard:
 *  no training window contains a young protocol, so the early-decay shape is only weakly
 *  identified from old-only training — these windows test cohort generalization, and the
 *  k-fold numbers remain the fair comparison for the early-launch shape. */
export interface WalkForwardScore {
  window: string;
  train: number;
  test: number;
  test_age_lo_days: number;
  test_age_hi_days: number;
  miss: number | null;
  auc: number | null;
  brier: number | null;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** One listed comparable, in log space, in slug order so the fit is stable. */
interface CompPoint {
  slug: string;
  category: string | null;
  x: number;
  y: number;
}

/** Weighted least squares for y = a + b*x. */
function weightedLine(points: CompPoint[], weights: number[]): { a: number; b: number } {
  let sw = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < points.length; i++) {
    const w = weights[i]!;
    const p = points[i]!;
    sw += w;
    sx += w * p.x;
    sy += w * p.y;
    sxx += w * p.x * p.x;
    sxy += w * p.x * p.y;
  }
  const den = sw * sxx - sx * sx;
  const b = (sw * sxy - sx * sy) / den;
  return { a: (sy - b * sx) / sw, b };
}

/** The fitted size curve: its intercept and slope, the category offsets, and its in-sample
 *  fit statistics. Everything is fit from this snapshot at run time; nothing is hardcoded. */
export interface SizeCurve {
  intercept: number;
  slope: number;
  scale: number;
  comps: number;
  offsets: Map<string, { offset: number; comps: number }>;
  stats: SizeCurveStats;
}

/** Huber weights for residuals at a given scale: 1 inside c*scale, falling as c*scale/|r| outside. */
function huberWeights(resid: number[], scale: number, c: number): number[] {
  return resid.map((r) => {
    const u = Math.abs(r) / (c * scale);
    return u <= 1 ? 1 : 1 / u;
  });
}

/** The size curve, fit from the snapshot's listed protocols: log(mcap) = a + b*log(TVL) by
 *  Huber-robust regression (IRLS from an OLS start, MAD scale), plus a category offset from the
 *  Huber-weighted mean residual of the category's listed protocols, shrunk toward 0 by
 *  n_eff/(n_eff + shrink_k). A category with no listed protocols gets offset 0.
 *  `only` restricts the fit to a subset of slugs (a fold); `mcapOverride` replaces a
 *  protocol's market cap (a placebo shuffle). Both exist for validateHeldOut only. */
export function fitSizeCurve(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  opts: { only?: Set<string>; mcapOverride?: Map<string, number> } = {},
): SizeCurve {
  const points: CompPoint[] = [];
  for (const p of snapshot.protocols) {
    if (opts.only !== undefined && !opts.only.has(p.slug)) continue;
    if (p.mcap_usd === null || p.gecko_id === null) continue;
    const mcap = opts.mcapOverride?.get(p.slug) ?? p.mcap_usd;
    if (mcap <= 0 || p.tvl_usd <= 0) continue;
    points.push({ slug: p.slug, category: p.category, x: Math.log(p.tvl_usd), y: Math.log(mcap) });
  }
  points.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  if (points.length < 2) throw new SnapshotError(`only ${points.length} listed protocol(s) to fit the size curve from`);

  // OLS start, then Huber IRLS to convergence (fixed iteration cap, fixed tolerance: deterministic).
  let { a, b } = weightedLine(points, points.map(() => 1));
  let scale = 1;
  for (let iter = 0; iter < 50; iter++) {
    const resid = points.map((p) => p.y - (a + b * p.x));
    const med = median(resid);
    scale = 1.4826 * median(resid.map((r) => Math.abs(r - med)));
    if (!(scale > 0)) scale = 1e-9;
    const next = weightedLine(points, huberWeights(resid, scale, model.huber_c));
    const moved = Math.abs(next.a - a) + Math.abs(next.b - b);
    a = next.a;
    b = next.b;
    if (moved < 1e-12) break;
  }
  // Final residuals and weights, from the converged fit.
  const resid = points.map((p) => p.y - (a + b * p.x));
  const med = median(resid);
  scale = 1.4826 * median(resid.map((r) => Math.abs(r - med)));
  if (!(scale > 0)) scale = 1e-9;
  const weights = huberWeights(resid, scale, model.huber_c);

  // Category offsets: the Huber-weighted mean residual, shrunk toward zero.
  const byCategory = new Map<string, number[]>();
  for (let i = 0; i < points.length; i++) {
    const c = points[i]!.category ?? '';
    const list = byCategory.get(c) ?? [];
    list.push(i);
    byCategory.set(c, list);
  }
  const offsets = new Map<string, { offset: number; comps: number }>();
  for (const [category, idxs] of byCategory) {
    let sw = 0;
    let sr = 0;
    for (const i of idxs) {
      sw += weights[i]!;
      sr += weights[i]! * resid[i]!;
    }
    const wmean = sr / sw;
    offsets.set(category, { offset: (sw / (sw + model.shrink_k)) * wmean, comps: idxs.length });
  }

  // In-sample fit statistics, on the same comps the curve was fit from.
  const withOffsetErr = points.map((p, i) => Math.abs(resid[i]! - (offsets.get(p.category ?? '')?.offset ?? 0)));
  const medianAbs = median(withOffsetErr);
  const meanAbs = withOffsetErr.reduce((s, v) => s + v, 0) / withOffsetErr.length;
  // The retired radar-2 rule (per-category median mcap/TVL, n>=3, else the global median,
  // clamped to [0.05, 1.50]), scored in-sample on the same comps, for an honest comparison.
  const ratios = points.map((p) => ({ cat: p.category ?? '', r: Math.exp(p.y - p.x) }));
  const globalMed = median(ratios.map((v) => v.r));
  const catMed = new Map<string, number>();
  for (const [cat, idxs] of byCategory) {
    const rs = idxs.map((i) => ratios[i]!.r);
    catMed.set(cat, rs.length >= 3 ? median(rs) : globalMed);
  }
  const clamp = (v: number): number => Math.min(1.5, Math.max(0.05, v));
  const oldErr = ratios.map((v) => Math.abs(Math.log(v.r / clamp(catMed.get(v.cat) ?? globalMed))));
  const oldMedianAbs = median(oldErr);
  return {
    intercept: a,
    slope: b,
    scale,
    comps: points.length,
    offsets,
    stats: {
      intercept: round4(a),
      slope: round4(b),
      scale: round4(scale),
      comps: points.length,
      huber_c: model.huber_c,
      shrink_k: model.shrink_k,
      median_abs_log_err: round4(medianAbs),
      mult_miss: round4(Math.exp(medianAbs)),
      mean_abs_log_err: round4(meanAbs),
      old_median_abs_log_err: round4(oldMedianAbs),
      old_mult_miss: round4(Math.exp(oldMedianAbs)),
    },
  };
}

/** The fitted market cap and effective multiple one protocol gets from the size curve. */
function curveValue(
  p: SnapshotProtocol,
  curve: SizeCurve,
): { base: number; multiple: number; comps: number; fallback: boolean } {
  const hit = p.category !== null ? curve.offsets.get(p.category) : undefined;
  const offset = hit?.offset ?? 0;
  const comps = hit?.comps ?? 0;
  const tvl = Math.max(p.tvl_usd, 1);
  const base = Math.exp(curve.intercept + curve.slope * Math.log(tvl) + offset);
  return { base, multiple: base / tvl, comps, fallback: comps === 0 };
}

/** Whether a protocol records a token at all: the odds model's label, the complement of isPreToken. */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** The fitted token-odds model: a piecewise hazard model. beta holds 7 coefficients in
 *  HAZARD_FEATURES order; means/sds standardize the 5 continuous features (log_tvl,
 *  cat_logit, change_7d, early_decay, log_chains). The hazard of a protocol is lambda =
 *  exp(intercept + beta . z); its chance of recording a token by age t is 1 - exp(-lambda x
 *  t_years), and the board multiplies by the forward 12-month chance 1 - exp(-lambda). */
export interface OddsModel {
  intercept: number;
  beta: number[]; // 7 coefficients, in HAZARD_FEATURES order
  means: number[]; // per continuous feature, in the order log_tvl, cat_logit, change_7d, early_decay, log_chains
  sds: number[];
  imputeAge: number;
  imputeChange: number;
  changeFloor: number; // the 7-day change is clamped to [changeFloor, changeCap], as for growth
  changeCap: number;
  earlyScaleDays: number;
  catStats: Map<string, { n: number; pos: number }>;
  globalRate: number;
  stats: OddsStats;
}

/** The hazard model's features, in the order the fit uses them. Age does not appear as a
 *  feature: it enters as the exposure offset log(age in years), plus the early-decay term
 *  1 / (1 + age/earlyScaleDays) that captures the raised launch rate just after listing. */
const HAZARD_FEATURES = ['log_tvl', 'cat_logit_rate', 'change_7d', 'early_decay', 'age_missing', 'log_chains', 'change_missing'];

/** The logistic odds model, kept as a comparator inside validateHeldOut only (radar-4's
 *  model). Same shape as the hazard model, but with the logistic feature set: age in days is
 *  a feature here, and there is no young indicator and no exposure offset. */
export interface LogisticOddsModel {
  intercept: number;
  beta: number[]; // 7 coefficients, in LOGISTIC_FEATURES order
  means: number[]; // per continuous feature, in the order log_tvl, age, cat_logit, change_7d, log_chains
  sds: number[];
  imputeAge: number;
  imputeChange: number;
  changeFloor: number;
  changeCap: number;
  shrinkK: number;
  catStats: Map<string, { n: number; pos: number }>;
  globalRate: number;
  auc: number;
  brier: number;
  baseBrier: number;
  positives: number;
  negatives: number;
  iterations: number;
}

/** The logistic model's features, in the order the fit uses them. */
const LOGISTIC_FEATURES = ['log_tvl', 'age_days', 'age_missing', 'cat_logit_rate', 'change_7d', 'change_missing', 'log_chains'];

/** The logistic function, clamped so extreme linear predictors stay finite. */
function sigmoid(x: number): number {
  const c = Math.min(30, Math.max(-30, x));
  return 1 / (1 + Math.exp(-c));
}

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    const tmp = M[col]!;
    M[col] = M[piv]!;
    M[piv] = tmp;
    const pv = M[col]![col]!;
    if (pv === 0) throw new SnapshotError('token-odds fit is singular');
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / pv;
      if (f === 0) continue;
      for (let k = col; k <= n; k++) M[r]![k]! -= f * M[col]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** First index with a[i] >= v, in a sorted array. */
function lowerBound(a: number[], v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index with a[i] > v, in a sorted array. */
function upperBound(a: number[], v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid]! <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Mann-Whitney AUC: the chance a token protocol's fitted probability beats a pre-token
 *  one's; ties count half. */
function aucScore(probs: number[], labels: number[]): number {
  const neg = probs.filter((_, i) => labels[i] === 0).sort((a, b) => a - b);
  const pos = probs.filter((_, i) => labels[i] === 1);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const p of pos) {
    const lo = lowerBound(neg, p);
    const hi = upperBound(neg, p);
    wins += lo + 0.5 * (hi - lo);
  }
  return wins / (pos.length * neg.length);
}

/** Shared odds-design helpers: the category counts, the shrunk category rate on the logit
 *  scale, and the imputation medians — all computed over the fit set only, so a fold never
 *  sees the protocols it is tested on. */
function catStatsFor(protocols: SnapshotProtocol[], labels: number[]): Map<string, { n: number; pos: number }> {
  const stats = new Map<string, { n: number; pos: number }>();
  for (let i = 0; i < protocols.length; i++) {
    const c = protocols[i]!.category ?? '';
    const s = stats.get(c) ?? { n: 0, pos: 0 };
    s.n += 1;
    s.pos += labels[i]!;
    stats.set(c, s);
  }
  return stats;
}

/** A rate on the logit scale, clamped away from 0 and 1. */
function shrinkLogit(rate: number): number {
  const c = Math.min(1 - 1e-6, Math.max(1e-6, rate));
  return Math.log(c / (1 - c));
}

/** A category's shrunk token rate on the logit scale. With `own` given, the protocol's own
 *  label is removed first (leave-one-out: it is in the fit set); with `own` null, the plain
 *  shrunk rate is used (a protocol the fit never saw). */
function catLogit(
  category: string | null,
  catStats: Map<string, { n: number; pos: number }>,
  globalRate: number,
  shrinkK: number,
  own: number | null,
): number {
  const st = catStats.get(category ?? '') ?? { n: 0, pos: 0 };
  const rate =
    own === null
      ? (st.pos + shrinkK * globalRate) / (st.n + shrinkK)
      : (st.pos - own + shrinkK * globalRate) / (st.n - 1 + shrinkK);
  return shrinkLogit(rate);
}

/** The imputation medians over a protocol list: the median known age in days and the median
 *  known (clamped) 7-day change. */
function imputeValues(protocols: SnapshotProtocol[], asOf: string, model: ModelConstants): { imputeAge: number; imputeChange: number } {
  const ages = protocols.map((p) => ageDays(asOf, p.listed_at)).filter((a): a is number => a !== null);
  const changes = protocols
    .map((p) => (p.change_7d === null ? null : Math.min(model.growth_cap, Math.max(model.growth_floor, p.change_7d))))
    .filter((c): c is number => c !== null);
  return { imputeAge: median(ages), imputeChange: median(changes) };
}

/** Standardize columns: population means and standard deviations over the rows. */
function standardize(raw: number[][]): { means: number[]; sds: number[] } {
  const n = raw.length;
  const means = raw[0]!.map((_, j) => raw.reduce((s, r) => s + r[j]!, 0) / n);
  const sds = raw[0]!.map((_, j) => {
    const mu = means[j]!;
    const sd = Math.sqrt(raw.reduce((s, r) => s + (r[j]! - mu) ** 2, 0) / n);
    return sd > 0 ? sd : 1;
  });
  return { means, sds };
}

/** Options for an odds fit: restrict to a subset of slugs (a fold), or use a different label
 *  (the strict label for the sensitivity test, a shuffled label for a placebo). Only
 *  validateHeldOut uses them. */
export interface OddsFitOpts {
  only?: Set<string>;
  label?: (p: SnapshotProtocol) => boolean;
}

/** The cumulative chance 1 - exp(-lambda x t) from a full linear predictor (intercept first)
 *  and an exposure offset log(t). */
function hazardProb(beta: number[], x: number[], offset: number): number {
  const eta = offset + beta[0]! + x.reduce((s, v, j) => s + beta[j + 1]! * v, 0);
  const mu = Math.exp(Math.min(20, Math.max(-20, eta)));
  return 1 - Math.exp(-mu);
}

/** The forward 12-month chance 1 - exp(-lambda): the same rate, one year of exposure. */
function hazardForward(beta: number[], x: number[]): number {
  const eta = beta[0]! + x.reduce((s, v, j) => s + beta[j + 1]! * v, 0);
  const mu = Math.exp(Math.min(20, Math.max(-20, eta)));
  return 1 - Math.exp(-mu);
}

/** The deviance (-2 log-likelihood) of a cloglog fit: the IRLS step is accepted only when it
 *  lowers this. Without damping, cloglog IRLS diverges on old-only cohorts (the working
 *  response explodes when mu is large and dp = (1 - p) x mu is tiny): the walk-forward fits
 *  in validateHeldOut hit exactly that, so the damping is load-bearing there, not cosmetic.
 *  Damping changes only the path, never the converged solution — at the optimum the full
 *  Newton step is accepted, so the production fit is byte-identical with or without it. */
function cloglogDeviance(X: number[][], y: number[], offs: number[], beta: number[]): number {
  let dev = 0;
  for (let i = 0; i < X.length; i++) {
    const row = [1, ...X[i]!];
    const eta = offs[i]! + row.reduce((s, v, j) => s + beta[j]! * v, 0);
    const mu = Math.exp(Math.min(20, Math.max(-20, eta)));
    const p = Math.min(Math.max(1 - Math.exp(-mu), 1e-12), 1 - 1e-12);
    dev += -2 * (y[i]! * Math.log(p) + (1 - y[i]!) * Math.log(1 - p));
  }
  return dev;
}

/** The deviance of a logistic fit: same step-halving rule as cloglogDeviance, for the
 *  comparator's walk-forward fits. */
function logisticDeviance(X: number[][], y: number[], beta: number[]): number {
  let dev = 0;
  for (let i = 0; i < X.length; i++) {
    const row = [1, ...X[i]!];
    const eta = row.reduce((s, v, j) => s + beta[j]! * v, 0);
    const p = Math.min(Math.max(sigmoid(eta), 1e-12), 1 - 1e-12);
    dev += -2 * (y[i]! * Math.log(p) + (1 - y[i]!) * Math.log(1 - p));
  }
  return dev;
}

/** The token-odds model, fit from the snapshot's own protocols: a complementary log-log
 *  hazard model on whether a protocol records a token. The linear predictor sets the launch
 *  rate lambda; the exposure offset log(age in years) turns it into the cumulative chance
 *  1 - exp(-lambda x t). Features are snapshot fields only: log TVL, the category's token
 *  rate (leave-one-out, shrunk toward the global rate, on the logit scale), the 7-day change
 *  clamped to the growth window [-50%, +150%], the early-decay term 1 / (1 + age/90d), and
 *  log(1 + chains). Age and 7-day change carry missing indicators and are imputed at their
 *  medians over the fit set. The fit is IRLS from a zero start with a small ridge on every
 *  coefficient but the intercept, a fixed iteration cap and tolerance, plus step-halving on
 *  the deviance (see cloglogDeviance): fully deterministic. */
export function fitOdds(snapshot: Snapshot, model: ModelConstants = MODEL, opts: OddsFitOpts = {}): OddsModel {
  const label = opts.label ?? hasToken;
  const protocols = snapshot.protocols.filter((p) => opts.only === undefined || opts.only.has(p.slug));
  const n = protocols.length;
  const labels = protocols.map((p) => (label(p) ? 1 : 0));
  const positives = labels.reduce((s, v) => s + v, 0);
  const negatives = n - positives;
  if (n < 10 || positives === 0 || negatives === 0) {
    throw new SnapshotError(`cannot fit token odds from ${n} protocols (${positives} with a token)`);
  }
  const globalRate = positives / n;
  const { imputeAge, imputeChange } = imputeValues(protocols, snapshot.as_of, model);
  const catStats = catStatsFor(protocols, labels);
  const k = model.odds_shrink_k;
  const clampChange = (v: number): number => Math.min(model.growth_cap, Math.max(model.growth_floor, v));
  const ages = protocols.map((p) => ageDays(snapshot.as_of, p.listed_at));
  // Raw continuous features: log_tvl, cat_logit, change_7d, early_decay, log_chains.
  // early_decay = 1 / (1 + age/90d) is 1 at listing and decays toward 0; age is imputed at
  // the median when unknown, exactly as the offset's exposure is.
  const rawCont: number[][] = protocols.map((p, i) => [
    Math.log(Math.max(p.tvl_usd, 1)),
    catLogit(p.category, catStats, globalRate, k, labels[i]!),
    p.change_7d === null ? imputeChange : clampChange(p.change_7d),
    1 / (1 + (ages[i]! ?? imputeAge) / model.hazard_early_scale_days),
    Math.log1p(p.chains.length),
  ]);
  const { means, sds } = standardize(rawCont);
  const X: number[][] = protocols.map((p, i) => {
    const rc = rawCont[i]!;
    const age = ages[i]!;
    return [
      (rc[0]! - means[0]!) / sds[0]!,
      (rc[1]! - means[1]!) / sds[1]!,
      (rc[2]! - means[2]!) / sds[2]!,
      (rc[3]! - means[3]!) / sds[3]!,
      age === null ? 1 : 0,
      (rc[4]! - means[4]!) / sds[4]!,
      p.change_7d === null ? 1 : 0,
    ];
  });
  const offsets = protocols.map((p, i) => {
    const age = ages[i]!;
    const tYears = (age ?? imputeAge) / 365;
    return Math.log(Math.max(tYears, 1e-6));
  });
  // IRLS for the cloglog link: eta = offset + beta.x, mu = exp(eta), p = 1 - exp(-mu).
  // A Newton step is accepted only if it lowers the deviance; otherwise it is halved (down
  // to 1/1024) — without this the fit diverges on old-only cohorts (see cloglogDeviance).
  const m = 8; // intercept + 7 features
  let beta = new Array<number>(m).fill(0);
  let iterations = 0;
  let curDev = cloglogDeviance(X, labels, offsets, beta);
  for (let iter = 0; iter < model.odds_max_iter; iter++) {
    iterations = iter + 1;
    const A: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const z: number[] = new Array<number>(m).fill(0);
    for (let i = 0; i < n; i++) {
      const row = [1, ...X[i]!];
      const eta = offsets[i]! + row.reduce((s, v, j) => s + beta[j]! * v, 0);
      const mu = Math.exp(Math.min(20, Math.max(-20, eta)));
      const pr = 1 - Math.exp(-mu);
      const dp = (1 - pr) * mu;
      const w = Math.max((mu * mu * (1 - pr)) / Math.max(pr, 1e-12), 1e-9);
      const zz = eta + (labels[i]! - pr) / Math.max(dp, 1e-9);
      const rhs = zz - offsets[i]!;
      for (let a = 0; a < m; a++) {
        z[a] += w * row[a]! * rhs;
        for (let b = 0; b < m; b++) A[a]![b]! += w * row[a]! * row[b]!;
      }
    }
    for (let a = 1; a < m; a++) A[a]![a]! += model.odds_ridge;
    const next = solveLinear(A, z);
    const step = next.map((v, j) => v - beta[j]!);
    let scale = 1;
    let accepted = false;
    while (scale >= 1 / 1024) {
      const cand = beta.map((v, j) => v + scale * step[j]!);
      if (cloglogDeviance(X, labels, offsets, cand) < curDev - 1e-12) {
        accepted = true;
        break;
      }
      scale /= 2;
    }
    if (!accepted) break;
    const moved = Math.max(...step.map((v) => Math.abs(scale * v)));
    beta = beta.map((v, j) => v + scale * step[j]!);
    curDev = cloglogDeviance(X, labels, offsets, beta);
    if (moved < model.odds_tol) break;
  }
  // In-sample statistics on the cumulative prediction, plus the forward 12-month odds.
  const probs = protocols.map((_, i) => hazardProb(beta, X[i]!, offsets[i]!));
  const fwd = protocols.map((_, i) => hazardForward(beta, X[i]!));
  const auc = aucScore(probs, labels);
  const brier = probs.reduce((s, p, i) => s + (p - labels[i]!) ** 2, 0) / n;
  const baseBrier = globalRate * (1 - globalRate);
  const sortedFwd = [...fwd].sort((a, b) => a - b);
  const q = (f: number): number => sortedFwd[Math.min(sortedFwd.length - 1, Math.floor(f * sortedFwd.length))]!;
  const stats: OddsStats = {
    intercept: round4(beta[0]!),
    coefficients: HAZARD_FEATURES.map((feature, j) => ({ feature, beta: round4(beta[j + 1]!) })),
    feature_means: {
      log_tvl: round4(means[0]!),
      cat_logit: round4(means[1]!),
      change_7d: round4(means[2]!),
      early_decay: round4(means[3]!),
      log_chains: round4(means[4]!),
    },
    feature_sds: {
      log_tvl: round4(sds[0]!),
      cat_logit: round4(sds[1]!),
      change_7d: round4(sds[2]!),
      early_decay: round4(sds[3]!),
      log_chains: round4(sds[4]!),
    },
    impute_age_days: round4(imputeAge),
    impute_change_7d: round4(imputeChange),
    shrink_k: model.odds_shrink_k,
    ridge_lambda: model.odds_ridge,
    positives,
    negatives,
    global_rate: round4(globalRate),
    age_missing: ages.filter((a) => a === null).length,
    change_missing: protocols.filter((p) => p.change_7d === null).length,
    early_scale_days: model.hazard_early_scale_days,
    early_coef: round4(beta[4]!),
    auc: round4(auc),
    brier: round4(brier),
    base_brier: round4(baseBrier),
    iterations,
    forward1y_min: round4(sortedFwd[0]!),
    forward1y_p25: round4(q(0.25)),
    forward1y_median: round4(median(sortedFwd)),
    forward1y_p75: round4(q(0.75)),
    forward1y_max: round4(sortedFwd[sortedFwd.length - 1]!),
  };
  return {
    intercept: beta[0]!,
    beta: beta.slice(1),
    means,
    sds,
    imputeAge,
    imputeChange,
    changeFloor: model.growth_floor,
    changeCap: model.growth_cap,
    earlyScaleDays: model.hazard_early_scale_days,
    catStats,
    globalRate,
    stats,
  };
}

/** One protocol's standardized hazard row from a fitted model. `loo` subtracts the
 *  protocol's own label from its category rate (it is in the fit set); `ageOverride`
 *  replaces the protocol's age — a counterfactual, where null means unknown age and
 *  undefined means the protocol's own age. */
function hazardRow(
  p: SnapshotProtocol,
  asOf: string,
  odds: OddsModel,
  loo: boolean,
  ageOverride?: number | null,
): { x: number[]; tYears: number } {
  const y = hasToken(p) ? 1 : 0;
  const cat = catLogit(p.category, odds.catStats, odds.globalRate, odds.stats.shrink_k, loo ? y : null);
  const age = ageOverride === undefined ? ageDays(asOf, p.listed_at) : ageOverride;
  const raw = [
    Math.log(Math.max(p.tvl_usd, 1)),
    cat,
    p.change_7d === null ? odds.imputeChange : Math.min(odds.changeCap, Math.max(odds.changeFloor, p.change_7d)),
    1 / (1 + (age ?? odds.imputeAge) / odds.earlyScaleDays),
    Math.log1p(p.chains.length),
  ];
  const x = [
    (raw[0]! - odds.means[0]!) / odds.sds[0]!,
    (raw[1]! - odds.means[1]!) / odds.sds[1]!,
    (raw[2]! - odds.means[2]!) / odds.sds[2]!,
    (raw[3]! - odds.means[3]!) / odds.sds[3]!,
    age === null ? 1 : 0,
    (raw[4]! - odds.means[4]!) / odds.sds[4]!,
    p.change_7d === null ? 1 : 0,
  ];
  return { x, tYears: (age ?? odds.imputeAge) / 365 };
}

/** The fitted 12-month launch odds of one protocol: the chance it records a token in the
 *  next year, given it records none yet. */
export function oddsFor(p: SnapshotProtocol, asOf: string, odds: OddsModel): number {
  const { x } = hazardRow(p, asOf, odds, true);
  return hazardForward([odds.intercept, ...odds.beta], x);
}

/** The fitted cumulative chance a protocol records a token by its age. `loo` is false when
 *  the protocol was not in the fit set (a held-out row). Used by validateHeldOut only. */
export function hazardCumulative(p: SnapshotProtocol, asOf: string, odds: OddsModel, loo: boolean): number {
  const { x, tYears } = hazardRow(p, asOf, odds, loo);
  return hazardProb([odds.intercept, ...odds.beta], x, Math.log(Math.max(tYears, 1e-6)));
}

/** The fitted forward 12-month odds for a protocol the fit never saw (a held-out row). */
export function hazardForwardUnseen(p: SnapshotProtocol, asOf: string, odds: OddsModel): number {
  const { x } = hazardRow(p, asOf, odds, false);
  return hazardForward([odds.intercept, ...odds.beta], x);
}

/** The net age multiplier of one protocol at a given age: maturity x forward 12-month odds,
 *  everything else held fixed. Used by validateHeldOut for the age counterfactuals. */
export function netAgeMultiplier(p: SnapshotProtocol, asOf: string, odds: OddsModel, age: number | null, model: ModelConstants): number {
  const { x } = hazardRow(p, asOf, odds, true, age);
  const fwd = hazardForward([odds.intercept, ...odds.beta], x);
  const a = age ?? model.unknown_age_days;
  const mat = model.maturity_floor + (Math.min(Math.max(a, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  return mat * fwd;
}

/** The retired logistic odds model (radar-4), fit the same way as before: a logistic
 *  regression on whether a protocol records a token, with age in days as a feature. Kept
 *  only so validateHeldOut can judge the hazard switch on out-of-sample numbers. `opts`
 *  restricts the fit to a subset (a fold), uses a different label, or drops a missing
 *  indicator. */
export function fitLogisticOdds(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  opts: OddsFitOpts & { dropAgeMissing?: boolean; dropChangeMissing?: boolean } = {},
): LogisticOddsModel {
  const label = opts.label ?? hasToken;
  const protocols = snapshot.protocols.filter((p) => opts.only === undefined || opts.only.has(p.slug));
  const n = protocols.length;
  const labels = protocols.map((p) => (label(p) ? 1 : 0));
  const positives = labels.reduce((s, v) => s + v, 0);
  const negatives = n - positives;
  if (n < 10 || positives === 0 || negatives === 0) {
    throw new SnapshotError(`cannot fit token odds from ${n} protocols (${positives} with a token)`);
  }
  const globalRate = positives / n;
  const { imputeAge, imputeChange } = imputeValues(protocols, snapshot.as_of, model);
  const catStats = catStatsFor(protocols, labels);
  const k = model.odds_shrink_k;
  const clampChange = (v: number): number => Math.min(model.growth_cap, Math.max(model.growth_floor, v));
  const ages = protocols.map((p) => ageDays(snapshot.as_of, p.listed_at));
  const rawCont: number[][] = protocols.map((p, i) => [
    Math.log(Math.max(p.tvl_usd, 1)),
    ages[i] ?? imputeAge,
    catLogit(p.category, catStats, globalRate, k, labels[i]!),
    p.change_7d === null ? imputeChange : clampChange(p.change_7d),
    Math.log1p(p.chains.length),
  ]);
  const { means, sds } = standardize(rawCont);
  const X: number[][] = protocols.map((p, i) => {
    const rc = rawCont[i]!;
    return [
      (rc[0]! - means[0]!) / sds[0]!,
      (rc[1]! - means[1]!) / sds[1]!,
      opts.dropAgeMissing === true ? 0 : ages[i] === null ? 1 : 0,
      (rc[2]! - means[2]!) / sds[2]!,
      (rc[3]! - means[3]!) / sds[3]!,
      opts.dropChangeMissing === true ? 0 : p.change_7d === null ? 1 : 0,
      (rc[4]! - means[4]!) / sds[4]!,
    ];
  });
  // IRLS from a zero start, ridge-penalized except the intercept. A Newton step is accepted
  // only if it lowers the deviance; otherwise it is halved (down to 1/1024) — the same
  // damping as the hazard fit, for the walk-forward fits on old-only cohorts.
  const m = 8;
  let beta = new Array<number>(m).fill(0);
  let iterations = 0;
  let curDev = logisticDeviance(X, labels, beta);
  for (let iter = 0; iter < model.odds_max_iter; iter++) {
    iterations = iter + 1;
    const A: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const z: number[] = new Array<number>(m).fill(0);
    for (let i = 0; i < n; i++) {
      const row = [1, ...X[i]!];
      const eta = row.reduce((s, v, j) => s + beta[j]! * v, 0);
      const pr = sigmoid(eta);
      const w = Math.max(pr * (1 - pr), 1e-9);
      const zz = eta + (labels[i]! - pr) / Math.max(pr * (1 - pr), 1e-9);
      for (let a = 0; a < m; a++) {
        z[a] += w * row[a]! * zz;
        for (let b = 0; b < m; b++) A[a]![b]! += w * row[a]! * row[b]!;
      }
    }
    for (let a = 1; a < m; a++) A[a]![a]! += model.odds_ridge;
    const next = solveLinear(A, z);
    const step = next.map((v, j) => v - beta[j]!);
    let scale = 1;
    let accepted = false;
    while (scale >= 1 / 1024) {
      const cand = beta.map((v, j) => v + scale * step[j]!);
      if (logisticDeviance(X, labels, cand) < curDev - 1e-12) {
        accepted = true;
        break;
      }
      scale /= 2;
    }
    if (!accepted) break;
    const moved = Math.max(...step.map((v) => Math.abs(scale * v)));
    beta = beta.map((v, j) => v + scale * step[j]!);
    curDev = logisticDeviance(X, labels, beta);
    if (moved < model.odds_tol) break;
  }
  const probs = protocols.map((_, i) => {
    const row = [1, ...X[i]!];
    return sigmoid(row.reduce((s, v, j) => s + beta[j]! * v, 0));
  });
  const auc = aucScore(probs, labels);
  const brier = probs.reduce((s, p, i) => s + (p - labels[i]!) ** 2, 0) / n;
  return {
    intercept: beta[0]!,
    beta: beta.slice(1),
    means,
    sds,
    imputeAge,
    imputeChange,
    changeFloor: model.growth_floor,
    changeCap: model.growth_cap,
    shrinkK: model.odds_shrink_k,
    catStats,
    globalRate,
    auc: round4(auc),
    brier: round4(brier),
    baseBrier: round4(globalRate * (1 - globalRate)),
    positives,
    negatives,
    iterations,
  };
}

/** The logistic model's fitted probability for one protocol. `unseen` uses the plain shrunk
 *  category rate (the protocol was not in the fit set); otherwise its own label is removed
 *  from the rate first. Used by validateHeldOut only. */
export function logisticOddsFor(p: SnapshotProtocol, asOf: string, m: LogisticOddsModel, unseen: boolean): number {
  const y = hasToken(p) ? 1 : 0;
  const cat = catLogit(p.category, m.catStats, m.globalRate, m.shrinkK, unseen ? null : y);
  const age = ageDays(asOf, p.listed_at);
  const z = [
    (Math.log(Math.max(p.tvl_usd, 1)) - m.means[0]!) / m.sds[0]!,
    ((age ?? m.imputeAge) - m.means[1]!) / m.sds[1]!,
    age === null ? 1 : 0,
    (cat - m.means[2]!) / m.sds[2]!,
    ((p.change_7d === null ? m.imputeChange : Math.min(m.changeCap, Math.max(m.changeFloor, p.change_7d))) - m.means[3]!) / m.sds[3]!,
    p.change_7d === null ? 1 : 0,
    (Math.log1p(p.chains.length) - m.means[4]!) / m.sds[4]!,
  ];
  return sigmoid(m.intercept + z.reduce((s, v, j) => s + m.beta[j]! * v, 0));
}

/** The multipliers and the implied value one protocol gets under `model`: the conditional
 *  value (what the token would be worth if it launches) times the fitted 12-month launch odds. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  curve: SizeCurve,
  odds: OddsModel,
  model: ModelConstants,
  unseen = false,
): { implied: number; conditional: number; odds: number; comp: { multiple: number; comps: number; fallback: boolean }; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const comp = curveValue(protocol, curve);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const conditional = Math.max(1, Math.round(comp.base * growthMult * maturityMult));
  // unseen is true when the protocol was not in the odds fit (a fold-held-out row):
  // its own label must not leak into its category rate through leave-one-out.
  const p = unseen ? hazardForwardUnseen(protocol, asOf, odds) : oddsFor(protocol, asOf, odds);
  const implied = Math.max(1, Math.round(conditional * p));
  return { implied, conditional, odds: p, comp, growthPct, growthMult, maturityMult, age };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The house's watchlist rule, from the snapshot's own ten fields: not a wrapped, staked or bridged
 *  product of a token that already trades, not an exchange, not a versioned pool. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATEGORY = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol is one the board may rank: pre-token and kept by the watchlist rule. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORY.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n and strictly falling implied values.
 *  `curve` and `odds` are fit once by buildRadar and passed in, so a second board (the strict-label
 *  board in validateHeldOut) can reuse the same curve with different odds. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants, curve: SizeCurve, odds: OddsModel): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The rest of the radar: every other pre-token protocol the watchlist rule keeps.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, curve, odds, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Ranks stay distinct even where two protocols compute the same value: the lower rank drops $1.
  let prev = Number.POSITIVE_INFINITY;
  return scored.map((s, i) => {
    let implied = s.implied;
    if (implied >= prev) implied = prev - 1;
    if (implied < 1) implied = 1;
    prev = implied;
    const econ = farmEconomics(s.p, s.age, implied, model);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      age_days: s.age,
      implied_value_usd: implied,
      conditional_value_usd: s.conditional,
      model: {
        comp_multiple: round4(s.comp.multiple),
        comp_count: s.comp.comps,
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        age_days: s.age,
        odds: s.odds,
      },
      farm_steps: farmSteps(s.p, s.age, econ, model).map(stepText),
      farm: econ,
    };
  });
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Two decimals, for farm economics. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A whole number with thousands separators, for step text. */
function fmtInt(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** A dollar amount with two decimals and a sign, for step text: $88.54, -$17.77. */
function fmtMoney(n: number): string {
  return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 120;
  if (p.tvl_usd >= 25_000_000) return 75;
  return 40;
}

/** How long to hold, from the protocol's age: younger protocols need a longer activity record. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 90) return 90;
  if (age < 365) return 60;
  return 45;
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC on ${name} (${chain}) and leave the deposit earning.`;
  if (c.includes('dex') || c.includes('amm') || c.includes('swap')) return `Swap $${capital} through ${name}'s main pool on ${chain}, then add $${capital} of liquidity to the same pool.`;
  if (c.includes('yield') || c.includes('vault') || c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC across ${name} to ${chain} and put the bridged funds to work in its app.`;
  if (c.includes('stak') || c.includes('restak')) return `Stake $${capital} of the chain's asset through ${name} and hold the staking receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Deposit $${capital} of USDC as collateral on ${name} and open one small hedged trade.`;
  if (c.includes('prediction')) return `Back one outcome with $${capital} on ${name}'s market and leave the position until it resolves.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('stable')) return `Mint or hold $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('payment') || c.includes('card')) return `Top up $${capital} through ${name} on ${chain} and spend from the balance once.`;
  if (c.includes('launchpad')) return `Commit $${capital} to ${name}'s current launch on ${chain} and follow its vesting.`;
  return `Put $${capital} of USDC to work in ${name}'s core product on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age) and its costed economics — never
 * from a hand-written list of names. Step six states the verdict and the math behind it, so
 * the plan is a priced decision, not a checklist. The verdict step prices the farm at two
 * wallet counts — the 5,000-wallet small program and the 10,000-wallet reference — so a
 * MARGINAL verdict's negative reference net never appears without the small-program net it
 * is judged against.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, econ: FarmEconomics, model: ModelConstants = MODEL): FarmStep[] {
  const chain = chainOf(p);
  const capital = econ.capital_usd;
  const hold = econ.hold_days;
  const action = actionFor(p, capital, chain);
  const be =
    econ.breakeven_wallets === 0
      ? 'fewer than 1 wallet'
      : `fewer than ${fmtInt(econ.breakeven_wallets)} wallets`;
  const poolPct = (model.farm_airdrop_share * 100).toFixed(0);
  const verdictLine =
    econ.verdict === 'FARM'
      ? `Verdict: FARM. This farm breaks even if ${be} farm it equally (${poolPct}% of the token supply to points farmers, assumed). At ${fmtInt(econ.small_farmers)} wallets it nets ${fmtMoney(econ.net_small_usd)} (${fmtMoney(econ.net_small_per_hour_usd)}/hour); at ${fmtInt(econ.reference_farmers)} wallets it nets ${fmtMoney(econ.net_reference_usd)} (${fmtMoney(econ.net_per_hour_usd)}/hour) over ${econ.hours.toFixed(1)} hours.`
      : econ.verdict === 'MARGINAL'
        ? econ.net_reference_usd < 0
          ? `Verdict: MARGINAL. This farm breaks even only if ${be} farm it equally (${poolPct}% of the token supply to points farmers, assumed). At ${fmtInt(econ.small_farmers)} wallets it nets ${fmtMoney(econ.net_small_usd)} (${fmtMoney(econ.net_small_per_hour_usd)}/hour) — it pays in a small program. At ${fmtInt(econ.reference_farmers)} wallets it nets ${fmtMoney(econ.net_reference_usd)} (${fmtMoney(econ.net_per_hour_usd)}/hour) over ${econ.hours.toFixed(1)} hours — it does not pay at that size.`
          : `Verdict: MARGINAL. This farm breaks even only if ${be} farm it equally (${poolPct}% of the token supply to points farmers, assumed). At ${fmtInt(econ.small_farmers)} wallets it nets ${fmtMoney(econ.net_small_usd)} (${fmtMoney(econ.net_small_per_hour_usd)}/hour); at ${fmtInt(econ.reference_farmers)} wallets it nets ${fmtMoney(econ.net_reference_usd)} (${fmtMoney(econ.net_per_hour_usd)}/hour) over ${econ.hours.toFixed(1)} hours — it pays at both sizes, but only while fewer than ${fmtInt(econ.breakeven_wallets)} wallets farm it.`
        : `Verdict: WAIT. This farm breaks even only if ${be} farm it equally (${poolPct}% of the token supply to points farmers, assumed). At ${fmtInt(econ.small_farmers)} wallets it nets ${fmtMoney(econ.net_small_usd)} (${fmtMoney(econ.net_small_per_hour_usd)}/hour) — it does not pay even in a small program. At ${fmtInt(econ.reference_farmers)} wallets it nets ${fmtMoney(econ.net_reference_usd)} (${fmtMoney(econ.net_per_hour_usd)}/hour) over ${econ.hours.toFixed(1)} hours — the airdrop does not cover the fees.`;
  return [
    {
      text: `Open a fresh wallet for this farm and keep its seed phrase offline — never reuse a wallet that holds your main funds.`,
      cost: 'no cost to create; under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: `Bridge $${capital} of USDC to ${chain} and hold it ready in the fresh wallet.`,
      cost: `$${capital} of capital and about $${econ.bridge_fee_usd} of bridge fees (assumed)`,
      time: '10 minutes',
    },
    {
      text: `${action} The position earns points for ${hold} days.`,
      cost: `$${capital} of capital and about $${econ.entry_gas_usd} of gas (assumed)`,
      time: '15 minutes to set up',
    },
    {
      text: `Repeat one qualifying action every week for ${hold} days — a deposit, a swap, a vote or a claim — so the wallet shows steady use.`,
      cost: `about $2 of gas a week, about $${econ.weekly_gas_total_usd.toFixed(2)} over ${hold} days (assumed)`,
      time: '10 minutes a week',
    },
    {
      text: `Open the protocol's own points or rewards page from its official site and check the wallet's standing; claim only through links the protocol itself publishes.`,
      cost: 'free to check; never pay a fee to claim',
      time: '10 minutes',
    },
    {
      text: `${verdictLine} The same $${capital} in T-bills for ${hold} days returns $${econ.tbill_return_usd.toFixed(2)} — the hurdle this farm must beat.`,
      cost: `about $${econ.fees_usd.toFixed(2)} in bridge and gas fees, plus $${econ.tbill_return_usd.toFixed(2)} of forgone T-bill return — $${econ.costs_usd.toFixed(2)} all-in`,
      time: `${hold} days`,
    },
    {
      text: `Keep the position open for at least ${hold} days and write every transaction, date and amount in a farm log before you unwind anything.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
  ];
}

/** The costed economics of farming one protocol: what it costs, what it could pay, and
 *  the verdict. The snapshot carries no gas prices and no farmer counts, so the fee
 *  figures, the airdrop-pool share, the reference wallet count, the T-bill rate and the
 *  verdict thresholds are stated assumptions in MODEL (the dashboard prints them) — the
 *  per-protocol numbers they produce are computed here, at run time, from the protocol's
 *  own implied value, TVL tier and hold. */
export function farmEconomics(p: SnapshotProtocol, age: number | null, implied: number, model: ModelConstants = MODEL): FarmEconomics {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const bridge = capital >= 120 ? 6 : 3;
  const gas = capital >= 120 ? 8 : 4;
  const weeks = hold / 7;
  const weeklyTotal = 2 * weeks;
  const fees = bridge + gas + weeklyTotal;
  const tbill = (capital * model.farm_tbill_rate * hold) / 365;
  const costs = fees + tbill;
  const hours = 0.5 + weeks * (10 / 60) + 0.25;
  const grossRef = (model.farm_airdrop_share * implied) / model.farm_reference_farmers;
  const netRef = grossRef - costs;
  // The small program is priced at the MARGINAL threshold itself: a MARGINAL farm (break-even
  // 5,000–25,000 wallets) pays at 5,000 wallets by construction, and a WAIT farm does not.
  const grossSmall = (model.farm_airdrop_share * implied) / model.farm_verdict_marginal_min;
  const netSmall = grossSmall - costs;
  const breakeven = costs > 0 ? (model.farm_airdrop_share * implied) / costs : 0;
  const verdict: FarmEconomics['verdict'] =
    breakeven >= model.farm_verdict_farm_min ? 'FARM' : breakeven >= model.farm_verdict_marginal_min ? 'MARGINAL' : 'WAIT';
  return {
    verdict,
    capital_usd: capital,
    hold_days: hold,
    bridge_fee_usd: bridge,
    entry_gas_usd: gas,
    weekly_gas_total_usd: round2(weeklyTotal),
    fees_usd: round2(fees),
    tbill_return_usd: round2(tbill),
    costs_usd: round2(costs),
    breakeven_wallets: Math.max(0, Math.round(breakeven)),
    reference_farmers: model.farm_reference_farmers,
    gross_reference_usd: round2(grossRef),
    net_reference_usd: round2(netRef),
    hours: round2(hours),
    net_per_hour_usd: round2(netRef / hours),
    small_farmers: model.farm_verdict_marginal_min,
    gross_small_usd: round2(grossSmall),
    net_small_usd: round2(netSmall),
    net_small_per_hour_usd: round2(netSmall / hours),
  };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan carried in full. `range` is
 *  the row's rank range across refits; without it the rank stands alone (lo = hi = rank). */
export function radarRow(row: BoardRow, watchlist: Set<string>, range: { lo: number; hi: number } = { lo: row.rank, hi: row.rank }): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    conditional_value_usd: row.conditional_value_usd,
    comp_multiple: row.model.comp_multiple,
    comp_count: row.model.comp_count,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    odds: row.model.odds,
    rank_lo: range.lo,
    rank_hi: range.hi,
    farm_steps: row.farm_steps,
    farm_verdict: row.farm.verdict,
    farm_net_per_hour: row.farm.net_per_hour_usd,
    farm_net_small_per_hour: row.farm.net_small_per_hour_usd,
    farm_breakeven_wallets: row.farm.breakeven_wallets,
    farm_costs: row.farm.costs_usd,
    farm_net: row.farm.net_reference_usd,
    farm_net_small: row.farm.net_small_usd,
    farm_hours: row.farm.hours,
    watchlist: watchlist.has(row.slug),
  };
}

/** Everything the dashboard renders, from the snapshot. The curve and the odds are fit once
 *  and shared by the board and the held-out tests, so the numbers the dashboard shows are the
 *  numbers the board was built from. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const curve = fitSizeCurve(snapshot, model);
  const odds = fitOdds(snapshot, model);
  const board = buildBoard(snapshot, model, curve, odds);
  const live = liveRows(snapshot);
  const heldOut = validateHeldOut(snapshot, model, curve, odds, board);
  const table: CategoryOffset[] = [...curve.offsets.entries()]
    .map(([category, v]) => ({ category, comps: v.comps, offset: round4(v.offset) }))
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const rates: CategoryRate[] = [...odds.catStats.entries()]
    .map(([category, v]) => ({
      category,
      protocols: v.n,
      token: v.pos,
      rate: round4((v.pos + model.odds_shrink_k * odds.globalRate) / (v.n + model.odds_shrink_k)),
    }))
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    curve: curve.stats,
    category_offsets: table,
    odds: odds.stats,
    category_rates: rates,
    held_out: heldOut,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    rows: board.map((r) => {
      const range = heldOut.rank_ranges.find((v) => v.slug === r.slug);
      return radarRow(r, new Set(snapshot.watchlist), range ?? { lo: r.rank, hi: r.rank });
    }),
    live,
  };
  return { board, radar };
}

/** Deterministic helpers for the held-out tests. */
const HELDOUT_FOLDS = 5;
const HELDOUT_PLACEBO_SEEDS = [20261210, 7, 12345];
const TIME_SPLIT_FRACTION = 0.7;

/** FNV-1a hash of a slug, modulo folds: the fold assignment. Same slug, same fold, every run. */
function hashFold(slug: string, folds: number): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % folds;
}

/** A seeded PRNG (mulberry32): the placebo shuffles, reproducible every run. */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A Fisher-Yates shuffle of 0..n-1 under a fixed seed. */
function shuffledOrder(n: number, seed: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  const rnd = mulberry32(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  return order;
}

/** Spearman's rank correlation between two rank lists. */
function spearman(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (xs[i]! - mx) * (ys[i]! - my);
    vx += (xs[i]! - mx) ** 2;
    vy += (ys[i]! - my) ** 2;
  }
  return cov / (Math.sqrt(vx) * Math.sqrt(vy));
}

/** Every held-out test, computed at run time from the snapshot. The design, in one place:
 *  - 5-fold cross-validation, folds by FNV-1a hash of the slug (no randomness, no clock).
 *  - Time-split: fit on the oldest 70% of listing cohorts, test on the youngest 30% — the
 *    direction the board is used in (established protocols teach, recent ones are scored).
 *    Protocols with no listing date carry no time information and sit out of the time split.
 *  - Walk-forward: three expanding windows (train the oldest 40/60/80% of cohorts, test the
 *    next-younger 20% slice) for both models — the honest time test the single time-split is
 *    not, because a model that only works when the future is in its training set fails here.
 *  - Placebos: market caps shuffled among the comps, labels shuffled among all protocols,
 *    then the same 5-fold test, averaged over three fixed seeds. A model that only memorized
 *    noise scores the same shuffled as unshuffled.
 *  - Label sensitivity: the hazard model refit with the strict label (a token means a market
 *    cap or a CoinGecko id, not a bare symbol), and the board rebuilt from it.
 *  - Age counterfactuals: the top three board rows rescored at 90 and 1845 days, everything
 *    else fixed — the net age multiplier, out in the open. */
export function validateHeldOut(
  snapshot: Snapshot,
  model: ModelConstants,
  curve: SizeCurve,
  odds: OddsModel,
  board: BoardRow[],
): HeldOutStats {
  const all = snapshot.protocols;
  const hasTokenLabel = (p: SnapshotProtocol): boolean => hasToken(p);
  const strictLabel = (p: SnapshotProtocol): boolean => p.mcap_usd !== null || p.gecko_id !== null;

  const foldScore = (errs: number[]): FoldScore => {
    const med = median(errs);
    return {
      n: errs.length,
      median_abs_log_err: round4(med),
      mult_miss: round4(Math.exp(med)),
      mean_abs_log_err: round4(errs.reduce((s, v) => s + v, 0) / errs.length),
    };
  };
  const classScore = (probs: number[], labels: number[]): ClassScore => ({
    n: labels.length,
    auc: round4(aucScore(probs, labels)),
    brier: round4(probs.reduce((s, p, i) => s + (p - labels[i]!) ** 2, 0) / labels.length),
  });
  const meanScore = (scores: ClassScore[]): ClassScore => ({
    n: scores[0]!.n,
    auc: round4(scores.reduce((s, v) => s + v.auc, 0) / scores.length),
    brier: round4(scores.reduce((s, v) => s + v.brier, 0) / scores.length),
  });
  const meanFold = (scores: FoldScore[]): FoldScore => ({
    n: scores[0]!.n,
    median_abs_log_err: round4(scores.reduce((s, v) => s + v.median_abs_log_err, 0) / scores.length),
    mult_miss: round4(Math.exp(scores.reduce((s, v) => s + v.median_abs_log_err, 0) / scores.length)),
    mean_abs_log_err: round4(scores.reduce((s, v) => s + v.mean_abs_log_err, 0) / scores.length),
  });
  const trainSlugs = (fold: number): Set<string> =>
    new Set(all.filter((p) => hashFold(p.slug, HELDOUT_FOLDS) !== fold).map((p) => p.slug));
  const isFold = (p: SnapshotProtocol, fold: number): boolean => hashFold(p.slug, HELDOUT_FOLDS) === fold;

  // ---- size curve ----
  const comps = all.filter((p) => p.mcap_usd !== null && p.gecko_id !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const curveErr = (fit: SizeCurve, rows: SnapshotProtocol[], yOverride?: Map<string, number>): number[] =>
    rows.map((p) => {
      const y = Math.log(yOverride?.get(p.slug) ?? p.mcap_usd!);
      return Math.abs(y - Math.log(curveValue(p, fit).base));
    });
  // 5-fold out-of-fold. The fold fits are kept: the rank ranges below rescore every
  // board row under each of them.
  const sizeKfoldErr: number[] = [];
  const foldCurves: SizeCurve[] = [];
  for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
    const foldCurve = fitSizeCurve(snapshot, model, { only: trainSlugs(fold) });
    foldCurves.push(foldCurve);
    for (const p of comps) if (isFold(p, fold)) sizeKfoldErr.push(...curveErr(foldCurve, [p]));
  }
  // Time-split: oldest 70% of listing cohorts teach, youngest 30% are scored.
  const knownAgeComps = comps
    .map((p) => ({ p, age: ageDays(snapshot.as_of, p.listed_at) }))
    .filter((v): v is { p: SnapshotProtocol; age: number } => v.age !== null)
    .sort((a, b) => b.age - a.age);
  const sizeCut = Math.floor(knownAgeComps.length * TIME_SPLIT_FRACTION);
  const sizeTsCurve = fitSizeCurve(snapshot, model, {
    only: new Set(knownAgeComps.slice(0, sizeCut).map((v) => v.p.slug)),
  });
  const sizeTsErr = curveErr(sizeTsCurve, knownAgeComps.slice(sizeCut).map((v) => v.p));
  // Placebo: market caps shuffled among the comps, same 5-fold test, mean over seeds.
  const sizePlaceboScores: FoldScore[] = [];
  for (const seed of HELDOUT_PLACEBO_SEEDS) {
    const order = shuffledOrder(comps.length, seed);
    const override = new Map(comps.map((p, i) => [p.slug, comps[order[i]!]!.mcap_usd!] as [string, number]));
    const errs: number[] = [];
    for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
      const foldCurve = fitSizeCurve(snapshot, model, { only: trainSlugs(fold), mcapOverride: override });
      for (const p of comps) if (isFold(p, fold)) errs.push(...curveErr(foldCurve, [p], override));
    }
    sizePlaceboScores.push(foldScore(errs));
  }

  // ---- odds: the hazard model (production) and the logistic comparator ----
  // Time-split cohorts, shared by both models: oldest 70% teach, youngest 30% scored.
  const knownAge = all
    .map((p) => ({ p, age: ageDays(snapshot.as_of, p.listed_at) }))
    .filter((v): v is { p: SnapshotProtocol; age: number } => v.age !== null)
    .sort((a, b) => b.age - a.age);
  const oddsCut = Math.floor(knownAge.length * TIME_SPLIT_FRACTION);
  const oddsTrainSlugs = new Set(knownAge.slice(0, oddsCut).map((v) => v.p.slug));
  const oddsTest = knownAge.slice(oddsCut);
  const oddsCutoffAge = knownAge[oddsCut - 1]!.age;

  const hzKfoldProbs: number[] = [];
  const hzKfoldLabels: number[] = [];
  const foldOddsModels: OddsModel[] = [];
  for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
    const foldOdds = fitOdds(snapshot, model, { only: trainSlugs(fold) });
    foldOddsModels.push(foldOdds);
    for (const p of all) {
      if (!isFold(p, fold)) continue;
      hzKfoldProbs.push(hazardCumulative(p, snapshot.as_of, foldOdds, false));
      hzKfoldLabels.push(hasTokenLabel(p) ? 1 : 0);
    }
  }
  const hzTsOdds = fitOdds(snapshot, model, { only: oddsTrainSlugs });
  const hzTsProbs = oddsTest.map((v) => hazardCumulative(v.p, snapshot.as_of, hzTsOdds, false));
  const hzTsLabels = oddsTest.map((v) => (hasTokenLabel(v.p) ? 1 : 0));
  const hzPlaceboScores: ClassScore[] = [];
  const lgPlaceboScores: ClassScore[] = [];
  for (const seed of HELDOUT_PLACEBO_SEEDS) {
    const order = shuffledOrder(all.length, seed);
    const shuffled = all.map((_, i) => (hasTokenLabel(all[order[i]!]!) ? 1 : 0));
    const labelBySlug = new Map(all.map((p, i) => [p.slug, shuffled[i]!] as [string, number]));
    const shuffledLabel = (p: SnapshotProtocol): boolean => labelBySlug.get(p.slug) === 1;
    const hzProbs: number[] = [];
    const lgProbs: number[] = [];
    const labels: number[] = [];
    for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
      const foldHz = fitOdds(snapshot, model, { only: trainSlugs(fold), label: shuffledLabel });
      const foldLg = fitLogisticOdds(snapshot, model, { only: trainSlugs(fold), label: shuffledLabel });
      for (const p of all) {
        if (!isFold(p, fold)) continue;
        hzProbs.push(hazardCumulative(p, snapshot.as_of, foldHz, false));
        lgProbs.push(logisticOddsFor(p, snapshot.as_of, foldLg, true));
        labels.push(hasTokenLabel(p) ? 1 : 0);
      }
    }
    hzPlaceboScores.push(classScore(hzProbs, labels));
    lgPlaceboScores.push(classScore(lgProbs, labels));
  }
  // Calibration of the full hazard fit, by age bucket.
  const bucketDefs: { label: string; lo: number; hi: number }[] = [
    { label: '0–90d', lo: 0, hi: 90 },
    { label: '90–365d', lo: 90, hi: 365 },
    { label: '1–2y', lo: 365, hi: 730 },
    { label: '2–4y', lo: 730, hi: 1460 },
    { label: '4+y', lo: 1460, hi: Number.POSITIVE_INFINITY },
  ];
  const calibration: CalibrationBucket[] = bucketDefs.map((b) => {
    const rows = all.filter((p) => {
      const age = ageDays(snapshot.as_of, p.listed_at);
      return age !== null && age >= b.lo && age < b.hi;
    });
    return {
      label: b.label,
      n: rows.length,
      predicted: round4(rows.reduce((s, p) => s + hazardCumulative(p, snapshot.as_of, odds, true), 0) / rows.length),
      actual: round4(rows.reduce((s, p) => s + (hasTokenLabel(p) ? 1 : 0), 0) / rows.length),
    };
  });
  const nullAgeRows = all.filter((p) => ageDays(snapshot.as_of, p.listed_at) === null);
  calibration.push({
    label: 'unknown age',
    n: nullAgeRows.length,
    predicted: round4(nullAgeRows.reduce((s, p) => s + hazardCumulative(p, snapshot.as_of, odds, true), 0) / nullAgeRows.length),
    actual: round4(nullAgeRows.reduce((s, p) => s + (hasTokenLabel(p) ? 1 : 0), 0) / nullAgeRows.length),
  });
  // Forward 12-month odds over the board rows.
  const boardFwd = board
    .map((r) => {
      const p = all.find((x) => x.slug === r.slug)!;
      return oddsFor(p, snapshot.as_of, odds);
    })
    .sort((a, b) => a - b);
  const fwdQ = (f: number): number => boardFwd[Math.min(boardFwd.length - 1, Math.floor(f * boardFwd.length))]!;

  // Logistic comparator: 5-fold, time-split, and the age-missing indicator test.
  const lgKfoldProbs: number[] = [];
  const lgKfoldLabels: number[] = [];
  for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
    const foldModel = fitLogisticOdds(snapshot, model, { only: trainSlugs(fold) });
    for (const p of all) {
      if (!isFold(p, fold)) continue;
      lgKfoldProbs.push(logisticOddsFor(p, snapshot.as_of, foldModel, true));
      lgKfoldLabels.push(hasTokenLabel(p) ? 1 : 0);
    }
  }
  const lgTsModel = fitLogisticOdds(snapshot, model, { only: oddsTrainSlugs });
  const lgTsProbs = oddsTest.map((v) => logisticOddsFor(v.p, snapshot.as_of, lgTsModel, true));
  const lgNoAgeProbs: number[] = [];
  const lgNoAgeLabels: number[] = [];
  for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
    const foldModel = fitLogisticOdds(snapshot, model, { only: trainSlugs(fold), dropAgeMissing: true });
    for (const p of all) {
      if (!isFold(p, fold)) continue;
      lgNoAgeProbs.push(logisticOddsFor(p, snapshot.as_of, foldModel, true));
      lgNoAgeLabels.push(hasTokenLabel(p) ? 1 : 0);
    }
  }

  // ---- walk-forward: three expanding windows, oldest cohorts teach, the next-younger
  // slice is scored. The window order is age descending with a slug tie-break (the
  // same order the prototype checks use), so the windows are reproducible and their
  // composition does not depend on snapshot order. The curve scores only listed comps,
  // so its windows are smaller than the odds models'. The odds fits use the damped IRLS:
  // an undamped cloglog fit diverges on the oldest window's train set.
  const wfFracs = [0.4, 0.6, 0.8];
  const wfKnown = [...knownAge].sort((a, b) => b.age - a.age || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const wfComps = knownAgeComps
    .map((v) => v)
    .sort((a, b) => b.age - a.age || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const wfCurve: WalkForwardScore[] = [];
  const wfHz: WalkForwardScore[] = [];
  const wfLg: WalkForwardScore[] = [];
  for (let w = 0; w < wfFracs.length; w++) {
    const label = `W${w + 1}`;
    const nAll = wfKnown.length;
    const trainEnd = Math.floor(nAll * wfFracs[w]!);
    const testEnd = Math.min(nAll, trainEnd + Math.floor(nAll * 0.2));
    const wfTrainSlugs = new Set(wfKnown.slice(0, trainEnd).map((v) => v.p.slug));
    const wfTest = wfKnown.slice(trainEnd, testEnd);
    const wfTestAges = wfTest.map((v) => v.age);
    const wfCurveStart = Math.floor(wfComps.length * wfFracs[w]!);
    const wfCurveEnd = Math.min(wfComps.length, wfCurveStart + Math.floor(wfComps.length * 0.2));
    // The curve's train and test sets come from the comps ordering, not the all-protocol
    // ordering: the first N comps by age are not the comps among the first N protocols.
    const wfCurveFit = fitSizeCurve(snapshot, model, {
      only: new Set(wfComps.slice(0, wfCurveStart).map((v) => v.p.slug)),
    });
    const wfCurveTest = wfComps.slice(wfCurveStart, wfCurveEnd);
    const wfCurveScore = foldScore(curveErr(wfCurveFit, wfCurveTest.map((v) => v.p)));
    const wfHzFit = fitOdds(snapshot, model, { only: wfTrainSlugs });
    const wfHzScore = classScore(
      wfTest.map((v) => hazardCumulative(v.p, snapshot.as_of, wfHzFit, false)),
      wfTest.map((v) => (hasTokenLabel(v.p) ? 1 : 0)),
    );
    const wfLgFit = fitLogisticOdds(snapshot, model, { only: wfTrainSlugs });
    const wfLgScore = classScore(
      wfTest.map((v) => logisticOddsFor(v.p, snapshot.as_of, wfLgFit, true)),
      wfTest.map((v) => (hasTokenLabel(v.p) ? 1 : 0)),
    );
    const testAgeLo = Math.min(...wfTestAges);
    const testAgeHi = Math.max(...wfTestAges);
    wfCurve.push({
      window: label,
      train: wfCurveStart,
      test: wfCurveTest.length,
      test_age_lo_days: Math.min(...wfCurveTest.map((v) => v.age)),
      test_age_hi_days: Math.max(...wfCurveTest.map((v) => v.age)),
      miss: wfCurveScore.mult_miss,
      auc: null,
      brier: null,
    });
    wfHz.push({ window: label, train: trainEnd, test: wfTest.length, test_age_lo_days: testAgeLo, test_age_hi_days: testAgeHi, miss: null, auc: wfHzScore.auc, brier: wfHzScore.brier });
    wfLg.push({ window: label, train: trainEnd, test: wfTest.length, test_age_lo_days: testAgeLo, test_age_hi_days: testAgeHi, miss: null, auc: wfLgScore.auc, brier: wfLgScore.brier });
  }

  // ---- label sensitivity: the strict label, and the board it builds ----
  const strictOdds = fitOdds(snapshot, model, { label: strictLabel });
  const strictBoard = buildBoard(snapshot, model, curve, strictOdds);
  const prodRank = new Map(board.map((r) => [r.slug, r.rank]));
  const strictRank = new Map(strictBoard.map((r) => [r.slug, r.rank]));
  const shifts = board.map((r) => Math.abs(r.rank - strictRank.get(r.slug)!));
  const stKfoldProbs: number[] = [];
  const stKfoldLabels: number[] = [];
  for (let fold = 0; fold < HELDOUT_FOLDS; fold++) {
    const foldOdds = fitOdds(snapshot, model, { only: trainSlugs(fold), label: strictLabel });
    for (const p of all) {
      if (!isFold(p, fold)) continue;
      stKfoldProbs.push(hazardCumulative(p, snapshot.as_of, foldOdds, false));
      stKfoldLabels.push(strictLabel(p) ? 1 : 0);
    }
  }
  const top10Prod = board.slice(0, 10).map((r) => r.slug);
  const top10Strict = new Set(strictBoard.slice(0, 10).map((r) => r.slug));

  // ---- age counterfactuals on the top three board rows ----
  const ageCounterfactuals: AgeCounterfactual[] = board.slice(0, 3).map((r) => {
    const p = all.find((x) => x.slug === r.slug)!;
    const netNow = netAgeMultiplier(p, snapshot.as_of, odds, r.age_days, model);
    const net90 = netAgeMultiplier(p, snapshot.as_of, odds, 90, model);
    const net1845 = netAgeMultiplier(p, snapshot.as_of, odds, 1845, model);
    return {
      slug: r.slug,
      name: r.name,
      age_days: r.age_days,
      net_now: round4(netNow),
      net_at_90d: round4(net90),
      net_at_1845d: round4(net1845),
      old_over_young: round4(net1845 / net90),
    };
  });

  // ---- rank ranges: each board row's rank under the production model and under each
  // of the five 5-fold models (each fit without one fifth of the protocols). A stability
  // range, not a confidence interval: only the row's own fold is out-of-fold for that
  // row — the other four folds saw its label in training. Fold rows are scored with
  // unseen=true so a held-out row's own label cannot leak into its category rate.
  const bySlug = new Map(all.map((p) => [p.slug, p]));
  const rankOf = (values: { slug: string; implied: number }[]): Map<string, number> => {
    const sorted = [...values].sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    return new Map(sorted.map((v, i) => [v.slug, i + 1]));
  };
  const foldRankings = foldCurves.map((fc, fold) =>
    rankOf(
      board.map((r) => ({
        slug: r.slug,
        implied: impliedValue(bySlug.get(r.slug)!, snapshot.as_of, fc, foldOddsModels[fold]!, model, true).implied,
      })),
    ),
  );
  const rankRanges: RankRange[] = board.map((r) => {
    const ranks = [r.rank, ...foldRankings.map((m) => m.get(r.slug)!)];
    return { slug: r.slug, lo: Math.min(...ranks), hi: Math.max(...ranks) };
  });

  return {
    design: { folds: HELDOUT_FOLDS, placebo_seeds: HELDOUT_PLACEBO_SEEDS, time_split_fraction: TIME_SPLIT_FRACTION },
    size_curve: {
      kfold: foldScore(sizeKfoldErr),
      time_split: {
        ...foldScore(sizeTsErr),
        train: sizeCut,
        test: knownAgeComps.length - sizeCut,
        cutoff_age_days: knownAgeComps[sizeCut - 1]!.age,
      },
      placebo: meanFold(sizePlaceboScores),
      walk_forward: wfCurve,
    },
    hazard: {
      kfold: classScore(hzKfoldProbs, hzKfoldLabels),
      time_split: {
        ...classScore(hzTsProbs, hzTsLabels),
        train: oddsCut,
        test: oddsTest.length,
        cutoff_age_days: oddsCutoffAge,
      },
      placebo: meanScore(hzPlaceboScores),
      calibration,
      forward1y: {
        min: round4(boardFwd[0]!),
        p25: round4(fwdQ(0.25)),
        median: round4(median(boardFwd)),
        p75: round4(fwdQ(0.75)),
        max: round4(boardFwd[boardFwd.length - 1]!),
      },
      walk_forward: wfHz,
    },
    logistic: {
      kfold: classScore(lgKfoldProbs, lgKfoldLabels),
      time_split: {
        ...classScore(lgTsProbs, hzTsLabels),
        train: oddsCut,
        test: oddsTest.length,
        cutoff_age_days: oddsCutoffAge,
      },
      placebo: meanScore(lgPlaceboScores),
      age_missing_off_kfold: classScore(lgNoAgeProbs, lgNoAgeLabels),
      walk_forward: wfLg,
    },
    label_sensitivity: {
      strict_positives: strictOdds.stats.positives,
      strict_kfold: classScore(stKfoldProbs, stKfoldLabels),
      mean_abs_rank_shift: round4(shifts.reduce((s, v) => s + v, 0) / shifts.length),
      median_abs_rank_shift: round4(median(shifts)),
      max_abs_rank_shift: Math.max(...shifts),
      spearman: round4(spearman(board.map((r) => r.rank), board.map((r) => strictRank.get(r.slug)!))),
      top10_overlap: top10Prod.filter((s) => top10Strict.has(s)).length,
      top1_same: board[0]!.slug === strictBoard[0]!.slug,
    },
    age_counterfactuals: ageCounterfactuals,
    rank_ranges: rankRanges,
  };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
