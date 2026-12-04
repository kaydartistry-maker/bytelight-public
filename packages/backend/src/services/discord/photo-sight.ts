// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Discord pictures, one module behind every door.
//
// A picture reaches the house from Discord four ways, and all four go
// through here:
//   1. the turn door: the photos in the batch that opens a companion turn;
//   2. room talk: pictures in the channel history shown around that turn;
//   3. app storage: a photo is saved into data/files the moment its message
//      is stored, so the phone draws it (Discord's CDN links expire in about
//      a day, so the link itself is never what we keep);
//   4. discord_read_messages: the pictures in what was read come back as
//      pictures, not just words.
//
// Before this, a photo only ever became the word "[attachment]" outside the
// turn door: nobody could see it, and a photo-only
// post showed as an empty bubble in the app.
//
// The resolvers (image attachments, and the pictures inside embeds: link
// previews and gifs) are ported from the Claude-Discord-MCP-Mobile worker,
// src/index.ts (resolveImageAttachments, resolveEmbedImages,
// fetchImageAsBlock). Two adaptations, both for safety: an embed's Discord
// proxy URL is preferred over the original site's URL, and every fetched
// picture is run through prepareVisionImageBuffer (the same preparation an
// app upload gets) so sizes and formats stay model-safe.
//
// Safety (fresh-eyes review, Dec 3): only Discord's own media hosts are ever
// fetched (an embed's proxy copy, never the linked site), redirects are
// refused, and the reason a picture failed stays in the log: a turn only
// ever says that a picture couldn't be opened, so a guest cannot use the
// house to probe a link. Pictures open in parallel under one deadline, and
// the pictures that ride along (the room's, a tool's) are kept small,
// because a warm session holds every picture it is shown.

import sharp from 'sharp';
import type { NormalizedImage } from '../runtimes/types.js';
import { prepareVisionImageBuffer } from '../vision-image-preprocessor.js';
import { MAX_IMAGES_PER_TURN, MAX_TOTAL_IMAGE_BYTES } from '../visual-blocks.js';
import { saveFile, getFile, type FileMetadata } from '../files.js';
import { getMessage, replaceMessageMetadata } from '../db.js';
import type { Message as StoredMessage } from '@bytelight/shared';
import {
  COMPACT_PICTURE_MAX_BYTES,
  COMPACT_PICTURE_MAX_DIMENSION,
  DEFAULT_READ_PICTURES,
  base64Bytes,
} from '../picture-bounds.js';
import { readFile } from 'node:fs/promises';
import { errMessage } from '../../util/errors.js';

/** Bigger than any photo worth seeing; refuse before downloading. */
export const MAX_DISCORD_PHOTO_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
/** Every picture a turn or a read opens must be in hand by then, together. */
export const PICTURE_DEADLINE_MS = 20_000;
/** data/files refuses anything above this (files.ts MAX_FILE_SIZE). */
const MAX_SAVED_BYTES = 10 * 1024 * 1024;
/** discord_read_messages returns at most this many pictures by default. */
export const MAX_READ_PICTURES = DEFAULT_READ_PICTURES;
/** Room pictures added to a turn, besides the batch's own. */
export const MAX_ROOM_PICTURES = 4;
/** Only pictures posted this close to the turn count as "the moment". */
export const ROOM_PICTURE_WINDOW_MS = 10 * 60 * 1000;

// ─── Shapes ─────────────────────────────────────────────────────────

/** The parts of a discord.js Attachment (or a raw API attachment) this needs. */
export interface DiscordPhotoAttachment {
  url: string;
  id?: string;
  name?: string | null;
  /** discord.js */
  contentType?: string | null;
  /** raw API */
  content_type?: string | null;
  filename?: string | null;
  size?: number;
}

/** A picture found in a Discord message, not yet fetched. */
export interface DiscordPictureRef {
  url: string;
  /** File name for an attachment; 'embed (<type>)' for an embed picture. */
  name: string;
  kind: 'attachment' | 'embed';
  contentType?: string | null;
  size?: number;
  /** Discord attachment id, when it is one (the save cache keys on it). */
  attachmentId?: string;
  /** Embed type (image, gifv, article, video...) and title, when it is one. */
  source?: string;
  title?: string | null;
  /** Who posted it and in which message, for labels. */
  author?: string;
  messageId?: string;
  postedAt?: number;
}

/** The parts of a discord.js Message (or raw API message) the resolvers read. */
export interface PictureMessage {
  id?: string;
  author?: { username?: string; bot?: boolean; id?: string } | null;
  attachments?: unknown;
  embeds?: unknown;
  createdTimestamp?: number;
  createdAt?: Date;
}

/** A discord.js Collection, a Map or a plain array, as a plain array. */
function listOf<T>(x: unknown): T[] {
  if (!x) return [];
  if (Array.isArray(x)) return x as T[];
  const values = (x as { values?: unknown }).values;
  if (typeof values === 'function') {
    try { return [...(values.call(x) as Iterable<T>)]; } catch { return []; }
  }
  return [];
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

// ─── Resolvers (ported from the worker) ─────────────────────────────

/** True when an attachment is a picture we can open. */
export function isPhotoAttachment(a: DiscordPhotoAttachment): boolean {
  const type = a.contentType ?? a.content_type;
  if (type) return type.toLowerCase().startsWith('image/');
  return /\.(png|jpe?g|gif|webp)$/i.test(a.name ?? a.filename ?? '');
}

export interface ImageAttachmentInfo {
  url: string;
  filename: string;
  contentType: string;
  size: number;
  id?: string;
}

/**
 * The image attachments among `attachments` (worker: resolveImageAttachments).
 * Takes discord.js Attachments (a Collection) or raw API attachments.
 */
export function resolveImageAttachments(attachments: unknown): ImageAttachmentInfo[] {
  const out: ImageAttachmentInfo[] = [];
  for (const att of listOf<DiscordPhotoAttachment>(attachments)) {
    if (!att || typeof att.url !== 'string' || !isPhotoAttachment(att)) continue;
    const filename = att.name || att.filename || 'image';
    out.push({
      url: att.url,
      filename,
      contentType: att.contentType || att.content_type || mimeFromName(filename),
      size: typeof att.size === 'number' ? att.size : 0,
      ...(att.id ? { id: String(att.id) } : {}),
    });
  }
  return out;
}

export interface EmbedImageInfo {
  url: string;
  source: string;
  title: string | null;
}

interface EmbedMedia { url?: unknown; proxyURL?: unknown; proxy_url?: unknown }

/** An embed's media, preferring Discord's own proxy over the original site. */
function mediaUrl(media: EmbedMedia | null | undefined): string | undefined {
  if (!media) return undefined;
  return str(media.proxyURL) ?? str(media.proxy_url) ?? str(media.url);
}

/**
 * The pictures inside embeds: link previews, gifs, image embeds (worker:
 * resolveEmbedImages). One per embed, image first, then thumbnail, then
 * video. Takes discord.js Embeds or raw API embeds.
 */
export function resolveEmbedImages(embeds: unknown): EmbedImageInfo[] {
  const out: EmbedImageInfo[] = [];
  for (const raw of listOf<Record<string, unknown>>(embeds)) {
    if (!raw || typeof raw !== 'object') continue;
    // discord.js Embed keeps the API object on .data; getters cover the rest.
    const data = (raw.data && typeof raw.data === 'object' ? raw.data : raw) as Record<string, unknown>;
    const image = (raw.image ?? data.image) as EmbedMedia | undefined;
    const thumbnail = (raw.thumbnail ?? data.thumbnail) as EmbedMedia | undefined;
    const video = (raw.video ?? data.video) as EmbedMedia | undefined;
    const type = str(data.type) ?? str(raw.type);
    const title = str(raw.title) ?? str(data.title) ?? null;
    const imageUrl = mediaUrl(image);
    const thumbUrl = mediaUrl(thumbnail);
    const videoUrl = mediaUrl(video);
    if (imageUrl) out.push({ url: imageUrl, source: type || 'image', title });
    else if (thumbUrl) out.push({ url: thumbUrl, source: type || 'thumbnail', title });
    else if (videoUrl) out.push({ url: videoUrl, source: type || 'video', title });
  }
  return out;
}

function postedAtOf(msg: PictureMessage): number | undefined {
  if (typeof msg.createdTimestamp === 'number') return msg.createdTimestamp;
  if (msg.createdAt instanceof Date) return msg.createdAt.getTime();
  return undefined;
}

/** Every picture in one message, attachments first, then embeds. */
export function picturesOfMessage(msg: PictureMessage): DiscordPictureRef[] {
  const author = str(msg.author?.username);
  const messageId = str(msg.id);
  const postedAt = postedAtOf(msg);
  const common = {
    ...(author ? { author } : {}),
    ...(messageId ? { messageId } : {}),
    ...(postedAt !== undefined ? { postedAt } : {}),
  };
  const fromAttachments: DiscordPictureRef[] = listOf<DiscordPhotoAttachment>(msg.attachments)
    .filter((a) => a && typeof a.url === 'string' && isPhotoAttachment(a))
    .map((a) => ({
      url: a.url,
      name: a.name || a.filename || 'photo',
      kind: 'attachment' as const,
      contentType: a.contentType ?? a.content_type ?? null,
      ...(typeof a.size === 'number' ? { size: a.size } : {}),
      ...(a.id ? { attachmentId: String(a.id) } : {}),
      ...common,
    }));
  const fromEmbeds: DiscordPictureRef[] = resolveEmbedImages(msg.embeds).map((e) => ({
    url: e.url,
    name: `embed (${e.source})`,
    kind: 'embed' as const,
    source: e.source,
    title: e.title,
    ...common,
  }));
  return [...fromAttachments, ...fromEmbeds];
}

/** The label a picture travels under: "author: filename" (the worker's 📎 line). */
export function pictureLabel(ref: DiscordPictureRef): string {
  const what = ref.kind === 'embed' && ref.title ? `${ref.name} "${ref.title}"` : ref.name;
  return ref.author ? `${ref.author}: ${what}` : what;
}

// ─── Fetching ───────────────────────────────────────────────────────

function mimeFromName(name: string): string {
  const m = name.toLowerCase().match(/\.(png|jpe?g|gif|webp)$/);
  if (!m) return 'image/png';
  return m[1] === 'jpg' || m[1] === 'jpeg' ? 'image/jpeg' : `image/${m[1]}`;
}

/**
 * Discord's own media hosts: where attachments live (cdn.discordapp.com,
 * media.discordapp.net) and where Discord keeps its proxy copy of a link
 * preview's picture (images-ext-N.discordapp.net). Nothing else is fetched:
 * an embed without a Discord copy stays words.
 */
export function isDiscordMediaUrl(url: string): boolean {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  const host = parsed.hostname.toLowerCase();
  return host === 'cdn.discordapp.com'
    || host === 'media.discordapp.net'
    || /^images-ext-\d+\.discordapp\.net$/.test(host);
}

/** What a turn is told when a picture fails. The real reason goes to the log only. */
export function pictureFailedNote(name: string): string {
  return `[Vision warning: a picture (${name}) couldn't be opened, so it cannot be seen.]`;
}

/**
 * Fetch one picture's bytes from Discord. Throws with a reason for the log
 * on any failure (never shown to a turn).
 */
export async function fetchDiscordPicture(
  ref: Pick<DiscordPictureRef, 'url' | 'size' | 'kind'>,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ bytes: Buffer; mimeType: string | null }> {
  if (typeof ref.size === 'number' && ref.size > MAX_DISCORD_PHOTO_BYTES) throw new Error('too large');
  if (!isDiscordMediaUrl(ref.url)) throw new Error('not a Discord media link');
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const res = await fetchImpl(ref.url, {
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    redirect: 'error',
    headers: { Accept: 'image/gif,image/*' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type');
  if (type && !/^image\//i.test(type) && !/octet-stream/i.test(type)) {
    throw new Error(`not a picture (${type.split(';')[0]})`);
  }
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_DISCORD_PHOTO_BYTES) throw new Error('too large');
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_DISCORD_PHOTO_BYTES) throw new Error('too large');
  return { bytes, mimeType: type ? type.split(';')[0].trim() : null };
}

/**
 * A fetch that downloads each address once: the save and the turn both want
 * the same photo at the same moment, so the second asks get a copy of the
 * first answer. Scoped to one batch (made per batch, dropped after).
 */
export function sharedPictureFetch(fetchImpl: typeof fetch = fetch): typeof fetch {
  const pending = new Map<string, Promise<Response>>();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const key = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let p = pending.get(key);
    if (!p) {
      p = fetchImpl(input, init);
      pending.set(key, p);
      p.catch(() => pending.delete(key));
    }
    return (await p).clone();
  }) as typeof fetch;
}

// ─── The save cache: a picture saved on arrival is read off disk after ─

const SAVED_CACHE_MAX = 500;
const savedByAttachment = new Map<string, string>();

/** Remember which house file holds a Discord attachment (bounded, oldest out). */
export function rememberSavedPicture(attachmentId: string, fileId: string): void {
  savedByAttachment.delete(attachmentId);
  savedByAttachment.set(attachmentId, fileId);
  while (savedByAttachment.size > SAVED_CACHE_MAX) {
    const oldest = savedByAttachment.keys().next().value;
    if (oldest === undefined) break;
    savedByAttachment.delete(oldest);
  }
}

/** The house file already holding this attachment, if it was saved. */
export function savedFileFor(attachmentId: string | undefined): string | undefined {
  return attachmentId ? savedByAttachment.get(attachmentId) : undefined;
}

async function bytesFor(ref: DiscordPictureRef, fetchImpl: typeof fetch, signal: AbortSignal): Promise<Buffer> {
  const fileId = savedFileFor(ref.attachmentId);
  if (fileId) {
    const path = getFile(fileId)?.path;
    if (path) {
      try { return await readFile(path); } catch { /* fall through to Discord */ }
    }
  }
  return (await fetchDiscordPicture(ref, fetchImpl, signal)).bytes;
}

// ─── Opening pictures for a model ───────────────────────────────────

export interface DiscordPictureOptions {
  fetchImpl?: typeof fetch;
  /** How many may come back (default: the per-turn image cap). */
  max?: number;
  /** Prepare to the ride-along size: COMPACT_PICTURE_MAX_BYTES, COMPACT_PICTURE_MAX_DIMENSION. */
  compact?: boolean;
  /** Everything must be in hand by then (default PICTURE_DEADLINE_MS). */
  deadlineMs?: number;
  /** Where the real reason a picture failed goes (default console.warn). */
  log?: (line: string) => void;
}

export interface OpenedDiscordPicture {
  ref: DiscordPictureRef;
  image: NormalizedImage;
}

export interface DiscordPictureResult {
  images: NormalizedImage[];
  /** Which ref each image came from, in the same order. */
  opened: OpenedDiscordPicture[];
  /** Plain notes for the turn: what could not be seen. Never a raw reason. */
  notes: string[];
}

type OpenOutcome =
  | { kind: 'opened'; image: NormalizedImage; contextNote?: string }
  | { kind: 'failed'; note: string }
  | { kind: 'late' };

/**
 * Fetch and prepare pictures, all at once, up to `max`, under one deadline.
 * A picture that cannot be fetched or prepared is skipped with a neutral
 * note; one still out at the deadline is counted as late. Never throws, and
 * the order of `opened` is the order of `refs`.
 */
export async function discordPictureImages(
  refs: readonly DiscordPictureRef[],
  opts: DiscordPictureOptions = {},
): Promise<DiscordPictureResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const max = Math.max(0, opts.max ?? MAX_IMAGES_PER_TURN);
  const log = opts.log ?? ((line: string) => console.warn(line));
  const maxBytes = opts.compact ? COMPACT_PICTURE_MAX_BYTES : undefined;
  const maxDimension = opts.compact ? COMPACT_PICTURE_MAX_DIMENSION : undefined;
  const chosen = refs.slice(0, max);
  const notes: string[] = [];
  const opened: OpenedDiscordPicture[] = [];

  if (chosen.length > 0) {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), Math.max(0, opts.deadlineMs ?? PICTURE_DEADLINE_MS));
    const late = new Promise<OpenOutcome>((resolve) => {
      deadline.signal.addEventListener('abort', () => resolve({ kind: 'late' }), { once: true });
    });

    const openOne = async (ref: DiscordPictureRef): Promise<OpenOutcome> => {
      const name = ref.kind === 'embed' ? pictureLabel(ref) : ref.name || 'photo';
      try {
        if (typeof ref.size === 'number' && ref.size > MAX_DISCORD_PHOTO_BYTES) throw new Error('too large');
        const bytes = await bytesFor(ref, fetchImpl, deadline.signal);
        const prepared = await prepareVisionImageBuffer(bytes, ref.name || 'photo', maxBytes, { maxDimension });
        if (!prepared.image) throw new Error(prepared.warning ?? 'could not be prepared');
        return { kind: 'opened', image: prepared.image, ...(prepared.contextNote ? { contextNote: prepared.contextNote } : {}) };
      } catch (error) {
        if (deadline.signal.aborted) return { kind: 'late' };
        log(`[Discord] A picture (${name}) could not be opened: ${errMessage(error)}`);
        return { kind: 'failed', note: pictureFailedNote(name) };
      }
    };

    let outcomes: OpenOutcome[];
    try {
      outcomes = await Promise.all(chosen.map((ref) => Promise.race([openOne(ref), late])));
    } finally {
      clearTimeout(timer);
      deadline.abort(); // stop anything still downloading
    }

    let lateCount = 0;
    outcomes.forEach((outcome, i) => {
      if (outcome.kind === 'opened') {
        opened.push({ ref: chosen[i], image: outcome.image });
        if (outcome.contextNote) notes.push(outcome.contextNote);
      } else if (outcome.kind === 'failed') {
        notes.push(outcome.note);
      } else {
        lateCount += 1;
      }
    });
    if (lateCount > 0) {
      notes.push(`[Vision warning: ${lateCount} picture${lateCount === 1 ? '' : 's'} couldn't be opened in time, so ${lateCount === 1 ? 'it' : 'they'} cannot be seen.]`);
    }
  }

  const over = refs.length - chosen.length;
  if (over > 0) notes.push(`[Vision warning: ${over} more picture${over === 1 ? '' : 's'} exceeded the limit and cannot be seen.]`);
  return { images: opened.map((o) => o.image), opened, notes };
}

/** What the turn door has always called: the photos among a batch's attachments. */
export interface DiscordPhotoResult {
  images: NormalizedImage[];
  notes: string[];
}

export async function discordPhotoImages(
  attachments: readonly DiscordPhotoAttachment[],
  fetchImpl: typeof fetch = fetch,
): Promise<DiscordPhotoResult> {
  const refs = picturesOfMessage({ attachments: [...attachments] });
  const { images, notes } = await discordPictureImages(refs, { fetchImpl });
  return { images, notes };
}

// ─── Room talk: the pictures around a turn ──────────────────────────

/**
 * Pictures from the room's recent messages that are not the turn's own:
 * posted within `windowMs` before (or any time after) `anchorMs`, and after
 * `sinceMs` when given (our last reply in the room: what came before it was
 * already in front of us), not by us. Newest kept first when there are more
 * than `max`; returned oldest first so they read in the order posted.
 */
export function roomPictureRefs(
  history: readonly PictureMessage[],
  opts: { excludeMessageIds: ReadonlySet<string>; selfId?: string; anchorMs: number; max?: number; windowMs?: number; sinceMs?: number },
): DiscordPictureRef[] {
  const max = Math.max(0, opts.max ?? MAX_ROOM_PICTURES);
  if (max === 0) return [];
  const windowMs = opts.windowMs ?? ROOM_PICTURE_WINDOW_MS;
  const from = Math.max(opts.anchorMs - windowMs, opts.sinceMs !== undefined ? opts.sinceMs + 1 : -Infinity);
  const refs: DiscordPictureRef[] = [];
  for (const msg of history) {
    if (msg.id && opts.excludeMessageIds.has(msg.id)) continue;
    if (opts.selfId && msg.author?.id === opts.selfId) continue;
    const at = postedAtOf(msg);
    if (at !== undefined && at < from) continue;
    refs.push(...picturesOfMessage(msg));
  }
  refs.sort((a, b) => (a.postedAt ?? 0) - (b.postedAt ?? 0));
  return refs.slice(Math.max(0, refs.length - max));
}

/** History labels for one message's pictures and files: [photo: x], [file: y], [gif]. */
export function attachmentLabels(msg: PictureMessage): string[] {
  const labels: string[] = [];
  for (const a of listOf<DiscordPhotoAttachment>(msg.attachments)) {
    if (!a || typeof a !== 'object') continue;
    const name = a.name || a.filename || 'file';
    labels.push(isPhotoAttachment(a) ? `[photo: ${name}]` : `[file: ${name}]`);
  }
  for (const e of resolveEmbedImages(msg.embeds)) {
    if (e.source === 'gifv') labels.push(e.title ? `[gif: ${e.title}]` : '[gif]');
    else if (e.source === 'image') labels.push('[picture]');
    else labels.push(e.title ? `[link preview: ${e.title}]` : '[link preview]');
  }
  return labels;
}

// ─── A turn's pictures: the batch's own, then the room's ────────────

export interface TurnPictureInput {
  /** The batch that opens the turn. */
  messages: readonly PictureMessage[];
  /** The room's recent messages (oldest first), when fetched. */
  history?: readonly PictureMessage[];
  /** Our own bot's id: our pictures are never handed back to us. */
  selfId?: string;
  /** When the batch's last message was posted. */
  anchorMs: number;
  /** When we last spoke in this room, if we have. */
  lastSpokeAtMs?: number;
  /**
   * Pictures kept free for the stickers and custom emoji in the batch's
   * text, which become pictures at the agent's front door from what is left
   * of the per-turn cap. Room pictures never take their places.
   */
  reserved?: number;
  fetchImpl?: typeof fetch;
  deadlineMs?: number;
  log?: (line: string) => void;
}

export interface TurnPictureSet {
  images: NormalizedImage[];
  /** Lines for the turn text: what was sent, what could not be. */
  lines: string[];
}

/**
 * Everything a Discord turn is shown: the batch's own pictures first (full
 * size, as an app upload would be), then pictures others posted in the room
 * since our last reply and within the window (small: they ride along),
 * within the per-turn count less `reserved`, and within the per-turn bytes.
 * Both open at the same time. The lines count only what is actually sent.
 */
export async function collectTurnPictures(input: TurnPictureInput): Promise<TurnPictureSet> {
  const ownRefs = input.messages.flatMap((m) => picturesOfMessage(m));
  const reserved = Math.max(0, input.reserved ?? 0);
  const ownMax = MAX_IMAGES_PER_TURN;
  const roomBudget = Math.max(0, Math.min(MAX_ROOM_PICTURES, MAX_IMAGES_PER_TURN - Math.min(ownRefs.length, ownMax) - reserved));
  const roomRefs = input.history && roomBudget > 0
    ? roomPictureRefs(input.history, {
        excludeMessageIds: new Set(input.messages.map((m) => m.id).filter((id): id is string => typeof id === 'string')),
        selfId: input.selfId,
        anchorMs: input.anchorMs,
        sinceMs: input.lastSpokeAtMs,
        max: roomBudget,
      })
    : [];

  const common = { fetchImpl: input.fetchImpl, deadlineMs: input.deadlineMs, log: input.log };
  const [own, room] = await Promise.all([
    ownRefs.length > 0 ? discordPictureImages(ownRefs, { ...common, max: ownMax }) : Promise.resolve<DiscordPictureResult>({ images: [], opened: [], notes: [] }),
    roomRefs.length > 0 ? discordPictureImages(roomRefs, { ...common, max: roomBudget, compact: true }) : Promise.resolve<DiscordPictureResult>({ images: [], opened: [], notes: [] }),
  ]);

  // The agent drops whatever is past the per-turn bytes; drop it here
  // instead, so the lines never promise a picture that does not arrive.
  let bytes = 0;
  let overBytes = 0;
  const fits = (o: OpenedDiscordPicture): boolean => {
    const size = base64Bytes(o.image.base64);
    if (bytes + size > MAX_TOTAL_IMAGE_BYTES) { overBytes += 1; return false; }
    bytes += size;
    return true;
  };
  const ownKept = own.opened.filter(fits);
  const roomKept = room.opened.filter(fits);

  const lines: string[] = [];
  if (ownKept.length > 0) {
    lines.push(`[${ownKept.length} picture${ownKept.length === 1 ? '' : 's'} from Discord sent to you as pictures with this message.]`);
  }
  lines.push(...own.notes);
  if (roomKept.length > 0) {
    const labels = roomKept.map((o, i) => `${ownKept.length + i + 1}. ${pictureLabel(o.ref)}`).join('; ');
    lines.push(`[${roomKept.length} picture${roomKept.length === 1 ? '' : 's'} from the room's recent messages (the channel history) also sent to you as pictures, after any above: ${labels}.]`);
  }
  lines.push(...room.notes);
  if (overBytes > 0) {
    lines.push(`[Vision warning: ${overBytes} more picture${overBytes === 1 ? '' : 's'} would not fit in this turn and cannot be seen.]`);
  }
  return { images: [...ownKept, ...roomKept].map((o) => o.image), lines };
}

// ─── App storage: save on arrival ───────────────────────────────────

/** One saved photo, in the shape the phone already draws (metadata.attachments). */
export interface SavedDiscordPhoto {
  fileId: string;
  filename: string;
  mimeType: string;
  size: number;
  url: string;
  contentType: 'image';
  discordMessageId?: string;
  discordAttachmentId?: string;
}

export interface SaveDeps {
  fetchImpl?: typeof fetch;
  save?: (buffer: Buffer, filename: string, mimeType: string) => FileMetadata;
  log?: (line: string) => void;
}

const RASTER_MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

/**
 * What the bytes really are, read by sharp, not by the name or the header
 * Discord sent: a PNG, JPEG, GIF or WebP with real dimensions, or a throw.
 * An SVG, a page or anything else never reaches the disk.
 */
export async function rasterMimeOf(bytes: Buffer): Promise<string> {
  const meta = await sharp(bytes, { limitInputPixels: 40_000_000, pages: 1 }).metadata();
  const mime = meta.format ? RASTER_MIME[meta.format] : undefined;
  if (!mime) throw new Error(`not a raster picture (${meta.format ?? 'unknown'})`);
  if (!meta.width || !meta.height) throw new Error('no dimensions');
  return mime;
}

async function saveOne(ref: DiscordPictureRef, fetchImpl: typeof fetch, save: NonNullable<SaveDeps['save']>): Promise<SavedDiscordPhoto> {
  const { bytes } = await fetchDiscordPicture(ref, fetchImpl);
  const mime = await rasterMimeOf(bytes);
  let meta: FileMetadata | null = null;
  if (bytes.length <= MAX_SAVED_BYTES) {
    try { meta = save(bytes, ref.name, mime); } catch { meta = null; }
  }
  if (!meta) {
    const prepared = await prepareVisionImageBuffer(bytes, ref.name, MAX_SAVED_BYTES - 1024);
    if (!prepared.image) throw new Error(prepared.warning ?? 'could not be prepared');
    const ext = prepared.image.mimeType.split('/')[1] === 'jpeg' ? 'jpg' : prepared.image.mimeType.split('/')[1];
    const name = ref.name.replace(/\.[A-Za-z0-9]+$/, '') + `.${ext}`;
    meta = save(Buffer.from(prepared.image.base64, 'base64'), name, prepared.image.mimeType);
  }
  if (ref.attachmentId) rememberSavedPicture(ref.attachmentId, meta.fileId);
  return {
    fileId: meta.fileId,
    filename: ref.name,
    mimeType: meta.mimeType,
    size: meta.size,
    url: meta.url,
    contentType: 'image',
    ...(ref.messageId ? { discordMessageId: ref.messageId } : {}),
    ...(ref.attachmentId ? { discordAttachmentId: ref.attachmentId } : {}),
  };
}

/**
 * Save every image attachment in `messages` into the house's file store, all
 * at once, so the app keeps the photo after Discord's link expires. The
 * bytes are checked to be a real raster picture first. The original is kept
 * when the store takes it; one too big or refused is kept as its prepared
 * copy. A photo that cannot be fetched or saved is logged and skipped.
 * Embeds keep their link in the text and are not saved.
 */
export async function saveDiscordPhotos(
  messages: readonly PictureMessage[],
  deps: SaveDeps = {},
): Promise<SavedDiscordPhoto[]> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const save = deps.save ?? saveFile;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const refs = messages.flatMap((m) => picturesOfMessage(m)).filter((r) => r.kind === 'attachment');
  const results = await Promise.all(refs.map(async (ref) => {
    try {
      return await saveOne(ref, fetchImpl, save);
    } catch (error) {
      log(`[Discord] Could not save ${ref.name} from Discord: ${errMessage(error)}`);
      return null;
    }
  }));
  return results.filter((r): r is SavedDiscordPhoto => r !== null);
}

export interface StoreDeps extends SaveDeps {
  getMessage?: (id: string) => StoredMessage | null;
  replaceMetadata?: (id: string, metadata: Record<string, unknown>) => void;
  /** Tell the app the stored row changed (the gateway re-broadcasts it as a 'message'). */
  broadcast?: (message: StoredMessage) => void;
}

/**
 * After a Discord message is stored and shown, save its photos and add them
 * to the stored row's attachments, then hand the updated row to `broadcast`
 * so the bubble fills in. The message never waits on a download. Never
 * throws; returns what was saved.
 */
export async function attachDiscordPhotos(
  messageId: string,
  messages: readonly PictureMessage[],
  deps: StoreDeps = {},
): Promise<SavedDiscordPhoto[]> {
  const log = deps.log ?? ((line: string) => console.warn(line));
  try {
    const saved = await saveDiscordPhotos(messages, deps);
    if (saved.length === 0) return saved;
    const row = (deps.getMessage ?? getMessage)(messageId);
    if (!row) return saved;
    const current = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, unknown>;
    const existing = Array.isArray(current.attachments) ? current.attachments as unknown[] : [];
    const metadata = { ...current, attachments: [...existing, ...saved] };
    (deps.replaceMetadata ?? ((id, m) => replaceMessageMetadata(id, JSON.stringify(m))))(messageId, metadata);
    deps.broadcast?.({ ...row, metadata } as StoredMessage);
    return saved;
  } catch (error) {
    log(`[Discord] Could not attach the photos to the stored message: ${errMessage(error)}`);
    return [];
  }
}

// ─── discord_read_messages: pictures as tool images ─────────────────

/** A picture handed back by a tool, MCP-style. */
export interface ToolPicture {
  label: string;
  data: string;
  mimeType: string;
}

/**
 * The pictures in what was read (newest first, as read), as tool images: up
 * to `max` (default MAX_READ_PICTURES), each ride-along size, all fetched
 * together under one deadline. Text never waits past it.
 */
export async function readPictures(
  messages: readonly PictureMessage[],
  opts: { fetchImpl?: typeof fetch; max?: number; deadlineMs?: number; log?: (line: string) => void } | typeof fetch = {},
): Promise<{ pictures: ToolPicture[]; notes: string[] }> {
  const o = typeof opts === 'function' ? { fetchImpl: opts } : opts;
  const refs = messages.flatMap((m) => picturesOfMessage(m));
  const { opened, notes } = await discordPictureImages(refs, {
    fetchImpl: o.fetchImpl,
    max: o.max ?? MAX_READ_PICTURES,
    compact: true,
    deadlineMs: o.deadlineMs,
    log: o.log,
  });
  return {
    pictures: opened.map(({ ref, image }) => ({ label: pictureLabel(ref), data: image.base64, mimeType: image.mimeType })),
    notes,
  };
}
