// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The owner's toys. The Android app holds them: Bluetooth, limits, end times and
// STOP are all there. The house only knows what that phone tells it, passes a
// companion's command on, and passes the phone's own answer back.

import type { ToyPhase, ToyPlay } from './toy-play.js';

export const TOY_TOP_STRENGTH = 20;

/** What a toy can do. Two or three vibrators in one toy play as one. */
export const TOY_PARTS = ['vibrate', 'thrust', 'rotate', 'oscillate', 'finger', 'pump'] as const;
export type ToyPartName = typeof TOY_PARTS[number];

export interface ToyLimits {
  /** Out of 20. */
  strength: number;
  /** How long one play goes on by itself. A new message from the owner lets it go on. */
  seconds: number;
}

/** One toy that is connected to the phone. */
export interface ToyHere {
  /** Its own: no two of the owner's toys share one. */
  name: string;
  /** What it can do, and what it does when nobody says what, first. */
  parts: ToyPartName[];
  /** Percent, as last read. It can't be read while something plays. */
  battery: number | null;
  /** False until it has answered its last stop, also the one every connection starts with. */
  answers: boolean;
  doing: Array<{ part: ToyPartName; strength: number; title: string | null; msLeft: number }>;
}

/** What a phone with a toy says, each time something changes and each time it connects. */
export interface ToyReport {
  /** New each time the app starts. */
  phone: string;
  /** The same for as long as the app is installed. Missing in an app from before it could hold several toys. */
  device?: string | null;
  /** The phone's own clock, in ms. A command's deadline is set on it. */
  now: number;
  /** Null while no toy is connected. The names, when there are several. */
  toy: string | null;
  /** Missing in an app that holds one toy and only knows how to vibrate. */
  toys?: ToyHere[];
  limits: ToyLimits;
  /** Only when a companion has it. `house` is the start of the house it was given under.
   *  `msLeft` is null when it lasts until the owner takes it back; an older app still counts down. */
  control: { grant: string; companionId: string; house: string; msLeft: number | null } | null;
  running: ToyRunning | null;
  /** Percent, as last read. It can't be read while something plays. */
  battery: number | null;
  /** False in an app from before plays: it only knows one level for a while. */
  plays: boolean;
  /** The connection dropped mid-run, or a stop got no answer. */
  mayBeRunning: boolean;
}

export interface ToyRunning {
  strength: number;
  msLeft: number;
  /** The companion's name. Null when the owner plays with it themselves. */
  by: string | null;
  /** What the play is called, if it has a name. */
  title: string | null;
}

/** A play kept by name. */
export interface ToyPattern {
  id: string;
  name: string;
  phases: ToyPhase[];
  repeat: number;
  /** What it was made for. Null is whatever a toy does first. */
  part: ToyPartName | null;
  /** A companion's id, or null for the owner. */
  madeBy: string | null;
  updatedAt: string;
}

/**
 * What became of a command. Only 'landed' means the toy's side answered.
 * 'silent' was sent and never answered, 'lost' is out of reach. The rest was
 * refused by the phone, and nothing was sent.
 */
export type ToyResult =
  | 'landed' | 'silent' | 'stopped' | 'replaced' | 'lost'
  | 'no_toy' | 'no_part' | 'ceiling' | 'control_off' | 'stopping' | 'bad_level' | 'late' | 'asleep' | 'error';

export interface ToyAnswer {
  result: ToyResult;
  level: number;
  ms: number;
  lowered: boolean;
  shortened: boolean;
  /** The toys it did not land on, when there were several. */
  missed?: string[];
}

/**
 * The part a saved play goes to: the one it was made for if any of these toys has
 * it, and else whatever each of them does first. Levels are out of 20 on every
 * part, so its shape stays the same.
 */
export const partFor = (madeFor: ToyPartName | null, toys: Array<{ parts: ToyPartName[] }>): ToyPartName | undefined =>
  (madeFor && toys.some((t) => t.parts.includes(madeFor)) ? madeFor : undefined);

/** Which toy and which part. Without a toy it is all of them, without a part what each toy does first. */
export interface ToyTarget { toy?: string; part?: ToyPartName }

/** House to one phone, never to every screen. */
export type ToyOrder =
  | ({ type: 'toy_run'; id: string; grant: string; level: number; seconds: number; before: number } & ToyTarget)
  | ({ type: 'toy_play'; id: string; grant: string; play: ToyPlay; before: number } & ToyTarget)
  /** The owner sent the companion a new message, so what plays may go on. Not answered. */
  | { type: 'toy_renew'; id: string; grant: string; before: number }
  /** A companion's stop. Control stays. */
  | { type: 'toy_quiet'; id: string; toy?: string }
  /** STOP pressed on another screen. Control goes. */
  | { type: 'toy_stop'; id: string };

/** The first thing a phone hears: which start of the house this is, and who control could go to. */
export interface ToyHello {
  type: 'toy_house';
  house: string;
  /** False when Toys is switched off in this house: then the phone leaves the toy alone. */
  on: boolean;
  /** The one companion who lives here. Null when there are several. */
  only: ToyPerson | null;
}

export interface ToyPerson { id: string; name: string }

export type ToyFromPhone =
  | { type: 'toy_report'; report: ToyReport }
  | { type: 'toy_answer'; id: string; answer: ToyAnswer };

/** For every other screen of the owner's. */
export interface ToyView {
  /** Goes up with every change, so a late answer never hides a newer one. */
  rev: number;
  hasToken: boolean;
  /** The toy's name, while a phone that has one is connected. The names, when there are several. */
  toy: string | null;
  toys: ToyHere[];
  limits: ToyLimits | null;
  /** `msLeft` is null when it lasts until the owner takes it back. */
  control: { companionId: string; name: string; msLeft: number | null } | null;
  running: ToyRunning | null;
  battery: number | null;
  mayBeRunning: boolean;
  /** Of a STOP pressed on another screen. 'stopped' only once the phone said so. */
  stop: 'none' | 'sending' | 'stopped' | 'failed';
}

/** While this is true, STOP is on every screen. */
export const toyActive = (view: ToyView): boolean =>
  !!view.control || !!view.running || view.mayBeRunning || view.stop === 'sending' || view.stop === 'failed';
