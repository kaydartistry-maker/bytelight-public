// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Doubles & Dice doors: the table comes back merged, and the owner's faces
// save through PUT /doubles/faces with the same checks as the service.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'doubles-routes-')), 'no-config.yaml'));
const { initDb } = await import('../services/db/init.js');
initDb(':memory:');
const express = (await import('express')).default;
const doublesRouter = (await import('./doubles.js')).default;

const app = express();
app.use(express.json());
app.use(doublesRouter);
const server: Server = createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
after(() => new Promise<void>((r) => server.close(() => r())));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

test('the table ships as blanks, with the rules fixed', async () => {
  const { json } = await call('GET', '/doubles');
  assert.equal(json.table[1], 'Your face 1');
  assert.equal(json.table[11], 'Swap');
  assert.equal(json.table[20], 'Natural 20');
  assert.deepEqual(json.editable, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13]);
});

test('PUT saves the owner\'s faces, and GET returns them merged', async () => {
  const put = await call('PUT', '/doubles/faces', { faces: { 1: '  Dance break  ', 13: 'Ice cream' } });
  assert.equal(put.status, 200);
  assert.equal(put.json.table[1], 'Dance break');
  const { json } = await call('GET', '/doubles');
  assert.equal(json.table[13], 'Ice cream');
  assert.equal(json.table[2], 'Your face 2');
});

test('PUT refuses the fixed faces and words that are too long', async () => {
  assert.equal((await call('PUT', '/doubles/faces', { faces: { 11: 'Nope' } })).status, 400);
  assert.equal((await call('PUT', '/doubles/faces', { faces: { 15: 'Nope' } })).status, 400);
  assert.equal((await call('PUT', '/doubles/faces', { faces: { 2: 'x'.repeat(41) } })).status, 400);
  assert.equal((await call('GET', '/doubles')).json.table[1], 'Dance break', 'a refused save changes nothing');
});

test('an empty save puts every face back to its blank', async () => {
  const put = await call('PUT', '/doubles/faces', { faces: {} });
  assert.equal(put.json.table[1], 'Your face 1');
  assert.equal(put.json.table[13], 'Your face 13');
});
