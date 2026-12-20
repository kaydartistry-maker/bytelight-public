// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_POSTER } from './VideoThumb';

test('the blank poster is an inline see-through image, so no stand-in glyph or extra request', () => {
  assert.match(BLANK_POSTER, /^data:image\/gif;base64,/);
  const bytes = Buffer.from(BLANK_POSTER.split(',')[1], 'base64');
  assert.equal(bytes.subarray(0, 6).toString('ascii'), 'GIF89a');
  assert.equal(bytes.readUInt16LE(6), 1);
  assert.equal(bytes.readUInt16LE(8), 1);
});
