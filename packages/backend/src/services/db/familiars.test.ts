// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's storage and tick. Runs on its own in-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb, getDb } from './init.js';
import {
  createFamiliar, getFamiliar, listFamiliars, listFamiliarEvents, tickFamiliars, actOnFamiliar,
  isFamiliarAction, houseHour, setFamiliarRoom, setFamiliarPortrait, getFamiliarPortrait, updateFamiliarCard,
  setFamiliarLoop, getFamiliarLoop, clearFamiliarLoop, setFamiliarLoopsDir, sniffLoopType,
} from './familiars.js';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SETTLE_LINE } from '../familiar-chemistry.js';

initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const count = () => (getDb().prepare('SELECT COUNT(*) AS n FROM familiars').get() as { n: number }).n;

test('a familiar moves in with her card as written, and the diary notes it', () => {
  const f = createFamiliar('owner', {
    name: 'Test Wyrm', species: 'Chance Dragon', gifts: ['Probability Tilt', '', 42 as unknown as string],
    threatLevel: 'VARIABLE', householdNote: 'No further questions.',
  }, { biteChance: 0 }, t0);
  assert.equal(f.name, 'Test Wyrm');
  assert.deepEqual(f.gifts, ['Probability Tilt']);
  assert.equal(f.mood, 'content');
  const ev = listFamiliarEvents(f.id);
  assert.equal(ev[0].kind, 'arrived');
  assert.equal(ev[0].actor, 'owner');
});

test('a lookup that misses answers null and makes nothing', () => {
  const before = count();
  assert.equal(getFamiliar('a-guess'), null);
  assert.equal(getFamiliar(undefined), null);
  assert.equal(actOnFamiliar('a-guess', 'owner', 'feed'), null);
  assert.equal(count(), before);
});

test('six days without a visit: the tick keeps her well, trust intact, and the diary says the house looked after her', () => {
  const f = createFamiliar('owner', { name: 'Left Alone' }, {}, t0);
  getDb().prepare("UPDATE familiars SET chemistry = json_set(chemistry, '$.trust', 0.7) WHERE id = ?").run(f.id);
  let now = t0.getTime();
  for (let i = 0; i < 6 * 24; i++) {
    now += 3_600_000;
    tickFamiliars(new Date(now), 'America/New_York');
  }
  const after = getFamiliar(f.id)!;
  assert.equal(after.chemistry.trust, 0.7);
  for (const n of ['hunger', 'fatigue', 'boredom', 'loneliness'] as const) {
    assert.ok(after.chemistry[n] <= SETTLE_LINE + 1e-9, n);
  }
  const cares = listFamiliarEvents(f.id, 200).filter((e) => e.kind === 'care');
  assert.ok(cares.length > 0);
  assert.ok(cares.every((e) => e.actor === 'house'));
});

test('the tick leaves a familiar alone if she moved less than five minutes ago', () => {
  const f = createFamiliar('owner', { name: 'Just Ticked' }, {}, t0);
  const r = tickFamiliars(new Date(t0.getTime() + 60_000));
  assert.equal(getFamiliar(f.id)!.tickedAt, t0.toISOString());
  assert.ok(r.ticked >= 0);
});

test('an action lands on the body, names who did it, and reports how it landed', () => {
  const f = createFamiliar('owner', { name: 'Biter' }, { biteChance: 1 }, t0);
  const r = actOnFamiliar(f.id, 'birch', 'boop', { now: new Date(t0.getTime() + 60_000), roll: 0 })!;
  assert.equal(r.outcome, 'bit');
  assert.equal(r.event.actor, 'birch');
  assert.equal(r.event.kind, 'boop');
  assert.equal(r.event.detail.outcome, 'bit');
  const fed = actOnFamiliar(f.id, 'owner', 'feed', { now: new Date(t0.getTime() + 120_000), roll: 0.9 })!;
  assert.ok(fed.familiar.chemistry.hunger < r.familiar.chemistry.hunger + 1e-9);
});

test('only the five actions are actions', () => {
  for (const a of ['feed', 'cuddle', 'play', 'talk', 'boop']) assert.ok(isFamiliarAction(a));
  for (const a of ['kick', '', null, 'FEED']) assert.ok(!isFamiliarAction(a));
});

test('the house clock reads the house timezone', () => {
  assert.equal(houseHour(new Date('2026-12-05T05:00:00Z'), 'America/New_York'), 0);
  assert.equal(houseHour(new Date('2026-12-05T05:00:00Z'), 'Not/AZone'), 5);
});

test('familiars list in the order they arrived', () => {
  const names = listFamiliars().map((f) => f.name);
  assert.equal(names[0], 'Test Wyrm');
});

test('a familiar goes by her own mood words, and by another name when wired', () => {
  const f = createFamiliar('owner', { name: 'Wolf' }, {}, t0, {
    flair: { moodWords: { content: 'calm', bogus: 'x' } as never, moodNames: { wired: 'Zoom Fang' }, pronoun: 'she' },
  });
  assert.equal(f.moodWord, 'calm');
  assert.equal(f.shownName, 'Wolf');
  getDb().prepare("UPDATE familiars SET chemistry = json_set(chemistry, '$.joy', 0.95, '$.fatigue', 0.05) WHERE id = ?").run(f.id);
  const wired = getFamiliar(f.id)!;
  assert.equal(wired.mood, 'wired');
  assert.equal(wired.shownName, 'Zoom Fang');
  assert.equal(wired.flair.moodWords && 'bogus' in wired.flair.moodWords, false);
});

test('her room takes a name and two real colours, and nothing else', () => {
  const f = createFamiliar('owner', { name: 'Roomy', habitat: 'The Moss Alcove' }, {}, t0);
  const r = setFamiliarRoom(f.id, { roomColors: ['#1A2B3C', 'red', '#ffffff', '#000000'] })!;
  assert.equal(r.habitat, 'The Moss Alcove');
  assert.deepEqual(r.roomColors, ['#1a2b3c', '#ffffff']);
  assert.equal(setFamiliarRoom('nobody', { habitat: 'x' }), null);
});

test('a portrait must really be an image; a real one hangs and reads back', () => {
  const f = createFamiliar('owner', { name: 'Painted' }, {}, t0);
  assert.throws(() => setFamiliarPortrait(f.id, Buffer.from('<svg onload=alert(1)>')));
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const hung = setFamiliarPortrait(f.id, png)!;
  assert.ok(hung.portraitAt);
  assert.equal(getFamiliarPortrait(f.id)!.type, 'image/png');
});

test('a card edit changes only what it names, and never the body', () => {
  const f = createFamiliar('owner', { name: 'Edit Me', species: 'Wyrm' }, {}, t0);
  const before = f.chemistry;
  const e = updateFamiliarCard(f.id, { aka: 'The Horror Bean' })!;
  assert.equal(e.aka, 'The Horror Bean');
  assert.equal(e.species, 'Wyrm');
  assert.deepEqual(e.chemistry, before);
});

test('every action leaves a line in the diary in her own name and offering', () => {
  const f = createFamiliar('owner', { name: 'Bramble', favoriteOffering: 'apple slices' }, {}, t0, { flair: { pronoun: 'he' } });
  const r = actOnFamiliar(f.id, 'owner', 'feed', { now: new Date(t0.getTime() + 60_000), roll: 0.5, lineRoll: 0 })!;
  assert.match(r.line, /^Bramble .*apple slices/);
  assert.equal(listFamiliarEvents(f.id)[0].detail.line, r.line);
});

test('a moving loop hangs, replaces the old one on disk, and comes down again', () => {
  const dir = mkdtempSync(join(tmpdir(), 'familiar-loops-'));
  setFamiliarLoopsDir(dir);
  const f = createFamiliar('owner', { name: 'Loop Sprite' }, {}, t0);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(32)]);
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]);
  assert.equal(sniffLoopType(mp4), 'video/mp4');
  assert.equal(sniffLoopType(gif), 'image/gif');
  assert.equal(sniffLoopType(Buffer.from('not a picture at all')), null);

  const a = setFamiliarLoop(f.id, mp4, t0)!;
  assert.equal(a.loopType, 'video/mp4');
  assert.ok(a.loopAt);
  const first = getFamiliarLoop(f.id)!;
  assert.ok(existsSync(first.path));

  const b = setFamiliarLoop(f.id, gif, new Date(t0.getTime() + 1000))!;
  assert.equal(b.loopType, 'image/gif');
  assert.ok(!existsSync(first.path), 'the old clip is cleared away');
  assert.equal(readdirSync(dir).length, 1);

  assert.throws(() => setFamiliarLoop(f.id, Buffer.from('plain text, not a loop')));
  const c = clearFamiliarLoop(f.id)!;
  assert.equal(c.loopAt, null);
  assert.equal(getFamiliarLoop(f.id), null);
  assert.equal(readdirSync(dir).length, 0);
  assert.equal(setFamiliarLoop('a-guess', gif), null);
});
