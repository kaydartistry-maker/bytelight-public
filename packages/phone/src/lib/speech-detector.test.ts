// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeechDetector, type SpeechDetectorOptions, type SpeechEvent } from './speech-detector.js';

// Loudness over time, in the numbers a phone's microphone gives: a still room is
// about 0.003, a moving car 0.02 to 0.04, an ordinary voice 0.05 to 0.15.
type Sound = (ms: number) => number;
const call: SpeechDetectorOptions = {
  silenceMs: 1750, minSpeechMs: 250, minVoicedMs: 150, maxUtteranceMs: 90_000, maxWaitForSpeechMs: 10_000, settleMs: 400,
};
/** The same small wobble every run, so a test never passes by luck. */
const wobble = (ms: number) => 1 + 0.2 * Math.sin(ms * 1.7) * Math.cos(ms * 0.31);
const room = (level: number): Sound => (ms) => level * wobble(ms);
/** Syllables, with the short gaps between them that every voice has. */
const voice = (level: number, from: number, to: number): Sound => (ms) => (
  ms >= from && ms < to ? level * Math.max(0, Math.sin(((ms - from) % 260) / 200 * Math.PI)) : 0
);
const both = (...sounds: Sound[]): Sound => (ms) => Math.hypot(...sounds.map((s) => s(ms)));

function listen(sound: Sound, options: Partial<SpeechDetectorOptions> = {}, forMs = 20_000) {
  const detector = createSpeechDetector({ ...call, ...options }, 0);
  const heard: Array<{ event: SpeechEvent; at: number }> = [];
  for (let ms = 0; ms <= forMs; ms += 20) {
    const event = detector.push(sound(ms), ms);
    if (event) heard.push({ event, at: ms });
    if (event && event !== 'start') break;
  }
  return { events: heard.map((h) => h.event).join(','), last: heard.at(-1)?.at ?? -1, detector };
}

test('a still room is quiet, and says so on time', () => {
  const { events, last } = listen(room(0.003));
  assert.equal(events, 'quiet');
  assert.ok(last >= 10_000 && last <= 10_100, String(last));
});

test('an ordinary sentence starts and ends', () => {
  const { events, last } = listen(both(room(0.003), voice(0.1, 3000, 6000)));
  assert.equal(events, 'start,end');
  assert.ok(last > 7500 && last < 8000, `about 1.75 s after the last word: ${last}`);
});

test('a quiet voice is heard', () => {
  assert.equal(listen(both(room(0.002), voice(0.025, 3000, 6000))).events, 'start,end');
});

test('talking from the very first second is heard, chime or not', () => {
  for (const level of [0.04, 0.1, 0.2]) {
    assert.equal(listen(both(room(0.003), voice(level, 0, 5000))).events, 'start,end', `level ${level}`);
  }
  const chime: Sound = (ms) => (ms < 230 ? 0.2 : 0);
  assert.equal(listen(both(room(0.003), chime, voice(0.06, 500, 4000))).events, 'start,end');
  assert.equal(listen(both(room(0.003), chime)).events, 'quiet', 'the chime alone is nobody talking');
});

test('a one-word answer counts', () => {
  for (const at of [450, 900, 5000]) {
    assert.equal(listen(both(room(0.003), voice(0.09, at, at + 250))).events, 'start,end', `a yeah at ${at}`);
  }
});

test('a bump does not', () => {
  const bump: Sound = (ms) => (ms >= 4000 && ms < 4080 ? 0.3 : 0);
  assert.equal(listen(both(room(0.003), bump)).events, 'start,noise');
});

test('a car is not somebody talking, and a voice over it is', () => {
  assert.equal(listen(room(0.03)).events, 'quiet');
  assert.equal(listen(both(room(0.03), voice(0.16, 3000, 6000))).events, 'start,end');
});

test('a turn still ends when the room gets louder partway through it', () => {
  const highway: Sound = (ms) => (ms < 4000 ? 0.004 : 0.035) * wobble(ms);
  const { events, last } = listen(both(highway, voice(0.16, 1500, 6000)));
  assert.equal(events, 'start,end');
  assert.ok(last < 11_000, `not at the ninety-second limit: ${last}`);
});

test('a room that quiets down is learned too', () => {
  const settling: Sound = (ms) => (ms < 3000 ? 0.035 : 0.003) * wobble(ms);
  assert.equal(listen(both(settling, voice(0.03, 7000, 9500))).events, 'start,end');
});

test('carrying on keeps the room it knew, and hears the very first word', () => {
  const { events } = listen(both(room(0.03), voice(0.16, 0, 1500)), { noiseFloor: 0.028, settleMs: 0 });
  assert.equal(events, 'start,end');
  assert.equal(listen(room(0.03), { noiseFloor: 0.028, settleMs: 0 }).events, 'quiet');
});

test('a quiet stretch never ends in the middle of a first word', () => {
  assert.equal(listen(both(room(0.003), voice(0.1, 9960, 11_500))).events, 'start,end');
});

test('a very long turn is closed at its limit', () => {
  const { events, last } = listen(both(room(0.003), voice(0.1, 1000, 9e9)), { maxUtteranceMs: 5000 });
  assert.equal(events, 'start,end');
  assert.ok(last <= 6200, String(last));
});
