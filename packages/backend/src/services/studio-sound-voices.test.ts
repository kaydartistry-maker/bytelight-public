// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import {
  DESIGN_MODEL,
  DIALOGUE_MODEL,
  STUDIO_LABEL,
  checkDialogue,
  cleanHiddenVoices,
  designPreviews,
  makeDialogue,
  pickStudioVoices,
  readPreviews,
  remixPreviews,
  saveDesignedVoice,
  savedDescription,
} from './studio-sound-voices.js';
import { chatVoiceId, estimateEleven, setElevenDeps } from './studio-sound-elevenlabs.js';
import { parseSoundSetup, setSoundDeps, soundLabel, startSoundJob } from './studio-sound.js';
import type { GalleryMeta } from './image-gen.js';

// Every ElevenLabs call here is fake: no key leaves the machine, nothing is charged.

afterEach(() => { setElevenDeps(null); setSoundDeps(null); });

const ENV = { ELEVENLABS_VOICE_ID_TEACUP: 'teacup-id', ELEVENLABS_VOICE_ID_LANTERN: 'lantern-id' };

function fakeEleven(body: BodyInit, headers: Record<string, string> = {}) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  setElevenDeps({
    key: () => 'test-key',
    env: () => ENV,
    now: () => 0,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
      return new Response(body, { status: 200, headers });
    }) as typeof fetch,
  });
  return calls;
}

const PREVIEWS = JSON.stringify({
  text: 'Hello there, this is how I sound.',
  previews: [
    { generated_voice_id: 'gen1', audio_base_64: 'AAA', media_type: 'audio/mpeg', duration_secs: 4.2 },
    { generated_voice_id: 'gen2', audio_base_64: 'BBB', media_type: 'audio/mpeg', duration_secs: 3.9 },
    { generated_voice_id: 'gen3', audio_base_64: 'CCC', duration_secs: 'x' },
  ],
});

describe('Studio voices', () => {
  it('a Studio voice goes by studio:<id>; chat voices by name', () => {
    setElevenDeps({ env: () => ENV });
    assert.equal(chatVoiceId('studio:AbC123xyz9'), 'AbC123xyz9');
    assert.equal(chatVoiceId('teacup'), 'teacup-id');
    assert.throws(() => chatVoiceId('studio:../x'), /not one the house knows/);
  });

  it('finds the voices Studio saved by their label, and only those', () => {
    const list = pickStudioVoices({ voices: [
      { voice_id: 'v1', name: 'Velvet', description: 'Low and warm', labels: { [STUDIO_LABEL]: 'yes' } },
      { voice_id: 'v2', name: 'Rachel', labels: {} },
      { voice_id: 'v3', name: 'Abel', labels: { [STUDIO_LABEL]: 'yes' } },
    ] });
    assert.deepEqual(list, [
      { id: 'studio:v3', name: 'Abel', description: '' },
      { id: 'studio:v1', name: 'Velvet', description: 'Low and warm' },
    ]);
  });

  it('keeps hidden voices as Studio ids only, once each', () => {
    assert.deepEqual(cleanHiddenVoices(['studio:abcd1234', 'studio:abcd1234', 'teacup', 42, 'studio:../x']), ['studio:abcd1234']);
    assert.deepEqual(cleanHiddenVoices('nope'), []);
  });

  it('nothing in the house deletes an ElevenLabs voice', () => {
    const dir = new URL('.', import.meta.url).pathname;
    const routes = join(dir, '..', 'routes');
    const files = [
      ...readdirSync(dir).filter((f) => f.startsWith('studio-sound') && !f.endsWith('.test.ts')).map((f) => join(dir, f)),
      join(routes, 'studio.ts'),
    ];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      assert.doesNotMatch(src, /method:\s*'DELETE'[^)]*\/voices|\/voices\/[^'`]*'[^)]*method:\s*'DELETE'/, `${f} deletes a voice`);
      assert.doesNotMatch(src, /router\.delete\([^)]*voices/, `${f} has a route that deletes a voice`);
    }
  });
});

describe('Design and Remix', () => {
  it('reads three previews to play, with their ids for Save', () => {
    const out = readPreviews(JSON.parse(PREVIEWS));
    assert.deepEqual(out.previews.map((p) => [p.id, p.audio, p.seconds]), [
      ['gen1', 'data:audio/mpeg;base64,AAA', 4.2],
      ['gen2', 'data:audio/mpeg;base64,BBB', 3.9],
      ['gen3', 'data:audio/mpeg;base64,CCC', null],
    ]);
    assert.equal(out.text, 'Hello there, this is how I sound.');
  });

  it('designs on the newest model, with ElevenLabs writing the preview words', async () => {
    const calls = fakeEleven(PREVIEWS, { 'character-cost': '300' });
    const out = await designPreviews('A warm, low, unhurried voice with a slight rasp');
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-voice/design');
    assert.deepEqual(calls[0].body, { voice_description: 'A warm, low, unhurried voice with a slight rasp', model_id: DESIGN_MODEL, auto_generate_text: true });
    assert.equal(out.previews.length, 3);
    assert.equal(out.charged, 300);
  });

  it('asks for a fuller description before anything is charged', async () => {
    const calls = fakeEleven(PREVIEWS);
    await assert.rejects(designPreviews('deep'), /at least 20 characters/);
    assert.equal(calls.length, 0);
  });

  it('remixes any voice, Teacup included, by its own id', async () => {
    const calls = fakeEleven(PREVIEWS);
    await remixPreviews('teacup', 'a little older, more gravel');
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-voice/teacup-id/remix');
    assert.equal((calls[0].body as { model_id: string }).model_id, DESIGN_MODEL);
  });

  it('saves a preview as a new Studio voice, marked with the Studio label', async () => {
    const calls = fakeEleven(JSON.stringify({ voice_id: 'newVoice123' }));
    const v = await saveDesignedVoice({ name: ' Gravel Teacup ', description: 'a little older, more gravel', generatedId: 'gen2', remixOf: 'Teacup' });
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-voice');
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].body, {
      voice_name: 'Gravel Teacup',
      voice_description: 'Remix of Teacup: a little older, more gravel',
      generated_voice_id: 'gen2',
      labels: { [STUDIO_LABEL]: 'yes' },
    });
    assert.deepEqual(v, { id: 'studio:newVoice123', name: 'Gravel Teacup', description: 'Remix of Teacup: a little older, more gravel' });
  });

  it('keeps a saved description within ElevenLabs\' 20 to 1,000 characters', () => {
    assert.equal(savedDescription('older'), 'older (a Studio voice)');
    assert.equal(savedDescription('x'.repeat(1200)).length, 1000);
  });
});

describe('Dialogue', () => {
  it('cleans its lines and keeps Studio voice ids as they are', () => {
    const setup = parseSoundSetup({ room: 'dialogue', engine: 'openart', lines: [
      { voice: 'TEACUP', text: ' [laughs] You again? ' },
      { voice: 'studio:AbC123xyz9', text: 'Me again.' },
      { voice: 'lantern', text: '   ' },
      'junk',
    ] });
    assert.deepEqual(setup, { room: 'dialogue', engine: 'elevenlabs', lines: [
      { voice: 'teacup', text: '[laughs] You again?' },
      { voice: 'studio:AbC123xyz9', text: 'Me again.' },
    ] });
  });

  it('refuses a take ElevenLabs would refuse, before it queues', () => {
    setElevenDeps({ env: () => ENV });
    assert.throws(() => checkDialogue([]), /at least one line/);
    assert.throws(() => checkDialogue([{ voice: 'teacup', text: 'x'.repeat(2001) }]), /2001 characters/);
    assert.throws(() => checkDialogue([{ voice: 'kettle', text: 'hi' }]), /Kettle's voice is not set up yet/);
    assert.throws(() => startSoundJob({ room: 'dialogue', engine: 'elevenlabs' }), /at least one line/);
  });

  it('estimates by its characters and goes by its first line in the queue', () => {
    const setup = { room: 'dialogue' as const, engine: 'elevenlabs' as const, lines: [{ voice: 'teacup', text: 'Hey.' }, { voice: 'lantern', text: 'Hello.' }] };
    assert.deepEqual(estimateEleven(setup), { engine: 'elevenlabs', estimate: true, credits: 10, basis: '10 characters of dialogue' });
    assert.equal(soundLabel(setup), 'Hey.');
  });

  it('sends every line with its own voice on Eleven v4, and files one take', async () => {
    const stored: GalleryMeta[] = [];
    setSoundDeps({ store: async (_e, _p, _b, meta) => { stored.push(meta); return 'snd_1.mp3'; } });
    const calls = fakeEleven('dialogue-audio', { 'character-cost': '40' });
    const out = await makeDialogue({ room: 'dialogue', engine: 'elevenlabs', lines: [{ voice: 'teacup', text: 'Hey.' }, { voice: 'studio:AbC123xyz9', text: 'Hi!' }] });
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-dialogue');
    assert.deepEqual(calls[0].body, { inputs: [{ text: 'Hey.', voice_id: 'teacup-id' }, { text: 'Hi!', voice_id: 'AbC123xyz9' }], model_id: DIALOGUE_MODEL });
    assert.equal(stored[0].sound?.charged, 40);
    assert.equal(out.filename, 'snd_1.mp3');
  });
});
