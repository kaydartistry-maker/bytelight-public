// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isIOS } from './download';

const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function fakeNav(userAgent: string, platform = '', maxTouchPoints = 0) {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent, platform, maxTouchPoints }, configurable: true, writable: true });
}

function restore() {
  if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
  else delete (globalThis as { navigator?: unknown }).navigator;
}

test('isIOS sees an iPhone', () => {
  fakeNav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15');
  try { assert.equal(isIOS(), true); } finally { restore(); }
});

test('isIOS sees an iPad that calls itself a Mac', () => {
  fakeNav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 5);
  try { assert.equal(isIOS(), true); } finally { restore(); }
});

test('isIOS leaves Android and a real Mac alone', () => {
  try {
    fakeNav('Mozilla/5.0 (Linux; Android 15; SM-S928U) AppleWebKit/537.36 Chrome/131 Mobile');
    assert.equal(isIOS(), false);
    fakeNav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 0);
    assert.equal(isIOS(), false);
  } finally { restore(); }
});
