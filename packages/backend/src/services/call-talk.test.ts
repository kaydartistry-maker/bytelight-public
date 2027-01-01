// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { callAside, saidOnCall } from './call-talk.js';

test('only a turn from the call screen counts as a call', () => {
  assert.equal(saidOnCall({ contentType: 'text', metadata: { source: 'voice_mode', voiceSessionId: 's' } }), true);
  assert.equal(saidOnCall({ metadata: { source: 'voice_mode' } }), true);
  assert.equal(saidOnCall({ contentType: 'text', metadata: { source: 'watch' } }), false);
  assert.equal(saidOnCall({ contentType: 'text' }), false);
  assert.equal(saidOnCall({ contentType: 'text', metadata: null }), false);
  assert.equal(saidOnCall({ contentType: 'image', metadata: { source: 'voice_mode' } }), false);
});

test('the note asks for a conversation, by whatever name the owner has, with no limit on length', () => {
  const note = callAside('Robin');
  assert.match(note, /^\[Robin is on a live voice call with you\./);
  assert.match(note, /real conversation/);
  assert.match(note, /a real question gets a real answer/);
  assert.doesNotMatch(note, /few|short|Teacup|\bshe\b|\bher\b/i);
});

test('over a real line: a call brings the note, typing does not, and the chat keeps only the words', async () => {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'call-talk-'));
  process.env.DB_PATH = join(tmpRoot, 'test.db');
  delete process.env.APP_PASSWORD;
  const { loadConfig, getBytelightConfig } = await import('../config.js');
  loadConfig(join(tmpRoot, 'no-config.yaml'));
  const { getDb, initDb, listCompanions } = await import('./db.js');
  initDb(process.env.DB_PATH);
  const { getLocalBrainId } = await import('./local-brain.js');
  const { seedResidentsFromConfig } = await import('./resident-seed.js');
  seedResidentsFromConfig(getDb(), [{ name: 'Teacup' }], getLocalBrainId());
  const { createThread } = await import('./db/threads.js');
  const { getMessages } = await import('./db/messages.js');
  const { createWebSocketServer } = await import('./ws.js');
  createThread({ id: 'room', name: 'room', type: 'named', createdAt: new Date().toISOString(), companionIds: [listCompanions()[0].id] });

  const prompts: string[] = [];
  const server = createServer();
  const wss = createWebSocketServer(server, {
    getPresenceStatus: () => 'dormant',
    processMessage: async (_thread: string, prompt: string) => { prompts.push(prompt); return ''; },
  } as never);
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`);
    await new Promise<void>((done, fail) => { ws.once('open', done); ws.once('error', fail); });
    const say = async (content: string, metadata?: Record<string, unknown>) => {
      const before = prompts.length;
      ws.send(JSON.stringify({ type: 'message', threadId: 'room', content, contentType: 'text', clientId: `c-${content}`, metadata }));
      for (let i = 0; i < 300 && prompts.length === before; i++) await new Promise((r) => { setTimeout(r, 10); });
      return prompts.at(-1);
    };
    const name = getBytelightConfig().identity.user_name;
    assert.equal(await say('hey you', { source: 'voice_mode', voiceSessionId: 's', utteranceId: 'u' }), `${callAside(name)}\nhey you`);
    assert.equal(await say('typed'), 'typed');
    assert.deepEqual(getMessages({ threadId: 'room', limit: 10 }).filter((m) => m.role === 'user').map((m) => m.content).sort(), ['hey you', 'typed']);
    ws.close();
  } finally {
    for (const c of wss.clients) c.terminate();
    await new Promise<void>((done) => { wss.close(() => done()); });
    await new Promise<void>((done) => { server.close(() => done()); });
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});
