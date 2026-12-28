// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * A house whose brain has a companion's name.
 *
 * Setup used to offer the first companion's name as the house name, and the
 * house's brain took that id too. Replies the companions share are filed under
 * the brain, so every one of them showed as that one companion's.
 *
 * Once, at start, the brain gets an id of its own: the companions are seated
 * on it, the house's engine choices follow it, shared replies already in the
 * chat are filed under it, and bytelight.yaml says so. A companion's own
 * replies (their own lane) stay theirs. All of it happens or none of it does.
 */
import { readFileSync, renameSync, writeFileSync, statSync, realpathSync } from 'fs';
import type Database from 'better-sqlite3';
import { findBytelightConfigPath, reloadConfig } from '../config.js';
import { getLocalBrainId } from './local-brain.js';

const LINE = /^(\s*local_brain_id:\s*)(["']?)([^"'\s#]+)\2/m;

/** The yaml with its brain id changed and nothing else, or null when that line isn't the one in use. */
export function yamlWithBrain(text: string, from: string, to: string): string | null {
  const m = LINE.exec(text);
  if (!m || m[3] !== from) return null;
  return text.slice(0, m.index) + `${m[1]}"${to}"` + text.slice(m.index + m[0].length);
}

/** Returns the new id, or null when there was nothing to do (or it couldn't be done). */
export function giveBrainItsOwnId(db: Database.Database, configPath: string | null = findBytelightConfigPath(), reload: () => unknown = reloadConfig): string | null {
  const from = getLocalBrainId();
  // An id set in the environment isn't ours to change.
  if (!configPath || process.env.BYTELIGHT_LOCAL_BRAIN_ID?.trim()) return null;
  const has = db.prepare('SELECT 1 FROM companions WHERE id = ?');
  if (!has.get(from)) return null;

  let to = `${from}-house`;
  const used = db.prepare('SELECT 1 FROM companions WHERE id = ? OR brain = ?');
  while (used.get(to, to)) to += '-house';

  const before = readFileSync(configPath, 'utf8');
  const after = yamlWithBrain(before, from, to);
  if (after === null) return null;

  const target = realpathSync(configPath);
  const write = (text: string) => {
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, text, { encoding: 'utf8', mode: statSync(target).mode & 0o777 });
    renameSync(tmp, target);
  };
  let written = false;
  try {
    db.transaction(() => {
      db.prepare('UPDATE companions SET brain = ? WHERE brain = ?').run(to, from);
      db.prepare('UPDATE companion_settings SET companion_id = ? WHERE companion_id = ?').run(to, from);
      db.prepare(
        `UPDATE messages SET companion_id = ? WHERE companion_id = ? AND role = 'companion'
           AND CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.lane') END LIKE '%:primary'`,
      ).run(to, from);
      write(after);
      written = true;
    })();
  } catch (err) {
    if (written) write(before);
    throw err;
  }
  reload();
  return to;
}
