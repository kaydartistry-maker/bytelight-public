// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Studio routes — the authed data surface behind the Studio app.
// Covers: image-gen settings, reference drawers, and gallery.

import { codexModelForRun } from '@bytelight/shared';
import { Router } from 'express';
import multer from 'multer';
import { basename, extname, join } from 'path';
import { existsSync } from 'fs';
import { getConfig, setConfig, getThread, getDb, softDeleteMessage } from '../services/db.js';
import { deleteFile, saveFile } from '../services/files.js';
import { listCompanions, updateCompanionCard, type CompanionCardUpdate } from '../services/db/rooms.js';
import { registry } from '../services/registry.js';
import {
  getImageGenSettings,
  monthlyImageSpendUsd,
  listDrawers,
  createDrawer,
  renameDrawer,
  deleteDrawer,
  isValidSubject,
  listReferences,
  saveReference,
  deleteReference,
  saveOneOffReference,
  listGallery,
  getGalleryMeta,
  deleteGalleryItem,
  generateImage,
  recordGalleryMeta,
  galleryDimensions,
  startGenerateJob,
  getJobStatus,
  listImageJobs,
  ImageGenError,
  REFS_DIR,
  GALLERY_DIR,
  openartCall,
  collectFormProps,
  openartRefLimit,
  parseFirstJson,
  parseSettingPicks,
} from '../services/image-gen.js';
import { getOpenArtCatalog, isPriceRefusal, readClipChoices, readClipPrice, type ClipChoices, type OpenArtMedia } from '../services/openart-catalog.js';
import { getMageCatalog } from '../services/mage.js';
import { missingLookNote, resolveCreateLook } from '../services/spellbook-store.js';
import { StudioPromptError, enhanceInstruction, isSoundEnhanceRoom, parsePromptGame, promptGameInstruction, soundEnhanceInstruction } from '../services/studio-prompts.js';
import { applyWordSubjects, deleteDrawerDescription, listDrawerDescriptions, saveDrawerDescription } from '../services/drawer-descriptions.js';
import { lookLine } from '../services/spellbook.js';
import { sendPictureFile } from '../services/image-thumbs.js';
import { OPENART_TEXT_TOOLS, openartTextCall, parseSoundSetup, priceOpenArtSound, priceVideoSound, startSoundJob } from '../services/studio-sound.js';
import { estimateEleven, listStudioVoices, planElevenMusic } from '../services/studio-sound-elevenlabs.js';
import { LAB_ROOMS } from '../services/studio-sound-lab.js';
import { cleanHiddenVoices, designPreviews, listDesignedVoices, previewFor, readAccountVoices, remixPreviews, saveDesignedVoice, voiceDisplayName, type DesignedVoice } from '../services/studio-sound-voices.js';
import { auditionRun, auditionState, quoteAudition, samplePath, startAudition } from '../services/studio-sound-audition.js';
import type { VoiceService } from '../services/voice.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function refUrl(slug: string, filename: string): string {
  return `/api/studio/refs/${slug}/${encodeURIComponent(filename)}`;
}

// ─── Settings ────────────────────────────────────────────────────────

router.get('/studio/settings', async (_req, res) => {
  try {
    const settings = getImageGenSettings();
    const monthlySpendUsd = await monthlyImageSpendUsd();
    res.json({ settings, monthlySpendUsd });
  } catch (error) {
    console.error('[studio] settings read error:', error);
    res.status(500).json({ error: 'Failed to read Studio settings' });
  }
});

router.put('/studio/settings', (req, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const writes: Array<[string, string]> = [];

    if ('enabled' in b) writes.push(['image_gen.enabled', b.enabled ? 'true' : 'false']);
    if ('chat_wears_look' in b) writes.push(['image_gen.chat_wears_look', b.chat_wears_look ? 'true' : 'false']);
    if ('backend' in b) {
      const v = String(b.backend);
      if (!['codex', 'openai', 'cloudflare', 'antigravity', 'openart', 'mage'].includes(v)) { res.status(400).json({ error: 'backend must be codex, openai, cloudflare, antigravity, openart, or mage' }); return; }
      writes.push(['image_gen.backend', v]);
    }
    if ('size' in b) {
      const v = String(b.size);
      if (!['square', 'portrait', 'landscape'].includes(v)) { res.status(400).json({ error: 'invalid size' }); return; }
      writes.push(['image_gen.size', v]);
    }
    if ('quality' in b) {
      const v = String(b.quality);
      if (!['auto', 'low', 'medium', 'high'].includes(v)) { res.status(400).json({ error: 'invalid quality' }); return; }
      writes.push(['image_gen.quality', v]);
    }
    if ('openai_model' in b) writes.push(['image_gen.openai_model', String(b.openai_model)]);
    if ('openai_api_key' in b) writes.push(['image_gen.openai_api_key', String(b.openai_api_key)]);
    if ('antigravity_model' in b) writes.push(['image_gen.antigravity_model', String(b.antigravity_model)]);
    if ('openart_model' in b) writes.push(['image_gen.openart_model', String(b.openart_model)]);
    if ('mage_model' in b) writes.push(['image_gen.mage_model', String(b.mage_model)]);
    if ('monthly_budget_usd' in b) {
      const n = Number(b.monthly_budget_usd);
      if (Number.isNaN(n) || n < 0) { res.status(400).json({ error: 'monthly_budget_usd must be a non-negative number' }); return; }
      writes.push(['image_gen.monthly_budget_usd', String(n)]);
    }

    for (const [k, v] of writes) setConfig(k, v);
    res.json({ success: true, settings: getImageGenSettings() });
  } catch (error) {
    console.error('[studio] settings write error:', error);
    res.status(500).json({ error: 'Failed to update Studio settings' });
  }
});

// ─── OpenArt live catalog ───────────────────────────────────────────
// The model sheet reads this: OpenArt's own list with real prices, plus the
// plan and credit balance. Cached ten minutes on the server; ?refresh=1
// forces a fresh read. Free calls only (model list + account), no credits.

// Mage: the picture models her key can use, with prices and her Gems.
router.get('/studio/mage/catalog', async (_req, res) => {
  res.json(await getMageCatalog());
});

router.get('/studio/openart/catalog', async (req, res) => {
  const quickCall = (name: string, args: Record<string, unknown>) => openartCall(name, args, { timeoutMs: 30_000 });
  const catalog = await getOpenArtCatalog(quickCall, { force: req.query.refresh === '1' });
  res.json(catalog);
});

// How many reference pictures one model/mode takes, and for video the lengths
// and qualities it offers, read from its form.
// Free call. Cached for the life of the process (forms rarely change).
const refLimitCache = new Map<string, { maxRefs: number; startFrameOnly: boolean; clip: ClipChoices | null }>();
router.get('/studio/openart/limits', async (req, res) => {
  const model = String(req.query.model || '');
  const mode = String(req.query.mode || '');
  if (!model || !mode) { res.status(400).json({ error: 'model and mode are required' }); return; }
  const key = `${model}|${mode}`;
  const hit = refLimitCache.get(key);
  if (hit) { res.json({ model, mode, ...hit }); return; }
  try {
    // Same reading as generation: follow $ref / allOf / oneOf branches, so
    // element2video forms (discriminated unions) report their real limit.
    const form = parseFirstJson(await openartCall('openart_model_form_get', { model, mode }, { timeoutMs: 30_000 }));
    const { props } = collectFormProps(form, mode);
    const limits = {
      maxRefs: openartRefLimit(props),
      startFrameOnly: !props.visualReferences && !!props.startFrame,
      clip: mode.endsWith('2video') ? readClipChoices(props) : null,
    };
    refLimitCache.set(key, limits);
    res.json({ model, mode, ...limits });
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not read the model form' });
  }
});

// OpenArt's own price for a clip at the length and quality picked. Free call.
router.get('/studio/openart/price', async (req, res) => {
  const model = String(req.query.model || '');
  const mode = String(req.query.mode || '');
  if (!model || !mode) { res.status(400).json({ error: 'model and mode are required' }); return; }
  const seconds = Number(req.query.seconds);
  const quality = typeof req.query.quality === 'string' ? req.query.quality : '';
  try {
    const text = await openartCall('openart_model_cost', {
      model, mode,
      params: { ...(seconds ? { duration: seconds } : {}), ...(quality ? { resolution: quality } : {}) },
    }, { timeoutMs: 30_000 });
    const price = readClipPrice(parseFirstJson(text), model, mode);
    res.json(price.credits === null && isPriceRefusal(text) ? { ...price, refused: true } : price);
  } catch (error) {
    if (error instanceof Error && isPriceRefusal(error.message)) {
      res.json({ credits: null, balance: null, affordable: null, refused: true });
      return;
    }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not read the price' });
  }
});

// Starred OpenArt models live in house config, so every device sees the same
// stars without waiting on the Settings Apply/Sync flow.
function getOpenArtFavorites(): string[] {
  try {
    const arr = JSON.parse(getConfig('studio.openart_favorites') || '[]');
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  } catch { return []; }
}

router.get('/studio/openart/favorites', (_req, res) => {
  res.json({ favorites: getOpenArtFavorites() });
});

router.put('/studio/openart/favorites', (req, res) => {
  const raw = (req.body as { favorites?: unknown })?.favorites;
  if (!Array.isArray(raw)) { res.status(400).json({ error: 'favorites must be an array of model ids' }); return; }
  const clean = [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 120))].slice(0, 200);
  setConfig('studio.openart_favorites', JSON.stringify(clean));
  res.json({ favorites: clean });
});

// Hearted gallery creations, by filename, in house config like the model
// stars, so every device sees the same hearts.
function getGalleryFavorites(): string[] {
  try { return cleanGalleryFavorites(JSON.parse(getConfig('studio.gallery_favorites') || '[]')); } catch { return []; }
}

router.get('/studio/gallery/favorites', (_req, res) => {
  res.json({ favorites: getGalleryFavorites() });
});

router.put('/studio/gallery/favorites', (req, res) => {
  const raw = (req.body as { favorites?: unknown })?.favorites;
  if (!Array.isArray(raw)) { res.status(400).json({ error: 'favorites must be an array of gallery file names' }); return; }
  const clean = cleanGalleryFavorites(raw);
  setConfig('studio.gallery_favorites', JSON.stringify(clean));
  res.json({ favorites: clean });
});

// ─── Folders (for organizing gallery) ────────────────────────────────

// Folders stored in config as JSON
function getStudioFolders(): Array<{ id: string; name: string }> {
  const raw = getConfig('studio.folders');
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string') : [];
  } catch {
    return [];
  }
}

function setStudioFolders(folders: Array<{ id: string; name: string }>): void {
  setConfig('studio.folders', JSON.stringify(folders));
}

router.get('/studio/folders', (_req, res) => {
  res.json({ folders: getStudioFolders() });
});

router.post('/studio/folders', (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name?.trim()) {
    res.status(400).json({ error: 'Folder name is required' });
    return;
  }
  const folders = getStudioFolders();
  const id = `folder_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  folders.push({ id, name: name.trim() });
  setStudioFolders(folders);
  res.json({ success: true, folder: { id, name: name.trim() } });
});

router.patch('/studio/folders/:id', (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name?.trim()) {
    res.status(400).json({ error: 'Folder name is required' });
    return;
  }
  const folders = getStudioFolders();
  const idx = folders.findIndex((f) => f.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }
  folders[idx].name = name.trim();
  setStudioFolders(folders);
  res.json({ success: true, folder: folders[idx] });
});

router.delete('/studio/folders/:id', async (req, res) => {
  const folders = getStudioFolders();
  const next = folders.filter((f) => f.id !== req.params.id);
  if (next.length === folders.length) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }
  setStudioFolders(next);
  for (const item of await listGallery()) {
    if (item.folderId === req.params.id) {
      const meta = await getGalleryMeta(item.filename);
      if (meta) await recordGalleryMeta(item.filename, { ...meta, folderId: undefined });
    }
  }
  res.json({ success: true });
});

// ─── Drawers (named reference sets) ──────────────────────────────────

router.get('/studio/refs', async (_req, res) => {
  try {
    const drawers = listDrawers();
    const descriptions = listDrawerDescriptions();
    const out = await Promise.all(
      drawers.map(async (d) => ({
        slug: d.slug,
        label: d.label,
        isDefault: d.isDefault,
        emoji: d.emoji,
        description: descriptions.get(d.slug) ?? '',
        refs: (await listReferences(d.slug)).map((f) => ({ filename: f, url: refUrl(d.slug, f) })),
      })),
    );
    res.json({ drawers: out });
  } catch (error) {
    console.error('[studio] refs list error:', error);
    res.status(500).json({ error: 'Failed to list reference drawers' });
  }
});

router.post('/studio/drawers', (req, res) => {
  try {
    const b = req.body as { label?: string; emoji?: string };
    const drawer = createDrawer(String(b.label ?? ''), b.emoji);
    res.json({ success: true, drawer });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] drawer create error:', error);
    res.status(500).json({ error: 'Failed to create drawer' });
  }
});

router.patch('/studio/drawers/:slug', (req, res) => {
  try {
    const b = req.body as { label?: string; emoji?: string };
    const drawer = renameDrawer(req.params.slug, String(b.label ?? ''), b.emoji);
    res.json({ success: true, drawer });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] drawer rename error:', error);
    res.status(500).json({ error: 'Failed to rename drawer' });
  }
});

router.delete('/studio/drawers/:slug', async (req, res) => {
  try {
    const removed = await deleteDrawer(req.params.slug);
    if (removed) deleteDrawerDescription(req.params.slug);
    res.json({ success: removed });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] drawer delete error:', error);
    res.status(500).json({ error: 'Failed to delete drawer' });
  }
});

// A drawer's written physical description, beside its photos. Blank clears it.
router.put('/studio/drawers/:slug/description', (req, res) => {
  try {
    res.json({ description: saveDrawerDescription(req.params.slug, (req.body as { description?: unknown })?.description) });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] drawer description error:', error);
    res.status(500).json({ error: 'Failed to save the description' });
  }
});

// ─── References (per-image) ──────────────────────────────────────────

router.post('/studio/refs/:subject', upload.single('file'), async (req, res) => {
  try {
    const subject = String(req.params.subject).toLowerCase();
    if (!isValidSubject(subject)) { res.status(400).json({ error: 'Unknown drawer' }); return; }
    if (!req.file) { res.status(400).json({ error: 'No file provided' }); return; }
    if (!req.file.mimetype.startsWith('image/')) { res.status(400).json({ error: 'Only image files allowed' }); return; }
    const filename = await saveReference(subject, req.file.originalname, req.file.buffer);
    res.json({ success: true, filename, url: refUrl(subject, filename) });
  } catch (error) {
    console.error('[studio] ref upload error:', error);
    res.status(500).json({ error: 'Upload failed' });
  }
});

router.delete('/studio/refs/:subject/:filename', async (req, res) => {
  try {
    const subject = String(req.params.subject).toLowerCase();
    if (!isValidSubject(subject)) { res.status(400).json({ error: 'Unknown drawer' }); return; }
    const removed = await deleteReference(subject, basename(req.params.filename));
    res.json({ success: removed });
  } catch (error) {
    console.error('[studio] ref delete error:', error);
    res.status(500).json({ error: 'Delete failed' });
  }
});

router.get('/studio/refs/:subject/:filename', async (req, res) => {
  const subject = String(req.params.subject).toLowerCase();
  if (!isValidSubject(subject)) { res.status(404).end(); return; }
  const file = join(REFS_DIR, subject, basename(req.params.filename));
  if (!existsSync(file)) { res.status(404).end(); return; }
  await sendPictureFile(req, res, file);
});

router.post('/studio/one-off-refs', upload.single('file'), async (req, res) => {
  if (!req.file || !req.file.mimetype.startsWith('image/')) { res.status(400).json({ error: 'An image file is required' }); return; }
  try { const token = await saveOneOffReference(req.file.originalname, req.file.buffer); res.json({ token }); }
  catch (error) { console.error('[studio] one-off ref upload error:', error); res.status(500).json({ error: 'Upload failed' }); }
});

// ─── Gallery ─────────────────────────────────────────────────────────

router.get('/studio/gallery', async (_req, res) => {
  try {
    const items = await listGallery();
    const out = items.map((g) => {
      const thread = g.threadId ? getThread(g.threadId) : null;
      return {
        filename: g.filename,
        url: `/api/studio/gallery/${encodeURIComponent(g.filename)}`,
        mediaType: g.mediaType,
        createdAt: g.createdAt,
        messageId: g.messageId ?? null,
        threadId: g.threadId ?? null,
        threadName: thread?.name ?? null,
        prompt: g.prompt ?? null,
        model: g.model ?? null,
        backend: g.backend ?? null,
        width: g.width ?? null,
        height: g.height ?? null,
        folderId: g.folderId ?? null,
        aspectRatio: g.aspectRatio ?? null,
        references: g.references ?? null,
        spell: g.spell ? { ...g.spell, sourceUrl: g.spell.source ? `/api/studio/spellbook/sources/${encodeURIComponent(g.spell.source)}` : null } : null,
        sound: g.sound ?? null,
        words: g.words ?? null,
      };
    });
    res.json({ items: out });
  } catch (error) {
    console.error('[studio] gallery list error:', error);
    res.status(500).json({ error: 'Failed to list gallery' });
  }
});

// Update gallery item metadata (e.g., move to folder)
router.patch('/studio/gallery/:filename', async (req, res) => {
  try {
    const filename = basename(req.params.filename);
    const { folderId } = req.body as { folderId?: string | null };
    const existing = await getGalleryMeta(filename);
    if (!existing) {
      res.status(404).json({ error: 'Gallery item not found' });
      return;
    }
    if (folderId && !getStudioFolders().some((folder) => folder.id === folderId)) {
      res.status(400).json({ error: 'Folder not found' });
      return;
    }
    await recordGalleryMeta(filename, { ...existing, folderId: folderId ?? undefined });
    res.json({ success: true });
  } catch (error) {
    console.error('[studio] gallery update error:', error);
    res.status(500).json({ error: 'Failed to update gallery item' });
  }
});

router.delete('/studio/gallery/:filename', async (req, res) => {
  try {
    const filename = basename(req.params.filename);

    // Also pull it from the chat
    const meta = await getGalleryMeta(filename);
    if (meta?.messageId) {
      try {
        const row = getDb().prepare('SELECT metadata FROM messages WHERE id = ?').get(meta.messageId) as
          | { metadata: string | null }
          | undefined;
        if (row?.metadata) {
          const m = JSON.parse(row.metadata) as { fileId?: string };
          if (m.fileId) deleteFile(m.fileId);
        }
        softDeleteMessage(meta.messageId, new Date().toISOString());
        registry.broadcast({ type: 'message_deleted', messageId: meta.messageId });
      } catch (e) {
        console.warn('[studio] gallery→chat delete failed:', e instanceof Error ? e.message : e);
      }
    }

    const removed = await deleteGalleryItem(filename);
    res.json({ success: removed });
  } catch (error) {
    console.error('[studio] gallery delete error:', error);
    res.status(500).json({ error: 'Delete failed' });
  }
});

// ─── Use sound → Attach to Window ────────────────────────────────────
// A finished sound goes onto one or more of a companion's Window clips. The
// house keeps its own copy in /api/files (the Window's rule), so deleting the
// sound from the gallery later leaves the Window playing.
export const WINDOW_SOUND_SLOTS: Record<string, keyof CompanionCardUpdate> = {
  any: 'window_sound_url',
  morning: 'window_morning_sound_url',
  afternoon: 'window_afternoon_sound_url',
  evening: 'window_evening_sound_url',
  latenight: 'window_latenight_sound_url',
};
const SOUND_EXTS: Record<string, string> = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.webm': 'audio/webm' };

router.post('/studio/gallery/:filename/attach-window', async (req, res) => {
  const b = (req.body ?? {}) as { companion?: unknown; slots?: unknown };
  const file = join(GALLERY_DIR, basename(req.params.filename));
  const mime = SOUND_EXTS[extname(file).toLowerCase()];
  if (!existsSync(file) || !mime) { res.status(404).json({ error: 'That sound is not in the gallery.' }); return; }
  const id = typeof b.companion === 'string' ? b.companion : '';
  if (!id || !listCompanions().some((c) => c.id === id)) { res.status(404).json({ error: 'Companion not found' }); return; }
  const slots = Array.isArray(b.slots) ? b.slots.filter((x): x is string => typeof x === 'string' && x in WINDOW_SOUND_SLOTS) : [];
  if (!slots.length) { res.status(400).json({ error: 'Pick at least one Window clip.' }); return; }
  try {
    const saved = saveFile(await readFile(file), basename(file), mime);
    const updates: CompanionCardUpdate = {};
    for (const slot of slots) (updates as Record<string, string>)[WINDOW_SOUND_SLOTS[slot]] = saved.url;
    const companion = updateCompanionCard(id, updates);
    res.json({ companion, url: saved.url });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not attach the sound.' });
  }
});

router.get('/studio/gallery/:filename', async (req, res) => {
  const file = join(GALLERY_DIR, basename(req.params.filename));
  if (!existsSync(file)) { res.status(404).end(); return; }
  // The phone asks for ?download=1 when she holds a picture to save it.
  // Android's WebView ignores a link's download attribute and only saves what
  // the server marks as an attachment; without this header it just opens the
  // picture full screen, and her back button walks her out of the app.
  if (req.query.download !== undefined) {
    const name = basename(file).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  }
  // A small copy when the grid or a rail asks for one (?w=); a save never gets one.
  await sendPictureFile(req, res, file);
});

// ─── What Create sends ───────────────────────────────────────────────
// One place builds the words a Create picture is sent with, so Preview shows
// exactly what Generate will send: her scene, any "words" people's
// descriptions under it, then the look's recipe at the end; the look's style
// pictures ride along, and only the photo people send photos.
function buildCreatePrompt(typedPrompt: string, subjects: string[] | undefined, wordSubjects: unknown, lookId: unknown) {
  const cast = applyWordSubjects(typedPrompt, subjects, wordSubjects);
  const look = resolveCreateLook(lookId);
  return {
    prompt: look ? `${cast.scene.trim()}${lookLine(look)}` : cast.scene,
    photoSubjects: cast.subjects,
    look,
    styleRefs: look?.styleImages?.length ? look.styleImages : undefined,
    note: missingLookNote(look) || undefined,
  };
}

// ─── Generate (async job pattern) ────────────────────────────────────
// Returns a job ID immediately; client polls /studio/jobs/:id for status.

router.post('/studio/generate', async (req, res) => {
  try {
    const { prompt: typedPrompt, lookId, subjects, wordSubjects, oneOffRefs, size, customWidth, customHeight, threadId, messageId, async: useAsync, backend: reqBackend, codexModel, openaiModel, cloudflareModel, agyModel, mageModel, openartModel, openartMedia, openartMode, clipSeconds, clipQuality, galleryRefs, world: rawWorld, settings: rawSettings } = req.body as {
      prompt?: string;
      /** A Spellbook look picked in Create: its recipe goes on the end of the
       *  prompt, its style pictures ride along as style references. */
      lookId?: string;
      subjects?: string[];
      /** People she cast and tapped "words" on: sent as their saved
       *  description instead of their photos. Photos are the default. */
      wordSubjects?: string[];
      oneOffRefs?: string[];
      size?: string;
      customWidth?: number;
      customHeight?: number;
      threadId?: string;
      messageId?: string;
      async?: boolean;
      backend?: string;
      codexModel?: string;
      openaiModel?: string;
      cloudflareModel?: string;
      agyModel?: string;
      mageModel?: string;
      openartModel?: string;
      openartMedia?: OpenArtMedia;
      openartMode?: string;
      /** An OpenArt clip's length and quality; left out, the model's default. */
      clipSeconds?: number;
      clipQuality?: string;
      galleryRefs?: string[];
      world?: { drawer?: string; oneOffRef?: string };
      /** Settings / props: drawers or one staged upload, sent as places and
       *  things, never as people. */
      settings?: Array<{ drawer?: string; oneOffRef?: string }>;
    };

    if (!typedPrompt) {
      res.status(400).json({ error: 'prompt is required' });
      return;
    }
    const parsedSettings = parseSettingPicks(rawSettings, rawWorld);
    if ('error' in parsedSettings) {
      res.status(400).json({ error: parsedSettings.error });
      return;
    }
    const settingsInput = parsedSettings.picks.length ? parsedSettings.picks : undefined;
    const galleryInput = Array.isArray(galleryRefs) ? galleryRefs.filter((x) => typeof x === 'string').slice(0, 2) : undefined;
    const modeInput = typeof openartMode === 'string' && /^[a-z0-9]+$/i.test(openartMode) ? openartMode : undefined;
    const clipInput = {
      ...(typeof clipSeconds === 'number' ? { clipSeconds } : {}),
      ...(typeof clipQuality === 'string' && clipQuality ? { clipQuality } : {}),
    };
    const built = buildCreatePrompt(typedPrompt, subjects, wordSubjects, lookId);
    const { prompt, photoSubjects, look, styleRefs } = built;
    const lookMeta = look ? { sourcePrompt: typedPrompt.trim(), styleId: look.id } : {};
    const lookNote = built.note;
    if (size === 'custom' && (!Number.isFinite(customWidth) || !Number.isFinite(customHeight) || customWidth! < 256 || customWidth! > 2048 || customHeight! < 256 || customHeight! > 2048)) {
      res.status(400).json({ error: 'custom dimensions must be between 256 and 2048 pixels' });
      return;
    }

    // Async mode: return job ID immediately
    if (useAsync !== false) {
      const metadata = { threadId, messageId, prompt, size, customWidth, customHeight, subjects };
      const jobId = startGenerateJob(
        { prompt, subjects: photoSubjects, oneOffRefs, styleRefs, size, customWidth, customHeight, backend: reqBackend, codexModel, openaiModel, cloudflareModel, agyModel, mageModel, openartModel, openartMedia, openartMode: modeInput, ...clipInput, galleryRefs: galleryInput, settings: settingsInput },
        async (result) => {
          const { width, height } = galleryDimensions(metadata.size, metadata.customWidth, metadata.customHeight);
          await recordGalleryMeta(result.filename, {
            threadId: metadata.threadId,
            messageId: metadata.messageId,
            createdAt: new Date().toISOString(),
            prompt: metadata.prompt,
            model: result.model,
            backend: result.backend,
            width,
            height,
            aspectRatio: metadata.size || 'square',
            references: metadata.subjects?.length ? metadata.subjects : undefined,
            ...lookMeta,
          });
        },
      );
      res.json({ jobId, note: lookNote });
      return;
    }

    // Sync mode (legacy, for local/LAN use where timeout isn't an issue)
    const result = await generateImage({ prompt, subjects: photoSubjects, oneOffRefs, styleRefs, size, customWidth, customHeight, backend: reqBackend, codexModel, openaiModel, cloudflareModel, agyModel, mageModel, openartModel, openartMedia, openartMode: modeInput, ...clipInput, galleryRefs: galleryInput, settings: settingsInput });
    const { width, height } = galleryDimensions(size, customWidth, customHeight);

    // Always record gallery meta with prompt
    await recordGalleryMeta(result.filename, {
      threadId,
      messageId,
      createdAt: new Date().toISOString(),
      prompt,
      model: result.model,
      backend: result.backend,
      width,
      height,
      aspectRatio: size || 'square',
      references: subjects?.length ? subjects : undefined,
      ...lookMeta,
    });

    res.json({
      success: true,
      filename: result.filename,
      url: `/api/studio/gallery/${encodeURIComponent(result.filename)}`,
      backend: result.backend,
      model: result.model,
      durationMs: result.durationMs,
      costUsd: result.costUsd,
      note: lookNote,
    });
  } catch (error) {
    if (error instanceof ImageGenError) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('[studio] generate error:', error);
    res.status(500).json({ error: 'Image generation failed' });
  }
});

// ─── Sound side ─────────────────────────────────────────────────────
// Price first (free), then run. Runs go in the same job list as pictures.

router.post('/studio/sound/price', async (req, res) => {
  const setup = parseSoundSetup((req.body as { setup?: unknown })?.setup);
  if ('error' in setup) { res.status(400).json({ error: setup.error }); return; }
  try {
    if (setup.engine === 'openart' && OPENART_TEXT_TOOLS[setup.room]) {
      const { tool, params } = openartTextCall(setup);
      res.json(await priceOpenArtSound(tool, params));
      return;
    }
    if (setup.room === 'video') {
      res.json(await priceVideoSound(setup));
      return;
    }
    if (setup.room === 'say' || setup.room === 'change' || setup.room === 'dialogue' || LAB_ROOMS.includes(setup.room) || ((setup.room === 'effects' || setup.room === 'song' || setup.room === 'music') && setup.engine === 'elevenlabs')) {
      // ElevenLabs gives no price before a run: an estimate, beside her live
      // balance from the same reading the voice meter uses.
      const seconds = Number((req.body as { seconds?: unknown })?.seconds);
      const estimate = estimateEleven(setup, Number.isFinite(seconds) ? seconds : undefined);
      const voice = req.app.locals.voiceService as VoiceService | undefined;
      let balance: number | null = null;
      try { balance = voice ? (await voice.getElevenLabsUsage()).remaining : null; } catch { balance = null; }
      res.json({ ...estimate, balance });
      return;
    }
    res.status(400).json({ error: 'That Sound room has no price check yet.' });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not read the price' });
  }
});

// ElevenLabs Music's free section preview: the plan, no song, no charge.
router.post('/studio/sound/music-plan', async (req, res) => {
  const setup = parseSoundSetup((req.body as { setup?: unknown })?.setup);
  if ('error' in setup) { res.status(400).json({ error: setup.error }); return; }
  if ((setup.room !== 'song' && setup.room !== 'music') || setup.engine !== 'elevenlabs') {
    res.status(400).json({ error: 'The section preview is for Song or Instrumental on ElevenLabs.' });
    return;
  }
  try {
    res.json({ plan: await planElevenMusic(setup) });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not get the plan' });
  }
});

// The voices for Say it, Change it and Dialogue: the chat's own (names and
// whether each is set up; their IDs stay on the server), then the Studio
// voices she designed or remixed, read from her ElevenLabs account, and the
// ones she hid from Studio's list.
function getHiddenVoices(): string[] {
  try { return cleanHiddenVoices(JSON.parse(getConfig('studio.hidden_voices') || '[]')); } catch { return []; }
}

router.get('/studio/sound/voices', async (_req, res) => {
  let studio: DesignedVoice[] = [];
  let previews = new Map<string, string>();
  let studioError: string | null = null;
  try { ({ studio, previews } = await readAccountVoices()); } catch (error) {
    studioError = error instanceof Error ? error.message : 'Could not read the Studio voices';
  }
  // Audition: each voice carries ElevenLabs' own free preview where it has one.
  const chat = listStudioVoices().map((v) => ({ ...v, preview: v.ready ? previewFor(v.id, previews) : null }));
  res.json({ voices: chat, studioVoices: studio.map((v) => ({ ...v, preview: previewFor(v.id, previews) })), hidden: getHiddenVoices(), studioError });
});

// Hide only takes a Studio voice off Studio's list. It never deletes a voice
// from her ElevenLabs account; nothing in the house does.
router.put('/studio/sound/voices/hidden', (req, res) => {
  const raw = (req.body as { hidden?: unknown })?.hidden;
  if (!Array.isArray(raw)) { res.status(400).json({ error: 'hidden must be a list of Studio voice ids' }); return; }
  const clean = cleanHiddenVoices(raw);
  setConfig('studio.hidden_voices', JSON.stringify(clean));
  res.json({ hidden: clean });
});

// Design and Remix: three previews to play (ElevenLabs charges for making
// them), then Save keeps one as a new Studio voice.
router.post('/studio/sound/voices/design', async (req, res) => {
  const body = (req.body ?? {}) as { description?: unknown; remix?: unknown };
  try {
    const description = typeof body.description === 'string' ? body.description : '';
    res.json(typeof body.remix === 'string' && body.remix
      ? await remixPreviews(body.remix, description)
      : await designPreviews(description));
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not make the previews' });
  }
});

router.post('/studio/sound/voices/save', async (req, res) => {
  const body = (req.body ?? {}) as { name?: unknown; description?: unknown; generatedId?: unknown; remix?: unknown };
  try {
    const remixOf = typeof body.remix === 'string' && body.remix ? voiceDisplayName(body.remix, await listDesignedVoices().catch(() => [])) : undefined;
    const voice = await saveDesignedVoice({
      name: typeof body.name === 'string' ? body.name : '',
      description: typeof body.description === 'string' ? body.description : '',
      generatedId: typeof body.generatedId === 'string' ? body.generatedId : '',
      remixOf,
    });
    res.json({ voice });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not save the voice' });
  }
});
// Audition: twelve short samples, made once on her tap. The quote is
// OpenArt's own free check; Make refuses unless she confirmed that same
// quote, so a price that moved asks her again.
router.get('/studio/sound/audition', (_req, res) => {
  res.json({ ...auditionState(), run: auditionRun() });
});

router.get('/studio/sound/audition/:file', (req, res) => {
  const key = basename(req.params.file).replace(/\.mp3$/, '');
  const path = samplePath(key);
  if (!path || !existsSync(path)) { res.status(404).end(); return; }
  res.type('audio/mpeg').sendFile(path);
});

router.post('/studio/sound/audition/quote', async (_req, res) => {
  try { res.json(await quoteAudition()); } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not read the price' });
  }
});

router.post('/studio/sound/audition/make', async (req, res) => {
  const body = (req.body ?? {}) as { confirm?: unknown; credits?: unknown };
  if (body.confirm !== true || typeof body.credits !== 'number') { res.status(400).json({ error: 'Confirm the price first.' }); return; }
  try {
    const quote = await quoteAudition();
    if (quote.issues.length) { res.status(400).json({ error: `OpenArt says: ${quote.issues.join('; ')}` }); return; }
    if (quote.credits !== body.credits) { res.status(409).json({ error: 'OpenArt\'s price changed. Check the new price and confirm again.', quote }); return; }
    res.json({ run: startAudition() });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    res.status(502).json({ error: error instanceof Error ? error.message : 'Could not start the samples' });
  }
});


// Change it: her recording, staged where Studio stages one-off pictures.
router.post('/studio/sound/recording', upload.single('file'), async (req, res) => {
  if (!req.file || !/^(audio|video)\//.test(req.file.mimetype)) { res.status(400).json({ error: 'A recording (audio file) is required' }); return; }
  try { res.json({ token: await saveOneOffReference(req.file.originalname || 'recording', req.file.buffer) }); }
  catch (error) { console.error('[studio] recording upload error:', error); res.status(500).json({ error: 'Upload failed' }); }
});

router.post('/studio/sound/run', (req, res) => {
  const setup = parseSoundSetup((req.body as { setup?: unknown })?.setup);
  if ('error' in setup) { res.status(400).json({ error: setup.error }); return; }
  try {
    res.json({ jobId: startSoundJob(setup) });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] sound run error:', error);
    res.status(500).json({ error: 'Could not start the sound' });
  }
});

// ─── Image jobs ─────────────────────────────────────────────────────


function jobResponse(job: ReturnType<typeof getJobStatus>) {
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    createdAt: job.createdAt,
    completedAt: job.completedAt ?? null,
    error: job.error ?? null,
    prompt: job.input.prompt,
    backend: job.input.backend ?? null,
    model: job.input.codexModel ?? job.input.agyModel ?? job.input.mageModel ?? job.input.openartModel ?? null,
    sound: job.input.sound ?? null,
    ...(job.result ? {
      filename: job.result.filename,
      url: `/api/studio/gallery/${encodeURIComponent(job.result.filename)}`,
      mediaType: job.result.mediaType ?? 'image',
      durationMs: job.result.durationMs,
      notes: job.result.notes ?? [],
      extraFiles: job.result.extraFiles ?? [],
    } : {}),
  };
}

// The phone polls this from any screen, so Studio work remains visible after
// Studio itself unmounts.
router.get('/studio/jobs', (_req, res) => {
  res.json({ jobs: listImageJobs().slice(0, 20).map((job) => jobResponse(job)) });
});

router.get('/studio/jobs/:id', (req, res) => {
  const job = jobResponse(getJobStatus(req.params.id));
  if (!job) { res.status(404).json({ error: 'Job not found' }); return; }
  res.json(job);
});

// ─── Prompt Enhancement ──────────────────────────────────────────
// Magic wand: expand a simple prompt into a detailed image-gen prompt
// through the same subscription-backed Codex lane as image generation.

import { getConfig as getDbConfig } from '../services/db.js';
import { spawn } from 'child_process';
import { homedir, tmpdir } from 'os';
import { readFile, unlink } from 'fs/promises';
import { cleanGalleryFavorites } from '../services/gallery-favorites.js';

// Resolve the same standalone Codex install used by Studio image generation.
// PM2 does not inherit ~/.local/bin in PATH, so command lookup is unreliable.
function findCodexBin(): string | null {
  const configured = getDbConfig('image_gen.codex_bin')
    || process.env.CODEX_BIN
    || join(homedir(), '.local', 'bin', 'codex');
  return existsSync(configured) ? configured : null;
}

// Run codex exec for prompt enhancement with a specific model
async function codexEnhance(fullPrompt: string, model: string): Promise<string> {
  const codexBin = findCodexBin();
  if (!codexBin) throw new Error('Codex not installed');

  const outputFile = join(tmpdir(), `byte-light-enhance-${Date.now()}.txt`);

  return new Promise((resolve, reject) => {
    const proc = spawn(codexBin, [
      'exec',
      '-m', model,
      '--ephemeral',
      '--skip-git-repo-check',
      '-o', outputFile,
      fullPrompt,
    ], {
      env: { ...process.env, HOME: homedir() },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60000,
    });

    let stderr = '';
    proc.stderr?.on('data', (d) => { stderr += d.toString(); });

    proc.on('close', async (code) => {
      try {
        if (code !== 0) {
          reject(new Error(`Codex exited ${code}: ${stderr.slice(0, 200)}`));
          return;
        }
        const result = await readFile(outputFile, 'utf-8');
        await unlink(outputFile).catch(() => {});
        resolve(result.trim());
      } catch (err) {
        reject(err);
      }
    });

    proc.on('error', reject);
  });
}

router.post('/studio/enhance', async (req, res) => {
  try {
    const { prompt, codexModel, lookId, soundRoom } = req.body as {
      prompt?: string;
      backend?: string;
      codexModel?: string;
      /** Her picked look: read as context so Enhance never adds a style of its own. */
      lookId?: string;
      /** The Sound room asking: the wand writes up a sound, not a picture. */
      soundRoom?: string;
    };
    if (!prompt?.trim()) {
      res.status(400).json({ error: 'prompt is required' });
      return;
    }

    const model = codexModelForRun(codexModel || getDbConfig('image_gen.enhance_model') || 'gpt-6-luna', 'studio enhance');
    if (soundRoom !== undefined && !isSoundEnhanceRoom(soundRoom)) {
      res.status(400).json({ error: 'The wand works in Song, Music, Effects and Video.' });
      return;
    }
    const instruction = soundRoom !== undefined
      ? soundEnhanceInstruction(soundRoom, prompt)
      : enhanceInstruction(prompt, resolveCreateLook(lookId)?.recipe ?? '');
    const enhanced = await codexEnhance(instruction, model);
    res.json({ enhanced });
  } catch (error) {
    if (error instanceof StudioPromptError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] enhance error:', error);
    res.status(500).json({ error: 'Prompt enhancement failed' });
  }
});

// The prompt game: her few words in, three different comma-style prompts out.
// It reads her picked look for flavor and never changes it. Makes no picture.
router.post('/studio/prompt-game', async (req, res) => {
  try {
    const { words, lookId, codexModel } = req.body as { words?: unknown; lookId?: string; codexModel?: string };
    if (typeof words !== 'string') { res.status(400).json({ error: 'Enter a few words first.' }); return; }
    const model = codexModel || getDbConfig('image_gen.enhance_model') || 'gpt-6-luna';
    const look = resolveCreateLook(lookId);
    const prompts = parsePromptGame(await codexEnhance(promptGameInstruction(words, look?.recipe ?? ''), model));
    res.json({ prompts });
  } catch (error) {
    if (error instanceof StudioPromptError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] prompt game error:', error);
    res.status(500).json({ error: 'The prompt game stumbled. Try again.' });
  }
});

// Preview: exactly what Generate would send, without sending it or spending.
router.post('/studio/preview', (req, res) => {
  try {
    const b = req.body as { prompt?: string; subjects?: string[]; wordSubjects?: unknown; lookId?: string; backend?: string; codexModel?: string; openartModel?: string };
    if (!b.prompt?.trim()) { res.status(400).json({ error: 'Write a prompt first.' }); return; }
    const subjects = Array.isArray(b.subjects) ? b.subjects.filter((x): x is string => typeof x === 'string') : undefined;
    const built = buildCreatePrompt(b.prompt, subjects, b.wordSubjects, b.lookId);
    const labels = new Map(listDrawers().map((d) => [d.slug, d.label]));
    const name = (slug: string) => labels.get(slug) ?? slug;
    const words = Array.isArray(b.wordSubjects) ? (subjects ?? []).filter((slug) => (b.wordSubjects as unknown[]).includes(slug)) : [];
    res.json({
      prompt: built.prompt,
      look: built.look ? { name: built.look.name, pictures: built.styleRefs?.length ?? 0 } : null,
      photos: (built.photoSubjects ?? []).map(name),
      words: words.map(name),
      engine: b.backend || getImageGenSettings().backend,
      model: b.backend === 'openart' ? (b.openartModel ?? null) : b.backend === 'codex' ? (b.codexModel ?? null) : null,
      note: built.note ?? null,
    });
  } catch (error) {
    if (error instanceof ImageGenError) { res.status(400).json({ error: error.message }); return; }
    console.error('[studio] preview error:', error);
    res.status(500).json({ error: 'Could not build the preview' });
  }
});

export default router;
