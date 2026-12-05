// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// history-upload.ts — an old-chats export, sent to the house in pieces.
//
// A ChatGPT export from someone who lived in it for a year or two is several
// gigabytes. Sent in one piece it never arrives: a Cloudflare tunnel turns
// away any request over 100 MB, and a phone loses one long request the moment
// the screen sleeps. So the phone sends it a piece at a time, and the house
// writes the pieces, in order, into one file:
//
//   start    the file's name and size → an id; the house checks it has room
//   piece    bytes for one offset, appended to the file
//   state    how many bytes the house holds, so a phone that lost its place
//            (a dropped piece, a reload, a sleep) picks up from there
//
// When the last byte arrives the file takes the name an upload has always had
// (export-<16 hex>.<ext>), and preview and import read it as before. A piece
// that lands twice, or half a piece from a dropped connection, is harmless:
// the house cuts the file back to the offset the piece starts at, then writes.
// Half-finished uploads a day old are swept away when the next one starts.
//
// Starting the same file again (same name, same size) finds the upload the
// house already has: a finished one is handed back without a byte being sent,
// and a half-finished one carries on. So a phone that forgot, or a person who
// needs to try the reading again, never sends gigabytes twice.

import { createWriteStream, existsSync, readdirSync, readFileSync, renameSync, statSync, statfsSync, truncateSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** The size of piece the phone is told to send: well under a tunnel's 100 MB. */
export const PIECE_BYTES = 32 * 1024 * 1024;
/** The most one request may carry; a little room over PIECE_BYTES. */
export const PIECE_MAX_BYTES = 48 * 1024 * 1024;
/** Room the disk keeps after the whole upload has landed (the import writes too). */
export const DISK_SPARE_BYTES = 1024 * 1024 * 1024;
/** A half-finished upload older than this is swept away. */
export const STALE_MS = 24 * 60 * 60 * 1000;

const ID = /^[a-f0-9]{16}$/;
const EXT = /\.(zip|json|af|csv)$/i;

interface Meta { size: number; ext: string; name: string; startedAt: string; /** Set once every byte is in. */ upload?: string }

export interface PieceState {
  id: string;
  size: number;
  received: number;
  /** The upload's name for preview and import, once every byte is in. */
  upload?: string;
}

export class UploadError extends Error {
  constructor(message: string, readonly status: number, readonly received?: number) {
    super(message);
  }
}

const metaPath = (dir: string, id: string) => join(dir, `export-${id}.meta.json`);
const partPath = (dir: string, id: string) => join(dir, `export-${id}.part`);

/** The extension the finished file keeps: the one given, or .zip. */
export function extFor(name: string): string {
  const m = EXT.exec(name || '');
  return m ? `.${m[1].toLowerCase()}` : '.zip';
}

function readMeta(dir: string, id: string): Meta {
  if (!ID.test(id)) throw new UploadError('That upload is not one this house made.', 400);
  const p = metaPath(dir, id);
  if (!existsSync(p)) throw new UploadError('That upload is not here any more. Choose the export again.', 404);
  return JSON.parse(readFileSync(p, 'utf8')) as Meta;
}

function held(dir: string, id: string): number {
  const p = partPath(dir, id);
  return existsSync(p) ? statSync(p).size : 0;
}

function freeBytes(dir: string): number {
  const s = statfsSync(dir);
  return Number(s.bavail) * Number(s.bsize);
}

/** Remove half-finished uploads (their piece file and note) not touched for STALE_MS. */
export function sweepStale(dir: string, now = Date.now()): number {
  if (!existsSync(dir)) return 0;
  let swept = 0;
  for (const f of readdirSync(dir)) {
    const m = /^export-([a-f0-9]{16})\.(part|meta\.json)$/.exec(f);
    if (!m) continue;
    const id = m[1];
    // A finished upload whose file is still here stays findable.
    if (finishedFile(dir, id)) continue;
    const newest = [partPath(dir, id), metaPath(dir, id)]
      .filter((p) => existsSync(p))
      .reduce((t, p) => Math.max(t, statSync(p).mtimeMs), 0);
    if (now - newest < STALE_MS) continue;
    for (const p of [partPath(dir, id), metaPath(dir, id)]) {
      try { unlinkSync(p); swept++; } catch { /* already gone */ }
    }
  }
  return swept;
}

/** The finished file an upload's note names, if it is still on disk. */
function finishedFile(dir: string, id: string): string | null {
  try {
    const meta = JSON.parse(readFileSync(metaPath(dir, id), 'utf8')) as Meta;
    return meta.upload && existsSync(join(dir, meta.upload)) ? meta.upload : null;
  } catch { return null; }
}

/**
 * An upload already here for this same file (same name and size): a finished
 * one first, else the one partway that holds the most.
 */
function sameFile(dir: string, file: { name: string; size: number }): string | null {
  let partway: { id: string; held: number } | null = null;
  for (const f of readdirSync(dir)) {
    const m = /^export-([a-f0-9]{16})\.meta\.json$/.exec(f);
    if (!m) continue;
    try {
      const meta = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Meta;
      if (meta.size !== file.size || meta.name !== file.name.slice(0, 200)) continue;
      if (meta.upload) { if (existsSync(join(dir, meta.upload))) return m[1]; continue; }
      if (existsSync(partPath(dir, m[1]))) {
        const h = held(dir, m[1]);
        if (!partway || h > partway.held) partway = { id: m[1], held: h };
      }
    } catch { /* a note being written; skip it */ }
  }
  return partway?.id ?? null;
}

/**
 * Begin an upload of `size` bytes. Refuses a file that is not an export the
 * importer reads, and one the disk has no room for.
 */
export function startPieces(
  dir: string,
  file: { name: string; size: number },
  opts: { free?: (dir: string) => number; now?: number } = {},
): PieceState {
  if (!EXT.test(file.name || '')) {
    throw new UploadError('Pick the export zip, the conversations file inside it, a Copilot activity CSV, or a Letta agent file (.af).', 400);
  }
  if (!Number.isSafeInteger(file.size) || file.size <= 0) throw new UploadError('That file is empty.', 400);
  mkdirSync(dir, { recursive: true });
  sweepStale(dir, opts.now);
  const known = sameFile(dir, file);
  if (known) return pieceState(dir, known);
  const free = (opts.free ?? freeBytes)(dir);
  if (file.size + DISK_SPARE_BYTES > free) {
    const gb = (n: number) => (n / 1024 ** 3).toFixed(1);
    throw new UploadError(`The house's disk has ${gb(free)} GB free, and this export needs ${gb(file.size + DISK_SPARE_BYTES)} GB (with room for the import). Free some space first.`, 507);
  }
  const id = randomBytes(8).toString('hex');
  const meta: Meta = { size: file.size, ext: extFor(file.name), name: file.name.slice(0, 200), startedAt: new Date(opts.now ?? Date.now()).toISOString() };
  writeFileSync(metaPath(dir, id), JSON.stringify(meta));
  writeFileSync(partPath(dir, id), '');
  return { id, size: file.size, received: 0 };
}

/** Where an upload stands: how many bytes the house holds. */
export function pieceState(dir: string, id: string): PieceState {
  const meta = readMeta(dir, id);
  if (meta.upload) {
    if (!existsSync(join(dir, meta.upload))) {
      // Brought in and cleared away (or removed by hand): nothing to hand back.
      try { unlinkSync(metaPath(dir, id)); } catch { /* already gone */ }
      throw new UploadError('That upload is not here any more. Choose the export again.', 404);
    }
    return { id, size: meta.size, received: meta.size, upload: meta.upload };
  }
  return { id, size: meta.size, received: held(dir, id) };
}

/**
 * Give the finished file its upload name. The note stays (marked done) until
 * the sweep, so a phone whose last answer got lost can still ask and hear it.
 */
function finish(dir: string, id: string, meta: Meta): PieceState {
  const upload = `export-${id}${meta.ext}`;
  renameSync(partPath(dir, id), join(dir, upload));
  writeFileSync(metaPath(dir, id), JSON.stringify({ ...meta, upload }));
  return { id, size: meta.size, received: meta.size, upload };
}

/**
 * Write one piece, starting at `offset`. The offset may be anywhere up to what
 * the house already holds (a resend cuts the file back to it first); past
 * that is refused with where to resume. Resolves with the new state, which
 * carries `upload` once the last byte is in.
 */
export async function writePiece(dir: string, id: string, offset: number, body: Readable): Promise<PieceState> {
  const meta = readMeta(dir, id);
  if (meta.upload) {
    // Already whole: a resend of the last piece whose answer was lost.
    body.resume();
    return pieceState(dir, id);
  }
  const have = held(dir, id);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new UploadError('That piece has no place in the file.', 400, have);
  if (offset > have) throw new UploadError('A piece before this one is missing.', 409, have);
  if (offset < have) truncateSync(partPath(dir, id), offset);

  const room = Math.min(PIECE_MAX_BYTES, meta.size - offset);
  let wrote = 0;
  let refused: UploadError | null = null;
  const count = new Transform({
    transform(chunk: Buffer, _enc, done) {
      wrote += chunk.length;
      if (wrote > room) {
        refused = new UploadError(offset + wrote > meta.size ? 'That is more than the file said it was.' : 'That piece is too big.', 413);
        return done(refused);
      }
      done(null, chunk);
    },
  });
  try {
    await pipeline(body, count, createWriteStream(partPath(dir, id), { flags: 'a' }));
  } catch (err) {
    if (refused) {
      // Nothing of a refused piece stays: back to where it started.
      try { truncateSync(partPath(dir, id), offset); } catch { /* removed meanwhile */ }
      throw refused;
    }
    // A dropped connection keeps what arrived; the phone asks where to resume.
    throw new UploadError('The piece was cut off. Send from where the house left off.', 400, held(dir, id));
  }

  const received = held(dir, id);
  if (received === meta.size) return finish(dir, id, meta);
  return { id, size: meta.size, received };
}
