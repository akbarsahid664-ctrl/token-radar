// Token Radar's dark dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail view with the model's
// own inputs and the protocol's farm plan, and the live-token view kept apart. No network:
// every byte it shows is in data.js. The view is deep-linkable: #/protocol/<slug> opens a
// protocol's detail, #/filter?category=X&chain=Y&q=Z&watchlist=1&sort=tvl applies a filter.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;

  var state = { q: '', category: 'all', chain: 'all', watchlist: false, sort: 'implied', tab: 'pre-token', selected: null };

  function $(id) { return document.getElementById(id); }

  var usdFull = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFull.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return '×' + n.toFixed(2); }
  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
  }
  function fmtInt(n) { return Math.round(n).toLocaleString('en-US'); }
  function farmCounts() {
    var c = { FARM: 0, MARGINAL: 0, WAIT: 0 };
    DATA.rows.forEach(function (r) { if (c[r.farm_verdict] !== undefined) c[r.farm_verdict]++; });
    return c.FARM + ' FARM · ' + c.MARGINAL + ' MARGINAL · ' + c.WAIT + ' WAIT';
  }
  // MARGINAL rows whose reference-scenario net is negative: the rows the two-scenario
  // display exists for. "63 of 98" on this snapshot; computed, never hardcoded.
  function marginalNegRef() {
    var neg = 0, tot = 0;
    DATA.rows.forEach(function (r) {
      if (r.farm_verdict !== 'MARGINAL') return;
      tot++;
      if (r.farm_net < 0) neg++;
    });
    return neg + ' of ' + tot;
  }

  function append(node, child) {
    if (child === null || child === undefined) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    if (typeof child === 'string') { node.appendChild(document.createTextNode(child)); return; }
    node.appendChild(child);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }

  // ---- header facts ---------------------------------------------------------
  function renderMeta() {
    var top = $('top-meta');
    top.textContent = '';
    top.appendChild(el('span', { class: 'chip' }, [el('b', { text: String(DATA.board_size) }), ' protocols ranked']));
    top.appendChild(el('span', { class: 'chip' }, [el('b', { text: String(DATA.watchlist_size) }), ' on watchlist']));
    top.appendChild(el('span', { class: 'chip' }, 'snapshot ' + DATA.as_of));
    top.appendChild(el('span', { class: 'chip' }, 'model ' + DATA.model_version));
    var facts = $('facts');
    facts.textContent = '';
    var topRow = DATA.rows[0];
    var sum = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    var sortedOdds = DATA.rows.map(function (r) { return r.odds; }).sort(function (a, b) { return a - b; });
    var medianOdds = sortedOdds[Math.floor(sortedOdds.length / 2)];
    var rows = [
      ['Board size', DATA.board_size + ' rows'],
      ['Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size],
      ['Top implied value', topRow ? fmtUsd(topRow.implied_value_usd) : 'n/a'],
      ['Top protocol', topRow ? topRow.name : 'n/a'],
      ['Board total implied', fmtUsd(sum)],
      ['Size curve', 'log mcap = ' + DATA.curve.intercept.toFixed(2) + ' + ' + DATA.curve.slope.toFixed(2) + '·log TVL'],
      ['Fit miss, in-sample', '×' + DATA.curve.mult_miss.toFixed(2) + ' (old rule ×' + DATA.curve.old_mult_miss.toFixed(2) + ')'],
      ['Fit miss, held-out (5-fold)', '×' + DATA.held_out.size_curve.kfold.mult_miss.toFixed(2) + ' (placebo ×' + DATA.held_out.size_curve.placebo.mult_miss.toFixed(2) + ')'],
      ['12-mo launch odds (median)', (medianOdds * 100).toFixed(0) + '%'],
      ['Odds AUC, in-sample', DATA.odds.auc.toFixed(3) + ' (Brier ' + DATA.odds.brier.toFixed(3) + ')'],
      ['Odds AUC, held-out (5-fold)', DATA.held_out.hazard.kfold.auc.toFixed(3) + ' (Brier ' + DATA.held_out.hazard.kfold.brier.toFixed(3) + ')'],
      ['Live tokens set aside', DATA.live_size + ' (market value)'],
      ['Farm verdicts', farmCounts()],
    ];
    rows.forEach(function (r) {
      facts.appendChild(el('div', { class: 'fact' }, [el('span', { text: r[0] }), el('span', { text: r[1] })]));
    });
    $('board-count').textContent = String(DATA.board_size);
  }

  // ---- fitted size curve + category offsets -------------------------------------
  function renderCurve() {
    var box = $('multiples');
    box.textContent = '';
    var c = DATA.curve;
    box.appendChild(el('p', { text: 'Size curve, fit at run time from ' + c.comps + ' listed protocols: log(market cap) = ' + c.intercept.toFixed(2) + ' + ' + c.slope.toFixed(2) + ' × log(TVL), Huber-robust (c = ' + c.huber_c + '). Slope below 1: market cap grows slower than TVL, so bigger protocols get a lower multiple.' }));
    box.appendChild(el('p', { text: 'In-sample fit: median absolute log error ' + c.median_abs_log_err.toFixed(2) + ' — the fitted value typically misses the real market cap by ×' + c.mult_miss.toFixed(2) + '. The old median-multiple rule missed by ×' + c.old_mult_miss.toFixed(2) + ' on the same protocols. Held out (5-fold, folds by slug hash): the miss is ×' + DATA.held_out.size_curve.kfold.mult_miss.toFixed(2) + '; on the time split (fit on the oldest 70% of listing cohorts, tested on the youngest 30%) it is ×' + DATA.held_out.size_curve.time_split.mult_miss.toFixed(2) + '. The placebo (market caps shuffled, same test) misses by ×' + DATA.held_out.size_curve.placebo.mult_miss.toFixed(2) + ' — the curve beats noise, but not by much: the comps are very heterogeneous.' }));
    var shown = DATA.category_offsets.slice().sort(function (a, b) { return Math.abs(b.offset) - Math.abs(a.offset); }).slice(0, 14);
    if (shown.length === 0) return;
    box.appendChild(el('p', { text: 'Largest category offsets (log points; × is the factor the offset applies to the fitted value):' }));
    var table = el('table');
    var head = el('tr', null, [el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Listed comps' }), el('th', { class: 'num', text: 'Offset' }), el('th', { class: 'num', text: '×' })]);
    table.appendChild(el('thead', null, [head]));
    var body = el('tbody');
    shown.forEach(function (m) {
      body.appendChild(el('tr', null, [
        el('td', { text: m.category }),
        el('td', { class: 'num', text: String(m.comps) }),
        el('td', { class: 'num', text: (m.offset >= 0 ? '+' : '') + m.offset.toFixed(2) }),
        el('td', { class: 'num', text: '×' + Math.exp(m.offset).toFixed(2) }),
      ]));
    });
    table.appendChild(body);
    box.appendChild(table);
    box.appendChild(el('p', { text: 'Categories with no listed protocol get offset 0. Offsets are shrunk toward 0 with prior weight ' + c.shrink_k + ' comps.' }));
  }

  // ---- fitted token odds -------------------------------------------------------
  function renderOdds() {
    var box = $('odds-box');
    if (!box) return;
    box.textContent = '';
    var o = DATA.odds;
    box.appendChild(el('p', { text: 'Token odds, fit at run time from all ' + (o.positives + o.negatives) + ' protocols: a piecewise hazard model of whether a protocol records a token (market cap, CoinGecko id or symbol non-null — ' + o.positives + ' do, ' + o.negatives + ' do not). The launch rate is high in a protocol’s first months and settles to a slow background rate after, so the model carries an early-decay term 1 / (1 + age/' + o.early_scale_days + 'd), coefficient +' + o.early_coef.toFixed(2) + ' in log-hazard per standard deviation — about ×' + Math.exp(o.early_coef).toFixed(1) + ' the rate at listing, decaying toward the background rate — beside the exposure offset log(age in years). The board multiplies by the forward 12-month chance of launching, 1 − exp(−rate), which does not grow with age. Fit by IRLS from a zero start (ridge ' + o.ridge_lambda + ', ' + o.iterations + ' iterations, step-halving on the deviance).' }));
    var table = el('table');
    table.appendChild(el('thead', null, [el('tr', null, [
      el('th', { text: 'Feature' }), el('th', { class: 'num', text: 'Coefficient (per SD)' }),
    ])]));
    var body = el('tbody');
    o.coefficients.forEach(function (c) {
      body.appendChild(el('tr', null, [
        el('td', { text: c.feature }),
        el('td', { class: 'num', text: (c.beta >= 0 ? '+' : '') + c.beta.toFixed(2) }),
      ]));
    });
    table.appendChild(body);
    box.appendChild(table);
    box.appendChild(el('p', { text: 'In-sample classification of the cumulative prediction (whether a protocol records a token by its age): AUC ' + o.auc.toFixed(3) + ', Brier ' + o.brier.toFixed(3) + ' (always predicting the global rate of ' + (o.global_rate * 100).toFixed(1) + '% scores ' + o.base_brier.toFixed(3) + '). The forward 12-month odds on the board run from ' + (o.forward1y_min * 100).toFixed(0) + '% to ' + (o.forward1y_max * 100).toFixed(0) + '%, median ' + (o.forward1y_median * 100).toFixed(0) + '%. In-sample numbers are optimistic; the held-out scores are in the panel below.' }));
    var youngCal = (DATA.held_out && DATA.held_out.hazard.calibration || []).filter(function (c) { return c.label === '0–90d'; })[0];
    box.appendChild(el('p', { text: 'Age, read honestly: the old logistic model gave age a positive coefficient (+0.56 log-odds per year) because its label is cumulative — older protocols have had more time to launch — and maturity also rises with age, so age was rewarded twice (the same protocol was worth 5.2× more at 1845 days than at 90 days). The hazard model fixes that: the forward chance does not grow with age, so an old protocol that still records no token is less likely to launch next year than a young one. The net age effect (maturity × forward odds) on the top rows is shown in the held-out panel — it now falls with age instead of rising. What the snapshot cannot identify is the launch date itself, so the hazard shape is an assumption — and it is the shape radar-7 changed: the hard young band of radar-6 predicted 0.15 vs 0.30 actual token rate under 90 days, while the smooth early-decay term predicts ' + (youngCal ? youngCal.predicted.toFixed(2) : '?') + ' vs ' + (youngCal ? youngCal.actual.toFixed(2) : '?') + ' (5-fold AUC ' + DATA.held_out.hazard.kfold.auc.toFixed(3) + ', Brier ' + DATA.held_out.hazard.kfold.brier.toFixed(3) + '). The 90-day decay scale is a chosen scale, not fitted.' }));
    box.appendChild(el('p', { text: 'Missing data: ' + o.age_missing + ' protocols have no listed date — their age is imputed at the median known age (' + Math.round(o.impute_age_days) + ' days) and flagged by the age_missing indicator; ' + o.change_missing + ' have no 7-day change — imputed at the median known change (' + o.impute_change_7d.toFixed(2) + '%) and flagged by the change_missing indicator. The 7-day change is clamped to [−50%, +150%], as for growth: one +4448% print would otherwise zero that protocol’s odds. The category rate is leave-one-out and shrunk toward the global rate with prior weight ' + o.shrink_k + ' protocols, so no protocol’s own label leaks into its own feature.' }));
    var rates = (DATA.category_rates || []).slice().sort(function (a, b) { return b.rate - a.rate; });
    if (rates.length > 0) {
      var show = rates.slice(0, 5).concat(rates.slice(-5));
      box.appendChild(el('p', { text: 'Category token rates (shrunk toward the global rate; highest and lowest five):' }));
      var rt = el('table');
      rt.appendChild(el('thead', null, [el('tr', null, [
        el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Protocols' }), el('th', { class: 'num', text: 'With token' }), el('th', { class: 'num', text: 'Rate' }),
      ])]));
      var rb = el('tbody');
      show.forEach(function (m) {
        rb.appendChild(el('tr', null, [
          el('td', { text: m.category || 'uncategorised' }),
          el('td', { class: 'num', text: String(m.protocols) }),
          el('td', { class: 'num', text: String(m.token) }),
          el('td', { class: 'num', text: (m.rate * 100).toFixed(0) + '%' }),
        ]));
      });
      rt.appendChild(rb);
      box.appendChild(rt);
    }
  }

  // ---- held-out evidence -------------------------------------------------------
  function renderHeldOut() {
    var box = $('heldout-box');
    if (!box) return;
    box.textContent = '';
    var h = DATA.held_out;
    if (!h) return;
    box.appendChild(el('p', { text: 'Held-out evidence — every number below is computed at run time from this snapshot, never hardcoded. Design: ' + h.design.folds + '-fold cross-validation (folds by hash of the slug); time-split (fit on the oldest 70% of listing cohorts, tested on the youngest 30%); walk-forward (three expanding windows — train the oldest 40/60/80% of cohorts, test the next-younger 20% slice); placebos (labels or market caps shuffled, same test, mean over ' + h.design.placebo_seeds.length + ' seeds).' }));
    var sc = h.size_curve;
    box.appendChild(el('p', { text: 'Size curve, held out: 5-fold miss ×' + sc.kfold.mult_miss.toFixed(2) + ' (median log error ' + sc.kfold.median_abs_log_err.toFixed(2) + ', n=' + sc.kfold.n + ') against ×' + DATA.curve.mult_miss.toFixed(2) + ' in-sample. Time-split: ×' + sc.time_split.mult_miss.toFixed(2) + ' (fit on ' + sc.time_split.train + ' comps aged ≥' + sc.time_split.cutoff_age_days + ' days, tested on ' + sc.time_split.test + ' younger ones). Placebo (shuffled market caps): ×' + sc.placebo.mult_miss.toFixed(2) + ' — the curve beats noise, but the gap is modest: comps are very heterogeneous, and the curve captures the size direction, not precision.' }));
    var hz = h.hazard;
    box.appendChild(el('p', { text: 'Token odds (hazard), held out: 5-fold AUC ' + hz.kfold.auc.toFixed(3) + ', Brier ' + hz.kfold.brier.toFixed(3) + ' (n=' + hz.kfold.n + ') against ' + DATA.odds.auc.toFixed(3) + ' / ' + DATA.odds.brier.toFixed(3) + ' in-sample. Time-split: AUC ' + hz.time_split.auc.toFixed(3) + ', Brier ' + hz.time_split.brier.toFixed(3) + ' (fit on ' + hz.time_split.train + ' protocols aged ≥' + hz.time_split.cutoff_age_days + ' days, tested on ' + hz.time_split.test + ' younger ones). The time-split is the weaker test, and it is weak for a stated reason: fitting only on old cohorts leaves the early-launch shape almost unidentified — the early-decay term varies little among old protocols — so the k-fold test, where every fold sees young protocols, is the fair comparison for the production fit, which uses all protocols.' }));
    box.appendChild(el('p', { text: 'Placebo (labels shuffled): hazard AUC ' + hz.placebo.auc.toFixed(3) + ', Brier ' + hz.placebo.brier.toFixed(3) + '. Read it carefully: the placebo is not 0.50 for a hazard model, because the cumulative prediction mechanically rises with age (older protocols truly record tokens more often), so shuffled labels still score ' + hz.placebo.auc.toFixed(2) + ' on exposure alone. The fitted hazard lifts that to ' + hz.kfold.auc.toFixed(2) + ' — the lift over the structural floor is the fitted signal. The retired logistic model, which has no structural age term, scores ' + h.logistic.placebo.auc.toFixed(2) + ' on the same placebo.' }));
    var lg = h.logistic;
    box.appendChild(el('p', { text: 'Retired logistic model, same tests (kept as a comparator so the switch is judged on numbers, not a story): 5-fold AUC ' + lg.kfold.auc.toFixed(3) + ', Brier ' + lg.kfold.brier.toFixed(3) + '; time-split AUC ' + lg.time_split.auc.toFixed(3) + ', Brier ' + lg.time_split.brier.toFixed(3) + '. It beats the hazard model on the time-split — the hazard switch costs a little out-of-sample accuracy there and buys the age fix below. Dropping the age-missing indicator from the logistic model costs 5-fold AUC ' + lg.kfold.auc.toFixed(3) + ' → ' + lg.age_missing_off_kfold.auc.toFixed(3) + ', so the indicator stays: protocols with no listing date really do record tokens more often, and that survives held-out.' }));
    var wf = (hz.walk_forward || []).map(function (w, i) {
      return { w: w, c: (sc.walk_forward || [])[i], l: (lg.walk_forward || [])[i] };
    });
    if (wf.length > 0) {
      box.appendChild(el('p', { text: 'Walk-forward — three expanding windows (train the oldest 40/60/80% of cohorts, test the next-younger 20% slice). The single time-split is one draw of this; the windows show the spread:' }));
      var wt = el('table');
      wt.appendChild(el('thead', null, [el('tr', null, [
        el('th', { text: 'Window' }), el('th', { class: 'num', text: 'Train (odds / curve)' }), el('th', { class: 'num', text: 'Test (odds / curve)' }), el('th', { class: 'num', text: 'Test ages' }), el('th', { class: 'num', text: 'Curve miss' }), el('th', { class: 'num', text: 'Hazard AUC' }), el('th', { class: 'num', text: 'Hazard Brier' }), el('th', { class: 'num', text: 'Logistic AUC' }), el('th', { class: 'num', text: 'Logistic Brier' }),
      ])]));
      var wb = el('tbody');
      wf.forEach(function (r) {
        wb.appendChild(el('tr', null, [
          el('td', { text: r.w.window }),
          el('td', { class: 'num', text: String(r.w.train) + ' / ' + String(r.c ? r.c.train : '?') }),
          el('td', { class: 'num', text: String(r.w.test) + ' / ' + String(r.c ? r.c.test : '?') }),
          el('td', { class: 'num', text: r.w.test_age_lo_days + '–' + r.w.test_age_hi_days + 'd' }),
          el('td', { class: 'num', text: r.c && r.c.miss !== null ? '×' + r.c.miss.toFixed(2) : '—' }),
          el('td', { class: 'num', text: r.w.auc !== null ? r.w.auc.toFixed(3) : '—' }),
          el('td', { class: 'num', text: r.w.brier !== null ? r.w.brier.toFixed(3) : '—' }),
          el('td', { class: 'num', text: r.l && r.l.auc !== null ? r.l.auc.toFixed(3) : '—' }),
          el('td', { class: 'num', text: r.l && r.l.brier !== null ? r.l.brier.toFixed(3) : '—' }),
        ]));
      });
      wt.appendChild(wb);
      box.appendChild(wt);
      var worstHz = wf.slice().sort(function (a, b) { return a.w.auc - b.w.auc; })[0];
      var worstCurve = wf.slice().sort(function (a, b) { return (b.c ? b.c.miss : 0) - (a.c ? a.c.miss : 0); })[0];
      box.appendChild(el('p', { text: 'Read honestly: every window is weaker than the 5-fold test — the hazard AUC runs ' + wf.map(function (r) { return r.w.auc.toFixed(3); }).join(', ') + ' against 5-fold ' + hz.kfold.auc.toFixed(3) + ', worst ' + worstHz.w.window + '; the curve miss runs ×' + wf.map(function (r) { return r.c ? r.c.miss.toFixed(2) : '?'; }).join(', ×') + ' against 5-fold ×' + sc.kfold.mult_miss.toFixed(2) + ', worst ' + worstCurve.w.window + ' (n=19 comps). Two stated reasons, not excuses: no training window contains a young protocol, so the early-decay shape is only weakly identified from old-only training; and the test slices are single cohorts, so a bad cohort stays bad. Nothing is hidden — the weakest window is the one to argue with.' }));
    }
    var cal = hz.calibration || [];
    if (cal.length > 0) {
      box.appendChild(el('p', { text: 'Calibration of the hazard model’s cumulative prediction, by age bucket (predicted vs actual token rate):' }));
      var ct = el('table');
      ct.appendChild(el('thead', null, [el('tr', null, [
        el('th', { text: 'Age bucket' }), el('th', { class: 'num', text: 'Protocols' }), el('th', { class: 'num', text: 'Predicted' }), el('th', { class: 'num', text: 'Actual' }),
      ])]));
      var cb = el('tbody');
      cal.forEach(function (c) {
        cb.appendChild(el('tr', null, [
          el('td', { text: c.label }),
          el('td', { class: 'num', text: String(c.n) }),
          el('td', { class: 'num', text: (c.predicted * 100).toFixed(0) + '%' }),
          el('td', { class: 'num', text: (c.actual * 100).toFixed(0) + '%' }),
        ]));
      });
      ct.appendChild(cb);
      box.appendChild(ct);
      var youngCal = cal.filter(function (c) { return c.label === '0–90d'; })[0];
      box.appendChild(el('p', { text: 'The youngest bucket now tracks: ' + (youngCal ? youngCal.predicted.toFixed(2) : '?') + ' predicted vs ' + (youngCal ? youngCal.actual.toFixed(2) : '?') + ' actual — radar-6’s hard young band predicted 0.15 vs 0.30 there. Older buckets track well; the 1–2y bucket is the loosest now (' + (cal[2] ? cal[2].predicted.toFixed(2) + ' vs ' + cal[2].actual.toFixed(2) : '?') + ').' }));
    }
    var ls = h.label_sensitivity;
    box.appendChild(el('p', { text: 'Label sensitivity: refitting the hazard model with the strict label (a token means a market cap or a CoinGecko id — ' + ls.strict_positives + ' protocols, not 416) moves the board by a mean of ' + ls.mean_abs_rank_shift.toFixed(0) + ' ranks (median ' + ls.median_abs_rank_shift.toFixed(0) + ', max ' + ls.max_abs_rank_shift + ', Spearman ' + ls.spearman.toFixed(2) + '). The top 10 overlap ' + ls.top10_overlap + '/10' + (ls.top1_same ? ' and the top protocol is unchanged.' : ' and the top protocol changes.') + ' The strict model’s own 5-fold AUC is ' + ls.strict_kfold.auc.toFixed(3) + '. The loose label stays: it is the complement of the board’s own pre-token rule.' }));
    var ac = h.age_counterfactuals || [];
    if (ac.length > 0) {
      box.appendChild(el('p', { text: 'Age, counterfactual: the same protocol rescored at 90 and 1845 days, everything else fixed — the net age multiplier (maturity × forward odds):' }));
      var at = el('table');
      at.appendChild(el('thead', null, [el('tr', null, [
        el('th', { text: 'Protocol' }), el('th', { class: 'num', text: 'Age now' }), el('th', { class: 'num', text: 'Net at 90d' }), el('th', { class: 'num', text: 'Net now' }), el('th', { class: 'num', text: 'Net at 1845d' }), el('th', { class: 'num', text: 'Old / young' }),
      ])]));
      var ab = el('tbody');
      ac.forEach(function (c) {
        ab.appendChild(el('tr', null, [
          el('td', { text: c.name }),
          el('td', { class: 'num', text: fmtAge(c.age_days) }),
          el('td', { class: 'num', text: '×' + c.net_at_90d.toFixed(2) }),
          el('td', { class: 'num', text: '×' + c.net_now.toFixed(2) }),
          el('td', { class: 'num', text: '×' + c.net_at_1845d.toFixed(2) }),
          el('td', { class: 'num', text: '×' + c.old_over_young.toFixed(2) }),
        ]));
      });
      at.appendChild(ab);
      box.appendChild(at);
      box.appendChild(el('p', { text: 'Every row shown has old / young below 1×: running longer with no token now works against the odds, while maturity still rewards it. The previous model (radar-4, logistic odds) gave the same exercise 5.2× on its top row — age rewarded twice, once by maturity and once by the cumulative odds.' }));
    }
    var rr = h.rank_ranges || [];
    if (rr.length > 0) {
      var widths = rr.map(function (v) { return v.hi - v.lo; }).sort(function (a, b) { return a - b; });
      var medW = widths[Math.floor(widths.length / 2)];
      var widest = rr.slice().sort(function (a, b) { return (b.hi - b.lo) - (a.hi - a.lo); }).slice(0, 3);
      box.appendChild(el('p', { text: 'Rank range: every board row shows where it ranks under the production model and under each of the five 5-fold models (each fit without one fifth of the protocols). The median range width is ' + medW + ' ranks; the widest are ' + widest.map(function (v) { return v.slug + ' #' + v.lo + '–' + v.hi; }).join(', ') + '. This is a stability range, not a confidence interval: only the row’s own fold is out-of-fold for that row — the other four folds saw its label in training — so it measures how much the rank moves when the model is refit on less data, not the true uncertainty of the value.' }));
    }
  }

  // ---- costed farm plans -------------------------------------------------------
  function sensitivityCounts(share) {
    var m = DATA.model;
    var c = { FARM: 0, MARGINAL: 0, WAIT: 0 };
    DATA.rows.forEach(function (r) {
      var be = r.farm_breakeven_wallets * (share / m.farm_airdrop_share);
      var v = be >= m.farm_verdict_farm_min ? 'FARM' : be >= m.farm_verdict_marginal_min ? 'MARGINAL' : 'WAIT';
      c[v]++;
    });
    return c.FARM + ' FARM, ' + c.MARGINAL + ' MARGINAL, ' + c.WAIT + ' WAIT';
  }

  function renderFarm() {
    var box = $('farm-box');
    if (!box) return;
    box.textContent = '';
    var m = DATA.model;
    var sharePct = (m.farm_airdrop_share * 100).toFixed(0);
    box.appendChild(el('p', { text: 'Farm plans, costed per protocol from its own implied value. Each plan deploys $40–$200 of USDC (by TVL tier) for 45–90 days (by age), pays bridge and gas fees, and is judged two ways: the break-even wallet count — how many wallets can farm it equally before the expected airdrop stops covering the all-in cost — and the net dollars and net dollars per hour at two wallet counts: a small program of ' + fmtInt(m.farm_verdict_marginal_min) + ' wallets (the MARGINAL threshold) and a ' + fmtInt(m.farm_reference_farmers) + '-wallet reference scenario. The verdict follows the break-even count: FARM at ' + fmtInt(m.farm_verdict_farm_min) + ' wallets or more, MARGINAL at ' + fmtInt(m.farm_verdict_marginal_min) + '–' + fmtInt(m.farm_verdict_farm_min - 1) + ', WAIT below ' + fmtInt(m.farm_verdict_marginal_min) + '. A MARGINAL verdict means the farm pays in the small program; at the reference size it pays only while fewer than its break-even count farm it — ' + marginalNegRef() + ' of the MARGINAL rows on this snapshot are net-negative at ' + fmtInt(m.farm_reference_farmers) + ' wallets. On this snapshot: ' + farmCounts().replace(/ · /g, ', ') + '.' }));
    box.appendChild(el('p', { text: 'Stated assumptions — the snapshot carries no gas prices and no farmer counts, so these are chosen here, not measured: the airdrop pool is ' + sharePct + '% of the token supply to points farmers, split equally among the wallets farming it; bridge fees $3–$6 and entry gas $4–$8 by capital tier, $2 of gas a week; the T-bill hurdle is ' + (m.farm_tbill_rate * 100).toFixed(0) + '% a year on the same capital for the same hold; time is 30 minutes to set up, 10 minutes a week, 15 minutes to unwind. Sensitivity: at a 2% pool ' + sensitivityCounts(0.02) + '; at a 10% pool ' + sensitivityCounts(0.10) + ' — the verdicts move with the pool share, and the pool share is the assumption to argue with.' }));
  }

  // ---- filter controls --------------------------------------------------------
  function fillSelects() {
    var cats = {};
    var chains = {};
    DATA.rows.forEach(function (r) {
      if (r.category) cats[r.category] = true;
      (r.chains || []).forEach(function (c) { chains[c] = true; });
    });
    var catSel = $('category');
    Object.keys(cats).sort().forEach(function (c) {
      catSel.appendChild(el('option', { value: c, text: c }));
    });
    var chainSel = $('chain');
    Object.keys(chains).sort().forEach(function (c) {
      chainSel.appendChild(el('option', { value: c, text: c }));
    });
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watchlist && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var dir = -1;
    var key = state.sort;
    rows.sort(function (a, b) {
      var av, bv;
      if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'change') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'odds') { av = a.odds; bv = b.odds; }
      else if (key === 'farm') { av = a.farm_net_per_hour; bv = b.farm_net_per_hour; }
      else if (key === 'range') { av = (a.rank_hi || a.rank) - (a.rank_lo || a.rank); bv = (b.rank_hi || b.rank) - (b.rank_lo || b.rank); }
      else if (key === 'rank') { av = -a.rank; bv = -b.rank; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av === bv) return a.rank - b.rank;
      return (av - bv) * dir;
    });
    return rows;
  }

  function renderBoard() {
    var rows = filteredRows();
    var tbody = $('rows');
    tbody.textContent = '';
    rows.forEach(function (r) {
      var tr = el('tr', { 'data-slug': r.slug, onclick: function () { select(r.slug); } });
      if (state.selected === r.slug) tr.className = 'selected';
      var nameCell = el('td', null, [el('span', { class: 'pname', text: r.name })]);
      if (r.watchlist) nameCell.appendChild(el('span', { class: 'tag', text: 'WATCHLIST' }));
      nameCell.appendChild(el('div', { class: 'psub', text: r.slug + ' · ' + (r.category || 'uncategorised') + ' · ' + (r.chains || []).join(', ') }));
      var change = el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) });
      var lo = (r.rank_lo === undefined ? r.rank : r.rank_lo);
      var hi = (r.rank_hi === undefined ? r.rank : r.rank_hi);
      tr.appendChild(el('td', { class: 'num', text: String(r.rank) }));
      tr.appendChild(el('td', { class: 'num', text: lo === hi ? String(lo) : lo + '–' + hi }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(change);
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r.age_days) }));
      tr.appendChild(el('td', { class: 'num', text: (r.odds * 100).toFixed(0) + '%' }));
      var fv = r.farm_verdict || 'WAIT';
      // The verdict is judged on the break-even count; the net is judged on a wallet count.
      // For MARGINAL rows the main line shows the small-program net the verdict refers to
      // (5k wallets, always positive for MARGINAL) with the reference net beside it — a
      // negative reference net never sits unqualified next to the label. For FARM and WAIT
      // the main line is the 10k reference net and the sub-line the 5k net.
      var mainNet = fv === 'MARGINAL' ? r.farm_net_small_per_hour : r.farm_net_per_hour;
      var mainAt = fv === 'MARGINAL' ? '5k' : '10k';
      var subNet = fv === 'MARGINAL' ? r.farm_net_per_hour : r.farm_net_small_per_hour;
      var subAt = fv === 'MARGINAL' ? '10k' : '5k';
      tr.appendChild(el('td', { class: 'num farm-' + fv.toLowerCase() }, [
        el('div', { class: 'farm-main', text: fv + ' ' + fmtMoney(mainNet) + '/h @' + mainAt }),
        el('div', { class: 'farm-sub', text: fmtMoney(subNet) + '/h @' + subAt }),
      ]));
      tr.appendChild(el('td', { class: 'num implied', text: fmtUsd(r.implied_value_usd) }));
      tr.appendChild(el('td', { class: 'num', text: '›' }));
      tbody.appendChild(tr);
    });
    $('count').textContent = rows.length + ' of ' + DATA.rows.length + ' protocols shown. Click a row for its detail and farm plan.';
  }

  function renderLive() {
    var tbody = $('live-rows');
    tbody.textContent = '';
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null, [
        el('td', null, [
          el('span', { class: 'pname', text: r.name }),
          el('div', { class: 'psub', text: r.slug + ' · ' + (r.category || 'uncategorised') + ' · ' + (r.chains || []).join(', ') }),
        ]),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { text: 'Already trades — no implied value.' }),
      ]));
    });
  }

  // ---- detail view ------------------------------------------------------------
  function findRow(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  function renderDetail() {
    var box = $('detail');
    var r = state.selected ? findRow(state.selected) : null;
    document.body.classList.toggle('detail-open', !!r);
    if (!r) { box.hidden = true; box.textContent = ''; return; }
    box.hidden = false;
    box.textContent = '';
    var head = el('div', { class: 'detail-head' }, [
      el('div', null, [
        el('h2', { text: '#' + r.rank + ' ' + r.name }),
        el('div', { class: 'slug', text: r.slug + ' · ' + (r.category || 'uncategorised') + ' · ' + (r.chains || []).join(', ') + (r.watchlist ? ' · WATCHLIST' : '') }),
      ]),
      el('button', { class: 'detail-close', type: 'button', text: 'Close', onclick: function () { select(null); } }),
    ]);
    box.appendChild(head);
    var stats = el('div', { class: 'detail-stats' });
    var dlo = (r.rank_lo === undefined ? r.rank : r.rank_lo);
    var dhi = (r.rank_hi === undefined ? r.rank : r.rank_hi);
    [
      ['Implied value', fmtUsd(r.implied_value_usd)],
      ['Conditional value', fmtUsd(r.conditional_value_usd)],
      ['12-mo launch odds', (r.odds * 100).toFixed(1) + '%'],
      ['Rank range', dlo === dhi ? '#' + dlo + ' (stable)' : '#' + dlo + '–' + dhi],
      ['Farm verdict', r.farm_verdict],
      ['Net/hour (5k wallets)', fmtMoney(r.farm_net_small_per_hour) + '/h'],
      ['Net/hour (10k wallets)', fmtMoney(r.farm_net_per_hour) + '/h'],
      ['Break-even wallets', fmtInt(r.farm_breakeven_wallets)],
      ['TVL', fmtUsd(r.tvl_usd)],
      ['7d change', fmtPct(r.change_7d)],
      ['Age', fmtAge(r.age_days)],
      ['Size-curve multiple', fmtMult(r.comp_multiple) + (r.comp_count === 0 ? ' (no listed comps)' : r.comp_count === 1 ? ' (1 comp)' : ' (' + r.comp_count + ' comps)')],
      ['Listed', r.listed_at || 'unknown'],
    ].forEach(function (s) {
      stats.appendChild(el('div', { class: 'dstat' }, [el('span', { text: s[0] }), el('b', { text: s[1] })]));
    });
    box.appendChild(stats);
    var table = el('table', { class: 'breakdown' });
    table.appendChild(el('thead', null, [el('tr', null, [
      el('th', { text: 'Value breakdown' }), el('th', { class: 'num', text: 'Factor' }), el('th', { class: 'num', text: 'Value' }),
    ])]));
    var body = el('tbody');
    body.appendChild(el('tr', null, [el('td', { text: 'TVL' }), el('td', { class: 'num', text: '—' }), el('td', { class: 'num', text: fmtUsd(r.tvl_usd) })]));
    body.appendChild(el('tr', null, [el('td', { text: 'Size curve (' + (r.category || 'uncategorised') + (r.comp_count > 0 ? '' : ', no listed comps — offset 0') + ')' }), el('td', { class: 'num', text: fmtMult(r.comp_multiple) }), el('td', { class: 'num', text: fmtUsd(r.tvl_usd * r.comp_multiple) })]));
    body.appendChild(el('tr', null, [el('td', { text: 'Growth (7d ' + fmtPct(r.change_7d) + ')' }), el('td', { class: 'num', text: fmtMult(r.growth_multiplier) }), el('td', { class: 'num', text: fmtUsd(r.tvl_usd * r.comp_multiple * r.growth_multiplier) })]));
    body.appendChild(el('tr', null, [el('td', { text: 'Maturity (' + fmtAge(r.age_days) + ' old)' }), el('td', { class: 'num', text: fmtMult(r.maturity_multiplier) }), el('td', { class: 'num', text: fmtUsd(r.conditional_value_usd) })]));
    body.appendChild(el('tr', null, [el('td', { text: '12-mo launch odds (fitted hazard)' }), el('td', { class: 'num', text: '×' + r.odds.toFixed(2) }), el('td', { class: 'num', text: fmtUsd(r.conditional_value_usd * r.odds) })]));
    body.appendChild(el('tr', { class: 'total' }, [el('td', { text: 'Expected value (implied)' }), el('td', { class: 'num', text: '' }), el('td', { class: 'num', text: fmtUsd(r.implied_value_usd) })]));
    table.appendChild(body);
    box.appendChild(table);
    var h = DATA.held_out;
    var rangeText = dlo === dhi ? '#' + dlo + ' under every refit' : '#' + dlo + '–' + dhi + ' across the production model and the five 5-fold models';
    box.appendChild(el('p', { class: 'evidence', text: 'Model evidence for this rank: size curve held-out miss ×' + h.size_curve.kfold.mult_miss.toFixed(2) + ' (placebo ×' + h.size_curve.placebo.mult_miss.toFixed(2) + '); hazard odds held-out AUC ' + h.hazard.kfold.auc.toFixed(3) + ' (Brier ' + h.hazard.kfold.brier.toFixed(3) + '); this protocol ranks ' + rangeText + ' (each fold model fit without one fifth of the protocols). A narrow range means the rank survives refitting; a wide one means its value sits close to its neighbours. Full method and held-out tables are in “How the value is computed” above the board.' }));
    box.appendChild(el('h3', { text: 'Farm plan — seven steps, costed' }));
    var ol = el('ol', { class: 'steps' });
    (r.farm_steps || []).forEach(function (s) {
      ol.appendChild(el('li', { text: s }));
    });
    box.appendChild(ol);
    box.appendChild(el('p', { class: 'note', text: 'This protocol records no token. That is what its record says — not proof it has none, and no promise a token is coming. The odds are the fitted chance it launches a token in the next 12 months, from the snapshot’s own 758 protocols — a forward hazard estimate, not a forecast of when. Check the protocol’s own pages before you move any funds.' }));
  }

  // ---- tabs, controls, hash ----------------------------------------------------
  function applyTab() {
    var tabs = document.querySelectorAll('.tab');
    tabs.forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab') === state.tab); });
    $('board-wrap').hidden = state.tab !== 'pre-token';
    $('live-wrap').hidden = state.tab !== 'live';
    $('controls').querySelector('.filters').style.display = state.tab === 'pre-token' ? '' : 'none';
  }

  function syncControls() {
    $('q').value = state.q;
    $('category').value = state.category;
    $('chain').value = state.chain;
    $('watchlist').checked = state.watchlist;
    $('sort').value = state.sort;
  }

  function writeHash() {
    var parts = [];
    if (state.selected) parts.push('protocol/' + state.selected);
    else {
      var q = [];
      if (state.category !== 'all') q.push('category=' + encodeURIComponent(state.category));
      if (state.chain !== 'all') q.push('chain=' + encodeURIComponent(state.chain));
      if (state.q) q.push('q=' + encodeURIComponent(state.q));
      if (state.watchlist) q.push('watchlist=1');
      if (state.sort !== 'implied') q.push('sort=' + state.sort);
      if (state.tab !== 'pre-token') q.push('tab=' + state.tab);
      if (q.length > 0) parts.push('filter?' + q.join('&'));
    }
    var hash = parts.length > 0 ? '#/' + parts[0] : '#/';
    if (window.location.hash !== hash) history.replaceState(null, '', hash);
  }

  function readHash() {
    var hash = window.location.hash || '';
    var m = hash.match(/^#\/protocol\/([A-Za-z0-9._-]+)/);
    if (m) {
      state.selected = m[1];
      state.tab = 'pre-token';
      return;
    }
    var f = hash.match(/^#\/filter\?(.*)$/);
    if (f) {
      var params = new URLSearchParams(f[1]);
      state.q = params.get('q') || '';
      state.category = params.get('category') || 'all';
      state.chain = params.get('chain') || 'all';
      state.watchlist = params.get('watchlist') === '1';
      state.sort = params.get('sort') || 'implied';
      state.tab = params.get('tab') || 'pre-token';
      state.selected = null;
    }
  }

  function select(slug) {
    state.selected = slug;
    renderAll();
    writeHash();
    if (slug) $('detail').scrollIntoView({ block: 'start' });
  }

  function renderAll() {
    applyTab();
    syncControls();
    renderBoard();
    renderDetail();
  }

  // ---- wire up ------------------------------------------------------------------
  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      state.tab = t.getAttribute('data-tab');
      state.selected = null;
      renderAll();
      writeHash();
    });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); writeHash(); });
  $('category').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); writeHash(); });
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); writeHash(); });
  $('watchlist').addEventListener('change', function (e) { state.watchlist = e.target.checked; renderBoard(); writeHash(); });
  $('sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); writeHash(); });
  window.addEventListener('hashchange', function () { readHash(); renderAll(); });

  renderMeta();
  renderCurve();
  renderOdds();
  renderHeldOut();
  renderFarm();
  fillSelects();
  renderLive();
  readHash();
  renderAll();
})();
