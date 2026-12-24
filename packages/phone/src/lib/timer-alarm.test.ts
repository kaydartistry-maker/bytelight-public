// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { alarmId, clearTimerAlarm, setTimerAlarm } from './timer-alarm';

describe('the Doubles timer alarm', () => {
  it('gives each round one steady notification number Android accepts', () => {
    const a = alarmId('round-a');
    assert.equal(alarmId('round-a'), a);
    assert.notEqual(alarmId('round-b'), a);
    for (const id of ['', 'x', 'a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d']) {
      const n = alarmId(id);
      assert.ok(Number.isInteger(n) && n >= 1 && n <= 2_147_483_647);
    }
  });

  it('does nothing outside the Android app', () => {
    assert.doesNotThrow(() => { setTimerAlarm('round-a', Date.now() + 60_000, 1); clearTimerAlarm('round-a'); });
  });
});
