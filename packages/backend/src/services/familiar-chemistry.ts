// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The body of a familiar: a handful of values that push on each other.
//
// Nobody sets a familiar's mood. Time moves the values, the values react to
// one another, and the mood is read off whatever the body is doing. Everything
// here is pure: it takes numbers and hands back numbers, so the house tick,
// the phone and the tests all run the same body.
//
// THE NO-GUILT RULE lives in this file, on purpose, where it cannot be routed
// around:
//   - Absence never lowers trust. Trust has no decay term at all.
//   - Absence never raises wariness, stress or a grudge. Only an actual moment
//     (a boop she didn't want) can do that, and time only ever softens them.
//   - Needs never run away. When one climbs past the settle line, the house
//     looks after it (food left out, a nap, a toy, a warm spot) and says so in
//     the diary. Nobody sickens, hides or fades because nobody came by.

export const CHEMICALS = [
  // needs: these drift up on their own, and the house settles them
  'hunger', 'fatigue', 'boredom', 'loneliness',
  // feel-good
  'joy', 'calm', 'warmth',
  // alarm: fast to spike, fast to fade
  'stress', 'startle',
  // night: rises in the dark hours of the house
  'sleepiness',
  // slow, personality-shaped
  'trust', 'wariness', 'curiosity', 'mischief', 'grudge',
] as const;

export type Chemical = (typeof CHEMICALS)[number];
export type Chemistry = Record<Chemical, number>;

export const NEEDS = ['hunger', 'fatigue', 'boredom', 'loneliness'] as const;
export type Need = (typeof NEEDS)[number];

export const ACTIONS = ['feed', 'cuddle', 'play', 'talk', 'boop'] as const;
export type FamiliarAction = (typeof ACTIONS)[number];

export const MOODS = [
  'content', 'playful', 'mischievous', 'sleepy', 'peckish', 'curious',
  'affectionate', 'grumpy', 'startled', 'wired',
] as const;
export type Mood = (typeof MOODS)[number];

/**
 * Who this familiar is, in numbers. Every field is optional; anything left
 * out falls back to DEFAULT_TEMPERAMENT. Lore picks these (a kraken who won't
 * be held has a low touchTolerance; a creature who bites has a biteChance).
 */
export interface Temperament {
  /** Where the slow values rest: the body drifts back here, never past it toward worse. */
  baseline?: Partial<Record<'trust' | 'wariness' | 'curiosity' | 'mischief' | 'calm', number>>;
  /** 0 = will not be held, 1 = melts. Shapes cuddle and boop. */
  touchTolerance?: number;
  /** Chance a boop gets bitten instead (0..1). */
  biteChance?: number;
  /** How many days a grudge takes to halve. Long for creatures who never forget. */
  grudgeHalfLifeDays?: number;
  /** Multiplier on how fast needs build (a small hungry thing is >1). */
  appetite?: number;
  /** Multiplier on how hard joy and boredom swing. */
  energy?: number;
  /** True for creatures who come alive at night instead of getting sleepy. */
  nocturnal?: boolean;
}

export const DEFAULT_TEMPERAMENT: Required<Omit<Temperament, 'baseline'>> & { baseline: Required<NonNullable<Temperament['baseline']>> } = {
  baseline: { trust: 0.3, wariness: 0.2, curiosity: 0.5, mischief: 0.4, calm: 0.5 },
  touchTolerance: 0.7,
  biteChance: 0,
  grudgeHalfLifeDays: 1,
  appetite: 1,
  energy: 1,
  nocturnal: false,
};

export function resolveTemperament(t: Temperament | null | undefined) {
  const base = DEFAULT_TEMPERAMENT;
  return {
    ...base,
    ...(t ?? {}),
    baseline: { ...base.baseline, ...(t?.baseline ?? {}) },
  };
}
export type ResolvedTemperament = ReturnType<typeof resolveTemperament>;

/** Below this, touch is refused (touchTolerance + trust * 0.5). */
const REFUSE_BELOW = 0.3;
/** Below this, touch is put up with rather than loved. */
const TOLERATE_BELOW = 0.75;
/** A grudge from one rough run of pokes tops out here: twelve refusals weigh about what three do. */
export const GRUDGE_CEILING = 0.25;
/** Refusals can rattle her, but never past this, so the sulk is gone in about an hour. */
const REFUSAL_STRESS_CEILING = 0.6;

/** A need past this line gets looked after by the house. */
export const SETTLE_LINE = 0.65;
/** Where the house leaves a need once it has looked after it. */
const SETTLED_TO = 0.2;

const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);
const round = (n: number) => Math.round(n * 1000) / 1000;

/** A newly arrived familiar's body, resting on its own baseline. */
export function freshChemistry(temperament?: Temperament | null): Chemistry {
  const t = resolveTemperament(temperament);
  return {
    hunger: 0.2, fatigue: 0.15, boredom: 0.2, loneliness: 0.2,
    joy: 0.5, calm: t.baseline.calm, warmth: 0.4,
    stress: 0.1, startle: 0, sleepiness: 0,
    trust: t.baseline.trust, wariness: t.baseline.wariness,
    curiosity: t.baseline.curiosity, mischief: t.baseline.mischief, grudge: 0,
  };
}

/** Reads stored JSON back into a whole body; anything missing or broken rests at fresh. */
export function parseChemistry(raw: unknown, temperament?: Temperament | null): Chemistry {
  const fresh = freshChemistry(temperament);
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw) as Record<string, unknown>; } catch { obj = {}; }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }
  const out = { ...fresh };
  for (const c of CHEMICALS) {
    const v = obj[c];
    if (typeof v === 'number' && Number.isFinite(v)) out[c] = clamp(v);
  }
  return out;
}

/** Something the house did while nobody was looking. One per need per tick, for the diary. */
export interface HouseCare { need: Need }

/** Per hour: how fast each need builds before appetite/energy. */
const NEED_RATE: Record<Need, number> = { hunger: 0.06, fatigue: 0.04, boredom: 0.05, loneliness: 0.035 };

function isNight(hourOfDay: number): boolean {
  return hourOfDay >= 23 || hourOfDay < 6;
}

/**
 * Moves one body forward in time. `hours` can be anything from a minute to a
 * week: long gaps run in steps and are capped, because past a day or so the
 * no-guilt rule has already settled everything. Returns the new body and what
 * the house looked after along the way (each need named at most once).
 */
export function advance(
  chem: Chemistry,
  temperament: Temperament | null | undefined,
  hours: number,
  hourOfDay: number,
): { chemistry: Chemistry; cared: HouseCare[] } {
  const t = resolveTemperament(temperament);
  const c: Chemistry = { ...chem };
  const cared = new Set<Need>();
  let left = Math.min(Math.max(0, Number.isFinite(hours) ? hours : 0), 48);
  const night = isNight(((Math.floor(hourOfDay) % 24) + 24) % 24);

  while (left > 1e-9) {
    const dt = Math.min(left, 1 / 12); // five-minute steps
    left -= dt;

    // needs build
    c.hunger += NEED_RATE.hunger * t.appetite * dt;
    c.fatigue += NEED_RATE.fatigue * (night && !t.nocturnal ? 1.6 : 1) * dt;
    c.boredom += NEED_RATE.boredom * t.energy * dt;
    c.loneliness += NEED_RATE.loneliness * dt;

    // night
    const sleepyTarget = night !== t.nocturnal ? 0.7 : 0;
    c.sleepiness += (sleepyTarget - c.sleepiness) * 0.5 * dt;

    // reactions: the body pushing on itself
    c.stress += (c.hunger > 0.5 ? 0.04 * (c.hunger - 0.5) : 0) * dt;
    c.joy -= (c.boredom > 0.5 ? 0.05 * (c.boredom - 0.5) : 0) * dt;
    c.calm += (c.warmth - 0.4) * 0.03 * dt;
    c.stress -= c.joy * 0.04 * dt;
    c.mischief += (c.boredom > 0.45 ? 0.01 : 0) * dt;

    // everything soft drifts home
    c.joy += (0.5 - c.joy) * 0.04 * dt;
    c.warmth += (0.35 - c.warmth) * 0.02 * dt;
    c.calm += (t.baseline.calm - c.calm) * 0.05 * dt;
    c.startle *= Math.exp(-3 * dt); // a spook is gone in well under an hour
    c.stress += (0.1 - c.stress) * 0.1 * dt;
    c.curiosity += (t.baseline.curiosity - c.curiosity) * 0.01 * dt;
    c.mischief += (t.baseline.mischief - c.mischief) * 0.01 * dt;

    // the no-guilt slow values: time can only soften them
    if (c.wariness > t.baseline.wariness) {
      c.wariness = Math.max(t.baseline.wariness, c.wariness - 0.004 * dt);
    }
    c.grudge *= Math.pow(0.5, dt / (24 * Math.max(0.01, t.grudgeHalfLifeDays)));
    // trust: deliberately untouched by time

    // the house looks after anything that climbed too far
    for (const need of NEEDS) {
      if (c[need] > SETTLE_LINE) {
        c[need] = SETTLED_TO;
        cared.add(need);
        if (need === 'loneliness') c.warmth = Math.max(c.warmth, 0.45);
        if (need === 'boredom') c.joy = Math.max(c.joy, 0.5);
      }
    }
    for (const k of CHEMICALS) c[k] = clamp(c[k]);
  }

  for (const k of CHEMICALS) c[k] = round(c[k]);
  return { chemistry: c, cared: [...cared].map((need) => ({ need })) };
}

/** How a moment landed, for the reaction lines the app draws. */
export type Outcome = 'loved' | 'tolerated' | 'refused' | 'bit';

/**
 * Somebody does something to the familiar. `roll` is a 0..1 random the caller
 * supplies (so tests can pin it). Every action is a real moment: it can be
 * loved, put up with, refused, or (for some) bitten. Refusing never lowers
 * trust either; it costs a little calm and, for the touchy, a small grudge
 * that stops growing after a few pokes and never sets the mood.
 */
export function interact(
  chem: Chemistry,
  temperament: Temperament | null | undefined,
  action: FamiliarAction,
  roll: number,
): { chemistry: Chemistry; outcome: Outcome } {
  const t = resolveTemperament(temperament);
  const c: Chemistry = { ...chem };
  let outcome: Outcome = 'loved';
  const touch = action === 'cuddle' || action === 'boop';
  const reach = t.touchTolerance + c.trust * 0.5;
  // A grudge is remembered, not shouted: it never sets the mood, it only
  // slows how fast she warms back up.
  const warmBy = (n: number) => { c.trust += n * (1 - c.grudge); };

  if (action === 'boop' && t.biteChance > 0 && roll < t.biteChance) {
    outcome = 'bit';
    c.mischief += 0.05;
    c.joy += 0.05; // a bite well delivered is its own reward
    c.startle += 0.1;
  } else if (touch && reach < REFUSE_BELOW) {
    outcome = 'refused';
    if (c.stress < REFUSAL_STRESS_CEILING) c.stress = Math.min(REFUSAL_STRESS_CEILING, c.stress + 0.08);
    c.startle += 0.2;
    // each poke in a row adds less, so one rough evening is one grudge
    c.grudge += 0.06 * Math.max(0, 1 - c.grudge / GRUDGE_CEILING);
    c.calm -= 0.05;
  } else if (touch && reach < TOLERATE_BELOW) {
    outcome = 'tolerated';
    c.warmth += 0.05;
    c.loneliness -= 0.1;
    warmBy(0.01);
    c.grudge -= 0.02;
  } else {
    switch (action) {
      case 'feed':
        c.hunger -= 0.45; c.joy += 0.08; warmBy(0.02); c.stress -= 0.05; c.grudge -= 0.02;
        break;
      case 'cuddle':
        c.warmth += 0.2; c.loneliness -= 0.35; c.calm += 0.08; warmBy(0.02); c.grudge -= 0.05;
        break;
      case 'play':
        c.boredom -= 0.4; c.joy += 0.15 * t.energy; c.fatigue += 0.08; c.mischief += 0.02; warmBy(0.015);
        break;
      case 'talk':
        c.loneliness -= 0.2; c.curiosity += 0.04; c.calm += 0.03; warmBy(0.015); c.grudge -= 0.02;
        break;
      case 'boop':
        c.startle += 0.15; c.joy += 0.1; c.loneliness -= 0.05; warmBy(0.005);
        break;
    }
  }
  for (const k of CHEMICALS) c[k] = round(clamp(c[k]));
  return { chemistry: c, outcome };
}

/** The mood, read off the body. Order matters: the loudest signal speaks first. */
export function moodOf(c: Chemistry): Mood {
  if (c.startle > 0.35) return 'startled';
  if (c.stress > 0.55) return 'grumpy'; // a grudge alone never makes her angry
  if (c.sleepiness > 0.5 || c.fatigue > 0.55) return 'sleepy';
  if (c.hunger > 0.5) return 'peckish';
  if (c.joy > 0.75 && c.fatigue < 0.3) return 'wired';
  if (c.mischief > 0.6) return 'mischievous';
  if (c.warmth > 0.6 && c.trust > 0.4) return 'affectionate';
  if (c.joy > 0.6) return 'playful';
  if (c.curiosity > 0.6) return 'curious';
  return 'content';
}
