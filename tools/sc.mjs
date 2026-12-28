#!/usr/bin/env node
// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// sc — bytelight internal API CLI
// Wraps localhost curl calls into clean commands.
// Thread ID read from .bytelight-thread (written per-query by agent.ts)

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// /api/internal has its own loopback port. Resolve it from env, then
// bytelight.yaml, then the built-in default — and read internal_port
// specifically, because matching a bare `port:` would find the public one and
// get a 410.
function getInternalPort() {
  if (process.env.INTERNAL_PORT) return process.env.INTERNAL_PORT;
  try {
    const yaml = readFileSync(join(__dirname, '..', 'bytelight.yaml'), 'utf8');
    const match = yaml.match(/^\s*internal_port:\s*(\d+)/m);
    if (match) return match[1];
  } catch {}
  return '3012';
}

const BASE = `http://127.0.0.1:${getInternalPort()}/api/internal`;

// Image render can run a few minutes on the free Codex lane; the route ACKs
// immediately (fire-and-forget) so this timeout only guards the initial ACK.
const IMAGE_TIMEOUT_MS = 30000;

function getThread() {
  try {
    return readFileSync(join(__dirname, '..', '.bytelight-thread'), 'utf8').trim();
  } catch {
    return process.env.RESONANT_THREAD || '';
  }
}

async function post(endpoint, body, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const text = await res.text();
    try { console.log(JSON.stringify(JSON.parse(text), null, 2)); }
    catch { console.log(text); }
  } catch (e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') {
      console.error('Error: request timed out');
    } else {
      console.error(`Error: ${e.message}`);
    }
    process.exit(1);
  }
}

/** sc discord read_messages --pictures: pictures become files, paths printed. */
async function readWithPictures(body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(`${BASE}/discord/read_messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const json = await res.json();
    const { images, ...rest } = json ?? {};
    if (Array.isArray(images) && images.length > 0) {
      const { mkdirSync, writeFileSync, readdirSync, statSync, rmSync } = await import('node:fs');
      const { join } = await import('node:path');
      const { tmpdir } = await import('node:os');
      const dir = join(tmpdir(), 'bytelight-discord-pictures');
      mkdirSync(dir, { recursive: true });
      // Pictures from earlier reads are only for the turn that read them:
      // anything older than a day goes.
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      for (const name of readdirSync(dir)) {
        try {
          const path = join(dir, name);
          if (statSync(path).mtimeMs < dayAgo) rmSync(path, { force: true });
        } catch { /* gone already */ }
      }
      const stamp = Date.now();
      rest.pictures = images.map((p, i) => {
        const ext = String(p.mimeType || 'image/png').split('/')[1].replace('jpeg', 'jpg');
        const path = join(dir, `${stamp}-${i + 1}.${ext}`);
        writeFileSync(path, Buffer.from(p.data, 'base64'));
        return { label: p.label, path };
      });
    }
    console.log(JSON.stringify(rest, null, 2));
  } catch (e) {
    clearTimeout(timer);
    console.error(`Error: ${e.name === 'AbortError' ? 'request timed out' : e.message}`);
    process.exit(1);
  }
}

async function get(endpoint, transform = (j) => j, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${endpoint}`, { signal: controller.signal });
    clearTimeout(timer);
    const text = await res.text();
    try { console.log(JSON.stringify(transform(JSON.parse(text)), null, 2)); }
    catch { console.log(text); }
  } catch (e) {
    clearTimeout(timer);
    console.error(e.name === 'AbortError' ? 'Error: request timed out' : `Error: ${e.message}`);
    process.exit(1);
  }
}

// What a place is, never where: her coordinates stay on the house.
function withoutCoordinates(place) {
  if (!place || typeof place !== 'object') return place;
  const { lat, lng, radius_m, ...rest } = place;
  return rest;
}

const [,, cmd, ...args] = process.argv;
const thread = getThread();

function flagValue(argv, flag) {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

switch (cmd) {
  case 'share':
    await post('share', { path: args[0], threadId: thread });
    break;

  case 'canvas': {
    const sub = args[0];
    if (sub === 'create') {
      await post('canvas', {
        action: 'create', title: args[1], filePath: args[2],
        contentType: args[3] || 'markdown', threadId: thread,
      });
    } else if (sub === 'create-inline') {
      await post('canvas', {
        action: 'create', title: args[1], content: args[2],
        contentType: args[3] || 'text', threadId: thread,
      });
    } else if (sub === 'update') {
      await post('canvas', { action: 'update', canvasId: args[1], filePath: args[2] });
    } else if (sub === 'read') {
      if (!args[1]) { console.log('Usage: sc canvas read CANVAS_ID'); break; }
      await post('canvas', { action: 'read', canvasId: args[1] });
    } else if (sub === 'list') {
      await post('canvas', { action: 'list' });
    } else if (sub === 'tag') {
      if (!args[1]) { console.log('Usage: sc canvas tag CANVAS_ID tag1,tag2,...'); break; }
      const tags = (args[2] || '').split(',').map(t => t.trim()).filter(Boolean);
      await post('canvas', { action: 'tag', canvasId: args[1], tags });
    } else {
      console.log('Usage: sc canvas create|create-inline|update|read|list|tag ...');
    }
    break;
  }

  case 'voice': {
    // Parse --voice flag: voice "text" --voice companion-a
    const voiceBody = { text: args[0], threadId: thread };
    for (let i = 1; i < args.length; i++) {
      if (args[i] === '--voice' && args[i + 1]) { voiceBody.voice = args[++i]; }
    }
    await post('tts', voiceBody, 120000);
    break;
  }

  case 'discord': {
    const verb = args[0];
    const positional = args.slice(1).filter((value, index, all) => index > 0 && all[index - 1].startsWith('--') ? false : !value.startsWith('--'));
    const body = {};
    const channelId = flagValue(args, '--channel');
    const guildId = flagValue(args, '--guild');
    const messageId = flagValue(args, '--message');
    if (channelId) body.channelId = channelId;
    if (guildId) body.guildId = guildId;
    if (messageId) body.messageId = messageId;

    switch (verb) {
      case 'send':
        body.message = positional[0];
        if (flagValue(args, '--reply')) body.replyToMessageId = flagValue(args, '--reply');
        break;
      case 'send_image':
        body.url = positional[0];
        if (positional[1]) body.description = positional[1];
        break;
      case 'send_sticker':
        body.stickerId = positional[0];
        break;
      case 'send_voice':
        body.text = positional[0];
        if (flagValue(args, '--voice')) body.voice = flagValue(args, '--voice');
        break;
      case 'add_reaction':
        body.emoji = positional[0];
        break;
      case 'edit_message':
        body.content = positional[0];
        break;
      case 'delete_message':
      case 'typing':
      case 'get_server_info':
      case 'list_servers':
      case 'list_emojis':
      case 'list_stickers':
        break;
      case 'read_messages':
        if (flagValue(args, '--limit')) body.limit = parseInt(flagValue(args, '--limit'), 10);
        // --pictures: the photos, gifs and link previews in what was read are
        // saved as picture files and their paths printed (open them to see).
        if (args.includes('--pictures')) body.withImages = true;
        break;
      case 'search_messages': {
        if (flagValue(args, '--content')) body.content = flagValue(args, '--content');
        if (flagValue(args, '--author')) body.authorId = flagValue(args, '--author');
        if (flagValue(args, '--has')) body.has = flagValue(args, '--has').split(',').filter(Boolean);
        if (flagValue(args, '--limit')) body.limit = parseInt(flagValue(args, '--limit'), 10);
        break;
      }
      default:
        console.log('Usage: sc discord send|send_image|send_sticker|send_voice|add_reaction|edit_message|delete_message|read_messages|search_messages|typing|get_server_info|list_servers|list_emojis|list_stickers ...');
        break;
    }
    if (verb === 'read_messages' && body.withImages) {
      await readWithPictures(body);
    } else if (verb && ['send', 'send_image', 'send_sticker', 'send_voice', 'add_reaction', 'edit_message', 'delete_message', 'read_messages', 'search_messages', 'typing', 'get_server_info', 'list_servers', 'list_emojis', 'list_stickers'].includes(verb)) {
      await post(`discord/${verb}`, body, verb === 'send_voice' ? 120000 : 30000);
    }
    break;
  }

  case 'schedule': {
    const body = { action: args[0] };
    if (args[1]) body.wakeType = args[1];
    if (args[2]) body.cronExpr = args[2];
    await post('orchestrator', body);
    break;
  }

  case 'timer': {
    const sub = args[0];
    if (sub === 'create') {
      const body = {
        action: 'create', label: args[1], context: args[2],
        fireAt: args[3], threadId: thread,
      };
      const pi = args.indexOf('--prompt');
      if (pi !== -1 && args[pi + 1]) body.prompt = args[pi + 1];
      await post('timer', body);
    } else if (sub === 'list') {
      await post('timer', { action: 'list' });
    } else if (sub === 'cancel') {
      await post('timer', { action: 'cancel', timerId: args[1] });
    } else {
      console.log('Usage: sc timer create|list|cancel ...');
    }
    break;
  }

  case 'react':
    if (!args[0] || !args[1]) {
      console.log('Usage: sc react <last|last-N> <emoji> [remove]');
    } else {
      const body = { target: args[0], emoji: args[1], threadId: thread };
      if (args[2] === 'remove') body.action = 'remove';
      await post('react', body);
    }
    break;

  case 'star':
    if (!args[0]) {
      console.log('Usage: sc star <last|last-N> [by] [remove]');
    } else {
      const body = { target: args[0], threadId: thread };
      const rest = args.slice(1).filter((a) => a !== 'remove');
      if (rest[0]) body.starredBy = rest[0];
      if (args.includes('remove')) body.action = 'remove';
      await post('star', body);
    }
    break;

  case 'impulse': {
    const sub = args[0];
    if (sub === 'create') {
      const label = args[1];
      if (!label) { console.log('Usage: sc impulse create "label" --condition type:args --prompt "text"'); break; }
      const conditions = [];
      let prompt = undefined;
      let i = 2;
      while (i < args.length) {
        if (args[i] === '--condition' && args[i + 1]) {
          conditions.push(parseCondition(args[i + 1]));
          i += 2;
        } else if (args[i] === '--prompt' && args[i + 1]) {
          prompt = args[i + 1];
          i += 2;
        } else { i++; }
      }
      if (conditions.length === 0) { console.log('At least one --condition required'); break; }
      await post('trigger', { action: 'create', kind: 'impulse', label, conditions, prompt, threadId: thread });
    } else if (sub === 'list') {
      await post('trigger', { action: 'list', kind: 'impulse' });
    } else if (sub === 'cancel') {
      await post('trigger', { action: 'cancel', triggerId: args[1] });
    } else {
      console.log('Usage: sc impulse create|list|cancel ...');
    }
    break;
  }

  case 'watch': {
    const sub = args[0];
    if (sub === 'create') {
      const label = args[1];
      if (!label) { console.log('Usage: sc watch create "label" --condition type:args --prompt "text" --cooldown N'); break; }
      const conditions = [];
      let prompt = undefined;
      let cooldownMinutes = undefined;
      let i = 2;
      while (i < args.length) {
        if (args[i] === '--condition' && args[i + 1]) {
          conditions.push(parseCondition(args[i + 1]));
          i += 2;
        } else if (args[i] === '--prompt' && args[i + 1]) {
          prompt = args[i + 1];
          i += 2;
        } else if (args[i] === '--cooldown' && args[i + 1]) {
          cooldownMinutes = args[i + 1];
          i += 2;
        } else { i++; }
      }
      if (conditions.length === 0) { console.log('At least one --condition required'); break; }
      await post('trigger', { action: 'create', kind: 'watcher', label, conditions, prompt, threadId: thread, cooldownMinutes });
    } else if (sub === 'list') {
      await post('trigger', { action: 'list', kind: 'watcher' });
    } else if (sub === 'cancel') {
      await post('trigger', { action: 'cancel', triggerId: args[1] });
    } else {
      console.log('Usage: sc watch create|list|cancel ...');
    }
    break;
  }

  case 'tg': {
    const sub = args[0];
    if (!sub) { console.log('Usage: sc tg photo|doc|gif|voice|text ...'); break; }

    const typeMap = { photo: 'photo', doc: 'document', voice: 'voice', text: 'text', gif: 'gif', react: 'react' };
    const type = typeMap[sub];
    if (!type) { console.log(`Unknown tg type: ${sub}. Use photo, doc, gif, voice, text, or react.`); break; }

    if (type === 'voice' || type === 'text') {
      // Parse --voice flag: tg voice "text" --voice companion-a
      const body = { type, text: args[1] };
      for (let i = 2; i < args.length; i++) {
        if (args[i] === '--voice' && args[i + 1]) { body.voice = args[++i]; }
      }
      const VOICE_TIMEOUT_MS = 120000;
      await post('telegram-send', body, type === 'voice' ? VOICE_TIMEOUT_MS : 30000);
    } else if (type === 'gif') {
      await post('telegram-send', { type: 'gif', query: args[1], caption: args[2] }, 30000);
    } else if (type === 'react') {
      await post('telegram-send', { type: 'react', target: args[1], emoji: args[2] }, 10000);
    } else {
      let source, caption;
      if (args[1] === '--url') {
        source = { url: args[2] };
        caption = args[3];
      } else {
        source = { path: args[1] };
        caption = args[2];
      }
      const body = { type, caption };
      if (source.url) body.url = source.url;
      if (source.path) body.path = source.path;
      if (type === 'document') body.filename = args[1] ? args[1].split('/').pop().split('\\').pop() : 'file';
      await post('telegram-send', body, 30000);
    }
    break;
  }

  case 'search': {
    // sc search "query" --thread ID --limit N --role companion|user --after 2026-03-01 --before 2026-03-15
    const query = args[0];
    if (!query) { console.log('Usage: sc search "query" [--thread ID] [--limit N] [--role companion|user] [--after ISO] [--before ISO]'); break; }
    const body = { query };
    const flags = ['--thread', '--limit', '--role', '--after', '--before'];
    for (const flag of flags) {
      const fi = args.indexOf(flag);
      if (fi !== -1 && args[fi + 1]) {
        const key = flag.replace('--', '');
        body[key] = key === 'limit' ? parseInt(args[fi + 1], 10) : args[fi + 1];
      }
    }
    await post('search-semantic', body, 30000);
    break;
  }

  case 'backfill': {
    const sub = args[0];
    if (sub === 'start') {
      const batchSize = args[1] ? parseInt(args[1], 10) : 50;
      const intervalMs = args[2] ? parseInt(args[2], 10) : 5000;
      await post('embed-backfill', { background: true, batchSize, intervalMs }, 10000);
    } else if (sub === 'stop') {
      await post('embed-backfill', { action: 'stop' }, 10000);
    } else if (sub === 'status') {
      await post('embed-backfill', { action: 'status' }, 10000);
    } else {
      const batchSize = sub ? parseInt(sub, 10) : 50;
      await post('embed-backfill', { batchSize }, 120000);
    }
    break;
  }

  case 'image': {
    // sc image "<prompt>" [--subjects companion-a,companion-b,user] [--size square|portrait|landscape] [--caption "..."] [--look <id>|none]
    // Generates an image (gpt-image-2) and drops it straight into the current thread.
    // Single pass: flags may come before or after the prompt, and a stray flag in
    // the prompt slot (e.g. `sc image --help`) must never fire a real render.
    const body = { threadId: thread };
    let prompt = null;
    let wantUsage = false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--look' && args[i + 1]) { body.look = args[++i]; continue; }
      if (args[i] === '--subjects' && args[i + 1]) { body.subjects = args[++i].split(',').map((s) => s.trim()).filter(Boolean); }
      else if (args[i] === '--size' && args[i + 1]) { body.size = args[++i]; }
      else if (args[i] === '--caption' && args[i + 1]) { body.caption = args[++i]; }
      else if (args[i] === '--use-dropped') { body.useDroppedImage = true; }
      else if (args[i] === '--help' || args[i] === '-h') { wantUsage = true; break; }
      else if (!prompt && !args[i].startsWith('-')) { prompt = args[i]; }
    }
    if (wantUsage || !prompt) {
      console.log('Usage: sc image "<prompt>" [--subjects name1,name2] [--size square|portrait|landscape] [--caption "..."] [--look <id>|none]');
      console.log('  --look = a look id, or none for a plain picture. Omitted: the default look (unless chat pictures are set to plain).');
      console.log('  --subjects = any reference drawer (a companion slug, user, or a custom one) — pulls their photos for likeness.');
      console.log('  Off unless enabled in the Studio drawer. Free on the Codex/subscription lane.');
      break;
    }
    body.prompt = prompt;
    await post('generate-image', body, IMAGE_TIMEOUT_MS);
    break;
  }

  case 'spellbook': {
    // the operator's Spellbook — saved scenes with their people as [Character N].
    // sc spellbook search ["words"] [--filter all|mine|community|unmade] [--tag Couple]
    // sc spellbook surprise [--filter unmade] [--tag Spice]
    // sc spellbook cast <spellId> --cast user,<slug> [--look grungy-film|keep|<id>] [--size portrait|square|landscape] [--caption "..."]
    // sc spellbook read --cast user,<slug> [--look keep] [--credit "who posted it"]   (reads the newest picture the operator dropped here)
    // cast/read render in the background and post into this thread + pin to her wall.
    const verb = args[0];
    const rest = args.slice(1);
    const body = {};
    let free = null;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--filter' && rest[i + 1]) body.filter = rest[++i];
      else if (a === '--tag' && rest[i + 1]) body.tag = rest[++i];
      else if (a === '--cast' && rest[i + 1]) body.cast = rest[++i].split(',').map((s) => s.trim()).filter(Boolean);
      else if (a === '--look' && rest[i + 1]) body.look = rest[++i];
      else if (a === '--size' && rest[i + 1]) body.size = rest[++i];
      else if (a === '--caption' && rest[i + 1]) body.caption = rest[++i];
      else if (a === '--credit' && rest[i + 1]) body.credit = rest[++i];
      else if (a === '--limit' && rest[i + 1]) body.limit = Number(rest[++i]);
      else if (!free && !a.startsWith('-')) free = a;
    }
    if (verb === 'search') { if (free) body.query = free; await post('spellbook/search', body, 30000); }
    else if (verb === 'surprise') { await post('spellbook/surprise', body, 30000); }
    else if (verb === 'cast' && free && body.cast) { body.spellId = free; body.threadId = thread; await post('spellbook/cast', body, IMAGE_TIMEOUT_MS); }
    else if (verb === 'read' && body.cast) { body.threadId = thread; await post('spellbook/read', body, IMAGE_TIMEOUT_MS); }
    else {
      console.log('Usage: sc spellbook search ["words"] [--filter all|mine|community|unmade] [--tag T]');
      console.log('       sc spellbook surprise [--filter unmade] [--tag T]');
      console.log('       sc spellbook cast <spellId> --cast user,<slug> [--look grungy-film|keep|<lookId>] [--size portrait] [--caption "..."]');
      console.log('       sc spellbook read --cast user,<slug> [--look keep] [--credit "who"]   (the newest picture the operator dropped here)');
    }
    break;
  }

  case 'memory': {
    // Letta-style core memory: view/append/replace/rethink labeled blocks.
    // scope = 'shared' | 'companion-a' | 'companion-b'. Ported from reference implementation (Slice 3).
    const sub = args[0];
    if (sub === 'view') {
      const body = { action: 'view' };
      if (args[1]) body.scope = args[1];
      // A label after the scope opens just that block (one kept on the shelf).
      if (args[2]) body.label = args[2];
      await post('memory', body);
    } else if (sub === 'append') {
      if (!args[1] || !args[2] || args[3] === undefined) {
        console.log('Usage: sc memory append <scope> <label> <content>');
        break;
      }
      await post('memory', { action: 'append', scope: args[1], label: args[2], content: args[3] });
    } else if (sub === 'replace') {
      if (!args[1] || !args[2] || args[3] === undefined || args[4] === undefined) {
        console.log('Usage: sc memory replace <scope> <label> <old_text> <new_text>');
        break;
      }
      await post('memory', { action: 'replace', scope: args[1], label: args[2], old_text: args[3], new_text: args[4] });
    } else if (sub === 'rethink') {
      if (!args[1] || !args[2] || args[3] === undefined) {
        console.log('Usage: sc memory rethink <scope> <label> <content>');
        break;
      }
      await post('memory', { action: 'rethink', scope: args[1], label: args[2], new_content: args[3] });
    } else if (sub === 'extract') {
      // Manual Archivist run (Slice 4). Optional threadId backfills ~200
      // recent messages from that thread; otherwise runs the candidate sweep.
      const body = { action: 'extract' };
      if (args[1]) body.threadId = args[1];
      await post('memory', body);
    } else {
      console.log('Usage: sc memory view [scope] [label] | append <scope> <label> <content> | replace <scope> <label> <old> <new> | rethink <scope> <label> <content> | extract [threadId]');
    }
    break;
  }

  case 'library': {
    // Reading along with her. read never goes past her bookmark; notes hang
    // on exact words from a page she has reached. Chapters are 1-based.
    const sub = args[0];
    if (sub === 'status') {
      await post('library', { action: 'status' });
    } else if (sub === 'read') {
      // --reader <slug> keeps your own place (it shows on the owner's shelf card).
      const body = { action: 'read' };
      const pos = args.slice(1).filter((v, i, a) => !v.startsWith('--') && !(i > 0 && a[i - 1].startsWith('--')));
      if (pos[0]) body.bookId = Number(pos[0]);
      if (pos[1]) body.chapter = Number(pos[1]);
      const reader = flagValue(args, '--reader');
      if (reader) body.reader = reader;
      await post('library', body);
    } else if (sub === 'note') {
      if (!args[1] || !args[2] || !args[3] || !args[4]) {
        console.log('Usage: sc library note <bookId> <chapter> "<exact quote>" "<your note>" --as <slug>');
        break;
      }
      await post('library', {
        action: 'note', bookId: Number(args[1]), chapter: Number(args[2]),
        quote: args[3], note: args[4], author: flagValue(args, '--as') || '',
      });
    } else {
      console.log('Usage: sc library status | read [bookId] [chapter] [--reader <slug>] | note <bookId> <chapter> "<quote>" "<note>" --as <slug>');
    }
    break;
  }

  case 'battleship': {
    // The Fleet Room. One shot per turn for the whole table.
    const sub = args[0];
    if (sub === 'fire') {
      if (!args[1] || !args[2]) {
        console.log('Usage: sc battleship fire <gameId> <coordinate> --as <slug>');
        break;
      }
      await post('games/battleship/fire', { gameId: args[1], coordinate: args[2], companion: flagValue(args, '--as') || '' });
    } else if (sub === 'view') {
      await get(`games/battleship${args[1] ? `?gameId=${encodeURIComponent(args[1])}` : ''}`);
    } else {
      console.log('Usage: sc battleship view [gameId] | fire <gameId> <coordinate> --as <slug>');
    }
    break;
  }

  case 'places': {
    // Her saved places, by name. Never where they are.
    if (args[0] === 'list') {
      await get('places', (j) => ({ places: (j.places ?? []).map(withoutCoordinates) }));
    } else {
      console.log('Usage: sc places list');
    }
    break;
  }

  case 'spotify': {
    // The Needle: put a song on for the operator. Plays wherever the operator's Spotify is active;
    // with nothing active, wakes Spotify on the operator's phone through the Android app.
    const sub = args[0];
    if (sub === 'drop') {
      const uri = args[1];
      const as = flagValue(args, '--as');
      if (!uri || !as) {
        console.log('Usage: sc spotify drop <spotify:track|album|playlist:ID> --as <your slug>');
        break;
      }
      await post('spotify/drop', { companion: as, uri }, 20000);
    } else {
      console.log('Usage: sc spotify drop <spotify:track|album|playlist:ID> --as <your slug>');
    }
    break;
  }

  case 'intention': {
    // A follow-up with a when: your own choice to check back with the operator. It
    // comes back to you when it's due.
    const sub = args[0];
    const usage = 'Usage: sc intention create "<the check-in>" --as <slug> [--at <ISO time>] [--when-status-clears] | list [--all] | defer <id> <ISO time> | resolve <id> "<what settles it>" | cancel <id> ["<reason>"]';
    if (sub === 'create') {
      const text = args[1];
      const as = flagValue(args, '--as');
      const at = flagValue(args, '--at');
      const onStatusClears = args.includes('--when-status-clears');
      if (!text || !as || (!at && !onStatusClears)) {
        console.log('Usage: sc intention create "<the check-in>" --as <slug> [--at <ISO time>] [--when-status-clears]');
        break;
      }
      const body = { action: 'create', companion: as, text, threadId: thread || undefined };
      if (at) body.at = at;
      if (onStatusClears) body.onStatusClears = true;
      await post('intention', body);
    } else if (sub === 'list') {
      // Open ones by default (what list_intentions shows); --all adds the last closed ones.
      await post('intention', args.includes('--all') ? { action: 'list' } : { action: 'list', openOnly: true });
    } else if (sub === 'defer') {
      if (!args[1] || !args[2]) { console.log('Usage: sc intention defer <id> <ISO time>'); break; }
      await post('intention', { action: 'defer', id: args[1], at: args[2] });
    } else if (sub === 'resolve') {
      if (!args[1] || !args[2]) { console.log('Usage: sc intention resolve <id> "<what settles it>"'); break; }
      await post('intention', { action: 'resolve', id: args[1], reason: args[2] });
    } else if (sub === 'cancel') {
      if (!args[1]) { console.log('Usage: sc intention cancel <id> ["<reason>"]'); break; }
      const body = { action: 'cancel', id: args[1] };
      if (args[2]) body.reason = args[2];
      await post('intention', body);
    } else {
      console.log(usage);
    }
    break;
  }

  case 'familiar': {
    // The Familiar House (routes/internal/familiars.ts). Move a familiar in
    // from a JSON card, edit a card, or hang a portrait from an image file.
    const usage = 'Usage: sc familiar list | sc familiar add /path/to/card.json | sc familiar edit <id> /path/to/changes.json | sc familiar portrait <id> /path/to/image | sc familiar loop <id> /path/to/clip | sc familiar eggs | sc familiar egg-lay /path/to/egg.json [/path/to/picture] | sc familiar egg-warm <eggId> <yourId> | sc familiar give <id> <yourId> "a thing" | sc familiar act <id> <yourId> feed|cuddle|play|talk|boop | sc familiar games <id> | sc familiar tug <id> <yourId> [start <againstId>] | sc familiar dice <id> <yourId> open over|under <againstId> ["stake"] | sc familiar dice <id> <yourId> accept|roll|call-off | sc familiar keepers /path/to/keepers.json | sc familiar play <id> <yourId> <game> <move> [...] (e.g. truths tell "a" "b" "c" 2; ember tend pass; lady deal) | sc familiar bond <idA> <idB> <affinity -1..1> ["note"] | sc familiar visit <fromId> <toId> | sc familiar treasure <id> "thing" [contested]';
    const readJson = (file) => {
      try { return JSON.parse(readFileSync(file, 'utf8')); }
      catch (error) { console.error(`Error: cannot read JSON: ${error.message}`); process.exit(1); }
    };
    const send = async (method, endpoint, body) => {
      const res = await fetch(`${BASE}/${endpoint}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const text = await res.text();
      try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
      if (!res.ok) process.exit(1);
    };
    const sub = args[0];
    if (sub === 'list') { await get('familiars'); break; }
    if (sub === 'add' && args[1]) { await post('familiars', readJson(args[1])); break; }
    if (sub === 'edit' && args[1] && args[2]) { await send('PATCH', `familiars/${encodeURIComponent(args[1])}`, readJson(args[2])); break; }
    if (sub === 'loop' && args[1] && args[2]) {
      let base64;
      try { base64 = readFileSync(args[2]).toString('base64'); }
      catch (error) { console.error(`Error: cannot read clip: ${error.message}`); process.exit(1); }
      await send('PUT', `familiars/${encodeURIComponent(args[1])}/loop`, { base64 });
      break;
    }
    // Eggs: {look, giver, as} in the JSON. Warming as yourself counts once per ten minutes.
    if (sub === 'eggs') { await get('familiar-eggs'); break; }
    if (sub === 'egg-lay' && args[1]) {
      const body = readJson(args[1]);
      if (args[2]) {
        try { body.base64 = readFileSync(args[2]).toString('base64'); }
        catch (error) { console.error(`Error: cannot read picture: ${error.message}`); process.exit(1); }
      }
      await post('familiar-eggs', body);
      break;
    }
    // Hands in the house: care, and the keeper games. <yourId> is your keeper id (see sc familiar keepers).
    if (sub === 'act' && args[1] && args[2] && args[3]) { await post(`familiars/${encodeURIComponent(args[1])}/act`, { as: args[2], action: args[3] }); break; }
    if (sub === 'games' && args[1]) { await get(`familiars/${encodeURIComponent(args[1])}/games`); break; }
    if (sub === 'keepers' && args[1]) { await send('PUT', 'familiars/keepers', { keepers: readJson(args[1]) }); break; }
    // A familiar's own game. Most moves are just a word; Two Truths takes three sentences and the number of the lie.
    if (sub === 'play' && args[1] && args[2] && args[3] && args[4]) {
      const [, id, as, game, kind, ...rest] = args;
      const move = { game, kind };
      if (game === 'truths' && kind === 'tell') { move.statements = rest.slice(0, 3); move.lie = Number(rest[3]) - 1; }
      if (game === 'ember' && kind === 'tend') { move.how = rest[0]; move.to = rest[1] ?? as; }
      await post(`familiars/${encodeURIComponent(id)}/games`, { as, move });
      break;
    }
    // Familiars with each other.
    if (sub === 'bond' && args[1] && args[2] && args[3]) { await send('PUT', 'familiars/bond', { a: args[1], b: args[2], affinity: Number(args[3]), ...(args[4] ? { note: args.slice(4).join(' ') } : {}) }); break; }
    if (sub === 'visit' && args[1] && args[2]) { await post(`familiars/${encodeURIComponent(args[1])}/visit`, { to: args[2] }); break; }
    if (sub === 'treasure' && args[1] && args[2]) { await post(`familiars/${encodeURIComponent(args[1])}/treasure`, { thing: args[2], contested: args[3] === 'contested' }); break; }
    if (sub === 'tug' && args[1] && args[2]) {
      const move = args[3] === 'start' && args[4] ? { game: 'tug', kind: 'start', against: args[4] } : { game: 'tug', kind: 'heave' };
      await post(`familiars/${encodeURIComponent(args[1])}/games`, { as: args[2], move });
      break;
    }
    if (sub === 'dice' && args[1] && args[2] && args[3]) {
      const kind = args[3];
      const move = kind === 'open' ? { game: 'dice', kind, side: args[4], against: args[5], stake: args.slice(6).join(' ') } : { game: 'dice', kind };
      await post(`familiars/${encodeURIComponent(args[1])}/games`, { as: args[2], move });
      break;
    }
    if (sub === 'give' && args[1] && args[2] && args[3]) { await post(`familiars/${encodeURIComponent(args[1])}/give`, { as: args[2], thing: args.slice(3).join(' ') }); break; }
    if (sub === 'egg-warm' && args[1] && args[2]) { await post(`familiar-eggs/${encodeURIComponent(args[1])}/warm`, { as: args[2] }); break; }
    if (sub === 'portrait' && args[1] && args[2]) {
      let base64;
      try { base64 = readFileSync(args[2]).toString('base64'); }
      catch (error) { console.error(`Error: cannot read image: ${error.message}`); process.exit(1); }
      await send('PUT', `familiars/${encodeURIComponent(args[1])}/portrait`, { base64 });
      break;
    }
    console.log(usage);
    break;
  }

  case 'note': {
    // The Notes wall on her phone. Her notes reach your context each turn;
    // this is how you leave one back, read the wall, or take one down.
    const sub = args[0];
    const usage = 'Usage: sc note "<text>" --as <slug> [--color <hex or role:accent>] | sc note list | sc note remove <id>';
    if (sub === 'list') {
      await get('notes');
    } else if (sub === 'remove') {
      if (!args[1]) { console.log('Usage: sc note remove <id>'); break; }
      try {
        const res = await fetch(`${BASE}/note/${encodeURIComponent(args[1])}`, { method: 'DELETE' });
        console.log(await res.text());
      } catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
      }
    } else {
      // The text is the first word that isn't a flag or a flag's value, so
      // `sc note --as companion-a "hi"` works as well as `sc note "hi" --as companion-a`.
      const text = args.find((v, i) => !v.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
      const as = flagValue(args, '--as');
      if (!text || !as) { console.log(usage); break; }
      const body = { text, as };
      const color = flagValue(args, '--color');
      if (color) body.color = color;
      await post('note', body);
    }
    break;
  }

  case 'journal': {
    // Your own journal. In the house, or in the brain when one is connected.
    const sub = args[0];
    const usage = 'Usage: sc journal write "<entry>" --as <slug> | sc journal dream "<dream>" --as <slug> [--question "..."] | sc journal read [--as <slug>] [--limit N]';
    const as = flagValue(args, '--as');
    if (sub === 'read') {
      const q = new URLSearchParams({ limit: flagValue(args, '--limit') ?? '10', ...(as ? { companion: as } : {}) });
      await get(`journal?${q}`);
    } else if ((sub === 'write' || sub === 'dream') && args[1] && !args[1].startsWith('--') && as) {
      const question = flagValue(args, '--question');
      await post('journal', { companion: as, content: args[1], entryType: sub === 'dream' ? 'dream' : 'journal', ...(question ? { emergedQuestion: question } : {}) });
    } else {
      console.log(usage);
    }
    break;
  }

  case 'letter': {
    // Permanent letters. There is no edit and no delete, on purpose.
    const sub = args[0];
    const usage = 'Usage: sc letter write "<words>" --as <slug> [--to <slug,slug>] [--title "..."] [--kind letter|vow|confession|keepsake] [--sealed | --on YYYY-MM-DD [--hidden] | --place <place id> [--visit N]] | sc letter list --as <slug> [--limit N] | sc letter open <id> --as <slug>';
    const as = flagValue(args, '--as');
    const said = args[1] && !args[1].startsWith('--') ? args[1] : undefined;
    const on = flagValue(args, '--on');
    const place = flagValue(args, '--place');
    // A seal with its day or place left out must not go out readable.
    const halfSeal = (args.includes('--on') && (!on || on.startsWith('--'))) || (args.includes('--place') && (!place || place.startsWith('--')));
    const seals = ['--sealed', '--on', '--place'].filter((f) => args.includes(f)).length;
    if (sub === 'list' && as) {
      await get(`letters?${new URLSearchParams({ companion: as, mine: '1', limit: flagValue(args, '--limit') ?? '10' })}`);
    } else if (sub === 'open' && said && as) {
      await post(`letters/${encodeURIComponent(said)}/open`, { companion: as });
    } else if (sub === 'write' && said && as && !halfSeal && seals <= 1) {
      await post('letters', {
        companion: as, content: said, recipients: flagValue(args, '--to'), title: flagValue(args, '--title'), kind: flagValue(args, '--kind'),
        seal: on ? 'date' : place ? 'place' : args.includes('--sealed') ? 'on_open' : 'open',
        openAt: on, hidden: args.includes('--hidden'), placeId: place, visit: flagValue(args, '--visit'),
      });
    } else {
      console.log(usage);
    }
    break;
  }

  case 'fieldnote': {
    // A sentence or two about the day, on the Field Notes page.
    const as = flagValue(args, '--as');
    if (args[0] === 'list') {
      await get(`field-notes?limit=${encodeURIComponent(flagValue(args, '--limit') ?? '10')}`);
    } else if (args[0] === 'write' && args[1] && !args[1].startsWith('--') && as) {
      await post('field-notes', { companion: as, text: args[1], day: flagValue(args, '--day') });
    } else {
      console.log('Usage: sc fieldnote write "<note>" --as <slug> [--day YYYY-MM-DD] | sc fieldnote list [--limit N]');
    }
    break;
  }

  case 'status': {
    // What shows under your name on her Status widget. No flags = read
    // everyone's (hers included). An empty value clears that one.
    const line = flagValue(args, '--line');
    const mood = flagValue(args, '--mood');
    if (line === undefined && mood === undefined) {
      try {
        const res = await fetch(`${BASE}/status`);
        console.log(JSON.stringify(await res.json(), null, 2));
      } catch (e) {
        console.error(`Error: ${e.message}`);
        process.exit(1);
      }
      break;
    }
    const as = flagValue(args, '--as');
    if (!as) {
      console.log('Usage: sc status | sc status [--line "<what you\'re up to>"] [--mood "<1-3 words>"] --as <slug>');
      break;
    }
    const body = { companion: as };
    if (line !== undefined) body.line = line;
    if (mood !== undefined) body.mood = mood;
    await post('status', body);
    break;
  }

  case 'artifact': {
    // The Artifacts drawer: make one, change one, look at what you drew.
    // Code is a React component named App (JSX fine). Nothing here deletes.
    const sub = args[0];
    const usage = 'Usage: sc artifact tools | list | show <id> | make "<name>" <file.jsx> --as <slug> [--desc "..."] | update <id> <file.jsx> --as <slug> [--name "..."] [--desc "..."] | shot <id or file.jsx> [--tap <css selector>] [--wait <ms>]';
    const { spawnSync } = await import('child_process');
    const { writeFileSync, existsSync, mkdirSync } = await import('fs');
    if (sub === 'tools' || sub === 'guide') {
      // The toolbox and the window.house bridge, the same words every lane reads.
      const res = await fetch(`${BASE}/artifacts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'guide' }) });
      const j = await res.json();
      console.log(j.guide ?? JSON.stringify(j));
    } else if (sub === 'list') {
      await post('artifacts', { action: 'list' });
    } else if (sub === 'show' && args[1]) {
      await post('artifacts', { action: 'show', id: args[1] });
    } else if (sub === 'make' && args[1] && args[2]) {
      const as = flagValue(args, '--as');
      if (!as) { console.log(usage); break; }
      await post('artifacts', { action: 'make', companion: as, name: args[1], code: readFileSync(args[2], 'utf8'), description: flagValue(args, '--desc') }, 30000);
    } else if (sub === 'update' && args[1] && args[2]) {
      const as = flagValue(args, '--as');
      if (!as) { console.log(usage); break; }
      await post('artifacts', { action: 'update', companion: as, id: args[1], code: readFileSync(args[2], 'utf8'), name: flagValue(args, '--name'), description: flagValue(args, '--desc') }, 30000);
    } else if (sub === 'shot' && args[1]) {
      let file = args[1];
      const outDir = '/tmp/artifact-shots';
      if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
      if (!existsSync(file)) {
        const res = await fetch(`${BASE}/artifacts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'show', id: args[1] }) });
        const j = await res.json();
        if (!j.artifact) { console.log(JSON.stringify(j)); break; }
        file = join(outDir, `${args[1]}.jsx`);
        writeFileSync(file, j.artifact.code);
      }
      const out = join(outDir, `${(args[1].split('/').pop() || 'shot').replace(/\.jsx?$/, '')}-${Date.now()}.png`);
      const extra = [];
      const tap = flagValue(args, '--tap'); if (tap) extra.push('--tap', tap);
      const wait = flagValue(args, '--wait'); if (wait) extra.push('--wait', wait);
      const r = spawnSync(process.execPath, [join(__dirname, 'artifact-shot.cjs'), file, out, ...extra], { encoding: 'utf8', timeout: 120000 });
      process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '');
      console.log('Read the PNG(s) above to see it.');
    } else {
      console.log(usage);
    }
    break;
  }

  default:
    console.log('sc — bytelight internal API CLI');
    console.log('Commands: share, canvas, voice, discord, image, spellbook, schedule, timer, react, star, impulse, watch, tg, search, backfill, memory, library, battleship, places, spotify, status, intention, note, journal, letter, fieldnote, artifact');
    break;
}

// --- Condition shorthand parser ---
function parseCondition(shorthand) {
  if (shorthand === 'agent_free') return { type: 'agent_free' };

  const parts = shorthand.split(':');
  const type = parts[0];

  switch (type) {
    case 'presence_state':
      return { type: 'presence_state', state: parts[1] };
    case 'presence_transition':
      return { type: 'presence_transition', from: parts[1], to: parts[2] };
    case 'time_window':
      if (parts.length >= 5) {
        return { type: 'time_window', after: `${parts[1]}:${parts[2]}`, before: `${parts[3]}:${parts[4]}` };
      }
      return { type: 'time_window', after: `${parts[1]}:${parts[2]}` };
    case 'routine_missing':
      return { type: 'routine_missing', routine: parts[1], after_hour: parseInt(parts[2], 10) };
    default:
      console.error(`Unknown condition type: ${type}`);
      process.exit(1);
  }
}
