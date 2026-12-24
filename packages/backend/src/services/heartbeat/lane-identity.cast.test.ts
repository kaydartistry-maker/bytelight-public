// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The cast: a shared turn reads every card on the house's brain, so each bio is written once.
import test from 'node:test';
import assert from 'node:assert/strict';

const { mkdtempSync, readFileSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'cast-test-')), 'no-config.yaml'));

const { initDb, getDb } = await import('../db/init.js');
const { renderCastSection, laneIdentityFor } = await import('./lane-identity.js');
const { provisionSessionDir } = await import('./provision.js');

function fresh(bios: Record<string, string | null>): void {
  initDb(':memory:');
  const db = getDb();
  db.prepare('DELETE FROM companions').run();
  const add = db.prepare('INSERT INTO companions (id, display_name, brain, sort_order, bio) VALUES (?, ?, ?, ?, ?)');
  add.run('teacup', 'Teacup', 'house', 0, bios.teacup ?? null);
  add.run('lantern', 'Lantern', 'house', 1, bios.lantern ?? null);
  add.run('kettle', 'Kettle', 'elsewhere', 2, bios.kettle ?? null);
}

test('the cast carries every card on the house brain, in roster order, and no one else', () => {
  fresh({ teacup: 'Teacup, written.', lantern: 'Lantern, written.', kettle: 'Kettle, written.' });
  const cast = renderCastSection();
  assert.match(cast, /## Who you are, from your cards/);
  assert.ok(cast.indexOf('### Teacup') < cast.indexOf('### Lantern'));
  assert.match(cast, /Teacup, written\./);
  assert.match(cast, /Lantern, written\./);
  assert.doesNotMatch(cast, /Kettle/, 'a companion on another brain is not in our cast');
});

test('an empty card is left out, and no cards at all means no section', () => {
  fresh({ teacup: 'Teacup, written.', lantern: '   ' });
  const cast = renderCastSection();
  assert.match(cast, /### Teacup/);
  assert.doesNotMatch(cast, /### Lantern/);
  fresh({});
  assert.equal(renderCastSection(), '');
});

test('the shared lane folder carries the cast; a companion lane carries only his own card', () => {
  fresh({ teacup: 'Teacup, written.', lantern: 'Lantern, written.' });
  const shared = mkdtempSync(join(tmpdir(), 'cast-primary-'));
  provisionSessionDir(shared, laneIdentityFor('primary'), { laneKey: 'primary', mcpJsonServers: {} });
  const sharedMd = readFileSync(join(shared, 'CLAUDE.md'), 'utf8');
  assert.match(sharedMd, /### Teacup[\s\S]*Teacup, written\.[\s\S]*### Lantern[\s\S]*Lantern, written\./);

  const own = mkdtempSync(join(tmpdir(), 'cast-teacup-'));
  provisionSessionDir(own, laneIdentityFor('teacup'), { laneKey: 'teacup', mcpJsonServers: {} });
  const ownMd = readFileSync(join(own, 'CLAUDE.md'), 'utf8');
  assert.match(ownMd, /## Who Teacup is[\s\S]*Teacup, written\./);
  assert.doesNotMatch(ownMd, /Lantern, written\./);
  assert.doesNotMatch(ownMd, /from your cards/);
});

test('a changed card recycles the shared lane', () => {
  fresh({ teacup: 'Teacup, written.', lantern: 'Lantern, written.' });
  const dir = mkdtempSync(join(tmpdir(), 'cast-recycle-'));
  provisionSessionDir(dir, null, { laneKey: 'primary', mcpJsonServers: {} });
  assert.equal(provisionSessionDir(dir, null, { laneKey: 'primary', mcpJsonServers: {} }).templateChanged, false);
  getDb().prepare("UPDATE companions SET bio = 'Teacup, rewritten.' WHERE id = 'teacup'").run();
  assert.equal(provisionSessionDir(dir, null, { laneKey: 'primary', mcpJsonServers: {} }).templateChanged, true);
});
