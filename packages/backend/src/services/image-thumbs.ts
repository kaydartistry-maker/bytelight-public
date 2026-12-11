// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Small copies of pictures, for places that draw them small.
//
// The phone asks for ?w=256|480|768 on gallery pictures, chat attachments and
// reference drawer pictures (phone/src/lib/thumb.ts), but until now the house
// ignored it and sent the ~2 MB original into a tile a couple of hundred
// pixels wide. This makes the small copy once, keeps it on disk next to the
// other house data, and hands back its path from then on. The original is
// never touched: the full viewer and every save still get the real file.
import { createHash } from 'crypto';
import { existsSync, mkdirSync, statSync } from 'fs';
import { rename } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import sharp from 'sharp';
import { PROJECT_ROOT } from '../config.js';

export const THUMBS_DIR = join(PROJECT_ROOT, 'data', 'thumbs');

/** The only widths the phone asks for; anything else gets the original. */
export const THUMB_WIDTHS = [256, 480, 768] as const;

/** Still pictures only: a gif or a video would lose its motion. */
const RESIZABLE = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/** The width asked for, if it is one we make; otherwise null (send the original). */
export function parseThumbWidth(raw: unknown): number | null {
  const n = typeof raw === 'string' ? Number(raw) : NaN;
  return (THUMB_WIDTHS as readonly number[]).includes(n) ? n : null;
}

export function isResizable(filePath: string): boolean {
  return RESIZABLE.has(extname(filePath).toLowerCase());
}

/** Where a small copy lives: named for the original's path, size and change time, so an edited original gets a fresh copy. */
export function thumbPathFor(original: string, width: number, dir: string = THUMBS_DIR): string {
  const st = statSync(original);
  const key = createHash('sha256').update(`${resolve(original)}|${st.size}|${st.mtimeMs}|${width}`).digest('hex').slice(0, 32);
  return join(dir, `${key}-${width}.webp`);
}

const inFlight = new Map<string, Promise<string>>();

/**
 * The small copy's path, made on first ask. Never wider than the original.
 * Returns null when no small copy should be made (an animated or unknown
 * type); the caller then sends the original, exactly as before.
 */
export async function thumbnailFor(original: string, width: number, dir: string = THUMBS_DIR): Promise<string | null> {
  if (!isResizable(original)) return null;
  const target = thumbPathFor(original, width, dir);
  if (existsSync(target)) return target;
  const pending = inFlight.get(target);
  if (pending) return pending;
  const job = (async () => {
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `.${basename(target)}.${process.pid}.${Date.now()}.tmp`);
    await sharp(original, { failOn: 'none' })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(tmp);
    await rename(tmp, target);
    return target;
  })();
  inFlight.set(target, job);
  try { return await job; } finally { inFlight.delete(target); }
}

/**
 * Send a picture, small if a small copy was asked for. A save (?download) or
 * any failure to make the small copy sends the original, as before.
 */
export async function sendPictureFile(
  req: { query: Record<string, unknown> },
  res: { sendFile: (path: string) => void; setHeader: (k: string, v: string) => void },
  original: string,
): Promise<void> {
  const width = req.query.download === undefined ? parseThumbWidth(req.query.w) : null;
  if (width) {
    try {
      const small = await thumbnailFor(original, width);
      if (small) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=604800');
        res.sendFile(small);
        return;
      }
    } catch (error) {
      console.warn('[thumbs] small copy failed, sending the original:', error instanceof Error ? error.message : error);
    }
  }
  res.sendFile(original);
}
