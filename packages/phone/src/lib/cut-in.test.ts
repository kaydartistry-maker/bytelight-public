// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CUT_IN_MS, DIP_VOLUME, createCutInDetector, createCutInJudge, keepsCuttingIn, readCutIn } from './cut-in.js';

// A room with a phone in it. Companions talk out of the speaker, some of that
// comes back into the microphone, late and quieter, and turning them down turns
// that down too. Numbers as in speech-detector.test.ts.
type Sound = (ms: number) => number;
const wobble = (ms: number) => 1 + 0.2 * Math.sin(ms * 1.7) * Math.cos(ms * 0.31);
/** Talking: syllables, words, a breath now and then, some louder than others. */
const talk = (level: number, from: number, to: number, seed = 0): Sound => (ms) => {
  if (ms < from || ms >= to) return 0;
  const t = ms - from + seed * 977;
  if (t % 2900 > 2550) return 0;
  const syllable = Math.max(0, Math.sin(((t % (210 + (seed % 3) * 25)) / (170 + (seed % 3) * 20)) * Math.PI));
  return level * syllable * (0.75 + 0.45 * Math.abs(Math.sin(t / 740 + seed)));
};

interface Scene { echo?: number; delay?: number; room?: number; person?: Sound; theirs?: Sound; volumeWorks?: boolean; forMs?: number; seed?: number }
function play({ echo = 0, delay = 60, room = 0.003, person = () => 0, theirs, volumeWorks = true, forMs = 60_000, seed = 0 }: Scene) {
  const judge = createCutInJudge(() => room);
  const voice = theirs ?? talk(0.12, 0, 9e9, seed);
  const volumes: number[] = [];
  let volume = 1;
  let dips = 0;
  for (let ms = 0; ms < forMs; ms += 20) {
    volumes.push(volume);
    const then = ms - delay;
    const loud = then < 0 ? 0 : voice(then) * (volumeWorks ? volumes[Math.floor(then / 20)] : 1);
    const event = judge.push(Math.hypot(room * wobble(ms), echo * loud, person(ms)), ms, true);
    if (event === 'dip') { volume = DIP_VOLUME; dips += 1; }
    if (event === 'undip') volume = 1;
    if (event === 'cut') return { cutAt: ms, dips, judge };
  }
  return { cutAt: null, dips, judge };
}

test('they never stop themselves, however loud their echo is or however late it comes', () => {
  for (const echo of [0, 0.05, 0.15, 0.3, 0.6, 1, 1.5]) {
    for (const delay of [0, 60, 150, 300, 420]) {
      for (const seed of [0, 1, 2, 3]) {
        const { cutAt, dips } = play({ echo, delay, seed, forMs: 120_000 });
        assert.equal(cutAt, null, `echo ${echo}, ${delay} ms late, voice ${seed}`);
        assert.ok(dips <= 6, `two minutes with echo ${echo} dipped them ${dips} times`);
      }
    }
  }
});

test('nor when a reply starts softly and gets loud later', () => {
  for (const seed of [0, 1, 2]) {
    const loud = talk(0.12, 0, 9e9, seed);
    assert.equal(play({ echo: 0.6, delay: 200, theirs: (ms) => loud(ms) * (ms < 1500 ? 0.05 : ms < 9000 ? 0.4 : 1.2) }).cutAt, null);
  }
});

test('nor when somebody shouts a word in the middle of a story', () => {
  for (const echo of [0.1, 0.4, 1]) {
    for (const delay of [60, 300]) {
      for (const seed of [0, 1, 2, 3]) {
        const plain = talk(0.1, 0, 9e9, seed);
        const theirs: Sound = (ms) => plain(ms) * (ms % 7300 > 6500 ? 2.6 : ms % 4100 < 700 ? 1.7 : 1);
        const { cutAt, dips } = play({ echo, delay, seed, theirs, forMs: 120_000 });
        assert.equal(cutAt, null, `echo ${echo}, ${delay} ms late, voice ${seed}`);
        assert.ok(dips <= 20, `dipped ${dips} times in two minutes`);
      }
    }
  }
});

test('on headphones, a little over half a second of talking stops them, with no dip', () => {
  const { cutAt, dips } = play({ person: talk(0.08, 6000, 12_000, 1) });
  assert.ok(cutAt !== null && cutAt - 6000 >= CUT_IN_MS - 40 && cutAt - 6000 < 1200, String(cutAt));
  assert.equal(dips, 0);
});

test('on speaker and in a car, talking over them stops them, usually in about a second', () => {
  const missed: string[] = [];
  const took: number[] = [];
  for (const [where, scene] of Object.entries({
    speaker: { echo: 0.3, delay: 60, room: 0.003, voice: 0.12 },
    'loud speaker': { echo: 0.6, delay: 60, room: 0.004, voice: 0.2 },
    car: { echo: 0.4, delay: 320, room: 0.025, voice: 0.2 },
  })) {
    for (const seed of [0, 1, 2, 3, 4]) {
      for (const from of [5000, 11_300, 20_700]) {
        const { cutAt } = play({ ...scene, seed, person: talk(scene.voice, from, from + 6000, seed + 1) });
        if (cutAt === null || cutAt < from || cutAt - from > 3000) missed.push(`${where} ${seed} ${from}: ${cutAt}`);
        else took.push(cutAt - from);
      }
    }
  }
  assert.deepEqual(missed, []);
  took.sort((a, b) => a - b);
  assert.ok(took[took.length >> 1] < 1400, `half of them within ${took[took.length >> 1]} ms`);
});

test('a cough or a quick mm-hm does not stop them', () => {
  for (const echo of [0, 0.3]) {
    const cough: Sound = (ms) => (ms >= 7000 && ms < 7250 ? 0.3 : 0);
    const mmhm: Sound = (ms) => (ms >= 7000 && ms < 7180) || (ms >= 7260 && ms < 7440) ? 0.09 : 0;
    assert.equal(play({ echo, person: cough }).cutAt, null, `cough, echo ${echo}`);
    assert.equal(play({ echo, person: mmhm }).cutAt, null, `mm-hm, echo ${echo}`);
  }
});

test('one wrong guess does not make somebody inaudible', () => {
  // A long gap in what they say lands right in the dip; they are heard on the next try.
  const person: Sound = (ms) => (ms >= 6000 && ms < 6400) || (ms >= 7100 && ms < 12_000) ? 0.15 * Math.max(0.2, Math.sin((ms % 200) / 200 * Math.PI)) : 0;
  const { cutAt } = play({ echo: 0.3, person });
  assert.ok(cutAt !== null && cutAt < 9500, String(cutAt));
});

test('a phone that ignores the volume is caught out by the words, twice and no more', () => {
  assert.notEqual(play({ echo: 1, volumeWorks: false, theirs: (ms) => talk(0.05, 0, 3000)(ms) + talk(0.2, 3000, 9e9)(ms) }).cutAt, null, 'the dip alone is fooled here');
  assert.equal(keepsCuttingIn({ echo: 1, sound: 0 }), true);
  assert.equal(keepsCuttingIn({ echo: 2, sound: 0 }), false);
  assert.equal(keepsCuttingIn({ echo: 0, sound: 5 }), true, 'laughing at a story is not a fault');
  assert.equal(keepsCuttingIn({ echo: 0, sound: 6 }), false);
});

test('a cut becomes an ordinary turn that ends when they stop talking', () => {
  const judge = createCutInJudge(() => 0.003);
  for (let ms = 0; ms < 4000; ms += 20) judge.push(0.003, ms, true);
  const detector = createCutInDetector({
    judge, sounding: () => true, room: 0.003, silenceMs: 1750, minSpeechMs: 250, minVoicedMs: 150, maxUtteranceMs: 90_000, maxWaitForSpeechMs: 5000,
  }, 4000);
  const person = talk(0.1, 5000, 7400, 1);
  const events: string[] = [];
  for (let ms = 4000; ms < 14_000; ms += 20) {
    const event = detector.push(Math.hypot(0.003, person(ms)), ms);
    if (event) events.push(`${event}@${Math.round(ms / 1000)}`);
    if (event === 'end') break;
  }
  assert.deepEqual(events, ['start@6', 'end@9']);
});

test('talking as they finish stays unsettled until it is a turn; the last of their echo is not one', () => {
  for (const [who, echo, person] of [['somebody', 0.3, talk(0.15, 5700, 9000, 1)], ['nobody', 0.6, () => 0]] as Array<[string, number, Sound]>) {
    const judge = createCutInJudge(() => 0.003);
    const theirs = talk(0.12, 0, 6000, 2);
    let volume = 1;
    let cut = false;
    let unsure = 0;
    for (let ms = 0; ms < 8000 && !cut; ms += 20) {
      const event = judge.push(Math.hypot(0.003, echo * theirs(Math.max(0, ms - 300)) * volume, person(ms)), ms, ms < 6000);
      if (event === 'dip') volume = DIP_VOLUME;
      if (event === 'undip') volume = 1;
      if (event === 'cut') cut = true;
      if (ms >= 6000 && judge.unsure(ms)) unsure = ms - 6000;
    }
    assert.equal(cut, who === 'somebody', who);
    assert.ok(unsure < 1300, `settled ${unsure} ms after they finished`);
  }
});

const story = "So there we were, the two of us in the rain, and Teacup goes and says the car won't start. I told him it was the battery.";

test('words said over them are a turn', () => {
  assert.deepEqual(readCutIn('Wait, stop, what car?', story, true), { is: 'turn', words: 'Wait, stop, what car?' });
  assert.deepEqual(readCutIn('No.', story, true), { is: 'turn', words: 'No.' });
  assert.deepEqual(readCutIn('Espera, não entendi', story, true), { is: 'turn', words: 'Espera, não entendi' });
});

test('their own words come back are nobody', () => {
  assert.deepEqual(readCutIn('the two of us in the rain and Teacup goes', story, true), { is: 'echo' });
  assert.deepEqual(readCutIn("and Teacup goes and says the car won't start.", story, true), { is: 'echo' });
});

test('their words in front of somebody else\'s are taken off', () => {
  assert.deepEqual(readCutIn("and says the car won't start. Hold on, which car?", story, true), { is: 'turn', words: 'Hold on, which car?' });
  assert.deepEqual(readCutIn('us in the rain and Haha', story, true), { is: 'sound' });
});

test('quoting them back is still talking', () => {
  assert.deepEqual(readCutIn("What do you mean the car won't start?", story, true), { is: 'turn', words: "What do you mean the car won't start?" });
  assert.deepEqual(readCutIn("the car won't start", story, false), { is: 'turn', words: "the car won't start" }, 'on headphones it can only be them');
});

test('laughing and going mm-hm lets them go on', () => {
  for (const heard of ['Hahaha', 'Ha ha ha!', 'Mm-hmm.', 'mhm', 'Uh-huh', 'Hmm', 'kkkkk', '[laughs]', '', '...']) {
    assert.equal(readCutIn(heard, story, true).is, 'sound', heard);
  }
  assert.equal(readCutIn('Haha no way', story, true).is, 'turn');
});

test('somebody already talking when a reply starts still gets through', () => {
  for (const [echo, delay] of [[0, 0], [0.3, 60], [0.4, 320]]) {
    for (const seed of [0, 1, 2, 3]) {
      const { cutAt } = play({ echo, delay, seed, person: talk(0.15, 0, 9000, seed + 1) });
      assert.ok(cutAt !== null && cutAt < 5000, `echo ${echo}, voice ${seed}: ${cutAt}`);
    }
  }
});
