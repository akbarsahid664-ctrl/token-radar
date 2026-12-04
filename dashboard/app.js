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
    var rows = [
      ['Board size', DATA.board_size + ' rows'],
      ['Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size],
      ['Top implied value', topRow ? fmtUsd(topRow.implied_value_usd) : 'n/a'],
      ['Top protocol', topRow ? topRow.name : 'n/a'],
      ['Board total implied', fmtUsd(sum)],
      ['Global multiple', fmtMult(DATA.global_multiple)],
      ['Live tokens set aside', DATA.live_size + ' (market value)'],
    ];
    rows.forEach(function (r) {
      facts.appendChild(el('div', { class: 'fact' }, [el('span', { text: r[0] }), el('span', { text: r[1] })]));
    });
    $('board-count').textContent = String(DATA.board_size);
  }

  // ---- methodology multiples table -------------------------------------------
  function renderMultiples() {
    var box = $('multiples');
    box.textContent = '';
    var shown = DATA.multiples.filter(function (m) { return !m.fallback; }).slice(0, 14);
    if (shown.length === 0) return;
    box.appendChild(el('p', { text: 'Category multiples used (median market-cap-to-TVL of listed protocols in the category):' }));
    var table = el('table');
    var head = el('tr', null, [el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Listed comps' }), el('th', { class: 'num', text: 'Multiple' })]);
    table.appendChild(el('thead', null, [head]));
    var body = el('tbody');
    shown.forEach(function (m) {
      body.appendChild(el('tr', null, [
        el('td', { text: m.category }),
        el('td', { class: 'num', text: String(m.comps) }),
        el('td', { class: 'num', text: fmtMult(m.multiple) }),
      ]));
    });
    table.appendChild(body);
    box.appendChild(table);
    box.appendChild(el('p', { text: 'Categories with fewer than 3 listed protocols use the global median, ' + fmtMult(DATA.global_multiple) + '.' }));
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
      tr.appendChild(el('td', { class: 'num', text: String(r.rank) }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(change);
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r.age_days) }));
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
    [
      ['Implied value', fmtUsd(r.implied_value_usd)],
      ['TVL', fmtUsd(r.tvl_usd)],
      ['7d change', fmtPct(r.change_7d)],
      ['Age', fmtAge(r.age_days)],
      ['Category multiple', fmtMult(r.comp_multiple) + (r.comp_count >= 3 ? ' (' + r.comp_count + ' comps)' : ' (global)')],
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
    body.appendChild(el('tr', null, [el('td', { text: 'Category multiple (' + (r.category || 'uncategorised') + (r.comp_count >= 3 ? '' : ', global median — fewer than 3 listed') + ')' }), el('td', { class: 'num', text: fmtMult(r.comp_multiple) }), el('td', { class: 'num', text: fmtUsd(r.tvl_usd * r.comp_multiple) })]));
    body.appendChild(el('tr', null, [el('td', { text: 'Growth (7d ' + fmtPct(r.change_7d) + ')' }), el('td', { class: 'num', text: fmtMult(r.growth_multiplier) }), el('td', { class: 'num', text: fmtUsd(r.tvl_usd * r.comp_multiple * r.growth_multiplier) })]));
    body.appendChild(el('tr', null, [el('td', { text: 'Maturity (' + fmtAge(r.age_days) + ' old)' }), el('td', { class: 'num', text: fmtMult(r.maturity_multiplier) }), el('td', { class: 'num', text: fmtUsd(r.tvl_usd * r.comp_multiple * r.growth_multiplier * r.maturity_multiplier) })]));
    body.appendChild(el('tr', { class: 'total' }, [el('td', { text: 'Implied value' }), el('td', { class: 'num', text: '' }), el('td', { class: 'num', text: fmtUsd(r.implied_value_usd) })]));
    table.appendChild(body);
    box.appendChild(table);
    box.appendChild(el('h3', { text: 'Farm plan — six steps' }));
    var ol = el('ol', { class: 'steps' });
    (r.farm_steps || []).forEach(function (s) {
      ol.appendChild(el('li', { text: s }));
    });
    box.appendChild(ol);
    box.appendChild(el('p', { class: 'note', text: 'This protocol records no token. That is what its record says — not proof it has none, and no promise a token is coming. Check the protocol’s own pages before you move any funds.' }));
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
  renderMultiples();
  fillSelects();
  renderLive();
  readHash();
  renderAll();
})();
