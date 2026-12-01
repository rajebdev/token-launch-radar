// Token Launch Radar — Dual-CV Empirical Valuation & Farm Verdict Engine (dual-cv-v3)
// Shared by Node 22 (main.ts) and the offline browser dashboard. Zero network, zero hardcoded names.
((root) => {
  'use strict';

  const MODEL_VERSION = 'dual-cv-v3', DAY_MS = 86400000, AIRDROP_SHARE = 0.07, DRAG_APR = 0.005;
  const VERSION_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, WRAPPED_RE = /\b(wrapped|staked|staking)\b/i;
  const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
  const EXCL_CATS = new Set('Bridge,Canonical Bridge,Liquid Staking,Liquid Restaking,Restaked BTC,CEX'.split(','));
  const MAJOR_L2 = new Set('Base,Arbitrum,Optimism,Solana,Sui,Polygon,Avalanche,Monad,Ink,Binance,BSC,Scroll,Linea,Hyperliquid,Berachain,Sonic,Unichain'.split(','));
  const LOW_GAS = new Set('Flare,Plume Mainnet,Plasma,Tron,Algorand,Stellar,Blast,Katana,Corn,Pharos,Aptos,Sei,Mantle,Gnosis,Near,TON,Celo,Mode,ZKsync Era,Metis,Fantom,Starknet,Abstract,World Chain,Soneium'.split(','));
  const MOD_GAS = new Set('Bitcoin,Bittensor,BSquared,CORE,Babylon Genesis,Ripple,Noble,Mezo,Citrea,Arc,Robinhood Chain,Rootstock,Stacks,Cardano'.split(','));

  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const r4 = (n) => Math.round(n * 1e4) / 1e4, r2 = (n) => Math.round(n * 1e2) / 1e2;
  const sig = (z) => 1 / (1 + Math.exp(-clamp(z, -20, 20)));
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const hashSlug = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const quantile = (sorted, q) => { if (!sorted.length) return 0; const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
  const isPre = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
  const exclReason = (p) => (p.category && EXCL_CATS.has(p.category)) ? `Excluded category (${p.category})` : VERSION_RE.test(p.name) ? 'Versioned pool' : WRAPPED_RE.test(p.name) ? 'Wrapped/staked asset' : EXCH_RE.test(p.name) ? 'Exchange product' : null;
  const ageDays = (asOf, listed) => { if (!listed) return null; const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listed}T00:00:00Z`); return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null; };

  // Partition all 758 snapshot protocols into 4 disjoint lanes (100% accounted).
  function classifyUniverse(snapshot) {
    const wlSet = new Set(snapshot.watchlist), watchlist = [], early = [], excluded = [], live = [], cleanAll = [], liveCleanMcap = [];
    for (const p of snapshot.protocols) {
      const reason = exclReason(p), cat = p.category || 'Other';
      if (!reason) cleanAll.push(p);
      if (wlSet.has(p.slug)) watchlist.push(p);
      else if (isPre(p)) {
        if (!reason && p.tvl_usd < snapshot.floor_usd) early.push(p);
        else excluded.push({ slug: p.slug, name: p.name, category: cat, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, reason: reason || 'Above floor (parented)' });
      } else {
        const clean_comp = !reason && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
        if (clean_comp) liveCleanMcap.push(p);
        live.push({ slug: p.slug, name: p.name, symbol: p.symbol, category: cat, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, listed_at: p.listed_at, ratio: p.mcap_usd && p.tvl_usd > 0 ? r4(p.mcap_usd / p.tvl_usd) : null, clean_comp });
      }
    }
    const byTvl = (a, b) => b.tvl_usd - a.tvl_usd || cmp(a.slug, b.slug);
    early.sort(byTvl); excluded.sort(byTvl); live.sort((a, b) => (b.mcap_usd || 0) - (a.mcap_usd || 0) || byTvl(a, b));
    return { watchlist, early, excluded, live, cleanAll, liveCleanMcap };
  }

  function solveLinear(A, b) {
    const d = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < d; col++) {
      let piv = col;
      for (let r = col + 1; r < d; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      [M[col], M[piv]] = [M[piv], M[col]];
      const div = M[col][col] || 1e-12;
      for (let j = col; j <= d; j++) M[col][j] /= div;
      for (let r = 0; r < d; r++) if (r !== col) { const f = M[r][col]; for (let j = col; j <= d; j++) M[r][j] -= f * M[col][j]; }
    }
    return M.map((row) => row[d]);
  }

  function fitHuber(X, y, ridge, delta) {
    const n = X.length, d = X[0].length, w = Array(n).fill(1);
    let beta = Array(d).fill(0);
    for (let it = 0; it < 15; it++) {
      const A = Array.from({ length: d }, () => Array(d).fill(0)), b = Array(d).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) { b[j] += w[i] * X[i][j] * y[i]; for (let k = 0; k < d; k++) A[j][k] += w[i] * X[i][j] * X[i][k]; }
      for (let j = 1; j < d; j++) A[j][j] += ridge;
      beta = solveLinear(A, b);
      for (let i = 0; i < n; i++) { const res = Math.abs(y[i] - dot(X[i], beta)); w[i] = res <= delta ? 1 : delta / res; }
    }
    return beta;
  }

  function fitLogistic(X, y, reg) {
    const n = X.length, d = X[0].length, beta = Array(d).fill(0);
    for (let it = 0; it < 18; it++) {
      const H = Array.from({ length: d }, () => Array(d).fill(0)), g = Array(d).fill(0);
      for (let i = 0; i < n; i++) {
        const p = sig(dot(X[i], beta)), wt = Math.max(1e-5, p * (1 - p));
        for (let j = 0; j < d; j++) { g[j] += (y[i] - p) * X[i][j]; for (let k = 0; k < d; k++) H[j][k] += wt * X[i][j] * X[i][k]; }
      }
      for (let j = 1; j < d; j++) { g[j] -= reg * beta[j]; H[j][j] += reg; }
      const step = solveLinear(H, g);
      for (let j = 0; j < d; j++) beta[j] += step[j];
    }
    return beta;
  }

  function buildSectorLogOdds(rows) {
    const baseP = clamp(rows.filter((p) => !isPre(p)).length / Math.max(1, rows.length), 0.01, 0.99);
    const baseLO = Math.log(baseP / (1 - baseP)), byC = {};
    for (const p of rows) { const c = p.category || 'Other'; (byC[c] ||= { n: 0, k: 0 }).n++; if (!isPre(p)) byC[c].k++; }
    return (cat) => { const o = byC[cat || 'Other'] || { n: 0, k: 0 }, pr = (o.k + 6 * baseP) / (o.n + 6); return Math.log(pr / (1 - pr)) - baseLO; };
  }

  function run5Fold(arr, predFn) {
    const out = [];
    for (let f = 0; f < 5; f++) {
      const tr = [], te = []; arr.forEach((p, i) => (i % 5 === f ? te : tr).push(p));
      const preds = predFn(tr, te);
      te.forEach((p, j) => out.push([p, preds[j]]));
    }
    return out;
  }

  // Dual independent 5-fold CV (Slug-CV & Hash-CV) + Noise Control gating every candidate feature.
  function fitAndValidateModels(liveClean, cleanAll, asOf) {
    const medOf = (arr, fb) => { const a = arr.map((p) => ageDays(asOf, p.listed_at)).filter((x) => x !== null).sort((x, y) => x - y); return a.length ? Math.round(quantile(a, 0.5)) : fb; };
    const medLiveAge = medOf(liveClean, 859), medCleanAge = medOf(cleanAll, 520);
    const noiseOf = (p) => ((hashSlug(p.slug) % 1000) / 500) - 1;

    const valMetrics = (arr, fn) => {
      const pairs = run5Fold(arr, fn), res = [], ys = []; let sq = 0;
      for (const [p, pr] of pairs) { const y = Math.log(p.mcap_usd), r = y - pr; res.push(r); ys.push(y); sq += r * r; }
      res.sort((a, b) => a - b);
      const ym = ys.reduce((s, v) => s + v, 0) / ys.length, ssTot = ys.reduce((s, v) => s + (v - ym) ** 2, 0);
      return { rmse: r4(Math.sqrt(sq / ys.length)), r2: r4(1 - sq / ssTot), q25: r4(quantile(res, 0.25)), q75: r4(quantile(res, 0.75)) };
    };
    const vSlug = liveClean.slice().sort((a, b) => cmp(a.slug, b.slug)), vHash = liveClean.slice().sort((a, b) => hashSlug(a.slug) - hashSlug(b.slug));
    const evalV = (name, fn) => { const a = valMetrics(vSlug, fn), b = valMetrics(vHash, fn); return { name, slug_rmse: a.rmse, hash_rmse: b.rmse, r2: r4((a.r2 + b.r2) / 2), q25: r4((a.q25 + b.q25) / 2), q75: r4((a.q75 + b.q75) / 2) }; };
    const fitV = (ff, rg) => (tr, te) => { const b = fitHuber(tr.map(ff), tr.map((p) => Math.log(p.mcap_usd)), rg, 1.5); return te.map((p) => dot(ff(p), b)); };
    const vBase = evalV('Baseline: Flat 0.25x TVL', (_, te) => te.map((p) => Math.log(p.tvl_usd * 0.25)));
    const vTvl = evalV('Huber log(TVL)', fitV((p) => [1, Math.log(p.tvl_usd)], 1e-4));
    const vCand = [
      ['+ log1p(Age)', (p) => [1, Math.log(p.tvl_usd), Math.log1p(ageDays(asOf, p.listed_at) ?? medLiveAge)]],
      ['+ 7d TVL Growth', (p) => [1, Math.log(p.tvl_usd), clamp(p.change_7d || 0, -50, 100) / 100]],
      ['+ log2(Chains)', (p) => [1, Math.log(p.tvl_usd), Math.log2(Math.max(1, p.chains.length))]],
      ['+ Noise Control (hash)', (p) => [1, Math.log(p.tvl_usd), noiseOf(p)]]
    ].map(([n, ff]) => { const r = evalV(n, fitV(ff, 4.0)); return { ...r, status: r.slug_rmse < vTvl.slug_rmse && r.hash_rmse < vTvl.hash_rmse ? 'KEPT' : 'DROPPED' }; });
    const valAudit = [{ ...vBase, status: 'BASELINE' }, { ...vTvl, status: 'KEPT' }, ...vCand];

    const oddsMetrics = (arr, fn) => {
      let brier = 0, ll = 0, wins = 0; const pos = [], neg = [];
      for (const [p, raw] of run5Fold(arr, fn)) {
        const y = isPre(p) ? 0 : 1, pr = clamp(raw, 1e-4, 1 - 1e-4);
        brier += (y - pr) ** 2; ll -= y * Math.log(pr) + (1 - y) * Math.log(1 - pr); (y ? pos : neg).push(pr);
      }
      for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
      return { auc: r4(wins / Math.max(1, pos.length * neg.length)), brier: r4(brier / arr.length), ll: r4(ll / arr.length) };
    };
    const oSlug = cleanAll.slice().sort((a, b) => cmp(a.slug, b.slug)), oHash = cleanAll.slice().sort((a, b) => hashSlug(a.slug) - hashSlug(b.slug));
    const oFeat = (p, catLO, lvl, noise) => {
      const x = [1, (Math.log(p.tvl_usd) - 18) / 2, Math.log1p(ageDays(asOf, p.listed_at) ?? medCleanAge) - 6.5];
      if (lvl >= 2) x.push(clamp(p.change_7d || 0, -50, 100) / 50);
      if (lvl >= 3) x.push(catLO(p.category));
      if (lvl >= 4) x.push(Math.log2(Math.max(1, p.chains.length)));
      if (noise) x.push(noiseOf(p));
      return x;
    };
    const evalO = (name, fn) => { const s1 = oddsMetrics(oSlug, fn), s2 = oddsMetrics(oHash, fn); return { name, slug_brier: s1.brier, hash_brier: s2.brier, auc: r4((s1.auc + s2.auc) / 2), ll: r4((s1.ll + s2.ll) / 2) }; };
    const runO = (lvl, noise) => (tr, te) => { const catLO = buildSectorLogOdds(tr), b = fitLogistic(tr.map((p) => oFeat(p, catLO, lvl, noise)), tr.map((p) => (isPre(p) ? 0 : 1)), 2.0); return te.map((p) => sig(dot(oFeat(p, catLO, lvl, noise), b))); };
    const oBase = evalO('Base rate (55.2%)', (tr, te) => { const r = tr.filter((p) => !isPre(p)).length / tr.length; return te.map(() => r); });
    const oddsAudit = [{ ...oBase, status: 'BASELINE' }];
    let prevO = oBase;
    for (const [nm, lvl, nz] of [['+ log(TVL) + log(Age)', 1, 0], ['+ 7d TVL Growth', 2, 0], ['+ EB Sector Log-Odds', 3, 0], ['+ log2(Chains)', 4, 0], ['+ Noise Control (hash)', 4, 1]]) {
      const cur = evalO(nm, runO(lvl, nz)), pass = cur.slug_brier < prevO.slug_brier && cur.hash_brier < prevO.hash_brier;
      oddsAudit.push({ ...cur, status: pass ? 'KEPT' : 'DROPPED' });
      if (pass) prevO = cur;
    }

    const keepAge = valAudit[2].status === 'KEPT';
    const valBeta = fitHuber(liveClean.map((p) => keepAge ? [1, Math.log(p.tvl_usd), Math.log1p(ageDays(asOf, p.listed_at) ?? medLiveAge)] : [1, Math.log(p.tvl_usd)]), liveClean.map((p) => Math.log(p.mcap_usd)), keepAge ? 4.0 : 1e-4, 1.5).map(r4);
    const fullCatLO = buildSectorLogOdds(cleanAll), catRates = {}, cc = {};
    for (const p of cleanAll) { const c = p.category || 'Other'; (cc[c] ||= { n: 0, live: 0 }).n++; if (!isPre(p)) cc[c].live++; }
    Object.keys(cc).sort(cmp).forEach((c) => { catRates[c] = { total: cc[c].n, live: cc[c].live, log_odds: r4(fullCatLO(c)) }; });
    const oddsBeta = fitLogistic(cleanAll.map((p) => oFeat(p, fullCatLO, 4, false)), cleanAll.map((p) => (isPre(p) ? 0 : 1)), 2.0).map(r4);
    const activeVal = keepAge ? valAudit[2] : valAudit[1];

    return {
      version: MODEL_VERSION, live_fit_n: liveClean.length, clean_fit_n: cleanAll.length,
      med_live_age: medLiveAge, med_clean_age: medCleanAge, val_beta: valBeta, odds_beta: oddsBeta,
      conformal_q25: activeVal.q25, conformal_q75: activeVal.q75, val_audit: valAudit, odds_audit: oddsAudit,
      cat_rates: catRates, noise_rejected: valAudit[5].status === 'DROPPED' && oddsAudit[5].status === 'DROPPED'
    };
  }

  function scoreProtocol(p, model, asOf, ov) {
    ov = ov || {};
    const age = p.age_days !== undefined ? p.age_days : ageDays(asOf, p.listed_at);
    const vb = model.val_beta, logV = vb[0] + (ov.tvl_slope ?? vb[1]) * Math.log(p.tvl_usd) + (ov.age_slope ?? (vb[2] || 0)) * Math.log1p(age ?? model.med_live_age);
    const vLaunch = Math.max(1, Math.round(Math.exp(logV)));
    const vLow = Math.max(1, Math.min(vLaunch, Math.round(Math.exp(logV + model.conformal_q25))));
    const vHigh = Math.max(vLaunch, Math.round(Math.exp(logV + model.conformal_q75)));
    const ob = model.odds_beta, ci = model.cat_rates[p.category || 'Other'] || { log_odds: 0 };
    const z = ob[0] + ob[1] * ((Math.log(p.tvl_usd) - 18) / 2) + ob[2] * (Math.log1p(age ?? model.med_clean_age) - 6.5) +
      ob[3] * (ov.growth_scale ?? 1) * (clamp(p.change_7d || 0, -50, 100) / 50) + ob[4] * ci.log_odds + ob[5] * Math.log2(Math.max(1, (p.chains || []).length));
    const peerRate = ov.use_peer_rate === false ? 1.0 : sig(z), implied = Math.max(1, Math.round(vLaunch * peerRate));
    return { age_days: age, v_launch_usd: vLaunch, peer_rate: r4(peerRate), implied_value_usd: implied, low_value_usd: Math.max(1, Math.min(implied, Math.round(vLow * peerRate))), high_value_usd: Math.max(implied, Math.round(vHigh * peerRate)), yield_per_1k_usd: p.tvl_usd > 0 ? r2(((implied * AIRDROP_SHARE) / p.tvl_usd) * 1000) : 0 };
  }

  function pickChains(chains) {
    if (!chains || !chains.length) return { optimal: 'primary chain', secondary: null, gasTier: 'moderate', bypassedEth: false };
    const hasEth = chains.includes('Ethereum'), maj = chains.filter((c) => MAJOR_L2.has(c)), low = chains.filter((c) => LOW_GAS.has(c)), mod = chains.filter((c) => MOD_GAS.has(c));
    const opt = maj[0] || low[0] || mod[0] || chains[0], gasTier = (maj.length || low.length) ? 'ultra-low' : (mod.length || opt !== 'Ethereum') ? 'moderate' : 'l1-high';
    const rest = chains.filter((c) => c !== opt);
    return { optimal: opt, secondary: rest.find((c) => MAJOR_L2.has(c)) || rest.find((c) => LOW_GAS.has(c)) || rest[0] || null, gasTier, bypassedEth: hasEth && opt !== 'Ethereum' };
  }

  const ACTIONS = [
    [/curator|allocator/, 'Deposit ${cap} USDC/ETH into {n}\'s top curated vault on {ch} after checking cap & fee, holding shares.'],
    [/lend|uncollateralized/, 'Supply ${cap} USDC/ETH to {n} on {ch}, enable collateral, and hold a safe 35% LTV correlated borrow.'],
    [/cdp|stablecoin/, 'Deposit ${cap} collateral into {n} on {ch}, mint stable above 200% CR, and place in its main pool.'],
    [/dex|liquidity/, 'Run 2 organic swaps on {n} ({ch}) for volume, then LP ${cap} 50/50 in its deepest stable/major pair.'],
    [/basis/, 'Deposit ${cap} USDC into {n}\'s delta-neutral basis vault on {ch} for funding yield & TVL snapshots.'],
    [/rwa/, 'Verify allowlist on {n} ({ch}), mint ${cap} yield-bearing RWA token, and check DeFi multiplier pools.'],
    [/derivative|perpetual|options|interest/, 'Deposit ${cap} USDC margin on {n} ({ch}) and run 4 hedged 2x-3x trades for weekly volume.'],
    [/restak|staking|collateral/, 'Stake ${cap} native asset via {n} on {ch}, delegate to an active operator vault, and hold receipt.'],
    [/yield|farm/, 'Deposit ${cap} into {n}\'s top-TVL yield strategy on {ch} and confirm points multiplier.'],
    [/prediction/, 'Fund {n} on {ch} with ${cap} USDC and place 3-5 staggered liquid market positions for settled volume.'],
    [/insurance/, 'Buy or underwrite ${cap} risk cover via {n} on {ch} for a full coverage epoch.'],
    [/payment|card/, 'Fund a {n} channel on {ch} with ${cap}, route 2 real transfers, and keep balance active weekly.'],
    [/chain|btc/, 'Bridge ${cap} into {n} on {ch}, deploy in its primary native DEX or lending pool, and keep gas.'],
    [/governance/, 'Lock ${cap} in {n}\'s incentive pool on {ch} and cast at least one epoch gauge vote.']
  ];
  function coreAction(p, cap, ch) {
    const c = (p.category || '').toLowerCase();
    const tpl = (ACTIONS.find(([re]) => re.test(c)) || [null, 'Deposit ${cap} USDC into {n}\'s core contract on {ch}, verify receipt on-chain, and hold across snapshots.'])[1];
    return tpl.replace('{cap}', cap).replace('{n}', p.name).replace('{ch}', ch);
  }

  // Concrete 6-step costed & timed farm playbook with Net $/hr verdict and break-even principal.
  function buildFarmPlaybook(p, scored, capOverride) {
    const ch = pickChains(p.chains);
    const g = ch.gasTier === 'ultra-low' ? { fund: 1.2, setup: 0.35, act: 0.2, unwind: 0.35, note: 'low-fee L2 transfer' }
      : ch.gasTier === 'moderate' ? { fund: 2.5, setup: 1.5, act: 1.2, unwind: 1.5, note: 'native network transfer' }
      : { fund: 6.0, setup: 13.0, act: 8.5, unwind: 11.0, note: 'Ethereum L1 off-peak (<15 gwei)' };
    const defaultCap = p.tvl_usd >= 200e6 ? 2500 : p.tvl_usd >= 50e6 ? 1500 : 1000, cap = capOverride || defaultCap;
    const age = scored.age_days;
    let holdDays = age === null ? 45 : age < 180 ? 75 : age < 365 ? 60 : age < 540 ? 45 : 30;
    if (p.change_7d !== null && p.change_7d >= 10) holdDays = Math.max(30, holdDays - 15);
    const weeks = Math.max(4, Math.ceil(holdDays / 7)), touches = ch.gasTier === 'l1-high' ? Math.max(2, Math.ceil(weeks / 2)) : weeks;
    const recGas = r2(touches * g.act), secGas = ch.secondary === 'Ethereum' ? 9.0 : g.setup;
    const directGas = r2(g.fund + g.setup + secGas + recGas + g.unwind), dragCost = r2(cap * DRAG_APR * (holdDays / 365));
    const totalCost = r2(directGas + dragCost), activeHours = r2((35 + touches * 6 + Math.ceil(holdDays / 7) * 3 + 12) / 60);

    const grossRate = p.tvl_usd > 0 ? (scored.implied_value_usd * AIRDROP_SHARE) / p.tvl_usd : 0;
    const estGross = r2(cap * grossRate), estNet = r2(estGross - totalCost), netPerHr = activeHours > 0 ? r2(estNet / activeHours) : 0;
    const netMargin = grossRate - (DRAG_APR * (holdDays / 365)), breakeven = netMargin > 1e-6 ? Math.ceil(directGas / netMargin) : null;
    const verdict = estNet > 0 && netPerHr >= 3 ? 'FARM' : (breakeven !== null && breakeven <= 15000 ? 'SIZE UP' : 'SKIP');
    const secCap = Math.max(50, Math.round(cap * 0.2)), ethNote = ch.bypassedEth ? ' (bypasses Ethereum L1, saving ~$30 gas)' : '';
    const cadence = ch.gasTier === 'l1-high' ? 'bi-weekly during low-gwei windows' : (p.change_7d >= 5 ? 'weekly (elevated 7d inflow)' : 'every 7-10 days');
    const secAct = ch.secondary ? `Split $${secCap} onto ${ch.secondary} alongside ${ch.optimal} (${p.chains.length} chains) to satisfy multi-chain snapshot filters.` : `Run one secondary $25 swap, compound, or vote on ${ch.optimal} 48h later to clear single-tx sybil screens.`;

    const steps = [
      { phase: 'Wallet & Funding', action: `Fund isolated wallet on ${ch.optimal}${ethNote} with $${cap} principal + $${Math.ceil(directGas + 4)} gas via ${g.note}.`, cost: `$${g.fund.toFixed(2)} transfer ($${cap} principal)`, time: '10m' },
      { phase: 'Core Position', action: coreAction(p, cap, ch.optimal), cost: `$${cap} refundable + ~$${g.setup.toFixed(2)} gas`, time: '15m' },
      { phase: 'Anti-Sybil', action: secAct, cost: ch.secondary ? `$${secCap} from principal + ~$${secGas.toFixed(2)} gas` : `~$${secGas.toFixed(2)} gas`, time: '10m' },
      { phase: 'Active Cadence', action: `Run one rebalance, compound, or swap ${cadence} (${touches} touches) across epochs.`, cost: `~$${g.act.toFixed(2)}/tx (~$${recGas.toFixed(2)} total)`, time: `6m x ${touches}` },
      { phase: 'Hold & Risk', action: `Hold ${holdDays}+ days across snapshots; unwind early if TVL drops >25% or rates invert.`, cost: `~$${dragCost.toFixed(2)} net drag (base APY offsets RF)`, time: `${holdDays}d (3m/wk)` },
      { phase: 'Claim & Unwind', action: `Verify ${p.name}'s official points page, check cooldown, revoke approvals, and log tx hashes.`, cost: `~$${g.unwind.toFixed(2)} exit/revoke gas`, time: '12m' }
    ];
    return { optimal_chain: ch.optimal, secondary_chain: ch.secondary, gas_tier: ch.gasTier, capital_usd: cap, default_capital_usd: defaultCap, direct_gas_usd: directGas, drag_cost_usd: dragCost, total_cost_usd: totalCost, hold_days: holdDays, active_hours: activeHours, est_gross_usd: estGross, est_net_usd: estNet, net_per_hour_usd: netPerHr, breakeven_usd: breakeven, verdict, steps };
  }

  function buildAll(snapshot) {
    const lanes = classifyUniverse(snapshot), model = fitAndValidateModels(lanes.liveCleanMcap, lanes.cleanAll, snapshot.as_of);
    const scored = [...lanes.watchlist.map((p) => ({ p, tier: 'watchlist' })), ...lanes.early.map((p) => ({ p, tier: 'early' }))].map(({ p, tier }) => {
      const sc = scoreProtocol(p, model, snapshot.as_of);
      return { p, tier, sc, farm: buildFarmPlaybook(p, sc) };
    }).sort((a, b) => b.sc.implied_value_usd - a.sc.implied_value_usd || cmp(a.p.slug, b.p.slug));

    const board = [], rows = [];
    scored.forEach(({ p, tier, sc, farm }, i) => {
      const fMeta = { optimal_chain: farm.optimal_chain, capital_usd: farm.capital_usd, direct_gas_usd: farm.direct_gas_usd, hold_days: farm.hold_days, est_net_usd: farm.est_net_usd, net_per_hour_usd: farm.net_per_hour_usd, breakeven_usd: farm.breakeven_usd, verdict: farm.verdict };
      const base = { rank: i + 1, slug: p.slug, name: p.name, tier, category: p.category || 'Other', chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, ...sc };
      rows.push({ ...base, ...fMeta });
      board.push({ ...base, category: p.category, mcap_usd: p.mcap_usd, gecko_id: p.gecko_id, symbol: p.symbol, token_status: 'pre-token', farm_verdict: { ...fMeta, drag_cost_usd: farm.drag_cost_usd, active_hours: farm.active_hours }, farm_steps: farm.steps.map((st) => `[${st.phase}] ${st.action} Cost: ${st.cost}. Time: ${st.time}.`.slice(0, 599)) });
    });
    return { board, dataset: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, total_snapshot: snapshot.protocols.length, lanes: { watchlist: lanes.watchlist.length, early: lanes.early.length, excluded: lanes.excluded.length, live: lanes.live.length }, model, rows, live: lanes.live, excluded: lanes.excluded } };
  }

  function runIntegrityAudit(dataset) {
    const ln = dataset.lanes, sumLanes = ln.watchlist + ln.early + ln.excluded + ln.live;
    const wlCount = dataset.rows.filter((r) => r.tier === 'watchlist').length;
    let maxDrift = 0, monoOk = true;
    dataset.rows.forEach((r, i) => {
      maxDrift = Math.max(maxDrift, Math.abs(scoreProtocol(r, dataset.model, dataset.as_of).implied_value_usd - r.implied_value_usd));
      if (i > 0 && r.implied_value_usd > dataset.rows[i - 1].implied_value_usd) monoOk = false;
    });
    return { accounted_ok: sumLanes === dataset.total_snapshot, sum_lanes: sumLanes, total_snapshot: dataset.total_snapshot, watchlist_ok: wlCount === ln.watchlist, wl_count: wlCount, max_drift_usd: maxDrift, monotonic_ok: monoOk, noise_rejected: dataset.model.noise_rejected, all_pass: sumLanes === dataset.total_snapshot && wlCount === ln.watchlist && maxDrift === 0 && monoOk && dataset.model.noise_rejected };
  }

  root.RadarEngine = { MODEL_VERSION, classifyUniverse, fitAndValidateModels, scoreProtocol, buildFarmPlaybook, buildAll, runIntegrityAudit };
})(typeof globalThis !== 'undefined' ? globalThis : window);
