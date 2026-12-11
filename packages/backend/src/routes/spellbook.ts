// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Spellbook routes: the authed door the Studio Spellbook talks to.
// The reader and its rules: services/spellbook.ts. The book itself (spells,
// looks): services/spellbook-store.ts. Casting an existing spell:
// services/spellbook-cast.ts. The vault importer: services/spellbook-vaults.ts.

import { Router, type Response } from 'express';
import multer from 'multer';
import { existsSync, promises as fs } from 'fs';
import {
  ImageGenError, STUDIO_UPLOADS_DIR, getImageGenSettings, galleryDimensions, isKnownDrawer, recordGalleryMeta,
  referencePaths, saveOneOffReference, startGenerateJob,
} from '../services/image-gen.js';
import { MAX_FACES, TransformError, closestSize, transformGuidance, transformPrompt, type TransformKind } from '../services/spellbook-transform.js';
import sharp from 'sharp';
import { join } from 'path';
import {
  readSpell, saveSource, sourcePath, sourceExtFor, readBoard, SpellbookError,
} from '../services/spellbook.js';
import {
  ensureSpellbookReady, insertSpell, getSpell, listSpells, updateSpell, deleteSpell, surpriseSpell,
  tagCounts, filterCounts, rendersBySpell, resolveLook, listLooks, getLook, createLook, updateLook,
  setDefaultLook, setLookFavorite, deleteLook, duplicateLook, saveLookImage, lookImagePath, MAX_LOOK_IMAGES,
  type Spell, type SpellFilter, type Look, type SpellRender,
} from '../services/spellbook-store.js';
import { castSeats, parseCast, parseSettings, prepareCast, startStudioCast, sourceUrl, SIZES } from '../services/spellbook-cast.js';
import {
  parseCommunityArchive, parseNotionExport, pullNotionLive, previewImport, commitImport, neutralizeStatus,
  startNeutralizePass, NOTION_EXPORT_FILE, COMMUNITY_ARCHIVE_FILE,
} from '../services/spellbook-vaults.js';
import { getSecret } from '../services/secrets.js';

const router = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: MAX_LOOK_IMAGES } });
const vaultUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });

const FILTERS = new Set<SpellFilter>(['all', 'mine', 'community', 'unmade']);

function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim().slice(0, max);
  return t || undefined;
}

function sendError(res: Response, error: unknown, label: string) {
  if (error instanceof SpellbookError || error instanceof ImageGenError) {
    res.status(400).json({ error: error.message });
    return;
  }
  console.error(`[spellbook] ${label}:`, error);
  res.status(500).json({ error: 'The spell fizzled. Try again.' });
}

function spellOut(s: Spell, renders: SpellRender[] = []) {
  return {
    ...s,
    sourceUrl: sourceUrl(s.source),
    cover: renders[0]?.url ?? null,
    renderCount: renders.length,
  };
}

function lookOut(l: Look) {
  return { ...l, label: l.name, imageUrls: l.images.map((f) => `/api/studio/spellbook/look-images/${encodeURIComponent(f)}`) };
}

function parseFilter(v: unknown): SpellFilter {
  return typeof v === 'string' && FILTERS.has(v as SpellFilter) ? v as SpellFilter : 'all';
}

// ─── The wall ───────────────────────────────────────────────────────

router.get('/studio/spellbook/spells', async (req, res) => {
  try {
    await ensureSpellbookReady();
    // A restart stops the background neutralize pass; opening the wall picks
    // it back up where it left off (it is a no-op when nothing is waiting).
    startNeutralizePass();
    const spells = listSpells({ q: cleanText(req.query.q, 120), filter: parseFilter(req.query.filter), tag: cleanText(req.query.tag, 40) });
    const renders = await rendersBySpell();
    res.json({
      spells: spells.map((s) => spellOut(s, renders.get(s.id))),
      tags: tagCounts(),
      counts: filterCounts(),
    });
  } catch (error) { sendError(res, error, 'list'); }
});

router.get('/studio/spellbook/spells/:id', async (req, res) => {
  try {
    await ensureSpellbookReady();
    const s = getSpell(req.params.id);
    if (!s) { res.status(404).json({ error: 'That spell is not in the book.' }); return; }
    const renders = (await rendersBySpell()).get(s.id) ?? [];
    res.json({ spell: spellOut(s, renders), renders });
  } catch (error) { sendError(res, error, 'open'); }
});

router.patch('/studio/spellbook/spells/:id', (req, res) => {
  const b = req.body as Record<string, unknown>;
  const s = updateSpell(req.params.id, {
    title: cleanText(b.title, 120),
    tags: Array.isArray(b.tags) ? b.tags as string[] : undefined,
    credit: b.credit === null ? null : cleanText(b.credit, 120),
    link: b.link === null ? null : cleanText(b.link, 500),
  });
  if (!s) { res.status(404).json({ error: 'That spell is not in the book.' }); return; }
  res.json({ spell: spellOut(s) });
});

router.delete('/studio/spellbook/spells/:id', (req, res) => {
  res.json({ deleted: deleteSpell(req.params.id) });
});

router.get('/studio/spellbook/surprise', async (req, res) => {
  try {
    await ensureSpellbookReady();
    const exclude = typeof req.query.exclude === 'string' ? req.query.exclude.split(',').filter(Boolean) : [];
    const s = surpriseSpell({ filter: parseFilter(req.query.filter), tag: cleanText(req.query.tag, 40), exclude });
    if (!s) { res.status(404).json({ error: 'Nothing in the book matches that yet.' }); return; }
    const renders = (await rendersBySpell()).get(s.id) ?? [];
    res.json({ spell: spellOut(s, renders), renders });
  } catch (error) { sendError(res, error, 'surprise'); }
});

// ─── Casting ────────────────────────────────────────────────────────

// Drop a picture → read it → pin the spell → cast it. One call from the phone.
router.post('/studio/spellbook/cast', upload.single('file'), async (req, res) => {
  try {
    await ensureSpellbookReady();
    const file = req.file;
    if (!file) throw new SpellbookError('Drop a picture first.');
    if (!sourceExtFor(file.mimetype)) throw new SpellbookError('That file is not a picture the reader can open (JPG, PNG, WebP, GIF or HEIC).');
    const cast = parseCast(req.body?.cast);
    const settings = parseSettings(req.body?.settings, cast);
    const look = resolveLook(req.body?.look);
    const size = SIZES.has(req.body?.size) ? req.body.size as string : 'portrait';

    const source = await saveSource(file.buffer, file.mimetype);
    const path = sourcePath(source);
    if (!path) throw new Error('saved source could not be resolved');

    const scene = await readSpell(path, cast.length, look, await castSeats(cast));
    const spell = insertSpell({
      title: scene.title, scene: scene.scene, tags: scene.tags, look: look.id, origin: 'mine', source,
      credit: cleanText(req.body?.credit, 120) ?? null, link: cleanText(req.body?.link, 500) ?? null,
    });
    if (!spell) throw new Error('spell insert was ignored');
    const prepared = await prepareCast(spell, cast, look.id, { justRead: true, settings });
    const jobId = startStudioCast(prepared, size);
    res.json({ jobId, spell: { ...spellOut(spell), ...prepared.lineage, sourceUrl: sourceUrl(source) }, prompt: prepared.prompt, promptNoNames: prepared.promptNoNames });
  } catch (error) {
    sendError(res, error, 'cast');
  }
});

// Cast a spell already in the book: Run with…, Make it, Again, Swap cast,
// Try a look. Same spell id, so every render lines up on its page.
router.post('/studio/spellbook/run', async (req, res) => {
  try {
    await ensureSpellbookReady();
    const body = req.body as { spellId?: string; cast?: unknown; settings?: unknown; look?: string; size?: string };
    const spell = typeof body.spellId === 'string' ? getSpell(body.spellId) : null;
    if (!spell) throw new SpellbookError('That spell is not in the book.');
    const cast = parseCast(body.cast);
    const settings = parseSettings(body.settings, cast);
    const size = SIZES.has(body.size ?? '') ? body.size : 'portrait';
    const prepared = await prepareCast(spell, cast, body.look, { settings });
    const jobId = startStudioCast(prepared, size);
    res.json({ jobId, spell: { ...spellOut(spell), ...prepared.lineage, sourceUrl: sourceUrl(spell.source) }, prompt: prepared.prompt, promptNoNames: prepared.promptNoNames, rewritten: prepared.rewritten });
  } catch (error) {
    sendError(res, error, 'run');
  }
});

// Slice 1's door, kept for any phone still holding the old screen.
router.post('/studio/spellbook/recast', async (req, res) => {
  try {
    await ensureSpellbookReady();
    const body = req.body as { spell?: { id?: string }; cast?: unknown; settings?: unknown; look?: string; size?: string };
    const spell = body.spell?.id ? getSpell(body.spell.id) : null;
    if (!spell) throw new SpellbookError('That spell is not in the book.');
    const cast = parseCast(body.cast);
    const settings = parseSettings(body.settings, cast);
    const size = SIZES.has(body.size ?? '') ? body.size : 'portrait';
    const prepared = await prepareCast(spell, cast, body.look, { settings });
    const jobId = startStudioCast(prepared, size);
    res.json({ jobId, spell: { ...spellOut(spell), ...prepared.lineage, sourceUrl: sourceUrl(spell.source) }, prompt: prepared.prompt, promptNoNames: prepared.promptNoNames });
  } catch (error) {
    sendError(res, error, 'recast');
  }
});

router.get('/studio/spellbook/sources/:filename', (req, res) => {
  const p = sourcePath(req.params.filename);
  if (!p) { res.status(404).end(); return; }
  res.sendFile(p);
});

// ─── Looks ──────────────────────────────────────────────────────────

router.get('/studio/spellbook/looks', (_req, res) => {
  try { res.json({ looks: listLooks().map(lookOut) }); }
  catch (error) { sendError(res, error, 'looks'); }
});

function keptImages(raw: unknown, current: string[]): string[] {
  let list: unknown = raw;
  if (typeof raw === 'string') { try { list = JSON.parse(raw); } catch { list = []; } }
  if (!Array.isArray(list)) return current;
  return list.filter((f): f is string => typeof f === 'string' && current.includes(f));
}

async function savedUploads(files: Express.Multer.File[] | undefined): Promise<string[]> {
  const out: string[] = [];
  for (const f of files ?? []) out.push(await saveLookImage(f.buffer, f.mimetype));
  return out;
}

router.post('/studio/spellbook/looks', upload.array('images', MAX_LOOK_IMAGES), async (req, res) => {
  try {
    const name = cleanText(req.body?.name, 40);
    if (!name) throw new SpellbookError('Give the look a name.');
    const images = await savedUploads(req.files as Express.Multer.File[]);
    const look = createLook({ name, recipe: cleanText(req.body?.recipe, 1200) ?? '', images });
    if (req.body?.makeDefault === 'true') setDefaultLook(look.id);
    res.json({ look: lookOut(getLook(look.id) as Look) });
  } catch (error) { sendError(res, error, 'new look'); }
});

router.put('/studio/spellbook/looks/:id', upload.array('images', MAX_LOOK_IMAGES), async (req, res) => {
  try {
    const cur = getLook(String(req.params.id));
    if (!cur) { res.status(404).json({ error: 'That look is gone.' }); return; }
    const kept = keptImages(req.body?.keep, cur.images);
    const added = await savedUploads(req.files as Express.Multer.File[]);
    const images = [...kept, ...added].slice(0, MAX_LOOK_IMAGES);
    for (const old of cur.images) if (!images.includes(old)) { const p = lookImagePath(old); if (p) await fs.unlink(p).catch(() => {}); }
    const look = updateLook(cur.id, { name: cleanText(req.body?.name, 40), recipe: typeof req.body?.recipe === 'string' ? req.body.recipe.trim().slice(0, 1200) : undefined, images });
    if (req.body?.makeDefault === 'true') setDefaultLook(cur.id);
    res.json({ look: lookOut(getLook(cur.id) ?? look as Look) });
  } catch (error) { sendError(res, error, 'edit look'); }
});

router.post('/studio/spellbook/looks/:id/duplicate', async (req, res) => {
  try {
    const look = await duplicateLook(String(req.params.id));
    if (!look) { res.status(404).json({ error: 'That look is gone.' }); return; }
    res.json({ look: lookOut(look) });
  } catch (error) { sendError(res, error, 'duplicate look'); }
});

router.post('/studio/spellbook/looks/:id/default', (req, res) => {
  const look = setDefaultLook(req.params.id);
  if (!look) { res.status(404).json({ error: 'That look is gone.' }); return; }
  res.json({ look: lookOut(look) });
});

// Small edits that need no upload: the favorite star.
router.patch('/studio/spellbook/looks/:id', (req, res) => {
  const b = (req.body ?? {}) as { favorite?: unknown };
  if (typeof b.favorite !== 'boolean') { res.status(400).json({ error: 'Say whether it is a favorite.' }); return; }
  const look = setLookFavorite(String(req.params.id), b.favorite);
  if (!look) { res.status(404).json({ error: 'That look is gone.' }); return; }
  res.json({ look: lookOut(look) });
});

router.delete('/studio/spellbook/looks/:id', async (req, res) => {
  try { res.json({ deleted: await deleteLook(req.params.id) }); }
  catch (error) { sendError(res, error, 'delete look'); }
});

// Read my board: the style pictures go to the recipe reader and nowhere else.
router.post('/studio/spellbook/looks/read-board', upload.array('images', MAX_LOOK_IMAGES), async (req, res) => {
  const temp: string[] = [];
  try {
    const paths: string[] = [];
    const lookId = cleanText(req.body?.lookId, 80);
    const cur = lookId ? getLook(lookId) : null;
    for (const f of keptImages(req.body?.keep, cur?.images ?? [])) { const p = lookImagePath(f); if (p) paths.push(p); }
    for (const f of (req.files as Express.Multer.File[] | undefined) ?? []) {
      const name = await saveLookImage(f.buffer, f.mimetype);
      temp.push(name);
      const p = lookImagePath(name); if (p) paths.push(p);
    }
    res.json(await readBoard(paths));
  } catch (error) {
    sendError(res, error, 'read board');
  } finally {
    for (const t of temp) { const p = lookImagePath(t); if (p) await fs.unlink(p).catch(() => {}); }
  }
});

router.get('/studio/spellbook/look-images/:filename', (req, res) => {
  const p = lookImagePath(req.params.filename);
  if (!p) { res.status(404).end(); return; }
  res.sendFile(p);
});

// ─── The vaults ─────────────────────────────────────────────────────

router.get('/studio/spellbook/vaults', async (_req, res) => {
  let staged: { pulledAt: string | null; count: number } | null = null;
  if (existsSync(NOTION_EXPORT_FILE)) {
    try {
      const d = JSON.parse(await fs.readFile(NOTION_EXPORT_FILE, 'utf8')) as { pulledAt?: string; items?: unknown[] };
      staged = { pulledAt: d.pulledAt ?? null, count: d.items?.length ?? 0 };
    } catch { /* unreadable export reads as none */ }
  }
  let archiveStaged: { savedAt: string } | null = null;
  if (existsSync(COMMUNITY_ARCHIVE_FILE)) {
    try { archiveStaged = { savedAt: (await fs.stat(COMMUNITY_ARCHIVE_FILE)).mtime.toISOString() }; } catch { /* reads as none */ }
  }
  res.json({ notionStaged: staged, archiveStaged, notionLive: !!getSecret('notion.token') && !!getSecret('notion.spellbook_db'), neutralize: neutralizeStatus() });
});

// Dry run: nothing is written until the preview is confirmed.
router.post('/studio/spellbook/vaults/preview', vaultUpload.single('file'), async (req, res) => {
  try {
    await ensureSpellbookReady();
    const source = cleanText(req.body?.source, 20);
    if (req.file) {
      const text = req.file.buffer.toString('utf8');
      const isJson = req.file.originalname.toLowerCase().endsWith('.json') || text.trimStart().startsWith('{');
      res.json(isJson ? previewImport('notion', parseNotionExport(text)) : previewImport('archive', parseCommunityArchive(text)));
      return;
    }
    if (source === 'notion-live') { res.json(previewImport('notion', await pullNotionLive())); return; }
    if (source === 'notion-staged') {
      if (!existsSync(NOTION_EXPORT_FILE)) throw new SpellbookError('There is no Notion pull waiting in the house.');
      res.json(previewImport('notion', parseNotionExport(await fs.readFile(NOTION_EXPORT_FILE, 'utf8'))));
      return;
    }
    if (source === 'archive-staged') {
      if (!existsSync(COMMUNITY_ARCHIVE_FILE)) throw new SpellbookError('There is no community archive waiting in the house.');
      res.json(previewImport('archive', parseCommunityArchive(await fs.readFile(COMMUNITY_ARCHIVE_FILE, 'utf8'))));
      return;
    }
    throw new SpellbookError('Pick a vault: drop the community archive file, or bring in Notion.');
  } catch (error) { sendError(res, error, 'vault preview'); }
});

router.post('/studio/spellbook/vaults/commit', async (req, res) => {
  try {
    const token = cleanText((req.body as { token?: string }).token, 64);
    if (!token) throw new SpellbookError('Run the dry run first.');
    res.json({ ...(await commitImport(token)), neutralize: neutralizeStatus() });
  } catch (error) { sendError(res, error, 'vault commit'); }
});

router.get('/studio/spellbook/vaults/neutralize', (_req, res) => { res.json(neutralizeStatus()); });
router.post('/studio/spellbook/vaults/neutralize', (_req, res) => { startNeutralizePass(); res.json(neutralizeStatus()); });

// ─── Face transplant · Smash & Mash ────────────────────────────────
// From the drop screen. Face transplant: the dropped picture (base) plus up to
// three faces, each from a drawer (its first photo) or a one-off upload, in the
// order she picked them. Smash & Mash: the dropped picture plus a second one.
// No look on either. The pictures go to the engine in this exact order, and
// every one of them is needed, so nothing is dropped to fit a model.
const transformUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 2 + MAX_FACES } });

async function stagePicture(file: Express.Multer.File): Promise<{ path: string; width: number; height: number }> {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try { meta = await sharp(file.buffer, { limitInputPixels: 40_000_000 }).metadata(); }
  catch { throw new TransformError('A picture could not be read. Use PNG, JPEG, WebP or GIF.'); }
  if (!meta.width || !meta.height || !['png', 'jpeg', 'webp', 'gif'].includes(meta.format ?? '')) throw new TransformError('A picture could not be read. Use PNG, JPEG, WebP or GIF.');
  const token = await saveOneOffReference(file.originalname || `picture.${meta.format}`, file.buffer);
  const rotated = (meta.orientation ?? 1) >= 5;
  return { path: join(STUDIO_UPLOADS_DIR, token), width: rotated ? meta.height : meta.width, height: rotated ? meta.width : meta.height };
}

router.post('/studio/spellbook/transform', transformUpload.fields([{ name: 'base', maxCount: 1 }, { name: 'second', maxCount: 1 }, { name: 'faces', maxCount: MAX_FACES }]), async (req, res) => {
  try {
    const files = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    const kind = b.kind as TransformKind;
    if (kind !== 'face-transplant' && kind !== 'smash') throw new TransformError('Choose Face transplant or Smash & Mash.');
    const baseFile = files.base?.[0];
    if (!baseFile) throw new TransformError('Drop a picture first.');

    const settings = getImageGenSettings();
    const backend = b.backend || settings.backend;
    if (backend !== 'codex' && backend !== 'openart') throw new TransformError('This needs Codex or OpenArt, the engines that can take pictures.');

    const base = await stagePicture(baseFile);
    const refs = [base.path];
    let prompt: string;
    let guidance: string;
    const people: string[] = [];
    if (kind === 'smash') {
      const second = files.second?.[0];
      if (!second) throw new TransformError('Smash & Mash needs a second picture.');
      refs.push((await stagePicture(second)).path);
      prompt = transformPrompt('smash');
      guidance = transformGuidance('smash');
    } else {
      // facesOrder: [{ "drawer": "companion-a" } | { "upload": 0 }, ...] in her order;
      // an upload index points into the 'faces' files.
      let picks: unknown;
      try { picks = JSON.parse(b.facesOrder ?? '[]'); } catch { picks = null; }
      if (!Array.isArray(picks) || !picks.length || picks.length > MAX_FACES) throw new TransformError(`Pick one to ${MAX_FACES} faces.`);
      const uploads = files.faces ?? [];
      for (const pick of picks as Array<{ drawer?: unknown; upload?: unknown }>) {
        if (typeof pick?.drawer === 'string') {
          if (!isKnownDrawer(pick.drawer)) throw new TransformError(`There is no drawer called "${pick.drawer}".`);
          const photo = (await referencePaths(pick.drawer))[0];
          if (!photo) throw new TransformError(`${pick.drawer} has no photos in their drawer yet.`);
          refs.push(photo);
          people.push(pick.drawer);
        } else if (typeof pick?.upload === 'number' && uploads[pick.upload]) {
          refs.push((await stagePicture(uploads[pick.upload])).path);
        } else {
          throw new TransformError('A face picture is missing. Pick it again.');
        }
      }
      prompt = transformPrompt('face-transplant', { faces: picks.length, assignments: b.assignments, extraChanges: b.extraChanges });
      guidance = transformGuidance('face-transplant', { faces: picks.length, assignments: b.assignments });
    }

    // The finished picture matches the dropped one's shape (Face transplant);
    // a blend takes the first picture's shape too.
    const size = closestSize(base.width, base.height);
    const label = kind === 'smash' ? 'Smash & Mash' : `Face transplant${people.length ? `: ${people.join(', ')}` : ''}`;
    const jobId = startGenerateJob(
      {
        // Codex hears the picture order as its reference line; OpenArt has no such
        // line, so the order rides at the end of the words instead.
        prompt: backend === 'openart' ? `${prompt}\n\n${guidance}` : prompt,
        extraRefs: refs, size, refGuidance: guidance, refsRequired: true, backend,
        ...(backend === 'codex' && b.codexModel ? { codexModel: b.codexModel } : {}),
        ...(backend === 'openart' && b.openartModel ? { openartModel: b.openartModel, openartMedia: 'image' as const } : {}),
      },
      async (result) => {
        const { width, height } = galleryDimensions(size);
        await recordGalleryMeta(result.filename, {
          createdAt: new Date().toISOString(),
          prompt: label,
          model: result.model,
          backend: result.backend,
          width,
          height,
          aspectRatio: size,
          references: people.length ? people : undefined,
        });
      },
    );
    res.json({ jobId });
  } catch (error) {
    if (error instanceof TransformError) { res.status(400).json({ error: error.message }); return; }
    sendError(res, error, 'transform');
  }
});

export default router;
