// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// history-import-routes.ts — the import door for old chats (services/history-import.ts).
//
//   POST /memory/old-windows/upload    the export, as a file from the phone, in one piece
//   POST /memory/old-windows/pieces    { name, size } → an id, to send the export in pieces
//   PUT  /memory/old-windows/pieces/:id?offset=N   one piece (raw bytes) → how much the house holds
//   GET  /memory/old-windows/pieces/:id            → how much the house holds (to resume)
//   POST /memory/old-windows/preview   { upload | path, month? }  → what is in it; writes nothing
//   POST /memory/old-windows/import    { upload | path, month? }  → starts the import
//   GET  /memory/old-windows/import    → where the import is
//   GET  /memory/old-windows/chats     ?source&q&page → the chats brought in, newest first
//   GET  /memory/old-windows/chats/:source/:chat     → one of them, word for word
//
// Reading the chats back writes nothing. The chats are read from wherever the
// house keeps them (services/history-store.ts: the local file, or the brain).
//
// A large export is too big to send through a tunnel in one piece, so the
// phone sends it in pieces (services/history-upload.ts); once whole it has an
// upload name like any other. A file already on the house's machine can also
// be named (`path`). An upload lands under a name the house makes, in a folder
// of its own, and is removed once its import finishes well; a named file is
// never removed.

import type { Response, Router } from 'express';
import multer from 'multer';
import { mkdirSync } from 'node:fs';
import { extname, isAbsolute, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { PROJECT_ROOT } from '../config.js';
import { embed } from '../services/embeddings.js';
import { HOUSE_VOICE, importStatus, previewExport, startImport } from '../services/history-import.js';
import { openHistoryStore, type HistoryStore } from '../services/history-store.js';
import { PIECE_BYTES, pieceState, startPieces, UploadError, writePiece } from '../services/history-upload.js';

const UPLOAD_DIR = join(PROJECT_ROOT, 'data', 'uploads', 'history-import');
const UPLOAD_NAME = /^export-[a-f0-9]{16}\.(zip|json|af|csv)$/;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
const MONTH = /^\d{4}-\d{2}$/;
const CHATS_PER_PAGE = 20;
const SOURCE = /^[a-z]{1,32}$/;

/** Read the stored chats from the house's store (a house that never imported reads as empty). */
async function withStore<T>(read: (store: HistoryStore) => Promise<T>): Promise<T> {
  const store = await openHistoryStore();
  try { return await read(store); } finally { store.close(); }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      try { mkdirSync(UPLOAD_DIR, { recursive: true }); cb(null, UPLOAD_DIR); } catch (e) { cb(e as Error, UPLOAD_DIR); }
    },
    filename: (_req, file, cb) => {
      const given = extname(file.originalname || '').toLowerCase();
      const ext = given === '.json' || given === '.af' || given === '.csv' ? given : '.zip';
      cb(null, `export-${randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, /\.(zip|json|af|csv)$/i.test(file.originalname || '')),
});

/** The file a request names, and whether the house made it (so may remove it). */
function fileOf(body: unknown): { path: string; ours: boolean } | { error: string } {
  const b = (body ?? {}) as { upload?: unknown; path?: unknown };
  if (typeof b.upload === 'string') {
    if (!UPLOAD_NAME.test(b.upload)) return { error: 'That upload is not one this house made.' };
    return { path: join(UPLOAD_DIR, b.upload), ours: true };
  }
  if (typeof b.path === 'string' && b.path.trim()) {
    const p = b.path.trim();
    if (!isAbsolute(p)) return { error: 'Give the full path to the file on this machine, starting with /.' };
    return { path: p, ours: false };
  }
  return { error: 'Choose an export first.' };
}

function monthOf(body: unknown): string | undefined | { error: string } {
  const m = (body as { month?: unknown } | undefined)?.month;
  if (m === undefined || m === null || m === '') return undefined;
  return typeof m === 'string' && MONTH.test(m) ? m : { error: 'The month should look like 2026-10.' };
}

export function registerHistoryImportRoutes(router: Router): void {
  router.post('/memory/old-windows/upload', (req, res) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
        return res.status(400).json({ error: tooBig ? 'That file is too big to send. Put it on the house\'s machine and give its path instead.' : 'The upload did not come through.' });
      }
      if (!req.file) return res.status(400).json({ error: 'Pick the export zip, the conversations file inside it, a Copilot activity CSV, or a Letta agent file (.af).' });
      res.json({ upload: req.file.filename, bytes: req.file.size });
    });
  });

  const pieceError = (res: Response, err: unknown) => {
    if (err instanceof UploadError) return res.status(err.status).json({ error: err.message, ...(err.received !== undefined ? { received: err.received } : {}) });
    console.warn('[old-windows] piece failed:', err instanceof Error ? err.message : err);
    return res.status(500).json({ error: 'The house could not keep that piece.' });
  };

  router.post('/memory/old-windows/pieces', (req, res) => {
    const b = (req.body ?? {}) as { name?: unknown; size?: unknown };
    try {
      const state = startPieces(UPLOAD_DIR, { name: typeof b.name === 'string' ? b.name : '', size: Number(b.size) });
      res.json({ ...state, piece: PIECE_BYTES });
    } catch (err) { pieceError(res, err); }
  });

  router.get('/memory/old-windows/pieces/:id', (req, res) => {
    try { res.json({ ...pieceState(UPLOAD_DIR, req.params.id), piece: PIECE_BYTES }); } catch (err) { pieceError(res, err); }
  });

  router.put('/memory/old-windows/pieces/:id', async (req, res) => {
    try {
      res.json(await writePiece(UPLOAD_DIR, req.params.id, Number(req.query.offset), req));
    } catch (err) { pieceError(res, err); }
  });

  router.post('/memory/old-windows/preview', async (req, res) => {
    const file = fileOf(req.body);
    if ('error' in file) return res.status(400).json(file);
    const month = monthOf(req.body);
    if (month && typeof month === 'object') return res.status(400).json(month);
    try {
      const preview = await previewExport(file.path, { month });
      // Say where the words would go. A brain that is set up but not
      // answering is still where they go; the import itself will say so.
      let home: HistoryStore['kind'] = 'brain';
      try { const s = await openHistoryStore(); home = s.kind; s.close(); } catch { /* brain configured, not answering */ }
      res.json({ ...preview, home });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'That export could not be read.' });
    }
  });

  router.post('/memory/old-windows/import', (req, res) => {
    const file = fileOf(req.body);
    if ('error' in file) return res.status(400).json(file);
    const month = monthOf(req.body);
    if (month && typeof month === 'object') return res.status(400).json(month);
    try {
      void startImport(file.path, { month }, { embed, removeAfter: file.ours });
      res.status(202).json(importStatus());
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'The import could not start.' });
    }
  });

  router.get('/memory/old-windows/import', (_req, res) => {
    res.json(importStatus());
  });

  router.get('/memory/old-windows/chats', async (req, res) => {
    const source = typeof req.query.source === 'string' && SOURCE.test(req.query.source) ? req.query.source : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : '';
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    try {
      const list = await withStore((s) => s.chats(HOUSE_VOICE, { source, q, limit: CHATS_PER_PAGE, offset: (page - 1) * CHATS_PER_PAGE }));
      res.json({ ...list, page, pages: Math.max(1, Math.ceil(list.total / CHATS_PER_PAGE)) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'The chats could not be read.' });
    }
  });

  router.get('/memory/old-windows/chats/:source/:chat', async (req, res) => {
    const { source, chat } = req.params;
    if (!SOURCE.test(source) || !chat || chat.length > 200) return res.status(400).json({ error: 'That is not a chat this house knows.' });
    try {
      const found = await withStore((s) => s.chat(HOUSE_VOICE, source, chat));
      if (!found) return res.status(404).json({ error: 'That chat is not here.' });
      res.json(found);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'The chat could not be read.' });
    }
  });
}
