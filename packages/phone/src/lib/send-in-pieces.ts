// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Sending an old-chats export to the house a piece at a time (backend
// services/history-upload.ts). An export can be gigabytes: one request that
// size never gets through a tunnel, and a phone loses it the moment the screen
// sleeps. Pieces get through, and when one fails the next try asks the house
// how much it holds and carries on from there. The house's id for the upload
// is remembered against the file, so choosing the same file again after a
// reload resumes instead of starting over; and the house itself knows a file
// it already has by name and size, so even a phone that forgot never sends
// the same export twice.

export interface PieceProgress { sent: number; size: number }

/** What it needs from the outside, so a test can stand in for each. */
export interface PieceDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  wait?: (ms: number) => Promise<void>;
}

const BASE = '/api/memory/old-windows/pieces';
/** Tries in a row with nothing new arriving before giving up. */
export const TRIES = 8;
const PAUSES = [1000, 2000, 4000, 8000, 15000, 30000];

class Refused extends Error {}

/** The key a file's upload is remembered under: same file, same key. */
export const rememberKey = (file: { name: string; size: number; lastModified: number }) =>
  `oldWindows.pieces:${file.name}:${file.size}:${file.lastModified}`;

function store(deps: PieceDeps, op: (s: NonNullable<PieceDeps['storage']>) => void) {
  try { if (deps.storage) op(deps.storage); } catch { /* private mode, storage off: just no resume */ }
}

async function answer(res: Response): Promise<{ id?: string; size?: number; received?: number; upload?: string; piece?: number; error?: string }> {
  return res.json().catch(() => ({}));
}

/** 4xx the house means (not a dropped line): no point trying again. */
const final = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429;

/**
 * Send `file` and resolve with the upload name preview and import take.
 * `onProgress` hears how many bytes the house holds after every piece.
 */
export async function sendInPieces(
  file: Blob & { name: string; lastModified: number },
  deps: PieceDeps,
  onProgress: (p: PieceProgress) => void = () => {},
): Promise<string> {
  const wait = deps.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const key = rememberKey(file);
  let id: string | null = null;
  let piece = 32 * 1024 * 1024;
  let sent = 0;

  // Resume what the house already holds of this file, if it still has it.
  store(deps, (s) => { id = s.getItem(key); });
  if (id) {
    const res = await deps.fetch(`${BASE}/${id}`).catch(() => null);
    const d = res?.ok ? await answer(res) : null;
    if (d && d.size === file.size) {
      if (d.upload) { store(deps, (s) => s.removeItem(key)); onProgress({ sent: file.size, size: file.size }); return d.upload; }
      sent = d.received ?? 0;
      piece = d.piece ?? piece;
    } else {
      id = null;
      store(deps, (s) => s.removeItem(key));
    }
  }
  if (!id) {
    const res = await deps.fetch(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name, size: file.size }),
    });
    const d = await answer(res);
    if (!res.ok || !d.id) throw new Error(d.error || 'The house would not take that file.');
    // The house may already have this file (same name and size): whole, or partway.
    if (d.upload) { onProgress({ sent: file.size, size: file.size }); return d.upload; }
    id = d.id;
    piece = d.piece ?? piece;
    sent = d.received ?? 0;
    store(deps, (s) => s.setItem(key, d.id!));
  }
  onProgress({ sent, size: file.size });

  let misses = 0;
  while (true) {
    try {
      const res = await deps.fetch(`${BASE}/${id}?offset=${sent}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file.slice(sent, Math.min(sent + piece, file.size)),
      });
      const d = await answer(res);
      if (res.ok) {
        if (d.upload) { store(deps, (s) => s.removeItem(key)); onProgress({ sent: file.size, size: file.size }); return d.upload; }
        if (typeof d.received === 'number' && d.received > sent) misses = 0;
        sent = d.received ?? sent;
        onProgress({ sent, size: file.size });
        continue;
      }
      if (typeof d.received === 'number') sent = d.received; // the house says where to carry on
      if (res.status === 404) store(deps, (s) => s.removeItem(key));
      if (final(res.status) && typeof d.received !== 'number') throw new Refused(d.error || 'The house would not take that piece.');
    } catch (e) {
      if (e instanceof Refused) throw e;
      // A dropped line: ask where the house is before the next try.
    }
    misses++;
    if (misses >= TRIES) throw new Error('The connection keeps dropping. Choose the same file again to pick up where it stopped.');
    await wait(PAUSES[Math.min(misses - 1, PAUSES.length - 1)]);
    const res = await deps.fetch(`${BASE}/${id}`).catch(() => null);
    if (res?.ok) {
      const d = await answer(res);
      if (d.upload) { store(deps, (s) => s.removeItem(key)); onProgress({ sent: file.size, size: file.size }); return d.upload; }
      if (typeof d.received === 'number') { sent = d.received; onProgress({ sent, size: file.size }); }
    }
  }
}

/** "350 MB" or "1.2 GB": how much, for a person. */
export function amount(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`;
}
