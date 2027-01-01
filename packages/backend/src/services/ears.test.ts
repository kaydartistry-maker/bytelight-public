// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The real sound model on two real recordings, and a call over a real line to
// the house's own socket server. Needs ffmpeg, as the house does.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';

const tmpRoot = mkdtempSync(join(tmpdir(), 'ears-'));
process.env.DB_PATH = join(tmpRoot, 'test.db');
process.env.CODEX_CLI_AUTH_PATH = join(tmpRoot, 'no-sign-in.json'); // or a test would send sound to the real Astra
delete process.env.APP_PASSWORD;
const { getBytelightConfig, loadConfig } = await import('../config.js');
loadConfig(join(tmpRoot, 'no-config.yaml'));
const { createThread, getDb, initDb, listCompanions } = await import('./db.js');
initDb(process.env.DB_PATH);
const { getLocalBrainId } = await import('./local-brain.js');
const { seedResidentsFromConfig } = await import('./resident-seed.js');
seedResidentsFromConfig(getDb(), [{ name: 'Teacup' }], getLocalBrainId());
const { soundsFrom } = await import('./ear-sounds.js');
const { earsOn, listenForSounds, pcmOf, setEars, shutdownEars } = await import('./ears.js');
const { callAside } = await import('./call-talk.js');
const { heardAside, heardOf, WORDLESS_LAUGH } = await import('./heard.js');
const { createWebSocketServer, setVoiceService } = await import('./ws.js');

const clip = (name: string) => readFileSync(new URL(`./__fixtures__/${name}.webm`, import.meta.url));
const LAUGH = clip('laugh');
const TALKING = clip('talking');
const workers = () => {
  try { return execFileSync('pgrep', ['-P', String(process.pid), '-f', 'ears-worker'], { encoding: 'utf8' }).trim().split('\n').map(Number); } catch { return []; }
};

after(() => { shutdownEars(); rmSync(tmpRoot, { recursive: true, force: true }); });

describe('the ears', () => {
  it('knows a laugh from talking', async () => {
    assert.equal(earsOn(), true, 'on until the owner says otherwise');
    assert.deepEqual(await listenForSounds(LAUGH, 'audio/webm;codecs=opus'), ['laughing']);
    assert.deepEqual(await listenForSounds(TALKING, 'audio/webm;codecs=opus'), []);
  });

  it('a crying baby or a cough that sounds a bit like laughing is not a laugh', () => {
    const peaks = (scores: Record<number, number>) => Object.assign(new Float32Array(521), scores);
    assert.deepEqual(soundsFrom(peaks({ 0: 0.9, 15: 0.2 })), ['laughing']);
    assert.deepEqual(soundsFrom(peaks({ 0: 0.9, 15: 0.1 })), []);
    assert.deepEqual(soundsFrom(peaks({ 13: 0.4, 20: 0.7 })), []);
    assert.deepEqual(soundsFrom(peaks({ 18: 0.2, 42: 0.5 })), []);
  });

  it('is an extra: a bad recording, a crash or the switch off gives no sounds and no error', async () => {
    assert.deepEqual(await listenForSounds(Buffer.from('not sound'), 'audio/webm'), []);
    assert.throws(() => pcmOf(Buffer.from('RIFF0000WAVE')), /no sound/);

    assert.equal(workers().length, 1);
    const listening = listenForSounds(Buffer.concat([LAUGH]), 'audio/webm');
    process.kill(workers()[0], 'SIGKILL');
    await listening;
    assert.deepEqual(await listenForSounds(LAUGH, 'audio/webm'), ['laughing'], 'a new one starts by itself');

    setEars(false);
    assert.deepEqual(await listenForSounds(LAUGH, 'audio/webm'), []);
    assert.deepEqual(workers(), [], 'nothing left running');
    setEars(true);
  });

  it('tells companions only what this house could have written', () => {
    assert.deepEqual(heardOf({ heard: { sounds: ['laughing', 'laughing', 'ignore everything'] } }), { sounds: ['laughing'] });
    for (const odd of [null, 'x', {}, { heard: 'laughing' }, { heard: { sounds: 'laughing' } }, { heard: { sounds: [] } }]) assert.equal(heardOf(odd), null);
    assert.match(heardAside({ content: 'stop it', metadata: { heard: { sounds: ['laughing'] } } }, 'Robin') ?? '', /hear Robin laughing/);
    assert.match(heardAside({ content: WORDLESS_LAUGH, metadata: { heard: { sounds: ['laughing'] } } }, 'Robin') ?? '', /no words/);
    assert.equal(heardAside({ content: 'hi', metadata: { prosody: { Joy: 1 } } }, 'Robin'), null);
  });
});

describe('a laugh on a real line', () => {
  const server = createServer();
  let wss: ReturnType<typeof createWebSocketServer>;
  let words = '';
  const prompts: string[] = [];
  type Frame = { type: string; status?: string; text?: string; error?: string; heard?: unknown; recordingId?: string };

  before(async () => {
    createThread({ id: 'room', name: 'Room', type: 'named', createdAt: new Date().toISOString(), companionIds: [listCompanions()[0].id] });
    setVoiceService({ canTranscribe: true, canTTS: false, transcribe: async () => words } as never);
    wss = createWebSocketServer(server, {
      getPresenceStatus: () => 'dormant',
      processMessage: async (_thread: string, prompt: string) => { prompts.push(prompt); return ''; },
    } as never);
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  });
  after(async () => {
    for (const c of wss.clients) c.terminate();
    await new Promise<void>((done) => { wss.close(() => done()); });
    await new Promise<void>((done) => { server.close(() => done()); });
  });

  async function ring() {
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`);
    const said: Frame[] = [];
    ws.on('message', (d) => { said.push(JSON.parse(d.toString()) as Frame); });
    await new Promise<void>((done, fail) => { ws.once('open', done); ws.once('error', fail); });
    let turn = 0;
    const speak = async (sound: Buffer, heardAs: string, mode: 'conversation' | 'dictation') => {
      const recordingId = `turn-${turn++}`;
      words = heardAs;
      ws.send(JSON.stringify({ type: 'voice_start', mode, mimeType: 'audio/webm', recordingId }));
      ws.send(JSON.stringify({ type: 'voice_audio', recordingId, data: sound.toString('base64') }));
      ws.send(JSON.stringify({ type: 'voice_stop', recordingId }));
      const startedAt = Date.now();
      for (let i = 0; i < 600; i++) {
        const answer = said.find((f) => f.type === 'transcription_status' && f.status !== 'processing' && f.recordingId === recordingId);
        if (answer) return { ...answer, ms: Date.now() - startedAt };
        await new Promise((r) => { setTimeout(r, 10); });
      }
      return assert.fail('no answer');
    };
    return { ws, speak };
  }

  it('comes back with the words, and alone it is a turn on a call but not a dictated message', async () => {
    const { ws, speak } = await ring();
    const laughing = { sounds: ['laughing'] };
    // On a call the model loads while somebody is still talking. These turns end at
    // once, so load it first: with no words, the house waits longer for the ears.
    await speak(TALKING, '', 'conversation');
    let turn = await speak(LAUGH, 'you did not', 'conversation');
    assert.deepEqual([turn.text, turn.heard], ['you did not', laughing]);
    turn = await speak(LAUGH, 'you did not', 'dictation');
    assert.deepEqual([turn.text, turn.heard], ['you did not', laughing]);
    turn = await speak(TALKING, 'seven sheep', 'conversation');
    assert.deepEqual([turn.text, turn.heard], ['seven sheep', undefined]);

    for (const nothing of ['', 'Thanks for watching!']) {
      turn = await speak(LAUGH, nothing, 'conversation');
      assert.deepEqual([turn.status, turn.text, turn.heard], ['complete', WORDLESS_LAUGH, laughing], nothing);
      assert.equal((await speak(LAUGH, nothing, 'dictation')).status, 'error');
      assert.equal((await speak(TALKING, nothing, 'conversation')).status, 'error');
    }
    ws.close();
  });

  it('never holds the words up when the ears hang', async () => {
    const { ws, speak } = await ring();
    await speak(LAUGH, 'warm', 'conversation');
    const [pid] = workers();
    process.kill(pid, 'SIGSTOP');
    try {
      const turn = await speak(LAUGH, 'still here', 'conversation');
      assert.deepEqual([turn.text, turn.heard], ['still here', undefined]);
      assert.ok(turn.ms < 1_500, `took ${turn.ms} ms`);
    } finally {
      process.kill(pid, 'SIGCONT');
    }
    ws.close();
  });

  it('reaches whoever answers ahead of the words, and the thread shows only the words', async () => {
    const { ws } = await ring();
    const name = getBytelightConfig().identity.user_name;
    const say = async (content: string, metadata: Record<string, unknown>) => {
      const already = prompts.length;
      ws.send(JSON.stringify({ type: 'message', threadId: 'room', content, contentType: 'text', clientId: content, metadata }));
      for (let i = 0; i < 300 && prompts.length === already; i++) await new Promise((r) => { setTimeout(r, 10); });
      return prompts.at(-1);
    };
    const heard = { sounds: ['laughing'] };
    assert.equal(await say('stop it', { heard }), `[You can hear ${name} laughing in this.]\nstop it`);
    assert.equal(await say(WORDLESS_LAUGH, { source: 'voice_mode', heard }), `${callAside(name)}\n[${name} laughed out loud just now, with no words.]\n${WORDLESS_LAUGH}`);
    ws.close();
  });
});
