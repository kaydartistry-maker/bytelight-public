// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { Server } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { ThemeAssetStore } from '../services/theme-assets.js';
import { createThemeAssetsRoutes } from './theme-assets-routes.js';

const directory = mkdtempSync(join(tmpdir(), 'picture-library-'));
let server: Server, base: string, setup: unknown = null, unreadable = false;

before(async () => {
  const app = express();
  app.use('/api', createThemeAssetsRoutes({
    store: new ThemeAssetStore(directory),
    readSetup: () => { if (unreadable) throw new Error('unreadable'); return setup; },
  }));
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/theme-assets`;
});
after(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  rmSync(directory, { recursive: true, force: true });
});

async function uploadPng(name = 'gold.png'): Promise<{ id: string; url: string }> {
  const data = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#d4af37' } }).png().toBuffer();
  const body = new FormData();
  body.append('kind', 'image');
  body.append('file', new Blob([new Uint8Array(data)]), name);
  const res = await fetch(base, { method: 'POST', body });
  assert.equal(res.status, 201);
  return ((await res.json()) as { asset: { id: string; url: string } }).asset;
}

describe('picture library', () => {
  it('saves a picture, lists it and serves it back', async () => {
    const asset = await uploadPng();
    const list = (await (await fetch(base)).json()) as { assets: Array<{ id: string }> };
    assert.ok(list.assets.some((a) => a.id === asset.id));
    const file = await fetch(`${base}/${asset.id}/file`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/png');
  });

  it('refuses something that is not a picture', async () => {
    const body = new FormData();
    body.append('kind', 'image');
    body.append('file', new Blob(['<script>alert(1)</script>']), 'sneaky.png');
    const res = await fetch(base, { method: 'POST', body });
    assert.equal(res.status, 400);
  });

  it('will not delete a picture her saved glass still uses, in the synced setup shape', async () => {
    const asset = await uploadPng('frame.png');
    setup = { theme: { glass: { borderTextureAssetId: asset.id } }, appSettings: {} };
    assert.equal((await fetch(`${base}/${asset.id}`, { method: 'DELETE' })).status, 409);
    setup = { theme: { glass: { textureAssetId: asset.id } } };
    assert.equal((await fetch(`${base}/${asset.id}`, { method: 'DELETE' })).status, 409);
    setup = { theme: { glass: {} } };
    assert.equal((await fetch(`${base}/${asset.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${base}/${asset.id}/file`)).status, 404);
  });

  it('keeps every picture when the saved setup cannot be read', async () => {
    const asset = await uploadPng('kept.png');
    unreadable = true;
    try {
      assert.equal((await fetch(`${base}/${asset.id}`, { method: 'DELETE' })).status, 409);
    } finally { unreadable = false; setup = null; }
    assert.equal((await fetch(`${base}/${asset.id}/file`)).status, 200);
  });

  it('is mounted once, behind the login', () => {
    const api = readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
    const mount = 'router.use(createThemeAssetsRoutes());';
    assert.equal(api.split(mount).length - 1, 1);
    assert.ok(api.indexOf('router.use(authMiddleware);') < api.indexOf(mount));
  });
});
