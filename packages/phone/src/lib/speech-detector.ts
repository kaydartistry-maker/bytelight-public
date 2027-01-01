// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Decides when somebody is talking, from nothing but how loud each moment is.
// The microphone, the clocks and the recorder live in bytelight/voice-recorder;
// keeping the decision apart from them is what lets it be tested with plain
// numbers: a quiet voice, a one-word answer, a car.
//
// It used to measure the room once, in the first 0.6 seconds, while the "go
// ahead" chime was still sounding. Talking right away, or the chime itself, set
// the bar so high that the rest of the turn was never heard. Now the first
// moments are held back and judged once there is something to compare them with,
// and the room goes on being measured for as long as the microphone is open.

export interface SpeechDetectorOptions {
  /** Quiet this long after speech ends the turn. */
  silenceMs: number;
  minSpeechMs: number;
  /** Less voice than this in a whole turn is a bump, not a word. */
  minVoicedMs: number;
  maxUtteranceMs: number;
  /** Nobody spoke for this long. Left out, it waits forever. */
  maxWaitForSpeechMs?: number;
  /** Ignored at the start, while the chime plays. */
  settleMs?: number;
  /** How loud the room was a moment ago, when this carries on from another capture. */
  noiseFloor?: number;
  /** Somebody is already talking, and has been for this long (lib/cut-in.ts). */
  voicedAlready?: number;
}

/**
 * start: speech began. end: the turn is finished. quiet: nobody spoke. noise: it
 * was only a bump. dip and undip come only while companions are speaking: turn
 * them down for a moment, and back up (lib/cut-in.ts).
 */
export type SpeechEvent = 'start' | 'end' | 'quiet' | 'noise' | 'dip' | 'undip';

export interface SpeechDetector {
  push(rms: number, now: number): SpeechEvent | null;
  threshold(): number;
  noiseFloor(): number;
  voicedMs(): number;
}

const BUCKET_MS = 100;
/** Three seconds of room, so a car pulling onto the highway is learned in about that long. */
const BUCKETS_KEPT = 30;
/** How much sound to hold back before judging any of it. */
const LEARN_MS = 600;
/** Voice this long, bar the odd dip, is somebody starting to talk. */
const ONSET_MS = 48;
const QUIETEST_BAR = 0.014;
const LOUDEST_BAR = 0.08;

/** How loud is somebody talking, in a room this loud? Capped, so a loud room can never make an ordinary voice invisible. */
export function speechBar(room: number): number {
  return Math.max(QUIETEST_BAR, Math.min(LOUDEST_BAR, room * 2.4 + 0.006));
}

export function createSpeechDetector(options: SpeechDetectorOptions, startedAt: number): SpeechDetector {
  const settleUntil = startedAt + (options.settleMs ?? 0);
  const buckets: number[] = [];
  let bucketSum = 0;
  let bucketCount = 0;
  let bucketEndsAt = 0;
  let floor = options.noiseFloor ?? 0.006;
  let held: Array<[number, number]> | null = options.noiseFloor === undefined ? [] : null;

  let lastFrameAt = startedAt;
  let heardSpeech = options.voicedAlready !== undefined;
  let lastVoiceAt = heardSpeech ? startedAt : -Infinity;
  let run = 0;
  let voiced = options.voicedAlready ?? 0;
  let speechStartedAt = startedAt;

  const threshold = () => speechBar(floor);

  // The room is what is left in the gaps: the quieter moments of the last few
  // seconds. Even somebody talking without a break leaves those between words.
  const measureRoom = (rms: number, now: number) => {
    if (bucketCount === 0) bucketEndsAt = now + BUCKET_MS;
    bucketSum += rms;
    bucketCount += 1;
    if (now < bucketEndsAt) return;
    buckets.push(bucketSum / bucketCount);
    if (buckets.length > BUCKETS_KEPT) buckets.shift();
    bucketSum = 0;
    bucketCount = 0;
    if (buckets.length * BUCKET_MS < LEARN_MS) return;
    const quietest = [...buckets].sort((a, b) => a - b);
    floor = quietest[Math.floor(quietest.length * 0.1)];
  };

  const judge = (rms: number, now: number): SpeechEvent | null => {
    const frameMs = Math.min(100, Math.max(0, now - lastFrameAt));
    lastFrameAt = now;
    if (rms >= threshold()) {
      run += frameMs;
      voiced += frameMs;
      lastVoiceAt = now;
      if (!heardSpeech && run >= ONSET_MS) {
        heardSpeech = true;
        speechStartedAt = now;
        return 'start';
      }
    } else {
      run = Math.max(0, run - frameMs);
      // A click a while ago is no part of what is said next.
      if (!heardSpeech && run === 0) voiced = 0;
    }

    if (!heardSpeech) {
      const waited = options.maxWaitForSpeechMs !== undefined && now - startedAt >= options.maxWaitForSpeechMs;
      // Not in the middle of what may be a first word.
      return waited && now - lastVoiceAt >= 300 ? 'quiet' : null;
    }
    if (now - speechStartedAt >= options.minSpeechMs && now - lastVoiceAt >= options.silenceMs) {
      return voiced < options.minVoicedMs ? 'noise' : 'end';
    }
    return now - speechStartedAt >= options.maxUtteranceMs ? 'end' : null;
  };

  return {
    push(rms, now) {
      if (now < settleUntil) {
        lastFrameAt = now;
        return null;
      }
      measureRoom(rms, now);
      if (!held) return judge(rms, now);
      held.push([rms, now]);
      if (buckets.length * BUCKET_MS < LEARN_MS) return null;
      const waiting = held;
      held = null;
      let event: SpeechEvent | null = null;
      for (const [level, at] of waiting) event = judge(level, at) ?? event;
      return event;
    },
    threshold,
    noiseFloor: () => floor,
    voicedMs: () => voiced,
  };
}
