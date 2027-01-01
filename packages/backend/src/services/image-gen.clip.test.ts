// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Animate this, all the way to OpenArt: the length and quality she picked are
// in the order OpenArt gets. OpenArt here is a stand-in; nothing is spent.
import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'image-gen-clip-'));
const { initDb, setConfig } = await import('./db.js');
initDb(join(tmpRoot, 'test.db'));
setConfig('image_gen.enabled', 'true');
setConfig('image_gen.codex_home', tmpRoot);
writeFileSync(join(tmpRoot, '.credentials.json'), JSON.stringify({
  'openart|test': { server_url: 'https://openart.test/mcp', access_token: 'test', expires_at: Date.now() + 3_600_000 },
}));

const { GALLERY_DIR, generateImage } = await import('./image-gen.js');
const { resetOpenArtCatalogCache } = await import('./openart-catalog.js');
mkdirSync(GALLERY_DIR, { recursive: true });
const start = 'clip-test-start.png';
writeFileSync(join(GALLERY_DIR, start), 'picture');

const answers: Record<string, unknown> = {
  openart_model_list: { balance: 1000, models: [{ id: 'wan2-7', displayName: 'Wan 2.7', description: '', modes: { video: [{ mode: 'image2video', totalCredits: 125, affordable: true }] } }] },
  openart_account_get: { credits: 1000 },
  openart_model_form_get: { jsonSchema: { type: 'object', required: ['startFrame'], properties: {
    prompt: { type: 'string' }, videoCount: { default: 1, type: 'integer' }, startFrame: { type: 'object' },
    resolution: { default: '720p', type: 'string', enum: ['720p', '1080p'] }, duration: { default: 5, type: 'integer', minimum: 2, maximum: 15 },
  } } },
  openart_upload_sign: { uploadId: 'u1', signURL: 'https://openart.test/put', accessURL: 'https://openart.test/u1.png' },
  openart_upload_metadata_get: { visualReference: { type: 'image', id: 'u1', url: 'https://openart.test/u1.png', label: 'start frame' } },
  openart_generate_video: { status: 'PENDING', historyId: 'h1' },
  openart_creation_wait: { status: 'COMPLETED', resources: [{ url: 'https://openart.test/clip.mp4' }] },
};
/** What OpenArt turns down, by tool, in its own words. */
const refusals: Record<string, string> = {};
let calls: Array<{ name: string; args: Record<string, unknown> }> = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  if (init?.method !== 'POST') return new Response('ok');
  const { params } = JSON.parse(String(init.body)) as { params: { name: string; arguments: Record<string, unknown> } };
  calls.push({ name: params.name, args: params.arguments });
  if (params.name in refusals) return Response.json({ result: { isError: true, content: [{ type: 'text', text: refusals[params.name] }] } });
  return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify(answers[params.name] ?? {}) }] } });
}) as typeof fetch;

after(() => {
  globalThis.fetch = realFetch;
  rmSync(join(GALLERY_DIR, start), { force: true });
  rmSync(tmpRoot, { recursive: true, force: true });
});
beforeEach(() => { calls = []; resetOpenArtCatalogCache(); });

const animate = (clip: { clipSeconds?: number; clipQuality?: string }) => generateImage({
  prompt: 'She smirks', backend: 'openart', openartModel: 'wan2-7', openartMedia: 'video', openartMode: 'image2video', galleryRefs: [start], ...clip,
});
const ordered = () => calls.filter((c) => c.name === 'openart_generate_video').map((c) => c.args.params as Record<string, unknown>);

describe('Animate this: length and quality reach OpenArt', () => {
  it('sends the ones she picked', async () => {
    const made = await animate({ clipSeconds: 11, clipQuality: '1080p' });
    assert.equal(made.mediaType, 'video');
    assert.equal(ordered().length, 1);
    assert.deepEqual([ordered()[0].duration, ordered()[0].resolution], [11, '1080p']);
    assert.ok(ordered()[0].startFrame);
    rmSync(made.path, { force: true });
  });

  it('with nothing picked it leaves both to the model, as before', async () => {
    const made = await animate({});
    assert.equal('duration' in ordered()[0] || 'resolution' in ordered()[0], false);
    rmSync(made.path, { force: true });
  });

  it('refuses a length the model does not make, before uploading or paying', async () => {
    await assert.rejects(animate({ clipSeconds: 40 }), /Wan 2\.7 doesn't make clips of 40 seconds/);
    assert.deepEqual(calls.filter((c) => /upload|generate/.test(c.name)), []);
  });
});

describe('the price of a clip, over the house\'s own route', () => {
  const ask = async (): Promise<{ status: number; body: Record<string, unknown> }> => {
    const { default: express } = await import('express');
    const { default: studio } = await import('../routes/studio.js');
    const server = express().use(studio).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try {
      return await new Promise((done, fail) => {
        get({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', path: '/studio/openart/price?model=veo3-1&mode=image2video&seconds=8&quality=4k' }, (res) => {
          let text = '';
          res.on('data', (d) => { text += d; });
          res.on('end', () => done({ status: res.statusCode ?? 0, body: JSON.parse(text) }));
        }).on('error', fail);
      });
    } finally { server.close(); }
  };
  after(() => { delete refusals.openart_model_cost; });

  it('says so when OpenArt won\'t make that pair', async () => {
    refusals.openart_model_cost = "Those params can't be priced for this model and mode.";
    const { status, body } = await ask();
    assert.deepEqual([status, body.refused, body.credits], [200, true, null]);
  });

  it('any other trouble is trouble, never a refusal', async () => {
    refusals.openart_model_cost = 'Something went wrong. Try again later.';
    const { status, body } = await ask();
    assert.deepEqual([status, 'refused' in body], [502, false]);
  });
});
