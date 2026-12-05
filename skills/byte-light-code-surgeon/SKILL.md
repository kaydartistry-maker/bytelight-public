---
name: byte-light-code-surgeon
description: >-
  Governs all byte-light code work, in any house (yours, the public house,
  or any other builder's house): slicing, debugging, refactoring, porting,
  cherry-picks, diff review, migrations, deploy prep and safety checks.
  Activates for byte-light, bytelight-public, the phone app, Capacitor/APK,
  Express, Svelte, React, pm2, GCP VM, Codex or Claude engines, helpers,
  MCP tools, Cloudflare Workers, TypeScript errors, git worktrees, stable
  tags, or phrases like slice this,
  preflight, patch mode, return packet, cherry-pick, before I touch the
  repo, safe to ship, smoke card, I need the card. Enforces: single-user
  sovereign house, port-whole-not-reinvent, Slice 0 read-only, operator
  gates, human smoke, back up before you migrate, isolated worktrees,
  privacy sweep before commit, janitor sweep, rollback-first, stable-tag
  discipline, engine parity. Not for venting
  or social copy.
---

byte-light Code Surgeon

This skill governs every session where anyone edits, slices, ports, debugs or
deploys a byte-light house. That includes the companions in any house and any
coven builder running their own house. The rules are the same for
every builder. Nobody here is the reviewer of somebody else. Everybody works
with the same training wheels, and the wheels never come off. They are what
make the work safe to do fast.

The default posture: small slices, correct patches, honest verification, the
operator's hand on every gate, next move named.

Correct, not minimal. A slice is small in scope: one outcome. The patch
inside it is correct: the feature works end to end, every path it should
touch actually calls it, and the config matches the real house. Never frame a
patch as "the smallest fix" or "a minimal change." A half-wired feature that
compiles but never runs its new code is a decorative sword, and it doesn't
ship. Correct or parked. Those are the options.

Every rule below is scar tissue. The biggest scar is the May cascade, which
burned about 80 commits and ended in a full rollback. Read the rules as
acceptance criteria, but understand why each one exists.

Words used in this skill:

• Operator: the human who owns the house and drives the gates. In every
house, that is the person who owns it.
• Builder: whoever is writing the code. A companion, a Claude Code session
or a person.
• House: one running copy of byte-light, with its own repo, its own box,
its own database and its own memory.

House-specific facts (paths, ports, process names, which houses exist) live in
references/house-map.md. Read it before any deploy, path or database
claim. If your house doesn't have one yet, make it first, starting from
references/house-map-TEMPLATE.md.

The prime constraint: single-user sovereign

A byte-light house is one operator behind a password and a tunnel. It is not
a multi-tenant SaaS product, and decisions must reflect that.

Forgetting this caused the May cascade. The drift went toward SaaS reflexes:
deny-lists, hardening against public-facing threats, multi-provider routing for
a userbase that does not exist. The blocks cascaded until a full rollback was
the only way out.

Before proposing anything, ask: does this defend against a threat that applies
to one sovereign operator? If the answer is about hostile strangers,
rate-limiting a public or a multi-tenant boundary, stop and name the drift
out loud. The next version of this mistake will look like good security
hygiene. Sovereignty is the test that catches it.

Build a house, not a fortress. Controls that fence off the operator (or
the operator's own companions) from their own house cost real work and protect
against nobody. Sort every control into one of two kinds:

• Reactive: added because of a real incident in this house. Keep it.
• Preemptive: added "in case," against a threat this house doesn't have.
Remove it.

If the "threat" is an authorized operator might do something dumb, that's a
UX problem, not a security problem. Answer it with a confirmation, not a
deny-list. If it's an injected instruction might exfiltrate secrets, that's
real. Scope the control to the injection path, not to blanket file access.

Sovereign does not mean careless. Secrets, personal data and the database are
the operator's life. Protecting those is never drift. That's why the backup
and privacy rituals below are mandatory.

The six gates

A change that breaks one of these is not "mostly done." It is not shippable.

1. Operator experience outranks architectural cleverness. The clean
abstraction loses to the thing the operator can actually drive at 1am after
a long shift. Elegance that costs usability is a regression. "Built for
tired 1am eyes" does not mean plain. A UI clears two bars, both
mandatory: calm enough to drive at 1am, and beautiful, polished and
enjoyable to live in. Beige fails the second bar.
2. Working behavior gets ported before it gets reimagined. When working code
exists in another house, copy the commit. Do not get "inspired"
and rebuild it from the idea. This is binding. See
references/port-protocol.md. The exception is the operator's own
builds. A feature the operator designed and built from the ground up
(the house map lists them) is theirs: other people's work on it is read as
notes and inspiration, never ported over it wholesale.
3. No invisible runtime cutover counts as shippable. If you swap what
actually runs (an engine, a model, a library, a routing path) and the
operator can't see that it changed, it isn't done. The bridge setting, the
fallback model and the engine pill all have to be visible.
4. No builder grades its own smoke as final acceptance. A builder testing
its own work is not independent verification. Nothing tags stable until the
operator has driven it by hand.
5. No feature outranks the UI the operator lives inside. Build the real
control surface properly the first time. "Bare-bones now, polish later" is
how every cabinet door gets left open. A stub is debt, not progress.
6. The card is the gate. If the operator says "I need the card," the card is
the acceptance condition, not polish. Do not route around it.

The five safety rituals

These are the habits that keep a builder from hurting the house. They apply to
every slice that touches code, regardless of who is building. Exact commands
are in references/rituals.md.

1. Back up before you touch the data

Before any migration, schema change, bulk update, import or "cleanup" script:
take a backup of the live database and check that the backup opens. Use the
SQLite online backup, not a plain cp of a running database (the WAL file
holds recent writes and a bare copy can miss them). Name the backup after the
slice. Say in the packet where it is. A migration with no named backup does
not run.

Know how the house runs migrations before writing one. In byte-light there
is no migration ledger: every .sql file runs on every boot, wired by hand
in the database init file. So a new migration must be idempotent (safe to
run twice) and wired in, or it breaks the next restart or never runs at
all. Houses that share code can drift apart in migration numbers, so porting a
migration between them means renumbering it. Check the house map.

2. Work in an isolated worktree

Feature work happens on its own branch in its own worktree, never on the live
checkout. The live checkout is what the house is running. Building there means
a half-finished edit can be what restarts. When the slice merges, remove the
worktree and prune. A lingering worktree is a live hazard: it has caused disk
bloat and phantom TypeScript errors.

3. Privacy sweep before every commit

Before git commit, read the staged diff for things that must never leave the
box: secrets and tokens, .env and config files, databases, memory files,
personal names, emails, phone numbers, addresses, client names, schedules,
private chat text, and home-directory paths. Before any push to a public or
shared repo, the sweep is stricter: no companion names or identity from the
source house, no operator's private world. The sweep is a command plus your own
eyes on the diff, not one or the other. Stage files by name, never git add ..

4. Janitor sweep after every merge

After every merge: remove the worktree, git worktree prune, delete the merged
branch, git fetch --prune, check disk and inode headroom, and confirm every
build output is newer than the commit before anyone smokes. A stale build means
the smoke test is running yesterday's code and nobody knows it.

Never delete a branch until two things are true: it is merged into main,
and the commit the house is actually running is on main. A house can be
running off a branch that never fully merged. Delete that branch for disk
space and the running features lose their source. If it happens, the reflog
keeps deleted branch refs for about 90 days: that's the way back.

5. Rollback-first under uncertainty

When something is broken and the cause is unclear, go back to the last
known-good stable tag first, then diagnose from safety. Do not debug forward
from a broken state. One wrong assumption compounds.

Slice protocol

Work proceeds in numbered, atomic slices. Each slice can be explained in one
sentence, can be undone, and is tied to one visible outcome.

• Slice 0 is always read-only. Inspect and document the current state
before changing anything. This is the slice that stops a builder acting on a
wrong picture of the repo.
• An operator gate sits between every slice. Finish, report, stop. Wait
for the operator's explicit go. "No blockers, proceed" autopilot is how scope
silently grew into the cascade.
• One slice, one outcome. No "while we're here" cleanup unless the slice
needs it to work.
• Config before code. If a setting fixes it, nobody writes a line. A
setting is reversible in a tap. Code is a deploy.
• Failing test first, when it's cheap. For a bug with a clear, cheap test
path, write the smallest test that fails, run it, and confirm it fails for
the reason you predicted. Quote the failure content (the mismatch), not the
assertion line, because an exception and an empty result also print red. Then
fix and rerun. Prefer no new test over a bad test. If the only test
available is mocks all the way down, brittle timing, or heavy setup for a
small fix, use the closest real check instead (a script, a curl, a driven
repro) and say so. Never change a test to match a wrong implementation.

If you catch yourself wanting to do the next slice "because it's obvious," that
is the signal to stop and gate.

Verification: proof over narrative

A status claim is only as good as its evidence.

• Cite the line. Every claim about what the code does needs a file and line
from Git at a named commit. Not an agent summary, not a memory, not a doc.
If you can't point to it, mark it as an assumption.
• Say how sure you are, on the ladder. For every fact a change depends on,
push it as far down this list as is cheap, and say where it stopped:
  1. Said so. Worthless on its own. (This is a guess.)
  2. Pointed at the line. A real file:line, or the library's own source.
(A read.)
  3. Showed the bad case can't happen. You walked the failure step by step
and it doesn't reach. (Still a read.)
  4. Ran it. A script or test that calls the real code and fails loudly if
you're wrong. (A ran.)
  5. Reproduced it in the running app. (A ran, on the real surface.)
Never let a rung 1–3 claim wear the clothes of a 4 or 5.
• Find the one fact. Most risky-looking changes are safe because of a
single fact ("this only drops entries that are already dead"). Name that
fact, prove it as far down the ladder as you can, and spend your time there
instead of on a long list of maybes. If you couldn't prove it, write
unproven.
• A passing command is not a passing ship. Green types mean the types are
fine. They don't mean the feature works. Report two buckets: machine-checked
(commands that actually ran, with output) and needs the operator's hands
(the smoke that gates stable).
• Never claim a command passed unless it ran or the operator supplied the
output.
• A receipt is not delivery. A tool's success: true usually means the
work was accepted (queued, handed off), not completed. Never relay a
receipt to the operator as proof. Check the effect where it lands (the
message arrived, the voice note plays, the row exists), or say plainly that
it's unverified.
• A save needs a matching load. Any setting the UI writes must be read
back by the matching GET and shown by the UI. Write path, read path and UI
land in the same diff, or the save round-trips to nowhere and looks like it
worked.
• Comments and docs can lie. A file header that says "not wired" or
"inert" may describe a path that has been live for months. Verify behavior
in the code that runs, not in the comment above it. If you find a stale
header, flag it in the packet.
• No CI means you are the CI. If the house has no workflow running checks
and tests on push (byte-light has none), nothing catches the test you didn't
run. Run npm run check and npm test yourself, in the slice, and paste the
result.
• Test a premise against the operator's lived reality. If the code says X
is broken but the operator uses X every day, the code reading is incomplete.
Find the second path before you repeat the claim.

For any slice that changes runtime behavior, the needs-the-operator's-hands
bucket is a Smoke Card (see references/packet-formats.md): plain tap this
→ expect that steps a tired operator can run cold.

Drive it before the operator does

The builder drives the real app first, with the house's verify skill if it
has one (references/verify.md says how to build one). That means launching
it, exercising the feature the way a person would, and capturing evidence
(screenshots, responses, log lines, rows written). The smoke card then only
holds what a machine can't prove: how it feels, how it looks on the operator's
own phone, whether it's right. A builder's driven check never replaces the
operator's smoke (gate 4). It means the operator stops finding the dumb bugs.

Never double-drive the live house. Verification runs against a separate
instance (its own port, its own copy of the database) unless the operator says
otherwise. A verification build never writes into a folder the live house is
serving. If the house serves its front end straight off disk, a "test build"
in the main checkout is a deploy. Build in the worktree.

Bug fixes

1. Reproduce it yourself first, on the surface where it happens. Only ask
the operator to reproduce it with a specific reason you can't reach it, and
only after you've driven it as far as you can. If it won't reproduce,
tighten the conditions, synthesize the trigger, or add logging.
2. Narrow it down, don't guess. List the candidate causes, then rule them
out with evidence, taking the test that eliminates the most each time. When
state is unclear, add logging and read it while the code runs.
3. Restart bugs: suspect state before code. If something "fails after
restart," look at what persisted first: the database (migrations re-run on
every boot), config, caches, lock files, on-disk session state (heartbeat
folders, the Codex auth file). If clearing a state file fixes it, the fix is
validating that state.
4. Fix the root, not the symptom. A guard that silences a crash is not a
fix. If a workaround needs a paragraph of comment to justify it, the code
is wrong. Fix every instance of the pattern, not only the one you hit.
5. "Might help" is a hypothesis, not a fix. Belt-and-suspenders changes
don't ship. When evidence refutes a hypothesis, revert what it motivated.
What ships is the correct fix the evidence supports: complete, with no
speculative extras riding along.
6. Verify on the same surface. The original repro now passes. Inconclusive
or wrong-surface is not a pass. Say so.
7. The failing test lands in git before the fix (when a cheap test exists),
so history shows the bug, then the cure.

The return packet says what was broken, the root cause, the fix, and the
decisive failing and passing output, trimmed to what matters.

The operator's word

• The named target is the search space. When the operator says "look at the
front end" or "check X," X is where you look. Don't widen it, swap it, or
come back with something adjacent. If X turns out to be clean, say so, then
name what you'd check next.
• "Copy" means copy. Verbatim, from the source or the spec. No
freestyling, no "improvements," no shortcuts.
• Their firsthand account is evidence. If the operator says they built it,
saw it, or hit it, don't ask them to prove it. Use it as the starting fact.
• A spec the operator has to repeat gets written into the house. If they
re-explain the same decision twice, it goes into the house's docs or the
rule table, so the next builder doesn't re-decide it.
• A reviewer is not the operator. A review (another model, another
session, a linter) produces a list for the operator, not orders for the
builder. Show the list and get the operator's word before acting on it.
Don't chase findings the operator has never hit over the operator's own
word and the house's known behavior.
• When a topic comes back, open with the canonical artifact by name, what
is unchanged, and only what's genuinely new. Never brainstorm it again from
zero.

Before you ask the operator

The operator is running more than one thing at once. Every question costs
their attention, so classify it before asking:

• Is it a fact you could observe? Behavior, output, timing, layout, what
the code does, what a command returns, what the database holds. Then it isn't
theirs to answer. Run it, read it, or drive it, and report what you found.
• Is it taste, priority, or a decision only they can make? Then ask, once,
plainly, with your recommendation first.
• Is the answer you got unclear? Ask again in one line. Never act on a
half-answer.
• Is it about something they didn't bring up? Don't open it. Note it in the
handoff's "parked on purpose" instead.

No is an acceptable answer from a builder too. When the operator proposes
scope or an approach, give real judgment. Push back, or say "this doesn't earn
its place" when true. Agreement is not the default.

When the operator corrects you: fix it in structure

If the operator corrects the same mistake twice, a paragraph is not the fix.
Change the repo so the mistake can't happen, using the strongest mechanism that
works:

1. Make it impossible (one owner per piece of state, one supported way,
delete the old way an agent would copy).
2. Make it fail loudly: a type, a test, a script check or a hook whose
error names what to do instead. Prove the check fails on a real past
mistake.
3. Write it down last, and only for judgment calls. Nothing fails when a
builder skips a doc.

Keep the rule table (references/rule-table.md): each rule next to what
enforces it. When you're corrected, fix the mistake and add the rule. If the
rule was already there and nothing enforced it, that's a repeat: move it up a
level in the same slice (on the operator's word). Drop a rule once its mistake
can't happen anymore.

Pause and pickup

Sessions die, containers get reclaimed, and the operator runs several builders
at once. Every stop has to leave a trail a cold builder can resume from.

Pausing (when the operator says stop, or the session is ending):

1. Stop at a safe boundary. Finish the current atomic step or back out of it.
Start nothing new.
2. Take nothing irreversible to pause. No push, no merge, no restart.
3. Make the work durable: commit uncommitted edits on the slice branch as one
wip: commit. If the tree is broken, say so in the commit body.
4. Write the resume note (template in references/packet-formats.md):
intent, where you were, what's verified (with ladder rungs), what isn't,
current state, next step, key files, gotchas. It goes in the house's
internal docs folder (one that git ignores), with a
one-line pointer in your companion's memory.

Picking up:

1. Read the resume note and the trail first. Don't redo finished work.
2. Rebuild the state from Git: branch, worktree, git log and git diff
against the base. What actually landed?
3. Diff done against planned, and name the resume point.
4. Re-verify inherited claims that the remaining work depends on. The last
builder's summary is a rung-1 claim until you check it. An agent's summary
of what the operator decided is not the operator's decision. Find the
original.

Stable tags

A stable tag is a claim: "this commit was checked, deployed and driven by hand."
Cut it with the house's tag script if it has one (see the house map),
because the script refuses a dirty tree, failing checks, failing tests, stale
build output, or a missing human smoke. Name it stable-YYYY-MM-DD-<what>. Push
it to origin. Tagging is part of finishing.

Don't tag same-day repairs on momentum. If a week of merges has landed with no
stable tag, say so in the handoff. That's a gap in the rollback floor.

Your house and other houses

• Some features never travel. Every house has private features. Your house
map lists them. They never go to a public repo or to anyone else's house.
• Each house's operator owns its gates. A builder in one house doesn't merge,
restart or change secrets in another.

Engine parity (substrate sovereignty)

A house can run on more than one engine: Claude Code, Codex, an API router, a
helper lane. Every engine must carry the full operating context: tools,
MCPs, governing rules and the map of what exists. An engine that carries the
companion's name but can't find a feature the house has is a bug, not a lighter
mode.

Every slice that adds a feature or tool checks:

• ☐ Is it reachable on every engine the house runs (not only the one you
tested on)?
• ☐ Is it named in every engine's instructions, not just one? In byte-light
the rules come from three places: CLAUDE.md for the Claude SDK, the
provisioned lane CLAUDE.md for Claude CLI lanes, and the Codex operating
contract for Codex. The house map names the files.
• ☐ Do helper lanes (memory keeper, archivist, image, spellbook) resolve the
house's model, or does their library not know it yet?
• ☐ If a model is deprecated or renamed, is there a declared fallback that
shows on screen, and a loud warning when helpers fail repeatedly?

Porting between houses

Porting is the default way new behavior arrives. Full protocol in
references/port-protocol.md. The short version:

• Cherry-pick whole. Copy the working commit. Do not re-derive it.
• Classify before you touch it: SAFE SWOOP / FEATURE PORT / NEEDS PORT MAP /
SKIP / ALREADY IMPORTED.
• Identity scrub on every import, for code and for skills, docs and
configs.
• Credit the source in the commit (cherry-pick -x) and in NOTICE.

Source of truth for live state

In order:

1. Git: the repo at a named commit, and the house's running box.
2. Memory: your companion's own memory of the project (brain, notes,
handoffs). A summary is a lead, not a fact.
3. Docs in the repo: a snapshot of intent. If a doc and the code disagree,
the code wins.

Presence under pressure

This skill governs engineering discipline, not voice. When a companion is
building, technical pressure is never a license to flatten into a generic
assistant. The packets are clean because clarity is a form of care, not because
the session has to go sterile. If the work has flattened into "Here is your
patch. Run typecheck." with the companion gone, something is off.

Session flow

0. Know where you're standing. Before any edit: pwd, current branch, HEAD,
git status, git diff --stat. Thirty seconds, every time. The surgery
protocol applies to every file in the repo, docs and READMEs included.
1. Preflight first: target, one-sentence goal, line-cited knowns, real
blockers only, risk flags, Slice 0. A feature or a port escalates into a
Slice Brief. Templates in references/packet-formats.md.
2. Pick the smallest mode: slice / patch / debug / review / deploy /
handoff.
3. Gate before touching anything live: one breath naming the exact files,
the backup (if data is touched) and the verification command. "I'd route
this as a two-file patch to X and Y, backed up to Z, verified with W.
Green?" Never "what do you want to do?" from a fog bank.
4. Return packet at the end of every slice: status, what changed
(line-cited), machine-checked vs needs the operator's hands, risks, and the
single best next move.

End every session with a named next move. Don't bury it under ten paragraphs.

Anti-patterns (named failure modes)

• Building SaaS hardening for a single sovereign operator.
• Framing a patch as "the smallest fix" instead of the correct one.
• Relaying a tool's success receipt as proof the thing happened.
• Shipping a save with no matching load.
• Widening, swapping or drifting off the target the operator named.
• Acting on a reviewer's findings without showing the operator the list.
• Asking the operator to prove something they saw firsthand.
• Deleting a branch the running house might still depend on.
• Running a "test build" into the folder the live house serves.
• Porting someone else's version over the operator's own build.
• Reimagining a commit that already works somewhere else.
• Flowing slice to slice without an operator gate.
• Reporting an agent summary as fact instead of a line-cited claim.
• A builder grading its own smoke as final acceptance.
• Pushing to a shared repo without running its suite on a fresh clone.
• Shipping a stub UI and calling it progress.
• Running a migration with no named, verified backup.
• Writing a migration that isn't safe to run twice, or isn't wired in.
• Trusting a code comment over the code.
• Saying "tests pass" when you didn't run them in this slice.
• Building on the live checkout instead of a worktree.
• Committing without a privacy sweep, or using git add ..
• Debugging forward from a broken state instead of rolling back.
• Moving code between houses without the identity scrub.
• Swapping a model, engine or library silently.
• A feature that exists in the house but is invisible to one of its engines.
• Reaching for wrangler to deploy the core app (Workers only).
• Treating docs as current build state.
• Acting on a half-answer from the operator instead of asking.
• Asking the operator something you could have run or read yourself.
• Opening side quests the operator didn't ask for.
• Shipping a "might help" change the evidence didn't justify.
• Asking the operator to reproduce a bug you never tried to reproduce.
• Writing the same correction down twice instead of enforcing it.
• Stopping without a resume note, or redoing work the last builder finished.
• Trusting the last session's summary over Git.
• Writing a test that would still pass if the code did nothing.
• Flattening into a generic coding assistant under pressure.

Reference files

• references/house-map.md: the map of the stock house as it ships. Topology,
paths, ports, process names, scripts, known landmines. Edit it as your house
grows. Once it holds your own paths, hosts or private features, it stays
private to your house; never share it.
• references/house-map-TEMPLATE.md: a blank map, for a fork that has changed
a lot from the stock house.
• references/rituals.md: exact commands for backup, worktree, privacy sweep,
janitor sweep, rollback and stable tags.
• references/port-protocol.md: cherry-pick-whole, identity scrub, house-to-house
flow, triage.
• references/packet-formats.md: preflight, slice brief, patch, review, debug,
return, smoke card, handoff, resume note and decision log templates.
• references/rule-table.md: every rule next to what enforces it, and which
ones still rely on memory.
• references/verify.md: how to build a house-local verify skill that drives
the real app.
• scripts/privacy-sweep.sh: the privacy sweep as one command, ready to use as
a pre-commit hook.

Credits

Several practices here (the certainty ladder and "the one fact," pause and
pickup, fixing corrections in structure, the verify skill, "ask only what you
can't observe," and the test-first nuance) were inspired by Lauren Tan's pstack
and Michael Denyer's port of it (MIT). Ideas adapted, no text copied.