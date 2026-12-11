// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FACE_TRANSPLANT_PROMPT, SMASH_PROMPT, closestSize, transformGuidance, transformPrompt } from './spellbook-transform.js';

test('face transplant: one face needs no who-goes-where; the fixed words go as written', () => {
  assert.equal(transformPrompt('face-transplant', { faces: 1 }), FACE_TRANSPLANT_PROMPT);
  assert.match(FACE_TRANSPLANT_PROMPT, /The person is new; the artwork is not\./);
});

test('face transplant: two or three faces need a who-goes-where line; four is too many', () => {
  assert.throws(() => transformPrompt('face-transplant', { faces: 2 }), /who goes where/);
  assert.doesNotThrow(() => transformPrompt('face-transplant', { faces: 3, assignments: 'left: Teacup, middle: Lantern, right: me' }));
  assert.throws(() => transformPrompt('face-transplant', { faces: 4, assignments: 'x' }), /one to 3 faces/);
  assert.throws(() => transformPrompt('face-transplant', { faces: 0 }), /one to 3 faces/);
});

test('face transplant: extra changes ride along as exceptions, after the fixed words', () => {
  const p = transformPrompt('face-transplant', { faces: 1, extraChanges: 'make her hair red' });
  assert.ok(p.startsWith(FACE_TRANSPLANT_PROMPT));
  assert.match(p, /EXTRA EDITS[\s\S]*make her hair red$/);
});

test('the picture order is spelled out: base first, then each face, then who goes where', () => {
  const g = transformGuidance('face-transplant', { faces: 3, assignments: 'left: Teacup, middle: Lantern, right: me' });
  assert.match(g, /Image 1 is the artwork being edited\./);
  assert.match(g, /Image 2 is the likeness guide for the first person\./);
  assert.match(g, /Image 3 is the likeness guide for the second person\./);
  assert.match(g, /Image 4 is the likeness guide for the third person\./);
  assert.match(g, /WHO GOES WHERE\nleft: Teacup, middle: Lantern, right: me/);
  assert.doesNotMatch(transformGuidance('face-transplant', { faces: 1 }), /Image 3/);
});

test('smash & mash: two equal parents, and no who-goes-where or extra changes', () => {
  assert.equal(transformPrompt('smash'), SMASH_PROMPT);
  assert.match(transformGuidance('smash'), /Image 1, then Image 2\. Both are equal parents/);
  assert.throws(() => transformPrompt('smash', { extraChanges: 'red hair' }), /Face transplant only/);
});

test('the finished picture takes the dropped picture\'s shape', () => {
  assert.equal(closestSize(1000, 1000), 'square');
  assert.equal(closestSize(1080, 1920), '9:16');
  assert.equal(closestSize(1920, 1080), '16:9');
  assert.equal(closestSize(800, 1000), '4:5');
});
