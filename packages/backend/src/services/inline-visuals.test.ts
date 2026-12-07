// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import {
  MAX_FRAMES_PER_VISUAL,
  describeInlineVisuals,
  fileToVisualImages,
  fetchGifBytes,
  findInlineVisualRefs,
  isAllowedGifUrl,
  MAX_GIF_BYTES,
  inlineVisualImages,
  pickFrameIndexes,
  resolveInlineVisuals,
  type InlineVisualLookups,
} from './inline-visuals.js';
import { attachImagesToLatestUserMessage } from './agent/attachment-images.js';

async function stillPng(dir: string, name: string, rgb: [number, number, number]): Promise<string> {
  const path = join(dir, name);
  const buf = await sharp({ create: { width: 32, height: 32, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();
  writeFileSync(path, buf);
  return path;
}

/** A GIF whose frames are solid colours, so a frame can be told apart by its colour. */
async function animatedGif(dir: string, name: string, colours: Array<[number, number, number]>): Promise<string> {
  const size = 16;
  const raw = Buffer.alloc(size * size * 3 * colours.length);
  colours.forEach(([r, g, b], frame) => {
    for (let px = 0; px < size * size; px += 1) {
      const at = (frame * size * size + px) * 3;
      raw[at] = r; raw[at + 1] = g; raw[at + 2] = b;
    }
  });
  const path = join(dir, name);
  const buf = await sharp(raw, { raw: { width: size, height: size * colours.length, channels: 3, pageHeight: size } })
    .gif({ delay: colours.map(() => 100) })
    .toBuffer();
  writeFileSync(path, buf);
  return path;
}

async function dominantColour(image: { base64: string }): Promise<[number, number, number]> {
  const { dominant } = await sharp(Buffer.from(image.base64, 'base64')).stats();
  return [dominant.r, dominant.g, dominant.b];
}

function near(actual: number, expected: number, slack = 40): boolean {
  return Math.abs(actual - expected) <= slack;
}

describe('stickers and custom emoji become pictures at the front door', () => {
  test('finds known stickers and emoji in typed order and ignores unknown ones', () => {
    const lookups: InlineVisualLookups = {
      stickerPath: (pack, name) => (pack === 'cats' && name === 'wave' ? '/s/wave.png' : null),
      emojiPath: (name) => (name === 'panda' ? '/e/panda.png' : null),
    };
    const refs = findInlineVisualRefs('hi :panda: look :cats_wave: and :nope_nothing: :panda:', lookups);
    assert.deepEqual(refs.map((r) => [r.kind, r.ref, r.path]), [
      ['emoji', ':panda:', '/e/panda.png'],
      ['sticker', ':cats_wave:', '/s/wave.png'],
    ]);
  });

  test('a sticker whose own name has underscores is still found', () => {
    const lookups: InlineVisualLookups = {
      stickerPath: (pack, name) => (pack === 'Operator' && name === 'heart_hands' ? '/tmp/heart_hands.png' : null),
      emojiPath: () => null,
    };
    const refs = findInlineVisualRefs('look :Operator_heart_hands:', lookups);
    assert.equal(refs.length, 1);
    assert.equal(refs[0].ref, ':Operator_heart_hands:');
    assert.equal(refs[0].path, '/tmp/heart_hands.png');
  });

  test('a lookup that throws leaves the message as text', () => {
    const lookups: InlineVisualLookups = {
      stickerPath: () => { throw new Error('db closed'); },
      emojiPath: () => { throw new Error('db closed'); },
    };
    assert.deepEqual(findInlineVisualRefs(':cats_wave: :panda:', lookups), []);
  });

  test('a still sticker is handed over as its own file, untouched', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-'));
    const path = await stillPng(dir, 'wave.png', [200, 30, 30]);
    const opened = await fileToVisualImages(path, MAX_FRAMES_PER_VISUAL);
    assert.ok(opened);
    assert.equal(opened.animated, false);
    assert.equal(opened.images.length, 1);
    assert.equal(opened.images[0].mimeType, 'image/png');
  });

  test('a large still is cut down to frame size before it is handed over', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-big-'));
    const path = join(dir, 'big.png');
    writeFileSync(path, await sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 200, g: 40, b: 90 } } }).png().toBuffer());
    const opened = await fileToVisualImages(path, MAX_FRAMES_PER_VISUAL);
    assert.ok(opened);
    assert.equal(opened.images.length, 1);
    assert.equal(opened.animated, false);
    assert.equal(opened.images[0].mimeType, 'image/png');
    const meta = await sharp(Buffer.from(opened.images[0].base64, 'base64')).metadata();
    assert.ok((meta.width ?? 0) <= 512 && (meta.height ?? 0) <= 512, `got ${meta.width}x${meta.height}`);
    assert.equal(meta.width, 512);
  });

  test('an animated one is opened into frames in time order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-'));
    const colours: Array<[number, number, number]> = [
      [255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255],
    ];
    const path = await animatedGif(dir, 'spin.gif', colours);
    const opened = await fileToVisualImages(path, MAX_FRAMES_PER_VISUAL);
    assert.ok(opened);
    assert.equal(opened.animated, true);
    assert.equal(opened.totalFrames, 6);
    assert.equal(opened.images.length, MAX_FRAMES_PER_VISUAL);
    assert.ok(opened.images.every((i) => i.mimeType === 'image/png'));
    const first = await dominantColour(opened.images[0]);
    const last = await dominantColour(opened.images[opened.images.length - 1]);
    assert.ok(near(first[0], 255) && near(first[1], 0) && near(first[2], 0), `first frame was ${first}`);
    assert.ok(near(last[0], 255) && near(last[1], 0) && near(last[2], 255), `last frame was ${last}`);
  });

  test('frame picks keep the first and last frame', () => {
    assert.deepEqual(pickFrameIndexes(6, 4), [0, 2, 3, 5]);
    assert.deepEqual(pickFrameIndexes(2, 4), [0, 1]);
    assert.deepEqual(pickFrameIndexes(1, 4), [0]);
    assert.deepEqual(pickFrameIndexes(30, 1), [0]);
  });

  test('a file that is not an image is skipped, not thrown', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-'));
    const path = join(dir, 'broken.png');
    writeFileSync(path, 'not an image');
    assert.equal(await fileToVisualImages(path, 4), null);
    assert.equal(await fileToVisualImages(join(dir, 'missing.png'), 4), null);
  });

  test('pictures never exceed what the message may still carry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-'));
    const gif = await animatedGif(dir, 'spin.gif', [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255]]);
    const png = await stillPng(dir, 'panda.png', [10, 10, 10]);
    const lookups: InlineVisualLookups = {
      stickerPath: (pack, name) => (pack === 'fun' ? (name === 'spin' ? gif : name === 'twirl' ? gif : null) : null),
      emojiPath: (name) => (name === 'panda' ? png : null),
    };
    const roomy = await resolveInlineVisuals(':fun_spin: :panda:', lookups, 8);
    assert.deepEqual(roomy.map((v) => [v.ref, v.images.length]), [[':fun_spin:', 4], [':panda:', 1]]);

    const tight = await resolveInlineVisuals(':fun_spin: :fun_twirl: :panda:', lookups, 3);
    assert.deepEqual(tight.map((v) => [v.ref, v.images.length]), [[':fun_spin:', 1], [':fun_twirl:', 1], [':panda:', 1]]);
    assert.ok(inlineVisualImages(tight).length <= 3);

    assert.deepEqual(await resolveInlineVisuals(':fun_spin:', lookups, 0), []);
  });

  test('the line naming the pictures says which are frames of one animation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-'));
    const gif = await animatedGif(dir, 'spin.gif', [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255]]);
    const png = await stillPng(dir, 'panda.png', [10, 10, 10]);
    const lookups: InlineVisualLookups = {
      stickerPath: () => gif,
      emojiPath: (name) => (name === 'panda' ? png : null),
    };
    const visuals = await resolveInlineVisuals(':fun_spin: :panda:', lookups, 8);
    const note = describeInlineVisuals(visuals, 1);
    assert.match(note, /after the 1 attached image,/);
    assert.match(note, /sticker :fun_spin: \(animated: 4 frames in time order, from 5\)/);
    assert.match(note, /custom emoji :panda:/);
    assert.equal(describeInlineVisuals([]), '');
  });

  test('every engine other than the SDK lane is handed the pictures on the current message', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inline-visuals-'));
    const png = await stillPng(dir, 'wave.png', [200, 30, 30]);
    const lookups: InlineVisualLookups = { stickerPath: () => png, emojiPath: () => null };
    const visuals = await resolveInlineVisuals(':cats_wave:', lookups, 8);
    const history = [
      { role: 'assistant' as const, content: 'earlier', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'user' as const, content: ':cats_wave:', createdAt: '2026-01-01T00:00:01.000Z' },
    ];
    const handed = attachImagesToLatestUserMessage(history, inlineVisualImages(visuals), ':cats_wave:');
    assert.equal(handed.length, 2);
    assert.equal(handed[1].images?.length, 1);
    assert.equal(handed[0].images, undefined);
  });
});


describe('GIF links from the picker', () => {
  const noFiles: InlineVisualLookups = { stickerPath: () => null, emojiPath: () => null };
  const GIPHY = 'https://i.giphy.com/media/1FMaabePDEfgk/giphy.gif';

  test('only Giphy and Tenor links over https count', () => {
    assert.equal(isAllowedGifUrl(GIPHY), true);
    assert.equal(isAllowedGifUrl('https://media1.tenor.com/m/abc/x.gif'), true);
    assert.equal(isAllowedGifUrl('http://i.giphy.com/x.gif'), false);
    assert.equal(isAllowedGifUrl('https://giphy.com.evil.example/x.gif'), false);
    assert.equal(isAllowedGifUrl('https://example.com/x.gif'), false);
    assert.equal(isAllowedGifUrl('https://user:pw@i.giphy.com/x.gif'), false);
  });

  test('a GIF link opens into frames through the same door as a sticker', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gif-sight-'));
    const gifPath = await animatedGif(dir, 'g.gif', [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255]]);
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync(gifPath);
    const asked: string[] = [];
    const lookups: InlineVisualLookups = { ...noFiles, fetchGif: async (url) => { asked.push(url); return bytes; } };
    const visuals = await resolveInlineVisuals(`look at this [GIF]:${GIPHY}`, lookups, 10);
    assert.deepEqual(asked, [GIPHY]);
    assert.equal(visuals.length, 1);
    assert.equal(visuals[0].kind, 'gif');
    assert.equal(visuals[0].animated, true);
    assert.equal(visuals[0].images.length, MAX_FRAMES_PER_VISUAL);
    assert.match(describeInlineVisuals(visuals), /GIF from i\.giphy\.com \(animated: 4 frames in time order, from 5\)/);
  });

  test('other links, a missing fetcher, or a failed fetch leave the words alone', async () => {
    const never: InlineVisualLookups = { ...noFiles, fetchGif: async () => { throw new Error('should not fetch'); } };
    assert.deepEqual(await resolveInlineVisuals('[GIF]:https://example.com/x.gif', never, 10), []);
    assert.deepEqual(await resolveInlineVisuals(`[GIF]:${GIPHY}`, noFiles, 10), []);
    const failing: InlineVisualLookups = { ...noFiles, fetchGif: async () => null };
    assert.deepEqual(await resolveInlineVisuals(`[GIF]:${GIPHY}`, failing, 10), []);
    // The words without a link are not a GIF at all.
    assert.deepEqual(findInlineVisualRefs('the [GIF]: label alone', { ...noFiles, fetchGif: async () => null }), []);
  });

  test('the fetcher refuses big files and redirects off Giphy/Tenor', async () => {
    const respond = (body: Uint8Array, init: { url?: string; length?: number } = {}) => (async () => {
      const res = new Response(Buffer.from(body), { headers: init.length !== undefined ? { 'content-length': String(init.length) } : {} });
      if (init.url) Object.defineProperty(res, 'url', { value: init.url });
      return res;
    }) as unknown as typeof fetch;
    const small = new Uint8Array([1, 2, 3]);
    assert.deepEqual(await fetchGifBytes(GIPHY, respond(small)), Buffer.from(small));
    assert.equal(await fetchGifBytes(GIPHY, respond(small, { length: MAX_GIF_BYTES + 1 })), null);
    assert.equal(await fetchGifBytes(GIPHY, respond(new Uint8Array(MAX_GIF_BYTES + 1))), null);
    assert.equal(await fetchGifBytes(GIPHY, respond(small, { url: 'https://example.com/x.gif' })), null);
    assert.equal(await fetchGifBytes('https://example.com/x.gif', respond(small)), null);
  });

  test('every redirect hop is checked before it is requested, at most three', async () => {
    const small = new Uint8Array([7, 8, 9]);
    const asked: string[] = [];
    // A little web: each URL either redirects (Location) or answers with bytes.
    const web = (routes: Record<string, string | Uint8Array>) => (async (input: string | URL) => {
      const url = String(input);
      asked.push(url);
      const r = routes[url];
      if (r === undefined) return new Response(null, { status: 404 });
      if (typeof r === 'string') return new Response(null, { status: 302, headers: { location: r } });
      return new Response(Buffer.from(r), { status: 200 });
    }) as unknown as typeof fetch;

    // Giphy -> Giphy CDN: followed, bytes arrive.
    asked.length = 0;
    assert.deepEqual(
      await fetchGifBytes(GIPHY, web({ [GIPHY]: 'https://media2.giphy.com/a.gif', 'https://media2.giphy.com/a.gif': small })),
      Buffer.from(small),
    );
    assert.deepEqual(asked, [GIPHY, 'https://media2.giphy.com/a.gif']);

    // Giphy -> somewhere else: refused, and the other host is never asked.
    asked.length = 0;
    assert.equal(await fetchGifBytes(GIPHY, web({ [GIPHY]: 'http://169.254.169.254/latest', 'http://169.254.169.254/latest': small })), null);
    assert.deepEqual(asked, [GIPHY]);

    // A relative Location resolves against the hop it came from.
    asked.length = 0;
    assert.deepEqual(await fetchGifBytes(GIPHY, web({ [GIPHY]: '/b.gif', 'https://i.giphy.com/b.gif': small })), Buffer.from(small));

    // A redirect loop gives up after three hops.
    asked.length = 0;
    const a = 'https://media.giphy.com/1.gif', b = 'https://media.giphy.com/2.gif';
    assert.equal(await fetchGifBytes(a, web({ [a]: b, [b]: a })), null);
    assert.equal(asked.length, 4);
  });
});
