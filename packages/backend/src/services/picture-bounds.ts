// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// How big a picture may be when it rides along rather than being the point of
// the turn: a picture from the room around a Discord turn, or one a tool hands
// back (discord_read_messages). A warm session keeps every picture it was
// shown for its whole life, so these stay small: about the size a model
// actually reads (1568px long side) and about 300 KB each.
//
// Constants only, so any runtime can import it without pulling in the house.

/** Longest side of a ride-along picture. */
export const COMPACT_PICTURE_MAX_DIMENSION = 1568;
/** Most bytes one ride-along picture may weigh once prepared. */
export const COMPACT_PICTURE_MAX_BYTES = 300 * 1024;
/** Most pictures discord_read_messages hands back by default. */
export const DEFAULT_READ_PICTURES = 6;
/** Most tool pictures one turn may carry, on any lane. */
export const MAX_TOOL_PICTURES_PER_TURN = 6;
/**
 * Most bytes of tool pictures one turn may carry. A little slack over
 * count x size, because base64 of a prepared picture can land a few bytes
 * past its target.
 */
export const MAX_TOOL_PICTURE_BYTES_PER_TURN = MAX_TOOL_PICTURES_PER_TURN * (COMPACT_PICTURE_MAX_BYTES + 16 * 1024);

/** Decoded size of a base64 string, without decoding it. */
export function base64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
}

/**
 * Keep tool pictures within one turn's bounds, in order: each no bigger
 * than a compact picture, and no more than the per-turn count and bytes,
 * counting what the turn already carried (`used`). Returns what fits and how
 * many were left out.
 */
export function boundToolPictures<T extends { data: string }>(
  pictures: readonly T[],
  used: { count: number; bytes: number } = { count: 0, bytes: 0 },
): { kept: T[]; dropped: number; used: { count: number; bytes: number } } {
  const kept: T[] = [];
  let count = used.count;
  let bytes = used.bytes;
  for (const picture of pictures) {
    const size = base64Bytes(picture.data);
    if (size > COMPACT_PICTURE_MAX_BYTES + 16 * 1024) continue;
    if (count + 1 > MAX_TOOL_PICTURES_PER_TURN) continue;
    if (bytes + size > MAX_TOOL_PICTURE_BYTES_PER_TURN) continue;
    kept.push(picture);
    count += 1;
    bytes += size;
  }
  return { kept, dropped: pictures.length - kept.length, used: { count, bytes } };
}
