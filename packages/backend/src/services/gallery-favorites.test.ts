// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGalleryFavorites } from './gallery-favorites.js';

describe('gallery favorites', () => {
  it('keeps real file names once each, and drops anything else', () => {
    assert.deepEqual(cleanGalleryFavorites(['snd_1.mp3', 'vid_2.mp4', 'snd_1.mp3', '../etc/passwd', 42, '', 'a b.png']), ['snd_1.mp3', 'vid_2.mp4']);
    assert.deepEqual(cleanGalleryFavorites('snd_1.mp3'), []);
    assert.equal(cleanGalleryFavorites(Array.from({ length: 6000 }, (_, i) => `img_${i}.png`)).length, 5000);
  });
});
