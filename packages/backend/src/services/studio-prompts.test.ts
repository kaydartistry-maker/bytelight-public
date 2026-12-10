// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { enhanceInstruction, parsePromptGame, promptGameInstruction, StudioPromptError } from './studio-prompts.js';

test('prompt game: asks for three comma-style prompts that use all her words, with her look as context only', () => {
  const text = promptGameInstruction('celadon, lunaria, tarnished silver', 'deep velvet shadows, film grain');
  assert.match(text, /short descriptive phrases joined by commas/);
  assert.match(text, /JSON array of exactly three strings/);
  assert.match(text, /Work every one of the supplied words into each prompt/);
  assert.match(text, /<user-material>celadon, lunaria, tarnished silver<\/user-material>/);
  assert.match(text, /<look>deep velvet shadows, film grain<\/look>/);
  assert.doesNotMatch(promptGameInstruction('moth'), /<look>/, 'no look picked, no look line');
  assert.throws(() => promptGameInstruction('   '), StudioPromptError);
});

test('prompt game: three different prompts come back; anything else asks her to try again', () => {
  assert.deepEqual(parsePromptGame('["a moth, silver", "lunaria, altar", "celadon sea, dusk"]'), ['a moth, silver', 'lunaria, altar', 'celadon sea, dusk']);
  assert.deepEqual(parsePromptGame('```json\n["a", "b", "c"]\n```'), ['a', 'b', 'c']);
  assert.throws(() => parsePromptGame('not json'), /Try again/);
  assert.throws(() => parsePromptGame('["one", "two"]'), /Try again/);
  assert.throws(() => parsePromptGame('["same", "Same", "other"]'), /Try again/, 'three must be different');
  assert.throws(() => parsePromptGame('["a moth --ar 2:3", "b", "c"]'), /Try again/, 'no render flags');
});

test('enhance: keeps her scene, adds detail, and never adds a style of its own on top of her look', () => {
  const text = enhanceInstruction('A lantern on a rooftop at night', 'opal sheen, soft grain');
  assert.match(text, /Do not name an art style, medium, artist, film stock or rendering technique/);
  assert.doesNotMatch(text, /lighting, atmosphere, style,/, 'style is no longer on the list of things to add');
  assert.match(text, /<look>opal sheen, soft grain<\/look>/);
  assert.match(text, /Expand this prompt:\nA lantern on a rooftop at night$/);
  assert.throws(() => enhanceInstruction(''), StudioPromptError);
});
