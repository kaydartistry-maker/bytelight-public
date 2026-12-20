// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { galleryMediaType } from './image-gen.js';

describe('galleryMediaType', () => {
  it('knows pictures and videos the way the gallery always has', () => {
    assert.equal(galleryMediaType('img_1.png'), 'image');
    assert.equal(galleryMediaType('img_1.WEBP'), 'image');
    assert.equal(galleryMediaType('vid_1.mp4'), 'video');
    assert.equal(galleryMediaType('vid_1.mov'), 'video');
  });

  it('shows the Sound side\'s files as sound', () => {
    assert.equal(galleryMediaType('snd_1.mp3'), 'audio');
    assert.equal(galleryMediaType('snd_1.wav'), 'audio');
    assert.equal(galleryMediaType('snd_1.m4a'), 'audio');
  });

  it('leaves out anything else in the folder (the index, temp files)', () => {
    assert.equal(galleryMediaType('_index.json'), null);
    assert.equal(galleryMediaType('_index.json.tmp'), null);
    assert.equal(galleryMediaType('notes.txt'), null);
  });
});
