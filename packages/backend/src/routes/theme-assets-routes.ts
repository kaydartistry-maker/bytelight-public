// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// ============================================================================
// The picture library: the grid of saved pictures the glass texture and the
// border picture pick from. Upload once, reuse anywhere, delete what she
// doesn't want; a picture her saved theme still uses can't be deleted.
//
//   GET    /theme-assets            -> { assets }
//   POST   /theme-assets            <- multipart { file, kind: image|font } -> 201 { asset }
//   GET    /theme-assets/:id/file   -> the file
//   DELETE /theme-assets/:id        -> { deleted } | 409 while a theme uses it
//
// Single sovereign user: mounted behind authMiddleware in routes/api.ts like
// every other owner route. No second login wall, no rate limiter.
// ============================================================================
import { Router, type Response } from 'express';
import multer from 'multer';
import { getConfig } from '../services/db.js';
import { ThemeAssetStore, ThemeAssetError, DEFAULT_THEME_ASSET_LIMITS, type ThemeAssetKind } from '../services/theme-assets.js';

/** The synced setup ({ theme, appSettings, ... }), or null when none is saved. Throws if it can't be read. */
function readSyncedSetup(): unknown {
  const raw = getConfig('app_settings_sync');
  if (!raw) return null;
  const saved = JSON.parse(raw) as { settings?: unknown };
  return saved.settings ?? null;
}

export interface ThemeAssetsRouteOptions { store?: ThemeAssetStore; readSetup?: () => unknown }

export function createThemeAssetsRoutes(options: ThemeAssetsRouteOptions = {}): Router {
  const router = Router();
  // Routes are composed before server.ts loads the config, so the default
  // store (which reads the data folder from it) is made on first use.
  let store = options.store;
  const assetStore = () => store ??= new ThemeAssetStore();
  const readSetup = options.readSetup ?? readSyncedSetup;
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: options.store?.limits.maxBytes ?? DEFAULT_THEME_ASSET_LIMITS.maxBytes, files: 1, fields: 1, fieldSize: 20 } });
  const fail = (res: Response, error: unknown): void => {
    if (error instanceof ThemeAssetError) res.status(error.status).json({ error: error.message });
    else res.status(500).json({ error: 'Picture library operation failed' });
  };

  router.use('/theme-assets', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  router.get('/theme-assets', (_req, res) => {
    try { res.json({ assets: assetStore().list() }); } catch (error) { fail(res, error); }
  });

  router.post('/theme-assets', (req, res) => {
    upload.single('file')(req, res, async (error) => {
      if (error) {
        res.status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'That picture is too big or could not be read' });
        return;
      }
      if (!req.file || !['image', 'font'].includes(req.body?.kind)) {
        res.status(400).json({ error: 'Supply a file and kind image or font' });
        return;
      }
      try {
        const asset = await assetStore().save(req.file.buffer, req.file.originalname, req.body.kind as ThemeAssetKind);
        res.status(201).json({ asset });
      } catch (failure) { fail(res, failure); }
    });
  });

  router.get('/theme-assets/:id/file', (req, res) => {
    try {
      const result = assetStore().get(req.params.id);
      if (!result) { res.status(404).json({ error: 'Picture not found' }); return; }
      res.setHeader('Content-Type', result.asset.mime);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Disposition', 'inline');
      res.sendFile(result.path, (err) => { if (err && !res.headersSent) res.status(500).json({ error: 'Picture unavailable' }); });
    } catch (error) { fail(res, error); }
  });

  router.delete('/theme-assets/:id', (req, res) => {
    try {
      // If the saved setup can't be read, nothing is deletable: an in-use
      // picture must never vanish from under her theme.
      let setup: unknown;
      try { setup = readSetup(); } catch { res.status(409).json({ error: 'Could not check whether your theme uses this picture' }); return; }
      if (!assetStore().remove(req.params.id, setup)) { res.status(404).json({ error: 'Picture not found' }); return; }
      res.json({ deleted: true });
    } catch (error) { fail(res, error); }
  });

  return router;
}
