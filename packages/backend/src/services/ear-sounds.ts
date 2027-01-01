// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What the ears make of one recording: YAMNet's scores in, plain words out.
// Numbers are label places in AudioSet's list (yamnet_class_map.csv).

/** One name per sound a companion can be told about. */
export type HeardSound = 'laughing';

interface SoundRule { sound: HeardSound; labels: number[]; over: number; mustBeat: number[] }

/**
 * Each sound needs its own bar: scores don't compare across labels. These come
 * from recordings run through the phone's own compression (Dec 31 2026): 33 of
 * 40 laughs and 0 of 200 stretches of plain talking, 80 of them in a car.
 * A sound joins this list once real recordings have set its bar.
 */
const RULES: SoundRule[] = [
  {
    sound: 'laughing',
    labels: [13, 15, 16, 17, 18], // laughter, giggle, snicker, belly laugh, chuckle
    over: 0.12,
    // A crying baby and a coughing fit both sound a little like laughing.
    mustBeat: [14, 19, 20, 21, 22, 42, 43, 44],
  },
];

/** `peaks` is the highest score each label reached anywhere in the recording. */
export function soundsFrom(peaks: ArrayLike<number>): HeardSound[] {
  const best = (labels: number[]) => Math.max(...labels.map((label) => peaks[label] ?? 0));
  return RULES.filter((rule) => best(rule.labels) > rule.over && best(rule.labels) > best(rule.mustBeat)).map((rule) => rule.sound);
}
