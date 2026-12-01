// Empirical Peer-Calibrated Token Launch Radar Model (peer-bayes-v2).
// Pure Node 22 TypeScript (stdlib only, 100% deterministic, zero network calls).
//
// Derives every protocol's implied token value solely from the sealed snapshot:
//   1. Empirical sector MCap/TVL multiples computed from the snapshot's own live-token protocols,
//      shrunk in log-space toward the snapshot's global live median (Empirical Bayes, k = 8, min n = 3).
//   2. 7-day TVL momentum multiplier (clamped [-50%, +120%], weight 0.45).
//   3. Tokenless maturity curve (concave square-root ramp over 1,095 days without a token).
//   4. Multi-chain distribution factor (log2 chain breadth bonus up to 1.16x).
//
// No protocol name is ever hardcoded or special-cased.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelParams {
  prior_weight: number;
  min_category_comps: number;
  ratio_floor: number;
  ratio_cap: number;
  mult_floor: number;
  mult_cap: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_bonus: number;
  chain_log_cap: number;
  airdrop_share: number;
}

export const DEFAULT_PARAMS: ModelParams = {
  prior_weight: 8,
  min_category_comps: 3,
  ratio_floor: 0.05,
  ratio_cap: 1.5,
  mult_floor: 0.08,
  mult_cap: 0.7,
  growth_floor: -50,
  growth_cap: 120,
  growth_weight: 0.45,
  maturity_floor: 0.65,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_bonus: 0.04,
  chain_log_cap: 4,
  airdrop_share: 0.07,
};

export const MODEL_VERSION = 'peer-bayes-v2';

export interface LivePeerComp {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  ratio: number;
}

export interface CategoryBenchmark {
  category: string;
  live_count: number;
  raw_median: number | null;
  shrunk_multiple: number;
  low_multiple: number;
  high_multiple: number;
  used_global_fallback: boolean;
  top_peers: LivePeerComp[];
}

export interface PeerCalibration {
  live_peer_count: number;
  global_median: number;
  global_p25: number;
  global_p75: number;
  categories: Record<string, CategoryBenchmark>;
}

export interface FarmStepDetail {
  phase: string;
  action: string;
  cost: string;
  time: string;
}

export interface FarmSummary {
  optimal_chain: string;
  secondary_chain: string | null;
  gas_tier: 'ultra-low' | 'moderate' | 'l1-high';
  capital_usd: number;
  est_gas_usd: number;
  hold_days: number;
  weekly_minutes: number;
  setup_minutes: number;
  cadence: string;
  steps: FarmStepDetail[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  tier: 'watchlist' | 'early';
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
  low_value_usd: number;
  high_value_usd: number;
  est_airdrop_usd: number;
  yield_per_1k_usd: number;
  model: {
    version: string;
    sector_multiple: number;
    sector_live_comps: number;
    used_global_fallback: boolean;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_summary: {
    optimal_chain: string;
    gas_tier: 'ultra-low' | 'moderate' | 'l1-high';
    capital_usd: number;
    est_gas_usd: number;
    hold_days: number;
    setup_minutes: number;
    weekly_minutes: number;
  };
  farm_steps: string[];
}

export interface DashboardRow {
  rank: number;
  slug: string;
  name: string;
  tier: 'watchlist' | 'early';
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  low_value_usd: number;
  high_value_usd: number;
  est_airdrop_usd: number;
  yield_per_1k_usd: number;
  sector_multiple: number;
  sector_live_comps: number;
  used_global_fallback: boolean;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  optimal_chain: string;
  secondary_chain: string | null;
  gas_tier: 'ultra-low' | 'moderate' | 'l1-high';
  capital_usd: number;
  est_gas_usd: number;
  hold_days: number;
  farm_steps: FarmStepDetail[];
}

export interface RadarDataset {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  params: ModelParams;
  total_snapshot_protocols: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_total: number;
  live_benchmarked: number;
  total_pre_tvl_usd: number;
  total_implied_usd: number;
  calibration: {
    live_peer_count: number;
    global_median: number;
    global_p25: number;
    global_p75: number;
    categories: Record<
      string,
      {
        live_count: number;
        raw_median: number | null;
        shrunk_multiple: number;
        low_multiple: number;
        high_multiple: number;
        used_global_fallback: boolean;
        top_peers: Array<{ name: string; symbol: string | null; tvl_usd: number; mcap_usd: number; ratio: number }>;
      }
    >;
  };
  rows: DashboardRow[];
  live: LivePeerComp[];
}

const DAY_MS = 86_400_000;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_EARLY_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const MAJOR_LOW_GAS_CHAINS = new Set([
  'Base',
  'Arbitrum',
  'Optimism',
  'Solana',
  'Sui',
  'Polygon',
  'Avalanche',
  'Monad',
  'Ink',
  'Binance',
  'BSC',
  'Scroll',
  'Linea',
  'Hyperliquid',
  'Berachain',
  'Sonic',
  'Unichain',
]);

const LOW_GAS_CHAINS = new Set([
  ...MAJOR_LOW_GAS_CHAINS,
  'Flare',
  'Plume Mainnet',
  'Plasma',
  'Tron',
  'Algorand',
  'Stellar',
  'Blast',
  'Katana',
  'Corn',
  'Pharos',
  'Aptos',
  'Sei',
  'Mantle',
  'Gnosis',
  'Near',
  'TON',
  'Celo',
  'Mode',
  'ZKsync Era',
  'Metis',
  'Fantom',
  'Starknet',
  'Abstract',
  'World Chain',
  'Soneium',
]);

const MODERATE_GAS_CHAINS = new Set([
  'Bitcoin',
  'Bittensor',
  'BSquared',
  'CORE',
  'Babylon Genesis',
  'Ripple',
  'Noble',
  'Mezo',
  'Citrea',
  'Arc',
  'Robinhood Chain',
  'Rootstock',
  'Stacks',
  'Cardano',
]);

const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 1e2) / 1e2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isCleanEarlyCandidate(p: SnapshotProtocol, floorUsd: number): boolean {
  if (!isPreToken(p)) return false;
  if (p.tvl_usd >= floorUsd) return false;
  if (p.category !== null && EXCLUDED_EARLY_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_OR_STAKED.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Extract all non-CEX live-token protocols with reported market cap and TVL. */
export function extractLivePeers(snapshot: Snapshot): LivePeerComp[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category ?? 'Other',
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));
}

/** Compute Empirical Bayes category multiples from the snapshot's live-token protocols. */
export function computePeerCalibration(
  livePeers: LivePeerComp[],
  allCategories: string[],
  params: ModelParams = DEFAULT_PARAMS,
): PeerCalibration {
  const winsorizedAll = livePeers
    .map((p) => clamp(p.mcap_usd / p.tvl_usd, params.ratio_floor, params.ratio_cap))
    .sort((a, b) => a - b);

  const globalMedian = winsorizedAll.length > 0 ? quantile(winsorizedAll, 0.5) : 0.25;
  const globalP25 = winsorizedAll.length > 0 ? quantile(winsorizedAll, 0.25) : 0.12;
  const globalP75 = winsorizedAll.length > 0 ? quantile(winsorizedAll, 0.75) : 0.55;

  const byCat = new Map<string, LivePeerComp[]>();
  for (const peer of livePeers) {
    const list = byCat.get(peer.category) ?? [];
    list.push(peer);
    byCat.set(peer.category, list);
  }

  const catSet = new Set<string>([...allCategories, ...byCat.keys()]);
  const sortedCats = [...catSet].sort(cmpStr);
  const categories: Record<string, CategoryBenchmark> = {};

  const globalLowFactor = clamp(globalP25 / globalMedian, 0.45, 0.75);
  const globalHighFactor = clamp(globalP75 / globalMedian, 1.35, 2.2);

  for (const cat of sortedCats) {
    const peers = byCat.get(cat) ?? [];
    const n = peers.length;
    const topPeers = peers
      .slice()
      .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug))
      .slice(0, 3);

    if (n >= params.min_category_comps) {
      const ratios = peers
        .map((p) => clamp(p.mcap_usd / p.tvl_usd, params.ratio_floor, params.ratio_cap))
        .sort((a, b) => a - b);
      const rawMed = quantile(ratios, 0.5);
      const rawP25 = quantile(ratios, 0.25);
      const rawP75 = quantile(ratios, 0.75);

      const shrunk = Math.exp(
        (n * Math.log(rawMed) + params.prior_weight * Math.log(globalMedian)) / (n + params.prior_weight),
      );
      const base = clamp(shrunk, params.mult_floor, params.mult_cap);

      const shrunkLow = Math.exp(
        (n * Math.log(Math.max(params.ratio_floor, rawP25)) + params.prior_weight * Math.log(globalMedian * globalLowFactor)) /
          (n + params.prior_weight),
      );
      const shrunkHigh = Math.exp(
        (n * Math.log(Math.min(params.ratio_cap, rawP75)) + params.prior_weight * Math.log(globalMedian * globalHighFactor)) /
          (n + params.prior_weight),
      );

      categories[cat] = {
        category: cat,
        live_count: n,
        raw_median: round4(rawMed),
        shrunk_multiple: round4(base),
        low_multiple: round4(clamp(Math.min(shrunkLow, base * 0.75), 0.04, base)),
        high_multiple: round4(clamp(Math.max(shrunkHigh, base * 1.35), base, 1.4)),
        used_global_fallback: false,
        top_peers: topPeers,
      };
    } else {
      const base = clamp(globalMedian, params.mult_floor, params.mult_cap);
      const rawMed =
        n > 0
          ? round4(
              quantile(
                peers.map((p) => clamp(p.mcap_usd / p.tvl_usd, params.ratio_floor, params.ratio_cap)).sort((a, b) => a - b),
                0.5,
              ),
            )
          : null;
      categories[cat] = {
        category: cat,
        live_count: n,
        raw_median: rawMed,
        shrunk_multiple: round4(base),
        low_multiple: round4(base * globalLowFactor),
        high_multiple: round4(base * globalHighFactor),
        used_global_fallback: true,
        top_peers: topPeers,
      };
    }
  }

  return {
    live_peer_count: livePeers.length,
    global_median: round4(globalMedian),
    global_p25: round4(globalP25),
    global_p75: round4(globalP75),
    categories,
  };
}

/** Score a single pre-token protocol strictly from snapshot fields and peer calibration. */
export function computeImpliedValue(
  p: SnapshotProtocol,
  asOf: string,
  calibration: PeerCalibration,
  params: ModelParams = DEFAULT_PARAMS,
): {
  implied: number;
  low: number;
  high: number;
  sectorMultiple: number;
  sectorLiveComps: number;
  usedGlobalFallback: boolean;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
} {
  const cat = p.category ?? 'Other';
  const bench = calibration.categories[cat] ?? {
    live_count: 0,
    shrunk_multiple: calibration.global_median,
    low_multiple: round4(calibration.global_median * 0.6),
    high_multiple: round4(calibration.global_median * 1.7),
    used_global_fallback: true,
  };

  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = clamp(rawGrowth, params.growth_floor, params.growth_cap);
  const growthMult = 1 + (growthPct / 100) * params.growth_weight;

  const effectiveAge = age ?? params.unknown_age_days;
  const ageRatio = clamp(effectiveAge, 0, params.maturity_days) / params.maturity_days;
  const maturityMult = params.maturity_floor + params.maturity_range * Math.sqrt(ageRatio);

  const chainCount = Math.max(1, p.chains.length);
  const chainMult = 1 + params.chain_bonus * Math.min(Math.log2(chainCount), params.chain_log_cap);

  const factor = growthMult * maturityMult * chainMult;
  const implied = Math.max(1, Math.round(p.tvl_usd * bench.shrunk_multiple * factor));
  const low = Math.max(1, Math.min(implied, Math.round(p.tvl_usd * bench.low_multiple * factor)));
  const high = Math.max(implied, Math.round(p.tvl_usd * bench.high_multiple * factor));

  return {
    implied,
    low,
    high,
    sectorMultiple: bench.shrunk_multiple,
    sectorLiveComps: bench.live_count,
    usedGlobalFallback: bench.used_global_fallback,
    growthPct: round2(growthPct),
    growthMult: round4(growthMult),
    maturityMult: round4(maturityMult),
    chainMult: round4(chainMult),
    age,
  };
}

/** Pick the lowest-fee execution chain from the protocol's chain list, plus an optional secondary chain. */
export function pickOptimalChains(chains: string[]): {
  optimal: string;
  secondary: string | null;
  gasTier: 'ultra-low' | 'moderate' | 'l1-high';
  bypassedEthereum: boolean;
} {
  if (chains.length === 0) {
    return { optimal: 'its primary network', secondary: null, gasTier: 'moderate', bypassedEthereum: false };
  }
  const hasEth = chains.includes('Ethereum');
  const majorLow = chains.filter((c) => MAJOR_LOW_GAS_CHAINS.has(c));
  const lowGas = chains.filter((c) => LOW_GAS_CHAINS.has(c));
  const modGas = chains.filter((c) => MODERATE_GAS_CHAINS.has(c));

  let optimal: string;
  let gasTier: 'ultra-low' | 'moderate' | 'l1-high';
  if (majorLow.length > 0) {
    optimal = majorLow[0]!;
    gasTier = 'ultra-low';
  } else if (lowGas.length > 0) {
    optimal = lowGas[0]!;
    gasTier = 'ultra-low';
  } else if (modGas.length > 0) {
    optimal = modGas[0]!;
    gasTier = 'moderate';
  } else if (chains[0] === 'Ethereum') {
    optimal = 'Ethereum';
    gasTier = 'l1-high';
  } else {
    optimal = chains[0]!;
    gasTier = 'moderate';
  }

  const others = chains.filter((c) => c !== optimal);
  const secondaryMajor = others.find((c) => MAJOR_LOW_GAS_CHAINS.has(c));
  const secondaryLow = others.find((c) => LOW_GAS_CHAINS.has(c));
  const secondary = secondaryMajor ?? secondaryLow ?? others[0] ?? null;
  const bypassedEthereum = hasEth && optimal !== 'Ethereum';
  return { optimal, secondary, gasTier, bypassedEthereum };
}

function gasProfile(tier: 'ultra-low' | 'moderate' | 'l1-high'): {
  fundGas: number;
  setupGas: number;
  actionGas: number;
  unwindGas: number;
  bridgeNote: string;
} {
  if (tier === 'ultra-low') {
    return { fundGas: 1.5, setupGas: 0.4, actionGas: 0.25, unwindGas: 0.4, bridgeNote: 'low-fee L2/alt-L1 transfer' };
  }
  if (tier === 'moderate') {
    return { fundGas: 3.0, setupGas: 2.0, actionGas: 1.5, unwindGas: 2.0, bridgeNote: 'native chain transfer' };
  }
  return { fundGas: 6.0, setupGas: 14.0, actionGas: 9.0, unwindGas: 12.0, bridgeNote: 'Ethereum L1 off-peak (<15 gwei) tx' };
}

function recommendedCapital(tvlUsd: number): number {
  if (tvlUsd >= 1_500_000_000) return 1000;
  if (tvlUsd >= 500_000_000) return 500;
  if (tvlUsd >= 50_000_000) return 250;
  return 100;
}

function targetHoldDays(age: number | null, change7d: number | null): number {
  let days = age === null ? 45 : age < 180 ? 75 : age < 365 ? 60 : age < 540 ? 45 : 30;
  if (change7d !== null && change7d >= 10) days = Math.max(30, days - 15);
  return days;
}

function corePositionAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('curator')) {
    return `Deposit $${capital} of USDC or ETH into ${name}'s highest-utilization curated vault on ${chain} after checking curator fee and supply cap, and retain the vault receipt shares.`;
  }
  if (c.includes('allocator')) {
    return `Deposit $${capital} of USDC or ETH into ${name}'s flagship automated allocator vault on ${chain} and confirm receipt token accrual without triggering early-exit penalties.`;
  }
  if (c.includes('lend') || c.includes('uncollateralized')) {
    return `Supply $${capital} of USDC or blue-chip collateral to ${name} on ${chain}, enable collateral, and maintain a conservative 35% LTV correlated borrow to earn both supply and borrow activity.`;
  }
  if (c.includes('cdp') || c.includes('stablecoin')) {
    return `Deposit $${capital} of collateral into ${name} on ${chain}, mint its native stable asset above 200% collateralization, and place the minted stable into its stability or main liquidity pool.`;
  }
  if (c.includes('dex') || c.includes('liquidity manager')) {
    return `Execute two organic swaps on ${name} (${chain}) for volume history, then provide $${capital} of 50/50 liquidity in its deepest stable or major pair with a balanced fee range.`;
  }
  if (c.includes('basis')) {
    return `Deposit $${capital} of USDC into ${name}'s delta-neutral basis vault on ${chain} to earn funding-rate yield while logging continuous pre-token TVL snapshots.`;
  }
  if (c.includes('rwa')) {
    return `Verify eligibility on ${name} (${chain}), mint or acquire $${capital} of its yield-bearing RWA instrument, and check whether depositing the token into an integrated DeFi pool boosts points.`;
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('interest rate')) {
    return `Deposit $${capital} of USDC margin on ${name} (${chain}), execute 4 small 2x-3x hedged trades to build weekly volume with minimal directional risk, and keep margin funded across epochs.`;
  }
  if (c.includes('restak') || c.includes('staking') || c.includes('collateral')) {
    return `Deposit $${capital} of the native staking asset into ${name} on ${chain}, delegate to an active operator or curated collateral vault, and hold the receipt token in the same wallet.`;
  }
  if (c.includes('yield') || c.includes('farm')) {
    return `Deposit $${capital} into ${name}'s highest-TVL yield strategy on ${chain}, confirm auto-compounding or points multiplier eligibility, and avoid premature unstaking.`;
  }
  if (c.includes('prediction')) {
    return `Fund ${name} on ${chain} with $${capital} of USDC and place 3 to 5 staggered positions across liquid markets to register active user volume and realized settlement history.`;
  }
  if (c.includes('insurance')) {
    return `Purchase or underwrite $${capital} of active risk cover through ${name} on ${chain} for a full coverage epoch so the policy registers in on-chain user snapshots.`;
  }
  if (c.includes('payment') || c.includes('card')) {
    return `Fund a dedicated ${name} channel or account on ${chain} with $${capital}, route two real peer transfers or settlements, and keep the balance active across weekly snapshots.`;
  }
  if (c.includes('chain') || c.includes('btc')) {
    return `Bridge $${capital} of native or wrapped liquidity into ${name} on ${chain}, deploy it in the network's primary native DEX or lending pool, and maintain non-zero gas balance.`;
  }
  if (c.includes('governance')) {
    return `Lock or deposit $${capital} into ${name}'s incentive pool on ${chain} and participate in at least one epoch vote or gauge allocation cycle to record governance activity.`;
  }
  return `Deposit $${capital} of USDC into ${name}'s core contract on ${chain}, verify your position receipt on-chain, and keep the position active through multiple snapshot windows.`;
}

function secondaryAction(p: SnapshotProtocol, capital: number, optimal: string, secondary: string | null): string {
  const secCap = Math.max(25, Math.round(capital * 0.2));
  if (secondary !== null) {
    return `Deploy a secondary $${secCap} satellite position on ${secondary} in addition to ${optimal} (${p.chains.length} chains active) so multi-chain snapshot filters do not exclude your wallet.`;
  }
  return `Complete one secondary protocol interaction on ${optimal} (such as a small $25 swap, compound, claim, or governance check) 48 hours later so the wallet avoids single-transaction sybil flags.`;
}

/** Build a concrete, chain-aware, category-specific farm plan with explicit cost and time per step. */
export function buildFarmPlan(p: SnapshotProtocol, age: number | null): FarmSummary {
  const { optimal, secondary, gasTier, bypassedEthereum } = pickOptimalChains(p.chains);
  const gas = gasProfile(gasTier);
  const capital = recommendedCapital(p.tvl_usd);
  const holdDays = targetHoldDays(age, p.change_7d);
  const weeks = Math.max(4, Math.ceil(holdDays / 7));
  const surging = p.change_7d !== null && p.change_7d >= 5;
  const recurringCount = gasTier === 'l1-high' ? Math.max(2, Math.ceil(weeks / 2)) : weeks;
  const cadence = gasTier === 'l1-high' ? 'every 2 weeks during low-gwei windows' : surging ? 'weekly (elevated 7d inflow dilution)' : 'every 7 to 10 days';
  const recurringGas = round2(recurringCount * gas.actionGas);
  const secGas = secondary !== null && secondary === 'Ethereum' ? 10 : gas.setupGas;
  const totalGas = round2(gas.fundGas + gas.setupGas + secGas + recurringGas + gas.unwindGas);

  const ethBypassNote = bypassedEthereum ? ` (bypassing Ethereum L1 saves ~$25+ in gas)` : '';
  const weeklyMin = gasTier === 'l1-high' ? 8 : 10;

  const steps: FarmStepDetail[] = [
    {
      phase: 'Wallet & Funding',
      action: `Create an isolated farming wallet and fund it on ${optimal}${ethBypassNote} with $${capital} principal plus $${Math.ceil(totalGas + 5)} gas buffer via a ${gas.bridgeNote}.`,
      cost: `$${gas.fundGas.toFixed(2)} bridge/funding fee ($${capital} stays liquid principal)`,
      time: '10 minutes',
    },
    {
      phase: 'Core Position',
      action: corePositionAction(p, capital, optimal),
      cost: `$${capital} refundable capital + ~$${gas.setupGas.toFixed(2)} gas`,
      time: '15 minutes',
    },
    {
      phase: 'Anti-Sybil Coverage',
      action: secondaryAction(p, capital, optimal, secondary),
      cost: secondary !== null ? `$${Math.max(25, Math.round(capital * 0.2))} split from capital + ~$${secGas.toFixed(2)} gas` : `~$${secGas.toFixed(2)} gas + $0.10 protocol fee`,
      time: '10 minutes',
    },
    {
      phase: 'Active Cadence',
      action: `Perform one organic balance adjustment, compound, or small swap ${cadence} (${recurringCount} touchpoints) to register across multiple active epochs.`,
      cost: `~$${gas.actionGas.toFixed(2)}/tx (~$${recurringGas.toFixed(2)} across ${recurringCount} actions)`,
      time: `${weeklyMin} minutes per touchpoint`,
    },
    {
      phase: 'Hold & Risk Check',
      action: `Maintain the position for at least ${holdDays} days across multiple snapshots; review TVL weekly and unwind early if protocol TVL drops over 25% or rates invert.`,
      cost: `$0 extra fees ($${capital} remains deployed)`,
      time: `${holdDays} days (5 min/week review)`,
    },
    {
      phase: 'Claim & Unwind',
      action: `Verify points on ${p.name}'s official dashboard, note any withdrawal cooldown, revoke unused token approvals after exit, and log tx hashes and cost basis.`,
      cost: `~$${gas.unwindGas.toFixed(2)} exit & revoke gas (never pay claim fees)`,
      time: '15 minutes',
    },
  ];

  return {
    optimal_chain: optimal,
    secondary_chain: secondary,
    gas_tier: gasTier,
    capital_usd: capital,
    est_gas_usd: totalGas,
    hold_days: holdDays,
    setup_minutes: 35,
    weekly_minutes: weeklyMin,
    cadence,
    steps,
  };
}

/** Serialize one farm step to the 20..600-char string board.json requires. */
export function formatFarmStep(step: FarmStepDetail): string {
  let s = `[${step.phase}] ${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Track transactions in your farm log.`;
  return s;
}

/** Build the complete ranked board and compact dashboard dataset from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  params: ModelParams = DEFAULT_PARAMS,
): { board: BoardRow[]; dataset: RadarDataset } {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistSet = new Set(snapshot.watchlist);
  const chosen = new Map<string, { protocol: SnapshotProtocol; tier: 'watchlist' | 'early' }>();

  // 1. Every watchlist protocol (100% floor coverage).
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, { protocol: p, tier: 'watchlist' });
  }

  // 2. Every clean pre-token protocol below the watchlist floor ($5M - $50M TVL).
  const earlyCandidates = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isCleanEarlyCandidate(p, snapshot.floor_usd))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));

  for (const p of earlyCandidates) {
    chosen.set(p.slug, { protocol: p, tier: 'early' });
  }

  // 3. Calibrate sector multiples from the snapshot's own live-token universe.
  const livePeers = extractLivePeers(snapshot);
  const allCats = [...chosen.values()].map((c) => c.protocol.category ?? 'Other');
  const calibration = computePeerCalibration(livePeers, allCats, params);

  // 4. Score every pre-token protocol and sort by implied value descending.
  const scored = [...chosen.values()].map(({ protocol, tier }) => {
    const val = computeImpliedValue(protocol, snapshot.as_of, calibration, params);
    const farm = buildFarmPlan(protocol, val.age);
    const estAirdrop = Math.max(1, Math.round(val.implied * params.airdrop_share));
    const yieldPer1k = protocol.tvl_usd > 0 ? round2((estAirdrop / protocol.tvl_usd) * 1000) : 0;
    return { protocol, tier, val, farm, estAirdrop, yieldPer1k };
  });

  scored.sort((a, b) => b.val.implied - a.val.implied || cmpStr(a.protocol.slug, b.protocol.slug));

  const board: BoardRow[] = scored.map((item, idx) => ({
    rank: idx + 1,
    slug: item.protocol.slug,
    name: item.protocol.name,
    tier: item.tier,
    category: item.protocol.category,
    chains: item.protocol.chains,
    tvl_usd: item.protocol.tvl_usd,
    change_7d: item.protocol.change_7d,
    mcap_usd: item.protocol.mcap_usd,
    listed_at: item.protocol.listed_at,
    gecko_id: item.protocol.gecko_id,
    symbol: item.protocol.symbol,
    token_status: 'pre-token',
    age_days: item.val.age,
    implied_value_usd: item.val.implied,
    low_value_usd: item.val.low,
    high_value_usd: item.val.high,
    est_airdrop_usd: item.estAirdrop,
    yield_per_1k_usd: item.yieldPer1k,
    model: {
      version: MODEL_VERSION,
      sector_multiple: item.val.sectorMultiple,
      sector_live_comps: item.val.sectorLiveComps,
      used_global_fallback: item.val.usedGlobalFallback,
      growth_pct: item.val.growthPct,
      growth_multiplier: item.val.growthMult,
      maturity_multiplier: item.val.maturityMult,
      chain_multiplier: item.val.chainMult,
      age_days: item.val.age,
    },
    farm_summary: {
      optimal_chain: item.farm.optimal_chain,
      gas_tier: item.farm.gas_tier,
      capital_usd: item.farm.capital_usd,
      est_gas_usd: item.farm.est_gas_usd,
      hold_days: item.farm.hold_days,
      setup_minutes: item.farm.setup_minutes,
      weekly_minutes: item.farm.weekly_minutes,
    },
    farm_steps: item.farm.steps.map(formatFarmStep),
  }));

  const rows: DashboardRow[] = scored.map((item, idx) => ({
    rank: idx + 1,
    slug: item.protocol.slug,
    name: item.protocol.name,
    tier: item.tier,
    category: item.protocol.category ?? 'Other',
    chains: item.protocol.chains,
    tvl_usd: item.protocol.tvl_usd,
    change_7d: item.protocol.change_7d,
    listed_at: item.protocol.listed_at,
    age_days: item.val.age,
    implied_value_usd: item.val.implied,
    low_value_usd: item.val.low,
    high_value_usd: item.val.high,
    est_airdrop_usd: item.estAirdrop,
    yield_per_1k_usd: item.yieldPer1k,
    sector_multiple: item.val.sectorMultiple,
    sector_live_comps: item.val.sectorLiveComps,
    used_global_fallback: item.val.usedGlobalFallback,
    growth_multiplier: item.val.growthMult,
    maturity_multiplier: item.val.maturityMult,
    chain_multiplier: item.val.chainMult,
    optimal_chain: item.farm.optimal_chain,
    secondary_chain: item.farm.secondary_chain,
    gas_tier: item.farm.gas_tier,
    capital_usd: item.farm.capital_usd,
    est_gas_usd: item.farm.est_gas_usd,
    hold_days: item.farm.hold_days,
    farm_steps: item.farm.steps,
  }));

  const compactCategories: RadarDataset['calibration']['categories'] = {};
  for (const [k, v] of Object.entries(calibration.categories)) {
    compactCategories[k] = {
      live_count: v.live_count,
      raw_median: v.raw_median,
      shrunk_multiple: v.shrunk_multiple,
      low_multiple: v.low_multiple,
      high_multiple: v.high_multiple,
      used_global_fallback: v.used_global_fallback,
      top_peers: v.top_peers.map((p) => ({
        name: p.name,
        symbol: p.symbol,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        ratio: p.ratio,
      })),
    };
  }

  const liveTotal = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const dataset: RadarDataset = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    params,
    total_snapshot_protocols: snapshot.protocols.length,
    watchlist_size: watchlistSet.size,
    board_size: board.length,
    early_size: board.filter((r) => r.tier === 'early').length,
    live_total: liveTotal,
    live_benchmarked: livePeers.length,
    total_pre_tvl_usd: board.reduce((s, r) => s + r.tvl_usd, 0),
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    calibration: {
      live_peer_count: calibration.live_peer_count,
      global_median: calibration.global_median,
      global_p25: calibration.global_p25,
      global_p75: calibration.global_p75,
      categories: compactCategories,
    },
    rows,
    live: livePeers,
  };

  return { board, dataset };
}

/** Parse and validate the sealed snapshot JSON. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('snapshot.json is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('snapshot.json must be a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new Error('snapshot.json is missing a valid as_of date');
  }
  if (typeof o.source !== 'string') throw new Error('snapshot.json is missing source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new Error('snapshot.json is missing a positive integer floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new Error('snapshot.json is missing protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new Error('snapshot.json is missing watchlist array');
  }

  const protocols: SnapshotProtocol[] = o.protocols.map((v, idx) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new Error(`snapshot.json protocol[${idx}] is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new Error(`snapshot.json protocol[${idx}] is missing slug, name, or tvl_usd`);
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

/** Validate every gate invariant before writing /output/board.json. */
export function validateBoard(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board has ${board.length} rows (gate requires 100..4000)`;
  }
  const snapSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seenSlugs = new Set<string>();
  for (const r of board) {
    if (!snapSlugs.has(r.slug)) return `slug ${r.slug} is not in snapshot.json`;
    if (seenSlugs.has(r.slug)) return `duplicate slug ${r.slug}`;
    seenSlugs.add(r.slug);
    if (!r.name.trim()) return `row ${r.slug} has empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `row ${r.slug} has out-of-range implied_value_usd ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `row ${r.slug} has ${r.farm_steps.length} farm steps`;
    }
    for (const step of r.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${r.slug} has farm step of ${len} chars`;
    }
  }
  const missingWl = snapshot.watchlist.filter((s) => !seenSlugs.has(s));
  if (missingWl.length > 0) return `missing ${missingWl.length} watchlist slugs: ${missingWl.slice(0, 5).join(', ')}`;

  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `ranks must be 1..${board.length}, found ${ranks[i]} at index ${i}`;
  }
  const byRank = board.slice().sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) {
      return `rank ${i + 1} (${byRank[i]!.implied_value_usd}) exceeds rank ${i} (${byRank[i - 1]!.implied_value_usd})`;
    }
  }
  if (byRank.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'all rows share the same implied_value_usd';
  }
  return null;
}

/** Serialize the offline browser dataset script (written to /output/data.js). */
export function serializeDataScript(dataset: RadarDataset): string {
  return `window.RADAR_DATA=${JSON.stringify(dataset)};\n`;
}
