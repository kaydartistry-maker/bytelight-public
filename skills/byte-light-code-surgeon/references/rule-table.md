# Rule table

Every main rule in `SKILL.md`, next to whatever actually enforces it in the
stock house. "Memory only" means nothing fails if a builder forgets: the rule
lives in this skill and in the builder's habits, and that's all. Those are the
rules most likely to be broken, and the first candidates to move up a level
when the same mistake happens twice (see "fix it in structure" in `SKILL.md`).

The levels, strongest first:

1. **Impossible**: the code or tool won't let you do it.
2. **Fails loudly**: a test, script or hook stops you with a message.
3. **Memory only**: written down, nothing checks it.

Update this table in your own house as you add checks. Every row should say
what file does the enforcing.

| Rule | What enforces it | Level |
|---|---|---|
| Every migration file is wired into the database init | `packages/backend/src/services/db.migrations-applied.test.ts` (runs in `npm test`) | Fails loudly, if you run the tests |
| Migration numbers are unique, no surprise gaps | Same test (`KNOWN_GAPS` list) | Fails loudly, if you run the tests |
| Migrations are safe to run twice | Nothing up front. A non-idempotent migration fails on the **next** boot, which is too late | Memory only |
| Back up the live DB before touching data | Nothing | Memory only |
| A stable tag means clean tree + check + test green + fresh build | `scripts/tag-stable.sh` | Fails loudly, but only if you use the script. Doesn't check `packages/phone/dist` |
| Nothing tags stable until the operator smoked it | `scripts/tag-stable.sh` asks a y/N question | Honor system: the script can't tell who answered |
| A builder doesn't grade its own smoke as final | Nothing beyond that question | Memory only |
| A phone build never leaves the live app half-built | `packages/phone/scripts/build-safe.mjs` (builds aside, checks, then swaps), tested by `build-safe.test.mjs` | Impossible, when you use `npm run build` (not `build:raw`) |
| Don't run a test build into the folder the live house serves | Nothing. `build-safe` stops half builds, not unwanted ones | Memory only |
| Feature work happens in a worktree, not the live checkout | Nothing | Memory only |
| Privacy sweep before every commit | `scripts/privacy-sweep.sh` (in this skill) | Fails loudly once installed as a pre-commit hook; memory only until then |
| Stage files by name, never `git add .` | The privacy sweep flags `.env`, config and database files that get staged anyway | Partly fails loudly; the habit itself is memory only |
| Identity scrub on every port | `privacy-sweep.sh` with the source house's names in `.privacy-names` | Fails loudly for names you listed; memory only for everything else |
| Port whole from a pinned commit; credit with `cherry-pick -x` and `NOTICE` | Nothing | Memory only |
| Run `npm run check` and `npm test` yourself (there's no CI) | `tag-stable.sh` runs both at tag time; nothing runs them per slice | Memory only per slice |
| Janitor sweep after every merge | Nothing | Memory only |
| Don't delete a branch the house still runs on | `git branch -d` refuses an unmerged branch; nothing checks what the house is running | Partly impossible (git); the "running commit" half is memory only |
| Rollback-first when the cause is unclear | Nothing | Memory only |
| Slice 0 is read-only; an operator gate between every slice | Nothing | Memory only |
| A save needs a matching load (write, read, UI in one diff) | Nothing generic; some features have their own round-trip tests | Memory only |
| Cross-site requests can't change the house | `packages/backend/src/middleware/csrf.ts` on every `/api` request, with `csrf*.test.ts` | Impossible (server refuses) |
| App code uses the app's fetch helper, not raw `fetch` | Nothing | Memory only |
| The companions' tool door is never exposed | `packages/backend/src/internal-server.ts` binds `127.0.0.1` only; `middleware/internal-guard.ts` with its test | Impossible, unless you put a proxy in front of it yourself |
| Every engine carries the same rules (engine parity) | Partial: `services/runtimes/codex-operating-contract.test.ts` and `services/agent.model-resolution-parity.test.ts` check some pieces | Fails loudly for what they cover; memory only for new features |
| Never deploy the core app with `wrangler` | Nothing | Memory only |
| A receipt isn't delivery: check the effect where it lands | Nothing | Memory only |
| Comments and docs can lie; the running code wins | Nothing | Memory only |
| A correction given twice gets enforced in structure | This table | Memory only |

## Moving a rule up

When a memory-only rule gets broken twice, pick the strongest fix that works:

- A **test** in the matching `*.test.ts` folder, so `npm test` catches it.
  Prove it fails on the real past mistake before you rely on it.
- A **script check**, for example another pattern in `privacy-sweep.sh` or
  another refusal in `tag-stable.sh`.
- A **git hook**, for something that must happen at commit or push time (see
  the install notes in `privacy-sweep.sh`).

Then change the row here: new enforcer, new level.
