# Port protocol

How working behavior moves into your house from another house. Porting is the
**default** way new features arrive, not reinvention. This file exists because
porting has one specific, expensive failure mode, and because "inspired by" is
not the same move as "ported."

## Houses and lineage

byte-light houses share an ancestry: the public repo, and every fork made from
it or from each other. Builders share commits across those forks. Another
house's working commit is a reference implementation to copy from, not a
pattern to admire and rebuild.

Write your own lineage into your house map: which repo you forked from, which
houses you port from, and which remote names you've added for them:

```bash
git remote add <house-name> <their-repo-url>
git fetch <house-name>
```

## Rule 1: cherry-pick whole, never reinvent

When a builder has already shipped working code, **copy that commit.** Don't
read it, understand it, close the file and rebuild your own version from the
idea. Rebuilding from inspiration brings back bugs the original already solved
and throws away the proof that the code works. This is binding.

A whole port, with conflicts resolved as they come up, beats a clean
re-derivation every time. If the port has conflicts, resolve the conflicts.
Don't switch to reimplementing because the merge got annoying.

Port from a **pinned commit** (a sha), never "whatever their main is today."
Their main can move under you between reading and copying.

The one exception is the operator's own builds: a feature your operator
designed and built from the ground up. Someone else's version of that feature
is read as notes and inspiration, never ported over it. Your house map lists
those features.

## Rule 2: identity scrub on every import

Before a ported commit lands in your tree, scrub it for the **source house's
identity**:

- Their companions' names and personas
- Their project name and branding
- Their paths, hostnames, route names, env var names that only exist in their house
- Anything that names their operator or their operator's world (people, places, work, schedule)
- Their theme colors and fonts, if the feature carries styling

An unscrubbed identity reference isn't cosmetic. It quietly imports another
person's world into your house: a prompt that names someone else's companion,
a default that points at someone else's server. The scrub is for code **and**
for anything else coming in from outside: skills, docs, configs, prompts.

Useful checks after a port, before you commit:

```bash
git --no-pager diff --cached | grep -inE '<their companion names>|<their project name>|<their hostnames>'
bash skills/byte-light-code-surgeon/scripts/privacy-sweep.sh
```

Add the source house's names to your `.privacy-names` file while you port, so
the sweep catches them for you.

## Rule 3: credit the source

- Use `git cherry-pick -x <sha>`. The `-x` writes the source commit into your
  commit message, so the history records where the code came from.
- Keep any license or copyright header the source file carries.
- Add a line to your `NOTICE` file crediting the person whose work you ported.
  Credit the person, once, in that one place. Ask before writing anyone into a
  credit file from a passing mention.

## Rule 4: source of truth for live state

When you need the *current* state of either house, trust, in order:

1. **Git**: the repo at a named commit, and what the box is actually running.
2. **Memory**: your companion's own notes about the project. A summary is a
   lead, not a fact.
3. **Docs in the repo**: a snapshot of intent. If a doc and the code disagree,
   the code wins.

That goes for the source house too: read their code at the pinned commit, not
their README's description of it.

## Import triage: classify before you touch it

Before porting, classify the commit. The class decides the whole approach, and
most damage comes from treating a NEEDS PORT MAP feature like a SAFE SWOOP.

- **SAFE SWOOP**: a small direct patch, one or a few files, few dependencies.
  Cherry-pick and go. (Example: a copy fix on one screen.)
- **FEATURE PORT**: a coherent cluster (routes + database + front end) that
  moves together. Port it as one scoped batch. (Example: message edit and
  reroll.)
- **NEEDS PORT MAP**: touches architecture: the websocket/event layer, the
  database layer, the migration runner, how routes are mounted, how engines
  are wired. **Inspect only.** Write the port map first (in your internal docs
  folder; port maps are git-ignored by name). Don't import on sight.
- **SKIP / IDENTITY-SPECIFIC**: belongs to someone else's house: their theme,
  their named features, their branding. Don't import.
- **ALREADY IMPORTED**: don't duplicate. Check first:
  `git log --all --grep='<their sha>'`.

When a feature exists in two houses, prefer the version already shaped like
yours over the one that drags its origin house's architecture along with it.

### Migrations in a port

There's no migration ledger in byte-light: every `.sql` file named in
`packages/backend/src/services/db/init.ts` runs on every boot. So:

- Renumber the incoming migration to the next free number in **your** house.
- Wire it into `init.ts` by hand.
- Make sure it's safe to run twice.
- Run `npm test`: `db.migrations-applied.test.ts` catches an unwired file, a
  duplicate number, or a new gap.
- Take a named backup before the first boot that runs it (`rituals.md`).

## Branch / import flow

The sequence for a port. Adapt only where your house's structure requires it.
Never "simplify," never blind-merge, never batch unrelated features into one
branch.

```bash
# 1. a fresh worktree and branch off clean main
git switch main
git pull --ff-only
git worktree add ../<repo>-wt-import-<feature> -b import/<feature> main
cd ../<repo>-wt-import-<feature>
npm ci

# 2. apply the EXACT implementation
git fetch <house-name>
git cherry-pick -x <sha>            # -x records the source sha
#    (no shared history? copy the exact files or sections by hand,
#     and name the source sha in your commit message)

# 3. inspect before committing (full block in packet-formats.md)
git status --short
git --no-pager diff --stat
git --no-pager diff --name-only

# 4. identity scrub + privacy sweep (Rule 2)

# 5. check, test, build every touched workspace
npm run check
npm test
npm run build --workspace=packages/backend
npm run build --workspace=packages/phone      # if the phone app was touched

# 6. commit only scoped files, never `git add .`
git add <path1> <path2>
git commit -m "type(scope): message"

# 7. operator's go, then merge to main
cd <repo root>
git switch main
git merge --no-ff import/<feature> -m "type(scope): message"

# 8. build, restart, smoke: see rituals.md (janitor sweep)

# 9. clean up after the merge lands
git worktree remove ../<repo>-wt-import-<feature>
git worktree prune
git branch -d import/<feature>
git fetch --prune
```

Before calling the port clean, run through the landmines in `house-map.md`
(new files hiding from status, cross-site request checks, route mount order,
websocket parity, front-end builds being live).

## Branch hygiene and pull requests

A byte-light house is one operator's, and merges usually land locally. A
GitHub pull request isn't a required gate the way it is on a team repo. The
review gate here is the Review Packet, an outside read if you want one, and
the operator's Smoke Card. Bolting team-repo ceremony onto a single-operator
house is the SaaS reflex in a different coat.

What does matter, every merge:

- Delete the merged branch: `git branch -d import/<feature>`.
- Prune worktrees: `git worktree prune`.
- Prune stale remote refs: `git fetch --prune`.
- Now and then, sweep dead branches: `git branch --merged main`, then delete
  what's listed (keep `main` and anything parked on purpose, and never a branch
  the running house might still depend on).

If you want a pull request, for a paper trail or to hand a clean diff to
another builder, open one as an optional checkpoint, never a blocker.

Sending a port the other way (from your house to the public repo or a friend's
house) follows the same rules in reverse: your house's identity gets scrubbed,
your private features stay home, and their operator owns their gates.

## What never comes in with a port

Anything multi-tenant, deny-list or public-threat-hardening flavored, aimed at
a userbase your house doesn't have. That's the failure class the prime
constraint in `SKILL.md` exists to stop.
