// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playedBars, waveLevel, waveShape, WAVE_BARS } from './sound-wave';

test('each take keeps its own shape, and every bar stays visible', () => {
  const a = waveShape('take-a');
  assert.equal(a.length, WAVE_BARS);
  assert.deepEqual(waveShape('take-a'), a);
  assert.notDeepEqual(waveShape('take-b'), a);
  for (const v of a) assert.ok(v >= 0.18 && v <= 1);
  assert.equal(waveShape('', 12).length, 12);
});

test('the bars sway while playing but never vanish or overflow', () => {
  const seen = new Set<number>();
  for (let t = 0; t < 3; t += 0.25) {
    const v = waveLevel(0.8, 3, t);
    assert.ok(v >= 0.12 && v <= 1);
    seen.add(Math.round(v * 100));
  }
  assert.ok(seen.size > 3, 'the level moves over time');
});

test('the playhead fills bars in step with the take', () => {
  assert.equal(playedBars(0, 60), 0);
  assert.equal(playedBars(30, 60), WAVE_BARS / 2);
  assert.equal(playedBars(60, 60), WAVE_BARS);
  assert.equal(playedBars(90, 60), WAVE_BARS);
  assert.equal(playedBars(5, NaN), 0);
  assert.equal(playedBars(5, 0), 0);
});
