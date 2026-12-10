// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initDb } from './db.js';
import { createDrawer } from './image-gen.js';
import { applyWordSubjects, getDrawerDescription, listDrawerDescriptions, saveDrawerDescription } from './drawer-descriptions.js';

const dir = mkdtempSync(join(tmpdir(), 'bl-drawer-descriptions-'));
let slug = '';
let label = '';
before(() => {
  initDb(join(dir, 'test.db'));
  // This edition ships no built-in drawers, so the test makes its own.
  const first = createDrawer('Teacup');
  slug = first.slug;
  label = first.label;
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('a description saves, reads back trimmed, and a blank one clears it', () => {
  assert.equal(getDrawerDescription(slug), '');
  assert.equal(saveDrawerDescription(slug, '  tall, dark curls, gold chain  '), 'tall, dark curls, gold chain');
  assert.equal(getDrawerDescription(slug), 'tall, dark curls, gold chain');
  assert.equal(listDrawerDescriptions().get(slug), 'tall, dark curls, gold chain');
  assert.equal(saveDrawerDescription(slug, '   '), '');
  assert.equal(getDrawerDescription(slug), '');
});

test('a description is refused for an unknown drawer or when it is too long', () => {
  assert.throws(() => saveDrawerDescription('no-such-drawer', 'hi'), /Drawer not found/);
  assert.throws(() => saveDrawerDescription(slug, 'x'.repeat(1201)), /1,200/);
});

test('with no words picked, the picture is exactly as before: same scene, same photos', () => {
  assert.deepEqual(applyWordSubjects('a scene', [slug], undefined), { scene: 'a scene', subjects: [slug] });
  assert.deepEqual(applyWordSubjects('a scene', [slug], []), { scene: 'a scene', subjects: [slug] });
});

test('words: that person leaves the photo list and their description goes under the scene', () => {
  saveDrawerDescription(slug, 'tall, dark curls, gold chain');
  const out = applyWordSubjects('on a rooftop', [slug, 'someone-else'], [slug]);
  assert.deepEqual(out.subjects, ['someone-else']);
  assert.equal(out.scene, `on a rooftop\n\nWritten subject references (appearance):\n${label}: tall, dark curls, gold chain`);
  const alone = applyWordSubjects('on a rooftop', [slug], [slug]);
  assert.equal(alone.subjects, undefined, 'nobody left to send as photos');
});

test('words are refused for someone not cast, or with no description saved', () => {
  assert.throws(() => applyWordSubjects('x', [], [slug]), /cast as a person/);
  saveDrawerDescription(slug, '');
  assert.throws(() => applyWordSubjects('x', [slug], [slug]), /Save a description/);
});
