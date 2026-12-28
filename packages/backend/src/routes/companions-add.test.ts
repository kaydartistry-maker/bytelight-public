// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Add Companion: someone new moves in from the app and is really there.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const home = mkdtempSync(join(tmpdir(), 'add-companion-'));
writeFileSync(join(home, 'c.yaml'), `agent:\n  cwd: "${home}"\n`);

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { loadConfig } from '../config.js';
import { openPairHouse } from '../test-support/pair-house.js';
import { createThread } from '../services/db.js';
import { getDb } from '../services/db/init.js';
import { getThreadRoster } from '../services/db/rooms.js';
import { getRoutingThread } from '../services/db/routing.js';
import { getBlock, setBlock } from '../services/memory-blocks.js';
import { residentIds } from '../services/residents.js';
import { renderCastSection } from '../services/heartbeat/lane-identity.js';
import { getBeltToolSchemas } from '../services/chat-tool-belt.js';
import { createRoomsRoutes } from './rooms-routes.js';

loadConfig(join(home, 'c.yaml'));
let server: Server;
let base = '';
before(async () => {
  const app = express();
  app.use(express.json());
  app.use(createRoomsRoutes());
  server = createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => openPairHouse([['teacup', 'Teacup']]));

const add = async (body: unknown) => {
  const res = await fetch(`${base}/companions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() as { companion?: { id: string; display_name: string; emoji: string; color: string; sort_order: number }; error?: string } };
};

test('a house of one becomes two: on the roster, in Home, in the tools, answering by name', async () => {
  createThread({ id: 'main-room', name: 'Home', type: 'named', createdAt: new Date().toISOString(), companionIds: ['teacup'] });
  createThread({ id: 'side-room', name: 'Side', type: 'named', createdAt: new Date().toISOString(), companionIds: ['teacup'] });
  getDb().prepare("INSERT OR REPLACE INTO config (key, value) VALUES ('app.routingThreadId', 'main-room')").run();
  assert.equal(getRoutingThread()?.id, 'main-room');
  assert.equal(renderCastSection(), '');

  const { status, json } = await add({ display_name: '  Paper Boat ', emoji: '⛵', color: '#336699' });
  assert.equal(status, 201);
  assert.deepEqual([json.companion?.id, json.companion?.display_name, json.companion?.emoji, json.companion?.color], ['paper-boat', 'Paper Boat', '⛵', '#336699']);
  assert.deepEqual(residentIds(), ['teacup', 'paper-boat']);
  assert.deepEqual(getThreadRoster('main-room').map((c) => c.id), ['teacup', 'paper-boat']);
  assert.deepEqual(getThreadRoster('side-room').map((c) => c.id), ['teacup'], 'other rooms are left as they were');
  assert.equal(getBlock('paper-boat', 'persona')?.content, 'I am Paper Boat.');
  assert.match(renderCastSection(), /### Teacup[\s\S]*### Paper Boat/);
  assert.match(JSON.stringify(getBeltToolSchemas()), /"enum":\["teacup","paper-boat"\]/);
});

test("the ones already here keep their own words", async () => {
  setBlock('teacup', 'persona', 'I am Teacup, and I wrote this myself.');
  assert.equal((await add({ display_name: 'Lantern' })).status, 201);
  assert.equal(getBlock('teacup', 'persona')?.content, 'I am Teacup, and I wrote this myself.');
});

test('names that cannot move in say why, and nothing changes', async () => {
  for (const [body, why] of [
    [{}, /need a name/], [{ display_name: '   ' }, /need a name/],
    [{ display_name: 'TEACUP' }, /already lives here/], [{ display_name: 'x'.repeat(81) }, /longer than 80/],
  ] as Array<[unknown, RegExp]>) {
    const { status, json } = await add(body);
    assert.equal(status, 400);
    assert.match(json.error ?? '', why);
  }
  assert.deepEqual(residentIds(), ['teacup']);
});

test('names in any alphabet, reserved words and old ids all get an id of their own', async () => {
  getDb().prepare("UPDATE companions SET display_name = 'Kettle' WHERE id = 'teacup'").run();
  const ids: string[] = [];
  for (const display_name of ['Teacup', 'さくら', 'Луна', 'Shared']) ids.push((await add({ display_name })).json.companion!.id);
  assert.deepEqual(ids, ['teacup-2', 'companion', 'companion-2', 'shared-2']);
});
