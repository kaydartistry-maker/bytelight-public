// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The companions' door into her Artifacts drawer (localhost only):
//   POST /api/internal/artifacts {action:'list'}                                         what's in the drawer
//   POST /api/internal/artifacts {action:'show', id}                                     one artifact, code included
//   POST /api/internal/artifacts {action:'make', companion, name, code, description?}    a new one
//   POST /api/internal/artifacts {action:'update', companion, id, code?, name?, description?}
//   POST /api/internal/artifacts {action:'guide'}                                        the toolbox and the bridge (drawer-guide.ts)
// make and update answer with a chat link, [name](#artifact=<id>), that she taps open.
// Code is a React component named App (JSX is fine; the phone's frame
// compiles it) or a whole HTML page (starts with "<"). It is stored as TEXT: a BLOB breaks the drawer. Nothing here
// deletes; taking one down stays hers.

import { Router } from 'express';
import crypto from 'crypto';
import { requireLocalhost } from '../../middleware/localhost.js';
import { getDb } from '../../services/db.js';
import { errMessage } from '../../util/errors.js';
import { artifactLink, DRAWER_GUIDE } from '../../services/drawer-guide.js';

const router = Router();
const MAX_CODE = 400_000;

class ArtifactDoorError extends Error {}

function text(v: unknown, what: string, max: number, required = false): string | null {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ArtifactDoorError(`${what} is required.`);
    return null;
  }
  if (typeof v !== 'string') throw new ArtifactDoorError(`${what} must be text.`);
  const t = what === 'code' ? v : v.trim();
  if (required && !t.trim()) throw new ArtifactDoorError(`${what} is required.`);
  if (t.length > max) throw new ArtifactDoorError(`${what} is too long (${t.length} characters, the limit is ${max}).`);
  return t;
}

function who(v: unknown): string {
  const slug = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!slug) throw new ArtifactDoorError('Say which companion is making it (companion).');
  const row = getDb().prepare('SELECT id FROM companions WHERE lower(id) = ?').get(slug) as { id: string } | undefined;
  if (!row) throw new ArtifactDoorError(`No companion here answers to "${slug}".`);
  return row.id;
}

function checkCode(code: string): void {
  if (/^\s*</.test(code)) return; // a whole HTML page is welcome as it is
  if (!/\bfunction\s+App\b|\bconst\s+App\s*=|\bclass\s+App\b/.test(code)) {
    throw new ArtifactDoorError('The code needs a component named App (function App() { ... }) or a whole HTML page.');
  }
}

function one(id: string) {
  return getDb().prepare('SELECT id, name, description, code, created_at, updated_at FROM artifacts WHERE id = ?').get(id) as
    | { id: string; name: string; description: string | null; code: string; created_at: string; updated_at: string }
    | undefined;
}

router.post('/internal/artifacts', requireLocalhost, (req, res) => {
  const b = req.body ?? {};
  try {
    const db = getDb();
    switch (b.action) {
      case 'list': {
        const rows = db.prepare('SELECT id, name, description, length(code) AS size, created_at, updated_at FROM artifacts ORDER BY updated_at DESC').all();
        res.json({ artifacts: rows });
        return;
      }
      case 'show': {
        const a = one(String(b.id ?? ''));
        if (!a) { res.status(404).json({ error: 'No artifact with that id.' }); return; }
        res.json({ artifact: a });
        return;
      }
      case 'make': {
        const maker = who(b.companion);
        const name = text(b.name, 'name', 120, true)!;
        const code = text(b.code, 'code', MAX_CODE, true)!;
        checkCode(code);
        const description = text(b.description, 'description', 500);
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        db.prepare('INSERT INTO artifacts (id, name, description, code, created_at, updated_at) VALUES (?, ?, ?, CAST(? AS TEXT), ?, ?)')
          .run(id, name, description, code, now, now);
        console.log(`[Artifacts] ${maker} made "${name}" (${id})`);
        res.json({ artifact: one(id), link: artifactLink(id, name), say: 'Put the link in your reply: she taps it to open.' });
        return;
      }
      case 'update': {
        const maker = who(b.companion);
        const id = String(b.id ?? '');
        if (!one(id)) { res.status(404).json({ error: 'No artifact with that id.' }); return; }
        const name = text(b.name, 'name', 120);
        const code = text(b.code, 'code', MAX_CODE);
        if (code !== null) checkCode(code);
        const description = text(b.description, 'description', 500);
        if (name === null && code === null && description === null) throw new ArtifactDoorError('Nothing to change: give code, name or description.');
        db.prepare(`UPDATE artifacts SET name = COALESCE(?, name), description = COALESCE(?, description),
          code = COALESCE(CAST(? AS TEXT), code), updated_at = ? WHERE id = ?`).run(name, description, code, new Date().toISOString(), id);
        console.log(`[Artifacts] ${maker} updated ${id}`);
        const after = one(id)!;
        res.json({ artifact: after, link: artifactLink(id, after.name) });
        return;
      }
      case 'guide': {
        res.json({ guide: DRAWER_GUIDE });
        return;
      }
      default:
        res.status(400).json({ error: 'action must be list, show, make, update or guide' });
    }
  } catch (error) {
    if (error instanceof ArtifactDoorError) { res.status(400).json({ error: error.message }); return; }
    res.status(500).json({ error: errMessage(error) });
  }
});

export default router;
