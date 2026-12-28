// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Pure helpers for the setup wizard (scripts/setup.mjs), kept apart so they
// can be tested without a terminal.

/** True when `tz` is a time zone this machine's Intl knows (e.g. "America/New_York"). */
export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

/**
 * The machine's own zone, or null when it can't be trusted as the person's.
 * Cloud VMs almost always report UTC, which is nobody's real clock, so UTC
 * counts as "unknown" and the wizard asks instead of guessing.
 */
export function trustedDetectedTimezone(detected) {
  if (!isValidTimezone(detected)) return null;
  const tz = detected.trim();
  if (tz === 'UTC' || tz === 'Etc/UTC' || tz === 'Etc/Universal' || tz === 'Universal' || tz === 'Zulu') return null;
  return tz;
}

/**
 * A house name turned into a pm2 process name: lowercase letters, digits and
 * single dashes. Two houses on one machine need different names, or pm2 treats
 * them as the same app.
 */
export function processNameFor(houseName) {
  const slug = String(houseName ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'bytelight';
}

/**
 * The id of the house's own brain. It must never be a companion's id: replies
 * the companions share are filed under the brain, so a house called Teacup
 * with a Teacup in it would show everyone's words under Teacup's name.
 *
 * Running setup again keeps the id the house already has (`before`): everyone
 * in it is seated on that brain, and a new id would leave them behind.
 */
export function brainIdFor(houseName, residentNames = [], before = null) {
  if (before) return before;
  const taken = new Set(residentNames.map(processNameFor));
  let id = `${processNameFor(houseName)}-house`;
  while (taken.has(id)) id += '-house';
  return id;
}

/** The brain id in an existing bytelight.yaml, or null. */
export function brainIdIn(yamlText = '') {
  return /^\s*local_brain_id:\s*["']?([^"'\s#]+)/m.exec(yamlText)?.[1] ?? null;
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names) {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/**
 * The engines a house can run on, as the wizard offers them. Each entry says
 * what the house's default model becomes and what to do to sign in. Picking
 * one is only the starting default: every thread and the whole house can be
 * switched to another engine later in the app.
 */
/**
 * Switches every house needs in .env, whatever engine was picked first.
 * The Claude CLI lane stays asleep until a thread actually uses it, so it is
 * always switched on: picking Codex today and swapping to Claude later just works.
 */
export const ENV_SWITCHES = [
  { key: 'CLAUDE_CLI_HEARTBEAT_ENABLED', value: 'true', note: 'The warm Claude CLI lane. It only wakes when a thread uses it.' },
];

/** Adds each missing switch to an .env text. Never changes a line the person already set. */
export function withEnvSwitches(envText = '') {
  let out = envText;
  for (const sw of ENV_SWITCHES) {
    if (new RegExp(`^\\s*${sw.key}\\s*=`, 'm').test(out)) continue;
    if (out && !out.endsWith('\n')) out += '\n';
    out += `# ${sw.note}\n${sw.key}=${sw.value}\n`;
  }
  return out;
}

/**
 * On a Mac with Node from nodejs.org, `npm install -g` writes to a folder only
 * the system owns and stops with EACCES. These lines give npm a folder in the
 * person's own home instead. Never sudo. [] on every other machine.
 */
export function npmPrefixSteps(platform) {
  if (platform !== 'darwin') return [];
  return [
    'mkdir -p ~/.npm-global',
    'npm config set prefix ~/.npm-global',
    `echo 'export PATH="$HOME/.npm-global/bin:$PATH"' >> ~/.zshrc`,
    'source ~/.zshrc',
  ];
}

export const ENGINES = [
  {
    key: 'claude-cli',
    label: 'Claude, CLI lane (recommended): one warm Claude session that stays open, your Claude plan login',
    model: 'claude-cli/claude-sonnet-5-5',
    signIn: [
      'Install Claude Code:  npm install -g @anthropic-ai/claude-code',
      'Sign in:              claude auth login',
    ],
  },
  {
    key: 'claude-sdk',
    label: "Claude, Claude's SDK lane: starts Claude fresh for every message, same Claude plan login",
    model: 'sonnet', // "latest Sonnet" on the SDK lane
    signIn: [
      'Install Claude Code:  npm install -g @anthropic-ai/claude-code',
      'Sign in:              claude auth login',
    ],
  },
  {
    key: 'codex',
    label: 'Codex (your ChatGPT login)',
    model: 'codex-cli/gpt-6.1-sol',
    signIn: [
      'Install Codex:  npm install -g @openai/codex',
      'Sign in:        codex login   (on a server with no browser: codex login --device-auth)',
    ],
  },
  {
    key: 'gemini',
    label: 'Gemini through the Antigravity CLI (your Google login)',
    model: 'antigravity/gemini-4-neon-high',
    signIn: [
      "Install Google's Antigravity CLI (agy) and sign in to it with your Google account.",
      'The house looks for it at ~/.local/bin/agy. Somewhere else? Set ANTIGRAVITY_CLI_PATH to its full path.',
    ],
  },
  {
    key: 'api',
    label: 'An API key (OpenRouter, Grok, Groq, OpenAI, Ollama)',
    model: null, // the person picks one from their provider's own list
    signIn: [],
  },
];

/** API providers the wizard can set up, and where their model lists live. */
export const API_PROVIDERS = [
  { key: 'openrouter', label: 'OpenRouter (many models, one key)', models: 'https://openrouter.ai/models' },
  { key: 'xai', label: 'Grok (xAI)', models: 'https://docs.x.ai/docs/models' },
  { key: 'groq', label: 'Groq', models: 'https://console.groq.com/docs/models' },
  { key: 'openai', label: 'OpenAI', models: 'https://platform.openai.com/docs/models' },
  { key: 'ollama', label: 'Ollama (local, or Ollama Cloud)', models: 'https://ollama.com/library' },
];

/** Double quotes and backslashes escaped for a YAML double-quoted string. */
export function yamlQuote(value) {
  return `"${String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * The yaml lines an engine choice produces: the default model, and for an API
 * key the one provider block it needs. Returns { model, providersYaml }.
 */
export function engineSettings(engineKey, api = {}) {
  const engine = ENGINES.find((e) => e.key === engineKey);
  if (!engine) throw new Error(`unknown engine: ${engineKey}`);
  if (engine.key !== 'api') return { model: engine.model, providersYaml: 'providers: {}\n' };
  const provider = API_PROVIDERS.find((p) => p.key === api.provider);
  if (!provider) throw new Error(`unknown API provider: ${api.provider}`);
  const modelId = String(api.model ?? '').trim();
  if (!modelId) throw new Error('an API engine needs a model id');
  const lines = ['providers:', `  ${provider.key}:`];
  if (provider.key === 'ollama') lines.push(`    base_url: ${yamlQuote(api.baseUrl || 'http://localhost:11434')}`);
  if (api.key) lines.push(`    api_key: ${yamlQuote(api.key)}`);
  if (provider.key === 'ollama' || provider.key === 'openai') lines.push('    enabled: true');
  return { model: `${provider.key}/${modelId}`, providersYaml: lines.join('\n') + '\n' };
}
