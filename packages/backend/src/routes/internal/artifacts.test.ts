// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The companions' artifact door: make, show, update, list; code stays TEXT;
// a named companion and an App component are required; nothing deletes.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'artifact-door-test-'));
process.env.RESONANT_HOME = tmpRoot;
const { loadConfig } = await import('../../config.js');
loadConfig(join(tmpRoot, 'no-config.yaml'));
const { initDb } = await import('../../services/db/init.js');
const { default: routes } = await import('./artifacts.js');

async function withServer(fn: (call: (body: unknown) => Promise<{ status: number; json: any }>) => Promise<void>) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', routes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const { port } = server.address() as AddressInfo;
  const call = async (body: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/internal/artifacts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try { await fn(call); } finally { await new Promise<void>((r) => server.close(() => r())); }
}

const APP = 'function App() { return <div>hi</div>; }';

test('a companion makes, shows, updates and lists an artifact; code is stored as text', async () => {
  const db = initDb(':memory:');
  db.prepare("INSERT OR IGNORE INTO companions (id, display_name, brain) VALUES ('teacup', 'Teacup', 'test')").run();
  await withServer(async (call) => {
    const made = await call({ action: 'make', companion: 'Teacup', name: 'Lantern', description: 'a glow', code: APP });
    assert.equal(made.status, 200);
    const id = made.json.artifact.id;
    assert.equal((db.prepare('SELECT typeof(code) AS t FROM artifacts WHERE id = ?').get(id) as any).t, 'text');
    assert.equal((await call({ action: 'show', id })).json.artifact.code, APP);
    const upd = await call({ action: 'update', companion: 'teacup', id, code: 'const App = () => null;', name: 'Lantern 2' });
    assert.equal(upd.json.artifact.name, 'Lantern 2');
    assert.equal(upd.json.artifact.description, 'a glow');
    const list = await call({ action: 'list' });
    assert.equal(list.json.artifacts.length, 1);
    assert.equal(list.json.artifacts[0].code, undefined);
  });
});

test('refuses without a known companion, without an App, and with nothing to change', async () => {
  const db = initDb(':memory:');
  db.prepare("INSERT OR IGNORE INTO companions (id, display_name, brain) VALUES ('kettle', 'Kettle', 'test')").run();
  await withServer(async (call) => {
    assert.match((await call({ action: 'make', name: 'x', code: APP })).json.error, /Say which companion/);
    assert.match((await call({ action: 'make', companion: 'nobody', name: 'x', code: APP })).json.error, /No companion here/);
    assert.match((await call({ action: 'make', companion: 'kettle', name: 'x', code: 'const y = 1;' })).json.error, /named App/);
    assert.equal((await call({ action: 'make', companion: 'kettle', name: 'page', code: '<!doctype html><h1>hi</h1>' })).status, 200);
    const id = (await call({ action: 'make', companion: 'kettle', name: 'x', code: APP })).json.artifact.id;
    assert.match((await call({ action: 'update', companion: 'kettle', id })).json.error, /Nothing to change/);
    assert.equal((await call({ action: 'show', id: 'nope' })).status, 404);
    assert.equal((await call({ action: 'delete', id })).status, 400);
  });
});
