// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Hearted Studio gallery creations are kept by file name in house config.
// This keeps the list to real-looking file names, once each, and bounded.

export function cleanGalleryFavorites(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && /^[\w.-]{1,200}$/.test(x)))].slice(0, 5000);
}
