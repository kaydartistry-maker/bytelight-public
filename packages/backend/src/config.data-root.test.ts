// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A test run must never write into the live house's data/ folder (F28).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { DATA_ROOT, PROJECT_ROOT, resolveDataRoot, loadConfig } from './config.js';

test('the house keeps its files in <repo>/data', () => {
  assert.equal(resolveDataRoot({}, '/srv/house'), join('/srv/house', 'data'));
});

test('under the test runner the data folder is a temp folder of its own', () => {
  const dir = resolveDataRoot({ NODE_TEST_CONTEXT: 'child-v8' }, '/srv/house');
  assert.ok(dir.startsWith(tmpdir() + sep), dir);
  assert.ok(existsSync(dir));
});

test('this very run is not pointed at the real data folder', () => {
  assert.notEqual(DATA_ROOT, join(PROJECT_ROOT, 'data'));
  assert.ok(DATA_ROOT.startsWith(tmpdir() + sep), DATA_ROOT);
});

test('the stock database path follows the data folder; a chosen one is kept', () => {
  const stock = loadConfig(join(tmpdir(), 'no-such-bytelight.yaml'));
  assert.equal(stock.server.db_path, join(DATA_ROOT, 'bytelight.db'));
});
