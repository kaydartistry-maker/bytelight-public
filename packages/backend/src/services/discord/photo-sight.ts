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

import type { NormalizedImage } from '../runtimes/types.js';
import { prepareVisionImageBuffer } from '../vision-image-preprocessor.js';
import { MAX_IMAGES_PER_TURN } from '../visual-blocks.js';
import { saveFile, getFile, type FileMetadata } from '../files.js';
import { readFile } from 'node:fs/promises';
import { errMessage } from '../../util/errors.js';

/** Bigger than any photo worth seeing; refuse before downloading. */
export const MAX_DISCORD_PHOTO_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
/** data/files refuses anything above this (files.ts MAX_FILE_SIZE). */
const MAX_SAVED_BYTES = 10 * 1024 * 1024;
/** discord_read_messages returns at most this many pictures (the worker's cap). */
export const MAX_READ_PICTURES = 10;
/** Each read picture is kept small: ten of them ride one tool result. */
export const READ_PICTURE_MAX_BYTES = 1024 * 1024;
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
 * An embed's picture can point anywhere a link preview came from. Only
 * https, and never this machine or a private address.
 */
export function isFetchableUrl(url: string): boolean {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false; // IPv4 literal
  if (host.includes(':')) return false; // IPv6 literal
  return true;
}

/** Fetch one picture's bytes. Throws with a plain reason on any failure. */
export async function fetchDiscordPicture(
  ref: Pick<DiscordPictureRef, 'url' | 'size' | 'kind'>,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bytes: Buffer; mimeType: string | null }> {
  if (typeof ref.size === 'number' && ref.size > MAX_DISCORD_PHOTO_BYTES) throw new Error('too large');
  if (ref.kind === 'embed' && !isFetchableUrl(ref.url)) throw new Error('not a public https picture');
  const res = await fetchImpl(ref.url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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

async function bytesFor(ref: DiscordPictureRef, fetchImpl: typeof fetch): Promise<Buffer> {
  const fileId = savedFileFor(ref.attachmentId);
  if (fileId) {
    const path = getFile(fileId)?.path;
    if (path) {
      try { return await readFile(path); } catch { /* fall through to Discord */ }
    }
  }
  return (await fetchDiscordPicture(ref, fetchImpl)).bytes;
}

// ─── Opening pictures for a model ───────────────────────────────────

export interface DiscordPictureOptions {
  fetchImpl?: typeof fetch;
  /** How many may come back (default: the per-turn image cap). */
  max?: number;
  /** Size each picture is prepared down to (default: the model limit). */
  maxBytes?: number;
}

export interface OpenedDiscordPicture {
  ref: DiscordPictureRef;
  image: NormalizedImage;
}

export interface DiscordPictureResult {
  images: NormalizedImage[];
  /** Which ref each image came from, in the same order. */
  opened: OpenedDiscordPicture[];
  /** Plain notes for the turn: what was skipped and why. */
  notes: string[];
}

/**
 * Fetch and prepare pictures, in order, up to `max`. A picture that cannot
 * be fetched or prepared is skipped with a note; it never fails the caller.
 */
export async function discordPictureImages(
  refs: readonly DiscordPictureRef[],
  opts: DiscordPictureOptions = {},
): Promise<DiscordPictureResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const max = Math.max(0, opts.max ?? MAX_IMAGES_PER_TURN);
  const opened: OpenedDiscordPicture[] = [];
  const notes: string[] = [];

  for (const ref of refs.slice(0, max)) {
    const name = ref.kind === 'embed' ? pictureLabel(ref) : ref.name || 'photo';
    if (typeof ref.size === 'number' && ref.size > MAX_DISCORD_PHOTO_BYTES) {
      notes.push(`[Vision warning: ${name} is too large to open, so it cannot be seen.]`);
      continue;
    }
    try {
      const bytes = await bytesFor(ref, fetchImpl);
      const prepared = await prepareVisionImageBuffer(bytes, ref.name || 'photo', opts.maxBytes);
      if (prepared.image) opened.push({ ref, image: prepared.image });
      if (prepared.warning) notes.push(prepared.warning);
      if (prepared.contextNote) notes.push(prepared.contextNote);
    } catch (error) {
      notes.push(`[Vision warning: ${name} could not be fetched from Discord (${errMessage(error)}), so it cannot be seen.]`);
    }
  }

  const over = refs.length - Math.min(refs.length, max);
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
 * posted within ROOM_PICTURE_WINDOW_MS before (or any time after) `anchorMs`,
 * not by us, newest kept first when there are more than `max`, returned
 * oldest first so they read in the order they were posted.
 */
export function roomPictureRefs(
  history: readonly PictureMessage[],
  opts: { excludeMessageIds: ReadonlySet<string>; selfId?: string; anchorMs: number; max?: number; windowMs?: number },
): DiscordPictureRef[] {
  const max = opts.max ?? MAX_ROOM_PICTURES;
  const windowMs = opts.windowMs ?? ROOM_PICTURE_WINDOW_MS;
  const refs: DiscordPictureRef[] = [];
  for (const msg of history) {
    if (msg.id && opts.excludeMessageIds.has(msg.id)) continue;
    if (opts.selfId && msg.author?.id === opts.selfId) continue;
    const at = postedAtOf(msg);
    if (at !== undefined && at < opts.anchorMs - windowMs) continue;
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

const SAVE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/**
 * Save every image attachment in `messages` into the house's file store, so
 * the app keeps the photo after Discord's link expires. The original is kept
 * when the store takes it; a picture too big or in a format the store
 * refuses is kept as its prepared copy instead. A photo that cannot be
 * fetched or saved is logged and skipped: storing the message never waits
 * on it failing.
 */
export async function saveDiscordPhotos(
  messages: readonly PictureMessage[],
  deps: SaveDeps = {},
): Promise<SavedDiscordPhoto[]> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const save = deps.save ?? saveFile;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const saved: SavedDiscordPhoto[] = [];

  for (const msg of messages) {
    for (const ref of picturesOfMessage(msg)) {
      if (ref.kind !== 'attachment') continue; // embeds keep their link in the text
      try {
        const { bytes, mimeType } = await fetchDiscordPicture(ref, fetchImpl);
        const declared = (mimeType && SAVE_TYPES.has(mimeType) ? mimeType : null)
          ?? (ref.contentType && SAVE_TYPES.has(ref.contentType) ? ref.contentType : null)
          ?? mimeFromName(ref.name);
        let meta: FileMetadata | null = null;
        if (bytes.length <= MAX_SAVED_BYTES) {
          try { meta = save(bytes, ref.name, declared); } catch { meta = null; }
        }
        if (!meta) {
          const prepared = await prepareVisionImageBuffer(bytes, ref.name, MAX_SAVED_BYTES - 1024);
          if (!prepared.image) throw new Error(prepared.warning ?? 'could not be prepared');
          const ext = prepared.image.mimeType.split('/')[1] === 'jpeg' ? 'jpg' : prepared.image.mimeType.split('/')[1];
          const name = ref.name.replace(/\.[A-Za-z0-9]+$/, '') + `.${ext}`;
          meta = save(Buffer.from(prepared.image.base64, 'base64'), name, prepared.image.mimeType);
        }
        if (ref.attachmentId) rememberSavedPicture(ref.attachmentId, meta.fileId);
        saved.push({
          fileId: meta.fileId,
          filename: ref.name,
          mimeType: meta.mimeType,
          size: meta.size,
          url: meta.url,
          contentType: 'image',
          ...(ref.messageId ? { discordMessageId: ref.messageId } : {}),
          ...(ref.attachmentId ? { discordAttachmentId: ref.attachmentId } : {}),
        });
      } catch (error) {
        log(`[Discord] Could not save ${ref.name} from Discord: ${errMessage(error)}`);
      }
    }
  }
  return saved;
}

// ─── discord_read_messages: pictures as tool images ─────────────────

/** A picture handed back by a tool, MCP-style. */
export interface ToolPicture {
  label: string;
  data: string;
  mimeType: string;
}

/**
 * The pictures in what was read (newest first, as read), as tool images:
 * up to MAX_READ_PICTURES, each prepared down to READ_PICTURE_MAX_BYTES.
 */
export async function readPictures(
  messages: readonly PictureMessage[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ pictures: ToolPicture[]; notes: string[] }> {
  const refs = messages.flatMap((m) => picturesOfMessage(m));
  const { opened, notes } = await discordPictureImages(refs, {
    fetchImpl,
    max: MAX_READ_PICTURES,
    maxBytes: READ_PICTURE_MAX_BYTES,
  });
  return {
    pictures: opened.map(({ ref, image }) => ({ label: pictureLabel(ref), data: image.base64, mimeType: image.mimeType })),
    notes,
  };
}
