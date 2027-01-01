// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A long call gets through whole, over a real line to the house's own socket
// server, and a flood of anything else is still stopped.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';

const tmpRoot = mkdtempSync(join(tmpdir(), 'message-cap-'));
process.env.DB_PATH = join(tmpRoot, 'test.db');
process.env.CODEX_CLI_AUTH_PATH = join(tmpRoot, 'no-sign-in.json'); // or a test would send sound to the real Astra
delete process.env.APP_PASSWORD;
const { loadConfig } = await import('../config.js');
loadConfig(join(tmpRoot, 'no-config.yaml'));
const { initDb } = await import('./db.js');
initDb(process.env.DB_PATH);
const { countMessage, MESSAGES_PER_MINUTE } = await import('./message-cap.js');
const { createWebSocketServer, setVoiceService } = await import('./ws.js');

type Frame = { type: string; status?: string; text?: string; code?: string; recordingId?: string };

describe('the limit itself', () => {
  const line = () => ({ messageCount: 0, messageWindowStart: 0 });

  it('stops a flood, says so once, and lets go when the minute is up', () => {
    const l = line();
    for (let i = 0; i < MESSAGES_PER_MINUTE; i++) assert.equal(countMessage(l, 'sync', 1_000), 'ok');
    assert.equal(countMessage(l, 'sync', 1_000), 'full');
    assert.equal(countMessage(l, 'message', 2_000), 'refuse');
    assert.equal(countMessage(l, undefined, 2_000), 'refuse', 'a message with no type counts too');
    assert.equal(countMessage(l, 'message', 61_001), 'ok');
  });

  it('never counts a call or a sign of life, even when the minute is full', () => {
    const l = line();
    for (let i = 0; i <= MESSAGES_PER_MINUTE; i++) countMessage(l, 'sync', 1_000);
    const full = l.messageCount;
    for (const type of ['voice_start', 'voice_audio', 'voice_stop', 'voice_cancel', 'ping', 'pong', 'visibility', 'here']) {
      assert.equal(countMessage(l, type, 2_000), 'ok', type);
    }
    assert.equal(l.messageCount, full);
  });
});

describe('a call on a real line', () => {
  const server = createServer();
  let wss: ReturnType<typeof createWebSocketServer>;
  let heard = 0;

  before(async () => {
    setVoiceService({ canTranscribe: true, canTTS: false, transcribe: async (audio: Buffer) => { heard = audio.length; return 'every word of it'; } } as never);
    wss = createWebSocketServer(server, { getPresenceStatus: () => 'dormant' } as never);
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  });
  after(async () => {
    for (const c of wss.clients) c.terminate();
    await new Promise<void>((done) => { wss.close(() => done()); });
    await new Promise<void>((done) => { server.close(() => done()); });
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  /** A line to the house, and everything it has said back. */
  async function ring() {
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`);
    const said: Frame[] = [];
    ws.on('message', (d) => { said.push(JSON.parse(d.toString()) as Frame); });
    await new Promise<void>((done, fail) => { ws.once('open', done); ws.once('error', fail); });
    const until = async (want: (f: Frame) => boolean, what: string) => {
      for (let i = 0; i < 300; i++) {
        const hit = said.find(want);
        if (hit) return hit;
        await new Promise((r) => { setTimeout(r, 10); });
      }
      return assert.fail(`the house never sent ${what}; it said: ${[...new Set(said.map((f) => f.code ?? f.type))].join(', ')}`);
    };
    return { ws, said, until, send: (f: unknown) => ws.send(JSON.stringify(f)) };
  }

  it('hears three 30-second turns in one minute, whole, and still answers the ping', async () => {
    const { ws, said, until, send } = await ring();
    const piece = Buffer.alloc(200, 7);
    for (const recordingId of ['one', 'two', 'three']) {
      heard = 0;
      // Asked for tone the way a page from before Hume left still may.
      send({ type: 'voice_start', mode: 'conversation', mimeType: 'audio/webm', recordingId, analyzeTone: true });
      for (let i = 0; i < 300; i++) send({ type: 'voice_audio', recordingId, data: piece.toString('base64') });
      send({ type: 'voice_stop', recordingId });
      const words = await until((f) => f.type === 'transcription_status' && f.status === 'complete' && f.recordingId === recordingId, `the words of turn ${recordingId}`);
      assert.equal(words.text, 'every word of it');
      assert.equal(heard, 300 * piece.length, 'no piece went missing');
    }
    send({ type: 'ping' });
    await until((f) => f.type === 'pong', 'a pong');
    assert.ok(!said.some((f) => f.code === 'rate_limited'));
    ws.close();
  });

  it('still refuses a flood of ordinary messages, and answers the ping through it', async () => {
    const { ws, said, until, send } = await ring();
    for (let i = 0; i < MESSAGES_PER_MINUTE + 5; i++) send({ type: 'voice_interrupt' });
    send({ type: 'ping' });
    await until((f) => f.type === 'pong', 'a pong');
    assert.equal(said.filter((f) => f.code === 'rate_limited').length, 5);
    ws.close();
  });
});
