// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reactionLine, careLine } from './familiar-lines.js';
import { ACTIONS, NEEDS } from './familiar-chemistry.js';

test('every action and outcome has a line, with no placeholder left showing', () => {
  for (const a of ACTIONS) {
    for (const o of ['loved', 'tolerated', 'refused', 'bit'] as const) {
      for (const roll of [0, 0.5, 0.99]) {
        const line = reactionLine(a, o, { name: 'Bram', pronoun: 'he' }, roll);
        assert.ok(!/[{}]/.test(line), line);
        assert.ok(line.length > 5);
      }
    }
  }
});

test('pronouns land, and a familiar with none is they', () => {
  assert.match(reactionLine('cuddle', 'tolerated', { name: 'Quill', pronoun: 'she' }, 0), /She is counting/);
  assert.match(reactionLine('cuddle', 'tolerated', { name: 'Sprocket' }, 0), /They are counting/);
});

test('the house care lines never scold', () => {
  for (const n of NEEDS) {
    const line = careLine(n, { name: 'Moth', offering: 'shiny buttons' });
    assert.ok(!/neglect|alone|forgot|abandon|starv|miss(ed)? you/i.test(line), line);
  }
  assert.match(careLine('hunger', { name: 'Moth', offering: 'shiny buttons' }), /shiny buttons/);
});

test("a familiar's own lines win over the house lines", () => {
  const lines = { 'cuddle.tolerated': ['{name} wraps one arm around your wrist.'] };
  assert.equal(reactionLine('cuddle', 'tolerated', { name: 'Quill', pronoun: 'she', lines }, 0.7), 'Quill wraps one arm around your wrist.');
  assert.match(reactionLine('boop', 'refused', { name: 'Quill', pronoun: 'she', lines }, 0), /Quill/);
});
