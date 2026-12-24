// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRollingLog, type RollingLogFs } from './rolling-log.js';

function memFs() {
  const files = new Map<string, string>();
  const stats = { reads: 0, writes: 0 };
  const fs: RollingLogFs = {
    append: (p, t) => { files.set(p, (files.get(p) ?? '') + t); },
    read: (p) => { stats.reads++; return files.get(p) ?? ''; },
    write: (p, t) => { stats.writes++; files.set(p, t); },
    exists: (p) => files.has(p),
  };
  return { fs, files, stats };
}

test('a full log is not rewritten on every sample, only once it is 10% over', () => {
  const { fs, files, stats } = memFs();
  const log = createRollingLog('/trace', 100, 0.1, fs);
  for (let i = 1; i <= 110; i++) assert.equal(log.append(`{"i":${i}}`), false);
  assert.equal(stats.writes, 0);
  assert.equal(stats.reads, 1, 'the file is counted once, not read back per sample');
  assert.equal(log.append('{"i":111}'), true);
  assert.equal(stats.writes, 1);
  const kept = files.get('/trace')!.trimEnd().split('\n');
  assert.equal(kept.length, 100);
  assert.equal(kept[0], '{"i":12}');
  assert.equal(kept[99], '{"i":111}');
  for (let i = 112; i <= 120; i++) log.append(`{"i":${i}}`);
  assert.equal(stats.writes, 1, 'no rewrite again until it is 10% over once more');
});

test('picks up an existing file after a restart and keeps the newest lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rolling-log-'));
  try {
    const path = join(dir, 'trace.jsonl');
    const first = createRollingLog(path, 10);
    for (let i = 1; i <= 8; i++) first.append(String(i));
    const second = createRollingLog(path, 10);
    for (let i = 9; i <= 12; i++) second.append(String(i));
    // 12 lines is past 10 + 10%, so it trims back to the newest 10.
    assert.deepEqual(readFileSync(path, 'utf8').trimEnd().split('\n'), ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
