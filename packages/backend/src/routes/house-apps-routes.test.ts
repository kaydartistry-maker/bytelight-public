// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// One switch per app: off closes every way in, and deletes nothing.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const home = mkdtempSync(join(tmpdir(), 'house-apps-'));
writeFileSync(join(home, 'c.yaml'), `identity:\n  user_name: "Sam"\nagent:\n  cwd: "${home}"\ncommand_center:\n  enabled: true\n`);

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { ALWAYS_ON, HOUSE_APPS, appOfDoor, appOfTool, companionPages, TOUR_STOPS } from '@bytelight/shared';
import { loadConfig, PROJECT_ROOT } from '../config.js';
import { openPairHouse } from '../test-support/pair-house.js';
import { createInternalApp } from '../internal-server.js';
import { executeBeltTool, getBeltToolSchemas } from '../services/chat-tool-belt.js';
import { createCanvas, listCanvases } from '../services/db.js';
import { setConfig } from '../services/db/config.js';
import { APPS_OFF_KEY, appsOff, isAppOn, setAppOn } from '../services/house-apps.js';
import { finishMoveIn } from '../services/move-in.js';
import { createHouseAppsRoutes } from './house-apps-routes.js';
import placesRouter from './places.js';

loadConfig(join(home, 'c.yaml'));
let servers: Server[] = [];
let out = '';
let inside = '';
const listen = async (app: express.Express) => {
  const s = createServer(app);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};
before(async () => {
  openPairHouse();
  const app = express();
  app.use(express.json());
  app.use(createHouseAppsRoutes());
  app.use('/places', placesRouter);
  out = await listen(app);
  inside = await listen(createInternalApp());
});
after(() => servers.forEach((s) => s.close()));
beforeEach(() => openPairHouse());

const put = async (id: string, on: unknown) => {
  const r = await fetch(`${out}/house-apps/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
  return { status: r.status, json: await r.json() as { off?: string[]; home?: string; error?: string } };
};
const fill = { sc: 'node sc.mjs', you: 'teacup', all: 'teacup,lantern' };

test('a house that never touched it has everything on, and keeps its Home', async () => {
  assert.deepEqual(await (await fetch(`${out}/house-apps`)).json(), { off: [], home: 'classic', tour: null });
  finishMoveIn('lived_in');
  assert.equal((await (await fetch(`${out}/house-apps`)).json() as { home: string }).home, 'classic');
});

test('a house that came in through the move-in screens gets the new Home', async () => {
  finishMoveIn('wizard');
  assert.equal((await (await fetch(`${out}/house-apps`)).json() as { home: string }).home, 'rooms');
});

test('her place on the tour is kept on the house, and the end is the end', async () => {
  const tour = async (body: unknown) => {
    const r = await fetch(`${out}/house-tour`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, tour: (await r.json() as { tour?: { status: string; at: string } }).tour };
  };
  assert.deepEqual((await tour({ start: true })).tour, { status: 'open', at: 'studio' });
  assert.deepEqual((await tour({ done: 'studio' })).tour, { status: 'open', at: 'selfies' });
  assert.deepEqual((await tour({ at: 'theater' })).tour, { status: 'open', at: 'theater' });
  const last = TOUR_STOPS.at(-1)!.id;
  assert.equal((await tour({ done: last })).tour?.status, 'done');
  assert.deepEqual((await tour({ start: true })).tour, { status: 'open', at: 'studio' }, 'again, from the top');
  assert.equal((await tour({})).status, 400);
});

test('off is kept, on brings it back, and a scrambled row means everything is on', async () => {
  assert.deepEqual((await put('games', false)).json.off, ['games']);
  assert.deepEqual((await put('canvas', false)).json.off, ['canvas', 'games']);
  assert.equal(isAppOn('games'), false);
  assert.deepEqual((await put('games', true)).json.off, ['canvas']);
  setConfig(APPS_OFF_KEY, '{oops');
  assert.deepEqual(appsOff(), []);
});

test('the ones the house needs can never be turned off, by the button or by hand', async () => {
  for (const id of ALWAYS_ON) assert.equal((await put(id, false)).status, 400, id);
  assert.equal((await put('nonsense', false)).status, 400);
  assert.equal((await put('games', 'no')).status, 400);
  setConfig(APPS_OFF_KEY, JSON.stringify(['messages', 'studio', 'games']));
  assert.deepEqual(appsOff(), ['games']);
});

test('off leaves the menu, refuses the tool, shuts the door, and says why', async () => {
  const names = () => getBeltToolSchemas().map((t) => t.name);
  assert.ok(names().includes('canvas_create'));
  createCanvas({ id: 'c1', title: 'Kept', content: 'words', contentType: 'text', createdBy: 'user', createdAt: '2026-01-01T00:00:00Z' });
  setAppOn('canvas', false);
  assert.deepEqual(names().filter((n) => n.startsWith('canvas_')), []);
  assert.ok(names().includes('generate_image'), 'the rest of the menu stays');
  const tried = await executeBeltTool('canvas_list', {});
  assert.equal(tried?.ok, false);
  assert.match(tried!.result, /Canvas is turned off/);
  const door = await fetch(`${inside}/api/internal/canvas`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"list"}' });
  assert.equal(door.status, 403);
  assert.match((await door.json() as { error: string }).error, /Canvas is turned off/);
  assert.equal((await fetch(`${inside}/api/internal/status`)).status, 200, 'other doors stay open');
  assert.equal(listCanvases().length, 1, 'nothing is deleted');
  setAppOn('canvas', true);
  assert.equal((await executeBeltTool('canvas_list', {}))?.ok, true);
});

test('Command Center off closes its own server too', async () => {
  setAppOn('commandcenter', false);
  assert.equal((await fetch(`${inside}/mcp/cc`, { method: 'POST' })).status, 403);
});

test('Portals off hands the phone nothing to watch', async () => {
  setAppOn('portals', false);
  const w = await (await fetch(`${out}/places/watch`)).json() as { enabled: boolean; places: unknown[] };
  assert.equal(w.enabled, false);
  assert.deepEqual(w.places, []);
});

test('companions only get pages for apps that are on', () => {
  const all = companionPages([], fill).join('\n');
  assert.match(all, /LIBRARY/);
  assert.match(all, /node sc\.mjs canvas list/);
  assert.doesNotMatch(all, /[{}]sc|\{you\}/);
  assert.doesNotMatch(companionPages(['library'], fill).join('\n'), /LIBRARY/);
  assert.equal(companionPages(HOUSE_APPS.map((a) => a.id), fill).length, 0);
});

test('every command on a page is a real one', () => {
  const sc = readFileSync(join(PROJECT_ROOT, 'tools', 'sc.mjs'), 'utf8');
  for (const app of HOUSE_APPS) {
    for (const [, cmd, sub] of (app.theirs ?? []).join('\n').matchAll(/\{sc\} (\w+)(?: ([a-z-]+)\b)?/g)) {
      const at = sc.indexOf(`case '${cmd}':`);
      assert.ok(at > 0, `sc ${cmd}`);
      if (!sub) continue;
      const next = sc.indexOf('\n  case ', at + 1);
      assert.ok(new RegExp(`['|" ]${sub}\\b`).test(sc.slice(at, next < 0 ? undefined : next)), `sc ${cmd} ${sub}`);
    }
  }
});

test('every tool and door that belongs to an app is found, and the house keeps its own', () => {
  const tools = getBeltToolSchemas().map((t) => t.name);
  for (const app of HOUSE_APPS) for (const t of app.tools ?? []) assert.ok(tools.some((n) => n.startsWith(t)), `${app.id}: ${t}`);
  assert.equal(appOfTool('core_memory_view'), null);
  assert.equal(appOfTool('timer'), null);
  assert.equal(appOfDoor('/library/book-club/rounds/1/votes'), 'library');
  assert.equal(appOfDoor('/note/abc'), 'notes');
  assert.equal(appOfDoor('/status'), null);
});
