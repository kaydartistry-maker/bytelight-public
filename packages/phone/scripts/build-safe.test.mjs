// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { missingFrom, REQUIRED } from './build-safe.mjs';

function stage(files) {
  const dir = mkdtempSync(join(tmpdir(), 'build-safe-'));
  for (const [name, body] of Object.entries(files)) {
    if (body === null) mkdirSync(join(dir, name));
    else writeFileSync(join(dir, name), body);
  }
  return dir;
}

test('a whole build has nothing missing', () => {
  const dir = stage({ 'index.html': '<html>', 'sw.js': 'x', 'push-target.js': 'x', assets: null });
  assert.deepEqual(missingFrom(dir), []);
});

test('a build without its front page is caught (the 2026-11-27 failure)', () => {
  const dir = stage({ 'sw.js': 'x', 'push-target.js': 'x', assets: null });
  assert.deepEqual(missingFrom(dir), ['index.html']);
});

test('an empty index.html counts as missing', () => {
  const dir = stage({ 'index.html': '', 'sw.js': 'x', 'push-target.js': 'x', assets: null });
  assert.deepEqual(missingFrom(dir), ['index.html']);
});

test('the required list covers the front door', () => {
  assert.ok(REQUIRED.includes('index.html'));
  assert.ok(REQUIRED.includes('sw.js'));
});
