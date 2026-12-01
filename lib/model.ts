// Typed Node 22 bridge to the shared deterministic RadarEngine in ../dashboard/engine.js.
// Running the identical engine in both Node (board.json) and the browser guarantees $0 drift.

import '../dashboard/engine.js';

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

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  implied_value_usd: number;
  farm_steps: string[];
  [key: string]: unknown;
}

export interface RadarDataset {
  as_of: string;
  source: string;
  floor_usd: number;
  total_snapshot: number;
  lanes: { watchlist: number; early: number; excluded: number; live: number };
  model: {
    version: string;
    live_fit_n: number;
    clean_fit_n: number;
    noise_rejected: boolean;
    [key: string]: unknown;
  };
  rows: unknown[];
  live: unknown[];
  excluded: unknown[];
}

interface EngineApi {
  buildAll(snapshot: Snapshot): { board: BoardRow[]; dataset: RadarDataset };
  runIntegrityAudit(dataset: RadarDataset): { all_pass: boolean; max_drift_usd: number; sum_lanes: number; total_snapshot: number };
}

function getEngine(): EngineApi {
  const api = (globalThis as { RadarEngine?: EngineApi }).RadarEngine;
  if (!api) throw new Error('RadarEngine failed to initialize from dashboard/engine.js');
  return api;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; dataset: RadarDataset } {
  const engine = getEngine();
  const res = engine.buildAll(snapshot);
  const audit = engine.runIntegrityAudit(res.dataset);
  if (!audit.all_pass) {
    throw new Error(`integrity audit failed: lanes=${audit.sum_lanes}/${audit.total_snapshot}, drift=${audit.max_drift_usd}`);
  }
  return res;
}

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
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new Error('snapshot.json missing as_of');
  if (typeof o.source !== 'string') throw new Error('snapshot.json missing source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new Error('snapshot.json missing floor_usd');
  if (!Array.isArray(o.protocols)) throw new Error('snapshot.json missing protocols');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new Error('snapshot.json missing watchlist');

  const protocols: SnapshotProtocol[] = o.protocols.map((v, idx) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`protocol[${idx}] is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new Error(`protocol[${idx}] missing slug, name, or tvl_usd`);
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

  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function validateBoard(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows (gate requires 100..4000)`;
  const snapSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!snapSlugs.has(r.slug)) return `slug ${r.slug} not in snapshot`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (!r.name.trim()) return `row ${r.slug} has empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `row ${r.slug} invalid implied_value_usd ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `row ${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const st of r.farm_steps) {
      const len = st.trim().length;
      if (len < 20 || len > 600) return `row ${r.slug} farm step length ${len}`;
    }
  }
  const missingWl = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missingWl.length > 0) return `missing ${missingWl.length} watchlist slugs`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank gap at ${i + 1}`;
  const byRank = board.slice().sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${i + 1} outranks ${i}`;
  }
  if (byRank.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'all rows share identical implied_value_usd';
  }
  return null;
}

export function serializeDataScript(dataset: RadarDataset): string {
  return `window.RADAR_DATA=${JSON.stringify(dataset)};\n`;
}
