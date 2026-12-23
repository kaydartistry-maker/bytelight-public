#!/usr/bin/env node
// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
//
// One-command backup of the house, and a check that a backup restores.
//
//   npm run backup                       → ~/bytelight-backups/<stamp>/
//   npm run backup -- --dest <folder>    → that folder
//   npm run backup:verify -- <folder>    → restores it into a scratch folder
//                                           and checks it; the house is not touched
//
// It does what docs/CLOUD-DEPLOYMENT.md "Back up" lists, and is safe while the
// house is running: every database in data/ is copied ONLINE (a plain cp of a
// WAL database can miss everything since the last checkpoint), the rest of
// data/ goes in one tar, then settings and the secrets key. A manifest.json
// records each file's size and sha256 and each database's row counts, so
// `verify` can prove the copy is whole. It never deletes anything: keeping or
// pruning old backups is left to you.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Settings and house files kept beside data/ (copied when present). */
export const HOUSE_FILES = ['bytelight.yaml', '.env', 'ecosystem.config.cjs', '.mcp.json', 'CLAUDE.md', 'memory.md'];
export const HOUSE_DIRS = ['prompts'];
/** Tables counted in the manifest, when the database has them. */
const COUNTED = ['threads', 'messages', 'companions', 'memory_blocks', 'letters', 'files'];

export function secretsKeyPath(env = process.env) {
  return env.BYTELIGHT_SECRETS_KEY_FILE || join(homedir(), '.config', 'bytelight', 'secrets.key');
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function sha256(path) {
  return new Promise((ok, fail) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (c) => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', fail);
  });
}

function openDb(path, readonly = true) {
  const Database = require('better-sqlite3');
  return new Database(path, { readonly, fileMustExist: true });
}

/** Row counts for the tables the manifest tracks, plus integrity. */
export function inspectDb(path) {
  const db = openDb(path);
  try {
    const integrity = db.pragma('integrity_check', { simple: true });
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    const counts = {};
    for (const t of COUNTED) if (tables.has(t)) counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
    return { integrity, counts };
  } finally {
    db.close();
  }
}

function listDatabases(dataDir) {
  if (!existsSync(dataDir)) return [];
  return readdirSync(dataDir).filter((f) => f.endsWith('.db') && statSync(join(dataDir, f)).isFile()).sort();
}

/** Folders inside data/ a backup leaves out: the house's own older backups
 *  (on this box they are gigabytes, and a backup of the backups doubles the
 *  disk with every run). */
export const SKIPPED_DATA_DIRS = ['data/backups'];

/** GNU tar exits 1 when a file changed while it was being read. On a running
 *  house that is normal (lane logs, the outbox), so a create allows it; any
 *  other failure, and any failure on extract, still stops the backup. */
function tar(args, cwd, { allowChanged = false } = {}) {
  const r = spawnSync('tar', args, { cwd, encoding: 'utf8' });
  if (r.status === 0 || (allowChanged && r.status === 1)) return;
  throw new Error(`tar ${args[0]} failed: ${(r.stderr || '').trim()}`);
}

/**
 * Back the house at `root` up into `dest`. Returns the manifest.
 * `secretsKey` is the key file's path (null to skip, e.g. a house with none).
 */
export async function backup({ root = REPO, dest, secretsKey = secretsKeyPath(), log = console.log } = {}) {
  const dataDir = join(root, 'data');
  if (!existsSync(dataDir)) throw new Error(`No data folder at ${dataDir}`);
  dest = resolve(dest ?? join(homedir(), 'bytelight-backups', stamp()));
  if (existsSync(dest) && readdirSync(dest).length) throw new Error(`${dest} is not empty; pick a new folder`);
  mkdirSync(dest, { recursive: true, mode: 0o700 });
  chmodSync(dest, 0o700);

  const manifest = { made_at: new Date().toISOString(), root, git: gitHead(root), databases: {}, files: {} };

  // 1. Databases, online.
  for (const name of listDatabases(dataDir)) {
    const src = openDb(join(dataDir, name));
    try { await src.backup(join(dest, name)); } finally { src.close(); }
    const { integrity, counts } = inspectDb(join(dest, name));
    if (integrity !== 'ok') throw new Error(`${name}: the copy failed its integrity check (${integrity})`);
    manifest.databases[name] = { counts };
    log(`  ${name}: ${Object.entries(counts).map(([t, n]) => `${n} ${t}`).join(', ') || 'copied'}`);
  }

  // 2. The rest of data/ (databases and their -wal/-shm left out: step 1 has them).
  tar([
    '-czf', join(dest, 'data-files.tgz'),
    '--warning=no-file-changed',
    '--exclude=data/*.db', '--exclude=data/*.db-wal', '--exclude=data/*.db-shm', '--exclude=data/*.db-journal',
    ...SKIPPED_DATA_DIRS.map((d) => `--exclude=${d}`),
    'data',
  ], root, { allowChanged: true });
  log('  data-files.tgz: the rest of data/');

  // 3. Settings, house files, and the key the saved keys are sealed under.
  for (const f of HOUSE_FILES) if (existsSync(join(root, f))) copyFileSync(join(root, f), join(dest, f));
  for (const d of HOUSE_DIRS) if (existsSync(join(root, d))) cpSync(join(root, d), join(dest, d), { recursive: true });
  if (secretsKey && existsSync(secretsKey)) {
    copyFileSync(secretsKey, join(dest, 'secrets.key'));
    chmodSync(join(dest, 'secrets.key'), 0o600);
    log('  secrets.key');
  } else {
    log('  (no secrets key found; saved keys in this backup cannot be opened without it)');
  }

  for (const f of walk(dest)) manifest.files[f] = { bytes: statSync(join(dest, f)).size, sha256: await sha256(join(dest, f)) };
  writeFileSync(join(dest, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { dest, manifest };
}

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, base));
    else if (e.name !== 'manifest.json' || dir !== base) out.push(relative(base, p));
  }
  return out.sort();
}

function gitHead(root) {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * Restore `src` into a scratch house folder (never the live one) the way the
 * documented restore does, and check it: every file matches the manifest, the
 * databases pass their integrity check with the same row counts, and the
 * secrets key came back. Returns { ok, problems, scratch }.
 */
export async function verify(src, { keep = false, log = console.log } = {}) {
  src = resolve(src);
  const problems = [];
  const manifestPath = join(src, 'manifest.json');
  if (!existsSync(manifestPath)) return { ok: false, problems: ['no manifest.json: not a backup made by this script'], scratch: null };
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  for (const [f, want] of Object.entries(manifest.files)) {
    const p = join(src, f);
    if (!existsSync(p)) { problems.push(`${f} is missing`); continue; }
    if ((await sha256(p)) !== want.sha256) problems.push(`${f} has changed since the backup was made`);
  }

  const scratch = mkdtempSync(join(tmpdir(), 'bytelight-restore-check-'));
  try {
    tar(['-xzf', join(src, 'data-files.tgz')], scratch);
    for (const name of Object.keys(manifest.databases)) copyFileSync(join(src, name), join(scratch, 'data', name));
    for (const [name, { counts }] of Object.entries(manifest.databases)) {
      const got = inspectDb(join(scratch, 'data', name));
      if (got.integrity !== 'ok') problems.push(`${name}: integrity check says ${got.integrity}`);
      for (const [t, n] of Object.entries(counts)) {
        if (got.counts[t] !== n) problems.push(`${name}: ${t} has ${got.counts[t]} rows, the backup recorded ${n}`);
      }
      log(`  ${name}: restores whole (${Object.entries(got.counts).map(([t, n]) => `${n} ${t}`).join(', ')})`);
    }
    if (!('secrets.key' in manifest.files)) problems.push('no secrets.key in this backup: saved keys will come back unset');
  } finally {
    if (!keep) rmSync(scratch, { recursive: true, force: true });
  }
  return { ok: problems.length === 0, problems, scratch: keep ? scratch : null };
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'verify') {
    const dir = rest.find((a) => !a.startsWith('--'));
    if (!dir) throw new Error('usage: npm run backup:verify -- <backup folder>');
    console.log(`Checking ${dir} restores (into a scratch folder; the house is not touched)…`);
    const { ok, problems } = await verify(dir);
    if (ok) console.log('✓ This backup restores whole.');
    else { console.error('✗ This backup has problems:'); for (const p of problems) console.error(`  - ${p}`); process.exitCode = 1; }
    return;
  }
  const i = argv.indexOf('--dest');
  const dest = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && !dest) throw new Error('--dest needs a folder');
  console.log('Backing up the house (safe while it runs)…');
  const { dest: out } = await backup({ dest });
  console.log(`✓ Backed up to ${out}`);
  console.log('  Copy that folder off this machine. Check it with: npm run backup:verify -- ' + out);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(`✗ ${err.message}`); process.exitCode = 1; });
}
