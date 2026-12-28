// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// history-readers.ts — reading a chat export, one conversation at a time.
//
// An export can be gigabytes, so it is never read whole. In a zip, the table
// of contents at its end says where each file starts, so only the files that
// hold conversations are read (a ChatGPT export is mostly pictures, and those
// are never touched); a zip whose table can't be found is inflated as a
// stream instead. The conversations JSON is split into its top-level elements
// as the bytes arrive, and each conversation is handed on and let go before
// the next is read.
//
// One reader per app. Each turns that app's conversation into the messages
// the person actually kept, in order: Claude, ChatGPT, Gemini (Google
// Takeout activity), Grok, Copilot (Microsoft's activity CSV) and Letta agent
// files today. An export from anywhere else is named and refused, never
// guessed at.

import { closeSync, createReadStream, fstatSync, openSync, readSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Inflate, Unzip, UnzipInflate } from 'fflate';
import type { PassageIn } from './history-passages.js';

// ── Splitting a JSON array as it streams ─────────────────────────────────────

/**
 * Feed text in pieces; get back each complete top-level element of the array
 * as its own string. Holds only the element being read.
 */
export class JsonArraySplitter {
  private started = false;
  private ended = false;
  private depth = 0;
  private inString = false;
  private escaped = false;
  private parts: string[] = [];
  private partStart = -1;

  push(text: string): string[] {
    const out: string[] = [];
    let i = 0;
    if (!this.started) {
      const open = text.indexOf('[');
      if (open < 0) {
        if (text.trim()) throw new Error('not a JSON array');
        return out;
      }
      if (text.slice(0, open).trim()) throw new Error('not a JSON array');
      this.started = true;
      i = open + 1;
    }
    if (this.depth > 0) this.partStart = i;
    for (; i < text.length && !this.ended; i++) {
      const ch = text[i];
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === '\\') this.escaped = true;
        else if (ch === '"') this.inString = false;
        continue;
      }
      if (this.depth === 0) {
        if (ch === '{' || ch === '[') { this.depth = 1; this.partStart = i; this.parts = []; }
        else if (ch === ']') this.ended = true;
        else if (ch === '"') throw new Error('expected objects in the array');
        continue;
      }
      if (ch === '"') this.inString = true;
      else if (ch === '{' || ch === '[') this.depth++;
      else if (ch === '}' || ch === ']') {
        this.depth--;
        if (this.depth === 0) {
          this.parts.push(text.slice(this.partStart, i + 1));
          out.push(this.parts.join(''));
          this.parts = [];
          this.partStart = -1;
        }
      }
    }
    if (this.depth > 0 && this.partStart >= 0) this.parts.push(text.slice(this.partStart));
    return out;
  }

  /** True once the closing bracket was seen. */
  get done(): boolean { return this.ended; }
}

/**
 * The files in an export zip that hold conversations: conversations.json, or
 * the numbered parts a large export is split into (conversations-000.json, …),
 * in a Google Takeout the Gemini Apps activity (MyActivity.json), in xAI's
 * export prod-grok-backend.json, and in Microsoft's the Copilot activity CSV.
 */
const EXPORT_ENTRY = /(^|\/)conversations(-\d+)?\.json$|(^|\/)Gemini Apps\/MyActivity\.json$|(^|\/)prod-grok-backend\.json$|(^|\/)[^/]*activity[^/]*\.csv$/i;
/** Entries that are one JSON object, or a CSV, and so are read whole rather than streamed. */
const WHOLE_ENTRY = /(^|\/)prod-grok-backend\.json$|\.csv$/i;
/** A file read whole rather than streamed (a Letta agent file, Grok's export, a Copilot CSV). */
const MAX_WHOLE_BYTES = 300 * 1024 * 1024;
const TOO_LARGE = 'That file is too large to read in one piece.';

const TRUNCATED = 'That export ends partway through. It may not have finished downloading.';
const NO_CHATS_IN_ZIP = 'There are no chats in that zip that this house knows how to find. Pick the export zip as it was emailed, or the conversations file inside it.';

/** The first bytes of a file (to tell a zip from JSON). */
function readHead(path: string): Buffer {
  const fd = openSync(path, 'r');
  try { return readAt(fd, 0, 4); } finally { closeSync(fd); }
}

/** One JSON array arriving in pieces, decoded and split as it comes. */
function arrayReader(onElement: (raw: unknown) => void) {
  const splitter = new JsonArraySplitter();
  const decoder = new TextDecoder('utf-8');
  return {
    feed(bytes: Uint8Array, final: boolean) {
      const text = decoder.decode(bytes, { stream: !final });
      for (const el of splitter.push(text)) onElement(JSON.parse(el));
      if (final && !splitter.done) throw new Error(TRUNCATED);
    },
  };
}

const firstChar = (b: Buffer) => b.toString('utf-8', 0, Math.min(b.length, 64)).replace(/^\uFEFF/, '').trimStart()[0];

const NOT_AN_EXPORT = 'That file is not a chat export this house can read.';

/**
 * A file that is one object: a Letta agent file holds its agents in `agents`;
 * Grok's export holds its chats in `conversations`.
 */
function emitObject(obj: unknown, onElement: (raw: unknown) => void): void {
  const o = (obj ?? {}) as { agents?: unknown; conversations?: unknown };
  if (Array.isArray(o.agents)) { for (const a of o.agents) onElement({ ...(a as object), __letta: true }); return; }
  if (Array.isArray(o.conversations)) { for (const c of o.conversations) onElement(c); return; }
  throw new Error(NOT_AN_EXPORT);
}

/** Split CSV text into rows of fields (quoted fields may hold commas, quotes and line breaks). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * A Copilot activity CSV (Conversation, Time, Author, Message): each row is
 * handed on as one element, numbered in the order the file lists them.
 */
function emitCsv(text: string, onElement: (raw: unknown) => void): void {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const [ci, ti, ai, mi] = ['conversation', 'time', 'author', 'message'].map((n) => head.indexOf(n));
  if ([ci, ti, ai, mi].some((i) => i < 0)) throw new Error(NOT_AN_EXPORT);
  rows.forEach((r, order) => onElement({ __copilot: true, order, conversation: r[ci] ?? '', time: r[ti] ?? '', author: r[ai] ?? '', message: r[mi] ?? '' }));
}

/** One file gathered whole, then read as an object or a CSV. */
function wholeReader(csv: boolean, onElement: (raw: unknown) => void) {
  const parts: Buffer[] = [];
  let bytes = 0;
  return {
    feed(chunk: Uint8Array, final: boolean) {
      bytes += chunk.length;
      if (bytes > MAX_WHOLE_BYTES) throw new Error(TOO_LARGE);
      parts.push(Buffer.from(chunk));
      if (!final) return;
      const text = Buffer.concat(parts).toString('utf-8');
      parts.length = 0;
      if (csv) emitCsv(text, onElement);
      else emitObject(JSON.parse(text.replace(/^\uFEFF/, '')), onElement);
    },
  };
}

// ── A zip's table of contents ────────────────────────────────────────────────

/** One file in a zip, as its table of contents lists it. */
export interface ZipEntry {
  name: string;
  /** 0 stored, 8 deflated. */
  method: number;
  flags: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = readSync(fd, buf, got, length - got, position + got);
    if (n === 0) break;
    got += n;
  }
  return got === length ? buf : buf.subarray(0, got);
}

const u64 = (b: Buffer, at: number) => Number(b.readBigUInt64LE(at));
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;

/**
 * Every file a zip lists in its table of contents (the central directory at
 * its end, the big-zip form included, which a zip over 4 GB uses), in the
 * order listed. Null when there is no table to read, as in a download that
 * stopped partway: the caller falls back to inflating the zip as a stream.
 */
export function zipEntries(path: string): ZipEntry[] | null {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    // The end record is 22 bytes plus a comment of up to 64 KB.
    const tailLen = Math.min(size, 22 + MAX16);
    const tail = readAt(fd, size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return null;
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOffset = tail.readUInt32LE(eocd + 16);
    if (count === MAX16 || cdSize === MAX32 || cdOffset === MAX32) {
      // The big-zip form: a locator just before the end record points at it.
      const locAt = size - tailLen + eocd - 20;
      if (locAt < 0) return null;
      const loc = readAt(fd, locAt, 20);
      if (loc.readUInt32LE(0) !== 0x07064b50) return null;
      const z = readAt(fd, u64(loc, 8), 56);
      if (z.length < 56 || z.readUInt32LE(0) !== 0x06064b50) return null;
      count = u64(z, 32);
      cdSize = u64(z, 40);
      cdOffset = u64(z, 48);
    }
    if (cdOffset + cdSize > size) return null;
    const cd = readAt(fd, cdOffset, cdSize);
    const entries: ZipEntry[] = [];
    let at = 0;
    for (let i = 0; i < count; i++) {
      if (at + 46 > cd.length || cd.readUInt32LE(at) !== 0x02014b50) return null;
      const flags = cd.readUInt16LE(at + 8);
      const method = cd.readUInt16LE(at + 10);
      let compressedSize = cd.readUInt32LE(at + 20);
      let uncompressedSize = cd.readUInt32LE(at + 24);
      const nameLen = cd.readUInt16LE(at + 28);
      const extraLen = cd.readUInt16LE(at + 30);
      const commentLen = cd.readUInt16LE(at + 32);
      let localHeaderOffset = cd.readUInt32LE(at + 42);
      const name = cd.toString('utf-8', at + 46, at + 46 + nameLen);
      // Sizes too big for the old form sit in the big-zip extra field, in order.
      let x = at + 46 + nameLen;
      const xEnd = x + extraLen;
      while (x + 4 <= xEnd) {
        const id = cd.readUInt16LE(x);
        const len = cd.readUInt16LE(x + 2);
        if (id === 0x0001) {
          let v = x + 4;
          if (uncompressedSize === MAX32) { uncompressedSize = u64(cd, v); v += 8; }
          if (compressedSize === MAX32) { compressedSize = u64(cd, v); v += 8; }
          if (localHeaderOffset === MAX32) { localHeaderOffset = u64(cd, v); }
        }
        x += 4 + len;
      }
      entries.push({ name, method, flags, compressedSize, localHeaderOffset });
      at = xEnd + commentLen;
    }
    return entries;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Where a zipped file's bytes begin: after its own local header. */
function dataStart(fd: number, entry: ZipEntry): number {
  const h = readAt(fd, entry.localHeaderOffset, 30);
  if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new Error(TRUNCATED);
  return entry.localHeaderOffset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
}

/**
 * Read the conversation files a zip's table lists, and only those, straight
 * from where each one sits. Returns how many it read.
 */
async function readListedEntries(
  path: string,
  entries: ZipEntry[],
  onElement: (raw: unknown) => void,
  between?: () => Promise<void>,
): Promise<number> {
  const wanted = entries.filter((e) => EXPORT_ENTRY.test(e.name));
  const fd = openSync(path, 'r');
  let starts: number[];
  let size: number;
  try {
    size = fstatSync(fd).size;
    starts = wanted.map((e) => dataStart(fd, e));
  } finally {
    closeSync(fd);
  }
  for (let i = 0; i < wanted.length; i++) {
    const entry = wanted[i];
    const start = starts[i];
    if (entry.flags & 1) throw new Error('That export is locked with a password.');
    if (entry.method !== 0 && entry.method !== 8) throw new Error(NOT_AN_EXPORT);
    if (start + entry.compressedSize > size) throw new Error(TRUNCATED);
    const reader = WHOLE_ENTRY.test(entry.name) ? wholeReader(/\.csv$/i.test(entry.name), onElement) : arrayReader(onElement);
    let failure: Error | null = null;
    const inflate = entry.method === 8 ? new Inflate((data, final) => {
      if (failure) return;
      try { reader.feed(data, final); } catch (e) { failure = e as Error; }
    }) : null;
    if (entry.compressedSize > 0) {
      const stream = createReadStream(path, { start, end: start + entry.compressedSize - 1, highWaterMark: 1 << 20 });
      try {
        for await (const chunk of stream as AsyncIterable<Buffer>) {
          if (inflate) inflate.push(chunk);
          else reader.feed(chunk, false);
          if (failure) break;
          if (between) await between();
        }
      } finally {
        stream.destroy();
      }
    }
    if (!failure) {
      try {
        if (inflate) inflate.push(new Uint8Array(0), true);
        else reader.feed(new Uint8Array(0), true);
      } catch (e) { failure = failure ?? (e as Error); }
    }
    if (failure) {
      const f = failure as Error;
      throw f instanceof SyntaxError ? new Error(`That export could not be read: ${f.message}`) : f;
    }
    if (between) await between();
  }
  return wanted.length;
}

/**
 * Hand every element of the export's conversations array to `onElement`,
 * one at a time. Takes a zip (the download as emailed; every conversations
 * file inside it is read, in the order the zip holds them) or a
 * conversations.json on its own.
 *
 * `between`, when given, is awaited after each piece of the file is read and
 * once at the end, so a caller whose storing is slow (a brain over the
 * network) holds the reading back instead of letting chats pile up.
 */
export async function readExportElements(path: string, onElement: (raw: unknown) => void, opts: { between?: () => Promise<void> } = {}): Promise<void> {
  // A zip with a table of contents: read only the conversation files in it.
  const head = readHead(path);
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const entries = zipEntries(path);
    if (entries) {
      const found = await readListedEntries(path, entries, onElement, opts.between);
      if (!found) throw new Error(NO_CHATS_IN_ZIP);
      return;
    }
  }
  const stream = createReadStream(path, { highWaterMark: 1 << 20 });
  let zip: Unzip | null = null;
  let plain: { feed(bytes: Uint8Array, final: boolean): void } | null = null;
  let found = 0;
  let finished = 0;
  let failure: Error | null = null;
  let first = true;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    if (first) {
      first = false;
      if (chunk[0] === 0x50 && chunk[1] === 0x4b) {
        zip = new Unzip((file) => {
          if (failure || !EXPORT_ENTRY.test(file.name)) return;
          found++;
          const reader = WHOLE_ENTRY.test(file.name) ? wholeReader(/\.csv$/i.test(file.name), onElement) : arrayReader(onElement);
          file.ondata = (err, data, final) => {
            if (failure) return;
            if (err) { failure = err; return; }
            try {
              reader.feed(data, final);
              if (final) finished++;
            } catch (e) { failure = e as Error; }
          };
          file.start();
        });
        zip.register(UnzipInflate);
      } else {
        // An array streams; an object (a Letta agent file, Grok's export) or a CSV is read whole.
        const c = firstChar(chunk);
        plain = c === '[' ? arrayReader(onElement) : wholeReader(c !== '{', onElement);
      }
    }
    try {
      if (zip) zip.push(chunk);
      else plain!.feed(chunk, false);
    } catch (e) { failure = failure ?? (e as Error); }
    if (!failure && opts.between) {
      try { await opts.between(); } catch (e) { failure = e as Error; }
    }
    if (failure) break;
  }
  if (!failure) {
    try {
      if (zip) zip.push(new Uint8Array(0), true);
      else if (plain) plain.feed(new Uint8Array(0), true);
      else throw new Error('That file is empty.');
      if (opts.between) await opts.between();
    } catch (e) { failure = failure ?? (e as Error); }
  }
  if (failure) {
    stream.destroy();
    const f = failure as Error;
    throw f instanceof SyntaxError ? new Error(`That export could not be read: ${f.message}`) : f;
  }
  if (zip && !found) throw new Error(NO_CHATS_IN_ZIP);
  if (zip && finished < found) throw new Error(TRUNCATED);
}

// ── Which app made it ────────────────────────────────────────────────────────

export type ExportSource = 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'copilot' | 'letta' | 'unknown';

export function detectSource(raw: unknown): ExportSource {
  if (!raw || typeof raw !== 'object') return 'unknown';
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.chat_messages)) return 'claude';
  if (r.mapping && typeof r.mapping === 'object') return 'chatgpt';
  if (r.__letta === true && Array.isArray(r.messages)) return 'letta';
  if (r.__copilot === true) return 'copilot';
  if (Array.isArray(r.responses) && r.conversation && typeof r.conversation === 'object') return 'grok';
  if (isGeminiActivity(r)) return 'gemini';
  return 'unknown';
}

export const SOURCE_LABEL: Record<ExportSource, string> = {
  claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok', copilot: 'Copilot', letta: 'Letta', unknown: 'an app this house cannot read yet',
};

/** Sources this house can read today. */
export const READABLE: ReadonlySet<ExportSource> = new Set(['claude', 'chatgpt', 'gemini', 'grok', 'copilot', 'letta']);

// ── One conversation, as kept ───────────────────────────────────────────────

export interface ReadChat {
  chat: string;
  title: string;
  /** When the chat started, ISO, or null. */
  startedAt: string | null;
  lines: PassageIn[];
  /** Messages left out because they were abandoned edits or regenerations. */
  dropped: number;
  /** Other messages left out: pictures and sounds with no words, and the app's own workings. */
  left?: { silent: number; behind: number };
  /** These lines are another chat's earlier versions, kept beside it. */
  earlier?: boolean;
  /** The chat this one shares its messages with: its earlier versions, or the chat they came from. */
  other?: string;
}

const ID = /^[\w-]{1,128}$/;

/** The words a person could see: text blocks only (thinking, tool calls and files are skipped). */
function claudeText(m: Record<string, unknown>): string {
  const content = m.content;
  if (Array.isArray(content) && content.length) {
    return content
      .filter((b): b is { type: string; text?: unknown } => !!b && typeof b === 'object' && (b as { type?: unknown }).type === 'text')
      .map((b) => (typeof b.text === 'string' ? b.text : ''))
      .join('\n')
      .trim();
  }
  return typeof m.text === 'string' ? m.text.trim() : '';
}

/**
 * The messages on the path that was kept, in order. The export holds every
 * version of an edited or regenerated turn; the kept path ends at the newest
 * message and runs back through parent_message_uuid. When the links are
 * missing, export order is used rather than a guess.
 */
export function claudeKeptPath(messages: Record<string, unknown>[]): { path: Record<string, unknown>[]; dropped: number } {
  const byId = new Map<string, Record<string, unknown>>();
  for (const m of messages) if (typeof m.uuid === 'string') byId.set(m.uuid, m);
  if (!byId.size || !messages.every((m) => 'parent_message_uuid' in m)) return { path: messages, dropped: 0 };
  let leaf = messages[0];
  messages.forEach((m) => {
    if (String(m.created_at ?? '') >= String(leaf.created_at ?? '')) leaf = m;
  });
  const path: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let cur: Record<string, unknown> | undefined = leaf;
  while (cur && !seen.has(String(cur.uuid))) {
    seen.add(String(cur.uuid));
    path.push(cur);
    cur = byId.get(String(cur.parent_message_uuid));
  }
  path.reverse();
  return { path, dropped: messages.length - path.length };
}

export function readClaudeChat(raw: unknown): ReadChat | null {
  const c = raw as Record<string, unknown>;
  if (!c || typeof c.uuid !== 'string' || !ID.test(c.uuid)) return null;
  const messages = Array.isArray(c.chat_messages) ? (c.chat_messages as Record<string, unknown>[]).filter((m) => m && typeof m === 'object') : [];
  const { path, dropped } = claudeKeptPath(messages);
  const lines: PassageIn[] = [];
  for (const m of path) {
    const role = m.sender === 'human' ? 'user' : m.sender === 'assistant' ? 'assistant' : null;
    const text = claudeText(m);
    if (!role || !text || typeof m.uuid !== 'string' || !ID.test(m.uuid)) continue;
    lines.push({
      id: m.uuid,
      prev: lines.length ? lines[lines.length - 1].id : null,
      pos: lines.length,
      role,
      at: typeof m.created_at === 'string' ? m.created_at : null,
      text,
    });
  }
  if (!lines.length) return null;
  const title = (typeof c.name === 'string' ? c.name.trim() : '').slice(0, 300) || 'Untitled conversation';
  return { chat: c.uuid, title, startedAt: typeof c.created_at === 'string' ? c.created_at : lines[0].at, lines, dropped };
}

// ── ChatGPT ──────────────────────────────────────────────────────────────────
//
// Each conversation is a tree (`mapping`) of nodes, one per message, every
// edit and regeneration a branch of its own. The conversation as it was left
// is the branch ending at `current_node`, walked back through `parent`.
// Everything else the person and the assistant said to each other is kept
// too, as a chat of its own beside it, titled "… (earlier versions)", so an
// edit near the top of a long chat never costs the words under it and an
// abandoned draft is never mistaken for what was settled on.
//
// Some exports lose their place: no `current_node`, or a `parent` that is not
// in the file. The first is read back from the newest message; the second is
// picked up again from the newest message said before the gap.
//
// Only what was said is kept: typed words and the written-down words of voice
// messages. System and tool messages, the assistant's calls out to tools,
// hidden context (custom instructions, memory) and reasoning summaries are
// not anything either of them said in the chat. What is left out is counted,
// with why.

interface GptMessage {
  id?: unknown;
  author?: { role?: unknown } | null;
  create_time?: unknown;
  content?: { content_type?: unknown; parts?: unknown; text?: unknown } | null;
  recipient?: unknown;
  metadata?: { is_visually_hidden_from_conversation?: unknown } | null;
}
interface GptNode { id?: unknown; parent?: unknown; message?: GptMessage | null }

const GPT_SPOKEN = new Set(['text', 'multimodal_text']);
// Inline citation markers ChatGPT writes into answers that used search
// (private-use characters around a reference, or 【12†source】).
const GPT_CITATION = /\ue200[^\ue201]*\ue201|【[^】]*†[^】]*】/g;

/** What the chat of set-aside branches is called, beside the chat it came from. */
export const EARLIER_SUFFIX = ' (earlier versions)';
export const earlierChatId = (chat: string) => `${chat}-earlier`;

const gptTime = (v: unknown): string | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? new Date(v < 1e12 ? v * 1000 : v).toISOString() : null;

/** The words in one part of a message: typed, or a voice message's transcript. */
function gptPartText(part: unknown): string {
  if (typeof part === 'string') return part;
  const p = part as { content_type?: unknown; text?: unknown } | null;
  return p && typeof p === 'object' && p.content_type === 'audio_transcription' && typeof p.text === 'string' ? p.text : '';
}

type GptHeard =
  | { kind: 'said'; id: string; role: 'user' | 'assistant'; text: string; at: string | null }
  /** A picture or a sound with no words to keep. */
  | { kind: 'silent' }
  /** Tool calls, hidden context, reasoning. */
  | { kind: 'behind' }
  | { kind: 'none' };

/** What this node was: something said in the chat, something said without words, or the app's own workings. */
function gptHeard(node: GptNode | undefined): GptHeard {
  const m = node?.message;
  if (!m) return { kind: 'none' };
  const role = m.author?.role;
  if (role !== 'user' && role !== 'assistant') return { kind: role === 'tool' ? 'behind' : 'none' };
  if (m.metadata?.is_visually_hidden_from_conversation === true) return { kind: 'behind' };
  if (role === 'assistant' && typeof m.recipient === 'string' && m.recipient !== 'all') return { kind: 'behind' };
  if (!GPT_SPOKEN.has(String(m.content?.content_type))) return { kind: 'behind' };
  const parts = Array.isArray(m.content?.parts) ? (m.content!.parts as unknown[]) : [];
  const text = parts.map(gptPartText).filter(Boolean).join('\n').replace(GPT_CITATION, '').trim();
  // An empty message (a stopped answer, a placeholder) is nothing; one holding only a picture or a sound is silent.
  if (!text) return { kind: parts.some((x) => x && typeof x === 'object') ? 'silent' : 'none' };
  const id = typeof m.id === 'string' && ID.test(m.id) ? m.id : typeof node!.id === 'string' && ID.test(node!.id) ? node!.id : null;
  return id ? { kind: 'said', id, role, text, at: gptTime(m.create_time) } : { kind: 'behind' };
}

/**
 * One conversation as the chats to keep: the one it was left as, and, when
 * there are any, its earlier versions. A conversation with nothing to keep
 * comes back as one chat with no lines, so it can be counted.
 */
export function readChatGptChat(raw: unknown): ReadChat[] {
  const c = raw as { id?: unknown; conversation_id?: unknown; title?: unknown; create_time?: unknown; mapping?: Record<string, GptNode>; current_node?: unknown };
  if (!c || typeof c !== 'object') return [];
  const chatId = typeof c.conversation_id === 'string' ? c.conversation_id : typeof c.id === 'string' ? c.id : '';
  const title = (typeof c.title === 'string' ? c.title.trim() : '').slice(0, 300) || 'Untitled conversation';
  const mapping = new Map(Object.entries(c.mapping && typeof c.mapping === 'object' && ID.test(chatId) ? c.mapping : {}).filter(([, n]) => n && typeof n === 'object'));

  const heard = new Map<string, GptHeard>();
  const children = new Map<string, string[]>();
  const tops: string[] = [];
  const parentOf = (key: string): string | null => {
    const p = mapping.get(key)?.parent;
    return typeof p === 'string' && p ? p : null;
  };
  for (const [key, node] of mapping) {
    heard.set(key, gptHeard(node));
    const p = parentOf(key);
    if (p !== null && mapping.has(p)) children.set(p, [...(children.get(p) ?? []), key]);
    else tops.push(key);
  }

  // Every node, a branch at a time; the piece of the tree each belongs to.
  const order: string[] = [];
  const pieceOf = new Map<string, string>();
  const walk = (top: string) => {
    const stack = [top];
    while (stack.length) {
      const key = stack.pop()!;
      if (pieceOf.has(key)) continue;
      pieceOf.set(key, top);
      order.push(key);
      const kids = children.get(key);
      if (kids) for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
  };
  tops.forEach(walk);
  for (const key of mapping.keys()) if (!pieceOf.has(key)) walk(key); // a loop has no top

  /** The newest thing said among some nodes, or null. Among equal or missing times, the later in the file. */
  const newest = (ok: (key: string, at: string | null) => boolean): string | null => {
    let best: string | null = null;
    let bestAt = '';
    for (const key of order) {
      const h = heard.get(key)!;
      if (h.kind !== 'said' || !ok(key, h.at)) continue;
      if (best === null || (h.at ?? '') >= bestAt) { best = key; bestAt = h.at ?? ''; }
    }
    return best;
  };

  // Walk back from where the conversation was left.
  const onPath = new Set<string>();
  const back = (from: string): string[] => {
    const chain: string[] = [];
    for (let at: string | null = from; at !== null && mapping.has(at) && !onPath.has(at); at = parentOf(at)) {
      onPath.add(at);
      chain.push(at);
    }
    return chain.reverse();
  };
  let path: string[] = typeof c.current_node === 'string' && mapping.has(c.current_node) ? back(c.current_node) : [];
  if (!path.some((k) => heard.get(k)!.kind === 'said')) {
    onPath.clear();
    const last = newest(() => true);
    path = last === null ? path : back(last);
    path.forEach((k) => onPath.add(k));
  }
  // The link at the top leads nowhere: carry on from what was said just before the gap.
  const joined = new Set(path.map((k) => pieceOf.get(k)!));
  while (path.length && parentOf(path[0]) !== null && !mapping.has(parentOf(path[0])!)) {
    const first = path.map((k) => heard.get(k)!).find((h) => h.kind === 'said' && h.at !== null);
    const until = first?.kind === 'said' ? first.at : null;
    const from = until === null ? null : newest((key, at) => at !== null && at < until && !joined.has(pieceOf.get(key)!));
    if (from === null) break;
    joined.add(pieceOf.get(from)!);
    path = [...back(from), ...path];
  }

  const lines: PassageIn[] = [];
  const taken = new Set<string>();
  const add = (to: PassageIn[], h: GptHeard, prev: string | null) => {
    if (h.kind !== 'said' || taken.has(h.id)) return;
    taken.add(h.id);
    to.push({ id: h.id, prev, pos: to.length, role: h.role, at: h.at, text: h.text });
  };
  for (const key of path) add(lines, heard.get(key)!, lines.length ? lines[lines.length - 1].id : null);

  const earlier: PassageIn[] = [];
  const left = { silent: 0, behind: 0 };
  let lastKey: string | null = null;
  for (const key of order) {
    const h = heard.get(key)!;
    if (h.kind === 'silent') left.silent++;
    if (h.kind === 'behind') left.behind++;
    if (onPath.has(key)) { lastKey = null; continue; }
    // Linked to the line before it only while the branch carries straight on.
    if (parentOf(key) !== lastKey) lastKey = null;
    const before = earlier.length;
    add(earlier, h, lastKey !== null && before ? earlier[before - 1].id : null);
    if (lastKey !== null || earlier.length > before) lastKey = key;
  }

  const startedAt = gptTime(c.create_time) ?? lines[0]?.at ?? null;
  const out: ReadChat[] = [{ chat: chatId, title, startedAt, lines, dropped: 0, left, other: earlierChatId(chatId) }];
  if (earlier.length) out.push({ chat: earlierChatId(chatId), title: title.slice(0, 300 - EARLIER_SUFFIX.length) + EARLIER_SUFFIX, startedAt, lines: earlier, dropped: 0, earlier: true, other: chatId });
  return out;
}

// ── Gemini ───────────────────────────────────────────────────────────────────
//
// Google keeps no conversations for Gemini, only activity: Takeout's My
// Activity → Gemini Apps → MyActivity.json is a flat list, newest first, one
// row per prompt: { header: 'Gemini Apps', title: 'Prompted <the words>',
// time, safeHtmlItem: [{ html: <the answer> }], subtitles: [...] }, with a
// link to the chat it belonged to when Google kept one. Rows are gathered
// back into their chats by that link; rows without one become one chat per
// day. (Layout as documented by the sibling fork that shipped a Gemini reader
// first; the code here is this house's own.) Rows are matched on Google's
// English wording, so a Takeout in another language is not recognised.

export function isGeminiActivity(r: Record<string, unknown>): boolean {
  return r.header === 'Gemini Apps' || (Array.isArray(r.products) && r.products.includes('Gemini Apps'));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** An answer's HTML as plain text: line breaks where the page had them, no tags, entities decoded. */
export function htmlToText(html: string): string {
  let t = html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr|pre|blockquote)\s*>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '- ');
  // Strip until none are left, so a tag hidden inside another cannot survive one pass.
  for (let prev = ''; prev !== t;) { prev = t; t = t.replace(/<[^<>]*>/g, ''); }
  t = t.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const shortHash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16);

interface GeminiRow { t: number; order: number; at: string | null; prompt: string; answer: string }

function geminiRow(r: Record<string, unknown>, order: number): { key: string; row: GeminiRow } | null {
  const title = typeof r.title === 'string' ? r.title : '';
  if (!title.startsWith('Prompted ')) return null;
  const links = [
    typeof r.titleUrl === 'string' ? r.titleUrl : '',
    ...(Array.isArray(r.details) ? r.details : []).map((d) => (d && typeof (d as { url?: unknown }).url === 'string' ? (d as { url: string }).url : '')),
  ];
  const link = links.find((u) => /\/app\/[0-9a-f]+/i.test(u));
  const appId = link ? link.replace(/^.*\/app\//, '').replace(/[?#/].*$/, '') : '';
  const at = typeof r.time === 'string' && Number.isFinite(Date.parse(r.time)) ? new Date(r.time).toISOString() : null;
  const notes = (Array.isArray(r.subtitles) ? r.subtitles : [])
    .map((x) => String((x as { name?: unknown })?.name ?? '').trim().replace(/\.$/, ''))
    .filter((n) => /^Attached \d+ files?$|^\d+ generated images?$/i.test(n));
  const prompt = [title.slice('Prompted '.length).trim(), ...notes.filter((n) => /^Attached/i.test(n)).map((n) => `[${n}]`)].filter(Boolean).join('\n');
  const html = (Array.isArray(r.safeHtmlItem) ? r.safeHtmlItem : []).map((h) => String((h as { html?: unknown })?.html ?? '')).join('\n');
  const answer = [htmlToText(html), ...notes.filter((n) => /generated/i.test(n)).map((n) => `[${n}]`)].filter(Boolean).join('\n');
  const key = appId && /^[0-9a-f]{1,64}$/i.test(appId) ? `app-${appId}` : `day-${(at ?? 'undated').slice(0, 10)}`;
  return { key, row: { t: at ? Date.parse(at) : 0, order, at, prompt, answer } };
}

function geminiChats(groups: Map<string, GeminiRow[]>): ReadChat[] {
  const out: ReadChat[] = [];
  for (const [key, rows] of groups) {
    // Oldest first; the export lists newest first, so among equal times the later row came first.
    rows.sort((a, b) => (a.t - b.t) || (b.order - a.order));
    const lines: PassageIn[] = [];
    for (const row of rows) {
      const base = shortHash(`${row.at}|${row.prompt}`);
      for (const [role, text, suffix] of [['user', row.prompt, 'u'], ['assistant', row.answer, 'a']] as const) {
        if (!text) continue;
        const id = `${base}${suffix}`;
        lines.push({ id, prev: lines.length ? lines[lines.length - 1].id : null, pos: lines.length, role, at: row.at, text });
      }
    }
    if (!lines.length) continue;
    const first = rows[0].prompt.split('\n')[0].replace(/\s+/g, ' ').trim();
    out.push({
      chat: key,
      title: first.length > 60 ? `${first.slice(0, 57)}…` : first || 'Untitled conversation',
      startedAt: rows[0].at,
      lines,
      dropped: 0,
    });
  }
  return out;
}

// ── Grok ─────────────────────────────────────────────────────────────────────
//
// xAI's export holds prod-grok-backend.json: {conversations: [{conversation:
// {id, title, create_time}, responses: [{response: {_id, sender, message,
// create_time}}]}]}. Times come plain or in MongoDB's extended form
// ({$date: {$numberLong}}). The responses are kept in their own order,
// steadied by their times when every one has a time. A Grok chat has no
// branches, so nothing is dropped.

function grokTime(v: unknown): number | null {
  if (v && typeof v === 'object' && '$date' in (v as Record<string, unknown>)) {
    const d = (v as { $date: unknown }).$date;
    if (d && typeof d === 'object' && '$numberLong' in (d as Record<string, unknown>)) return Number((d as { $numberLong: unknown }).$numberLong) || null;
    return grokTime(d);
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v) { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  return null;
}

const idOf = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { $oid?: unknown }).$oid === 'string' ? (v as { $oid: string }).$oid : null;
  return s && ID.test(s) ? s : null;
};

export function readGrokChat(raw: unknown): ReadChat | null {
  const item = raw as { conversation?: Record<string, unknown>; responses?: unknown[] };
  if (!item || !Array.isArray(item.responses)) return null;
  const conv = item.conversation ?? {};
  const rows = item.responses
    .map((r, i) => {
      const x = ((r as { response?: unknown })?.response ?? r) as Record<string, unknown>;
      const t = grokTime(x?.create_time);
      return { i, t, id: idOf(x?._id) ?? idOf(x?.id) ?? `r${i}`, who: String(x?.sender ?? '').toLowerCase(), text: String(x?.message ?? '').trim() };
    })
    .filter((m) => m.text);
  if (!rows.length) return null;
  if (rows.every((m) => m.t !== null)) rows.sort((a, b) => (a.t! - b.t!) || (a.i - b.i));
  const lines: PassageIn[] = [];
  for (const m of rows) {
    const at = m.t !== null ? new Date(m.t).toISOString() : null;
    lines.push({ id: m.id, prev: lines.length ? lines[lines.length - 1].id : null, pos: lines.length, role: m.who === 'human' || m.who === 'user' ? 'user' : 'assistant', at, text: m.text });
  }
  const started = grokTime(conv.create_time);
  const title = typeof conv.title === 'string' && conv.title.trim() ? conv.title.trim() : 'Untitled conversation';
  return {
    chat: idOf(conv.id) ?? idOf(conv._id) ?? `grok-${shortHash(lines.slice(0, 3).map((l) => l.text).join('|'))}`,
    title,
    startedAt: started !== null ? new Date(started).toISOString() : lines[0].at,
    lines,
    dropped: 0,
  };
}

// ── Copilot ──────────────────────────────────────────────────────────────────
//
// Microsoft's Copilot activity export is a CSV (Conversation, Time, Author,
// Message), newest first, with the reply listed above the person's message
// when both carry the same second. The rows are gathered back into their
// conversations by name and read oldest first.

interface CopilotRow { t: number; order: number; at: string | null; role: 'user' | 'assistant'; text: string }

function copilotChats(groups: Map<string, CopilotRow[]>): ReadChat[] {
  const out: ReadChat[] = [];
  for (const [title, rows] of groups) {
    rows.sort((a, b) => (a.t - b.t) || (b.order - a.order));
    const lines: PassageIn[] = [];
    const seen = new Map<string, number>();
    for (const row of rows) {
      const base = shortHash(`${row.at}|${row.role}|${row.text}`);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const id = n ? `${base}-${n}` : base;
      lines.push({ id, prev: lines.length ? lines[lines.length - 1].id : null, pos: lines.length, role: row.role, at: row.at, text: row.text });
    }
    if (!lines.length) continue;
    out.push({ chat: `copilot-${shortHash(title)}`, title, startedAt: lines[0].at, lines, dropped: 0 });
  }
  return out;
}

// ── Letta ────────────────────────────────────────────────────────────────────
//
// A Letta agent file (.af) holds whole agents, each with its message history
// as one long line: no branches, no drafts. It is cut into one chat per day
// so a month can be chosen and an old window can say which day it was.
//
// What was said: the person's messages (older agents wrap them as JSON,
// {"type": "user_message", "message": ...}; heartbeats, logins and system
// alerts wrapped the same way are not anything anyone said), and the agent's
// replies. An agent that speaks through the send_message tool said what that
// call carried, and its plain text was inner monologue; an agent without it
// says its text directly. Reasoning, tool calls and tool results stay out.

interface LettaMessage { id?: unknown; role?: unknown; content?: unknown; tool_calls?: unknown; created_at?: unknown }

function lettaText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter((c) => c && typeof c === 'object' && (c as { type?: unknown }).type === 'text' && typeof (c as { text?: unknown }).text === 'string')
    .map((c) => (c as { text: string }).text)
    .join('\n')
    .trim();
}

function lettaSentMessages(m: LettaMessage): string[] {
  const calls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
  const out: string[] = [];
  for (const call of calls) {
    const fn = (call as { function?: { name?: unknown; arguments?: unknown } })?.function;
    if (fn?.name !== 'send_message' || typeof fn.arguments !== 'string') continue;
    try {
      const msg = (JSON.parse(fn.arguments) as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) out.push(msg.trim());
    } catch { /* a call that never parsed was never sent */ }
  }
  return out;
}

/** The person's words, unwrapped; '' for a heartbeat, login or system alert. */
function lettaUserWords(text: string): string {
  if (!text.startsWith('{')) return text;
  try {
    const o = JSON.parse(text) as { type?: unknown; message?: unknown };
    if (o && typeof o === 'object' && 'type' in o) return o.type === 'user_message' && typeof o.message === 'string' ? o.message.trim() : '';
  } catch { /* plain text that happens to start with a brace */ }
  return text;
}

export function readLettaAgent(raw: unknown): ReadChat[] {
  const a = raw as { id?: unknown; name?: unknown; messages?: unknown };
  const messages = (Array.isArray(a?.messages) ? a.messages : []) as LettaMessage[];
  const agentId = typeof a.id === 'string' && ID.test(a.id) ? a.id : `agent-${shortHash(String(a.name ?? ''))}`;
  const name = (typeof a.name === 'string' && a.name.trim()) || 'Letta agent';
  const speaksByTool = messages.some((m) => lettaSentMessages(m).length > 0);

  const byDay = new Map<string, PassageIn[]>();
  messages.forEach((m, i) => {
    const at = typeof m.created_at === 'string' && Number.isFinite(Date.parse(m.created_at)) ? new Date(m.created_at).toISOString() : null;
    let said: { role: 'user' | 'assistant'; text: string }[] = [];
    if (m.role === 'user') {
      const text = lettaUserWords(lettaText(m.content));
      if (text) said = [{ role: 'user', text }];
    } else if (m.role === 'assistant') {
      said = (speaksByTool ? lettaSentMessages(m) : [lettaText(m.content)].filter(Boolean)).map((text) => ({ role: 'assistant' as const, text }));
    }
    const baseId = typeof m.id === 'string' && ID.test(m.id) ? m.id : `m${i}`;
    said.forEach((x, k) => {
      const day = at ? at.slice(0, 10) : 'undated';
      const lines = byDay.get(day) ?? [];
      const id = k ? `${baseId}-${k}` : baseId;
      lines.push({ id, prev: lines.length ? lines[lines.length - 1].id : null, pos: lines.length, role: x.role, at, text: x.text });
      byDay.set(day, lines);
    });
  });

  const out: ReadChat[] = [];
  for (const [day, lines] of byDay) {
    const label = day === 'undated' ? 'undated' : new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    out.push({ chat: `${agentId}-${day}`, title: `${name} · ${label}`, startedAt: lines[0].at, lines, dropped: 0 });
  }
  return out;
}

// ── One reader per export ────────────────────────────────────────────────────

/**
 * Turns an export's elements into chats. Most apps give one conversation per
 * element; Gemini's chats are gathered across all its rows, so they come out
 * of finish() once the whole export has been read.
 */
export interface ChatReader {
  take(raw: unknown): ReadChat[];
  finish(): ReadChat[];
}

export function chatReader(source: ExportSource): ChatReader {
  if (source === 'copilot') {
    const groups = new Map<string, CopilotRow[]>();
    return {
      take(raw) {
        const r = raw as { __copilot?: unknown; order?: unknown; conversation?: unknown; time?: unknown; author?: unknown; message?: unknown };
        if (!r || r.__copilot !== true) return [];
        const text = String(r.message ?? '').trim();
        if (!text) return [];
        const title = String(r.conversation ?? '').trim() || 'Untitled conversation';
        const ms = Date.parse(String(r.time ?? ''));
        const who = String(r.author ?? '').trim().toLowerCase();
        const rows = groups.get(title) ?? [];
        rows.push({ t: Number.isNaN(ms) ? 0 : ms, order: Number(r.order) || 0, at: Number.isNaN(ms) ? null : new Date(ms).toISOString(), role: who === 'ai' || who === 'copilot' || who === 'assistant' ? 'assistant' : 'user', text });
        groups.set(title, rows);
        return [];
      },
      finish: () => copilotChats(groups),
    };
  }
  if (source === 'gemini') {
    const groups = new Map<string, GeminiRow[]>();
    let order = 0;
    return {
      take(raw) {
        if (!raw || typeof raw !== 'object' || !isGeminiActivity(raw as Record<string, unknown>)) return [];
        const r = geminiRow(raw as Record<string, unknown>, order++);
        if (r) {
          const rows = groups.get(r.key) ?? [];
          rows.push(r.row);
          groups.set(r.key, rows);
        }
        return [];
      },
      finish: () => geminiChats(groups),
    };
  }
  const one = (raw: unknown): ReadChat[] => {
    if (source === 'claude') { const c = readClaudeChat(raw); return c ? [c] : []; }
    if (source === 'chatgpt') return readChatGptChat(raw);
    if (source === 'grok') { const c = readGrokChat(raw); return c ? [c] : []; }
    if (source === 'letta') return readLettaAgent(raw);
    return [];
  };
  return { take: one, finish: () => [] };
}
