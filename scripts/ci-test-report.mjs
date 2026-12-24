#!/usr/bin/env node
// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
//
// The advisory test run's report (.github/workflows/tests.yml).
//
//   node scripts/ci-test-report.mjs shared backend phone
//
// Reads each workspace's test log (test-<workspace>.log, node:test TAP) and
// exit code (test-<workspace>.exit), compares the failing tests with
// .github/known-failing-tests.txt, writes a summary to the run page
// ($GITHUB_STEP_SUMMARY, or stdout) and exits 1 only when something NEW fails:
// a test not on the known list, a type check that failed, or a suite that
// stopped without reporting. Known failures are listed but never turn it red.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

export function readKnown(text) {
  const known = new Set();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line && !line.startsWith('#')) known.add(line);
  }
  return known;
}

/** Top-level failures in a node:test TAP log, as "<workspace>: <name>". */
export function failuresIn(workspace, tap) {
  const out = [];
  for (const line of tap.split('\n')) {
    const m = /^not ok \d+ - (.+?)\s*(?:#.*)?$/.exec(line);
    if (m) out.push(`${workspace}: ${m[1]}`);
  }
  return out;
}

/** Whether the log reached the runner's closing summary. */
export function finished(tap) {
  return /^# tests \d+/m.test(tap) && /^# fail \d+/m.test(tap);
}

export function compare({ workspaces, logs, exits, known, checkOutcome }) {
  const fresh = [];
  const stillKnown = [];
  const unfinished = [];
  const seen = new Set();
  for (const w of workspaces) {
    const tap = logs[w] ?? '';
    for (const f of failuresIn(w, tap)) {
      seen.add(f);
      (known.has(f) ? stillKnown : fresh).push(f);
    }
    if (!finished(tap) || (exits[w] !== 0 && failuresIn(w, tap).length === 0)) unfinished.push(w);
  }
  const nowPassing = [...known].filter((k) => workspaces.some((w) => k.startsWith(`${w}: `)) && !seen.has(k));
  const checkFailed = checkOutcome === 'failure';
  return { fresh, stillKnown, unfinished, nowPassing, checkFailed, red: fresh.length > 0 || unfinished.length > 0 || checkFailed };
}

export function summary(r) {
  const lines = [];
  lines.push(r.red ? '## Tests: something new needs a look' : '## Tests: nothing new broke');
  lines.push('');
  lines.push('This run is advisory: it reports, and never blocks a merge.');
  lines.push('');
  if (r.checkFailed) lines.push('- **Type check failed.** See the "Type check" step.');
  for (const w of r.unfinished) lines.push(`- **${w} tests stopped without finishing.** See the "Tests" step's log.`);
  if (r.fresh.length) {
    lines.push('', `### New failures (${r.fresh.length})`, '');
    for (const f of r.fresh) lines.push(`- ${f}`);
  }
  if (r.stillKnown.length) {
    lines.push('', `### Already failing on main (${r.stillKnown.length}, from .github/known-failing-tests.txt)`, '');
    for (const f of r.stillKnown) lines.push(`- ${f}`);
  }
  if (r.nowPassing.length) {
    lines.push('', `### On the known list but passing now (${r.nowPassing.length}): their lines can be deleted`, '');
    for (const f of r.nowPassing) lines.push(`- ${f}`);
  }
  return lines.join('\n') + '\n';
}

function main(workspaces) {
  const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
  const logs = {};
  const exits = {};
  for (const w of workspaces) {
    logs[w] = read(`test-${w}.log`);
    const code = parseInt(read(`test-${w}.exit`).trim(), 10);
    exits[w] = Number.isFinite(code) ? code : 1;
  }
  const r = compare({ workspaces, logs, exits, known: readKnown(read('.github/known-failing-tests.txt')), checkOutcome: process.env.CHECK_OUTCOME });
  const text = summary(r);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  process.stdout.write(text);
  for (const f of r.fresh) console.log(`::error title=New test failure::${f}`);
  for (const f of r.stillKnown) console.log(`::notice title=Already failing on main::${f}`);
  process.exitCode = r.red ? 1 : 0;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main(process.argv.slice(2));
}
