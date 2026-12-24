// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Push subscribe idempotency.
 *
 * The subscribe route mints a fresh id on every call while the table is keyed
 * on id — so the same device endpoint registering twice used to leave two
 * identical rows. These tests prove a re-subscribe replaces the prior
 * registration for that endpoint instead of duplicating it.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import type { Server } from 'node:http';

const tmpRoot = mkdtempSync(join(tmpdir(), 'push-routes-test-'));
const dbPath = join(tmpRoot, 'test.db');
process.env.RESONANT_HOME = tmpRoot;
writeFileSync(join(tmpRoot, 'config.yaml'), 'agent:\n  cwd: .\n  model: claude-sonnet-4-6\n');

const { initDb, listPushSubscriptions } = await import('../services/db.js');
const { createPushRoutes } = await import('./push-routes.js');

let server: Server;
let base = '';

before(async () => {
  initDb(dbPath);
  const app = express();
  app.use(express.json());
  app.use(createPushRoutes());
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => {
  server?.close();
  rmSync(tmpRoot, { recursive: true, force: true });
});

const post = async (path: string, body: unknown) => {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

describe('POST /push/subscribe', () => {
  it('subscribing twice with the same endpoint leaves exactly one row', async () => {
    const sub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/same-device',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      deviceLabel: 'the operator phone',
    };

    const first = await post('/push/subscribe', sub);
    assert.equal(first.status, 200);
    assert.equal(first.body.success, true);
    assert.ok(first.body.id);

    const second = await post('/push/subscribe', sub);
    assert.equal(second.status, 200);
    assert.equal(second.body.success, true);

    const rows = listPushSubscriptions();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].endpoint, sub.endpoint);
    assert.equal(rows[0].id, second.body.id);
  });

  it('different endpoints still get their own rows', async () => {
    const other = await post('/push/subscribe', {
      endpoint: 'https://fcm.googleapis.com/fcm/send/other-device',
      keys: { p256dh: 'p256dh-key-2', auth: 'auth-key-2' },
    });
    assert.equal(other.status, 200);
    assert.equal(listPushSubscriptions().length, 2);
  });
});

describe('POST /push/unsubscribe for the Android app (F26)', () => {
  it('turning push off on the phone removes its FCM token, and only that one', async () => {
    const { listFcmSubscriptions } = await import('../services/db/push.js');
    await post('/push/subscribe', { deviceToken: 'fcm-phone-a', deviceLabel: 'android' });
    await post('/push/subscribe', { deviceToken: 'fcm-phone-b', deviceLabel: 'android' });
    const off = await post('/push/unsubscribe', { deviceToken: 'fcm-phone-a' });
    assert.equal(off.status, 200);
    assert.equal(off.body.removed, true);
    assert.deepEqual(listFcmSubscriptions().map((s) => s.device_token), ['fcm-phone-b']);
  });

  it('a token the house never had is a quiet no-op', async () => {
    const off = await post('/push/unsubscribe', { deviceToken: 'never-seen' });
    assert.equal(off.status, 200);
    assert.equal(off.body.removed, false);
  });

  it('neither an endpoint nor a token is still refused', async () => {
    const off = await post('/push/unsubscribe', {});
    assert.equal(off.status, 400);
  });
});
