// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, describe, it } from 'node:test';
import { DISK_SPARE_BYTES, extFor, PIECE_MAX_BYTES, pieceState, startPieces, STALE_MS, sweepStale, UploadError, writePiece } from './history-upload.js';

const root = mkdtempSync(join(tmpdir(), 'history-upload-'));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const freshDir = () => join(root, `d${n++}`);
const plenty = () => 100 * 1024 ** 3;
const bytes = (s: string) => Readable.from([Buffer.from(s)]);

describe('history-upload: an export sent in pieces', () => {
  it('writes pieces in order and names the whole file like any upload', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'chatgpt-export.zip', size: 10 }, { free: plenty });
    assert.equal(s.received, 0);
    let st = await writePiece(dir, s.id, 0, bytes('abcd'));
    assert.deepEqual([st.received, st.upload], [4, undefined]);
    st = await writePiece(dir, s.id, 4, bytes('efghij'));
    assert.equal(st.received, 10);
    assert.equal(st.upload, `export-${s.id}.zip`);
    assert.match(st.upload!, /^export-[a-f0-9]{16}\.(zip|json|af|csv)$/); // the name preview/import accept
    assert.equal(readFileSync(join(dir, st.upload!), 'utf8'), 'abcdefghij');
    assert.ok(!existsSync(join(dir, `export-${s.id}.part`)));
  });

  it('a piece sent twice replaces itself instead of doubling', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'c.json', size: 6 }, { free: plenty });
    await writePiece(dir, s.id, 0, bytes('abc'));
    await writePiece(dir, s.id, 0, bytes('abc'));
    const st = await writePiece(dir, s.id, 3, bytes('def'));
    assert.equal(readFileSync(join(dir, st.upload!), 'utf8'), 'abcdef');
    assert.equal(st.upload, `export-${s.id}.json`);
  });

  it('refuses a gap and says where to resume', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'e.zip', size: 10 }, { free: plenty });
    await writePiece(dir, s.id, 0, bytes('abc'));
    await assert.rejects(writePiece(dir, s.id, 7, bytes('hij')), (e: unknown) => e instanceof UploadError && e.status === 409 && e.received === 3);
    assert.equal(pieceState(dir, s.id).received, 3);
  });

  it('refuses more bytes than the file said, and keeps nothing of that piece', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'e.zip', size: 5 }, { free: plenty });
    await writePiece(dir, s.id, 0, bytes('ab'));
    await assert.rejects(writePiece(dir, s.id, 2, bytes('cdefgh')), (e: unknown) => e instanceof UploadError && e.status === 413);
    assert.equal(pieceState(dir, s.id).received, 2);
  });

  it('refuses a piece bigger than a piece may be', async () => {
    const dir = freshDir();
    const size = PIECE_MAX_BYTES + 10;
    const s = startPieces(dir, { name: 'e.zip', size }, { free: plenty });
    await assert.rejects(writePiece(dir, s.id, 0, Readable.from([Buffer.alloc(PIECE_MAX_BYTES + 1)])), (e: unknown) => e instanceof UploadError && e.status === 413);
    assert.equal(pieceState(dir, s.id).received, 0);
  });

  it('a connection that drops keeps what arrived, so the phone resumes from there', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'e.zip', size: 10 }, { free: plenty });
    const dropping = new Readable({ read() {} });
    const p = writePiece(dir, s.id, 0, dropping);
    dropping.push(Buffer.from('abcd'));
    // Until those bytes are really down, however busy the machine is.
    while (pieceState(dir, s.id).received < 4) await new Promise((r) => setTimeout(r, 5));
    dropping.destroy(new Error('socket hang up'));
    await assert.rejects(p, (e: unknown) => e instanceof UploadError && e.received === 4);
    const st = await writePiece(dir, s.id, pieceState(dir, s.id).received, bytes('efghij'));
    assert.equal(readFileSync(join(dir, st.upload!), 'utf8'), 'abcdefghij');
  });

  it('a finished upload still answers, for a phone whose last answer got lost', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'e.csv', size: 3 }, { free: plenty });
    const done = await writePiece(dir, s.id, 0, bytes('abc'));
    assert.deepEqual(pieceState(dir, s.id), done);
    assert.deepEqual(await writePiece(dir, s.id, 0, bytes('abc')), done);
  });

  it('refuses when the disk has no room for the export and its import', () => {
    const dir = freshDir();
    const size = 4 * 1024 ** 3;
    assert.throws(() => startPieces(dir, { name: 'big.zip', size }, { free: () => size + DISK_SPARE_BYTES - 1 }), (e: unknown) => e instanceof UploadError && e.status === 507 && /GB free/.test(e.message));
    assert.ok(startPieces(dir, { name: 'big.zip', size }, { free: () => size + DISK_SPARE_BYTES }).id);
  });

  it('refuses files the importer cannot read, empty files, and ids it never made', () => {
    const dir = freshDir();
    assert.throws(() => startPieces(dir, { name: 'photo.png', size: 5 }, { free: plenty }), (e: unknown) => e instanceof UploadError && e.status === 400);
    assert.throws(() => startPieces(dir, { name: 'e.zip', size: 0 }, { free: plenty }), (e: unknown) => e instanceof UploadError && e.status === 400);
    assert.throws(() => pieceState(dir, '../../etc/passwd'), (e: unknown) => e instanceof UploadError && e.status === 400);
    assert.throws(() => pieceState(dir, 'aaaaaaaaaaaaaaaa'), (e: unknown) => e instanceof UploadError && e.status === 404);
  });

  it('sweeps half-finished uploads a day old and leaves fresh ones and finished files', async () => {
    const dir = freshDir();
    const old = startPieces(dir, { name: 'a.zip', size: 10 }, { free: plenty });
    const fresh = startPieces(dir, { name: 'b.zip', size: 10 }, { free: plenty });
    writeFileSync(join(dir, 'export-1111111111111111.zip'), 'a finished upload');
    const then = (Date.now() - STALE_MS - 60_000) / 1000;
    for (const f of [`export-${old.id}.part`, `export-${old.id}.meta.json`]) utimesSync(join(dir, f), then, then);
    assert.equal(sweepStale(dir), 2);
    const left = readdirSync(dir).sort();
    assert.ok(left.includes(`export-${fresh.id}.part`));
    assert.ok(left.includes('export-1111111111111111.zip'));
    assert.ok(!left.some((f) => f.includes(old.id)));
  });

  it('the same file started again is handed back whole, without a byte sent', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty });
    const done = await writePiece(dir, s.id, 0, bytes('abcd'));
    const again = startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: () => 0 }); // no room needed: it's here
    assert.deepEqual(again, done);
    assert.notEqual(startPieces(dir, { name: 'other.zip', size: 4 }, { free: plenty }).id, s.id, 'a different file starts its own');
  });

  it('the same file started again partway carries on from what the house holds', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'chatgpt.zip', size: 10 }, { free: plenty });
    await writePiece(dir, s.id, 0, bytes('abc'));
    const again = startPieces(dir, { name: 'chatgpt.zip', size: 10 }, { free: plenty });
    assert.deepEqual([again.id, again.received], [s.id, 3]);
  });

  it('with a finished copy and a half-started one of the same file, the finished one wins', async () => {
    const dir = freshDir();
    const half = startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty });
    await writePiece(dir, half.id, 0, bytes('ab'));
    // a second, separate upload of the same file that finished (a phone from before this existed)
    const id = 'f'.repeat(16);
    writeFileSync(join(dir, `export-${id}.zip`), 'abcd');
    writeFileSync(join(dir, `export-${id}.meta.json`), JSON.stringify({ size: 4, ext: '.zip', name: 'chatgpt.zip', startedAt: new Date().toISOString(), upload: `export-${id}.zip` }));
    assert.equal(startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty }).upload, `export-${id}.zip`);
  });

  it('once the finished file is cleared away (brought in), the same file starts fresh', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty });
    const done = await writePiece(dir, s.id, 0, bytes('abcd'));
    rmSync(join(dir, done.upload!));
    assert.throws(() => pieceState(dir, s.id), (e: unknown) => e instanceof UploadError && e.status === 404);
    const fresh = startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty });
    assert.notEqual(fresh.id, s.id);
    assert.equal(fresh.received, 0);
  });

  it('the sweep keeps a finished upload findable while its file is here', async () => {
    const dir = freshDir();
    const s = startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty });
    await writePiece(dir, s.id, 0, bytes('abcd'));
    const then = (Date.now() - STALE_MS - 60_000) / 1000;
    utimesSync(join(dir, `export-${s.id}.meta.json`), then, then);
    assert.equal(sweepStale(dir), 0);
    assert.equal(startPieces(dir, { name: 'chatgpt.zip', size: 4 }, { free: plenty }).upload, `export-${s.id}.zip`);
  });

  it('keeps the extension the importer knows, or calls it a zip', () => {
    assert.equal(extFor('conversations.JSON'), '.json');
    assert.equal(extFor('agent.af'), '.af');
    assert.equal(extFor('Copilot-Activity.csv'), '.csv');
    assert.equal(extFor('export'), '.zip');
  });
});
