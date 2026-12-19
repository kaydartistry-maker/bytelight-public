// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickWindowClip, slotForHour } from './window-slot';

describe('window clip by time of day', () => {
  it('cuts the day at 5, 12, 17 and 23', () => {
    const want: Record<number, string> = {
      0: 'latenight', 4: 'latenight', 5: 'morning', 11: 'morning', 12: 'afternoon',
      16: 'afternoon', 17: 'evening', 22: 'evening', 23: 'latenight',
    };
    for (const [h, slot] of Object.entries(want)) assert.equal(slotForHour(Number(h)), slot, `hour ${h}`);
  });

  it("plays the slot's clip, then the backup, then nothing", () => {
    const row = { window_url: '/api/files/backup', window_evening_url: '/api/files/evening' };
    assert.equal(pickWindowClip(row, 18), '/api/files/evening');
    assert.equal(pickWindowClip(row, 9), '/api/files/backup', 'empty morning falls back');
    assert.equal(pickWindowClip({ window_morning_url: '/api/files/m' }, 3), null, 'no backup, no late-night clip: the photo');
    assert.equal(pickWindowClip(null, 9), null);
  });
});
