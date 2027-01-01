// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The house's ears: the sounds in a recording that words leave out. Runs on
// this machine, sends nothing anywhere, keeps nothing. Always an extra: when it
// is off, slow or broken, the words go through without it.
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getConfig, setConfig } from './db.js';
import { soundsFrom, type HeardSound } from './ear-sounds.js';
import { toLocalSttWav } from './local-stt.js';

export const EARS_CONFIG_KEY = 'voice.ears';
/** Until the owner says otherwise. */
const ON_BY_DEFAULT = true;
const MAX_RSS_MB = Number(process.env.EARS_WORKER_MAX_RSS_MB) || 400;
const LISTEN_TIMEOUT_MS = 20_000;
/** Nobody has said anything for a while: give the memory back. */
const IDLE_MS = 10 * 60_000;
/** After this many failures in a row it stops trying until the house restarts or the switch is flipped. */
const GIVE_UP_AFTER = 3;

interface Pending { resolve: (peaks: Float32Array) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
let worker: ChildProcess | null = null;
let idle: NodeJS.Timeout | null = null;
let nextId = 1;
let failures = 0;
const pending = new Map<number, Pending>();

export function earsOn(): boolean {
  try {
    const saved = getConfig(EARS_CONFIG_KEY);
    return saved === null || saved === undefined ? ON_BY_DEFAULT : saved === 'on';
  } catch {
    return false; // no database in isolated service tests
  }
}

export function setEars(on: boolean): void {
  setConfig(EARS_CONFIG_KEY, on ? 'on' : 'off');
  failures = 0;
  if (!on) shutdownEars();
}

/** False once it has failed too often to be worth another try. */
export function earsWorking(): boolean {
  return failures < GIVE_UP_AFTER;
}

function settle(id: number): Pending | undefined {
  const request = pending.get(id);
  if (request) {
    pending.delete(id);
    clearTimeout(request.timer);
  }
  return request;
}

function retire(child: ChildProcess): void {
  if (worker === child) worker = null;
  child.kill();
}

function spawnWorker(): ChildProcess {
  const child = fork(fileURLToPath(new URL('./ears-worker.js', import.meta.url)), [], {
    serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    execArgv: process.execArgv.filter((arg) => !arg.startsWith('--inspect')),
  });
  // It never keeps the house from closing.
  child.unref();
  child.channel?.unref();
  child.on('message', (msg: { id: number; peaks?: Float32Array; error?: string; rssMb?: number }) => {
    const request = settle(msg.id);
    if (msg.peaks) request?.resolve(msg.peaks);
    else request?.reject(new Error(msg.error || 'unknown error'));
    if (msg.rssMb && msg.rssMb > MAX_RSS_MB && pending.size === 0) retire(child);
  });
  const gone = (why: string) => {
    if (worker !== child) return;
    worker = null;
    for (const id of [...pending.keys()]) settle(id)?.reject(new Error(why));
  };
  child.on('error', (err) => gone(err.message));
  child.on('exit', () => gone('the ears stopped mid-listen'));
  return child;
}

function peaksOf(pcm: Uint8Array): Promise<Float32Array> {
  worker ??= spawnWorker();
  const child = worker;
  const id = nextId++;
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => { if (worker && pending.size === 0) retire(worker); }, IDLE_MS);
  idle.unref();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      settle(id);
      child.kill('SIGKILL');
      reject(new Error(`no answer in ${LISTEN_TIMEOUT_MS / 1000} seconds`));
    }, LISTEN_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    child.send({ id, pcm }, (err) => { if (err) settle(id)?.reject(err); });
  });
}

/** Gets the ears ready while somebody is still talking: loading takes about a second. */
export function warmEars(): void {
  if (worker || !earsOn() || !earsWorking()) return;
  peaksOf(new Uint8Array(0)).catch(() => { /* listening for real will say what's wrong */ });
}

/** The sound itself out of a 16 kHz mono 16-bit WAV. */
export function pcmOf(wav: Buffer): Buffer {
  if (wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') throw new Error('not a WAV');
  let rightKind = false;
  for (let at = 12; at + 8 <= wav.length;) {
    const name = wav.toString('latin1', at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    const body = at + 8;
    if (name === 'fmt ') rightKind = wav.readUInt16LE(body + 2) === 1 && wav.readUInt32LE(body + 4) === 16_000 && wav.readUInt16LE(body + 14) === 16;
    if (name === 'data') {
      if (!rightKind) throw new Error('not 16 kHz mono 16-bit');
      return wav.subarray(body, Math.min(wav.length, body + size));
    }
    at = body + size + (size & 1);
  }
  throw new Error('a WAV with no sound in it');
}

/** Never throws, and never keeps anybody waiting longer than the caller allows. */
export async function listenForSounds(audio: Buffer, mimeType: string): Promise<HeardSound[]> {
  if (!earsOn() || !earsWorking()) return [];
  try {
    const startedAt = Date.now();
    const sounds = soundsFrom(await peaksOf(pcmOf(await toLocalSttWav(audio, mimeType))));
    failures = 0;
    if (sounds.length > 0) console.log(`[Ears] ${sounds.join(', ')} (${Date.now() - startedAt}ms)`);
    return sounds;
  } catch (err) {
    failures++;
    console.warn(`[Ears] Couldn't listen (${err instanceof Error ? err.message : String(err)}); the words go through without it${earsWorking() ? '' : ', and it stops trying until the switch is flipped or the house restarts'}`);
    return [];
  }
}

export function shutdownEars(): void {
  if (idle) clearTimeout(idle);
  idle = null;
  const child = worker;
  worker = null;
  for (const id of [...pending.keys()]) settle(id)?.reject(new Error('the ears were switched off'));
  if (child) { child.disconnect?.(); child.kill(); }
}
