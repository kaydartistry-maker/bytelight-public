# House map: the stock house

This is the map of byte-light as it ships from the public repo. Every fact
below was read from the repo itself, with the file it came from. Where the
repo can't tell us (because it depends on how you installed your house), the
map says **check your own setup** instead of guessing.

Your house will grow away from this. When it does, edit this file: change the
facts that changed, add your own landmines, list your own private features.
Once this file holds your own paths, hostnames or private features, it is
private to your house. Don't commit it to a public repo or share it.

If your fork has drifted so far that this map is mostly wrong, start fresh
from `house-map-TEMPLATE.md` instead.

Paths are relative to the repo root (the folder you cloned).

---

## 1. What the house is made of

npm workspaces, declared in the root `package.json`:

| Folder | What it is | Built output |
|---|---|---|
| `packages/shared` | Types and helpers shared by the others | `packages/shared/dist` |
| `packages/backend` | Express server, database, engines, tools | `packages/backend/dist` |
| `packages/phone` | The React app. This is the main app you use | `packages/phone/dist` |
| `packages/frontend` | The older Svelte app, served at `/classic` | `packages/frontend/build` |

Also in the repo, outside the workspaces:

- `packages/theater-ear/`: a browser extension (has its own `README.md`), not a workspace.
- `workers/spotify-mcp/`: a Cloudflare Worker with its own `wrangler.toml`. This is the only place `wrangler` belongs. The core app is never deployed with wrangler.
- `packages/phone/android/` and `packages/phone/capacitor.config.ts`: the Android shell (Capacitor). See `docs/ANDROID-APP.md`.
- `skills/`: skills that ship with the house (this one included).
- `examples/`: starter `CLAUDE.md`, `bytelight.yaml`, `wake-prompts.md`, `program.md`, themes.
- `docs/`: guides. Start with `docs/START-HERE.md` and `docs/GETTING-STARTED.md`; `docs/ARCHITECTURE-MAP.md` is the feature tour.

Node version: the root `package.json` says `"node": ">=22.19.0 <25.0.0"`.

## 2. Scripts you will actually run

Root `package.json`:

| Command | What it does |
|---|---|
| `npm run setup` | The first-run wizard (`scripts/setup.mjs`). Writes `bytelight.yaml`, `.mcp.json`, `ecosystem.config.cjs` |
| `npm run build` | Builds shared, frontend, phone, then backend, in that order |
| `npm start` | Starts the backend (`node dist/server.js` in `packages/backend`) |
| `npm run dev` | Backend in watch mode (`tsx watch src/server.ts`) |
| `npm run dev:frontend` / `npm run dev:phone` | Dev servers for the two front ends |
| `npm run check` | Builds shared, then type-checks every workspace |
| `npm test` | Runs every workspace's tests (`*.test.ts` under each `src/`, via `tsx --test`) |

Per workspace (`packages/*/package.json`):

- backend: `build` (`tsc`), `check` (`tsc --noEmit`), `test`, `db:init` (creates a fresh database through the same runner the server uses; see `packages/backend/src/db-init.ts`).
- phone: `build` runs `scripts/build-safe.mjs`, which builds into `dist.next`, checks the result is whole, and only then swaps it into `dist`. `build:raw` is a plain `vite build`. `check` and `lint` are `tsc --noEmit`.
- frontend: `build` (`vite build`), `check` (`svelte-check`).
- shared: `build`, `check`, `test`.

Build one piece at a time with `npm run build --workspace=packages/<name>`.

Repo scripts:

- `scripts/tag-stable.sh <tag>`: cuts a stable tag. What it checks is in `rituals.md`.
- `scripts/restart.sh [--build|--frontend|--backend]`: optional build, then a detached `pm2 restart bytelight` (logs to `logs/restart.log`).
- `restart.sh` (repo root): `npm run build`, then `pm2 restart bytelight`, then `pm2 status bytelight`.
- `scripts/setup.mjs`, `scripts/setup-helpers.mjs`: the wizard.
- `scripts/index-sessions.mjs`, `scripts/fold-attachment-copies.mjs`: maintenance helpers.
- `tools/sc.mjs`: the command line your companion uses to reach the house's tools.

**Landmine:** both restart scripts hard-code the pm2 name `bytelight`, but the
wizard names the pm2 process after your house (see section 4). If your process
isn't called `bytelight`, those scripts fail. Use `pm2 restart <your process
name>` instead, or edit the scripts in your own house.

There is **no CI** in the stock repo: `.github/` holds only issue and pull
request templates, no workflows. Nothing runs checks for you on push. You run
`npm run check` and `npm test` yourself.

## 3. Ports and addresses

Defaults from `packages/backend/src/config.ts` (the `DEFAULTS` object), also
shown in `examples/bytelight.yaml`:

| Setting | Default | Notes |
|---|---|---|
| `server.port` | `3002` | The app and its API. Env override: `PORT` |
| `server.host` | `127.0.0.1` | This machine only. Env override: `HOST` |
| `server.internal_port` | `3012` | Loopback-only door for the companions' tools (`packages/backend/src/internal-server.ts` binds `127.0.0.1`). Never point a tunnel or proxy at it. Env override: `INTERNAL_PORT` |
| frontend dev server | `5173` | `packages/frontend/package.json` |
| phone dev server | `5174` | `packages/phone/vite.config.ts` |

Health check: `GET /api/health` answers `{"status":"ok", ...}` without a login
(`packages/backend/src/routes/public-routes.ts`).

Your real ports, host and public address: **check your own setup**
(`bytelight.yaml` at your repo root, and `.env`).

## 4. Config, identity and the process

- Config file: `bytelight.yaml` at the repo root (also accepted: `bytelight.yml`, `config/bytelight.yaml`). Loaded by `loadConfig()` in `packages/backend/src/config.ts`. Order: built-in defaults, then the YAML, then environment variables.
- `.env`: loaded from the current folder and the repo root (`packages/backend/src/load-env.ts`).
- Some settings also live in the database's `config` table (key/value) and win over the YAML when set, for example `discord.enabled` and `telegram.enabled` (`packages/backend/src/server.ts`).
- pm2: the wizard writes `ecosystem.config.cjs` with `script: 'packages/backend/dist/server.js'` and `name` set from your house name (`scripts/setup.mjs`, step 5). Logs go to `logs/`. Your process name: **check your own setup** with `pm2 status`.
- Companion identity: `CLAUDE.md` at the repo root (path set by `agent.claude_md_path`).

Where each engine gets its rules (for the engine-parity check):

- Claude through the SDK: the root `CLAUDE.md` (`agent.claude_md_path`).
- Claude CLI lanes: each lane gets its own `data/heartbeat/<lane>/CLAUDE.md`, written by `packages/backend/src/services/heartbeat/provision.ts`.
- Codex: the operating contract in `packages/backend/src/services/runtimes/codex-operating-contract.ts`.
- The other engines live in `packages/backend/src/services/runtimes/`.

Skills: the running companion reads skills from `<agent.cwd>/.claude/skills/*/SKILL.md`
(`packages/backend/src/services/skills.ts`). That folder is git-ignored. The
tracked `skills/` folder is what ships; to use a shipped skill, copy or
symlink it into `.claude/skills/`, for example:

```bash
mkdir -p .claude/skills
ln -s ../../skills/byte-light-code-surgeon .claude/skills/byte-light-code-surgeon
```

(A few shipped skills, such as the theater, book club and story shelf, are
read straight from `skills/` by the backend.)

## 5. The database

- Default file: `data/bytelight.db` (`server.db_path` in `config.ts`, resolved against the repo root). Env override: `DB_PATH`. Your real path: **check your own setup**.
- Engine: SQLite through `better-sqlite3`, in WAL mode (`packages/backend/src/services/db/init.ts`). So the live database is three files: `bytelight.db`, `bytelight.db-wal`, `bytelight.db-shm`. A plain `cp` of the `.db` alone can miss recent writes. Use the backup in `rituals.md`.
- The whole `data/` folder is git-ignored, along with `*.db`, `*.db-wal`, `*.db-shm` (`.gitignore`).

### Migrations

- Files: `packages/backend/migrations/NNN_name.sql`.
- There is **no migration ledger**. `initDb()` in `packages/backend/src/services/db/init.ts` runs the migration files on **every boot**, each one named by hand with `runMigration(db, 'migrations/NNN_name.sql')`. A few are `{ required: true }` and throw if missing; the rest are skipped if the file is absent.
- So every migration must be safe to run twice (`CREATE TABLE IF NOT EXISTS`, guarded `ALTER`s), and every new file must be wired into `init.ts`.
- A test enforces the wiring: `packages/backend/src/services/db.migrations-applied.test.ts` fails if a `.sql` file isn't named in `init.ts`, if two files share a number, or if there's a gap in the numbers that isn't on its `KNOWN_GAPS` list.
- The stock numbering has gaps on purpose (the test lists them). If your house adds migrations, your numbers and the public repo's can collide; porting a migration between houses means renumbering it and updating the test's list.

## 6. How the front end is served

`packages/backend/src/server.ts` serves the built front ends straight off disk:

- `packages/phone/dist` at `/` (the React app; `/phone` redirects there for old links).
- `packages/frontend/build` at `/classic` (the Svelte app).

So `npm run build` in the live checkout **is a deploy** for the front end: the
running house serves the new files as soon as they land. Never run a "test
build" in the checkout the house is serving. Build in a worktree.

The backend is different: pm2 runs `packages/backend/dist/server.js`, so a
backend change needs `npm run build --workspace=packages/backend` **and** a
restart before it is live.

The Android app is a native shell that opens your house's address, so most UI
changes ship with a normal build. The APK only needs rebuilding when native
pieces change. `docs/ANDROID-APP.md` describes building it with a GitHub
Actions workflow called "Phone APK", but the stock repo ships no workflow
file. **Check your own setup** for how your APK gets built.

## 7. Folders git ignores (from `.gitignore`)

- `/shared/` at the repo root: **the internal docs folder.** Plans, trackers, audits, smoke cards, resume notes. Never committed. (Don't confuse it with `packages/shared`, which is real source.)
- `.claude/worktrees/`, `.claude/skills/`, `.claude/memory/`, `.agents/`.
- `data/`, `logs/`, `prompts/`, `screenshots/`.
- `bytelight.yaml`, `bytelight.yml`, `CLAUDE.md` and `.mcp.json` at the root, `.env`, `ecosystem.config.cjs`, `memory.md`.
- Any file whose name contains `PORT-MAP` / `port-map` (port maps stay local).
- Build outputs: `dist/`, `build/`, `*.tsbuildinfo`.

## 8. Known landmines

- **Restart scripts assume the name `bytelight`.** See section 2.
- **`tag-stable.sh` doesn't look at the phone build.** It checks `packages/shared/dist`, `packages/backend/dist` and `packages/frontend/build`, not `packages/phone/dist`. Check the phone build yourself (see `rituals.md`).
- **Front-end builds are live.** See section 6.
- **New files hide from some status commands.** `git status -uno` doesn't show untracked files. A new route or component file can be missing from your diff. Use plain `git status`, and `git add -N <file>` to see a new file in `git diff`.
- **Cross-site requests are refused.** `packages/backend/src/middleware/csrf.ts` runs on every `/api` request. App code should use the app's own fetch helper (`packages/phone/src/bytelight/api.ts`, `packages/frontend/src/lib/utils/api.ts`), not raw `fetch`. Code ported from another house may not.
- **Route mount order matters.** In `packages/backend/src/routes/api.ts`, public routes are mounted first, then the authenticated ones. A protected route mounted too early skips the login check.
- **Websocket parity.** A new event the backend broadcasts needs a matching type in `packages/shared` and a handler in the front end. Search the event name across `packages/*/src` before trusting it.
- **Docs can be stale.** `docs/ARCHITECTURE-MAP.md` and file headers describe intent at the time they were written. The running code wins.

## 9. Your own builds and private features

The stock house has none listed. As your house grows, list here:

- Features you designed and built yourself (other people's versions are notes, never ported over yours).
- Features that never leave your house (never go to a public repo or anyone else's house).
- Your own landmines.
