// Token Launch Radar — Offline Interactive Dashboard
// Reads window.RADAR_DATA (written to ../data.js by main.ts). Zero network requests.
// Recomputes implied values in-browser with the exact peer-bayes-v2 equations from lib/model.ts
// so every displayed figure verifies against /output/board.json.
(function () {
  'use strict';

  var DATA = window.RADAR_DATA;
  if (!DATA) return;
  var ROOT = document.getElementById('app');

  var state = {
    tab: 'pre',
    tier: 'all',
    q: '',
    category: 'all',
    chain: 'all',
    sort: 'implied',
    dir: -1,
    selected: null,
    sandboxOpen: false,
    capitalOverride: null,
    params: {
      prior_weight: DATA.params.prior_weight,
      growth_weight: DATA.params.growth_weight,
      maturity_range: DATA.params.maturity_range,
      chain_bonus: DATA.params.chain_bonus,
      use_sector_comps: true
    }
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function round4(n) { return Math.round(n * 1e4) / 1e4; }
  function round2(n) { return Math.round(n * 1e2) / 1e2; }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'Unlisted';
    return days >= 365 ? (days / 365).toFixed(1) + 'y' : Math.round(days) + 'd';
  }

  function isDefaultParams() {
    var p = state.params, d = DATA.params;
    return p.use_sector_comps === true &&
      Math.abs(p.prior_weight - d.prior_weight) < 1e-6 &&
      Math.abs(p.growth_weight - d.growth_weight) < 1e-6 &&
      Math.abs(p.maturity_range - d.maturity_range) < 1e-6 &&
      Math.abs(p.chain_bonus - d.chain_bonus) < 1e-6;
  }

  // Exact browser mirror of lib/model.ts computeImpliedValue (unrounded multiplicative factors
  // ensure exact single-dollar agreement with /output/board.json at default parameters).
  function computeRowValuation(row, p) {
    var d = DATA.params;
    var cal = DATA.calibration;
    var bench = cal.categories[row.category] || null;
    var globalMed = cal.global_median;
    var sectorMult = bench ? bench.shrunk_multiple : globalMed;
    var lowMult = bench ? bench.low_multiple : round4(globalMed * 0.6);
    var highMult = bench ? bench.high_multiple : round4(globalMed * 1.7);
    var usedFallback = bench ? bench.used_global_fallback : true;

    if (!p.use_sector_comps) {
      sectorMult = globalMed;
      usedFallback = true;
    } else if (bench && !bench.used_global_fallback && bench.raw_median !== null && Math.abs(p.prior_weight - d.prior_weight) > 1e-6) {
      var n = bench.live_count;
      var k = p.prior_weight;
      var shrunk = Math.exp((n * Math.log(bench.raw_median) + k * Math.log(globalMed)) / (n + k));
      sectorMult = round4(clamp(shrunk, d.mult_floor, d.mult_cap));
      var scale = sectorMult / (bench.shrunk_multiple || sectorMult);
      lowMult = round4(clamp(bench.low_multiple * scale, 0.04, sectorMult));
      highMult = round4(clamp(bench.high_multiple * scale, sectorMult, 1.4));
    }

    var rawGrowth = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growthPct = clamp(rawGrowth, d.growth_floor, d.growth_cap);
    var growthMultRaw = 1 + (growthPct / 100) * p.growth_weight;

    var effAge = row.age_days === null || row.age_days === undefined ? d.unknown_age_days : row.age_days;
    var ageRatio = clamp(effAge, 0, d.maturity_days) / d.maturity_days;
    var maturityMultRaw = d.maturity_floor + p.maturity_range * Math.sqrt(ageRatio);

    var chainCount = Math.max(1, (row.chains || []).length);
    var chainMultRaw = 1 + p.chain_bonus * Math.min(Math.log2(chainCount), d.chain_log_cap);

    var factor = growthMultRaw * maturityMultRaw * chainMultRaw;
    var implied = Math.max(1, Math.round(row.tvl_usd * sectorMult * factor));
    var low = Math.max(1, Math.min(implied, Math.round(row.tvl_usd * lowMult * factor)));
    var high = Math.max(implied, Math.round(row.tvl_usd * highMult * factor));
    var estAirdrop = Math.max(1, Math.round(implied * d.airdrop_share));
    var yieldPer1k = row.tvl_usd > 0 ? round2((estAirdrop / row.tvl_usd) * 1000) : 0;

    return {
      implied: implied,
      low: low,
      high: high,
      estAirdrop: estAirdrop,
      yieldPer1k: yieldPer1k,
      sectorMult: sectorMult,
      usedFallback: usedFallback,
      growthMult: round4(growthMultRaw),
      maturityMult: round4(maturityMultRaw),
      chainMult: round4(chainMultRaw)
    };
  }

  function computedRows() {
    var atDefault = isDefaultParams();
    var list = DATA.rows.map(function (r) {
      if (atDefault) return Object.assign({}, r, { live_rank: r.rank });
      var v = computeRowValuation(r, state.params);
      return Object.assign({}, r, {
        implied_value_usd: v.implied,
        low_value_usd: v.low,
        high_value_usd: v.high,
        est_airdrop_usd: v.estAirdrop,
        yield_per_1k_usd: v.yieldPer1k,
        sector_multiple: v.sectorMult,
        used_global_fallback: v.usedFallback,
        growth_multiplier: v.growthMult,
        maturity_multiplier: v.maturityMult,
        chain_multiplier: v.chainMult
      });
    });
    if (!atDefault) {
      list.sort(function (a, b) {
        return b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1);
      });
      list.forEach(function (r, idx) { r.live_rank = idx + 1; });
    }
    return list;
  }

  // Uses the exact board.json farm steps from data.js and scales principal when resized in drawer.
  function scaleFarmPlan(row, capOverride) {
    var baseCap = row.capital_usd;
    var capital = capOverride || baseCap;
    var baseSec = Math.max(25, Math.round(baseCap * 0.2));
    var newSec = Math.max(25, Math.round(capital * 0.2));
    var steps = (row.farm_steps || []).map(function (st) {
      if (capital === baseCap) return st;
      var rxCap = new RegExp('\\$' + baseCap + '\\b', 'g');
      var rxSec = new RegExp('\\$' + baseSec + '\\b', 'g');
      return {
        phase: st.phase,
        action: st.action.replace(rxCap, '$' + capital).replace(rxSec, '$' + newSec),
        cost: st.cost.replace(rxCap, '$' + capital).replace(rxSec, '$' + newSec),
        time: st.time
      };
    });
    return {
      optimal: row.optimal_chain,
      gasTier: row.gas_tier,
      capital: capital,
      totalGas: row.est_gas_usd,
      holdDays: row.hold_days,
      estReward: round2((capital / 1000) * row.yield_per_1k_usd),
      steps: steps
    };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function radarLogo() {
    return el('span', { class: 'brand-mark', 'aria-hidden': 'true' });
  }

  function readHash() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var sp = new URLSearchParams(raw);
    if (sp.get('tab') === 'live' || sp.get('tab') === 'pre') state.tab = sp.get('tab');
    if (sp.get('tier')) state.tier = sp.get('tier');
    if (sp.get('q')) state.q = sp.get('q');
    if (sp.get('cat')) state.category = sp.get('cat');
    if (sp.get('chain')) state.chain = sp.get('chain');
    if (sp.get('sort')) state.sort = sp.get('sort');
    if (sp.get('p')) state.selected = sp.get('p');
  }

  function writeHash() {
    var sp = new URLSearchParams();
    if (state.tab !== 'pre') sp.set('tab', state.tab);
    if (state.tier !== 'all') sp.set('tier', state.tier);
    if (state.q) sp.set('q', state.q);
    if (state.category !== 'all') sp.set('cat', state.category);
    if (state.chain !== 'all') sp.set('chain', state.chain);
    if (state.sort !== 'implied') sp.set('sort', state.sort);
    if (state.selected) sp.set('p', state.selected);
    var next = sp.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  function filterPreRows(allRows) {
    var q = state.q.trim().toLowerCase();
    return allRows.filter(function (r) {
      if (state.tier === 'watchlist' && r.tier !== 'watchlist') return false;
      if (state.tier === 'early' && r.tier !== 'early') return false;
      if (state.tier === 'rising' && (r.change_7d === null || r.change_7d <= 0)) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, r.optimal_chain, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }

  function sortPreRows(list) {
    var k = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (k === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (k === 'mult') { av = a.sector_multiple; bv = b.sector_multiple; }
      else if (k === 'yield') { av = a.yield_per_1k_usd; bv = b.yield_per_1k_usd; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function filterLiveRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.live.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.symbol || '', r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderMasthead() {
    var ok = isDefaultParams();
    return el('header', { class: 'masthead' },
      el('div', { class: 'brand' },
        radarLogo(),
        el('span', { class: 'brand-title', text: 'Token Launch Radar' }),
        el('span', { class: 'brand-sub', text: 'Pre-Token Valuation & Farming Terminal' })
      ),
      el('div', { class: 'meta-pills' },
        el('span', { class: 'meta-pill', text: 'Snapshot ' + DATA.as_of }),
        el('span', { class: 'meta-pill', text: DATA.total_snapshot_protocols + ' DefiLlama protocols' }),
        el('span', { class: 'meta-pill', text: 'Model ' + DATA.model_version }),
        el('span', { class: 'meta-pill ok', text: ok ? 'Matches board.json' : 'Sandbox active' })
      )
    );
  }

  function renderHero(allRows) {
    var totalImp = allRows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    return el('section', { class: 'hero' },
      el('div', null,
        el('h1', { text: DATA.board_size + ' pre-token protocols ranked by peer-calibrated value' }),
        el('p', {
          class: 'hero-desc',
          text: 'Covers 100% of the $' + Math.round(DATA.floor_usd / 1e6) + 'M+ watchlist (' + DATA.watchlist_size + ' protocols) plus ' + DATA.early_size + ' clean early-stage protocols below the floor. Sector multiples derive from ' + DATA.live_benchmarked + ' live-token peers in the same snapshot via Empirical Bayes shrinkage — zero hardcoded names.'
        })
      ),
      el('div', { class: 'kpi-grid' },
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Watchlist Floor' }),
          el('div', { class: 'kpi-val jade', text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }),
          el('div', { class: 'kpi-foot', text: '100% >= $' + Math.round(DATA.floor_usd / 1e6) + 'M TVL' })
        ),
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Early Radar' }),
          el('div', { class: 'kpi-val', text: String(DATA.early_size) }),
          el('div', { class: 'kpi-foot', text: '$5M–$50M pre-token' })
        ),
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Total Implied' }),
          el('div', { class: 'kpi-val accent', text: fmtUsd(totalImp) }),
          el('div', { class: 'kpi-foot', text: 'On ' + fmtUsd(DATA.total_pre_tvl_usd) + ' TVL' })
        ),
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Live Peer Median' }),
          el('div', { class: 'kpi-val navy', text: DATA.calibration.global_median.toFixed(3) + 'x' }),
          el('div', { class: 'kpi-foot', text: DATA.live_benchmarked + ' live MCap/TVL' })
        )
      )
    );
  }

  function renderSectorStrip(allRows) {
    var byCat = {};
    allRows.forEach(function (r) {
      if (!byCat[r.category]) byCat[r.category] = { category: r.category, count: 0, implied: 0, mult: r.sector_multiple, comps: r.sector_live_comps, fb: r.used_global_fallback };
      byCat[r.category].count += 1;
      byCat[r.category].implied += r.implied_value_usd;
    });
    var top = Object.keys(byCat).map(function (k) { return byCat[k]; }).sort(function (a, b) { return b.implied - a.implied; }).slice(0, 6);
    var maxImp = top.length > 0 ? top[0].implied : 1;

    return el('section', { class: 'sector-strip', 'aria-label': 'Top sectors by implied value' },
      el('div', { class: 'sector-head' },
        el('span', { class: 'sector-title', text: 'Empirical Sector Multiples & Implied Value Concentration' }),
        el('span', { class: 'sector-note', text: 'Click any sector to filter · Shrunk toward ' + DATA.calibration.global_median.toFixed(3) + 'x global live median (min n=3 comps)' })
      ),
      el('div', { class: 'sector-cards' },
        top.map(function (s) {
          var active = state.category === s.category;
          return el('button', {
            type: 'button', class: 'sector-card', 'aria-pressed': active ? 'true' : 'false',
            onclick: function () { state.tab = 'pre'; state.category = active ? 'all' : s.category; writeHash(); render(); }
          },
            el('div', { class: 'sector-card-top' },
              el('span', { class: 'sector-name', text: s.category }),
              el('span', { class: 'sector-mult', text: s.mult.toFixed(2) + 'x' })
            ),
            el('div', { class: 'sector-bar' }, el('i', { style: 'width:' + Math.max(6, Math.round((s.implied / maxImp) * 100)) + '%' })),
            el('div', { class: 'sector-sub' },
              el('span', { text: fmtUsd(s.implied) }),
              el('span', { text: s.count + ' pre · ' + (s.fb ? 'global' : s.comps + ' live') })
            )
          );
        })
      )
    );
  }

  function renderToolbar(allRows) {
    var categories = Array.from(new Set(allRows.map(function (r) { return r.category; }))).sort();
    var chainCounts = {};
    allRows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; }); });
    var chains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a] || (a < b ? -1 : 1); });
    var risingCount = allRows.filter(function (r) { return r.change_7d !== null && r.change_7d > 0; }).length;

    var search = el('input', { type: 'search', class: 'input-search', id: 'search-input', placeholder: 'Search protocol, chain...', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });

    var catSel = el('select', { class: 'input-select', id: 'cat-select', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All sectors (' + categories.length + ')' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });

    var chainSel = el('select', { class: 'input-select', id: 'chain-select', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains (' + chains.length + ')' }),
      chains.map(function (c) { return el('option', { value: c, text: c + ' (' + chainCounts[c] + ')', selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });

    function tierBtn(id, label) {
      return el('button', { type: 'button', class: 'pill-btn', 'aria-pressed': state.tier === id ? 'true' : 'false', onclick: function () { state.tab = 'pre'; state.tier = id; writeHash(); render(); } }, label);
    }

    return el('div', { class: 'toolbar' },
      el('div', { class: 'seg-group', role: 'group', 'aria-label': 'Token universe' },
        el('button', { type: 'button', class: 'seg-btn', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-Token (' + DATA.board_size + ')', onclick: function () { state.tab = 'pre'; writeHash(); render(); } }),
        el('button', { type: 'button', class: 'seg-btn', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live Comps (' + DATA.live_benchmarked + ')', onclick: function () { state.tab = 'live'; writeHash(); render(); } })
      ),
      state.tab === 'pre' ? el('div', { class: 'tier-pills', role: 'group', 'aria-label': 'Tier filter' },
        tierBtn('all', 'All'),
        tierBtn('watchlist', 'Watchlist (' + DATA.watchlist_size + ')'),
        tierBtn('early', 'Early (' + DATA.early_size + ')'),
        tierBtn('rising', 'Rising 7d (' + risingCount + ')')
      ) : null,
      el('div', { class: 'filter-inputs' },
        search,
        catSel,
        chainSel,
        state.tab === 'pre' ? el('button', { type: 'button', class: 'sandbox-btn', 'aria-expanded': state.sandboxOpen ? 'true' : 'false', text: state.sandboxOpen ? 'Hide Sandbox' : 'Sandbox', onclick: function () { state.sandboxOpen = !state.sandboxOpen; render(); } }) : null
      )
    );
  }

  function renderSandbox() {
    if (!state.sandboxOpen || state.tab !== 'pre') return null;
    function slider(label, valText, min, max, step, val, onChange) {
      var input = el('input', { type: 'range', min: min, max: max, step: step, value: val });
      input.addEventListener('input', function () { onChange(parseFloat(input.value)); render(); });
      return el('div', { class: 'slider-box' }, el('label', null, el('span', { text: label }), el('b', { text: valText })), input);
    }
    return el('section', { class: 'sandbox', 'aria-label': 'Interactive valuation model sandbox' },
      el('div', { class: 'sandbox-head' },
        el('h2', { text: 'Live Valuation Sandbox (recomputes all ' + DATA.board_size + ' protocols)' }),
        el('div', { style: 'display:flex;gap:8px;align-items:center' },
          el('button', { type: 'button', class: 'pill-btn', 'aria-pressed': state.params.use_sector_comps ? 'true' : 'false', text: state.params.use_sector_comps ? 'Sector Comps: ON' : 'Flat Global Median', onclick: function () { state.params.use_sector_comps = !state.params.use_sector_comps; render(); } }),
          el('button', { type: 'button', class: 'btn-close', text: 'Reset to board.json', onclick: function () { state.params = { prior_weight: DATA.params.prior_weight, growth_weight: DATA.params.growth_weight, maturity_range: DATA.params.maturity_range, chain_bonus: DATA.params.chain_bonus, use_sector_comps: true }; render(); } })
        )
      ),
      el('div', { class: 'sandbox-grid' },
        slider('Bayes Prior (k)', 'k = ' + state.params.prior_weight.toFixed(0), 2, 20, 1, state.params.prior_weight, function (v) { state.params.prior_weight = v; }),
        slider('7d Growth Weight', state.params.growth_weight.toFixed(2), 0, 1.0, 0.05, state.params.growth_weight, function (v) { state.params.growth_weight = v; }),
        slider('Maturity Span', '+' + state.params.maturity_range.toFixed(2) + 'x', 0, 0.8, 0.05, state.params.maturity_range, function (v) { state.params.maturity_range = v; }),
        slider('Multi-Chain Bonus', '+' + (state.params.chain_bonus * 100).toFixed(0) + '%/2x', 0, 0.1, 0.01, state.params.chain_bonus, function (v) { state.params.chain_bonus = v; })
      ),
      el('div', { class: 'sandbox-foot' },
        el('span', { text: isDefaultParams() ? 'Default parameters active: every row matches /output/board.json to the dollar.' : 'Modified parameters active: live ranks and values reflect sandbox overrides.' }),
        el('span', { class: 'num', text: 'Global anchor: ' + DATA.calibration.global_median.toFixed(4) + 'x (' + DATA.live_benchmarked + ' live peers)' })
      )
    );
  }

  function renderFilterStatus(shown, total) {
    var chips = [];
    if (state.tier !== 'all' && state.tab === 'pre') chips.push('Tier: ' + state.tier);
    if (state.category !== 'all') chips.push('Sector: ' + state.category);
    if (state.chain !== 'all') chips.push('Chain: ' + state.chain);
    if (state.q.trim()) chips.push('Search: "' + state.q.trim() + '"');
    if (chips.length === 0) return null;
    return el('div', { class: 'filter-status' },
      el('div', { class: 'filter-chips' }, el('strong', { text: 'Filtered view (' + shown + ' of ' + total + '):' }), chips.map(function (c) { return el('span', { class: 'chip', text: c }); })),
      el('button', { type: 'button', class: 'link-reset', text: 'Clear filters', onclick: function () { state.tier = 'all'; state.category = 'all'; state.chain = 'all'; state.q = ''; writeHash(); render(); } })
    );
  }

  function sortTh(key, label, rightAlign) {
    var active = state.sort === key;
    return el('th', { scope: 'col', class: rightAlign ? 'r' : null },
      el('button', {
        type: 'button',
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
          writeHash(); render();
        }
      }, label, active ? el('span', { class: 'sort-ind', 'aria-hidden': 'true', text: state.dir < 0 ? '▼' : '▲' }) : null)
    );
  }

  function renderPreTable(allRows) {
    var sorted = sortPreRows(filterPreRows(allRows));
    var banner = renderFilterStatus(sorted.length, allRows.length);
    if (sorted.length === 0) {
      return el('div', null, banner, el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No pre-token protocol matches these filters' }),
        el('p', { text: 'Relax tier, sector, chain, or search filters to view the 178-protocol radar.' }),
        el('button', { type: 'button', class: 'btn-primary', text: 'Reset filters', onclick: function () { state.tier = 'all'; state.category = 'all'; state.chain = 'all'; state.q = ''; writeHash(); render(); } })
      )));
    }

    var maxImp = Math.max.apply(null, sorted.map(function (r) { return r.implied_value_usd; })) || 1;
    var sumTvl = sorted.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
    var sumImp = sorted.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var tbody = el('tbody');

    sorted.forEach(function (r) {
      var chainsText = r.chains && r.chains.length ? r.chains.slice(0, 2).join(' · ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') : 'Unnamed';
      var pctW = Math.max(4, Math.round((r.implied_value_usd / maxImp) * 100));
      var flowCls = r.change_7d === null ? 'na' : r.change_7d >= 0 ? 'pos' : 'neg';

      tbody.appendChild(el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDrawer(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r.slug); } }
      },
        el('td', null, el('div', { class: 'rank-cell' }, el('span', { class: 'rank-num', text: '#' + (r.live_rank || r.rank) }), el('span', { class: 'tier-tag ' + (r.tier === 'watchlist' ? 'wl' : 'er'), text: r.tier === 'watchlist' ? 'WL' : 'EARLY' }))),
        el('td', null, el('div', { class: 'proto-cell' }, el('div', { class: 'proto-name', text: r.name }), el('div', { class: 'proto-meta' }, el('span', { class: 'cat-tag', text: r.category }), el('span', { text: chainsText })))),
        el('td', { class: 'num r', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'r' }, el('span', { class: 'flow ' + flowCls, text: fmtPct(r.change_7d) })),
        el('td', { class: 'num r', text: fmtAge(r.age_days) }),
        el('td', { class: 'r' }, el('div', { class: 'mult-cell' }, el('span', { class: 'mult-val', text: r.sector_multiple.toFixed(2) + 'x' }), el('span', { class: 'mult-sub', text: r.used_global_fallback ? 'global' : r.sector_live_comps + ' comps' }))),
        el('td', null, el('div', { class: 'implied-cell' },
          el('div', { class: 'implied-top' }, el('span', { class: 'implied-main', text: fmtUsd(r.implied_value_usd) }), el('span', { class: 'implied-band', text: fmtUsd(r.low_value_usd) + '–' + fmtUsd(r.high_value_usd) })),
          el('div', { class: 'val-track', 'aria-hidden': 'true' }, el('i', { class: 'val-fill', style: 'width:' + pctW + '%' }))
        )),
        el('td', { class: 'num r', text: '$' + r.yield_per_1k_usd.toFixed(0) }),
        el('td', null, el('span', { class: 'farm-pill' }, el('b', { text: '$' + r.capital_usd }), ' · ' + r.hold_days + 'd · ' + r.optimal_chain))
      ));
    });

    return el('div', null, banner, el('div', { class: 'panel' },
      el('div', { class: 'table-head-bar' },
        el('span', { text: 'Showing ' + sorted.length + ' pre-token protocols · Select any row for valuation breakdown, live peer comps, and 6-step farm playbook' }),
        el('span', { class: 'num', text: 'Subset TVL ' + fmtUsd(sumTvl) + ' · Implied ' + fmtUsd(sumImp) })
      ),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null,
          sortTh('implied', 'Rank', false),
          sortTh('name', 'Protocol & Chains', false),
          sortTh('tvl', 'TVL', true),
          sortTh('growth', '7d TVL', true),
          sortTh('age', 'Age', true),
          sortTh('mult', 'Peer Mult', true),
          sortTh('implied', 'Implied Value (Bear–Bull)', false),
          sortTh('yield', 'Est / $1K', true),
          el('th', { scope: 'col', text: 'Farm Plan' })
        )),
        tbody
      ))
    ));
  }

  function renderLiveTable() {
    var list = filterLiveRows();
    var banner = renderFilterStatus(list.length, DATA.live.length);
    var tbody = el('tbody');
    list.forEach(function (r, idx) {
      var flowCls = r.change_7d === null ? 'na' : r.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: '#' + (idx + 1) }),
        el('td', null, el('div', { class: 'proto-cell' },
          el('div', { class: 'proto-name' }, r.name, r.symbol ? el('span', { class: 'cat-tag', text: r.symbol }) : null),
          el('div', { class: 'proto-meta' }, el('span', { class: 'cat-tag', text: r.category }), el('span', { text: (r.chains || []).slice(0, 3).join(' · ') }))
        )),
        el('td', { class: 'num r', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num r', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num r', text: r.ratio.toFixed(3) + 'x' }),
        el('td', { class: 'r' }, el('span', { class: 'flow ' + flowCls, text: fmtPct(r.change_7d) })),
        el('td', null, el('span', { class: 'live-badge', text: 'Token Live' }))
      ));
    });
    return el('div', null, banner, el('div', { class: 'panel' },
      el('div', { class: 'table-head-bar' },
        el('span', { text: 'Live-token protocols separated from the pre-token radar — their actual MCap/TVL ratios calibrate sector multiples' }),
        el('span', { class: 'num', text: list.length + ' of ' + DATA.live.length + ' live peers (global median ' + DATA.calibration.global_median.toFixed(3) + 'x)' })
      ),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'MCap #' }),
          el('th', { scope: 'col', text: 'Live Protocol' }),
          el('th', { scope: 'col', class: 'r', text: 'TVL' }),
          el('th', { scope: 'col', class: 'r', text: 'Market Cap' }),
          el('th', { scope: 'col', class: 'r', text: 'MCap / TVL' }),
          el('th', { scope: 'col', class: 'r', text: '7d TVL' }),
          el('th', { scope: 'col', text: 'Status' })
        )),
        tbody
      ))
    ));
  }

  function renderMethodology() {
    var p = DATA.params, cal = DATA.calibration;
    return el('section', { class: 'method-panel' },
      el('div', { class: 'method-head' },
        el('h2', { text: 'Valuation Formula & Empirical Peer Calibration (' + DATA.model_version + ')' }),
        el('span', { class: 'meta-pill', text: 'Deterministic · Zero hardcoded names' })
      ),
      el('div', {
        class: 'formula-box',
        text: 'implied = round( tvl_usd × sector_mult(cat) × (1 + clamp(change_7d, ' + p.growth_floor + ', ' + p.growth_cap + ')/100 × ' + p.growth_weight + ') × (' + p.maturity_floor + ' + ' + p.maturity_range + ' × sqrt(min(age_days, ' + p.maturity_days + ')/' + p.maturity_days + ')) × (1 + ' + p.chain_bonus + ' × min(log2(chains), ' + p.chain_log_cap + ')) )'
      }),
      el('p', {
        class: 'method-foot',
        text: 'sector_mult(cat) uses log-space Empirical Bayes shrinkage (k = ' + p.prior_weight + ', min n = ' + p.min_category_comps + ' comps) toward the snapshot global live median MCap/TVL of ' + cal.global_median.toFixed(4) + 'x across ' + cal.live_peer_count + ' non-CEX live-token protocols. Unlisted ages default to ' + p.unknown_age_days + ' days. Implied values and 7% community pool estimates are model outputs, not promises of a launch.'
      })
    );
  }

  var drawer = el('dialog', { class: 'drawer', id: 'protocol-drawer', 'aria-labelledby': 'drawer-title' });
  drawer.addEventListener('close', function () {
    state.selected = null;
    state.capitalOverride = null;
    writeHash();
    ROOT.querySelectorAll('tbody tr').forEach(function (tr) { tr.setAttribute('data-selected', 'false'); });
  });
  drawer.addEventListener('click', function (e) { if (e.target === drawer) drawer.close(); });

  function openDrawer(slug) {
    var row = computedRows().filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();

    var orig = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    var check = computeRowValuation(orig, state.params);
    var exactMatch = isDefaultParams() && check.implied === orig.implied_value_usd;
    var bench = DATA.calibration.categories[row.category] || null;
    var peers = (bench && bench.top_peers && bench.top_peers.length > 0) ? bench.top_peers : DATA.live.slice(0, 3);
    var plan = scaleFarmPlan(row, state.capitalOverride);

    var highDenom = Math.max(row.high_value_usd, 1);
    var lowPct = Math.min(94, Math.round((row.low_value_usd / highDenom) * 100));
    var basePct = Math.min(98, Math.max(lowPct + 2, Math.round((row.implied_value_usd / highDenom) * 100)));

    var inner = el('div', { class: 'drawer-inner' },
      el('div', { class: 'drawer-head' },
        el('div', null,
          el('div', { class: 'drawer-kicker' },
            el('span', { class: 'drawer-rank', text: 'RANK #' + (row.live_rank || row.rank) + ' OF ' + DATA.board_size }),
            el('span', { class: 'tier-tag ' + (row.tier === 'watchlist' ? 'wl' : 'er'), text: row.tier === 'watchlist' ? 'Watchlist >=$50M' : 'Early Radar' }),
            el('span', { class: 'cat-tag', text: row.category })
          ),
          el('h2', { id: 'drawer-title', text: row.name }),
          el('div', { class: 'drawer-chains', text: 'Networks (' + row.chains.length + '): ' + (row.chains.length ? row.chains.join(', ') : 'Unnamed') })
        ),
        el('button', { type: 'button', class: 'btn-close', text: 'Close', onclick: function () { drawer.close(); } })
      ),

      el('section', { class: 'card-box' },
        el('div', { class: 'card-box-head' },
          el('h3', { text: 'Implied Token Valuation' }),
          el('span', { class: 'verify-tag' + (exactMatch ? '' : ' sandbox-mod'), text: exactMatch ? 'Verified: matches board.json' : 'Sandbox live estimate' })
        ),
        el('div', { class: 'eq-grid' },
          el('div', { class: 'eq-row' }, el('span', { text: 'Snapshot TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
          el('div', { class: 'eq-row' }, el('span', { text: 'Sector MCap/TVL' }), el('b', { text: row.sector_multiple.toFixed(4) + 'x (' + (row.used_global_fallback ? 'global' : row.sector_live_comps + ' peers') + ')' })),
          el('div', { class: 'eq-row' }, el('span', { text: '7d Momentum (' + fmtPct(row.change_7d) + ')' }), el('b', { text: row.growth_multiplier.toFixed(4) + 'x' })),
          el('div', { class: 'eq-row' }, el('span', { text: 'Tokenless Age (' + fmtAge(row.age_days) + ')' }), el('b', { text: row.maturity_multiplier.toFixed(4) + 'x' })),
          el('div', { class: 'eq-row' }, el('span', { text: 'Chain Breadth (' + row.chains.length + ')' }), el('b', { text: row.chain_multiplier.toFixed(4) + 'x' })),
          el('div', { class: 'eq-row' }, el('span', { text: 'Est. 7% Drop Pool' }), el('b', { text: fmtUsd(row.est_airdrop_usd) + ' ($' + row.yield_per_1k_usd.toFixed(0) + '/$1K)' }))
        ),
        el('div', { class: 'eq-total' },
          el('span', { text: 'Model Implied Value (' + DATA.model_version + ')' }),
          el('b', { text: fmtUsd(row.implied_value_usd) })
        ),
        el('div', { class: 'band-strip' },
          el('div', { class: 'band-labels' },
            el('span', { text: 'Bear (P25): ' + fmtUsd(row.low_value_usd) }),
            el('span', { text: 'Base: ' + fmtUsd(row.implied_value_usd) }),
            el('span', { text: 'Bull (P75): ' + fmtUsd(row.high_value_usd) })
          ),
          el('div', { class: 'band-bar' },
            el('span', { class: 'band-range', style: 'left:' + lowPct + '%;right:0%' }),
            el('span', { class: 'band-dot', style: 'left:' + basePct + '%' })
          )
        )
      ),

      el('section', { class: 'card-box' },
        el('div', { class: 'card-box-head' },
          el('h3', { text: 'Live-Token Peer Anchors (' + (bench && bench.top_peers.length > 0 ? row.category : 'Global Peers') + ')' }),
          el('span', { class: 'meta-pill', text: bench && !bench.used_global_fallback ? bench.live_count + ' comps · raw med ' + bench.raw_median.toFixed(2) + 'x' : 'Global median ' + DATA.calibration.global_median.toFixed(3) + 'x' })
        ),
        el('table', { class: 'peer-table' },
          el('thead', null, el('tr', null, el('th', { text: 'Live Protocol' }), el('th', { class: 'r', text: 'TVL' }), el('th', { class: 'r', text: 'Market Cap' }), el('th', { class: 'r', text: 'MCap / TVL' }))),
          el('tbody', null, peers.map(function (peer) {
            return el('tr', null,
              el('td', { text: peer.name + (peer.symbol ? ' (' + peer.symbol + ')' : '') }),
              el('td', { class: 'num r', text: fmtUsd(peer.tvl_usd) }),
              el('td', { class: 'num r', text: fmtUsd(peer.mcap_usd) }),
              el('td', { class: 'num r', text: peer.ratio.toFixed(3) + 'x' })
            );
          }))
        )
      ),

      el('section', { class: 'card-box' },
        el('div', { class: 'card-box-head' },
          el('h3', { text: 'Concrete 6-Step Farm Playbook' }),
          el('span', { class: 'meta-pill', text: 'Optimal: ' + plan.optimal + ' (' + plan.gasTier + ')' })
        ),
        el('div', { class: 'farm-kpis' },
          el('div', { class: 'farm-kpi' }, el('span', { text: 'Capital' }), el('b', { text: '$' + plan.capital })),
          el('div', { class: 'farm-kpi' }, el('span', { text: 'Est. Gas' }), el('b', { text: '~$' + plan.totalGas.toFixed(2) })),
          el('div', { class: 'farm-kpi' }, el('span', { text: 'Hold' }), el('b', { text: plan.holdDays + ' days' })),
          el('div', { class: 'farm-kpi' }, el('span', { text: 'Est. Drop' }), el('b', { text: '~$' + plan.estReward.toFixed(0) }))
        ),
        el('div', { class: 'sizer-row' },
          el('span', { text: 'Position sizer (scales steps & est. reward):' }),
          el('div', { class: 'sizer-btns' },
            [row.capital_usd, 100, 500, 2500].filter(function (v, idx, arr) { return arr.indexOf(v) === idx; }).map(function (amt) {
              return el('button', {
                type: 'button', class: 'sizer-btn', 'aria-pressed': plan.capital === amt ? 'true' : 'false',
                text: '$' + amt + (amt === row.capital_usd ? '*' : ''),
                onclick: function () { state.capitalOverride = amt; openDrawer(slug); }
              });
            })
          )
        ),
        el('ol', { class: 'step-list' },
          plan.steps.map(function (st, idx) {
            return el('li', { class: 'step-item' },
              el('span', { class: 'step-num', text: String(idx + 1) }),
              el('div', null,
                el('div', { class: 'step-head-row' },
                  el('span', { class: 'step-phase', text: st.phase }),
                  el('div', { class: 'step-tags' },
                    el('span', { class: 'step-tag cost', text: 'Cost: ' + st.cost }),
                    el('span', { class: 'step-tag time', text: 'Time: ' + st.time })
                  )
                ),
                el('div', { class: 'step-text', text: st.action })
              )
            );
          })
        )
      )
    );

    drawer.textContent = '';
    drawer.appendChild(inner);
    if (!drawer.isConnected) ROOT.appendChild(drawer);
    if (typeof drawer.showModal === 'function') {
      if (!drawer.open) drawer.showModal();
    } else {
      drawer.setAttribute('open', '');
    }
  }

  function render() {
    var allRows = computedRows();
    var activeId = document.activeElement && document.activeElement.id === 'search-input' ? 'search-input' : null;
    var caret = activeId ? document.activeElement.selectionStart : null;

    ROOT.textContent = '';
    ROOT.appendChild(el('div', { class: 'shell' },
      renderMasthead(),
      renderHero(allRows),
      state.tab === 'pre' ? renderSectorStrip(allRows) : null,
      renderToolbar(allRows),
      renderSandbox(),
      state.tab === 'pre' ? renderPreTable(allRows) : renderLiveTable(),
      renderMethodology()
    ));
    if (!drawer.isConnected) ROOT.appendChild(drawer);
    ROOT.setAttribute('aria-busy', 'false');

    if (activeId) {
      var inp = document.getElementById('search-input');
      if (inp) { inp.focus(); if (caret !== null) inp.setSelectionRange(caret, caret); }
    }
    if (state.selected && !drawer.open) openDrawer(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drawer.open) drawer.close(); });
})();
