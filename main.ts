// Token Launch Radar entrypoint (Node 22+, standard library only, offline & deterministic).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <path>), calibrates empirical
// category MCap/TVL multiples from live-token peers in the same snapshot, scores every pre-token
// protocol, validates all gate invariants, writes /output/board.json and /output/data.js, copies
// dashboard/ and screenshots/ into /output, and builds /output/dossier.json via vendor/makefun-board.ts.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, parseSnapshot, serializeDataScript, validateBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));
const DOSSIER_TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const SAFE_FILENAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function readCliArg(flag: string, fallback: string): string {
  const exactIdx = process.argv.indexOf(`--${flag}`);
  if (exactIdx >= 0 && exactIdx + 1 < process.argv.length) {
    return process.argv[exactIdx + 1]!;
  }
  const prefix = `--${flag}=`;
  const eq = process.argv.find((arg) => arg.startsWith(prefix));
  return eq !== undefined ? eq.slice(prefix.length) : fallback;
}

function copyDirectoryTree(srcDir: string, dstDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const copied: string[] = [];
  for (const name of entries) {
    if (name.startsWith('.')) continue;
    const srcPath = join(srcDir, name);
    const dstPath = join(dstDir, name);
    const st = statSync(srcPath);
    if (st.isDirectory()) {
      const sub = copyDirectoryTree(srcPath, dstPath);
      for (const s of sub) copied.push(`${name}/${s}`);
    } else if (st.isFile()) {
      copyFileSync(srcPath, dstPath);
      copied.push(name);
    }
  }
  return copied;
}

const inputArg = readCliArg('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token-launch-radar: snapshot not found at ${snapshotPath}\n`);
  process.exit(2);
}

const outputDir = readCliArg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, dataset } = buildRadar(snapshot);

const boardErr = validateBoard(board, snapshot);
if (boardErr !== null) {
  process.stderr.write(`token-launch-radar: gate check failed: ${boardErr}\n`);
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), serializeDataScript(dataset));

const dashFiles = copyDirectoryTree(join(ROOT_DIR, 'dashboard'), join(outputDir, 'dashboard'));
const shotFiles = copyDirectoryTree(join(ROOT_DIR, 'screenshots'), join(outputDir, 'screenshots'));

if (shotFiles.length < 3 || shotFiles.length > 4) {
  process.stderr.write(`token-launch-radar: expected 3-4 screenshots, found ${shotFiles.length}\n`);
  process.exit(1);
}
for (const name of shotFiles) {
  if (!SAFE_FILENAME.test(name)) {
    process.stderr.write(`token-launch-radar: invalid screenshot name ${name}\n`);
    process.exit(1);
  }
}

const dossierBytes = buildDossier(outputDir, {
  text_max_bytes: DOSSIER_TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: DASHBOARD_CAPS,
});
writeFileSync(join(outputDir, 'dossier.json'), dossierBytes);

process.stdout.write(
  `token-launch-radar: ${snapshot.protocols.length} snapshot protocols | ${dataset.watchlist_size}/${dataset.watchlist_size} watchlist + ${dataset.early_size} early = ${board.length} ranked | ${dataset.live_benchmarked} live peers (median ${dataset.calibration.global_median}x)\n` +
    `token-launch-radar: wrote board.json, data.js, dashboard/ (${dashFiles.length} files), screenshots/ (${shotFiles.length} images), dossier.json (${dossierBytes.length} bytes)\n`,
);
