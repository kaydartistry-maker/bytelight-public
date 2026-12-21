// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  AUDITION_SAMPLES,
  auditionKey,
  auditionRun,
  auditionState,
  quoteAudition,
  setAuditionDeps,
  startAudition,
} from './studio-sound-audition.js';
import { setSoundDeps } from './studio-sound.js';
import { pickVoicePreviews, previewFor } from './studio-sound-voices.js';
import { setElevenDeps } from './studio-sound-elevenlabs.js';

// Every OpenArt call and download here is fake: nothing is charged.

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'audition-')); setAuditionDeps({ dir }); });
afterEach(() => { setAuditionDeps(null); setSoundDeps(null); setElevenDeps(null); rmSync(dir, { recursive: true, force: true }); });

/** Waits for the background run to finish, so no test leaks into the next. */
async function settle() {
  for (let i = 0; i < 200 && auditionRun().status === 'running'; i += 1) await new Promise((r) => setTimeout(r, 10));
}

function fakeOpenArt(log: Array<[string, Record<string, unknown>]>, opts: { credits?: (tool: string) => number; failOn?: string } = {}) {
  return async (name: string, args: Record<string, unknown>) => {
    log.push([name, args]);
    const params = (args.params ?? {}) as { prompt?: string };
    if (name === 'openart_tool_form_get') {
      return JSON.stringify({ balance: 7549, check: { totalCredits: opts.credits ? opts.credits(String(args.tool)) : (args.tool === 'text-to-sfx' ? 5 : 80), affordable: true } });
    }
    if (name === 'openart_run_audio_tool') {
      if (opts.failOn && params.prompt === opts.failOn) return JSON.stringify({ status: 'FAILED', error: 'no' });
      return JSON.stringify({ historyId: `h_${auditionKey(params.prompt ?? '')}`, status: 'PENDING' });
    }
    if (name === 'openart_creation_wait') return JSON.stringify({ status: 'COMPLETED', resources: [{ url: `https://cdn/${String(args.historyId)}.mp3` }] });
    throw new Error(`unexpected ${name}`);
  };
}

describe('the twelve samples', () => {
  it('are her six effects at 4 seconds and six music styles at 15', () => {
    assert.equal(AUDITION_SAMPLES.length, 12);
    assert.deepEqual(AUDITION_SAMPLES.filter((s) => s.room === 'effects').map((s) => s.duration), [4, 4, 4, 4, 4, 4]);
    assert.deepEqual(AUDITION_SAMPLES.filter((s) => s.room === 'music').map((s) => s.duration), [15, 15, 15, 15, 15, 15]);
    assert.ok(AUDITION_SAMPLES.some((s) => s.prompt === 'Footsteps on a wooden floor'));
    assert.ok(AUDITION_SAMPLES.some((s) => s.prompt === 'Bossa nova guitar, warm and slow'));
  });

  it('go by a key the phone works out from the tile', () => {
    assert.equal(auditionKey('Rain on a tin roof, distant thunder'), 'rain-on-a-tin-roof-distant-thunder');
    assert.equal(new Set(AUDITION_SAMPLES.map((s) => s.key)).size, 12);
  });

  it('none is made to start', () => {
    assert.equal(auditionState().missing.length, 12);
    assert.deepEqual(auditionState().samples, {});
  });
});

describe('the quote', () => {
  it('adds up OpenArt\'s own free checks: 6 x 5 + 6 x 80 = 510, and runs nothing', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    setSoundDeps({ call: fakeOpenArt(log) });
    const q = await quoteAudition();
    assert.deepEqual(q, { credits: 510, count: 12, balance: 7549, issues: [] });
    assert.ok(log.every(([n]) => n === 'openart_tool_form_get'));
    assert.deepEqual(log[0][1].params, { prompt: 'Rain on a tin roof, distant thunder', duration: 4, variants: 1 });
  });

  it('quotes only what is missing', async () => {
    writeFileSync(join(dir, `${AUDITION_SAMPLES[0].key}.mp3`), 'x');
    setSoundDeps({ call: fakeOpenArt([]) });
    assert.equal((await quoteAudition()).credits, 505);
  });
});

describe('making them', () => {
  it('makes each missing sample once, into its own folder, never into Library', async () => {
    const log: Array<[string, Record<string, unknown>]> = [];
    const stored: string[] = [];
    setSoundDeps({
      call: fakeOpenArt(log),
      sleep: async () => {},
      fetch: (async (url: string) => new Response(`audio:${url}`)) as typeof fetch,
      store: async (e) => { stored.push(e); return 'nope'; },
    });
    assert.equal(startAudition().status, 'running');
    assert.throws(() => startAudition(), /already being made/);
    await settle();
    assert.deepEqual(auditionRun(), { status: 'done', made: 12, total: 12 });
    assert.equal(stored.length, 0);
    const first = AUDITION_SAMPLES[0];
    assert.ok(existsSync(join(dir, `${first.key}.mp3`)));
    assert.match(readFileSync(join(dir, `${first.key}.mp3`), 'utf8'), /h_rain-on-a-tin-roof/);
    assert.equal(auditionState().missing.length, 0);
    assert.equal(auditionState().samples[first.key], `/api/studio/sound/audition/${first.key}.mp3`);
    assert.throws(() => startAudition(), /made already/);
  });

  it('keeps what was made when one fails, and says which', async () => {
    setSoundDeps({
      call: fakeOpenArt([], { failOn: 'A crowd cheering in an arena' }),
      sleep: async () => {},
      fetch: (async () => new Response('a')) as typeof fetch,
    });
    startAudition();
    await settle();
    const r = auditionRun();
    assert.equal(r.status, 'failed');
    assert.equal(r.made, 2);
    assert.match(r.error!, /text-to-sfx/);
    assert.equal(auditionState().missing.length, 10);
  });
});

describe('voice previews', () => {
  it('reads ElevenLabs\' own free preview per voice, https only', () => {
    const map = pickVoicePreviews({ voices: [
      { voice_id: 'teacup-id', preview_url: 'https://storage/teacup.mp3' },
      { voice_id: 'lantern-id', preview_url: null },
      { voice_id: 'x', preview_url: 'http://insecure' },
    ] });
    assert.deepEqual([...map.entries()], [['teacup-id', 'https://storage/teacup.mp3']]);
    setElevenDeps({ env: () => ({ ELEVENLABS_VOICE_ID_TEACUP: 'teacup-id', ELEVENLABS_VOICE_ID_LANTERN: 'lantern-id' }) });
    assert.equal(previewFor('teacup', map), 'https://storage/teacup.mp3');
    assert.equal(previewFor('lantern', map), null);
    assert.equal(previewFor('kettle', map), null);
  });
});
