// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, rememberKey, sendInPieces, TRIES, type PieceProgress } from './send-in-pieces.js';

/** A house in memory that speaks the pieces doors (backend history-upload.ts). */
function fakeHouse(opts: { piece?: number; dropEvery?: number; refuseStart?: string } = {}) {
  const piece = opts.piece ?? 4;
  const uploads = new Map<string, { size: number; bytes: number[]; upload?: string }>();
  let puts = 0;
  let n = 0;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const m = /\/pieces(?:\/([a-z0-9]+))?(?:\?offset=(\d+))?$/.exec(url)!;
    const method = init.method ?? 'GET';
    if (method === 'POST') {
      if (opts.refuseStart) return json(507, { error: opts.refuseStart });
      const { size } = JSON.parse(String(init.body));
      const id = `id${n++}`;
      uploads.set(id, { size, bytes: [] });
      return json(200, { id, size, received: 0, piece });
    }
    const u = uploads.get(m[1]);
    if (!u) return json(404, { error: 'That upload is not here any more. Choose the export again.' });
    if (method === 'GET') return json(200, { id: m[1], size: u.size, received: u.upload ? u.size : u.bytes.length, upload: u.upload, piece });
    puts++;
    const offset = Number(m[2]);
    if (offset > u.bytes.length) return json(409, { error: 'gap', received: u.bytes.length });
    const data = [...new Uint8Array(await (init.body as Blob).arrayBuffer())];
    if (opts.dropEvery && puts % opts.dropEvery === 0) {
      u.bytes.length = offset;
      u.bytes.push(...data.slice(0, 1)); // half a piece arrives, then the line drops
      throw new TypeError('Failed to fetch');
    }
    u.bytes.length = offset;
    u.bytes.push(...data);
    if (u.bytes.length === u.size) u.upload = `export-${m[1]}.zip`;
    return json(200, { id: m[1], size: u.size, received: u.bytes.length, upload: u.upload });
  };
  return { fetch, uploads, get puts() { return puts; } };
}

function fakeStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

const fileOf = (text: string, name = 'chatgpt.zip') => Object.assign(new Blob([text]), { name, lastModified: 1700000000000 });
const noWait = async () => {};

test('sends a file in pieces and returns the upload name', async () => {
  const house = fakeHouse();
  const seen: PieceProgress[] = [];
  const upload = await sendInPieces(fileOf('abcdefghij'), { fetch: house.fetch, wait: noWait }, (p) => seen.push(p));
  assert.equal(upload, 'export-id0.zip');
  assert.equal(String.fromCharCode(...house.uploads.get('id0')!.bytes), 'abcdefghij');
  assert.deepEqual(seen.map((p) => p.sent), [0, 4, 8, 10]);
});

test('a dropped line resumes from what the house holds, and the file arrives whole', async () => {
  const house = fakeHouse({ dropEvery: 2 });
  const upload = await sendInPieces(fileOf('the quick brown fox jumps'), { fetch: house.fetch, wait: noWait });
  assert.equal(String.fromCharCode(...house.uploads.get('id0')!.bytes), 'the quick brown fox jumps');
  assert.equal(upload, 'export-id0.zip');
});

test('choosing the same file again picks up the upload the house already holds', async () => {
  const house = fakeHouse();
  const storage = fakeStorage();
  const file = fileOf('abcdefghij');
  // A first try that got two pieces in, then the phone slept.
  await house.fetch('/api/memory/old-windows/pieces', { method: 'POST', body: JSON.stringify({ size: 10 }) });
  await house.fetch('/api/memory/old-windows/pieces/id0?offset=0', { method: 'PUT', body: new Blob(['abcd']) });
  storage.setItem(rememberKey(file), 'id0');
  const seen: number[] = [];
  const upload = await sendInPieces(file, { fetch: house.fetch, storage, wait: noWait }, (p) => seen.push(p.sent));
  assert.equal(upload, 'export-id0.zip');
  assert.equal(seen[0], 4, 'starts from what the house holds, not zero');
  assert.equal(house.uploads.size, 1, 'no second upload was started');
  assert.equal(storage.m.size, 0, 'forgotten once whole');
});

test('a remembered upload the house has swept starts over cleanly', async () => {
  const house = fakeHouse();
  const storage = fakeStorage();
  const file = fileOf('abcdef');
  storage.setItem(rememberKey(file), 'gone');
  const upload = await sendInPieces(file, { fetch: house.fetch, storage, wait: noWait });
  assert.equal(upload, 'export-id0.zip');
});

test('the house refusing the file says why, without retrying', async () => {
  const house = fakeHouse({ refuseStart: "The house's disk has 2.0 GB free" });
  await assert.rejects(sendInPieces(fileOf('abc'), { fetch: house.fetch, wait: noWait }), /2.0 GB free/);
});

test('a line that never comes back gives up with a way to resume', async () => {
  const house = fakeHouse();
  let calls = 0;
  const dead = async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'POST') return house.fetch(url, init);
    calls++;
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(sendInPieces(fileOf('abcdefgh'), { fetch: dead, wait: noWait }), /Choose the same file again/);
  assert.ok(calls >= TRIES);
});

test('a file the house already has comes back without sending a piece', async () => {
  const house = fakeHouse();
  const sent: unknown[] = [];
  const knowing = async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'POST') return new Response(JSON.stringify({ id: 'old', size: 10, received: 10, upload: 'export-old.zip' }), { status: 200 });
    sent.push(url);
    return house.fetch(url, init);
  };
  const seen: number[] = [];
  assert.equal(await sendInPieces(fileOf('abcdefghij'), { fetch: knowing, wait: noWait }, (p) => seen.push(p.sent)), 'export-old.zip');
  assert.deepEqual(sent, []);
  assert.deepEqual(seen, [10]);
});

test('a file the house holds partway (the phone forgot) carries on from there', async () => {
  const house = fakeHouse();
  await house.fetch('/api/memory/old-windows/pieces', { method: 'POST', body: JSON.stringify({ size: 10 }) });
  await house.fetch('/api/memory/old-windows/pieces/id0?offset=0', { method: 'PUT', body: new Blob(['abcd']) });
  const partway = async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'POST') return new Response(JSON.stringify({ id: 'id0', size: 10, received: 4, piece: 4 }), { status: 200 });
    return house.fetch(url, init);
  };
  const seen: number[] = [];
  assert.equal(await sendInPieces(fileOf('abcdefghij'), { fetch: partway, wait: noWait }, (p) => seen.push(p.sent)), 'export-id0.zip');
  assert.equal(seen[0], 4);
});

test('amounts read like a person says them', () => {
  assert.equal(amount(350 * 1024 ** 2), '350 MB');
  assert.equal(amount(4.3 * 1024 ** 3), '4.3 GB');
});
