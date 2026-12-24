// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// An artifact's saved space: its own keys only, small on purpose, gone with the artifact.
import test from 'node:test';
import assert from 'node:assert/strict';

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'artifact-data-test-')), 'no-config.yaml'));

const { initDb, getDb } = await import('./init.js');
const data = await import('./artifact-data.js');

function fresh(): void {
  initDb(':memory:');
  const add = getDb().prepare("INSERT INTO artifacts (id, name, code, created_at, updated_at) VALUES (?, ?, 'function App(){}', 'now', 'now')");
  add.run('teacup', 'Teacup');
  add.run('lantern', 'Lantern');
}

test('a page saves, loads, lists and removes its own values', () => {
  fresh();
  assert.equal(data.loadArtifactValue('teacup', 'score'), null);
  data.saveArtifactValue('teacup', 'score', 12);
  data.saveArtifactValue('teacup', 'doors', { opened: [1, 2, 3] });
  data.saveArtifactValue('teacup', 'score', 13);
  assert.equal(data.loadArtifactValue('teacup', 'score'), 13);
  assert.deepEqual(data.loadArtifactValue('teacup', 'doors'), { opened: [1, 2, 3] });
  assert.deepEqual(data.listArtifactKeys('teacup').sort(), ['doors', 'score']);
  assert.deepEqual(data.listArtifactKeys('lantern'), [], 'another page sees nothing of it');
  data.removeArtifactValue('teacup', 'score');
  assert.equal(data.loadArtifactValue('teacup', 'score'), null);
});

test('it refuses what does not fit', () => {
  fresh();
  assert.throws(() => data.saveArtifactValue('nobody', 'k', 1), data.ArtifactDataRefused);
  assert.throws(() => data.saveArtifactValue('teacup', '', 1), data.ArtifactDataRefused);
  assert.throws(() => data.saveArtifactValue('teacup', 'k'.repeat(121), 1), data.ArtifactDataRefused);
  assert.throws(() => data.saveArtifactValue('teacup', 'k', undefined), data.ArtifactDataRefused);
  assert.throws(() => data.saveArtifactValue('teacup', 'big', 'x'.repeat(100_001)), data.ArtifactDataRefused);
  for (let i = 0; i < data.ARTIFACT_KEYS_MAX; i++) data.saveArtifactValue('teacup', `k${i}`, i);
  assert.throws(() => data.saveArtifactValue('teacup', 'one-more', 1), data.ArtifactDataRefused);
  data.saveArtifactValue('teacup', 'k0', 'overwrite is fine at the cap');
});

test('a deleted artifact takes its saved space with it', () => {
  fresh();
  data.saveArtifactValue('teacup', 'a', 1);
  data.saveArtifactValue('lantern', 'a', 2);
  data.forgetArtifactData('teacup');
  assert.deepEqual(data.listArtifactKeys('teacup'), []);
  assert.equal(data.loadArtifactValue('lantern', 'a'), 2);
});
