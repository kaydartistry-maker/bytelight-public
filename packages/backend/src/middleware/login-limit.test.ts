// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The login guess limiter is plugged in: five wrong passwords from one
 * address in 15 minutes, then the sixth waits. A right password never
 * counts. The app-wide limiter's skip for the session check now matches the
 * path it actually sees (/api/auth/check).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { isAuthCheck, loginRateLimiter } from './security.js';

async function withApp(run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  // Same shape as the real route: the limiter, then a handler that answers
  // 401 for a wrong password and 200 for the right one.
  app.post('/api/auth/login', loginRateLimiter, (req, res) => {
    if (req.body?.password === 'right') res.json({ success: true });
    else res.status(401).json({ error: 'Invalid password' });
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as AddressInfo;
  try { await run(`http://127.0.0.1:${port}`); } finally { server.close(); }
}

const login = (base: string, password: string) => fetch(`${base}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }),
});

test('the sixth wrong password in the window waits, and right ones never count', async () => {
  await withApp(async (base) => {
    for (let i = 0; i < 3; i++) assert.equal((await login(base, 'right')).status, 200);
    for (let i = 0; i < 4; i++) assert.equal((await login(base, 'wrong')).status, 401);
    assert.equal((await login(base, 'right')).status, 200, 'four misses still let the right password in');
    assert.equal((await login(base, 'wrong')).status, 401);
    assert.equal((await login(base, 'wrong')).status, 429);
  });
});

test('the real login route goes through the limiter', () => {
  const src = readFileSync(fileURLToPath(new URL('../routes/public-routes.ts', import.meta.url)), 'utf8');
  assert.match(src, /router\.post\('\/auth\/login', loginRateLimiter, loginHandler\)/);
});

test('the app-wide limiter skips the session check at the path it really sees', () => {
  assert.equal(isAuthCheck({ path: '/api/auth/check' }), true);
  assert.equal(isAuthCheck({ path: '/api/auth/login' }), false);
});
