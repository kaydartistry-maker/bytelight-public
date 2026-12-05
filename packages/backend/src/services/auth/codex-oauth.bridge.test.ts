// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The ChatGPT sign-in for Codex runs on pi-ai 1.x's provider auth; the house
// still calls it the old way. These check the bridge between the two, so a
// login keeps saving the same file and an old one keeps refreshing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { __CODEX_OAUTH_BRIDGE__ } from './codex-oauth.js';

const { loginOpenAICodex, refreshOpenAICodexToken } = __CODEX_OAUTH_BRIDGE__;
type Stand = Parameters<typeof loginOpenAICodex>[1];

const saved = { type: 'oauth' as const, access: 'a1', refresh: 'r1', expires: 123, accountId: 'acct' };

test('the installed pi-ai still offers a ChatGPT sign-in for Codex', () => {
  const oauth = openaiCodexProvider().auth.oauth;
  assert.ok(oauth, 'the Codex provider carries an OAuth sign-in');
  assert.equal(typeof oauth.login, 'function');
  assert.equal(typeof oauth.refresh, 'function');
});

test('signing in picks the browser, hands over the link, and saves the same shape as before', async () => {
  const asked: string[] = [];
  const seen: string[] = [];
  let signal: AbortSignal | undefined;
  const stand = {
    async login(i: { signal: AbortSignal; prompt: (p: unknown) => Promise<string>; notify: (e: unknown) => void }) {
      signal = i.signal;
      asked.push(await i.prompt({ type: 'select', message: 'method', options: [{ id: 'browser', label: 'b' }, { id: 'device_code', label: 'd' }] }));
      i.notify({ type: 'auth_url', url: 'https://auth.example/authorize', instructions: 'go' });
      i.notify({ type: 'progress', message: 'waiting' });
      asked.push(await i.prompt({ type: 'manual_code', message: 'paste' }));
      return saved;
    },
  } as unknown as Stand;
  const controller = new AbortController();
  let url = '';
  const creds = await loginOpenAICodex({
    onAuth: (a) => { url = a.url; },
    onPrompt: async () => { throw new Error('not asked'); },
    onManualCodeInput: async () => 'pasted-code',
    onProgress: (m) => seen.push(m),
    signal: controller.signal,
  }, stand);
  assert.deepEqual(asked, ['browser', 'pasted-code']);
  assert.equal(url, 'https://auth.example/authorize');
  assert.deepEqual(seen, ['waiting']);
  assert.equal(signal, controller.signal, 'cancelling the session reaches the sign-in');
  assert.deepEqual(creds, { access: 'a1', refresh: 'r1', expires: 123, accountId: 'acct' }, 'no type field: the file reads the same on the old version');
});

test('a refresh sends the saved refresh token and saves the same shape back', async () => {
  let sent = '';
  const stand = {
    async refresh(c: { refresh: string }) {
      sent = c.refresh;
      return { ...saved, access: 'a2', refresh: 'r2', expires: 456 };
    },
  } as unknown as Stand;
  const creds = await refreshOpenAICodexToken('r1', stand);
  assert.equal(sent, 'r1');
  assert.deepEqual(creds, { access: 'a2', refresh: 'r2', expires: 456, accountId: 'acct' });
});

test('a failed refresh still throws, so the house falls back to signing in again', async () => {
  const stand = { async refresh() { throw new Error('invalid_grant'); } } as unknown as Stand;
  await assert.rejects(refreshOpenAICodexToken('r1', stand), /invalid_grant/);
});
