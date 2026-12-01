// Token Launch Radar entrypoint (Node 22+, stdlib only, offline & deterministic).
//
// Reads /input/snapshot.json, runs the shared Dual-CV Huber + Logistic engine (dashboard/engine.js),
// validates all gate invariants and 758-protocol accounting, writes /output/board.json and /output/data.js,
// copies dashboard/ and screenshots/ to /output, and builds /output/dossier.json via vendor/makefun-board.ts.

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
  if (exactIdx >= 0 && exactIdx + 1 < process.argv.length) return process.argv[exactIdx + 1]!;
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
      for (const s of copyDirectoryTree(srcPath, dstPath)) copied.push(`${name}/${s}`);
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

const ln = dataset.lanes;
process.stdout.write(
  `token-launch-radar (${dataset.model.version}): ${dataset.total_snapshot}/${dataset.total_snapshot} accounted ` +
    `(${ln.watchlist} WL + ${ln.early} early + ${ln.excluded} excluded + ${ln.live} live) | ` +
    `fit n=${dataset.model.live_fit_n}/${dataset.model.clean_fit_n} | noise_rejected=${dataset.model.noise_rejected}\n` +
    `token-launch-radar: wrote board.json (${board.length} rows), data.js, dashboard/ (${dashFiles.length} files), ` +
    `screenshots/ (${shotFiles.length} images), dossier.json (${dossierBytes.length} bytes)\n`,
);
