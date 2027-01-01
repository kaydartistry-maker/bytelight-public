// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Toys page's way to Android (android/app/src/main/java/.../toys). Android
// holds the toy, the limits, the timers and STOP; this only asks and shows.
// A companion's commands take the same way, through toy-bridge.ts.
import type { ToyAnswer as ToyOutcome, ToyPartName, ToyPhase, ToyTarget } from '@bytelight/shared';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface ToyLink {
  name: string;
  link: 'connecting' | 'ready' | 'lost' | 'failed';
  battery: number | null;
  batteryRough: boolean;
  stopsWhenLinkDrops: boolean | null;
  resumesLastLevel: boolean | null;
}

/** One of several toys. */
export interface OneToy extends ToyLink {
  id: string;
  /** `top` is the strongest step under the owner's ceiling, 0 when there is none. */
  parts: Array<{ part: ToyPartName; steps: number; top: number }>;
  doing: Array<{ part: ToyPartName; level: number; title: string | null; msLeft: number }>;
  /** False until it has answered its last stop. */
  answers: boolean;
}

export interface ToyState {
  /** New each time the app starts. */
  phone: string;
  /** The same for as long as the app is installed. This, `toys` and `knownToys` are missing in an app that holds one toy (31 and older). */
  device?: string;
  /** Android's own clock, in ms. */
  now: number;
  /** The toy it calls back by itself, once one has connected. The names, when there are several. */
  known: string | null;
  knownToys?: Array<{ id: string; name: string }>;
  /** The owner pressed Disconnect, so it isn't called back for now. */
  letGo: boolean;
  /** False in a build that was not given the SDK file. */
  sdk: boolean;
  started: boolean;
  starting: boolean;
  searching: boolean;
  /** Whether Android lets the app reach nearby devices. */
  nearby: boolean;
  setupProblem: string | null;
  /** Sometimes with the SDK's own number behind it: "search:4". */
  problem: string | null;
  found: Array<{ id: string; name: string }>;
  /** With several, the first that is ready. */
  toy: ToyLink | null;
  toys?: OneToy[];
  limits: ToyLimits;
  control: {
    open: boolean; canOpen: boolean;
    /** Control lasts until the owner takes it back. An older app counts `msLeft` down instead. */
    untilTaken?: boolean;
    msLeft: number;
    /** The rest is only filled in while control is on, and the last three only when a companion has it. */
    grant: string | null; companionId: string | null; name: string | null; house: string | null;
  };
  running: { active: boolean; level: number; msLeft: number; confirmed: boolean };
  /** Missing in an app from before plays (30 and older): that one only knows a level for a while. */
  plays?: boolean;
  /** What Android is playing right now, with all the page needs to draw it. */
  play?: ToyPlaying | null;
  stop: { state: 'none' | 'sending' | 'confirmed' | 'unconfirmed' | 'unreachable'; reason: string | null; mayBeRunning: boolean; outOfReach?: string[] };
  away: { floating: boolean; notices: boolean; lockTested: boolean; testing: boolean };
}

export interface ToyPlaying {
  phases: ToyPhase[];
  repeat: number;
  title: string | null;
  /** Missing in an app that holds one toy. */
  part?: ToyPartName;
  /** The companion's name. Null when it is the owner. */
  by: string | null;
  msIn: number;
  msLeft: number;
  /** The level it took over from, before `scale`. */
  came: number;
  /** Below 1 when the play was made smaller to fit under the owner's ceiling. */
  scale: number;
}

export interface ToyLimits {
  level: number;
  /** How long one play goes on by itself, and the longest one level of the owner's own. */
  commandSeconds: number;
  /** Only means something in an app where control isn't `untilTaken`. */
  windowMinutes: number;
}

type WholePlay = { phases: ToyPhase[]; repeat: number; title?: string | null };

export interface ToyAnswer {
  sent: boolean;
  refused: string | null;
  level: number;
  ms: number;
  lowered: boolean;
  shortened: boolean;
}

export interface ToysPlugin {
  getState(): Promise<ToyState>;
  setUp(): Promise<ToyState>;
  /** Calls the known toy back. Never asks the owner anything. `again` undoes a Disconnect. */
  wake(options?: { again?: boolean }): Promise<ToyState>;
  search(): Promise<ToyState>;
  connect(options: { id: string }): Promise<ToyState>;
  /** Without an id, all of them. */
  disconnect(options?: { id?: string }): Promise<ToyState>;
  /** Disconnects, and stops calling it back. */
  forget(options?: { id?: string }): Promise<ToyState>;
  askBattery(): Promise<ToyState>;
  /** Opens Android's own prompt; `said` is the owner's answer. Without a companion, control stays with the owner. */
  turnOn(options?: { companionId: string; name: string; house: string }): Promise<ToyState & { said: boolean }>;
  vibrate(options: { level: number; seconds: number } & ToyTarget): Promise<ToyAnswer>;
  stop(): Promise<ToyState>;
  /** A companion's command. Answers when the toy did, or when it is clear that it won't. */
  run(options: { grant: string; before: number } & ToyTarget & ({ level: number; seconds: number } | WholePlay)): Promise<ToyOutcome>;
  /** The owner sent something new, so a companion's play may go on. */
  renew(options: { grant: string; before: number }): Promise<void>;
  /** A whole play by the owner's own finger. `result` is "sent", or why not. */
  play(options: WholePlay & ToyTarget): Promise<{ result: string }>;
  /** The house's colors for STOP's pill, each #rrggbb. */
  setLook(options: { surface: string; ink: string; accent: string }): Promise<void>;
  quiet(options?: { toy?: string }): Promise<ToyOutcome>;
  stopFromHouse(): Promise<ToyOutcome>;
  setLimits(options: Partial<ToyLimits>): Promise<ToyState>;
  testLockScreen(): Promise<ToyState>;
  cancelLockTest(): Promise<ToyState>;
  allowFloating(): Promise<void>;
  openAppSettings(): Promise<void>;
  addListener(event: 'state', listener: (state: ToyState) => void): Promise<PluginListenerHandle>;
}

export const Toys = registerPlugin<ToysPlugin>('BytelightToys');

/** Every toy that is connected. An app that holds one toy has one that vibrates. */
export function toysHere(state: ToyState): OneToy[] {
  if (state.toys) return state.toys.filter((t) => t.link === 'ready');
  return state.toy?.link === 'ready'
    ? [{ ...state.toy, id: '', parts: [{ part: 'vibrate', steps: 20, top: state.limits.level }], doing: [], answers: true }] : [];
}

/** Why there is nothing to talk to: a browser, or an Android app from before Toys. */
export function toysMissing(): 'browser' | 'old-app' | null {
  if (Capacitor.getPlatform() !== 'android') return 'browser';
  return Capacitor.isPluginAvailable('BytelightToys') ? null : 'old-app';
}
