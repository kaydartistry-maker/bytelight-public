// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Home can't be archived until another room is Home.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import type { Server } from 'node:http';

const root = mkdtempSync(join(tmpdir(), 'archive-home-'));
const { initDb, getDb, getThread, setRoutingThreadId } = await import('../services/db.js');
const { createChatRoutes } = await import('./chat-routes.js');

let server: Server;
let base = '';
before(async () => {
  initDb(join(root, 'h.db'));
  const now = new Date().toISOString();
  for (const id of ['home', 'den']) getDb().prepare("INSERT INTO threads (id,name,type,created_at,last_activity_at) VALUES (?,?,'named',?,?)").run(id, id, now, now);
  setRoutingThreadId('home');
  const app = express();
  app.use(express.json());
  app.use(createChatRoutes());
  await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', () => r()); });
  const a = server.address();
  if (!a || typeof a === 'string') throw new Error('no port');
  base = `http://127.0.0.1:${a.port}`;
});
after(() => { server?.close(); getDb().close(); rmSync(root, { recursive: true, force: true }); });

const archive = (id: string) => fetch(`${base}/threads/${id}/archive`, { method: 'POST' });

test('archiving Home is refused and Home stays as it is', async () => {
  const res = await archive('home');
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /Make another room Home/);
  assert.equal(getThread('home')?.archived_at, null);
});

test('any other room archives as before, and Home can be archived once another room is Home', async () => {
  assert.equal((await archive('den')).status, 200);
  assert.ok(getThread('den')?.archived_at);
  getDb().prepare('UPDATE threads SET archived_at = NULL WHERE id = ?').run('den');
  setRoutingThreadId('den');
  assert.equal((await archive('home')).status, 200);
});
