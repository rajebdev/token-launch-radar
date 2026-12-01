// Token Launch Radar — Interactive Offline Dashboard UI
// Calls window.RadarEngine (engine.js) on window.RADAR_DATA (../data.js). Zero network calls.
(() => {
  'use strict';
  const DATA = window.RADAR_DATA, ENG = window.RadarEngine;
  if (!DATA || !ENG) return;
  const ROOT = document.getElementById('app'), AUDIT = ENG.runIntegrityAudit(DATA);

  const state = {
    tab: 'pre', tier: 'all', verdict: 'all', q: '', category: 'all', chain: 'all',
    sort: 'implied', dir: -1, selected: null, sandboxOpen: false, capOverride: null,
    ov: { tvl_slope: DATA.model.val_beta[1], age_slope: DATA.model.val_beta[2] || 0, growth_scale: 1, use_peer_rate: true }
  };

  const isDef = () => {
    const vb = DATA.model.val_beta;
    return state.ov.use_peer_rate && Math.abs(state.ov.tvl_slope - vb[1]) < 1e-4 && Math.abs(state.ov.age_slope - (vb[2] || 0)) < 1e-4 && Math.abs(state.ov.growth_scale - 1) < 1e-4;
  };
  const usd = (n) => {
    if (n == null || !Number.isFinite(n)) return 'n/a';
    const a = Math.abs(n), sg = n < 0 ? '-' : '';
    return a >= 1e9 ? `${sg}$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${sg}$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${sg}$${(a / 1e3).toFixed(1)}K` : `${sg}$${a.toFixed(a < 10 ? 2 : 0)}`;
  };
  const pct = (n) => (n == null || !Number.isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`);
  const ageStr = (d) => (d == null ? 'Unlisted' : d >= 365 ? `${(d / 365).toFixed(1)}y` : `${Math.round(d)}d`);
  const sUsd = (n) => `${n >= 0 ? '+' : '-'}$${Math.abs(n).toFixed(Math.abs(n) < 10 ? 2 : 1)}`;

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') { if (v) n.className = v; }
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v != null) n.setAttribute(k, String(v));
    }
    const add = (c) => { if (c == null) return; if (Array.isArray(c)) c.forEach(add); else n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); };
    kids.forEach(add);
    return n;
  }
  const sp = (cls, text) => el('span', { class: cls, text });
  const dv = (cls, ...k) => el('div', { class: cls }, ...k);
  const tdR = (text, cls = 'num r') => el('td', { class: cls, text });
  const bt = (cls, text, onclick, extra) => el('button', { type: 'button', class: cls, text, onclick, ...extra });

  const HASH_KEYS = { tab: 'tab', tier: 'tier', verdict: 'verdict', q: 'q', cat: 'category', chain: 'chain', sort: 'sort', p: 'selected' };
  const readHash = () => { const p = new URLSearchParams(location.hash.slice(1)); for (const [k, f] of Object.entries(HASH_KEYS)) if (p.get(k)) state[f] = p.get(k); };
  const writeHash = () => {
    const p = new URLSearchParams(), defs = { tab: 'pre', tier: 'all', verdict: 'all', q: '', category: 'all', chain: 'all', sort: 'implied', selected: null };
    for (const [k, f] of Object.entries(HASH_KEYS)) if (state[f] && state[f] !== defs[f]) p.set(k, state[f]);
    const s = p.toString(); history.replaceState(null, '', s ? `#${s}` : location.pathname + location.search);
  };
  const clearFilters = () => { state.tier = state.verdict = state.category = state.chain = 'all'; state.q = ''; writeHash(); render(); };

  function liveRows() {
    if (isDef()) return DATA.rows;
    const list = DATA.rows.map((r) => {
      const sc = ENG.scoreProtocol(r, DATA.model, DATA.as_of, state.ov), fm = ENG.buildFarmPlaybook(r, sc);
      return { ...r, ...sc, est_net_usd: fm.est_net_usd, net_per_hour_usd: fm.net_per_hour_usd, breakeven_usd: fm.breakeven_usd, verdict: fm.verdict };
    }).sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
    list.forEach((r, i) => { r.rank = i + 1; });
    return list;
  }

  function filterRows(all) {
    const q = state.q.trim().toLowerCase();
    return all.filter((r) => (state.tier === 'all' || r.tier === state.tier) && (state.verdict === 'all' || r.verdict === state.verdict) && (state.category === 'all' || r.category === state.category) && (state.chain === 'all' || (r.chains || []).includes(state.chain)) && (!q || [r.name, r.slug, r.category, r.optimal_chain || '', ...(r.chains || [])].join(' ').toLowerCase().includes(q)));
  }

  function sortRows(list) {
    const fn = { name: (r) => r.name.toLowerCase(), tvl: (r) => r.tvl_usd, growth: (r) => r.change_7d ?? -Infinity, age: (r) => r.age_days ?? -1, vlaunch: (r) => r.v_launch_usd, rate: (r) => r.peer_rate, nethr: (r) => r.net_per_hour_usd }[state.sort] || ((r) => r.implied_value_usd);
    return list.slice().sort((a, b) => { const av = fn(a), bv = fn(b); return av < bv ? -state.dir : av > bv ? state.dir : (a.slug < b.slug ? -1 : 1); });
  }

  function renderMasthead() {
    return el('header', { class: 'masthead' },
      dv('brand', el('span', { class: 'brand-mark', 'aria-hidden': 'true' }), sp('brand-title', 'Token Launch Radar'), sp('brand-sub', 'Dual-CV Valuation & Net-$/Hr Farm Terminal')),
      dv('meta-pills', sp('meta-pill', `Snapshot ${DATA.as_of}`), sp('meta-pill', `${AUDIT.sum_lanes}/${AUDIT.total_snapshot} accounted`), sp('meta-pill', `Model ${DATA.model.version}`), sp('meta-pill ok', isDef() && AUDIT.all_pass ? 'Verified: $0 drift vs board.json' : 'Sandbox live override'))
    );
  }

  function renderHero(all) {
    const totalEv = all.reduce((s, r) => s + r.implied_value_usd, 0), farmN = all.filter((r) => r.verdict === 'FARM').length;
    const va = DATA.model.val_audit[2], oa = DATA.model.odds_audit[4];
    const kpi = (l, v, c, f) => dv('kpi', dv('kpi-label', l), dv(`kpi-val ${c}`, v), dv('kpi-foot', f));
    return el('section', { class: 'hero' },
      dv(null, el('h1', { text: `${all.length} pre-token protocols ranked by dual-CV implied value` }), el('p', { class: 'hero-desc', text: `Fitted on ${DATA.model.live_fit_n} clean live peers & ${DATA.model.clean_fit_n} clean protocols, gated by dual 5-fold CV + noise control. All ${DATA.total_snapshot} protocols accounted across 4 disjoint lanes.` })),
      dv('kpi-grid', kpi('Watchlist Floor', `${AUDIT.wl_count} / ${DATA.lanes.watchlist}`, 'jade', '100% >= $50M TVL'), kpi('Aggregate EV', usd(totalEv), 'accent', `${all.length} ranked pre-token`), kpi('Farmable Now', `${farmN} FARM`, 'jade', 'Net +$3/hr after gas'), kpi('Dual-CV Proof', `AUC ${oa.auc.toFixed(3)}`, 'navy', `Val RMSE ${((va.slug_rmse + va.hash_rmse) / 2).toFixed(2)} vs 2.18`))
    );
  }

  function renderAuditStrip() {
    const ln = DATA.lanes;
    return el('section', { class: 'audit-strip', 'aria-label': 'Runtime integrity checks' },
      dv('audit-left', sp('audit-badge', AUDIT.all_pass ? 'Integrity 5/5 Pass' : 'Audit Warning'), el('span', { class: 'audit-item' }, el('b', { text: `${AUDIT.sum_lanes}/${AUDIT.total_snapshot}` }), ` protocols (${ln.watchlist} WL · ${ln.early} Early · ${ln.excluded} Excl · ${ln.live} Live)`), sp('audit-sep', '|'), el('span', { class: 'audit-item' }, el('b', { text: `$${AUDIT.max_drift_usd}` }), ' max drift vs board.json'), sp('audit-sep', '|'), el('span', { class: 'audit-item' }, el('b', { text: AUDIT.noise_rejected ? 'Noise control rejected' : 'Noise check' }), ' on both CV splits')),
      dv('audit-right', el('button', { type: 'button', class: 'cv-btn', text: state.tab === 'audit' ? 'Back to Radar' : 'Inspect Dual-CV Audit', onclick: () => { state.tab = state.tab === 'audit' ? 'pre' : 'audit'; writeHash(); render(); } }))
    );
  }

  function renderToolbar(all) {
    const cats = [...new Set(all.map((r) => r.category))].sort(), chMap = {};
    all.forEach((r) => (r.chains || []).forEach((c) => { chMap[c] = (chMap[c] || 0) + 1; }));
    const chains = Object.keys(chMap).sort((a, b) => chMap[b] - chMap[a] || (a < b ? -1 : 1));
    const farmN = all.filter((r) => r.verdict === 'FARM').length;
    const mkSel = (lbl, cur, opts, fn) => { const s = el('select', { class: 'input-select', 'aria-label': lbl }, opts.map(([v, t]) => el('option', { value: v, text: t, selected: v === cur ? 'selected' : null }))); s.addEventListener('change', () => { fn(s.value); writeHash(); render(); }); return s; };
    const search = el('input', { type: 'search', class: 'input-search', id: 'search-input', placeholder: 'Search protocol, chain...', value: state.q, 'aria-label': 'Search' });
    search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });
    const catSel = mkSel('Sector', state.category, [['all', `All sectors (${cats.length})`], ...cats.map((c) => [c, c])], (v) => { state.category = v; });
    const chSel = mkSel('Chain', state.chain, [['all', `All chains (${chains.length})`], ...chains.map((c) => [c, `${c} (${chMap[c]})`])], (v) => { state.chain = v; });
    const tabBtn = (id, t) => bt('seg-btn', t, () => { state.tab = id; writeHash(); render(); }, { 'aria-pressed': state.tab === id });
    return dv('toolbar',
      dv('seg-group', tabBtn('pre', `Pre-Token (${DATA.rows.length})`), tabBtn('live', `Live (${DATA.lanes.live})`), tabBtn('excluded', `Excluded (${DATA.lanes.excluded})`), tabBtn('audit', 'CV Audit')),
      state.tab === 'pre' ? dv('tier-pills',
        bt('pill-btn', 'All', () => { state.tier = state.verdict = 'all'; writeHash(); render(); }, { 'aria-pressed': state.tier === 'all' && state.verdict === 'all' }),
        bt('pill-btn', `WL (${DATA.lanes.watchlist})`, () => { state.tier = state.tier === 'watchlist' ? 'all' : 'watchlist'; writeHash(); render(); }, { 'aria-pressed': state.tier === 'watchlist' }),
        bt('pill-btn', `Early (${DATA.lanes.early})`, () => { state.tier = state.tier === 'early' ? 'all' : 'early'; writeHash(); render(); }, { 'aria-pressed': state.tier === 'early' }),
        bt('pill-btn farm-pill-btn', `FARM (${farmN})`, () => { state.verdict = state.verdict === 'FARM' ? 'all' : 'FARM'; writeHash(); render(); }, { 'aria-pressed': state.verdict === 'FARM' })
      ) : null,
      state.tab !== 'audit' ? dv('filter-inputs', search, catSel, chSel, state.tab === 'pre' ? bt('sandbox-btn', state.sandboxOpen ? 'Hide Sandbox' : 'Sandbox', () => { state.sandboxOpen = !state.sandboxOpen; render(); }, { 'aria-expanded': state.sandboxOpen }) : null) : null
    );
  }

  function renderSandbox() {
    if (!state.sandboxOpen || state.tab !== 'pre') return null;
    const vb = DATA.model.val_beta;
    const sld = (lbl, txt, min, max, step, val, cb) => { const inp = el('input', { type: 'range', min, max, step, value: val }); inp.addEventListener('input', () => { cb(parseFloat(inp.value)); render(); }); return dv('slider-box', el('label', null, el('span', { text: lbl }), el('b', { text: txt })), inp); };
    return el('section', { class: 'sandbox' },
      dv('sandbox-head', el('h2', { text: 'Live Model Sandbox (recomputes rankings & farm verdicts via RadarEngine)' }), dv(null,
        bt('pill-btn', state.ov.use_peer_rate ? 'EV = V_launch × Peer Rate' : 'V_launch Only', () => { state.ov.use_peer_rate = !state.ov.use_peer_rate; render(); }, { 'aria-pressed': state.ov.use_peer_rate }),
        ' ', bt('btn-close', 'Reset to board.json', () => { state.ov = { tvl_slope: vb[1], age_slope: vb[2] || 0, growth_scale: 1, use_peer_rate: true }; render(); })
      )),
      dv('sandbox-grid',
        sld('Huber TVL Elasticity', state.ov.tvl_slope.toFixed(3), 0.15, 0.75, 0.01, state.ov.tvl_slope, (v) => { state.ov.tvl_slope = v; }),
        sld('Huber Age Slope', state.ov.age_slope.toFixed(3), -0.5, 0.2, 0.02, state.ov.age_slope, (v) => { state.ov.age_slope = v; }),
        sld('7d Growth Scale (Logit)', `${state.ov.growth_scale.toFixed(2)}x`, 0, 2.0, 0.1, state.ov.growth_scale, (v) => { state.ov.growth_scale = v; })
      )
    );
  }

  function filterBanner(shown, total) {
    const chips = [];
    if (state.tab === 'pre' && state.tier !== 'all') chips.push(`Tier: ${state.tier}`);
    if (state.tab === 'pre' && state.verdict !== 'all') chips.push(`Verdict: ${state.verdict}`);
    if (state.category !== 'all') chips.push(`Sector: ${state.category}`);
    if (state.chain !== 'all') chips.push(`Chain: ${state.chain}`);
    if (state.q.trim()) chips.push(`Search: "${state.q.trim()}"`);
    return chips.length ? dv('filter-status', dv('filter-chips', el('strong', { text: `Filtered (${shown}/${total}):` }), chips.map((c) => sp('chip', c))), bt('link-reset', 'Clear filters', clearFilters)) : null;
  }

  const sortTh = (key, lbl, r) => el('th', { scope: 'col', class: r ? 'r' : null }, el('button', { type: 'button', onclick: () => { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); render(); } }, lbl, state.sort === key ? sp('sort-ind', state.dir < 0 ? '▼' : '▲') : null));

  function renderPreTable(all) {
    const sorted = sortRows(filterRows(all)), banner = filterBanner(sorted.length, all.length);
    if (!sorted.length) return dv(null, banner, dv('panel', dv('empty', el('h2', { text: 'No protocol matches these filters' }), el('button', { type: 'button', class: 'btn-primary', text: 'Reset filters', onclick: clearFilters }))));
    const maxEv = Math.max(...sorted.map((r) => r.implied_value_usd), 1);
    const sumTvl = sorted.reduce((s, r) => s + r.tvl_usd, 0), sumEv = sorted.reduce((s, r) => s + r.implied_value_usd, 0);

    const tbody = el('tbody', null, sorted.map((r) => {
      const chTxt = r.chains.length ? `${r.chains.slice(0, 2).join(' · ')}${r.chains.length > 2 ? ` +${r.chains.length - 2}` : ''}` : 'Unnamed';
      const fCls = r.change_7d == null ? 'na' : r.change_7d >= 0 ? 'pos' : 'neg', vCls = r.verdict === 'FARM' ? 'farm' : r.verdict === 'SIZE UP' ? 'sizeup' : 'skip';
      return el('tr', { 'data-selected': state.selected === r.slug, tabindex: '0', onclick: () => openDrawer(r.slug), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r.slug); } } },
        el('td', null, dv('rank-cell', sp('rank-num', `#${r.rank}`), sp(`tier-tag ${r.tier === 'watchlist' ? 'wl' : 'er'}`, r.tier === 'watchlist' ? 'WL' : 'EARLY'))),
        el('td', null, dv('proto-cell', dv('proto-name', r.name), dv('proto-meta', sp('cat-tag', r.category), el('span', { text: chTxt })))),
        tdR(usd(r.tvl_usd)),
        el('td', { class: 'r' }, sp(`flow ${fCls}`, pct(r.change_7d))),
        tdR(ageStr(r.age_days)),
        tdR(usd(r.v_launch_usd)),
        el('td', { class: 'r' }, dv('rate-cell', sp('rate-val', `${Math.round(r.peer_rate * 100)}%`), dv('rate-track', el('i', { style: `width:${Math.round(r.peer_rate * 100)}%` })))),
        el('td', null, dv('implied-cell', dv('implied-top', sp('implied-main', usd(r.implied_value_usd)), sp('implied-band', `${usd(r.low_value_usd)}–${usd(r.high_value_usd)}`)), dv('val-track', el('i', { class: 'val-fill', style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxEv) * 100))}%` })))),
        el('td', null, dv('verdict-cell', dv('verdict-top', sp(`v-tag ${vCls}`, r.verdict), sp(`v-hr ${r.net_per_hour_usd > 0 ? 'pos' : 'neg'}`, `${sUsd(r.net_per_hour_usd)}/hr`)), dv('v-sub', `$${r.capital_usd} · ${r.hold_days}d · ${r.optimal_chain}`)))
      );
    }));

    return dv(null, banner, dv('panel',
      dv('table-head-bar', el('span', { text: `Showing ${sorted.length} pre-token protocols · Select any row for equation breakdown, peer comps & costed 6-step farm playbook` }), sp('num', `Subset TVL ${usd(sumTvl)} · Implied EV ${usd(sumEv)}`)),
      dv('table-wrap', el('table', null, el('thead', null, el('tr', null, [['implied', 'Rank', 0], ['name', 'Protocol & Chains', 0], ['tvl', 'TVL', 1], ['growth', '7d TVL', 1], ['age', 'Age', 1], ['vlaunch', 'If Launched', 1], ['rate', 'Peer Rate', 1], ['implied', 'Implied EV (P25–P75)', 0], ['nethr', 'Farm Verdict', 0]].map(([k, l, r]) => sortTh(k, l, r)))), tbody))
    ));
  }

  function renderLaneTable(kind) {
    const src = kind === 'live' ? DATA.live : DATA.excluded, q = state.q.trim().toLowerCase(), isL = kind === 'live';
    const list = src.filter((r) => (state.category === 'all' || r.category === state.category) && (state.chain === 'all' || (r.chains || []).includes(state.chain)) && (!q || [r.name, r.slug, r.symbol || '', r.category, r.reason || '', ...(r.chains || [])].join(' ').toLowerCase().includes(q)));
    const tbody = el('tbody', null, list.slice(0, 120).map((r, i) => {
      const fCls = r.change_7d == null ? 'na' : r.change_7d >= 0 ? 'pos' : 'neg';
      const pCell = el('td', null, dv('proto-cell', dv('proto-name', r.name, isL && r.symbol ? sp('cat-tag', r.symbol) : null), dv('proto-meta', sp('cat-tag', r.category), sp(null, (r.chains || []).slice(0, 2).join(' · ')))));
      return isL
        ? el('tr', null, tdR(`#${i + 1}`, 'num'), pCell, tdR(usd(r.tvl_usd)), tdR(r.mcap_usd ? usd(r.mcap_usd) : 'n/a'), tdR(r.ratio != null ? `${r.ratio.toFixed(3)}x` : 'n/a'), el('td', { class: 'r' }, sp(`flow ${fCls}`, pct(r.change_7d))), el('td', null, sp(`tier-tag ${r.clean_comp ? 'wl' : 'er'}`, r.clean_comp ? 'FIT' : 'LIVE')))
        : el('tr', null, tdR(String(i + 1), 'num'), pCell, tdR(usd(r.tvl_usd)), el('td', { class: 'r' }, sp(`flow ${fCls}`, pct(r.change_7d))), el('td', null, sp('cat-tag', r.reason)));
    }));
    const cols = isL ? ['#', 'Live Protocol', 'TVL', 'MCap', 'MCap/TVL', '7d', 'Role'] : ['#', 'Excluded Pre-Token', 'TVL', '7d', 'Exclusion Rule'];
    return dv(null, filterBanner(list.length, src.length), dv('panel',
      dv('table-head-bar', sp(null, isL ? `All ${DATA.lanes.live} live-token protocols (${DATA.model.live_fit_n} fit Huber model)` : `All ${DATA.lanes.excluded} excluded pre-token protocols`), sp('num', `${Math.min(list.length, 120)} / ${list.length}`)),
      dv('table-wrap', el('table', null, el('thead', null, el('tr', null, cols.map((c, i) => el('th', { class: (isL ? i >= 2 && i <= 5 : i === 2 || i === 3) ? 'r' : null, text: c })))), tbody))
    ));
  }

  function renderAuditTab() {
    const m = DATA.model, stTag = (s) => sp(`st-tag ${s === 'KEPT' ? 'kept' : s === 'DROPPED' ? 'dropped' : 'base'}`, s);
    const cvCard = (title, desc, hdrs, rows, cols) => el('section', { class: 'audit-card' }, el('h2', { text: title }), el('p', { text: desc }),
      el('table', { class: 'cv-table' }, el('thead', null, el('tr', null, hdrs.map((h, i) => el('th', { class: i > 0 && i < 4 ? 'r' : null, text: h })))),
        el('tbody', null, rows.map((r) => el('tr', null, el('td', { text: r.name }), tdR(r[cols[0]].toFixed(4)), tdR(r[cols[1]].toFixed(4)), tdR(r[cols[2]].toFixed(4)), el('td', null, stTag(r.status)))))));
    return dv('audit-grid',
      cvCard(`1. Launch Valuation Dual-CV (n=${m.live_fit_n} clean live peers)`, 'Huber IRLS log(MCap) regression tested blind on Slug-CV & Hash-CV. Kept only when RMSE improves on BOTH splits.', ['Candidate Model', 'Slug RMSE', 'Hash RMSE', 'Mean R²', 'Gate'], m.val_audit, ['slug_rmse', 'hash_rmse', 'r2']),
      cvCard(`2. Peer Token-Rate Dual-CV (n=${m.clean_fit_n} clean protocols)`, 'L2 Logistic model of empirical peer share trading a token (descriptive base rate, not a launch prediction). Gated on BOTH splits.', ['Candidate Term', 'Slug Brier', 'Hash Brier', 'Mean AUC', 'Gate'], m.odds_audit, ['slug_brier', 'hash_brier', 'auc'])
    );
  }

  function renderMethodology() {
    const vb = DATA.model.val_beta, ob = DATA.model.odds_beta;
    return el('section', { class: 'method-panel' },
      dv('formula-box', `log(V_launch) = ${vb[0]} + ${vb[1]}·log(TVL) + ${vb[2] || 0}·log1p(Age) | P_peer = σ(${ob[0]} + ${ob[1]}·zTVL + ${ob[2]}·zAge + ${ob[3]}·z7d + ${ob[4]}·SecLO + ${ob[5]}·log2Ch) | EV = round(V_launch × P_peer)`),
      el('p', { class: 'method-foot', text: 'Weights fitted deterministically inside dashboard/engine.js from snapshot.json. Peer Rate is a descriptive peer base rate (not a launch prediction); P25–P75 bounds are conformal CV residuals.' })
    );
  }

  const drawer = el('dialog', { class: 'drawer', id: 'protocol-drawer', 'aria-labelledby': 'drawer-title' });
  drawer.addEventListener('close', () => { state.selected = state.capOverride = null; writeHash(); ROOT.querySelectorAll('tbody tr').forEach((tr) => tr.setAttribute('data-selected', 'false')); });
  drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.close(); });

  function openDrawer(slug) {
    const row = liveRows().find((r) => r.slug === slug); if (!row) return;
    state.selected = slug; writeHash();
    const orig = DATA.rows.find((r) => r.slug === slug), sc = ENG.scoreProtocol(orig, DATA.model, DATA.as_of, isDef() ? {} : state.ov);
    const drift = Math.abs(sc.implied_value_usd - orig.implied_value_usd), fm = ENG.buildFarmPlaybook(row, sc, state.capOverride);
    let peers = DATA.live.filter((p) => p.clean_comp && p.category === row.category).slice(0, 3);
    if (!peers.length) peers = DATA.live.filter((p) => p.clean_comp).slice(0, 3);
    const hi = Math.max(row.high_value_usd, 1), loPct = Math.min(92, Math.round((row.low_value_usd / hi) * 100)), bsPct = Math.min(97, Math.max(loPct + 2, Math.round((row.implied_value_usd / hi) * 100)));
    const vCls = fm.verdict === 'FARM' ? 'farm' : fm.verdict === 'SIZE UP' ? 'sizeup' : 'skip';
    const eqR = (l, v) => dv('eq-row', el('span', { text: l }), el('b', { text: v }));
    const fk = (l, v) => dv('farm-kpi', el('span', { text: l }), el('b', { text: v }));
    const box = (h, right, ...body) => el('section', { class: 'card-box' }, dv('card-box-head', el('h3', { text: h }), right), ...body);

    drawer.textContent = '';
    drawer.appendChild(dv('drawer-inner',
      dv('drawer-head',
        dv(null, dv('drawer-kicker', sp('drawer-rank', `RANK #${row.rank} OF ${DATA.rows.length}`), sp(`tier-tag ${row.tier === 'watchlist' ? 'wl' : 'er'}`, row.tier === 'watchlist' ? 'Watchlist >=$50M' : 'Early Radar'), sp('cat-tag', row.category)), el('h2', { id: 'drawer-title', text: row.name }), dv('drawer-chains', `Networks (${row.chains.length}): ${row.chains.join(', ') || 'Unnamed'}`)),
        bt('btn-close', 'Close', () => drawer.close())
      ),
      box('Dual-CV Implied Valuation', sp('meta-pill ok', isDef() && drift === 0 ? 'Verified: $0 drift vs board.json' : 'Sandbox live estimate'),
        dv('eq-grid', eqR('Snapshot TVL', usd(row.tvl_usd)), eqR('If Launched (Huber TVL+Age)', usd(sc.v_launch_usd)), eqR('7d TVL / Tokenless Age', `${pct(row.change_7d)} · ${ageStr(row.age_days)}`), eqR('Peer Token Rate (5-term Logit)', `${(sc.peer_rate * 100).toFixed(1)}%`)),
        dv('eq-total', el('span', { text: 'Implied Value EV = V_launch × Peer Rate' }), el('b', { text: usd(sc.implied_value_usd) })),
        dv('band-strip', dv('band-labels', sp(null, `Conformal P25: ${usd(sc.low_value_usd)}`), sp(null, `EV: ${usd(sc.implied_value_usd)}`), sp(null, `Conformal P75: ${usd(sc.high_value_usd)}`)), dv('band-bar', el('span', { class: 'band-range', style: `left:${loPct}%;right:0%` }), el('span', { class: 'band-dot', style: `left:${bsPct}%` })))
      ),
      box(`Live-Token Peer Comparables (${peers[0].category === row.category ? row.category : 'Clean Snapshot Peers'})`, sp('meta-pill', `${DATA.model.live_fit_n} clean peers fit Huber model`),
        el('table', { class: 'peer-table' }, el('thead', null, el('tr', null, ['Live Peer', 'TVL', 'Market Cap', 'MCap/TVL'].map((h, i) => el('th', { class: i ? 'r' : null, text: h })))),
          el('tbody', null, peers.map((p) => el('tr', null, el('td', { text: p.symbol ? `${p.name} (${p.symbol})` : p.name }), tdR(usd(p.tvl_usd)), tdR(usd(p.mcap_usd)), tdR(`${p.ratio.toFixed(3)}x`)))))
      ),
      box('Costed Farm Verdict & 6-Step Playbook', dv('verdict-top', sp(`v-tag ${vCls}`, `${fm.verdict} ${sUsd(fm.net_per_hour_usd)}/hr`), sp('meta-pill', `${fm.optimal_chain} (${fm.gas_tier})`)),
        dv('farm-kpis', fk('Capital', `$${fm.capital_usd}`), fk('Gas + Drag', `$${fm.total_cost_usd.toFixed(2)}`), fk('Active Hrs', `${fm.active_hours}h / ${fm.hold_days}d`), fk('Est. Net', sUsd(fm.est_net_usd)), fk('Break-Even', fm.breakeven_usd ? usd(fm.breakeven_usd) : 'Diluted')),
        dv('sizer-row', sp(null, 'Resize capital (recomputes verdict, net $/hr & steps):'), dv('sizer-btns', [...new Set([fm.default_capital_usd, 500, 2500, 10000])].map((amt) => bt('sizer-btn', `$${amt}${amt === fm.default_capital_usd ? '*' : ''}`, () => { state.capOverride = amt; openDrawer(slug); }, { 'aria-pressed': fm.capital_usd === amt })))),
        el('ol', { class: 'step-list' }, fm.steps.map((st, i) => el('li', { class: 'step-item' }, sp('step-num', String(i + 1)), dv(null, dv('step-head-row', sp('step-phase', st.phase), dv('step-tags', sp('step-tag cost', `Cost: ${st.cost}`), sp('step-tag time', `Time: ${st.time}`))), dv('step-text', st.action)))))
      )
    ));
    if (!drawer.isConnected) ROOT.appendChild(drawer);
    if (typeof drawer.showModal === 'function') { if (!drawer.open) drawer.showModal(); } else drawer.setAttribute('open', '');
  }

  function render() {
    const all = liveRows(), actId = document.activeElement?.id === 'search-input' ? 'search-input' : null, pos = actId ? document.activeElement.selectionStart : null;
    ROOT.textContent = '';
    const main = state.tab === 'pre' ? renderPreTable(all) : state.tab === 'audit' ? renderAuditTab() : renderLaneTable(state.tab);
    ROOT.appendChild(dv('shell', renderMasthead(), renderHero(all), renderAuditStrip(), renderToolbar(all), renderSandbox(), main, renderMethodology()));
    if (!drawer.isConnected) ROOT.appendChild(drawer);
    ROOT.setAttribute('aria-busy', 'false');
    if (actId) { const inp = document.getElementById('search-input'); if (inp) { inp.focus(); if (pos != null) inp.setSelectionRange(pos, pos); } }
    if (state.selected && !drawer.open) openDrawer(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.open) drawer.close(); });
})();
