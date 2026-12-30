// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/** Sticker files stay strictly inside the stickers folder. */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_ROOT } from '../config.js';
import { deleteStickerFile, deleteStickerPackFiles, ensureStickerPackDir, writeStickerFile } from './sticker-admin.js';

const root = join(DATA_ROOT, 'stickers');

it('writes and deletes inside a pack', () => {
  writeStickerFile('teacup', 'a.png', Buffer.from('x'));
  assert.ok(existsSync(join(root, 'teacup', 'a.png')));
  deleteStickerFile('teacup', 'a.png');
  assert.ok(!existsSync(join(root, 'teacup', 'a.png')));
  deleteStickerPackFiles('teacup');
  assert.ok(!existsSync(join(root, 'teacup')));
});

it('refuses the stickers folder itself, a parent, and a neighbour that starts the same', () => {
  const neighbour = join(DATA_ROOT, 'stickers-old');
  mkdirSync(neighbour, { recursive: true });
  writeFileSync(join(neighbour, 'keep.png'), 'x');
  mkdirSync(root, { recursive: true });
  for (const bad of ['', '.', '..', '../stickers-old', '/tmp']) {
    assert.throws(() => deleteStickerPackFiles(bad), /Invalid sticker path/, bad);
    assert.throws(() => ensureStickerPackDir(bad), /Invalid sticker path/, bad);
  }
  assert.throws(() => writeStickerFile('..', 'stickers-old/new.png', Buffer.from('x')), /Invalid sticker path/);
  assert.throws(() => deleteStickerFile('../stickers-old', 'keep.png'), /Invalid sticker path/);
  assert.ok(existsSync(join(neighbour, 'keep.png')));
  assert.ok(existsSync(root));
});
