// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Window clips: video comes in through the same file store as photos, with its
// own 25 MB cap, and video webm never borrows audio webm's extension.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { saveFile, getFile, deleteFile, listFiles } from './files.js';

const made: string[] = [];
after(() => { for (const id of made) deleteFile(id); });

const MB = 1024 * 1024;

describe('window clip uploads', () => {
  it('an mp4 over 10 MB but under 25 MB is kept, and served as video/mp4', () => {
    const meta = saveFile(Buffer.alloc(12 * MB), 'clip.mp4', 'video/mp4');
    made.push(meta.fileId);
    assert.equal(meta.mimeType, 'video/mp4');
    assert.equal(meta.url, `/api/files/${meta.fileId}`);
    assert.equal(getFile(meta.fileId)?.mimeType, 'video/mp4');
  });

  it('a video webm is stored apart from audio webm and served as video/webm', () => {
    const meta = saveFile(Buffer.alloc(1024), 'clip.webm', 'video/webm');
    made.push(meta.fileId);
    const file = getFile(meta.fileId);
    assert.equal(file?.mimeType, 'video/webm');
    assert.ok(file?.path.endsWith('.vwebm'));
    assert.equal(listFiles().find((f) => f.fileId === meta.fileId)?.mimeType, 'video/webm');
  });

  it('video over 25 MB is refused', () => {
    assert.throws(() => saveFile(Buffer.alloc(25 * MB + 1), 'big.mp4', 'video/mp4'), /25MB/);
  });

  it('everything that is not video keeps the 10 MB cap', () => {
    assert.throws(() => saveFile(Buffer.alloc(10 * MB + 1), 'big.png', 'image/png'), /10MB/);
  });
});
