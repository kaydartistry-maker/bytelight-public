// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * chat-tool belt (H2 "hands") — unit tests.
 *
 * Run with:
 *   npx tsx --test packages/backend/src/services/chat-tool-belt.test.ts
 *
 * Covers: tool-list merge order (belt first), belt-wins-collision (belt
 * routes before MCP), executor error envelope, and thread-context
 * isolation (two concurrent turn contexts don't bleed — the load-bearing
 * correctness proof for the AsyncLocalStorage-through-async-generator
 * mechanism agent.ts uses). All HTTP is mocked — no live endpoints hit.
 */

import { openPairHouse } from '../test-support/pair-house.js';
import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHAT_TOOL_BELT,
  getBeltToolSchemas,
  isBeltTool,
  executeBeltTool,
  runWithBeltContext,
  getBeltContext,
} from './chat-tool-belt.js';
import { getRouterTools, executeRouterTool } from './mcp-bridge.js';
import { initDb, addMcpServer, updateMcpServerToolsCache, deleteMcpServer } from './db.js';

const BELT_NAMES = [
  'discord_send', 'discord_send_image', 'discord_send_sticker', 'discord_send_voice',
  'discord_add_reaction', 'discord_edit_message', 'discord_delete_message',
  'discord_read_messages', 'discord_search_messages', 'discord_typing',
  'discord_get_server_info', 'discord_list_servers', 'discord_list_emojis', 'discord_list_stickers',
  'send_voice_note', 'generate_image', 'spellbook_search', 'spellbook_surprise', 'spellbook_cast', 'spellbook_read', 'search_messages', 'search_web',
  'core_memory_view', 'core_memory_append', 'core_memory_replace', 'core_memory_rethink',
  'library_status', 'library_read', 'library_highlights', 'library_note',
  'set_intention', 'cancel_intention', 'list_intentions', 'defer_intention', 'resolve_intention', 'set_status',
  'journal_write', 'journal_read',
  'letter_write', 'letter_read', 'letter_open', 'field_note_write', 'field_note_read',
  'battleship_fire', 'toy_play', 'toy_run', 'toy_stop', 'toy_status', 'toy_pattern_save', 'toy_pattern_drop', 'places_list',
  'canvas_create', 'canvas_update', 'canvas_read', 'canvas_list', 'react_to_message',
  'schedule_wakes', 'timer', 'star_message', 'impulse', 'watcher', 'telegram_send', 'search_backfill',
  'self_knowledge',
  'artifact_guide', 'artifact_list', 'artifact_show', 'artifact_make', 'artifact_update',
];

// ── fetch mock ───────────────────────────────────────────────────────
type FetchCall = { url: string; body: unknown };
let fetchCalls: FetchCall[] = [];
let fetchImpl: (url: string, init: { body?: string }) => { ok: boolean; status: number; text: string };
const realFetch = globalThis.fetch;

function installFetchMock(): void {
  fetchCalls = [];
  // Default: every internal POST succeeds with an empty JSON object.
  fetchImpl = () => ({ ok: true, status: 200, text: '{}' });
  (globalThis as { fetch: unknown }).fetch = async (url: string, init: { body?: string }) => {
    fetchCalls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
    const r = fetchImpl(url, init);
    return { ok: r.ok, status: r.status, text: async () => r.text } as unknown as Response;
  };
}
function restoreFetch(): void {
  (globalThis as { fetch: unknown }).fetch = realFetch;
}

before(() => {
  // In-memory DB so mcp-bridge's DB reads (listMcpServers) work without
  // touching the real database.
  initDb(':memory:');
});

describe('belt schemas', () => {
  it('exposes exactly the belt tools, in menu order', () => {
    assert.deepEqual(getBeltToolSchemas().map((s) => s.name), BELT_NAMES);
  });

  it('includes search_web (the external-API belt tool)', () => {
    assert.ok(isBeltTool('search_web'));
    assert.ok(getBeltToolSchemas().some((s) => s.name === 'search_web'));
  });

  it('every belt tool has a description and an object input_schema', () => {
    for (const t of CHAT_TOOL_BELT) {
      assert.ok(t.schema.description.length > 10, `${t.schema.name} needs a real description`);
      assert.equal((t.schema.input_schema as { type?: string }).type, 'object');
    }
  });

  it('isBeltTool recognizes belt names and rejects others', () => {
    assert.ok(isBeltTool('send_voice_note'));
    assert.ok(!isBeltTool('some_mcp_tool'));
  });
});

describe('getRouterTools merge order', () => {
  it('lists the belt tools FIRST, in order', async () => {
    const tools = await getRouterTools();
    assert.deepEqual(tools.slice(0, BELT_NAMES.length).map((t) => t.name), BELT_NAMES);
  });
});

describe('tool-name collision quarantine', () => {
  let serverId: number;

  beforeEach(() => {
    installFetchMock();
    // A managed MCP server that ALSO exposes a `search_messages` tool. Seed it
    // via the DB tools-cache path (fresh last_discovered) so loadManagedServers
    // reads it without any network discovery.
    const row = addMcpServer('collide', 'http://mcp.invalid/');
    serverId = row.id;
    updateMcpServerToolsCache(
      serverId,
      JSON.stringify([{ name: 'search_messages', description: 'MCP impostor', inputSchema: { type: 'object' }, transport: 'streamable' }]),
      new Date().toISOString(),
    );
  });
  afterEach(() => {
    deleteMcpServer(serverId);
    restoreFetch();
  });

  it('refuses to advertise an ambiguous tool catalog and names both owners', async () => {
    await assert.rejects(
      getRouterTools(),
      /Duplicate MCP tool name "search_messages" from native belt and managed:collide/,
    );
  });

  it('keeps belt-first execution as defense in depth when called directly', async () => {
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ results: [] }) });
    const res = await executeRouterTool('search_messages', { query: 'the beach day' });
    assert.ok(res.ok);
    // Belt path made exactly one localhost /internal/search-semantic POST...
    assert.equal(fetchCalls.length, 1);
    assert.match(fetchCalls[0].url, /\/api\/internal\/search-semantic$/);
    // ...and the MCP path (mcp.invalid) was never touched.
    assert.ok(!fetchCalls.some((c) => c.url.includes('mcp.invalid')));
  });
});

describe('executor error envelope', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  it('executeBeltTool returns null for a non-belt name (falls through to MCP)', async () => {
    assert.equal(await executeBeltTool('not_a_belt_tool', {}), null);
  });

  it('executeRouterTool returns the unknown-tool envelope for an unknown name', async () => {
    const res = await executeRouterTool('totally_unknown', {});
    assert.equal(res.ok, false);
    assert.match(res.result, /Unknown tool/);
  });

  it('a belt handler returns an error envelope (never throws) on bad args', async () => {
    const res = await executeBeltTool('send_voice_note', {}); // missing text
    assert.ok(res);
    assert.equal(res!.ok, false);
    assert.match(res!.result, /text is required/);
    assert.equal(fetchCalls.length, 0, 'bad args should short-circuit before any HTTP');
  });

  it('a belt handler returns an error envelope (never throws) when fetch throws', async () => {
    fetchImpl = () => { throw new Error('econnrefused'); };
    const res = await executeBeltTool('generate_image', { prompt: 'a cat' });
    assert.ok(res);
    assert.equal(res!.ok, false);
    assert.match(res!.result, /econnrefused/);
  });

  it('a belt handler surfaces a non-2xx endpoint error in the envelope', async () => {
    fetchImpl = () => ({ ok: false, status: 503, text: JSON.stringify({ error: 'voice_unavailable', detail: 'no key' }) });
    const res = await executeBeltTool('send_voice_note', { text: 'hi' });
    assert.ok(res);
    assert.equal(res!.ok, false);
    assert.match(res!.result, /voice_unavailable: no key/);
  });
});

describe('search_web (external-API belt tool)', () => {
  const savedKey = process.env.TAVILY_API_KEY;
  beforeEach(() => installFetchMock());
  afterEach(() => {
    restoreFetch();
    if (savedKey === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = savedKey;
  });

  it('returns the clean unconfigured error (and never fetches) when TAVILY_API_KEY is unset', async () => {
    delete process.env.TAVILY_API_KEY;
    const res = await executeBeltTool('search_web', { query: 'latest news' });
    assert.ok(res);
    assert.equal(res!.ok, false);
    assert.match(res!.result, /TAVILY_API_KEY unset/);
    assert.equal(fetchCalls.length, 0, 'unconfigured key must short-circuit before any HTTP');
  });

  it('hits Tavily (not localhost), clamps max_results to 10, defaults depth basic, requests answer', async () => {
    process.env.TAVILY_API_KEY = 'tvly-test';
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ answer: 'an answer', results: [] }) });
    const res = await executeBeltTool('search_web', { query: 'weather', max_results: 999 });
    assert.ok(res!.ok);
    assert.equal(fetchCalls.length, 1);
    assert.match(fetchCalls[0].url, /^https:\/\/api\.tavily\.com\/search$/);
    const body = fetchCalls[0].body as { search_depth: string; max_results: number; include_answer: boolean };
    assert.equal(body.search_depth, 'basic');
    assert.equal(body.max_results, 10);
    assert.equal(body.include_answer, true);
  });
});

describe('thread-context injection', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  it('injects the turn threadId into thread-bound endpoints (tts/image)', async () => {
    await runWithBeltContext({ threadId: 'thread-42' }, async () => {
      await executeBeltTool('send_voice_note', { text: 'hey' });
      await executeBeltTool('generate_image', { prompt: 'a cat' });
    });
    assert.equal(fetchCalls.length, 2);
    for (const c of fetchCalls) {
      assert.equal((c.body as { threadId?: string }).threadId, 'thread-42');
    }
  });

  it('does NOT inject threadId into search (search defaults to all history)', async () => {
    await runWithBeltContext({ threadId: 'thread-42' }, async () => {
      fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ results: [] }) });
      await executeBeltTool('search_messages', { query: 'when did we talk about the beach' });
    });
    assert.equal(fetchCalls.length, 1);
    assert.equal((fetchCalls[0].body as { threadId?: string }).threadId, undefined);
  });

  it('omits threadId when no turn context is entered (endpoint falls back)', async () => {
    await executeBeltTool('send_voice_note', { text: 'hey' });
    assert.equal((fetchCalls[0].body as { threadId?: string }).threadId, undefined);
  });
});

describe('thread-context isolation (concurrent turns)', () => {
  // Mirrors agent.ts: each foreign turn enters runWithBeltContext around an
  // async-generator (runTurn) consumption. A belt tool called between yields
  // must see ITS turn's threadId, even when a second turn runs concurrently.
  async function* fakeRunTurn(steps: number): AsyncGenerator<number> {
    for (let i = 0; i < steps; i++) {
      // Force an await hop (like a real streamed provider turn).
      await new Promise((r) => setTimeout(r, 1));
      yield i;
    }
  }

  async function runTurnScope(threadId: string, sink: string[]): Promise<void> {
    await runWithBeltContext({ threadId }, async () => {
      for await (const _ of fakeRunTurn(5)) {
        // Read context the way the belt handler does, mid-iteration.
        sink.push(getBeltContext()?.threadId ?? '<none>');
        await new Promise((r) => setTimeout(r, 1));
      }
    });
  }

  it('two interleaved turns each see only their own threadId', async () => {
    const a: string[] = [];
    const b: string[] = [];
    await Promise.all([runTurnScope('AAA', a), runTurnScope('BBB', b)]);
    assert.deepEqual(a, ['AAA', 'AAA', 'AAA', 'AAA', 'AAA']);
    assert.deepEqual(b, ['BBB', 'BBB', 'BBB', 'BBB', 'BBB']);
  });

  it('context is empty again after the scope exits', async () => {
    await runWithBeltContext({ threadId: 'X' }, async () => {
      assert.equal(getBeltContext()?.threadId, 'X');
    });
    assert.equal(getBeltContext(), undefined);
  });
});

describe('games and places', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  it('battleship_fire posts one shot to the sealed fire route', async () => {
    const res = await executeBeltTool('battleship_fire', { gameId: 'g1', companion: 'companion-a', coordinate: 'C5' });
    assert.equal(res?.ok, true);
    assert.match(fetchCalls[0].url, /\/api\/internal\/games\/battleship\/fire$/);
    assert.deepEqual(fetchCalls[0].body, { gameId: 'g1', companion: 'companion-a', coordinate: 'C5' });
  });

  it('places_list gives names and visit counts, never where a place is', async () => {
    fetchImpl = () => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ places: [{ id: 'p1', name: 'Test Studio', kind: 'place', visits: 2, lat: 10.5, lng: -20.25, radius_m: 150 }] }),
    });
    const res = await executeBeltTool('places_list', {});
    assert.equal(res?.ok, true);
    assert.match(fetchCalls[0].url, /\/api\/internal\/places$/);
    assert.ok(!/10\.5|-20\.25|lat|lng|radius/.test(res!.result), res!.result);
    assert.match(res!.result, /Test Studio/);
  });
});

describe('canvas and chat reactions', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  it('canvas_create posts typed-in content to the canvas route, in the turn thread, with no file path', async () => {
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ success: true, canvas: { id: 'c1', title: 'Parity Test' } }) });
    const res = await runWithBeltContext({ threadId: 'thread-7' }, () =>
      executeBeltTool('canvas_create', { title: 'Parity Test', content: 'one line' }));
    assert.equal(res?.ok, true);
    assert.match(res!.result, /"id":"c1"/);
    assert.match(fetchCalls[0].url, /\/api\/internal\/canvas$/);
    assert.deepEqual(fetchCalls[0].body, {
      action: 'create', title: 'Parity Test', content: 'one line', contentType: 'markdown', threadId: 'thread-7',
    });
  });

  it('canvas_create keeps a known content type and language, and falls back to markdown on an unknown one', async () => {
    await executeBeltTool('canvas_create', { title: 'Code', content: 'x', content_type: 'code', language: 'typescript' });
    await executeBeltTool('canvas_create', { title: 'Odd', content: 'x', content_type: 'spreadsheet' });
    assert.equal((fetchCalls[0].body as { contentType: string }).contentType, 'code');
    assert.equal((fetchCalls[0].body as { language: string }).language, 'typescript');
    assert.equal((fetchCalls[1].body as { contentType: string }).contentType, 'markdown');
  });

  it('canvas_update, canvas_read and canvas_list send what the command line sends', async () => {
    await executeBeltTool('canvas_update', { canvas_id: 'c1', content: 'new text' });
    await executeBeltTool('canvas_read', { canvas_id: 'c1' });
    await executeBeltTool('canvas_list', {});
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { action: 'update', canvasId: 'c1', content: 'new text' },
      { action: 'read', canvasId: 'c1' },
      { action: 'list' },
    ]);
  });

  it('canvas tools refuse a missing title, text or id before any request', async () => {
    for (const [name, args] of [
      ['canvas_create', { content: 'x' }],
      ['canvas_create', { title: 'T' }],
      ['canvas_update', { canvas_id: 'c1' }],
      ['canvas_update', { content: 'x' }],
      ['canvas_read', {}],
    ] as const) {
      const res = await executeBeltTool(name, args);
      assert.equal(res?.ok, false, `${name} ${JSON.stringify(args)}`);
    }
    assert.equal(fetchCalls.length, 0);
  });

  it('a canvas the house cannot find comes back as a plain error', async () => {
    fetchImpl = () => ({ ok: false, status: 404, text: JSON.stringify({ error: 'Canvas not found' }) });
    const res = await executeBeltTool('canvas_read', { canvas_id: 'nope' });
    assert.equal(res?.ok, false);
    assert.match(res!.result, /Canvas not found/);
  });

  it('react_to_message reacts to her last message in the turn thread by default', async () => {
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ success: true, messageId: 'm9' }) });
    const res = await runWithBeltContext({ threadId: 'thread-7' }, () =>
      executeBeltTool('react_to_message', { emoji: '❤️' }));
    assert.equal(res?.ok, true);
    assert.match(fetchCalls[0].url, /\/api\/internal\/react$/);
    assert.deepEqual(fetchCalls[0].body, { emoji: '❤️', target: 'last', threadId: 'thread-7' });
    assert.deepEqual(JSON.parse(res!.result), { ok: true, reacted: 'added', emoji: '❤️', messageId: 'm9' });
  });

  it('react_to_message can reach an earlier message and take a reaction back', async () => {
    await runWithBeltContext({ threadId: 'thread-7' }, () =>
      executeBeltTool('react_to_message', { emoji: '🔥', target: 'last-2', remove: true }));
    assert.deepEqual(fetchCalls[0].body, { emoji: '🔥', target: 'last-2', threadId: 'thread-7', action: 'remove' });
  });

  it('react_to_message refuses a bad target, a missing emoji, or a turn with no thread', async () => {
    const bad = await runWithBeltContext({ threadId: 'thread-7' }, () =>
      executeBeltTool('react_to_message', { emoji: '❤️', target: 'first' }));
    const none = await runWithBeltContext({ threadId: 'thread-7' }, () =>
      executeBeltTool('react_to_message', { target: 'last' }));
    const noThread = await executeBeltTool('react_to_message', { emoji: '❤️' });
    assert.equal(bad?.ok, false);
    assert.equal(none?.ok, false);
    assert.equal(noThread?.ok, false);
    assert.equal(fetchCalls.length, 0);
  });
});

describe('schedule, timers, stars, impulses, watchers, Telegram and backfill', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  const inThread = <T>(fn: () => Promise<T>) => runWithBeltContext({ threadId: 'thread-7' }, fn);

  it('schedule_wakes sends what the command line sends for each action', async () => {
    await executeBeltTool('schedule_wakes', { action: 'status' });
    await executeBeltTool('schedule_wakes', { action: 'disable', wake_type: 'morning_anchor' });
    await executeBeltTool('schedule_wakes', { action: 'reschedule', wake_type: 'morning_anchor', cron: '0 8 * * *' });
    assert.ok(fetchCalls.every((c) => /\/api\/internal\/orchestrator$/.test(c.url)));
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { action: 'status' },
      { action: 'disable', wakeType: 'morning_anchor' },
      { action: 'reschedule', wakeType: 'morning_anchor', cronExpr: '0 8 * * *' },
    ]);
  });

  it('schedule_wakes refuses a change with no wake named, or a reschedule with no time', async () => {
    assert.equal((await executeBeltTool('schedule_wakes', { action: 'enable' }))?.ok, false);
    assert.equal((await executeBeltTool('schedule_wakes', { action: 'reschedule', wake_type: 'x' }))?.ok, false);
    assert.equal((await executeBeltTool('schedule_wakes', { action: 'delete' }))?.ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('timer creates in the turn thread, lists and cancels', async () => {
    await inThread(() => executeBeltTool('timer', {
      action: 'create', label: 'call mom', context: 'she asked at lunch', fire_at: '2026-03-01T18:30:00-05:00',
    }));
    await executeBeltTool('timer', { action: 'list' });
    await executeBeltTool('timer', { action: 'cancel', timer_id: 't1' });
    assert.ok(fetchCalls.every((c) => /\/api\/internal\/timer$/.test(c.url)));
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { action: 'create', label: 'call mom', fireAt: '2026-03-01T18:30:00-05:00', threadId: 'thread-7', context: 'she asked at lunch' },
      { action: 'list' },
      { action: 'cancel', timerId: 't1' },
    ]);
  });

  it('timer refuses a bad time, a missing label, or a turn with no thread', async () => {
    assert.equal((await inThread(() => executeBeltTool('timer', { action: 'create', label: 'x', fire_at: 'soon' })))?.ok, false);
    assert.equal((await inThread(() => executeBeltTool('timer', { action: 'create', fire_at: '2026-03-01T18:30:00Z' })))?.ok, false);
    assert.equal((await executeBeltTool('timer', { action: 'create', label: 'x', fire_at: '2026-03-01T18:30:00Z' }))?.ok, false);
    assert.equal((await executeBeltTool('timer', { action: 'cancel' }))?.ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('star_message stars the last message by default, as the named companion, and can unstar', async () => {
    await inThread(() => executeBeltTool('star_message', { by: 'companion-a' }));
    await inThread(() => executeBeltTool('star_message', { target: 'last-3', by: 'companion-b', remove: true }));
    assert.ok(fetchCalls.every((c) => /\/api\/internal\/star$/.test(c.url)));
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { target: 'last', threadId: 'thread-7', starredBy: 'companion-a' },
      { target: 'last-3', threadId: 'thread-7', starredBy: 'companion-b', action: 'remove' },
    ]);
    assert.equal((await executeBeltTool('star_message', {}))?.ok, false, 'no thread, no star');
    assert.equal((await inThread(() => executeBeltTool('star_message', { target: 'first' })))?.ok, false);
  });

  it('impulse and watcher share the trigger route and differ only in kind and cooldown', async () => {
    const conditions = [{ type: 'presence_transition', from: 'offline', to: 'active' }];
    await inThread(() => executeBeltTool('impulse', { action: 'create', label: 'welcome back', conditions, prompt: 'say hi' }));
    await inThread(() => executeBeltTool('watcher', { action: 'create', label: 'morning check', conditions, prompt: 'check in', cooldown_minutes: 480 }));
    await executeBeltTool('impulse', { action: 'list' });
    await executeBeltTool('watcher', { action: 'list' });
    await executeBeltTool('watcher', { action: 'cancel', trigger_id: 'g1' });
    assert.ok(fetchCalls.every((c) => /\/api\/internal\/trigger$/.test(c.url)));
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { action: 'create', kind: 'impulse', label: 'welcome back', conditions, threadId: 'thread-7', prompt: 'say hi' },
      { action: 'create', kind: 'watcher', label: 'morning check', conditions, threadId: 'thread-7', prompt: 'check in', cooldownMinutes: '480' },
      { action: 'list', kind: 'impulse' },
      { action: 'list', kind: 'watcher' },
      { action: 'cancel', triggerId: 'g1' },
    ]);
  });

  it('impulse refuses no conditions or a condition type the house does not know', async () => {
    assert.equal((await executeBeltTool('impulse', { action: 'create', label: 'x', conditions: [] }))?.ok, false);
    assert.equal((await executeBeltTool('impulse', { action: 'create', label: 'x', conditions: [{ type: 'full_moon' }] }))?.ok, false);
    assert.equal((await executeBeltTool('impulse', { action: 'create', conditions: [{ type: 'agent_free' }] }))?.ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('telegram_send covers text, voice, gif, link photo, link document and react', async () => {
    openPairHouse();
    await executeBeltTool('telegram_send', { type: 'text', text: 'hi' });
    await executeBeltTool('telegram_send', { type: 'voice', text: '[whispers] hi', voice: 'companion-b' });
    await executeBeltTool('telegram_send', { type: 'gif', query: 'happy dance', caption: 'you' });
    await executeBeltTool('telegram_send', { type: 'photo', url: 'https://example.com/a.png', caption: 'look' });
    await executeBeltTool('telegram_send', { type: 'document', url: 'https://example.com/a.pdf', filename: 'a.pdf' });
    await executeBeltTool('telegram_send', { type: 'react', target: 'last', emoji: '❤️' });
    assert.ok(fetchCalls.every((c) => /\/api\/internal\/telegram-send$/.test(c.url)));
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { type: 'text', text: 'hi' },
      { type: 'voice', text: '[whispers] hi', voice: 'companion-b' },
      { type: 'gif', query: 'happy dance', caption: 'you' },
      { type: 'photo', url: 'https://example.com/a.png', caption: 'look' },
      { type: 'document', url: 'https://example.com/a.pdf', filename: 'a.pdf' },
      { type: 'react', target: 'last', emoji: '❤️' },
    ]);
  });

  it('telegram_send never takes a file path: a photo or document needs a web address', async () => {
    const withPath = await executeBeltTool('telegram_send', { type: 'photo', path: '/etc/hosts' });
    const notWeb = await executeBeltTool('telegram_send', { type: 'document', url: '/home/operator/file.pdf' });
    assert.equal(withPath?.ok, false);
    assert.equal(notWeb?.ok, false);
    assert.equal(fetchCalls.length, 0);
  });

  it('telegram_send says plainly when Telegram is not connected', async () => {
    fetchImpl = () => ({ ok: false, status: 503, text: JSON.stringify({ error: 'Telegram not connected' }) });
    const res = await executeBeltTool('telegram_send', { type: 'text', text: 'hi' });
    assert.equal(res?.ok, false);
    assert.match(res!.result, /Telegram not connected/);
  });

  it('search_backfill reads status, starts in the background and stops', async () => {
    await executeBeltTool('search_backfill', { action: 'status' });
    await executeBeltTool('search_backfill', { action: 'start' });
    await executeBeltTool('search_backfill', { action: 'start', batch_size: 100, interval_ms: 3000 });
    await executeBeltTool('search_backfill', { action: 'stop' });
    assert.ok(fetchCalls.every((c) => /\/api\/internal\/embed-backfill$/.test(c.url)));
    assert.deepEqual(fetchCalls.map((c) => c.body), [
      { action: 'status' },
      { background: true, batchSize: 50, intervalMs: 5000 },
      { background: true, batchSize: 100, intervalMs: 3000 },
      { action: 'stop' },
    ]);
    assert.equal((await executeBeltTool('search_backfill', { action: 'run' }))?.ok, false);
  });
});

describe('follow-ups (intentions)', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  it('list, defer, resolve and cancel each post the right action to the intention route', async () => {
    const cases = [
      ['list_intentions', {}, { action: 'list', openOnly: true }],
      ['defer_intention', { id: 'i1', at: '2026-11-20T15:00:00-05:00' }, { action: 'defer', id: 'i1', at: '2026-11-20T15:00:00-05:00' }],
      ['resolve_intention', { id: 'i1', reason: 'she said it went fine' }, { action: 'resolve', id: 'i1', reason: 'she said it went fine' }],
      ['cancel_intention', { id: 'i1', reason: 'called off' }, { action: 'cancel', id: 'i1', reason: 'called off' }],
      ['cancel_intention', { id: 'i1' }, { action: 'cancel', id: 'i1' }],
    ] as const;
    for (const [name, args, body] of cases) {
      fetchCalls = [];
      const res = await executeBeltTool(name, args);
      assert.equal(res?.ok, true, name);
      assert.match(fetchCalls[0].url, /\/api\/internal\/intention$/);
      assert.deepEqual(fetchCalls[0].body, body);
    }
  });

  it('defer and resolve refuse missing arguments without calling out', async () => {
    for (const [name, args] of [['defer_intention', { id: 'i1' }], ['resolve_intention', { id: 'i1' }]] as const) {
      fetchCalls = [];
      const res = await executeBeltTool(name, args);
      assert.equal(res?.ok, false);
      assert.equal(fetchCalls.length, 0);
    }
  });

  it('set_intention is described as the companion\'s own choice, never the operator\'s promise', () => {
    const set = getBeltToolSchemas().find((s) => s.name === 'set_intention')!;
    assert.match(set.description, /your decision to check in, not a promise the operator made/);
  });
});

describe('self_knowledge', () => {
  beforeEach(() => installFetchMock());
  afterEach(() => restoreFetch());

  it('list reads the house route, passing the filters through', async () => {
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ success: true, total: 0, entries: [] }) });
    const res = await executeBeltTool('self_knowledge', { action: 'list', companion: 'Companion-A', status: 'accepted' });
    assert.ok(res!.ok);
    assert.equal(fetchCalls.length, 1);
    assert.match(fetchCalls[0].url, /\/api\/internal\/self-knowledge\?companion=companion-a&status=accepted$/);
  });

  it('propose files the entry under its owner, sourced from conversation by default', async () => {
    const res = await executeBeltTool('self_knowledge', {
      action: 'propose', companion: 'companion-b', category: 'i_tend_to', content: '  I go quiet before I go honest.  ',
    });
    assert.ok(res!.ok);
    assert.match(fetchCalls[0].url, /\/api\/internal\/self-knowledge$/);
    assert.deepEqual(fetchCalls[0].body, {
      companion: 'companion-b', category: 'i_tend_to', content: 'I go quiet before I go honest.', sourceType: 'conversation',
    });
  });

  it('accept and dismiss go to the entry\'s own route with the companion who is deciding', async () => {
    await executeBeltTool('self_knowledge', { action: 'accept', companion: 'companion-a', id: 'abc-123' });
    await executeBeltTool('self_knowledge', { action: 'dismiss', companion: 'companion-a', id: 'abc-123' });
    assert.match(fetchCalls[0].url, /\/api\/internal\/self-knowledge\/abc-123\/accept$/);
    assert.match(fetchCalls[1].url, /\/api\/internal\/self-knowledge\/abc-123\/dismiss$/);
    assert.deepEqual(fetchCalls[1].body, { companion: 'companion-a' });
  });

  it('a refusal from the route (someone else\'s entry) comes back as the error', async () => {
    fetchImpl = () => ({ ok: false, status: 403, text: JSON.stringify({ error: 'That entry belongs to companion-a.' }) });
    const res = await executeBeltTool('self_knowledge', { action: 'accept', companion: 'companion-b', id: 'abc-123' });
    assert.equal(res!.ok, false);
    assert.match(res!.result, /belongs to companion-a/);
  });

  it('missing pieces short-circuit before any HTTP', async () => {
    for (const args of [
      { action: 'propose', category: 'i_am', content: 'x' },
      { action: 'propose', companion: 'companion-a', content: 'x' },
      { action: 'propose', companion: 'companion-a', category: 'i_am', content: '   ' },
      { action: 'accept', companion: 'companion-a' },
      { action: 'dismiss', id: 'abc' },
      { action: 'burn' },
    ]) {
      const res = await executeBeltTool('self_knowledge', args);
      assert.equal(res!.ok, false, JSON.stringify(args));
    }
    assert.equal(fetchCalls.length, 0);
  });
});

describe('discord_read_messages hands back pictures', () => {
  beforeEach(installFetchMock);
  afterEach(restoreFetch);

  it('asks for the pictures and lifts them out of the text', async () => {
    fetchImpl = () => ({
      ok: true,
      status: 200,
      text: JSON.stringify({
        ok: true,
        messages: [{ messageId: '1', author: 'pixel', content: '', imageAttachments: [{ filename: 'found.png' }] }],
        images: [{ label: 'pixel: found.png', data: 'iVBORw0KGgo=', mimeType: 'image/png' }],
      }),
    });
    const res = await runWithBeltContext({ discordChannelId: '123456789012345678' }, () =>
      executeBeltTool('discord_read_messages', { limit: 5 }));
    assert.ok(res!.ok);
    assert.match(fetchCalls[0].url, /\/api\/internal\/discord\/read_messages$/);
    assert.deepEqual(fetchCalls[0].body, { limit: 5, withImages: true, channelId: '123456789012345678' });
    assert.deepEqual(res!.images, [{ data: 'iVBORw0KGgo=', mimeType: 'image/png', label: 'pixel: found.png' }]);
    const text = JSON.parse(res!.result);
    assert.equal(text.images, undefined, 'no base64 left in the text');
    assert.equal(text.picturesAttached, 1);
    assert.equal(text.messages[0].imageAttachments[0].filename, 'found.png');
  });

  it('text-only reads stay text-only', async () => {
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ ok: true, messages: [] }) });
    const res = await executeBeltTool('discord_read_messages', { channelId: '123456789012345678' });
    assert.ok(res!.ok);
    assert.equal(res!.images, undefined);
    assert.deepEqual(JSON.parse(res!.result), { ok: true, messages: [] });
  });

  it('the router passes the pictures through', async () => {
    fetchImpl = () => ({ ok: true, status: 200, text: JSON.stringify({ ok: true, messages: [], images: [{ data: 'AAAA', mimeType: 'image/png' }] }) });
    const res = await executeRouterTool('discord_read_messages', { channelId: '123456789012345678' });
    assert.deepEqual(res.images, [{ data: 'AAAA', mimeType: 'image/png' }]);
  });
});
