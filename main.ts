// Launch Atlas entrypoint (Node 22, standard library only, no network).
//
// Reads the sealed snapshot at /input/snapshot.json (or --input <file|dir>),
// prices every eligible pre-token protocol with the peer-multiple model in
// lib/model.ts, and writes to /output (or MAKEFUN_OUTPUT_DIR / --output):
//   board.json    ranked rows: slug, name, rank, implied_value_usd, farm_steps
//   data.js       the same radar as window.RADAR for the dashboard
//   dashboard/    copied static page (index.html, app.css, app.js)
//   screenshots/  copied board / detail / filtered renders
//   dossier.json  buildDossier from vendor/makefun-board.ts, written last
// Both grader runs read the same snapshot bytes and write identical output:
// nothing here reads a clock, a random source or the network.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function argValue(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const at = argv.indexOf(`--${name}`);
  return at >= 0 && argv[at + 1] ? argv[at + 1]! : fallback;
}

const inputArg = argValue('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`launch-atlas: no snapshot at ${inputFile} (pass --input <snapshot.json|dir>)\n`);
  process.exit(2);
}
const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`launch-atlas: board would fail the gate: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Copy a directory's regular files (dotfiles skipped) into the output. */
function copyDir(from: string, to: string): string[] {
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(to, name));
    copied.push(name);
  }
  return copied;
}

const pageFiles = copyDir(join(here, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`launch-atlas: screenshots/ holds ${shots.length} images, need 3 (board, detail, filtered)\n`);
  process.exit(1);
}

// Dossier last: the scorer rebuilds it from /output and compares bytes.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const watchCovered = board.filter((r) => snapshot.watchlist.includes(r.slug)).length;
process.stdout.write(
  `launch-atlas: ${snapshot.protocols.length} protocols, ${board.length} pre-token rows ranked, ` +
    `${watchCovered}/${snapshot.watchlist.length} watchlist covered, ${radar.pricedPeers} tokenized peers priced\n` +
    `launch-atlas: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), ` +
    `screenshots/ (${shots.length} images), dossier.json to ${outDir}\n`,
);
