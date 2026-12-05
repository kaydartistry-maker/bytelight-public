# Rituals: the exact commands

The five safety rituals from `SKILL.md`, as commands that match this repo.
Paths are relative to the repo root. Anything in `<angle brackets>` is yours to
fill in. Where your house differs from the stock house (another database path,
another pm2 name), use your own values from `house-map.md`.

Run everything from the repo root unless a step says otherwise.

---

## 0. Know where you're standing

Thirty seconds before any edit:

```bash
pwd
git branch --show-current
git rev-parse --short HEAD
git status              # plain status: -uno would hide new files
git --no-pager diff --stat
```

---

## 1. Back up before you touch the data

Before any migration, schema change, bulk update, import or cleanup script.

The live database runs in WAL mode (`packages/backend/src/services/db/init.ts`),
so a plain `cp` of `data/bytelight.db` can miss the newest writes. Use SQLite's
online backup, which is safe while the house is running.

Backups go in `data/backups/` because `data/` is git-ignored. Name each one
after the slice.

```bash
DB=data/bytelight.db                     # your live DB (house-map.md, section 5)
SLICE=<slice-name>                       # e.g. add-reading-log
mkdir -p data/backups
OUT="data/backups/bytelight-pre-${SLICE}-$(date -u +%Y%m%dT%H%M%SZ).db"
```

**Option A: the `sqlite3` command line** (if it's installed):

```bash
sqlite3 "$DB" ".backup '$OUT'"
```

**Option B: Node, with the `better-sqlite3` the house already has** (works on
any box the house runs on):

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database(process.argv[1], { readonly: true });
db.backup(process.argv[2]).then(() => { console.log('backup written'); db.close(); });
" "$DB" "$OUT"
```

If Node says it can't find `better-sqlite3`, run the same command from
`packages/backend` (and give the paths as absolute paths).

**Check that the backup opens** (a backup you never opened is a hope, not a
backup):

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database(process.argv[1], { readonly: true });
console.log('integrity:', db.pragma('integrity_check', { simple: true }));
console.log('tables:', db.prepare(\"SELECT count(*) AS n FROM sqlite_master WHERE type='table'\").get().n);
console.log('messages:', db.prepare('SELECT count(*) AS n FROM messages').get().n);
" "$OUT"
```

You want `integrity: ok`, a table count in the dozens, and a message count
close to what you'd expect. Put the backup's path in your return packet.

**Restoring a backup** (house stopped first, so nothing writes mid-restore):

```bash
pm2 stop <your-process-name>
mkdir -p data/backups/replaced
mv data/bytelight.db data/bytelight.db-wal data/bytelight.db-shm data/backups/replaced/ 2>/dev/null
cp "<backup-file>" data/bytelight.db
pm2 start <your-process-name>
```

Move the old files aside rather than deleting them, until you're sure.

---

## 2. Work in an isolated worktree

Never build on the checkout the house is running. A front-end build there is a
live deploy (`house-map.md`, section 6).

**Create** (a sibling folder outside the repo is simplest; `.claude/worktrees/`
inside the repo also works because it's git-ignored):

```bash
git switch main
git pull --ff-only                      # if you track a remote
git worktree add ../<repo>-wt-<slice> -b feat/<slice> main
cd ../<repo>-wt-<slice>
git log --oneline -1                    # confirm it starts where you think
npm ci                                  # a worktree has no node_modules of its own
```

`npm ci` is heavy. On a small box, close other heavy jobs first.

**Check inside the worktree** before you call anything done:

```bash
npm run check
npm test
```

**Remove** (after the branch is merged, or you've decided to drop it):

```bash
cd <repo root>
git worktree remove ../<repo>-wt-<slice>
git worktree prune
git worktree list                       # should no longer show it
```

`git worktree remove` refuses a worktree with uncommitted changes. That's on
purpose: look at what's there before you force anything.

---

## 3. Privacy sweep before every commit

Stage files **by name**, never `git add .` or `git add -A`:

```bash
git add path/to/one.ts path/to/two.ts
git status
```

Then run the sweep on what's staged:

```bash
bash skills/byte-light-code-surgeon/scripts/privacy-sweep.sh
```

It exits non-zero and lists every hit: likely secrets, `.env`/config/database
files, email addresses, phone numbers, home-folder paths, and any personal
names you list in `.privacy-names` at the repo root (one per line; add
`.privacy-names` to your own `.gitignore` so the list itself never gets
committed).

Before a push to a public or shared repo, sweep the whole range you're about
to push, not just the last commit:

```bash
bash skills/byte-light-code-surgeon/scripts/privacy-sweep.sh --range origin/main..HEAD
```

The script is half the sweep. The other half is your own eyes on
`git diff --cached`. Names, client details and private chat text don't always
match a pattern.

To run it automatically before every commit, see the install notes at the top
of the script.

---

## 4. Janitor sweep after every merge

```bash
# 1. the worktree and branch
git worktree remove ../<repo>-wt-<slice>
git worktree prune
git branch --merged main                # is your branch listed? only then:
git branch -d feat/<slice>              # -d (not -D) refuses an unmerged branch
git fetch --prune                       # if you track a remote

# 2. disk and inode headroom (running out of either looks like random bugs)
df -h .
df -i .

# 3. every build output newer than the commit (stale build = smoke tests old code)
npm run build
HEAD_TIME=$(git log -1 --format=%ct HEAD)
for OUT in packages/shared/dist packages/backend/dist packages/frontend/build packages/phone/dist; do
  NEWEST=$(find "$OUT" -type f -printf '%T@\n' 2>/dev/null | sort -n | tail -1 | cut -d. -f1)
  if [ -z "$NEWEST" ] || [ "$NEWEST" -lt "$HEAD_TIME" ]; then echo "STALE: $OUT"; else echo "fresh: $OUT"; fi
done
test -f packages/phone/dist/index.html && echo "phone front door OK"

# 4. restart (backend changes only go live after this)
pm2 restart <your-process-name>
curl -s http://127.0.0.1:3002/api/health   # your port; expect "status":"ok"
```

On macOS, `find -printf` doesn't exist; use `stat -f %m` on the files instead.

**Before deleting any branch**, two things must be true: it's merged into
`main`, and the commit the house is actually running is on `main`:

```bash
git branch --contains <running-commit>   # main should be in the list
```

If a branch gets deleted by mistake, `git reflog` still has its commits for
about 90 days: `git branch <name> <sha-from-reflog>` brings it back.

---

## 5. Rollback to a stable tag

When something is broken and the cause isn't clear, go back to known-good
first, then diagnose from there.

```bash
git tag --list 'stable-*' --sort=-creatordate | head -5    # newest first
git switch -c rollback/<date> <stable-tag>                 # a branch at the tag
npm ci
npm run build
pm2 restart <your-process-name>
curl -s http://127.0.0.1:3002/api/health
```

Rolling code back does **not** roll the database back. Migrations here only add
(they run on every boot and are written to be safe twice), so older code
usually runs fine on a newer database. If the broken slice changed or deleted
data, restore that slice's backup too (section 1).

Once you know the cause, fix forward on a new branch from `main`, and go back to
running `main` when the fix is merged.

---

## 6. Cutting a stable tag

Use the repo's own script. What `scripts/tag-stable.sh` really does, in order:

1. Refuses if you didn't give a tag name, or the tag already exists.
2. Refuses if tracked files have uncommitted changes. (Untracked files only get a note.)
3. Runs `npm run check`. Stops if it fails.
4. Runs `npm test`. Stops if it fails.
5. Refuses if `packages/shared/dist`, `packages/backend/dist` or `packages/frontend/build` is missing or older than HEAD. **It does not check `packages/phone/dist`**, so check that one yourself (section 4, step 3).
6. Asks "Did the operator drive the smoke card by hand for this state? [y/N]" and refuses anything but `y`.
7. Creates an annotated tag recording that check and test were green and the operator smoked it, then prints the push command.

It does not push. Run it only after the smoke card is done:

```bash
scripts/tag-stable.sh stable-$(date +%Y-%m-%d)-<what>
git push origin stable-$(date +%Y-%m-%d)-<what>
```

Because it runs `npm run check` and `npm test`, the box it runs on needs dev
dependencies installed.
