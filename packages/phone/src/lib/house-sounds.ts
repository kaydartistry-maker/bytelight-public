// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The house's small sounds, made on the spot by the phone's own audio engine.
 *
 * Everything here is optional texture. One switch turns all of it off, nothing
 * plays before the owner has touched the screen, and every failure is silent.
 */

const KEY = 'bytelight.house-sounds';

export function houseSoundsOn(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setHouseSounds(on: boolean): void {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  window.dispatchEvent(new Event('bytelight:house-sounds'));
}

/**
 * The owner asked for house sounds even when the phone's ringer is off. An
 * iPhone treats sounds a page makes as "ambient" (silenced by the switch)
 * unless the page says they are playback, which it can since iOS 16.4. On
 * phones without that setting this does nothing and the switch still wins.
 * The speaker button in the house is the off switch now.
 */
export function throughSilentSwitch(nav: unknown = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  try {
    const session = (nav as { audioSession?: { type?: string } } | undefined)?.audioSession;
    if (!session || !('type' in session)) return false;
    if (session.type !== 'playback') session.type = 'playback';
    return true;
  } catch { return false; }
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (!houseSoundsOn()) return null;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx ??= new Ctor();
    throughSilentSwitch();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx;
  } catch { return null; }
}

/**
 * Phones keep an audio engine asleep until the screen is touched. A sound asked
 * for before that waits for the next touch. Most sounds give up quietly after a
 * little while; pass null as the patience to wait for the first touch however
 * long it takes. iPhones count a finished tap, not a finger
 * going down, as permission to play, so every kind of touch is listened for.
 */
const WAKE_EVENTS = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
type Waker = Pick<Window, 'addEventListener' | 'removeEventListener' | 'setTimeout' | 'clearTimeout'>;
export function whenAwake(c: AudioContext, play: () => void, patienceMs: number | null = 20_000, target: Waker = window): void {
  if (c.state === 'running') { play(); return; }
  let done = false;
  let timer: number | undefined;
  const wake = () => {
    // resume() has to be called inside the touch itself, or the phone refuses.
    let resumed: Promise<void>;
    try { resumed = c.resume(); } catch { return; }
    void resumed.then(() => { if (c.state === 'running') finish(true); }, () => undefined);
  };
  const changed = () => { if (c.state === 'running') finish(true); };
  const finish = (run: boolean) => {
    if (done) return;
    done = true;
    c.removeEventListener('statechange', changed);
    WAKE_EVENTS.forEach((e) => target.removeEventListener(e, wake, true));
    if (timer !== undefined) target.clearTimeout(timer);
    if (run) play();
  };
  if (patienceMs !== null) timer = target.setTimeout(() => finish(false), patienceMs);
  c.addEventListener('statechange', changed);
  WAKE_EVENTS.forEach((e) => target.addEventListener(e, wake, true));
}

let noise: AudioBuffer | null = null;
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return noise;
}

/** A burst of filtered noise: the body of a tick, a clack or a snap. */
function hiss(c: AudioContext, at: number, length: number, peak: number, filter: BiquadFilterType, from: number, to: number, q = 0.8): void {
  const source = c.createBufferSource();
  source.buffer = noiseBuffer(c);
  source.loop = true;
  const shape = c.createBiquadFilter();
  shape.type = filter;
  shape.Q.value = q;
  shape.frequency.setValueAtTime(from, at);
  shape.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.02, length / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(shape); shape.connect(gain); gain.connect(c.destination);
  source.start(at, Math.random() * 0.5);
  source.stop(at + length + 0.05);
}

function tone(c: AudioContext, at: number, length: number, peak: number, from: number, to: number, type: OscillatorType = 'sine'): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.03, length / 3));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain); gain.connect(c.destination);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

// ── The d20 ──────────────────────────────────────────────────────────────────
// Doubles & Dice's roll: one short recording, with a clatter
// made on the spot until /sounds/dice-roll.mp3 exists.
let diceRoll: Promise<AudioBuffer | null> | null = null;
function diceRollBuffer(c: AudioContext): Promise<AudioBuffer | null> {
  diceRoll ??= fetch('/sounds/dice-roll.mp3')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('no dice roll'))))
    .then((bytes) => c.decodeAudioData(bytes))
    .catch(() => null);
  return diceRoll;
}

/** A die skittering across a table and knocking to a stop. */
function clatter(c: AudioContext, at: number): void {
  const knocks = [0, 0.09, 0.2, 0.29, 0.41, 0.5, 0.58, 0.64];
  knocks.forEach((offset, i) => {
    const fade = 1 - i / (knocks.length + 2);
    hiss(c, at + offset, 0.035, 0.16 * fade, 'bandpass', 2600 - i * 120, 1800, 3.5);
    tone(c, at + offset, 0.05, 0.05 * fade, 900 + (i % 3) * 140, 520, 'triangle');
  });
}

/** The roll of the d20: the recording, or a made-on-the-spot clatter if it can't be loaded. */
export function playDiceRoll(): void {
  const c = audio();
  if (!c) return;
  whenAwake(c, () => {
    void diceRollBuffer(c).then((buffer) => {
      const when = c.currentTime + 0.01;
      if (!buffer) { clatter(c, when); return; }
      const source = c.createBufferSource();
      const gain = c.createGain();
      source.buffer = buffer;
      gain.gain.value = 0.9;
      source.connect(gain); gain.connect(c.destination);
      source.start(when);
    });
  });
}

// ── Button clicks ────────────────────────────────────────────────────────────
// A small mechanical click on every button press, made on the spot like the
// other house sounds. It has its own switch, off until she turns it on, and
// the house-wide switch above silences it too.
const CLICK_KEY = 'bytelight.click-sounds';

export function clickSoundsOn(): boolean {
  try { return localStorage.getItem(CLICK_KEY) === 'on'; } catch { return false; }
}
export function setClickSounds(on: boolean): void {
  try { localStorage.setItem(CLICK_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  window.dispatchEvent(new Event('bytelight:house-sounds'));
}

/** What counts as a button for the click: real buttons, tabs, links, switches and pickers. */
export const CLICKABLE = 'button, [role="button"], [role="tab"], [role="switch"], a[href], summary, select, input[type="checkbox"], input[type="radio"], input[type="range"]';

/** The pressed thing to click for, or null: nothing outside a control, nothing disabled. */
export function clickTarget(target: { closest?: (selector: string) => unknown } | null): unknown {
  const hit = target?.closest?.(CLICKABLE) as { disabled?: boolean; getAttribute?: (name: string) => string | null } | null | undefined;
  if (!hit) return null;
  if (hit.disabled || hit.getAttribute?.('aria-disabled') === 'true') return null;
  if (hit.getAttribute?.('data-own-sound') != null) return null; // the picker's rows play their own sound
  return hit;
}

/**
 * The click sounds to choose between. Each is a tiny recipe of noise ticks and
 * tones. Kept on this phone like the switches.
 */
type ClickRecipe = (c: AudioContext, at: number) => void;
export const CLICK_STYLES: ReadonlyArray<{ id: string; name: string; plain: string; play: ClickRecipe }> = [
  { id: 'key', name: 'plastic key', plain: 'the first one: a tick with a low thump', play: (c, t) => { hiss(c, t, 0.022, 0.16, 'highpass', 3200, 1800, 0.7); tone(c, t, 0.045, 0.12, 190, 95, 'square'); } },
  { id: 'tick', name: 'soft tick', plain: 'barely there, like a fingernail on paper', play: (c, t) => { hiss(c, t, 0.012, 0.09, 'highpass', 5200, 3600, 0.6); } },
  { id: 'pop', name: 'bubble pop', plain: 'round and quick, going up', play: (c, t) => { tone(c, t, 0.06, 0.16, 300, 640, 'sine'); } },
  { id: 'drop', name: 'water drop', plain: 'a small wet plink', play: (c, t) => { tone(c, t, 0.075, 0.13, 640, 1380, 'sine'); } },
  { id: 'tock', name: 'wood tock', plain: 'a knuckle on a wooden box', play: (c, t) => { tone(c, t, 0.05, 0.17, 540, 380, 'sine'); tone(c, t, 0.02, 0.05, 1080, 900, 'triangle'); } },
  { id: 'thud', name: 'soft thud', plain: 'low and padded, no tick at all', play: (c, t) => { tone(c, t, 0.075, 0.24, 150, 70, 'sine'); } },
  { id: 'typewriter', name: 'typewriter', plain: 'a dry clack with a little bounce after', play: (c, t) => { hiss(c, t, 0.028, 0.2, 'bandpass', 2400, 1500, 1.4); tone(c, t, 0.02, 0.05, 900, 500, 'square'); hiss(c, t + 0.034, 0.014, 0.06, 'bandpass', 3000, 2200, 1.4); } },
  { id: 'switch', name: 'light switch', plain: 'two small snaps, down and up', play: (c, t) => { hiss(c, t, 0.014, 0.15, 'bandpass', 1900, 1500, 2); hiss(c, t + 0.05, 0.012, 0.1, 'bandpass', 2600, 2100, 2); } },
  { id: 'glass', name: 'glass tap', plain: 'a fingernail on a wine glass', play: (c, t) => { tone(c, t, 0.1, 0.08, 2100, 2040, 'sine'); tone(c, t, 0.06, 0.035, 3150, 3100, 'sine'); } },
  { id: 'chime', name: 'tiny bell', plain: 'one soft bell note that rings a moment', play: (c, t) => { tone(c, t, 0.2, 0.07, 1318, 1312, 'sine'); tone(c, t, 0.13, 0.03, 1976, 1970, 'sine'); } },
  { id: 'sparkle', name: 'sparkle', plain: 'two high notes, the second one higher', play: (c, t) => { tone(c, t, 0.06, 0.06, 1760, 1760, 'sine'); tone(c, t + 0.045, 0.1, 0.055, 2637, 2637, 'sine'); } },
  { id: 'blip', name: 'arcade blip', plain: 'an old video game menu', play: (c, t) => { tone(c, t, 0.05, 0.055, 660, 990, 'square'); } },
];
const CLICK_STYLE_KEY = 'bytelight.click-style';
/** What a screen that has never chosen plays. */
const DEFAULT_CLICK = 'tock';

export function clickStyle(): string {
  try { const id = localStorage.getItem(CLICK_STYLE_KEY); return CLICK_STYLES.some((s) => s.id === id) ? id as string : DEFAULT_CLICK; } catch { return DEFAULT_CLICK; }
}
export function setClickStyle(id: string): void {
  if (!CLICK_STYLES.some((s) => s.id === id)) return;
  try { localStorage.setItem(CLICK_STYLE_KEY, id); } catch { /* private mode */ }
  window.dispatchEvent(new Event('bytelight:house-sounds'));
}

let lastClick = 0;
/** One click, in the chosen style. */
export function playClick(): void {
  if (!clickSoundsOn()) return;
  const c = audio();
  if (!c || c.state !== 'running') return; // never queue clicks; a late click is worse than none
  const now = c.currentTime;
  if (now - lastClick < 0.035) return;
  lastClick = now;
  const id = clickStyle();
  (CLICK_STYLES.find((s) => s.id === id) ?? CLICK_STYLES[0]).play(c, now);
}

/** Audition one style from the picker. Plays even when button clicks are switched off (not when the whole house is muted). */
export function previewClick(id: string): void {
  const style = CLICK_STYLES.find((s) => s.id === id);
  const c = audio();
  if (!style || !c) return;
  whenAwake(c, () => { lastClick = c.currentTime; style.play(c, c.currentTime + 0.005); });
}

/** Listen for presses on anything button-like, anywhere in the house. Returns the remover. */
export function installClickSounds(): () => void {
  const onDown = (e: Event) => { if (clickTarget(e.target as Element | null)) playClick(); };
  // iPhones only let the audio engine start from a finished tap, not from the press itself,
  // so the first tap anywhere wakes it (silently) and every press after that can click.
  const wake = () => { if (clickSoundsOn()) audio(); };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('click', wake, true);
  window.addEventListener('touchend', wake, true);
  return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('click', wake, true); window.removeEventListener('touchend', wake, true); };
}
