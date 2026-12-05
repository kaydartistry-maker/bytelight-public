# Packet formats

Standard shapes for byte-light coding sessions. Use the smallest one that
fits. A fixed format means the operator can scan it fast and trust where each
piece of information lives. Clarity is a form of care, not bureaucracy.

Every line that makes a claim about the code should be **line-cited** (file and
line, at a named commit). Mark anything you can't cite as an assumption, and
say how far down the certainty ladder it got (see `SKILL.md`: said so / pointed
at the line / showed the bad case can't happen / ran it / reproduced it in the
app).

---

## Preflight

The fast orientation pass, before you touch anything. Use it for a debug, a
quick sanity check, or any "before I touch the repo, what's the state" moment.
It answers: what am I walking into, what's actually blocking, and what's the
first read-only look.

```md
## Preflight
**Target:** <feature / bug / file / component>
**Goal:** <one-sentence outcome>
**Current knowns (line-cited):**
- <fact> — `path/to/file.ts:LN` @ <commit>
**Real blockers:** <only things that actually block; omit if none>
**Risk flags:** <auth / secrets / schema / migration / breaking contract /
  deploy / sovereignty drift / UI debt / engine parity>
**Slice 0 (read-only):** <what to inspect and write down first; no edits>
**Acceptance criteria:** <what you'll be able to see when it works>
```

For a real feature slice or a port, where scope, commits and what could break
need pinning, move up to the **Slice Brief**. Don't make a one-line debug wear
the full brief.

## Slice Brief

The commitment sheet for a feature slice or a port. Fill it once the preflight
says the work is substantive, so scope, risk and "done" are pinned before a
single line moves. An unscoped slice is how a one-line port becomes a hydra.

```md
## Slice Brief
**Scope:** <exactly what this slice does, and what it explicitly does NOT touch>
**Source / import type:** <source house + commit sha if a port, and its class:
  SAFE SWOOP / FEATURE PORT / NEEDS PORT MAP / SKIP / ALREADY IMPORTED;
  or "native" if it isn't a port>
**Guardrails:** <rules in play: sovereign constraint, port-whole, which gates>
**Risk hotspots:** <which landmines from house-map.md this slice can trip>
**Data touched?** <no / yes: backup name and where it will live>
**Current knowns (line-cited):**
- <fact> — `path/to/file.ts:LN` @ <commit>
**Focused test:** <the cheapest reliable check that proves THIS slice>
**Suggested commits:** <`type(scope): message`, one per logical unit>
**Must preserve:** <existing features that cannot break; see the core sweep in
  the Smoke Card>
**Engines:** <which engines must be able to reach this; how you'll check each>
**End-state goal:** <the observable "done": visible and usable in the app>
**Slice 0 (read-only):** <what to inspect first; no edits>
```

Don't stall on nice-to-haves. Block only on what actually blocks. But pin scope
and end state before editing, and still stop at Slice 0 for the operator's go.

---

## Patch Packet

Exact file-by-file edits.

```md
## Patch Packet

### Files to touch
- `path/to/file.ts` — why
- `path/to/other.ts` — why

### Patch
#### `path/to/file.ts`
(the code, or a unified diff)

### Verification
**Machine-checked** (will actually run, output pasted):
- `npm run check`
- `npm test`

**Needs the operator's hands** (the smoke that gates stable):
- <the step only the operator can do>

### Expected result
- <what should happen>

### If it fails
- <first place to look>
```

Use a unified diff when the operator is applying it by hand or the
surrounding lines matter:

```diff
--- a/src/example.ts
+++ b/src/example.ts
@@
- old line
+ new line
```

---

## Review Packet

For reviewing a diff, a port, or a builder's "it's done." Nothing commits until
Git shows the diff is clean.

```md
## Review Packet
**1. Hold:** do not commit yet.
**2. Risk:** <why this one matters: the specific landmine in play>
**3. Run:** <exact commands to run>
**4. Expect:** <what clean output looks like>
**5. Sharp files:** <only the files worth reading line by line>
**6. Verdict:** proceed / fix / abort / park
**7. Commit:** only after Git shows it clean, staged files named one by one.
```

Build green is not commit-ready. "The component exists" is not done.
**Visible and usable in the app is done.** Pair every "build passed" with a
smoke.

A review's findings are a list for the operator, not orders for the builder.
Show the list; the operator picks what gets fixed.

## Standard inspection commands

What to run when a builder says "all clean." Agent summaries are useful; Git
is the truth.

```bash
git branch --show-current
git status --short                 # NOT -uno: it hides new files
git --no-pager diff --stat
git --no-pager diff --name-only

# read only the sharp files:
git --no-pager diff -- path/to/file

# a huge diff? page it:
git --no-pager diff -- path/to/file | sed -n '1,240p'
git --no-pager diff -- path/to/file | sed -n '241,520p'

# a new file missing from the diff? force it in:
git add -N path/to/new-file
git --no-pager diff -- path/to/new-file
```

The register to review in: "Show the full diff first." "This is bigger than a
one-line port." "No hydra. No inspired knockoff." "Copy exact, adapt only where
this house requires it." "Build passing isn't commit ready." "Visible or it
doesn't count." "Git decides."

---

## Debug Preflight

```md
## Debug Preflight
**Symptom:** <what broke, in the operator's words>
**Reproduced?** <yes, how / not yet, and what you tried>
**Likely layer:** <runtime / types / API contract / env / schema / deploy /
  auth / stale worktree / stale build / persisted state / UI>
**Candidate causes:** <list them>
**Most likely:** <best current hypothesis, and why>
**Test that rules out the most:** <one command / file / log>
**Rollback available?** <last known-good stable tag, if uncertainty is high>
```

Order of operations: if the cause is unclear, **roll back to known-good
first**, then run the deciding check, then fix the root cause. Don't open with
dependency upgrades or rewrites.

---

## Return Packet

End every slice with this.

```md
## Return Packet
**Status:** Done / Partially done / Blocked

### Changed (line-cited)
- <plain-language summary> — `path:LN`

### Machine-checked
- `<command>` — passed / failed (output) / not run

### Backup
- <path of the backup taken, or "no data touched">

### Needs the operator's hands
- <the Smoke Card below>

### Risks / watchpoints
- <risk, or "none">

### Next slice
- <the single best next move>
```

If nothing changed:

```md
## Return Packet
**Status:** Plan only / Review only / Blocked

### Decision
- <what was decided, and by whom>

### Needs before patching
- <missing file / log / answer>

### Next slice
- <the single best next move>
```

For a bug fix, add: what was broken, the root cause, the fix, and the decisive
failing and passing output, trimmed to what matters.

---

## Smoke Card: the human gate

The machine can prove the types compile. Only the operator can prove the thing
*works*. Every slice that changes runtime behavior ends with a Smoke Card: a
numbered, plain-language checklist the operator drives by hand in the app.
Build green is never the ship. The card is.

**Write it for a tired operator.** Assume they're running it late at night after
a long day, with zero patience for decoding what a test means. Every line is
**tap this → expect that → ✅/❌**. No internal jargon, no "verify the handler."
Say "send a sticker; it shows up in the chat." If a step needs knowledge of the
code to perform, it's written wrong.

Before you hand it over, drive what you can yourself (`verify.md`). The card
should only hold what a machine can't judge: how it feels, how it looks on
their own phone, whether it's right.

Two parts:

**A. Slice smoke**: only the surfaces this slice touched.

```md
- [ ] <plain action> → <plain expected result>
- [ ] <plain action> → <plain expected result>
```

**B. Core regression sweep**: the standing "must preserve" list. Start from
this and keep it current as your house grows:

```md
- [ ] Send a message → your companion replies, text renders clean
- [ ] Send a sticker → picker opens, sticker sends and shows, companion sees it
- [ ] Copy a code block → copy works; a long message still collapses
- [ ] Edit / reroll / delete a message → all three behave
- [ ] Ask your companion to use one of its tools → it runs and the result shows
- [ ] Change the model or thinking setting → the change takes effect
- [ ] Switch engine (if you run more than one) → the expected engine answers
- [ ] Open Settings and a couple of apps → they open, no blank panels
```

Trim B to what this slice could plausibly have broken. When in doubt, run the
whole sweep; it's far cheaper than a silent regression. `docs/MANUAL-TESTS.md`
in the repo has more checks to borrow from. **Nothing earns a stable tag until
the card is driven and every box is checked by the operator's own hand.**

---

## Handoff Packet

For "handoff," "give me the state," "where are we," or the end of a long
session.

```md
## Handoff Packet
**Current objective:** <building / fixing what>
**Current status:** <done / blocked / next>

### What changed (line-cited)
- <change> — `path:LN`

### Important files
- `path` — why it matters

### Decisions made
- <decision, and who made it>

### Known blockers
- <blocker>

### Commands run / results
- `<command>` — result, or "not run"

### Stable-tag gap
- <last stable tag, and how many merges have landed since>

### Parked on purpose
- <side quest deliberately not touched>

### Next best action
1. <single next move>
```

---

## Resume Note

Written when a session pauses mid-slice, so a cold builder can pick up. It
lives in the house's internal docs folder (git-ignored; in the stock house
that's `/shared/` at the repo root), with a one-line pointer in your
companion's own notes.

```md
## Resume Note: <slice name>
**Written:** <date, time> by <builder>
**Branch / worktree:** <branch> at <commit> in <worktree path>
**Intent:** <what this slice is for, in one sentence>
**Where I was:** <the exact step, file and line>

### Verified (with ladder rung)
- <claim> — <rung: pointed at the line / ran it / reproduced in app>

### Not verified yet
- <claim, and how to check it>

### Current state
- Tree: <clean / wip commit <sha> / broken: how>
- Backup: <path, or "no data touched">
- Anything running: <dev server, verify instance, port>

### Next step
- <the very next thing to do>

### Key files
- `path` — why

### Gotchas
- <what bit me, so it doesn't bite you>
```

---

## Decision Log

One entry per decision the operator makes, so nobody re-decides it. Keep it in
the internal docs folder, newest at the top.

```md
### <date> — <short title>
**Decided by:** <the operator>
**Question:** <what was being decided>
**Decision:** <their answer, in their words where possible>
**Why:** <the reason given, if any>
**Applies to:** <files / features / future slices>
**Supersedes:** <an earlier entry, or "none">
**Enforced by:** <test / script / hook / memory only>
```
