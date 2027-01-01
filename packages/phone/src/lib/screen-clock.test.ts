// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startScreenClock } from './screen-clock.js';

/** A screen that draws when told to. */
function screen() {
  let waiting = new Map<number, () => void>();
  let id = 0;
  return {
    request: (callback: () => void) => { waiting.set(++id, callback); return id; },
    cancel: (which: number) => { waiting.delete(which); },
    draw: () => { const now = waiting; waiting = new Map(); for (const callback of now.values()) callback(); },
    waiting: () => waiting.size,
  };
}

test('looks from the audio thread never add to the screen’s own', () => {
  const frames = screen();
  let looks = 0;
  const look = () => { looks += 1; return true; };
  startScreenClock(look, frames);
  // Five seconds: 60 frames and 50 wake-ups from the audio thread in each.
  for (let i = 0; i < 300; i++) {
    if (i % 6 !== 0) look();
    frames.draw();
    assert.equal(frames.waiting(), 1);
  }
  assert.equal(looks, 550);
});

test('it ends when the capture does, and when it is stopped, even mid-look', () => {
  const frames = screen();
  startScreenClock(() => false, frames);
  frames.draw();
  assert.equal(frames.waiting(), 0);

  startScreenClock(() => true, frames)();
  assert.equal(frames.waiting(), 0);

  const stop = startScreenClock(() => { stop(); return true; }, frames);
  frames.draw();
  assert.equal(frames.waiting(), 0);
});
