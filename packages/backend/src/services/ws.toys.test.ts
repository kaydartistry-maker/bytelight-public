// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The toy's road over real sockets: the house says hello, a phone reports, only
// that phone gets the command, and a phone that hangs up is never a yes.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { loadConfig } from '../config.js';
import { createThread, getDb, initDb, listCompanions } from './db.js';
import { getLocalBrainId } from './local-brain.js';
import { seedResidentsFromConfig } from './resident-seed.js';
import { createWebSocketServer } from './ws.js';
import { toys } from './toys.js';
import type { AgentService } from './agent.js';

const until = async (what: () => unknown) => {
  for (let i = 0; i < 200; i++) {
    if (what()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail('waited too long');
};

test('hello, report, command and hang-up over real sockets', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ws-toys-'));
  loadConfig(join(dir, 'none.yaml'));
  initDb(join(dir, 'test.db'));
  seedResidentsFromConfig(getDb(), [{ name: 'Teacup' }], getLocalBrainId());
  const who = listCompanions()[0].id;
  createThread({ id: 'chat', name: 'Chat', type: 'named', createdAt: new Date().toISOString(), companionIds: [who] });
  const server = createServer();
  const wss = createWebSocketServer(server, { getPresenceStatus: () => 'dormant' } as unknown as AgentService);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const open = async () => {
    const heard: any[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`);
    ws.on('message', (data) => heard.push(JSON.parse(String(data))));
    await until(() => heard.some((m) => m.type === 'toy_house'));
    const of = (type: string) => heard.filter((m) => m.type === type);
    return { ws, of, say: (m: unknown) => ws.send(JSON.stringify(m)) };
  };
  try {
    const phone = await open();
    const computer = await open();
    const { house } = phone.of('toy_house')[0];
    phone.say({
      type: 'toy_report',
      report: {
        phone: 'p', now: 1_000, toy: 'Lush', limits: { strength: 8, seconds: 30, minutes: 10 },
        control: { grant: 'g', companionId: who, house, msLeft: 60_000 }, running: null, battery: 80, plays: true, mayBeRunning: false,
      },
    });
    await until(() => computer.of('toys').some((m) => m.view.control?.name === 'Teacup'));
    assert.ok(!JSON.stringify(computer.of('toys')).includes('"g"'), 'other screens never see the control\'s id');

    const first = toys.ownTurn('chat', () => toys.run('chat', 5, 10));
    await until(() => phone.of('toy_run').length);
    phone.say({ type: 'toy_answer', id: phone.of('toy_run')[0].id, answer: { result: 'landed', level: 5, ms: 10_000, lowered: false, shortened: false } });
    assert.deepEqual(await first, { ran: true, strength: 5, seconds: 10, lowered: false, shortened: false, on: 'Lush' });

    const second = toys.ownTurn('chat', () => toys.run('chat', 5, 10));
    await until(() => phone.of('toy_run').length === 2);
    phone.ws.terminate();
    const run = await second;
    assert.ok(!run.ran && /Not confirmed/.test(run.why));
    assert.deepEqual(computer.of('toy_run'), []);
  } finally {
    wss.clients.forEach((c) => c.terminate());
    wss.close();
    server.close();
  }
});
