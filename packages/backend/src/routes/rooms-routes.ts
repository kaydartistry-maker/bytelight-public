// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Rooms — companion registry + per-thread roster endpoints (Arc C, Slice 2).
 *
 * The picker's future data source. NOTHING reads the roster for prompt
 * assembly or dispatch in this slice; these routes just let the Slice 3 Svelte
 * store read the registry and read/write a thread's roster. Load-path parity:
 * the PUT write is immediately readable back through the GET (both legs prove
 * out here; the frontend hydrate leg lands in Slice 3).
 *
 *   GET /api/companions                 — list all pickable companions
 *   GET /api/threads/:id/roster         — the companions seated in a thread
 *   PUT /api/threads/:id/roster         — replace a thread's roster
 *   POST /api/companions                — move a new companion in (name, emoji,
 *                                         color), seated in Home
 *   PATCH /api/companions/:id           — edit a companion's card (name, bio,
 *                                         status, phone)
 *
 * Schema shape ported from NESTstack's rooms-worker (cindiekinzz-coder, MIT);
 * see migrations/014_companions.sql for the full attribution.
 *
 * Auth is inherited from the parent router at routes/api.ts (the
 * router.use(authMiddleware) boundary). This module mounts AFTER that
 * boundary — like profiles-routes / companion-settings-routes — so every
 * handler below is already authed.
 */

import { Router } from 'express';
import { getThread } from '../services/db.js';
import { getDb } from '../services/db/init.js';
import { getRoutingThread } from '../services/db/routing.js';
import { ensureCompanionBlocks } from '../services/memory-blocks.js';
import { moveInCompanion, MoveInError } from '../services/resident-seed.js';
import { getOwnerSlug, ownerDisplayName } from '../services/db/owner-name.js';
import { syncCardsIntoClaudeMd } from '../services/identity-cards.js';
import {
  listCompanions,
  getThreadRoster,
  setThreadRoster,
  allCompanionsExist,
  updateCompanionCard,
  type CompanionCardUpdate,
} from '../services/db/rooms.js';
import { syncProfileFromCard } from './profiles-routes.js';
import { getLocalBrainId } from '../services/local-brain.js';
import { residentIds } from '../services/residents.js';

// Card fields and how long each may be. The bio is read by a companion's own
// head, so it is allowed room to say something; the rest are one-liners.
const CARD_FIELDS: Record<keyof CompanionCardUpdate, number> = {
  display_name: 80,
  bio: 8000,
  status: 200,
  phone: 40,
  // A cropped photo arrives as a data URL (400px webp, well under a few
  // hundred KB); a gallery or https URL is far shorter. 8 MB keeps us under
  // the 10 MB JSON body limit in server.ts.
  avatar: 8_000_000,
  emoji: 16,
  color: 32,
  // The window clip's address, never the clip itself. Checked below to be an
  // /api/files path, so the card only ever plays a file the house stored.
  window_url: 80,
  // The time-of-day clips (079), held to the same rule as window_url.
  window_morning_url: 80,
  window_afternoon_url: 80,
  window_evening_url: 80,
  window_latenight_url: 80,
  // A sound for each clip (083), the same /api/files rule.
  window_sound_url: 80,
  window_morning_sound_url: 80,
  window_afternoon_sound_url: 80,
  window_evening_sound_url: 80,
  window_latenight_sound_url: 80,
};
const WINDOW_KEYS = new Set(['window_url', 'window_morning_url', 'window_afternoon_url', 'window_evening_url', 'window_latenight_url', 'window_sound_url', 'window_morning_sound_url', 'window_afternoon_sound_url', 'window_evening_sound_url', 'window_latenight_sound_url']);

export function createRoomsRoutes(): Router {
  const router = Router();

  // GET /api/companions — the full pickable registry, picker order.
  router.get('/companions', (_req, res) => {
    try {
      // The owner rides along so the phone seats her by the house's own slug
      // (accents folded) instead of re-deriving it from preferences.
      const name = ownerDisplayName();
      // Phase 1.4: clients filter "who lives here" by the house's own brain,
      // never by a name baked into the client.
      res.json({
        companions: listCompanions(),
        owner: { slug: getOwnerSlug(), name: name === 'the owner' ? 'You' : name },
        localBrainId: getLocalBrainId(),
        residents: residentIds(),
      });
    } catch (err) {
      console.error('Failed to list companions:', err);
      res.status(500).json({ error: 'Failed to list companions' });
    }
  });

  // POST /api/companions — someone new moves in, through the same door as the
  // names typed in the setup wizard. They sit in Home from the start, so the
  // next message there can be answered by them; other rooms are the owner's to
  // seat.
  router.post('/companions', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const short = (v: unknown, max: number): string | null =>
      typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null;
    if (typeof body.display_name !== 'string') {
      res.status(400).json({ error: 'They need a name to move in.' });
      return;
    }
    try {
      const id = moveInCompanion(getDb(), {
        name: body.display_name,
        emoji: short(body.emoji, CARD_FIELDS.emoji),
        color: short(body.color, CARD_FIELDS.color),
      }, getLocalBrainId(), [getOwnerSlug()]);
      const companion = listCompanions().find((c) => c.id === id)!;
      ensureCompanionBlocks([{ slug: id, display_name: companion.display_name }]);
      const home = getRoutingThread();
      if (home) setThreadRoster(home.id, [...getThreadRoster(home.id).map((c) => c.id), id]);
      syncCardsIntoClaudeMd();
      if (companion.emoji) syncProfileFromCard(id, { emoji: companion.emoji });
      res.status(201).json({ companion });
    } catch (err) {
      if (err instanceof MoveInError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('Failed to add companion:', err);
      res.status(500).json({ error: 'Failed to add companion' });
    }
  });

  // PATCH /api/companions/:id — edit the card. Only the fields sent are
  // written; null (or an empty string) clears one. display_name can't be
  // cleared — a companion always has a name.
  router.patch('/companions/:id', (req, res) => {
    try {
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      // The phone's card calls his photo avatar_url; the registry column is
      // avatar. Take either name.
      if ('avatar_url' in body && !('avatar' in body)) body.avatar = body.avatar_url;
      const updates: CompanionCardUpdate = {};
      for (const [key, max] of Object.entries(CARD_FIELDS) as Array<[keyof CompanionCardUpdate, number]>) {
        if (!(key in body)) continue;
        const value = body[key];
        if (value !== null && typeof value !== 'string') {
          res.status(400).json({ error: `${key} must be a string or null` });
          return;
        }
        const trimmed = typeof value === 'string' ? value.trim() : '';
        if (trimmed.length > max) {
          res.status(400).json({ error: `${key} is longer than ${max} characters` });
          return;
        }
        if (WINDOW_KEYS.has(key) && trimmed && !/^\/api\/files\/[0-9a-f-]{36}$/i.test(trimmed)) {
          res.status(400).json({ error: `${key} must be an /api/files address` });
          return;
        }
        if (key === 'display_name' && !trimmed) {
          res.status(400).json({ error: 'display_name cannot be empty' });
          return;
        }
        (updates as Record<string, string | null>)[key] = trimmed || null;
      }
      if (Object.keys(updates).length === 0) {
        res.status(400).json({ error: 'nothing to update (display_name, bio, status, phone, avatar, emoji, color, window_url, window_morning_url, window_afternoon_url, window_evening_url, window_latenight_url, and a sound for each window)' });
        return;
      }
      const companion = updateCompanionCard(req.params.id, updates);
      if (!companion) {
        res.status(404).json({ error: 'Companion not found' });
        return;
      }
      // A changed card reaches CLAUDE.md, so every lane reads the new words.
      if ('bio' in updates || 'display_name' in updates) syncCardsIntoClaudeMd();
      // For the voices that also have a speaker profile (the chat bubbles'
      // name/emoji/photo), keep that copy in step, or the phone's overlay
      // would paint the old emoji/photo back over the one just saved.
      if ('emoji' in updates || 'avatar' in updates) {
        syncProfileFromCard(companion.id, {
          ...('emoji' in updates && updates.emoji ? { emoji: updates.emoji } : {}),
          ...('avatar' in updates ? { image: updates.avatar ?? null } : {}),
        });
      }
      res.json({ companion });
    } catch (err) {
      console.error('Failed to update companion card:', err);
      res.status(500).json({ error: 'Failed to update companion card' });
    }
  });

  // GET /api/threads/:id/roster — companions seated in a thread.
  router.get('/threads/:id/roster', (req, res) => {
    try {
      const thread = getThread(req.params.id);
      if (!thread) {
        res.status(404).json({ error: 'Thread not found' });
        return;
      }
      res.json({ threadId: thread.id, roster: getThreadRoster(thread.id) });
    } catch (err) {
      console.error('Failed to get thread roster:', err);
      res.status(500).json({ error: 'Failed to get thread roster' });
    }
  });

  // PUT /api/threads/:id/roster — replace a thread's roster.
  // Body: { companionIds: string[] }. Must be non-empty; every id must exist.
  router.put('/threads/:id/roster', (req, res) => {
    try {
      const thread = getThread(req.params.id);
      if (!thread) {
        res.status(404).json({ error: 'Thread not found' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const raw = body.companionIds;
      if (!Array.isArray(raw) || !raw.every((x) => typeof x === 'string' && x.trim().length > 0)) {
        res.status(400).json({ error: 'companionIds must be a non-empty array of companion id strings' });
        return;
      }
      // Dedup while preserving intent; an empty roster is not allowed.
      const ids = Array.from(new Set((raw as string[]).map((s) => s.trim())));
      if (ids.length === 0) {
        res.status(400).json({ error: 'roster may not be empty' });
        return;
      }
      if (!allCompanionsExist(ids)) {
        res.status(400).json({ error: 'one or more companionIds do not exist in the companions registry' });
        return;
      }

      const roster = setThreadRoster(thread.id, ids);
      res.json({ threadId: thread.id, roster });
    } catch (err) {
      console.error('Failed to set thread roster:', err);
      res.status(500).json({ error: 'Failed to set thread roster' });
    }
  });

  return router;
}
