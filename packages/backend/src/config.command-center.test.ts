// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A fresh install's bytelight.yaml (written by the setup wizard) has no
// command_center key, so the default decides whether the Command Center app
// works at all. It is on, matching examples/bytelight.yaml.
//
// Run with: npx tsx --test packages/backend/src/config.command-center.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a config with no command_center key leaves the Command Center on', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-default-test-'));
  const yamlPath = join(dir, 'bytelight.yaml');
  writeFileSync(yamlPath, 'identity:\n  companion_name: Companion\n  user_name: Sam\n  timezone: UTC\n', 'utf-8');
  const { loadConfig } = await import('./config.js');
  const cfg = loadConfig(yamlPath);
  assert.equal(cfg.command_center.enabled, true);
  assert.equal(cfg.command_center.default_person, 'user');
});
