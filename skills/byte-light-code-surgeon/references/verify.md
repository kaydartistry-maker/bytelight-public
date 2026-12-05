# Verify: drive the real app before the operator does

`SKILL.md` asks the builder to drive the app first, so the operator's Smoke
Card only holds what a machine can't judge. This file shows how to set that up
as a small **house-local verify skill**: a second copy of the app, on its own
port, with its own copy of the database, that you can poke with `curl` and a
headless browser without touching the live house.

"House-local" means it lives in `.claude/skills/` (git-ignored in this repo),
because it will end up holding your own ports and paths.

---

## The two rules

1. **Never double-drive the live house.** The verify copy gets its own port,
   its own internal port and its own copy of the database. Nothing it does
   writes to the live database.
2. **Never build into the folder the live house serves.** The live house
   serves `packages/phone/dist` and `packages/frontend/build` straight off
   disk, so a build in the live checkout is a deploy. Run verify from the
   slice's **worktree** (see `rituals.md`), which has its own build folders.

---

## Setting up a verify run (from the worktree)

Everything below runs from the root of the slice's worktree, after
`npm ci` and `npm run build` there. `LIVE` is the root of the live checkout.

```bash
LIVE=<path to the live checkout>
VPORT=3102          # anything free that isn't the live port (stock: 3002)
VINTERNAL=3112      # anything free that isn't the live internal port (stock: 3012)
mkdir -p data
```

### 1. Copy the database (online backup, never a plain cp)

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database(process.argv[1], { readonly: true });
db.backup(process.argv[2]).then(() => db.close());
" "$LIVE/data/bytelight.db" "$PWD/data/verify.db"
```

### 2. Make sure the copy can't reach the outside world

The copy holds your real settings. Left alone it could connect your Discord
or Telegram bot a second time, or buzz your real phone. Switch those off **in
the copy**:

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database(process.argv[1]);
const set = db.prepare('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)');
set.run('discord.enabled', 'false');
set.run('telegram.enabled', 'false');
db.prepare('DELETE FROM push_subscriptions').run();
db.close();
console.log('verify copy sealed');
" "$PWD/data/verify.db"
```

### 3. Give the worktree a config with scheduled wakes off

`bytelight.yaml`, `CLAUDE.md` and `.mcp.json` are git-ignored, so a fresh
worktree has none. Copy them from the live checkout, and switch off the
scheduler and gateways in the copy:

```bash
cp "$LIVE/CLAUDE.md" . 2>/dev/null
cp "$LIVE/.mcp.json" . 2>/dev/null
node -e "
const fs = require('fs'); const yaml = require('js-yaml');
const c = yaml.load(fs.readFileSync(process.argv[1], 'utf8')) || {};
c.orchestrator = { ...(c.orchestrator || {}), enabled: false };
c.discord = { ...(c.discord || {}), enabled: false };
c.telegram = { ...(c.telegram || {}), enabled: false };
fs.writeFileSync('bytelight.yaml', yaml.dump(c));
console.log('verify config written');
" "$LIVE/bytelight.yaml"
```

This copy holds your secrets, like the original. It's git-ignored in the
worktree too; delete it when you remove the worktree.

Engines are **not** switched off: the verify copy uses the same sign-ins as
the live house, so a chat message sent to it really runs an engine (and costs
what that engine costs). Send chat turns only when the slice needs them.

### 4. Launch

Environment variables beat the YAML (`packages/backend/src/config.ts`):
`PORT`, `INTERNAL_PORT`, `DB_PATH`, `HOST`, `APP_PASSWORD`.

```bash
mkdir -p logs
PORT=$VPORT INTERNAL_PORT=$VINTERNAL HOST=127.0.0.1 \
DB_PATH="$PWD/data/verify.db" APP_PASSWORD=verify-only \
  node packages/backend/dist/server.js > logs/verify.log 2>&1 &
echo $! > logs/verify.pid

for i in $(seq 1 30); do
  curl -sf "http://127.0.0.1:$VPORT/api/health" && break
  sleep 1
done
```

If it never answers, read `logs/verify.log`. Database migrations run on boot,
so a broken migration shows up here, on the copy, instead of on your house.

### 5. Drive it with curl

Log in once and keep the cookie:

```bash
curl -s -c logs/verify.jar -H 'Content-Type: application/json' \
  -d '{"password":"verify-only"}' "http://127.0.0.1:$VPORT/api/auth/login"  # privacy-sweep:allow
curl -s -b logs/verify.jar "http://127.0.0.1:$VPORT/api/auth/check"
curl -s -b logs/verify.jar "http://127.0.0.1:$VPORT/api/threads" | head -c 500
```

Then call the routes your slice added or changed, and check the effect where
it lands, not just the response:

```bash
sqlite3 data/verify.db "SELECT * FROM <your_table> ORDER BY rowid DESC LIMIT 5;"
grep -i '<your feature>' logs/verify.log | tail -20
```

`curl` requests carry no `Origin` header, so the cross-site check
(`middleware/csrf.ts`) lets them through.

### 6. Drive it in a browser

The stock repo doesn't ship a browser driver. Playwright is one option
(it downloads its own Chromium the first time, a few hundred MB):

```bash
npx playwright install chromium
```

A small script (keep it in your verify skill's folder, not the repo):

```js
// drive.mjs — usage: node drive.mjs http://127.0.0.1:3102
import { chromium } from 'playwright';
const base = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); // phone-sized
await page.request.post(`${base}/api/auth/login`, { data: { password: 'verify-only' } }); // privacy-sweep:allow
await page.goto(base);
await page.waitForTimeout(2000);
await page.screenshot({ path: 'screenshots/verify-home.png', fullPage: true });
// ...tap through your feature here, screenshot each step...
await browser.close();
```

`screenshots/` is git-ignored. Look at every screenshot yourself before you
call anything verified.

### 7. Tear down

```bash
kill "$(cat logs/verify.pid)"
rm -f data/verify.db data/verify.db-wal data/verify.db-shm logs/verify.jar logs/verify.pid
```

---

## Turning it into a skill

Once the steps work in your house, save them as
`.claude/skills/<your-house>-verify/SKILL.md`:

```md
---
name: <your-house>-verify
description: >-
  Launch a separate copy of this house on its own port with a copy of the
  database, drive it with curl and a headless browser, and collect evidence.
  Use before handing the operator a Smoke Card, or when asked to verify,
  run, screenshot or prove a change in the real app.
---

# Verify this house

Ports: verify <port>, verify internal <port>. Live: <port> (never touch).
Live checkout: <path>. Live DB: <path>.

1. Work from the slice's worktree, after `npm ci` and `npm run build`.
2. Copy the DB with the online backup; seal it (gateways and push off).
3. Copy config files; scheduler and gateways off in the copy.
4. Launch with PORT / INTERNAL_PORT / DB_PATH / APP_PASSWORD; wait on /api/health.
5. Drive: curl for routes and rows; drive.mjs for screens.
6. Report evidence: commands with output, screenshots looked at, rows read.
7. Tear down: kill the process, delete the copy.

Report what you proved and what still needs the operator's hands.
```

Put `drive.mjs` and any helper scripts in the same folder. Point to the skill
from `house-map.md` so the next builder finds it.

What verify can and can't prove: it proves the routes answer, the rows land,
the screens render and nothing errors in the log. It can't tell you how the
feature feels, how it looks on the operator's own phone, or whether it's what
they wanted. That stays on the Smoke Card.
