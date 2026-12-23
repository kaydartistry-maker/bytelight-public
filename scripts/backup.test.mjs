// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The backup script against a throwaway house; nothing real is read or written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, verify } from './backup.mjs';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const quiet = () => {};

/** A small house: a WAL database whose recent rows are still only in the WAL. */
function house() {
  const root = mkdtempSync(join(tmpdir(), 'bytelight-backup-house-'));
  mkdirSync(join(root, 'data', 'files'), { recursive: true });
  mkdirSync(join(root, 'prompts'));
  writeFileSync(join(root, 'data', 'files', 'a.png'), 'picture');
  writeFileSync(join(root, 'bytelight.yaml'), 'identity:\n  user_name: Test\n');
  writeFileSync(join(root, 'prompts', 'wake.md'), 'wake');
  const key = join(root, 'secrets.key');
  writeFileSync(key, 'k'.repeat(64));
  const db = new Database(join(root, 'data', 'bytelight.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('wal_autocheckpoint = 0'); // keep every write in the WAL, as a busy house does between checkpoints
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY); CREATE TABLE messages (id INTEGER PRIMARY KEY, thread_id TEXT, content TEXT)');
  db.prepare('INSERT INTO threads VALUES (?)').run('t1');
  const add = db.prepare('INSERT INTO messages (thread_id, content) VALUES (?, ?)');
  for (let i = 0; i < 500; i++) add.run('t1', `message ${i}`);
  return { root, key, db, done: () => { db.close(); rmSync(root, { recursive: true, force: true }); } };
}

test('a plain copy of a live database misses rows; the backup keeps all of them', async () => {
  const h = house();
  const dest = join(mkdtempSync(join(tmpdir(), 'bytelight-backup-')), 'b');
  try {
    const plain = join(h.root, 'plain-copy.db');
    copyFileSync(join(h.root, 'data', 'bytelight.db'), plain);
    const p = new Database(plain);
    const plainRows = p.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'messages'").get().n
      ? p.prepare('SELECT COUNT(*) AS n FROM messages').get().n : 0;
    p.close();
    assert.ok(plainRows < 500, `plain copy kept ${plainRows}`);

    const { manifest } = await backup({ root: h.root, dest, secretsKey: h.key, log: quiet });
    assert.deepEqual(manifest.databases['bytelight.db'].counts, { threads: 1, messages: 500 });
    for (const f of ['bytelight.db', 'data-files.tgz', 'bytelight.yaml', 'prompts/wake.md', 'secrets.key']) {
      assert.ok(f in manifest.files, f);
    }
  } finally { h.done(); rmSync(dirname2(dest), { recursive: true, force: true }); }
});

test('verify restores a backup into a scratch folder and finds it whole', async () => {
  const h = house();
  const dest = join(mkdtempSync(join(tmpdir(), 'bytelight-backup-')), 'b');
  try {
    await backup({ root: h.root, dest, secretsKey: h.key, log: quiet });
    const r = await verify(dest, { keep: true, log: quiet });
    assert.deepEqual(r.problems, []);
    assert.equal(readFileSync(join(r.scratch, 'data', 'files', 'a.png'), 'utf8'), 'picture');
    const db = new Database(join(r.scratch, 'data', 'bytelight.db'), { readonly: true });
    assert.equal(db.prepare('SELECT content FROM messages ORDER BY id DESC LIMIT 1').get().content, 'message 499');
    db.close();
    rmSync(r.scratch, { recursive: true, force: true });
  } finally { h.done(); rmSync(dirname2(dest), { recursive: true, force: true }); }
});

test('verify says so when a file changed or the key is missing', async () => {
  const h = house();
  const dest = join(mkdtempSync(join(tmpdir(), 'bytelight-backup-')), 'b');
  try {
    await backup({ root: h.root, dest, secretsKey: null, log: quiet });
    appendFileSync(join(dest, 'bytelight.yaml'), 'tampered\n');
    const r = await verify(dest, { log: quiet });
    assert.equal(r.ok, false);
    assert.ok(r.problems.some((p) => p.includes('bytelight.yaml has changed')), r.problems.join('; '));
    assert.ok(r.problems.some((p) => p.includes('no secrets.key')), r.problems.join('; '));
  } finally { h.done(); rmSync(dirname2(dest), { recursive: true, force: true }); }
});

test('a backup never writes over an earlier one', async () => {
  const h = house();
  const dest = mkdtempSync(join(tmpdir(), 'bytelight-backup-'));
  try {
    writeFileSync(join(dest, 'earlier.txt'), 'x');
    await assert.rejects(backup({ root: h.root, dest, secretsKey: h.key, log: quiet }), /not empty/);
    assert.ok(existsSync(join(dest, 'earlier.txt')));
  } finally { h.done(); rmSync(dest, { recursive: true, force: true }); }
});

function dirname2(p) { return join(p, '..'); }

test('the house\'s own older backups are not copied into a new one', async () => {
  const h = house();
  const dest = join(mkdtempSync(join(tmpdir(), 'bytelight-backup-')), 'b');
  try {
    mkdirSync(join(h.root, 'data', 'backups'), { recursive: true });
    writeFileSync(join(h.root, 'data', 'backups', 'old-snapshot.bin'), 'x'.repeat(1000));
    await backup({ root: h.root, dest, secretsKey: h.key, log: quiet });
    const { spawnSync } = await import('node:child_process');
    const listing = spawnSync('tar', ['-tzf', join(dest, 'data-files.tgz')], { encoding: 'utf8' }).stdout;
    assert.ok(listing.includes('data/files/a.png'), listing);
    assert.ok(!listing.includes('data/backups'), listing);
  } finally {
    h.done();
    rmSync(dest, { recursive: true, force: true });
  }
});
