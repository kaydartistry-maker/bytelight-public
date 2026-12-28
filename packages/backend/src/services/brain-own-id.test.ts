// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A house set up under a companion's name: its brain gets an id of its own.
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type Database from 'better-sqlite3';
import { getBytelightConfig, loadConfig } from '../config.js';
import { createMessage, createThread } from './db.js';
import { getDb } from './db/init.js';
import { openPairHouse } from '../test-support/pair-house.js';
import { giveBrainItsOwnId, yamlWithBrain } from './brain-own-id.js';

const dir = mkdtempSync(join(tmpdir(), 'brain-own-id-'));
const YAML = join(dir, 'bytelight.yaml');
const TEXT = '# mine\nidentity:\n  user_name: "Sam"   # me\n  local_brain_id: "teacup"\n  residents:\n    - name: "Teacup"\n';
let db: Database.Database;
let n = 0;
/** The loader keeps the first config it reads, so the tests read the file's id back themselves. */
const readBack = () => { getBytelightConfig().identity.local_brain_id = /local_brain_id: ["']?([^"'\s]+)/.exec(readFileSync(YAML, 'utf8'))![1]; };
const fix = () => giveBrainItsOwnId(db, YAML, readBack);
const say = (companionId: string | undefined, metadata?: Record<string, unknown>, role: 'companion' | 'user' = 'companion') => {
  const id = `m${++n}`;
  createMessage({ id, threadId: 'home', role, content: 'hi', createdAt: new Date().toISOString(), companionId, metadata });
  return id;
};
const by = (id: string) => (db.prepare('SELECT companion_id FROM messages WHERE id = ?').get(id) as { companion_id: string | null }).companion_id;
const brains = () => (db.prepare('SELECT DISTINCT brain FROM companions ORDER BY brain').all() as Array<{ brain: string }>).map((r) => r.brain);

beforeEach(() => {
  writeFileSync(YAML, TEXT);
  chmodSync(YAML, 0o600);
  loadConfig(YAML);
  readBack();
  openPairHouse([['teacup', 'Teacup'], ['lantern', 'Lantern']]);
  db = getDb();
  db.prepare("UPDATE companions SET brain = 'teacup'").run();
  createThread({ id: 'home', name: 'Home', type: 'named', createdAt: new Date().toISOString(), companionIds: ['teacup', 'lantern'] });
});
afterEach(() => { delete process.env.BYTELIGHT_LOCAL_BRAIN_ID; });

test('shared replies stop being one companion, and their own stay theirs', () => {
  const shared = say('teacup', { lane: 'claude-cli:primary' });
  const own = say('teacup', { lane: 'claude-cli:teacup' });
  const plain = say('teacup');
  const other = say('lantern', { lane: 'claude-cli:lantern' });
  const hers = say(undefined, undefined, 'user');
  assert.equal(fix(), 'teacup-house');
  assert.deepEqual([shared, own, plain, other, hers].map(by), ['teacup-house', 'teacup', 'teacup', 'lantern', null]);
  assert.deepEqual(brains(), ['teacup-house']);
  assert.equal(readFileSync(YAML, 'utf8'), TEXT.replace('"teacup"', '"teacup-house"'), 'one word of the yaml changes');
  assert.equal(statSync(YAML).mode & 0o777, 0o600);
});

test("the house's engine choice follows it", () => {
  db.prepare(`INSERT INTO companion_settings (companion_id, tier, provider_id, model_id, scope, is_default, created_at, updated_at)
    VALUES ('teacup', 'interactive', 'claude-cli', 'x', 'companion', 0, '', '')`).run();
  fix();
  assert.deepEqual(db.prepare('SELECT companion_id FROM companion_settings').all(), [{ companion_id: 'teacup-house' }]);
});

test('every other house is left exactly as it is', () => {
  for (const id of ['"my-place"', "'my-place'", 'my-place']) {
    writeFileSync(YAML, TEXT.replace('"teacup"', id));
    readBack();
    const was = readFileSync(YAML, 'utf8');
    assert.equal(fix(), null);
    assert.equal(readFileSync(YAML, 'utf8'), was);
    assert.deepEqual(brains(), ['teacup']);
  }
  process.env.BYTELIGHT_LOCAL_BRAIN_ID = 'teacup';
  assert.equal(fix(), null, 'an id from the environment is not ours to change');
});

test('if the yaml cannot be written, nothing changes anywhere', () => {
  const shared = say('teacup', { lane: 'claude-cli:primary' });
  chmodSync(dir, 0o500);
  try { assert.throws(() => fix()); } finally { chmodSync(dir, 0o700); }
  assert.equal(by(shared), 'teacup');
  assert.deepEqual(brains(), ['teacup']);
  assert.equal(readFileSync(YAML, 'utf8'), TEXT);
});

test('it happens once', () => {
  assert.equal(fix(), 'teacup-house');
  assert.equal(getBytelightConfig().identity.local_brain_id, 'teacup-house');
  assert.equal(fix(), null);
});

test('only the line in use is rewritten', () => {
  assert.equal(yamlWithBrain('identity:\n  user_name: "x"\n', 'teacup', 't'), null);
  assert.equal(yamlWithBrain('  local_brain_id: teacup # why\n', 'teacup', 't'), '  local_brain_id: "t" # why\n');
});
