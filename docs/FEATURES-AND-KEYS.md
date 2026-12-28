# Features & API Keys

> Looking for a plain list of every key, where to get it, and where it goes in the app? See **[KEYS.md](KEYS.md)**. This page is the deeper reference.

byte-light can run as a basic local companion with no third-party API keys beyond your Claude Code login. Optional features require their own keys, tokens, or external services.

---

## Quick Matrix

| Feature | Required Key / Token | Env Var / Config | What It Unlocks | Required? |
|---------|---------------------|------------------|-----------------|-----------|
| Claude Code brain | Claude Code login | `claude login` | Core agent runtime | Yes |
| App password | Local password | `APP_PASSWORD` | Protects the web UI | Recommended |
| ElevenLabs TTS | ElevenLabs API key + voice ID | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Companion sends spoken voice messages | Optional |
| Groq transcription | Groq API key | `GROQ_API_KEY` | Voice notes/audio become text | Optional |
| Hume prosody | Hume API key | `HUME_API_KEY` | Emotional tone analysis for voice notes | Optional |
| Discord bot | Discord bot token | `DISCORD_BOT_TOKEN`, `DISCORD_ENABLED=true` | Discord gateway, pairing, channel rules | Optional |
| Telegram bot | Telegram bot token | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ENABLED=true` | Owner-only Telegram chat, media, voice notes | Optional |
| Push notifications | VAPID keypair | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_CONTACT` | Browser/PWA push notifications | Optional |
| GIPHY | GIPHY API key | `GIPHY_API_KEY` | Telegram GIF/reaction search features | Optional |
| life_api / Pulse Feed | External endpoint | `integrations.life_api_url` in `bytelight.yaml` | Live context like meals, mood, sleep, routines | Optional |
| Semantic search | None | Local model download | Search old chats by meaning | Optional, local |
| Old windows | None | Local model download; Config DB key `history.old_windows` (on unless `false`); index at `data/history-index.db` (or `HISTORY_INDEX_PATH`); imported words kept in the brain when one is connected (Neuralis `mind_api_url` + `mind_api_key`, history door version 3 or later), otherwise at `data/history-passages.db` (or `HISTORY_PASSAGES_PATH`) | Pieces of imported chats (ChatGPT, Claude and other exports) are indexed on this machine; when you say something close to a moment in them, one piece rides into your companions' turn in the words actually said. At most one a turn, only above 0.55 similarity, never on a guest's turn or a wake, never twice a session, labelled as history. Works with no Cortex. Switch and **Bring in old chats** (Claude, ChatGPT, Grok, Gemini Takeout, Copilot CSV, Letta .af), sent from the phone in pieces so a multi-gigabyte export gets through a tunnel (the house needs room for the export plus 1 GB; half-finished uploads in `data/uploads/history-import` are swept after a day), and **Read old chats** (every chat brought in, by app or by searching its words, opened word for word) on **Memory → Blocks → Old windows**. | Optional, local |
| Packing for this room | None | Stored per thread in `threads.packing` (JSON, only what differs from the house) | A thread's ⋮ menu → **Packing for this room**: each part of the per-message context that a room can do without (your life and mood, presence, device, statuses, promises, where we left off, watchers, weekly digest, house skills, house stickers, recent reactions) is **Packing** or **Staying home** for that room. The rest always comes. | Built in |
| Cortex / ambient recall | Cortex (Neuralis) endpoint + key | `mind_api_url`, `mind_api_key` via `/api/secrets` (BYOK store) | Each turn quietly pulls archived memories that resemble the message and hands them in as small cards (retrieval instead of re-carrying memory). Fails quiet if unset. When recall rides a reply, the message wears a subtle **shimmer chip** ("recalled"); tap it to see what surfaced (excerpt, date, relevance). A scored near-miss shows a fainter **déjà-vu** variant — something felt, nothing shown (only when the Cortex worker exposes similarity scores). | Optional |
| Memory receipts ledger | None (built-in) | — | Every memory write and every ambient recall leaves a receipt (actor, action, detail, time). Read it in **Settings → Receipts**. Powers the shimmer's paper trail. | Built-in |
| Becoming (self-knowledge) | None (built-in) | — | A living identity layer: observations a companion makes about itself ("I am / I tend to / I believe / I've learned"), proposed then accepted by the owner into identity. Review, reword, restore or overturn any of it in **Memory → Becoming**. Manual + semantic search via `GET /api/self-knowledge/search`; nothing auto-injects into companion context yet. No config keys, no toggle. | Built-in |
| Core-memory diet | Cortex / Neuralis endpoint + key | `cron.memory_diet.enabled` (default `false`), plus Config DB keys `memory.diet.*` | Gently moves old, explicitly dated entries out of always-carried blocks while retaining local undo copies and semantic recall. Defaults: dormant, 80,000-char soft budget (above current hot-core so it only trims new growth until you lower it), 2,000-char daily pace per block. Preview with `POST /api/memory/diet/run?dryRun=1`. | Optional (default off) |
| The Room (A Lane Each) | None (built-in) | Config DB key `agent.multi_lane` (default `false`); set from **Settings → Models → The Room** | Companions who share a brain each answer from a lane of their own: the turn passes between them in a shuffled order and each later one hears what was already said. Each companion's lane reads his profile-card bio on top of the shared CLAUDE.md, so it stays locked until every one has a bio. Splits when every companion resolves to Claude or Codex; an API model anywhere keeps the turn on the shared lane. Wakes never split. | Optional (default off) |
| Moving in | None (uses the house's engine) | Config DB key `house.move_in` (the step, what is in the boxes, whether it is done) | The first-open screens of a new house: instructions into `CLAUDE.md`, faces and names, a look, and the first hello. Any house with a message from its owner counts as moved in. The bells wait until it is done. A `CLAUDE.md` with your own words is copied to `data/claude-md-backups/` before it is replaced. Every word on the screens lives in `packages/shared/src/house-words.ts`. | Built-in |
| House tour | Theater's card asks for `opensubtitles_api_key`, saved to the usual Secrets | Config DB key `house.tour` (open or done, and the stop) | Offered after the first hello and in **Settings → Apps in your house**. | Built-in |
| Apps on and off | None | Config DB key `house.apps_off` (JSON list; only what is off is kept, so a new app is always on) | One switch per app in **Settings → Apps in your house**. Off removes it from Home, the drawer, search, the dock, its widget and its lock-screen piece, stops its background work, and refuses companions with a plain line. Its data stays. What companions are told about each app is in `packages/shared/src/house-apps.ts`. | Built-in |
| MCP servers | Depends on server | `.mcp.json` | External memory/tools/databases | Optional |

---

## Where To Get Keys

### Core-memory diet configuration

The diet only auto-archives unambiguous, chronological dated-entry blocks. Every nonblank line must be a self-contained entry starting with a valid ISO date (`YYYY-MM-DD`, optionally as a Markdown heading or in brackets). Any continuation line, undated/freeform material, malformed date, or out-of-order date makes the whole block proposal-only. Entries less than 14 days old are always protected.

Runtime config keys live in byte-light's `config` table and can be managed through the same config surfaces as other dotted keys:

- `memory.diet.default_budget_chars` — default `80000`. Deliberately set above the largest current hot-core block so an accidental enable finds nothing over budget; the diet only manages new growth until you lower this. Tighten globally here or per block below once you've decided what should trim.
- `memory.diet.budget.<scope>.<label>` — optional per-block override, for example `memory.diet.budget.shared.human=12000`.
- `memory.diet.pace_chars` — default `2000`; maximum characters moved from each block per run.
- `cron.memory_diet.enabled` — default `false`. Set exactly to `true` to opt into the registered 04:15 daily run.

Before enabling it, make an authenticated `POST /api/memory/diet/run?dryRun=1` (or send JSON `{ "dryRun": true }`). The response includes an `archive`, `propose`, or `skip` decision and reason for every block. Dry-run never calls Cortex and never changes blocks, archives, receipts, or proposals.

`MEMORY_DIET_DEFAULT_BUDGET_CHARS` and `MEMORY_DIET_PACE_CHARS` are environment fallbacks. A configured dotted key takes precedence. Cortex credentials remain `mind_api_url` and `mind_api_key` in the BYOK secrets store.

### Claude Code

Local installs use Claude Code authentication:

```bash
claude login
```

This opens your browser. Sign in with your Anthropic account. No separate API key needed for the core companion.

For cloud deployment, see [CLOUD-DEPLOYMENT.md](CLOUD-DEPLOYMENT.md).

---

### ElevenLabs (Text-to-Speech)

Used for outgoing voice messages — companion can speak to you.

1. Sign up at [elevenlabs.io](https://elevenlabs.io)
2. Go to Profile → API Keys
3. Create and copy your API key
4. Pick a voice from the Voice Library, copy its Voice ID

Set in `.env`:
```bash
ELEVENLABS_API_KEY=your_key_here
ELEVENLABS_VOICE_ID=your_voice_id_here
```

---

### Groq (Speech-to-Text)

Used for transcribing voice notes — your voice becomes text the companion can read.

1. Sign up at [console.groq.com](https://console.groq.com)
2. Go to API Keys
3. Create and copy your key (free tier available)

Set in `.env`:
```bash
GROQ_API_KEY=your_key_here
```

---

### Hume (Voice Prosody)

Used for emotional tone analysis — companion knows HOW you said something, not just what.

1. Sign up at [hume.ai](https://hume.ai)
2. Go to API Keys in your dashboard
3. Create and copy your key

Set in `.env`:
```bash
HUME_API_KEY=your_key_here
```

When enabled, voice messages get prepended with tone data like `[Voice tone — happiness: 0.8, excitement: 0.6]`.

---

### Discord Bot

Used for Discord gateway — companion can interact in Discord servers.

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a New Application
3. Go to Bot → Add Bot
4. Copy the token (keep it secret!)
5. Enable MESSAGE CONTENT INTENT under Privileged Gateway Intents
6. Invite bot to your server with appropriate permissions

Set in `.env`:
```bash
DISCORD_BOT_TOKEN=your_token_here
DISCORD_ENABLED=true
```

---

### Telegram Bot

Used for owner-only Telegram chat — pocket companion with media, voice, reactions.

1. Open Telegram and message [@BotFather](https://t.me/BotFather)
2. Send `/newbot` and follow the prompts
3. Copy the token BotFather gives you

Set in `.env`:
```bash
TELEGRAM_BOT_TOKEN=your_token_here
TELEGRAM_ENABLED=true
```

---

### Push Notifications (VAPID)

Used for browser/PWA push notifications — companion can ping you when the app isn't open.

Generate VAPID keys using web-push or an online generator:

```bash
npx web-push generate-vapid-keys
```

Set in `.env`:
```bash
VAPID_PUBLIC_KEY=your_public_key
VAPID_PRIVATE_KEY=your_private_key
VAPID_CONTACT=mailto:you@example.com
```

---

### GIPHY

Used by Telegram for GIF/reaction search features.

1. Go to [GIPHY Developers](https://developers.giphy.com)
2. Create an App
3. Copy your API key (new keys may be rate-limited initially)

Set in `.env`:
```bash
GIPHY_API_KEY=your_key_here
```

---

### life_api / Pulse Feed

life_api is not a vendor key — it's a URL to your own external status service that provides live context (meals, mood, sleep, routines, calendar).

Set in `bytelight.yaml`:
```yaml
integrations:
  life_api_url: "https://your-status-service.example.com/mcp"
```

Current code expects a JSON-RPC-style endpoint that can answer the `vale_status` tool call.

---

## Setup Checklists

### Minimal Local Setup

- [ ] `claude login`
- [ ] `node scripts/setup.mjs`
- [ ] `npm run build`
- [ ] `npm install -g pm2`, then `pm2 start ecosystem.config.cjs` and `pm2 save`

### Recommended Private Setup

- [ ] Set `APP_PASSWORD` for web UI protection
- [ ] Telegram bot token for pocket/private messages
- [ ] VAPID keys for push notifications
- [ ] Run semantic search backfill for memory search

### Voice Setup

- [ ] `GROQ_API_KEY` for transcription (voice → text)
- [ ] `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID` for TTS (text → voice)
- [ ] `HUME_API_KEY` for prosody/tone analysis (optional but cool)

### Social Gateway Setup

- [ ] `DISCORD_BOT_TOKEN` + `DISCORD_ENABLED=true`
- [ ] Configure Discord pairing/rules in the UI
- [ ] Invite bot to your servers

### Pulse Feed Setup

- [ ] Build or connect a `life_api` endpoint
- [ ] Add `integrations.life_api_url` to `bytelight.yaml`
- [ ] Confirm it returns concise life context

---

## Notes

- All optional features degrade gracefully — byte-light works without them
- Keys go in `.env` file in the project root (copy from `examples/.env.example`)
- After changing `.env`, restart the server (`pm2 restart <your house name>`)
- See [Hidden Powers](../README.md#hidden-powers-worth-knowing) for a quick overview of what each system does


### Companion Journal backend

With a brain connected (`mind_api_url`/`mind_api_key`), journal entries and dreams live in the brain, under `j:<n>`/`d:<n>` ids. With none, they live in the house itself (table `house_journal`, migration 084, `h:<uuid>` ids). If a brain is connected later, new entries go to it, and the ones already in the house stay there and are listed with the rest. A brain that can't be reached is reported; nothing is written elsewhere in its place. Dreams start at 100, fade four points a day since they were written or last read, regain 15 when read (ceiling 100), and stop fading once anchored, by the same rule in both places. Companions write with `journal_write`/`journal_read` or `sc journal`. No keys, no toggle beyond the app's own switch. See TOOLS.md.

### Permanent Letters vault

Permanent Letters are stored in a separate local table and mirrored as plain markdown under `data/letters/`. Content is append-only and SHA-256 stamped when sealed; no edit or delete surface exists, and opening is the sole irreversible mutation. The vault is structurally excluded from memory and journal maintenance. It adds no configuration keys.
