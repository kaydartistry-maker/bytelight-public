// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A play: phases that move, one after another, over and over if asked. The
// phone plays it (toys/ToyPlay.java holds the same sums); this side checks what
// comes in, and draws the curve. Both are tested against the same numbers.

export type ToyMove = 'hold' | 'glide' | 'wave' | 'pulse' | 'flutter';
export const TOY_MOVES: readonly ToyMove[] = ['hold', 'glide', 'wave', 'pulse', 'flutter'];

export interface ToyPhase {
  move: ToyMove;
  seconds: number;
  /** Out of 20. The low side of a wave, pulse or flutter. */
  from: number;
  /** Out of 20. The level itself for hold and glide, the high side for the rest. */
  to: number;
  /** Seconds for one wave or one pulse. */
  beat: number;
}

export interface ToyPlay {
  phases: ToyPhase[];
  /** How many times through. 0 goes on until something ends it. */
  repeat: number;
  /** What it is called, on the pill and the page. */
  title: string | null;
}

export const TOY_PLAY_LIMITS = { phases: 24, repeats: 100, shortest: 0.5, longest: 600, shortestBeat: 0.8, longestBeat: 60, title: 40 } as const;
const TOP = 20;
const LEAD = 1.2;
const FLICKER = 0.4;

const number = (value: unknown): number | null => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** What somebody composed, as it may be played, or what is wrong with it in words they can act on. */
export function readPlay(value: unknown): { ok: true; play: ToyPlay } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false as const, why });
  const L = TOY_PLAY_LIMITS;
  const from = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  let list = from.phases;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { /* said below */ } }
  if (!Array.isArray(list) || !list.length) return no('A play needs at least one phase.');
  if (list.length > L.phases) return no(`A play has ${L.phases} phases at most. Use repeat for more.`);
  const phases: ToyPhase[] = [];
  for (const [i, raw] of list.entries()) {
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const at = `Phase ${i + 1}`;
    if (!TOY_MOVES.includes(p.move as ToyMove)) return no(`${at}: move is one of ${TOY_MOVES.join(', ')}.`);
    const move = p.move as ToyMove;
    const seconds = number(p.seconds), to = number(p.to), low = p.from === undefined || p.from === null ? 0 : number(p.from);
    if (seconds === null || seconds < L.shortest || seconds > L.longest) return no(`${at}: seconds goes from ${L.shortest} to ${L.longest}.`);
    if (to === null || to < 0 || to > TOP || low === null || low < 0 || low > TOP) return no(`${at}: levels go from 0 to ${TOP}.`);
    const beats = move === 'wave' || move === 'pulse';
    const beat = !beats ? 0 : p.beat === undefined || p.beat === null ? (move === 'wave' ? 6 : 2) : number(p.beat);
    if (beat === null || (beats && (beat < L.shortestBeat || beat > L.longestBeat))) return no(`${at}: beat goes from ${L.shortestBeat} to ${L.longestBeat} seconds.`);
    phases.push({ move, seconds, from: low, to, beat });
  }
  const repeat = from.repeat === undefined || from.repeat === null ? 0 : number(from.repeat);
  if (repeat === null || !Number.isInteger(repeat) || repeat < 0 || repeat > L.repeats) return no(`repeat goes from 0 (on and on) to ${L.repeats}.`);
  const title = typeof from.title === 'string' ? from.title.replace(/\s+/g, ' ').trim().slice(0, L.title) : '';
  if (Math.max(...phases.map(phaseTop)) < 1) return no('Every phase is at 0, so nothing would be felt. Use toy_stop to stop.');
  return { ok: true, play: { phases, repeat, title: title || null } };
}

const phaseTop = (p: ToyPhase): number => (p.move === 'hold' || p.move === 'glide' ? p.to : Math.max(p.from, p.to));
export const playTop = (play: ToyPlay): number => Math.max(0, ...play.phases.map(phaseTop));
/** Seconds for once through. */
export const playLap = (play: ToyPlay): number => play.phases.reduce((sum, p) => sum + p.seconds, 0);

const smooth = (x: number): number => { const at = Math.max(0, Math.min(1, x)); return at * at * (3 - 2 * at); };

function flicker(n: number): number {
  let x = (Math.imul(n, 374761393) + 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) & 1023) / 1023;
}

function shape(p: ToyPhase, t: number, came: number): number {
  const { from, to, beat } = p;
  switch (p.move) {
    case 'glide': return came + (to - came) * smooth(t / p.seconds);
    case 'wave': return from + (to - from) * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / beat));
    case 'pulse': {
      const at = (t / beat) % 1;
      const up = at < 0.2 ? smooth(at / 0.2) : at < 0.5 ? 1 : at < 0.7 ? 1 - smooth((at - 0.5) / 0.2) : 0;
      return from + (to - from) * up;
    }
    case 'flutter': {
      const at = t / FLICKER, n = Math.floor(at);
      const a = flicker(n), b = flicker(n + 1);
      return from + (to - from) * (a + (b - a) * smooth(at - n));
    }
    default: return to;
  }
}

function phaseAt(p: ToyPhase, t: number, came: number): number {
  if (p.move === 'glide') return shape(p, t, came);
  const lead = Math.min(LEAD, p.seconds / 3);
  const there = shape(p, t, came);
  return t >= lead ? there : came + (there - came) * smooth(t / lead);
}
const phaseEnd = (p: ToyPhase): number => shape(p, p.seconds, p.to);

/** The level after t seconds, having started from another level. Not yet cut to any limit. */
export function playAt(play: ToyPlay, t: number, came = 0): number {
  const lap = playLap(play);
  const round = Math.floor(t / lap);
  let left = t - round * lap;
  let before = round > 0 ? phaseEnd(play.phases[play.phases.length - 1]) : came;
  for (const p of play.phases) {
    if (left < p.seconds) return phaseAt(p, left, before);
    left -= p.seconds;
    before = phaseEnd(p);
  }
  return before;
}

/** The levels a card draws: once through, from 0 to 1 of the top of 20. */
export function playCurve(play: ToyPlay, points = 64): number[] {
  const lap = playLap(play);
  const came = play.repeat === 1 ? 0 : phaseEnd(play.phases[play.phases.length - 1]);
  return Array.from({ length: points }, (_, i) => playAt(play, (i / (points - 1)) * lap * 0.9999, came) / TOP);
}

/**
 * What a hand drew, as phases that can be played again: the fewest glides that
 * stay close to the line. Points are [seconds, level].
 */
export function playFromDrawing(points: ReadonlyArray<readonly [number, number]>): ToyPhase[] {
  if (points.length < 2) return [];
  const keep = new Set([0, points.length - 1]);
  const error = (a: number, b: number): [number, number] => {
    let worst = 0, at = -1;
    const [t0, l0] = points[a], [t1, l1] = points[b];
    for (let i = a + 1; i < b; i++) {
      const off = Math.abs(points[i][1] - (l0 + (l1 - l0) * smooth((points[i][0] - t0) / Math.max(0.001, t1 - t0))));
      if (off > worst) { worst = off; at = i; }
    }
    return [worst, at];
  };
  // Cut where it is furthest off, until it is close enough or there are as many as fit.
  while (keep.size <= TOY_PLAY_LIMITS.phases) {
    const marks = [...keep].sort((a, b) => a - b);
    let worst = 1.2, cut = -1;
    for (let i = 0; i + 1 < marks.length; i++) {
      const [off, at] = error(marks[i], marks[i + 1]);
      const far = at >= 0 && points[at][0] - points[marks[i]][0] >= TOY_PLAY_LIMITS.shortest && points[marks[i + 1]][0] - points[at][0] >= TOY_PLAY_LIMITS.shortest;
      if (far && off > worst) { worst = off; cut = at; }
    }
    if (cut < 0) break;
    keep.add(cut);
  }
  const marks = [...keep].sort((a, b) => a - b);
  return marks.slice(1).map((m, i) => {
    const seconds = Math.max(TOY_PLAY_LIMITS.shortest, Math.min(TOY_PLAY_LIMITS.longest, points[m][0] - points[marks[i]][0]));
    const to = Math.max(0, Math.min(TOP, points[m][1]));
    return { move: 'glide' as const, seconds: Math.round(seconds * 10) / 10, from: 0, to: Math.round(to * 10) / 10, beat: 0 };
  });
}

/** The owner's word, alone, on its own line of chat: everything stops. */
export const isRed = (words: string): boolean => /^red(\s+red)*$/.test(words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
