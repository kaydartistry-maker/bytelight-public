// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIOS } from './download';

function fakeNav(userAgent: string, platform = '', maxTouchPoints = 0) {
  vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints });
}

describe('isIOS', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sees an iPhone', () => {
    fakeNav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15');
    expect(isIOS()).toBe(true);
  });

  it('sees an iPad that calls itself a Mac', () => {
    fakeNav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 5);
    expect(isIOS()).toBe(true);
  });

  it('leaves Android and a real Mac alone', () => {
    fakeNav('Mozilla/5.0 (Linux; Android 15; SM-S928U) AppleWebKit/537.36 Chrome/131 Mobile');
    expect(isIOS()).toBe(false);
    fakeNav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 0);
    expect(isIOS()).toBe(false);
  });
});
