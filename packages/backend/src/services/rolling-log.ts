// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * An append-only JSONL log that keeps roughly its last `maxLines` lines.
 *
 * The memory monitor used to read the whole trace back after every 15-second
 * sample and, once full, rewrite all of it every time (about 1 MB, 5,760
 * times a day). This keeps the line count in memory, counts the file once,
 * and trims only when the log is `slack` past the limit, back down to the
 * limit. Retention stays the same, give or take that slack.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'fs';

export interface RollingLogFs {
  append: (path: string, text: string) => void;
  read: (path: string) => string;
  write: (path: string, text: string) => void;
  exists: (path: string) => boolean;
}

const realFs: RollingLogFs = {
  append: (p, t) => appendFileSync(p, t),
  read: (p) => readFileSync(p, 'utf8'),
  write: (p, t) => writeFileSync(p, t),
  exists: (p) => existsSync(p),
};

export function createRollingLog(path: string, maxLines: number, slack = 0.1, fs: RollingLogFs = realFs) {
  const trimAbove = maxLines + Math.round(maxLines * slack);
  let lines: number | null = null;
  return {
    /** Append one line. Returns true when this call trimmed the file. */
    append(line: string): boolean {
      fs.append(path, line + '\n');
      if (lines === null) {
        const text = fs.exists(path) ? fs.read(path).trimEnd() : '';
        lines = text ? text.split('\n').length : 0;
      } else {
        lines++;
      }
      if (lines <= trimAbove) return false;
      const all = fs.read(path).trimEnd().split('\n');
      fs.write(path, all.slice(all.length - maxLines).join('\n') + '\n');
      lines = Math.min(all.length, maxLines);
      return true;
    },
  };
}
