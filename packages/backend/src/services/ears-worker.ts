// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The ears' own process: the sound model runs here, never in the house itself,
// the same way embeddings-worker.ts keeps the memory search model outside.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-node';
import { errMessage } from '../util/errors.js';

/** Made from Google's YAMNet weights by tools/make-yamnet.py. */
const MODEL = fileURLToPath(new URL('../../assets/ears/yamnet.onnx', import.meta.url));
const MODEL_SHA256 = '286a04a48671a77ce723b2087a5f9c6304b9940a4eef3902871f5603ea854157';
const RATE = 16_000;
const WINDOW = 15_600; // 0.975 s, what the model takes
const LABELS = 521;
const AT_ONCE = 16;
/** A quarter of a second between looks, so half a giggle isn't split in two. Wider for a long recording. */
const STEP = 3_840;
const LONG_STEP = 7_680;
const LONG = 60 * RATE;

let session: Promise<ort.InferenceSession> | null = null;

async function load(): Promise<ort.InferenceSession> {
  const model = await readFile(MODEL);
  if (createHash('sha256').update(model).digest('hex') !== MODEL_SHA256) throw new Error('the sound model is not the one this was built with');
  return ort.InferenceSession.create(model, { intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false });
}

async function listen(pcm: Uint8Array): Promise<Float32Array> {
  session ??= load().catch((err) => { session = null; throw err; });
  const model = await session;
  const samples = pcm.byteLength >> 1;
  const view = new DataView(pcm.buffer, pcm.byteOffset, samples * 2);
  const step = samples > LONG ? LONG_STEP : STEP;
  const windows = Math.max(1, Math.ceil((samples - WINDOW) / step) + 1);
  const peaks = new Float32Array(LABELS);
  // One buffer for the whole recording: a new one per batch piled up to hundreds of MB.
  const batch = new Float32Array(Math.min(AT_ONCE, windows) * WINDOW);
  for (let from = 0; from < windows; from += AT_ONCE) {
    const count = Math.min(AT_ONCE, windows - from);
    const sound = batch.subarray(0, count * WINDOW).fill(0); // past the end stays silent
    for (let w = 0; w < count; w++) {
      const start = (from + w) * step;
      const end = Math.min(samples, start + WINDOW);
      for (let i = start; i < end; i++) sound[w * WINDOW + i - start] = view.getInt16(i * 2, true) / 32_768;
    }
    const { scores } = await model.run({ sound: new ort.Tensor('float32', sound, [count, WINDOW]) });
    const got = scores.data as Float32Array;
    for (let i = 0; i < got.length; i++) if (got[i] > peaks[i % LABELS]) peaks[i % LABELS] = got[i];
    scores.dispose();
  }
  return peaks;
}

if (!process.send) {
  console.error('[ears-worker] Not spawned via fork IPC — exiting.');
  process.exit(1);
}

process.on('message', async (msg: { id: number; pcm: Uint8Array }) => {
  try {
    const peaks = await listen(msg.pcm);
    process.send?.({ id: msg.id, peaks, rssMb: Math.round(process.memoryUsage.rss() / 1024 / 1024) });
  } catch (err) {
    process.send?.({ id: msg.id, error: errMessage(err) });
  }
});

process.on('disconnect', () => process.exit(0));
