// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// F17: the app screens and PDF.js stay out of the startup script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lazyScreen, warmLazyScreens } from './lazy-screen';

const src = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');

test('App.tsx loads the app screens lazily, never with a static import', () => {
  const app = src('App.tsx');
  const lazy = [...app.matchAll(/const (\w+) = lazyScreen\(\(\) => import\('([^']+)'\)/g)];
  assert.ok(lazy.length >= 20, `found ${lazy.length}`);
  for (const [, name, path] of lazy) {
    assert.doesNotMatch(app, new RegExp(`^import [^;]*\\b${name}\\b[^;]*from '${path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}'`, 'm'), name);
  }
});

test('ChatInput loads PDF.js only when a PDF is attached', () => {
  const chat = src('components/ChatInput.tsx');
  assert.doesNotMatch(chat, /^import [^;]*from 'pdfjs-dist/m);
  assert.match(chat, /import\('pdfjs-dist'\)/);
});

test('a screen is fetched once, however often it is warmed or opened', async () => {
  let loads = 0;
  const Screen = () => null;
  lazyScreen(async () => { loads++; return Screen; });
  const runs: Array<() => void> = [];
  const n = warmLazyScreens((fn) => runs.push(fn));
  assert.ok(n >= 1);
  while (runs.length) { runs.shift()!(); await new Promise((r) => setTimeout(r, 0)); }
  warmLazyScreens((fn) => runs.push(fn));
  while (runs.length) { runs.shift()!(); await new Promise((r) => setTimeout(r, 0)); }
  assert.equal(loads, 1);
});

test('a screen whose code failed to load tries again next time', async () => {
  let attempts = 0;
  lazyScreen(async () => { attempts++; if (attempts === 1) throw new Error('offline'); return () => null; });
  for (let round = 0; round < 2; round++) {
    const runs: Array<() => void> = [];
    warmLazyScreens((fn) => runs.push(fn));
    while (runs.length) { runs.shift()!(); await new Promise((r) => setTimeout(r, 0)); }
  }
  assert.equal(attempts, 2);
});
