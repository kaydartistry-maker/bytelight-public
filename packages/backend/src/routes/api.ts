// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { Router } from 'express';

// Middleware
import { authMiddleware } from '../middleware/auth.js';

// Services
import { getRecentAuditEntries } from '../services/audit.js';
import { listSessionHistory } from '../services/db.js';

// Config
import { getBytelightConfig } from '../config.js';

// Route modules
import { createPublicRoutes } from './public-routes.js';
import ccRoutes from './cc-routes.js';
import { createPreferencesRoutes } from './preferences-routes.js';
import { createProfilesRoutes } from './profiles-routes.js';
import { createMoveInRoutes } from './move-in-routes.js';
import { createHouseAppsRoutes } from './house-apps-routes.js';
import { createAppSettingsRoutes } from './app-settings-routes.js';
import { createThemeAssetsRoutes } from './theme-assets-routes.js';
import { createCompanionSettingsRoutes } from './companion-settings-routes.js';
import { createRoomsRoutes } from './rooms-routes.js';
import { createChatRoutes } from './chat-routes.js';
import { createFilesRoutes } from './files-routes.js';
import { createCanvasRoutes } from './canvas-routes.js';
import { createPushRoutes } from './push-routes.js';
import { createOrchestratorRoutes } from './orchestrator-routes.js';
import { createDiscordRoutes } from './discord-routes.js';
import { createMindRoutes } from './mind-routes.js';
import { createMindShareRoutes } from './mind-share-routes.js';
import { createMemoryRoutes } from './memory-routes.js';
import journalRouter from './journal.js';
import lettersRouter from './letters.js';
import placesRouter from './places.js';
import notesRouter from './notes.js';
import artifactsRouter from './artifacts.js';
import artifactDataRouter from './artifact-data.js';
import familiarsRouter from './familiars.js';
import familiarEggsRouter from './familiar-eggs.js';
import fieldNotesRouter from './field-notes.js';
import toysRouter from './toys.js';
import statusesRouter from './statuses.js';
import spotifyRouter from './spotify.js';
import needleRouter from './needle.js';
import treehouseRouter from './treehouse.js';
import compactionsRouter from './compactions.js';
import { createSelfKnowledgeRoutes } from './self-knowledge-routes.js';
import { createXrayRoutes } from './xray-routes.js';
import { createStickerRoutes } from './stickers-routes.js';
import runtimeAdminRoutes from './runtime-admin.js';
import messagesRouter from './messages.js';
import modelsRouter from './models.js';
import codexAuthRouter from './codex-auth.js';
import usageRouter from './usage.js';
import starredRouter from './starred.js';
import libraryRouter from './library.js';
import storyShelfRouter from './story-shelf.js';
import coldOpenRouter from './cold-open.js';
import bookClubRouter from './library-book-club.js';
import theaterRouter from './theater.js';
import { createEarRoutes } from './theater-ear.js';
import emojiRouter from './emojis.js';
import studioRouter from './studio.js';
import spellbookRouter from './spellbook.js';
import gifRouter from './gif.js';
import mcpServersRouter from './mcp-servers.js';
import secretsRouter from './secrets.js';
import cardsRouter from './cards.js';
import battleshipRouter from './battleship.js';
import doublesRouter from './doubles.js';

// ============================================================================
// API Router Composition
// ============================================================================

const router = Router();

// ----------------------------------------------------------------------------
// 1. Public routes (no auth required)
// ----------------------------------------------------------------------------
router.use(createPublicRoutes());

// ----------------------------------------------------------------------------
// 2. Internal routes are NOT here: they listen on their own loopback port
// (server.internal_port, internal-server.ts) that nothing fronts.
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// 2b. The Theater's Ear (browser extension): no cookie session, its own
// bearer token instead (routes/theater-ear.ts). Only status, heard lines,
// clock reports, a probe, and the one-time pairing claim.
// ----------------------------------------------------------------------------
router.use('/theater-ear', createEarRoutes());

// ----------------------------------------------------------------------------
// 3. Auth boundary (all routes below require authentication)
// ----------------------------------------------------------------------------
router.use(authMiddleware);

// ----------------------------------------------------------------------------
// 4. Command Center (feature-flagged)
// ----------------------------------------------------------------------------
router.use('/cc', (req, res, next) => {
  if (!getBytelightConfig().command_center.enabled) {
    res.status(404).json({ error: 'Command Center is disabled' });
    return;
  }
  next();
}, ccRoutes);

// ----------------------------------------------------------------------------
// 5. Protected concern routers
// ----------------------------------------------------------------------------
router.use(createPreferencesRoutes());
// Speaker profiles (companion-a/companion-b/user/fallback avatars + names) — ported from
// Thornvale. Sits with the other user-facing settings routers.
router.use(createProfilesRoutes());
// Moving in: the first-open screens of a brand new house (move-in-routes.ts).
router.use(createMoveInRoutes());
// Which apps are on, one switch each (house-apps-routes.ts).
router.use(createHouseAppsRoutes());
// App-settings sync (Slice 8): the phone's look, house settings, fonts and
// Closet across devices. Behind authMiddleware above, beside its neighbours.
router.use(createAppSettingsRoutes());
// The picture library her glass picks from (theme-assets-routes.ts).
router.use(createThemeAssetsRoutes());
// Doubles & Dice in the Games room (doubles.ts): rounds, the d20, her bag.
router.use(doublesRouter);
// Companion settings — thread-override routes powering the chat-header
// model pill (Slice 5a resurrection). Tag position: directly after
// createPreferencesRoutes(), after authMiddleware above
// (stable-pre-rollback-2026-06-20 api.ts:71-72) — same relative slot here.
router.use(createCompanionSettingsRoutes());
// Rooms — companion registry + per-thread roster (Arc C Slice 2). Read/write
// plumbing for the Slice 3 picker; nothing reads the roster for dispatch yet.
// Mounted after authMiddleware above, beside its sibling
// companion-facing routers.
router.use(createRoomsRoutes());
router.use(createChatRoutes());
router.use(createFilesRoutes());
router.use(messagesRouter);
// Codex (ChatGPT OAuth) auth flow — tag position: directly after
// messagesRouter, after authMiddleware (Slice 3c port).
router.use(codexAuthRouter);

// Diagnostics: audit log
router.get('/audit', (req, res) => {
  try {
    const { limit } = req.query;
    const entries = getRecentAuditEntries(limit ? parseInt(limit as string, 10) : 50);
    res.json({ entries });
  } catch (error) {
    console.error('Error fetching audit log:', error);
    res.status(500).json({ error: 'Failed to fetch audit log' });
  }
});

// Diagnostics: session lifecycle log (real session_history rows, newest-first).
// Per-turn cost/token rows are owned by the Usage tab (usage_events); each
// session here carries their per-session totals (see listSessionHistory).
router.get('/sessions', (req, res) => {
  try {
    const { limit } = req.query;
    const sessions = listSessionHistory(limit ? parseInt(limit as string, 10) : 50);
    res.json({ sessions });
  } catch (error) {
    console.error('Error fetching sessions:', error);
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

router.use(createCanvasRoutes());
router.use(createPushRoutes());
router.use(createOrchestratorRoutes());
router.use(createDiscordRoutes());
router.use(createMindRoutes());
// The Mind console's two hand-pressed sends into the house: a brain thread
// as a Command Center task, a feeling/note/journal as a card in the home chat.
router.use(createMindShareRoutes());
// Memory Blocks — authenticated Letta-style core-memory API powering the
// Settings → Memory panel (Slice 2). Mounted beside
// createMindRoutes, after authMiddleware above.
router.use(createMemoryRoutes());
// Self-Knowledge — authenticated living-identity API powering the Settings →
// Self-Knowledge panel (Wave 2, Slice 3; four-drawer design is Annie's).
// Mounted after authMiddleware above.
router.use(createSelfKnowledgeRoutes());
router.use('/journal', journalRouter);
router.use('/letters', lettersRouter);
// places: her saved places and the arrivals she confirmed (Portals). Companions see names only, at /api/internal/places. After authMiddleware.
router.use('/places', placesRouter);
// Sticky notes — the phone's Notes app. Companions use
// /api/internal/note(s). Mounted after authMiddleware above.
router.use('/notes', notesRouter);
// Artifacts — interactive React components for the phone's Artifacts app.
// Self-prefixed at /artifacts; mounted after authMiddleware above.
router.use(artifactsRouter);
// Each artifact's own saved space, for the phone's bridge (routes/artifact-data.ts).
router.use(artifactDataRouter);
// The Familiar House: the owner's familiars, their rooms and the diary.
// Moving in happens at /api/internal/familiars. After authMiddleware.
router.use('/familiars', familiarsRouter);
// The Familiar House's eggs: bring one, warm it, open it when it is ready.
router.use('/familiar-eggs', familiarEggsRouter);
// Field Notes — read-only page of the companions' daily notes.
// Companions write via /api/internal/field-notes. After authMiddleware.
router.use('/field-notes', fieldNotesRouter);

// The owner's toy, for the screens that don't hold it. After authMiddleware.
router.use('/toys', toysRouter);
// Statuses — the phone's Status widget and lock-screen card read here, her
// status sheet writes /api/status/me. Companions set theirs via
// /api/internal/status. After authMiddleware.
router.use('/status', statusesRouter);
// Spotify — the phone's Spotify app: reads and presses
// through the operator's Spotify MCP server. Mounted after authMiddleware above.
// The Needle's report line (the Android app saying a dropped song landed)
// sits in its own router ahead of it; companions drop through
// /api/internal/spotify/drop.
router.use('/spotify/needle', needleRouter);
router.use('/spotify', spotifyRouter);
// The Treehouse — the companions' read-only room. Read
// routes only; companions post via /api/internal/treehouse-post. Mounted after
// authMiddleware above.
router.use(treehouseRouter);
// Compactions — every squash the lanes have had, kept on a shelf of the
// house's own. Read only; Memory app, Compactions tab.
router.use('/compactions', compactionsRouter);
// The Library — the phone's reading room (Gutenberg shelf, reader, bookmarks).
// The Book Club — rounds of pitches and votes inside the Library. Her door;
// the companions pitch and vote through /api/internal/library/book-club.
router.use('/library/book-club', bookClubRouter);
router.use('/library', libraryRouter);
// The Story Shelf — choose-your-own-path books the companions write and run
// (/api/story-shelf). The phone shows it as a shelf inside the Library. Her
// door only; the companions write through /api/internal/story-shelf. After
// authMiddleware above (the router also carries its own). Page turns reach
// req.app.locals.agentService, set in server.ts.
// Cold Open (improv on the shelf) answers before the shelf's own routes (routes/cold-open.ts).
router.use(coldOpenRouter);
router.use('/story-shelf', storyShelfRouter);
// The Theater — your companions on the couch while she watches something on
// her TV: nights, subtitles, the clock, couch talk. Her door only; the
// companions read the clock through /api/internal/theater.
router.use('/theater', theaterRouter);
router.use(createXrayRoutes());
router.use(createStickerRoutes());
// Custom emojis and emoji packs (ported from full-sweep). /api/emojis.
router.use('/emojis', emojiRouter);
router.use(usageRouter);
router.use(starredRouter);

// Studio — image-generation settings, reference drawers, and gallery
// (ported from Thornvale/Sidney). Authed via authMiddleware above.
router.use(studioRouter);
// Spellbook — drop a picture, cast yourselves into it.
router.use(spellbookRouter);

// GIF Studio — authenticated ffmpeg editing pipeline.
router.use(gifRouter);

// Managed MCP servers — registry CRUD + test/discover (ported from the
// upstream fork, Apache 2.0). Authed via authMiddleware above.
router.use(mcpServersRouter);

// BYOK secrets store — DB-backed API keys/tokens (list/reveal/set/clear).
// Authed via authMiddleware above (Slice 2a).
router.use(secretsRouter);

// Phase 2 Step 3 — multi-provider model catalog. Catalog endpoint returns
// the union of Claude + (when configured) Ollama models. Status endpoint
// surfaces routing mode + provider connectivity for the Settings UI.
// (Slice 3c port; tag mounted after mcpServersRouter + usageRouter — same
// relative slot here, before main's post-rollback runtimeAdminRoutes.)
router.use(modelsRouter);

// Runtime health / SDK-refresh card (light
// path, no agent.ts touch). Self-prefixed at /runtime; sits below
// authMiddleware above, so both GET /runtime/health and
// POST /runtime/update-sdk require auth.
router.use(runtimeAdminRoutes);

// The Card Room — the phone's Games app (/api/games/cards). Inside api.ts,
// after authMiddleware above, so the card art inherits the session gate.
// Companion table talk reaches req.app.locals.agentService, set in server.ts.
router.use('/games/cards', cardsRouter);
// The Fleet Room — Battleship against the companions (/api/games/battleship).
// After authMiddleware above; the companions' sealed fire lane is
// /api/internal/games/battleship.
router.use('/games/battleship', battleshipRouter);

// Unknown /api paths answer a JSON 404. Without this they fell through to the
// Svelte SPA fallback (server.ts app.get('*')) and came back 200 + index.html,
// so a client asking for a route this build doesn't have got a page instead of
// a miss — the React phone app's json() parse threw and took whole screens
// down with it. Mounted last, after every router above.
router.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ============================================================================
// Export
// ============================================================================

export default router;
