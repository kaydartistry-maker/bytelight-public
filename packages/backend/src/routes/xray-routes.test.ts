// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// X-Ray shows and saves the CLAUDE.md the house really uses, wherever it was started from.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/xray/identity`;
});
after(() => { server.close(); });

test('it reads the house’s file, not one in the folder it was started from', async () => {
  assert.notEqual(process.cwd(), home);
  assert.deepEqual(await (await fetch(url)).json(), { content: 'one', path: MD });
});

test('saving writes that file and keeps the one before', async () => {
  const save = (content: string) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
  assert.equal((await save('two')).status, 200);
  assert.equal((await save('three')).status, 200);
  assert.equal(readFileSync(MD, 'utf8'), 'three');
  assert.equal(readFileSync(`${MD}.backup`, 'utf8'), 'two');
});
