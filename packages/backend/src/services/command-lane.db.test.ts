// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * /model's write against a real (temporary) database: the thread row it
 * writes is what the dispatch resolver then picks, an effort already chosen
 * for the thread survives, and the house-wide default is never touched.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'command-lane-db-'));
process.env.RESONANT_HOME = tmpRoot;

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { initDb, createThread, getDb } from './db.js';
import { getBytelightConfig, loadConfig } from '../config.js';
import { getCompanionSetting, upsertCompanionSetting } from './db/companion-settings.js';
import { resolveCommandLane, writeThreadModelSetting, sharedLaneCompanionId } from './command-lane.js';

const THREAD = 'palette-thread';

before(() => {
  loadConfig(join(tmpRoot, 'bytelight.yaml'));
  initDb(join(tmpRoot, 'palette.db'));
  getDb().prepare('INSERT INTO companions (id, display_name, brain, slug, sort_order) VALUES (?, ?, ?, ?, 0)')
    .run('lantern', 'Lantern', sharedLaneCompanionId(), 'lantern');
  createThread({ id: THREAD, name: 'palette', type: 'named', createdAt: new Date().toISOString(), companionIds: ['lantern'] });
});

test('writeThreadModelSetting: the resolver picks the new thread row; the house default stays put', () => {
  const houseBefore = getBytelightConfig().agent.model;
  writeThreadModelSetting(THREAD, 'claude-cli', 'claude-fable-5-2');
  const lane = resolveCommandLane(THREAD);
  assert.ok(lane);
  assert.equal(lane.runtime, 'claude-cli');
  assert.equal(lane.model, 'claude-fable-5-2');
  assert.equal(lane.heartbeatSessionKey, 'primary');
  assert.equal(getBytelightConfig().agent.model, houseBefore);
  // Another thread still resolves to the house default.
  assert.notEqual(resolveCommandLane('some-other-thread')?.model, 'claude-fable-5-2');
});

test('writeThreadModelSetting keeps an effort already chosen for the thread', () => {
  upsertCompanionSetting({
    companionId: sharedLaneCompanionId(),
    tier: 'interactive',
    scope: 'thread',
    threadId: THREAD,
    providerId: 'claude',
    modelId: 'claude-opus-5-5',
    thinkingEffort: 'high',
  });
  writeThreadModelSetting(THREAD, 'claude', 'claude-opus-5');
  const row = getCompanionSetting({ companionId: sharedLaneCompanionId(), tier: 'interactive', scope: 'thread', threadId: THREAD });
  assert.equal(row?.model_id, 'claude-opus-5');
  assert.equal(row?.provider_id, 'claude');
  assert.equal(row?.thinking_effort, 'high');
});
