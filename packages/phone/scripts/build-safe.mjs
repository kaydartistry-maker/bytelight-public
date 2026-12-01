// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Build the phone into a staging folder, check it is whole, then swap it in.
//
// Why: the house serves packages/phone/dist straight off disk. A plain
// `vite build` empties dist first, so a build that dies halfway (killed,
// out of memory, a crash) leaves the live front door without index.html.
// That happened on 2026-11-27: the app ran from its cache for a day and
// new pictures showed as broken boxes. With this script the live dist is
// only replaced by a build that finished and passed the checks below.
import { spawnSync } from 'node:child_process';
import { existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const live = join(root, 'dist');
const next = join(root, 'dist.next');
const prev = join(root, 'dist.prev');

// Files the front door cannot work without.
export const REQUIRED = ['index.html', 'sw.js', 'push-target.js', 'assets'];

export function missingFrom(dir, required = REQUIRED) {
  return required.filter((name) => {
    const p = join(dir, name);
    if (!existsSync(p)) return true;
    const st = statSync(p);
    return st.isFile() ? st.size === 0 : false;
  });
}

function main() {
  rmSync(next, { recursive: true, force: true });
  // Vite may be installed in the package or hoisted to the workspace root.
  const vite = [join(root, 'node_modules', '.bin', 'vite'), join(root, '..', '..', 'node_modules', '.bin', 'vite')]
    .find((p) => existsSync(p));
  if (!vite) {
    console.error('[build-safe] could not find vite in node_modules; the live dist was not touched.');
    process.exit(1);
  }
  const run = spawnSync(vite, ['build', '--outDir', next, '--emptyOutDir'], { cwd: root, stdio: 'inherit' });
  if (run.status !== 0) {
    rmSync(next, { recursive: true, force: true });
    console.error(`[build-safe] vite build failed (exit ${run.status}); the live dist was not touched.`);
    process.exit(run.status || 1);
  }
  const missing = missingFrom(next);
  if (missing.length) {
    console.error(`[build-safe] the new build is missing ${missing.join(', ')}; the live dist was not touched. Staged output left in dist.next for a look.`);
    process.exit(1);
  }
  rmSync(prev, { recursive: true, force: true });
  if (existsSync(live)) renameSync(live, prev);
  renameSync(next, live);
  rmSync(prev, { recursive: true, force: true });
  console.log('[build-safe] new build checked and swapped into dist.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
