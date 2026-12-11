// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, existsSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { isResizable, parseThumbWidth, thumbnailFor } from './image-thumbs.js';

const dir = mkdtempSync(join(tmpdir(), 'thumbs-test-'));

async function bigPng(name: string): Promise<string> {
  const p = join(dir, name);
  await sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 200, g: 40, b: 60 } } }).png().toFile(p);
  return p;
}

test('only the widths the phone asks for are made; anything else means the original', () => {
  assert.equal(parseThumbWidth('256'), 256);
  assert.equal(parseThumbWidth('480'), 480);
  assert.equal(parseThumbWidth('768'), 768);
  assert.equal(parseThumbWidth('100'), null);
  assert.equal(parseThumbWidth('99999'), null);
  assert.equal(parseThumbWidth(undefined), null);
  assert.equal(parseThumbWidth(['480']), null);
});

test('stills shrink; gifs and videos keep their motion', () => {
  assert.equal(isResizable('a.PNG'), true);
  assert.equal(isResizable('a.jpg'), true);
  assert.equal(isResizable('a.webp'), true);
  assert.equal(isResizable('a.gif'), false);
  assert.equal(isResizable('a.mp4'), false);
});

test('a small copy is made once, is much smaller, and the original is untouched', async () => {
  const original = await bigPng('big.png');
  const before = statSync(original);
  const out = join(dir, 'cache');
  const small = await thumbnailFor(original, 480, out);
  assert.ok(small && existsSync(small));
  const meta = await sharp(small!).metadata();
  assert.equal(meta.width, 480);
  assert.equal(meta.format, 'webp');
  assert.ok(statSync(small!).size < before.size);
  assert.equal(statSync(original).mtimeMs, before.mtimeMs, 'original not rewritten');
  const again = await thumbnailFor(original, 480, out);
  assert.equal(again, small, 'second ask reuses the copy');
  assert.equal(statSync(again!).mtimeMs, statSync(small!).mtimeMs);
});

test('never wider than the original, and a gif gets no copy', async () => {
  const p = join(dir, 'tiny.png');
  await sharp({ create: { width: 200, height: 100, channels: 3, background: '#000' } }).png().toFile(p);
  const small = await thumbnailFor(p, 768, join(dir, 'cache2'));
  assert.equal((await sharp(small!).metadata()).width, 200);
  const gif = join(dir, 'x.gif');
  writeFileSync(gif, 'GIF89a');
  assert.equal(await thumbnailFor(gif, 256, join(dir, 'cache3')), null);
});
