// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The cast: a shared turn reads every card on the house's brain, so each bio is written once.
import test from 'node:test';
import assert from 'node:assert/strict';

const { mkdtempSync, readFileSync, writeFileSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../../config.js');
// A CLAUDE.md of the test's own, never the house's.
const home = mkdtempSync(join(tmpdir(), 'cast-test-'));
const mdPath = join(home, 'CLAUDE.md');
writeFileSync(mdPath, '# House\n\nNo marks yet.\n');
writeFileSync(join(home, 'config.yaml'), `agent:\n  claude_md_path: "${mdPath}"\n`);
loadConfig(join(home, 'config.yaml'));

const { initDb, getDb } = await import('../db/init.js');
const { renderCastSection, laneIdentityFor } = await import('./lane-identity.js');
const { provisionSessionDir } = await import('./provision.js');
const cards = await import('../identity-cards.js');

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

test('with two or more, every name is there once, bio or no bio, and they answer as each', () => {
  const cards: Array<Record<string, string | null>> = [{}, { teacup: 'Written.', lantern: '   ' }];
  for (const bios of cards) {
    fresh(bios);
    const cast = renderCastSection();
    assert.equal(cast.match(/Teacup/g)?.length, 1);
    assert.equal(cast.match(/Lantern/g)?.length, 1);
    assert.match(cast, /Answer as each of them/);
    assert.match(cast, /in bold with a colon/);
  }
  getDb().prepare("INSERT INTO companions (id, display_name, brain, sort_order) VALUES ('boat', 'Paper Boat', 'house', 3)").run();
  assert.match(renderCastSection(), /^3 companions live/m);
  assert.match(renderCastSection(), /### Paper Boat/);
});

test('a house of one stays one', () => {
  const others = /companions live|each of|all of them|Lantern/;
  fresh({});
  getDb().prepare("DELETE FROM companions WHERE id != 'teacup'").run();
  assert.equal(renderCastSection(), '', 'no card yet: nothing added');
  getDb().prepare("UPDATE companions SET bio = 'Written.' WHERE id = 'teacup'").run();
  assert.match(renderCastSection(), /## Who you are, from your card\n[\s\S]*### Teacup\n\nWritten\./);
  assert.doesNotMatch(renderCastSection(), others);

  const dir = mkdtempSync(join(tmpdir(), 'cast-solo-'));
  provisionSessionDir(dir, null, { laneKey: 'primary', mcpJsonServers: {} });
  assert.doesNotMatch(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), others);
});

test('a room for one of two says who answers; a full room says nothing', async () => {
  const { onlySeatedLine } = await import('../hooks.js');
  const { createThread } = await import('../db.js');
  const { DEFAULT_LOCAL_BRAIN_ID } = await import('../local-brain.js');
  fresh({});
  getDb().prepare("UPDATE companions SET brain = ? WHERE brain = 'house'").run(DEFAULT_LOCAL_BRAIN_ID);
  const room = (id: string, companionIds: [string, ...string[]]) =>
    createThread({ id, name: id, type: 'named', createdAt: new Date().toISOString(), companionIds });
  room('solo-room', ['teacup']);
  room('full-room', ['teacup', 'lantern']);
  assert.equal(onlySeatedLine('solo-room'), 'In this room: Teacup. Only Teacup answers here.');
  assert.equal(onlySeatedLine('full-room'), '');
});

test('the persona blocks are read, never written, by any of this', async () => {
  const { seedDefaultBlocks, getBlock } = await import('../memory-blocks.js');
  fresh({});
  seedDefaultBlocks('Sam', [{ slug: 'teacup', display_name: 'Teacup' }]);
  const before = getBlock('teacup', 'persona');
  renderCastSection();
  provisionSessionDir(mkdtempSync(join(tmpdir(), 'cast-persona-')), null, { laneKey: 'primary', mcpJsonServers: {} });
  assert.deepEqual(getBlock('teacup', 'persona'), before);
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

test('the house writes the cards between the marks, and leaves a CLAUDE.md without marks alone', () => {
  fresh({ teacup: 'Teacup, written.', lantern: 'Lantern, written.' });
  writeFileSync(mdPath, '# House\n\nNo marks yet.\n');
  assert.equal(cards.syncCardsIntoClaudeMd(mdPath), false);
  assert.equal(readFileSync(mdPath, 'utf8'), '# House\n\nNo marks yet.\n');

  writeFileSync(mdPath, `# House\n\nBefore.\n\n${cards.CARDS_START}\nold words\n${cards.CARDS_END}\n\nAfter.\n`);
  assert.equal(cards.syncCardsIntoClaudeMd(mdPath), true);
  const md = readFileSync(mdPath, 'utf8');
  assert.match(md, /Before\.[\s\S]*### Teacup[\s\S]*Lantern, written\.[\s\S]*cards:end[\s\S]*After\./);
  assert.doesNotMatch(md, /old words/);
  assert.equal(cards.syncCardsIntoClaudeMd(mdPath), false, 'nothing changed, nothing written');
});

test('with the cards in CLAUDE.md, lanes add no second copy, and a changed card still recycles', () => {
  fresh({ teacup: 'Teacup, written.', lantern: 'Lantern, written.' });
  writeFileSync(mdPath, `# House\n\n${cards.CARDS_START}\n${cards.CARDS_END}\n`);
  cards.syncCardsIntoClaudeMd(mdPath);

  const shared = mkdtempSync(join(tmpdir(), 'cast-live-primary-'));
  provisionSessionDir(shared, null, { laneKey: 'primary', mcpJsonServers: {} });
  const sharedMd = readFileSync(join(shared, 'CLAUDE.md'), 'utf8');
  assert.doesNotMatch(sharedMd, /Teacup, written\./, 'the walk-up already reads the cards');
  assert.match(sharedMd, /<!-- cards [0-9a-f]{16} -->/);

  const own = mkdtempSync(join(tmpdir(), 'cast-live-teacup-'));
  provisionSessionDir(own, laneIdentityFor('teacup'), { laneKey: 'teacup', mcpJsonServers: {} });
  const ownMd = readFileSync(join(own, 'CLAUDE.md'), 'utf8');
  assert.match(ownMd, /## Your lane: Teacup/);
  assert.doesNotMatch(ownMd, /Teacup, written\./);

  assert.equal(provisionSessionDir(shared, null, { laneKey: 'primary', mcpJsonServers: {} }).templateChanged, false);
  getDb().prepare("UPDATE companions SET bio = 'Teacup, rewritten.' WHERE id = 'teacup'").run();
  assert.equal(provisionSessionDir(shared, null, { laneKey: 'primary', mcpJsonServers: {} }).templateChanged, true);
  writeFileSync(mdPath, '# House\n\nNo marks yet.\n');
});
