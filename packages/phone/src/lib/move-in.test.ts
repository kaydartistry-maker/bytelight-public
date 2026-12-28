// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HOUSE_WORDS, fillWords } from '@bytelight/shared';
import { addTo, dataUrlToBlob, decodeText, emptyBoxes, helloBubbles, isTextFileName } from './move-in';

const roster = [{ slug: 'teacup', display_name: 'Teacup' }, { slug: 'lantern', display_name: 'Lantern' }];

test('a file is read as it was written, accents and all', () => {
  assert.equal(decodeText(new TextEncoder().encode('Olá, ação 灯')), 'Olá, ação 灯');
  assert.equal(decodeText(new Uint8Array([0x4f, 0x6c, 0xe1])), 'Olá');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x4f, 0, 0x6c, 0])), 'Ol');
  assert.equal(decodeText(new Uint8Array([0x25, 0x50, 0, 1])), null);
  assert.deepEqual(['a.md', 'b.TXT', 'c.docx', 'd'].map(isTextFileName), [true, true, false, false]);
});

test('a second file goes after the first, both whole', () => {
  assert.equal(addTo('', ' a '), ' a ');
  assert.equal(addTo('one\n', 'two'), 'one\n\n\ntwo');
});

test('the hello splits into a bubble each; one companion needs no name line', () => {
  assert.deepEqual(helloBubbles([{ content: '**Teacup**\nHi!\n\n**Lantern**\nHello.' }], roster), [{ speaker: 'teacup', text: 'Hi!' }, { speaker: 'lantern', text: 'Hello.' }]);
  assert.deepEqual(helloBubbles([{ content: 'Hi!' }], roster.slice(0, 1)), [{ speaker: 'teacup', text: 'Hi!' }]);
});

test('names fill in, and an unknown mark stays visible', () => {
  assert.equal(fillWords(HOUSE_WORDS.faces.selfies, { name: 'Teacup' }), "Use this for Teacup's selfies too?");
  assert.equal(fillWords('{what}', {}), '{what}');
});

test('no wording is buried in the screen', () => {
  const src = readFileSync(fileURLToPath(new URL('../components/MoveIn.tsx', import.meta.url)), 'utf8');
  const drawn = src.slice(src.indexOf('return ('));
  assert.deepEqual([...drawn.matchAll(/>\s*([A-Z][a-z]+(?: [a-z']+)+[^<{]*)</g)].map((m) => m[1]), []);
  assert.deepEqual([...drawn.matchAll(/(?:aria-label|placeholder|title)="([^"]+)"/g)].map((m) => m[1]), []);
});

test('the words never guess who anyone is', () => {
  assert.doesNotMatch(JSON.stringify(HOUSE_WORDS), /\b(he|him|his|she|her|hers)\b/i);
});

test('a cropped picture becomes a file without fetching it', async () => {
  const blob = dataUrlToBlob('data:image/webp;base64,AAH/');
  assert.equal(blob.type, 'image/webp');
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0, 1, 255]);
});

test("a moved-in house's short answer never reaches the drawing", () => {
  const src = readFileSync(fileURLToPath(new URL('../components/MoveIn.tsx', import.meta.url)), 'utf8');
  assert.match(src, /if \(!next\.open\) \{ setView\(null\); return; \}/);
  assert.match(src, /useState<OpenView \| null>/);
});

test('an empty box is named, and spaces count as empty', () => {
  const three = ['teacup', 'lantern', 'boat'].map((id) => ({ id }));
  assert.deepEqual(emptyBoxes(three, { teacup: 'hi', lantern: ' \n' }).map((c) => c.id), ['lantern', 'boat']);
  assert.deepEqual(emptyBoxes(three.slice(0, 1), { teacup: 'hi' }), []);
});
