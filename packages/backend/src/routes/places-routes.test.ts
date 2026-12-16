// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// places doors on her phone: the switch, saving, triggers and events, with the
// static paths never read as a place id. Made-up places only.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'places-routes-')), 'no-config.yaml'));
const { initDb } = await import('../services/db/init.js');
initDb(':memory:');
const express = (await import('express')).default;
const { placesRoutes } = await import('./places.js');

const app = express();
app.use(express.json());
app.use('/places', placesRoutes);
const server: Server = createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
after(() => new Promise<void>((r) => server.close(() => r())));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

test('off by default, and confirming while off is refused', async () => {
  assert.equal((await call('GET', '/places/settings')).json.enabled, false);
  const made = await call('POST', '/places', { name: 'Test Studio', lat: 10.5, lng: -20.25 });
  assert.equal(made.status, 201);
  { const w = (await call('GET', '/places/watch')).json; assert.equal(w.enabled, false); assert.deepEqual(w.places, []); assert.deepEqual(w.work_days, []); }
  assert.equal((await call('POST', `/places/${made.json.id}/events`, { kind: 'arrive' })).status, 409);
});

test('on: preview, confirm, take back, triggers by their own paths', async () => {
  assert.equal((await call('PUT', '/places/settings', { enabled: true })).json.enabled, true);
  const p = (await call('POST', '/places', { name: 'Test Park', lat: 1, lng: 2, radius_m: 300 })).json;
  const t = (await call('POST', `/places/${p.id}/triggers`, { kind: 'arrive', message: 'Stretch first.' })).json;
  assert.equal((await call('PATCH', `/places/triggers/${t.id}`, { message: 'Stretch, then run.' })).json.message, 'Stretch, then run.');
  const pre = await call('GET', `/places/${p.id}/preview?kind=arrive`);
  assert.deepEqual(pre.json.prompts.map((x: { text: string }) => x.text), ['Stretch, then run.']);
  const ev = await call('POST', `/places/${p.id}/events`, { kind: 'arrive', client_key: 'r1' });
  assert.equal(ev.status, 201);
  assert.equal((await call('GET', `/places/${p.id}/events`)).json.events.length, 1);
  assert.equal((await call('DELETE', `/places/events/${ev.json.event.id}`)).status, 200);
  assert.equal((await call('DELETE', `/places/triggers/${t.id}`)).status, 200);
  assert.equal((await call('GET', `/places/${p.id}/preview?kind=sideways`)).status, 400);
  assert.equal((await call('DELETE', '/places/nope')).status, 404);
});
