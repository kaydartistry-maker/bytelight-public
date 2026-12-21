// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Studio Sound, Audition: short samples to hear before spending.
 *
 * Twelve samples, her pick: the Effects and Instrumental idea tiles (five
 * each) plus one new tile on each, made once on OpenArt. Effects run 4
 * seconds, music 15 (OpenArt charges music by the started minute, so 15
 * costs what 10 does). Nothing is made until she taps Make samples and
 * confirms OpenArt's own quote; this file never starts a run by itself.
 *
 * The samples live in their own folder beside the gallery, not in Library,
 * and are served from there every time after.
 */

import { promises as fs, existsSync } from 'fs';
import { dirname, join } from 'path';
import { ImageGenError, STUDIO_UPLOADS_DIR } from './image-gen.js';
import { priceOpenArtSound, runOpenArtAudioTool, resourceKind, soundDeps } from './studio-sound.js';

export const AUDITION_DIR = join(dirname(STUDIO_UPLOADS_DIR), 'studio-audition');

export interface AuditionSample {
  key: string;
  room: 'effects' | 'music';
  prompt: string;
  /** Seconds. */
  duration: number;
}

/** The idea tile a sample belongs to goes by this key, on the phone too. */
export function auditionKey(prompt: string): string {
  return prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

const EFFECTS = [
  'Rain on a tin roof, distant thunder',
  'A door slamming in an empty hall',
  'A crowd cheering in an arena',
  'A quick whoosh for a transition',
  'Glass breaking on a tile floor',
  'Footsteps on a wooden floor',
];
const MUSIC = [
  'Lo-fi beat with soft piano',
  'Cinematic strings that build and soar',
  'Funky bass groove with tight drums',
  'Dreamy ambient synth pads',
  'Electro-funk, horns, heavy groove',
  'Bossa nova guitar, warm and slow',
];

export const AUDITION_SAMPLES: AuditionSample[] = [
  ...EFFECTS.map((prompt) => ({ key: auditionKey(prompt), room: 'effects' as const, prompt, duration: 4 })),
  ...MUSIC.map((prompt) => ({ key: auditionKey(prompt), room: 'music' as const, prompt, duration: 15 })),
];

function toolFor(s: AuditionSample): { tool: string; params: Record<string, unknown> } {
  return {
    tool: s.room === 'effects' ? 'text-to-sfx' : 'text-to-music',
    params: { prompt: s.prompt, duration: s.duration, variants: 1 },
  };
}

// ─── What's made, and the run ────────────────────────────────────────

interface AuditionDeps {
  dir: string;
  exists: (path: string) => boolean;
}
let deps: AuditionDeps = { dir: AUDITION_DIR, exists: existsSync };
export function setAuditionDeps(next: Partial<AuditionDeps> | null): void {
  deps = next ? { ...deps, ...next } : { dir: AUDITION_DIR, exists: existsSync };
  run = { status: 'idle', made: 0, total: 0 };
}

export function samplePath(key: string): string | null {
  const s = AUDITION_SAMPLES.find((x) => x.key === key);
  return s ? join(deps.dir, `${s.key}.mp3`) : null;
}

/** Which samples are made (with where the phone plays them) and which are missing. */
export function auditionState(): { samples: Record<string, string>; missing: string[] } {
  const samples: Record<string, string> = {};
  const missing: string[] = [];
  for (const s of AUDITION_SAMPLES) {
    const path = samplePath(s.key)!;
    if (deps.exists(path)) samples[s.key] = `/api/studio/sound/audition/${encodeURIComponent(s.key)}.mp3`;
    else missing.push(s.key);
  }
  return { samples, missing };
}

export interface AuditionRun {
  status: 'idle' | 'running' | 'done' | 'failed';
  made: number;
  total: number;
  error?: string;
}
let run: AuditionRun = { status: 'idle', made: 0, total: 0 };
export function auditionRun(): AuditionRun { return { ...run }; }

/** OpenArt's own free quote for every missing sample, added up. Never charges. */
export async function quoteAudition(): Promise<{ credits: number; count: number; balance: number | null; issues: string[] }> {
  const { missing } = auditionState();
  let credits = 0;
  let balance: number | null = null;
  const issues: string[] = [];
  for (const key of missing) {
    const s = AUDITION_SAMPLES.find((x) => x.key === key)!;
    const { tool, params } = toolFor(s);
    const p = await priceOpenArtSound(tool, params);
    if (p.balance !== null) balance = p.balance;
    if (p.issues?.length) issues.push(...p.issues);
    if (p.credits === null) issues.push(`OpenArt gave no price for "${s.prompt}".`);
    else credits += p.credits;
  }
  return { credits, count: missing.length, balance, issues };
}

/** Makes the missing samples, one at a time, on her confirmed tap. The
 *  caller has already checked she confirmed; this refuses a second run. */
export function startAudition(): AuditionRun {
  if (run.status === 'running') throw new ImageGenError('The samples are already being made.');
  const { missing } = auditionState();
  if (!missing.length) throw new ImageGenError('Every sample is made already.');
  run = { status: 'running', made: 0, total: missing.length };
  void (async () => {
    try {
      await fs.mkdir(deps.dir, { recursive: true });
      for (const key of missing) {
        const s = AUDITION_SAMPLES.find((x) => x.key === key)!;
        const { tool, params } = toolFor(s);
        const resources = await runOpenArtAudioTool(tool, params);
        const res = resources.find((r) => resourceKind(r) !== 'video' && r.url);
        if (!res?.url) throw new ImageGenError(`OpenArt sent no sound for "${s.prompt}".`);
        const resp = await soundDeps().fetch(res.url, { signal: AbortSignal.timeout(300_000) });
        if (!resp.ok) throw new ImageGenError(`Could not download the sample for "${s.prompt}" (${resp.status}).`);
        await fs.writeFile(samplePath(key)!, Buffer.from(await resp.arrayBuffer()));
        run = { ...run, made: run.made + 1 };
      }
      run = { ...run, status: 'done' };
    } catch (error) {
      // What was made stays made; Make samples offers only the rest next time.
      run = { ...run, status: 'failed', error: error instanceof Error ? error.message : 'The samples stopped.' };
    }
  })();
  return { ...run };
}
