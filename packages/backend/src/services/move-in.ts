// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Moving in: where a brand new house is in its first walk through the door.
 *
 * Kept on the server (one row in the config table), so the phone and the
 * laptop always agree on the screen. A house where the owner has ever said
 * something counts as moved in, whatever else it holds: it never sees the
 * wizard, and is remembered as such so clearing the chat later can't bring
 * the wizard up.
 */
import { getConfig, setConfig } from './db/config.js';
import { getDb } from './db/init.js';
import { residents } from './residents.js';

export const MOVE_IN_KEY = 'house.move_in';

export const MOVE_IN_STEPS = ['who', 'faces', 'look', 'hello'] as const;
export type MoveInStep = (typeof MOVE_IN_STEPS)[number];

/** Why a hello didn't happen, as a code; the words for each live in @bytelight/shared (house-words.ts). */
export type HelloTrouble =
  | 'claude_signed_out' | 'claude_missing'
  | 'codex_signed_out' | 'codex_missing'
  | 'gemini_missing' | 'api_trouble' | 'other';

export interface HelloState {
  status: 'idle' | 'running' | 'done' | 'failed';
  threadId?: string;
  startedAt?: string;
  messageIds?: string[];
  trouble?: HelloTrouble;
  detail?: string;
}

export interface MoveInState {
  step: MoveInStep;
  /** 'each' = a box per companion, 'whole' = one file for all of them. */
  mode: 'each' | 'whole';
  /** What she has put in the boxes so far, by companion id. */
  drafts: Record<string, string>;
  whole: string;
  hello: HelloState;
  /** Set once: through the wizard, or a house that was already lived in. */
  finished?: { at: string; how: 'wizard' | 'lived_in' };
}

const fresh = (): MoveInState => ({ step: 'who', mode: 'each', drafts: {}, whole: '', hello: { status: 'idle' } });

export function readMoveIn(): MoveInState {
  try {
    const raw = JSON.parse(getConfig(MOVE_IN_KEY) || 'null') as Partial<MoveInState> | null;
    if (raw && typeof raw === 'object') return { ...fresh(), ...raw };
  } catch { /* unreadable: start from the first screen */ }
  return fresh();
}

export function writeMoveIn(patch: Partial<MoveInState>): MoveInState {
  const next = { ...readMoveIn(), ...patch };
  setConfig(MOVE_IN_KEY, JSON.stringify(next));
  return next;
}

/** True once the owner has said anything, anywhere. A companion's own bells don't count. */
export function ownerHasSpoken(): boolean {
  return getDb().prepare("SELECT 1 FROM messages WHERE role = 'user' LIMIT 1").get() !== undefined;
}

export function finishMoveIn(how: 'wizard' | 'lived_in'): void {
  if (readMoveIn().finished) return;
  // What was pasted is in CLAUDE.md now; the drafts have done their job.
  writeMoveIn({ finished: { at: new Date().toISOString(), how }, drafts: {}, whole: '' });
}

/**
 * Whether this house is still moving in. Asked at boot, by every bell and by
 * the app. An unreadable database answers no: an existing house must never be
 * stopped by this.
 */
export function movingIn(): boolean {
  try {
    if (readMoveIn().finished) return false;
    if (ownerHasSpoken()) {
      finishMoveIn('lived_in');
      return false;
    }
    return residents().length > 0;
  } catch {
    return false;
  }
}
