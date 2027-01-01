// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Lets somebody talk over a companion on a call and be heard, without the
// companions interrupting themselves. The microphone hears their voices coming
// out of the speaker, and nothing about loudness alone says whose voice it is.
//
// So a suspicion is tested before it counts: their volume dips for a moment. If
// what the microphone hears dips with it, it was them, and they carry on. If it
// stays, somebody in the room is talking. Where their voices never reach the
// microphone at all (headphones) there is nothing to test, and talking is enough.
//
// Only numbers in and decisions out: the speaker, the microphone and the clocks
// are bytelight/voice-playback and bytelight/voice-recorder.

import { createSpeechDetector, speechBar, type SpeechDetector, type SpeechDetectorOptions } from './speech-detector';

/** How loud they are while a suspicion is being tested, where 1 is full. */
export const DIP_VOLUME = 0.2;
/** How much talking it takes to stop them, so a cough or a bump does not. */
export const CUT_IN_MS = 600;

/** Voice this long is worth a dip, where their voices reach the microphone. */
const SUSPECT_MS = 350;
/** Over Bluetooth the dip itself comes back late. After this it was never going to. */
const DIP_LIMIT_MS = 700;
const DIP_LOOK_MS = 200;
/** Coming back up is as late as going down, and must not be mistaken for somebody starting to talk. */
const RECOVER_MS = 600;
const SMOOTH_MS = 120;
/** Their loudness in the microphone is remembered this long: a phone gets picked up, a headset goes in. */
const ECHO_BUCKETS = 80;
const BUCKET_MS = 100;
/** How far above their own echo a voice has to be to be worth a dip. */
const OVER_ECHO = 1.25;
/** This much of them speaking, with nothing to show for it, before believing they can't be heard. */
const SURE_BUCKETS = 25;

export type CutInEvent = 'dip' | 'undip' | 'cut';

/** One for the length of a call: what it learns about this phone carries from reply to reply. */
export interface CutInJudge {
  /** `sounding`: their voice is coming out of the speaker right now. */
  push(rms: number, now: number, sounding: boolean): CutInEvent | null;
  /** False only once it is clear that their voices never reach this microphone. */
  hearsThem(): boolean;
  /** Somebody may be starting to talk, and it is not settled yet whose voice it is. */
  unsure(now: number): boolean;
  voicedMs(): number;
  /** Forget a half-made suspicion; what was learned about the echo stays. */
  reset(): void;
}

export function createCutInJudge(room: () => number): CutInJudge {
  const echo: number[] = [];
  let bucketSum = 0;
  let bucketCount = 0;
  let bucketEndsAt = 0;
  /** Near the loudest it has lately been while they spoke, whoever that was. */
  let echoLevel = 0;
  /** As loud as two dips have shown them to be. Only this raises the bar. */
  let provenEcho = 0;
  let loudestProof = 0;

  let lastFrameAt = -1;
  let lastVoiceAt = -Infinity;
  let run = 0;
  let recent: Array<{ at: number; power: number }> = [];
  let dip: { at: number; before: number } | null = null;
  let recoveredAt = -Infinity;

  const hearsThem = () => echo.length < SURE_BUCKETS || echoLevel > room() * 1.6 + 0.003;
  const bar = () => Math.max(speechBar(room()), Math.min(provenEcho, echoLevel) * OVER_ECHO);
  const loudness = (from: number) => {
    const frames = recent.filter((f) => f.at >= from);
    return frames.length === 0 ? 0 : Math.sqrt(frames.reduce((sum, f) => sum + f.power, 0) / frames.length);
  };
  const forget = () => {
    run = 0;
    dip = null;
  };
  const learnEcho = (rms: number, now: number) => {
    if (bucketCount === 0) bucketEndsAt = now + BUCKET_MS;
    bucketSum += rms;
    bucketCount += 1;
    if (now < bucketEndsAt) return;
    echo.push(bucketSum / bucketCount);
    if (echo.length > ECHO_BUCKETS) echo.shift();
    bucketSum = 0;
    bucketCount = 0;
    const sorted = [...echo].sort((a, b) => a - b);
    echoLevel = sorted[Math.floor((sorted.length - 1) * 0.9)];
  };

  return {
    push(rms, now, sounding) {
      const frameMs = lastFrameAt < 0 ? 0 : Math.min(100, Math.max(0, now - lastFrameAt));
      lastFrameAt = now;
      recent.push({ at: now, power: rms * rms });
      while (recent.length > 0 && recent[0].at < now - 1_000) recent.shift();

      if (dip) {
        const since = now - dip.at;
        // Compared over a stretch, since any voice has gaps between its words.
        const during = loudness(now - DIP_LOOK_MS);
        if (since >= DIP_LOOK_MS + 60 && during < dip.before * 0.5) {
          // An echo turned down is still there, only quieter. Silence is somebody
          // taking a breath, and proves nothing about how loud the echo is.
          const leftOver = Math.hypot(room(), dip.before * DIP_VOLUME);
          if (during > (room() + leftOver) / 2) {
            // One proof can be a breath at the wrong moment, and would leave
            // somebody unheard. The second loudest is as loud as two agree on.
            provenEcho = Math.max(provenEcho, Math.min(loudestProof, dip.before));
            loudestProof = Math.max(loudestProof, dip.before);
          }
          forget();
          recoveredAt = now + RECOVER_MS;
          return 'undip';
        }
        if (since < DIP_LIMIT_MS) return null;
        run += since;
        dip = null;
        return 'cut';
      }

      // Over a moment, not frame by frame: a voice dips to nothing between syllables.
      const over = loudness(now - SMOOTH_MS) >= bar();
      if (now < recoveredAt) return null;
      if (over) {
        run += frameMs;
        lastVoiceAt = now;
      } else {
        // The gaps inside a sentence don't start the count over; silence does.
        run = Math.max(0, run - frameMs / 2);
      }
      // Somebody talking over them is no measure of them.
      if (sounding && (!over || hearsThem())) learnEcho(rms, now);

      // Also just after they stop: the last of their echo may still be on its way.
      if (!hearsThem()) return run >= CUT_IN_MS ? 'cut' : null;
      if (run < SUSPECT_MS) return null;
      dip = { at: now, before: loudness(now - SUSPECT_MS) };
      return 'dip';
    },
    hearsThem,
    unsure: (now) => dip !== null || (run >= 120 && now - lastVoiceAt <= 250),
    voicedMs: () => run,
    reset: forget,
  };
}

/**
 * The microphone while they are speaking. Until somebody cuts in it only judges;
 * from then on it is an ordinary turn, heard from its first word because the
 * recording was already running.
 */
export function createCutInDetector(
  options: SpeechDetectorOptions & { judge: CutInJudge; sounding: () => boolean; room: number },
  startedAt: number,
): SpeechDetector {
  let turn: SpeechDetector | null = null;
  const begin = (now: number) => {
    turn = createSpeechDetector({ ...options, settleMs: 0, noiseFloor: options.room, voicedAlready: options.judge.voicedMs() }, now);
    options.judge.reset();
  };
  return {
    push(rms, now) {
      if (turn) return turn.push(rms, now);
      const event = options.judge.push(rms, now, options.sounding());
      if (event === 'cut') {
        begin(now);
        return 'start';
      }
      if (event) return event;
      const old = options.maxWaitForSpeechMs !== undefined && now - startedAt >= options.maxWaitForSpeechMs;
      return old && options.judge.voicedMs() === 0 ? 'quiet' : null;
    },
    threshold: () => turn?.threshold() ?? speechBar(options.room),
    noiseFloor: () => turn?.noiseFloor() ?? options.room,
    voicedMs: () => turn?.voicedMs() ?? 0,
  };
}

// ── What was said ───────────────────────────────────────────────────────────

const wordsOf = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Sounds people make to say "go on", and laughing. Not words anybody waits to have answered. */
const GO_ON = /^(?:m+|h+m+|m+h+m+|mm+hmm*|uh|huh|uhhuh|ah+|oh+|aw+|aham|uhum|(?:ha)+h?|(?:he){2,}h?|(?:hi){2,}|(?:ah){2,}a?|laughs|laughter|laughing|risos|k{3,}|(?:rs){2,})$/;

export type CutInWords =
  /** Somebody said this: it is their turn. */
  | { is: 'turn'; words: string }
  /** Only the companions' own voices, come back through the microphone. */
  | { is: 'echo' }
  /** A laugh, an mm-hm, or nothing with words in it. */
  | { is: 'sound' };

/**
 * Sorts out a transcript caught while they were speaking. `spoken` is what they
 * were saying. When their voices reach the microphone, the recording may open
 * with a few of their words before the interruption, and those are taken off.
 */
export function readCutIn(heard: string, spoken: string, hearsThem: boolean): CutInWords {
  const text = heard.trim();
  const words = wordsOf(text);
  if (words.length === 0 || words.every((word) => GO_ON.test(word))) return { is: 'sound' };
  if (!hearsThem) return { is: 'turn', words: text };

  // Three words in a row that they were saying are theirs. Fewer happen by chance.
  const said = ` ${wordsOf(spoken).join(' ')} `;
  const theirs = words.map(() => false);
  for (let i = 0; i + 3 <= words.length; i++) {
    if (said.includes(` ${words.slice(i, i + 3).join(' ')} `)) theirs.fill(true, i, i + 3);
  }
  // From the front only: somebody may well quote them back further on.
  let end = 0;
  let mine = 0;
  for (let i = 0; i < words.length; i++) {
    if (theirs[i]) {
      end = i + 1;
      mine = 0;
    } else if (++mine > 2) break;
  }
  if (end === 0 || !theirs.slice(0, 3).includes(true)) return { is: 'turn', words: text };
  if (words.length - end === 0) return { is: 'echo' };

  // Cut the original at the same word, so capitals and commas survive.
  let left = end;
  let at = 0;
  for (const match of text.matchAll(/[\p{L}\p{N}\p{M}’']+/gu)) {
    const size = wordsOf(match[0]).length;
    if (left <= 0) {
      at = match.index;
      break;
    }
    left -= size;
    at = match.index + match[0].length;
  }
  const rest = text.slice(at).replace(/^[\s,.;:!?…)\]"”-]+/, '').trim();
  const restWords = wordsOf(rest);
  if (restWords.length === 0) return { is: 'echo' };
  return restWords.every((word) => GO_ON.test(word)) ? { is: 'sound' } : { is: 'turn', words: rest };
}

/** How often it may be fooled in one call before cutting in goes back to a tap. */
const ECHOES_ALLOWED = 2;
const SOUNDS_ALLOWED = 6;

/** Keeps count for one call. Laughing a few times is no reason to stop listening; hearing themselves twice is. */
export function keepsCuttingIn(fooled: { echo: number; sound: number }): boolean {
  return fooled.echo < ECHOES_ALLOWED && fooled.sound < SOUNDS_ALLOWED;
}
