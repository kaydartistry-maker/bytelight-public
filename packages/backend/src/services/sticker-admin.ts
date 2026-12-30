// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { resolve, sep } from 'path';
import { DATA_ROOT } from '../config.js';

const STICKERS_ROOT = resolve(DATA_ROOT, 'stickers');

/** A path strictly inside the stickers folder: never the folder itself, never a
 *  neighbour whose name merely starts the same. */
function insideStickers(...parts: string[]): string {
  const path = resolve(STICKERS_ROOT, ...parts);
  if (!path.startsWith(STICKERS_ROOT + sep)) throw new Error('Invalid sticker path');
  return path;
}

export function parseStickerAliases(aliases: unknown): string[] {
  return aliases && typeof aliases === 'string'
    ? aliases.split(',').map((alias) => alias.trim()).filter(Boolean)
    : [];
}

export function sanitizeStickerFilename(name: string, mimeType: string): string {
  const ext = mimeType === 'image/webp' ? '.webp' : '.png';
  const sanitizedName = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return `${sanitizedName}${ext}`;
}

export function ensureStickerPackDir(packId: string): string {
  const packDir = insideStickers(packId);
  mkdirSync(packDir, { recursive: true });
  return packDir;
}

export function writeStickerFile(packId: string, filename: string, buffer: Buffer): void {
  const filePath = insideStickers(packId, filename);
  ensureStickerPackDir(packId);
  writeFileSync(filePath, buffer);
}

export function deleteStickerPackFiles(packId: string): void {
  const packDir = insideStickers(packId);
  if (existsSync(packDir)) {
    rmSync(packDir, { recursive: true, force: true });
  }
}

export function deleteStickerFile(packId: string, filename: string): void {
  const filePath = insideStickers(packId, filename);
  if (existsSync(filePath)) {
    rmSync(filePath);
  }
}
