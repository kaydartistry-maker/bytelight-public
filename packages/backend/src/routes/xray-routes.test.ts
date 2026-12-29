// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// X-Ray shows and saves the CLAUDE.md the house really uses, wherever it was started from.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo, Server } from 'node:net';
import express from 'express';
import { loadConfig } from '../config.js';

const home = mkdtempSync(join(tmpdir(), 'xray-'));
const MD = join(home, 'CLAUDE.md');
writeFileSync(MD, 'one');
writeFileSync(join(home, 'c.yaml'), `agent:\n  cwd: "${home}"\n  claude_md_path: "${MD}"\n`);
loadConfig(join(home, 'c.yaml'));
const { createXrayRoutes } = await import('./xray-routes.js');

let server: Server;
let url = '';
before(async () => {
  const app = express();
  app.use(express.json());
  app.use(createXrayRoutes());
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/xray`;
});
after(() => { server.close(); });

test('it reads the house’s file, not one in the folder it was started from', async () => {
  assert.notEqual(process.cwd(), home);
  assert.deepEqual(await (await fetch(`${url}/identity`)).json(), { content: 'one', path: MD });
});

test('saving writes that file and keeps the one before', async () => {
  const save = (content: string) => fetch(`${url}/identity`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
  assert.equal((await save('two')).status, 200);
  assert.equal((await save('three')).status, 200);
  assert.equal(readFileSync(MD, 'utf8'), 'three');
  assert.equal(readFileSync(`${MD}.backup`, 'utf8'), 'two');
});

test('the memory page reads and saves the house’s own folder too', async () => {
  const dir = join(home, '.claude', 'memory');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'MEMORY.md'), 'index');
  writeFileSync(join(dir, 'tea.md'), 'likes tea');
  const seen = await (await fetch(`${url}/memory`)).json() as { repo: { index: string; files: Array<{ name: string; content: string }> } };
  assert.equal(seen.repo.index, 'index');
  assert.deepEqual(seen.repo.files.map((f) => [f.name, f.content]), [['tea.md', 'likes tea']]);
  const saved = await fetch(`${url}/memory/tea.md`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'likes coffee' }) });
  assert.equal(saved.status, 200);
  assert.equal(readFileSync(join(dir, 'tea.md'), 'utf8'), 'likes coffee');
});
