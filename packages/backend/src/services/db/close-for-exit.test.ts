// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Clean restarts (F23): shutdown folds the write-ahead log into the database
// and closes it, and pm2 is told to wait long enough for that to happen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { closeDbForExit, SHUTDOWN_SAFETY_MS } from './close-for-exit.js';

const repo = (p: string) => fileURLToPath(new URL(`../../../../../${p}`, import.meta.url));

test('closing for exit leaves the writes in bytelight.db itself, with an empty WAL', () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-for-exit-'));
  const path = join(dir, 'bytelight.db');
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec('CREATE TABLE notes (body TEXT)');
  const add = db.prepare('INSERT INTO notes (body) VALUES (?)');
  for (let i = 0; i < 500; i++) add.run(`note ${i}`);
  assert.ok(statSync(`${path}-wal`).size > 0, 'the writes start out in the WAL');

  closeDbForExit(db);
  assert.equal(db.open, false);
  assert.ok(!existsSync(`${path}-wal`) || statSync(`${path}-wal`).size === 0, 'nothing is left in the WAL');

  // Only the main file: what a plain copy taken right after the restart would hold.
  const copyDir = mkdtempSync(join(tmpdir(), 'close-for-exit-copy-'));
  copyFileSync(path, join(copyDir, 'bytelight.db'));
  const copy = new Database(join(copyDir, 'bytelight.db'), { readonly: true });
  assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM notes').get() as { n: number }).n, 500);
  copy.close();
});

test('closing twice, or closing a closed database, does not throw', () => {
  const db = new Database(':memory:');
  closeDbForExit(db);
  assert.doesNotThrow(() => closeDbForExit(db));
});

test('both shutdown paths in server.ts close the database this way', () => {
  const server = readFileSync(repo('packages/backend/src/server.ts'), 'utf8');
  const shutdown = server.slice(server.indexOf('async function gracefulShutdown'));
  assert.equal(shutdown.split('closeDbForExit(db)').length - 1, 2, 'the clean path and the forced 8-second path');
  assert.match(shutdown, /}, SHUTDOWN_SAFETY_MS\)\.unref\(\)/);
});

test('pm2 waits longer than the house takes to shut down', () => {
  for (const file of ['scripts/setup.mjs', 'docs/CLOUD-DEPLOYMENT.md']) {
    const m = readFileSync(repo(file), 'utf8').match(/kill_timeout:\s*(\d+)/);
    assert.ok(m, `${file} sets kill_timeout`);
    assert.ok(Number(m![1]) > SHUTDOWN_SAFETY_MS, `${file}: kill_timeout ${m![1]} is longer than ${SHUTDOWN_SAFETY_MS}`);
  }
});
