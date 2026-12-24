// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert';
import { activeThemeFor, ACCENT_PALETTES } from './theme.js';

const palette = ACCENT_PALETTES[1]?.name ?? ACCENT_PALETTES[0].name;

test('the same choices give back the same theme object, so the message list memo holds', () => {
  const t = { id: 'cosmos' as const, accentPalette: palette, textOverride: '#f5e6ff' };
  assert.strictEqual(activeThemeFor(t), activeThemeFor({ ...t }));
});

test('changing a choice gives a new theme with that choice in it', () => {
  const a = activeThemeFor({ id: 'cosmos', textOverride: '#f5e6ff' });
  const b = activeThemeFor({ id: 'cosmos', textOverride: '#ffffff' });
  assert.notStrictEqual(a, b);
  const c = activeThemeFor({ id: 'ocean', textOverride: '#ffffff' });
  assert.notStrictEqual(b, c);
  assert.equal(c.id, 'ocean');
});

test('with no overrides the plain theme comes back as before', () => {
  const plain = activeThemeFor({ id: 'mocha' });
  assert.equal(plain.id, 'mocha');
  assert.strictEqual(plain, activeThemeFor({ id: 'mocha', accentOverride: null, textOverride: null }));
});
