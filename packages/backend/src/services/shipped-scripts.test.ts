// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The scripts in tools/ are never compiled, so a typo in one ships unless something reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT } from '../config.js';

const tools = join(PROJECT_ROOT, 'tools');

for (const file of readdirSync(tools).filter((f) => /\.[mc]?js$/.test(f))) {
  test(`tools/${file} can be read by node`, () => {
    const r = spawnSync(process.execPath, ['--check', join(tools, file)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
}

test('sc starts and lists its commands', () => {
  const r = spawnSync(process.execPath, [join(tools, 'sc.mjs')], { encoding: 'utf8' });
  assert.match(r.stdout + r.stderr, /Commands: share, canvas/);
});
