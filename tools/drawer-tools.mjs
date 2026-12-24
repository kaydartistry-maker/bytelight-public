#!/usr/bin/env node
// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
//
// The artifacts drawer's toolbox: stocks data/vendor/ with the browser builds
// a page can ask for. The sealed frame can't load anything from outside, so
// the house keeps its own copies, pinned, and the phone hands them in only to
// a page that uses them (packages/phone/src/lib/drawer-tools.ts names them).
//
//   node tools/drawer-tools.mjs          stock what's missing
//   node tools/drawer-tools.mjs --force  fetch every one again
//   node tools/drawer-tools.mjs --check  say what's there, change nothing
//
// Each build comes from the npm registry by exact version and is written with
// its sha256 into data/vendor/drawer-tools.json.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'data', 'vendor');

// name: what a page asks for · out: the file the phone fetches · global: what the page gets
export const TOOLS = [
  { name: 'icons', pkg: 'lucide-react', version: '0.546.0', file: 'dist/umd/lucide-react.min.js', out: 'lucide-react.min.js', global: 'LucideReact' },
  { name: 'charts', pkg: 'chart.js', version: '4.6.3', file: 'dist/chart.umd.js', out: 'chart.umd.js', global: 'Chart' },
  { name: 'tailwind', pkg: '@tailwindcss/browser', version: '4.3.5', file: 'dist/index.global.js', out: 'tailwind.browser.js', global: '(Tailwind classes)' },
  { name: '3d', pkg: 'three', version: '0.159.0', file: 'build/three.min.js', out: 'three.min.js', global: 'THREE' },
  { name: 'd3', pkg: 'd3', version: '7.9.0', file: 'dist/d3.min.js', out: 'd3.min.js', global: 'd3' },
  { name: 'sound', pkg: 'tone', version: '15.1.22', file: 'build/Tone.js', out: 'tone.js', global: 'Tone' },
  { name: 'confetti', pkg: 'canvas-confetti', version: '1.9.4', file: 'dist/confetti.browser.js', out: 'confetti.browser.js', global: 'confetti' },
];

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const checkOnly = args.has('--check');

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const manifestPath = join(VENDOR, 'drawer-tools.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

mkdirSync(VENDOR, { recursive: true });
let changed = false;
for (const t of TOOLS) {
  const dest = join(VENDOR, t.out);
  const have = existsSync(dest) && manifest[t.name]?.version === t.version;
  if (checkOnly) {
    console.log(`${have ? '✓' : '✗'} ${t.name.padEnd(9)} ${t.pkg}@${t.version} → ${t.out}${have ? '' : '  (missing)'}`);
    continue;
  }
  if (have && !force) { console.log(`✓ ${t.name} already stocked (${t.pkg}@${t.version})`); continue; }
  const work = mkdtempSync(join(tmpdir(), 'drawer-tool-'));
  try {
    execFileSync('npm', ['pack', `${t.pkg}@${t.version}`, '--silent', '--pack-destination', work], { stdio: ['ignore', 'pipe', 'inherit'] });
    const tgz = readdirSync(work).find((f) => f.endsWith('.tgz'));
    if (!tgz) throw new Error(`npm pack gave no tarball for ${t.pkg}@${t.version}`);
    execFileSync('tar', ['-xzf', join(work, tgz), '-C', work, `package/${t.file}`]);
    const src = join(work, 'package', t.file);
    copyFileSync(src, dest);
    const buf = readFileSync(dest);
    manifest[t.name] = { pkg: t.pkg, version: t.version, file: t.out, sha256: sha(buf), bytes: buf.length };
    changed = true;
    console.log(`+ ${t.name}: ${t.pkg}@${t.version} → ${t.out} (${Math.round(buf.length / 1024)} KB)`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
if (changed) writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
