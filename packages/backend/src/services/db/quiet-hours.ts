// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The house's quiet hours, in one place she can see and change.
 *
 * The follow-up quiet window is the intentions' own (intentions.ts): no
 * follow-up from a companion fires or nudges inside it. It defaults to
 * 3 to 9 AM; it is a setting shown in Portals, reading and writing the same
 * two config keys the intentions already read, so changing it here changes
 * it for follow-ups too.
 *
 * Do-not-disturb (dnd_enabled, dnd_start, dnd_end) is separate and off unless
 * she turns it on; it is reported here so her phone can keep it too.
 *
 * Portals' background notices are silent inside either window, except work
 * notices on a day with work booked (only if a module registers work days).
 */
import { getConfig, getConfigBool, setConfig } from './config.js';
import { INTENTION_DEFAULTS } from './intentions.js';

const START_KEY = 'intentions.quiet_start';
const END_KEY = 'intentions.quiet_end';
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface QuietWindow {
  /** HH:MM, house time. */
  start: string;
  end: string;
  /** False when start and end are the same: no quiet hours at all. */
  on: boolean;
}

function hhmm(v: string | null | undefined, fallback: string): string {
  const t = (v ?? '').trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return fallback;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** The follow-up quiet window as the intentions read it. */
export function followUpQuiet(): QuietWindow {
  const start = hhmm(getConfig(START_KEY), INTENTION_DEFAULTS.quietStart);
  const end = hhmm(getConfig(END_KEY), INTENTION_DEFAULTS.quietEnd);
  return { start, end, on: start !== end };
}

/** Her change. The same start and end means no quiet hours. */
export function setFollowUpQuiet(input: { start?: unknown; end?: unknown }): QuietWindow {
  const cur = followUpQuiet();
  const next = { start: cur.start, end: cur.end };
  for (const key of ['start', 'end'] as const) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !HHMM.test(v)) throw new Error(`Quiet hours ${key} is a time like 03:00.`);
    next[key] = v;
  }
  setConfig(START_KEY, next.start);
  setConfig(END_KEY, next.end);
  return followUpQuiet();
}

/** Her do-not-disturb window, when she has it on. */
export function doNotDisturb(): QuietWindow {
  const on = getConfigBool('dnd_enabled', false);
  const start = hhmm(getConfig('dnd_start'), '23:00');
  const end = hhmm(getConfig('dnd_end'), '07:00');
  return { start, end, on: on && start !== end };
}
