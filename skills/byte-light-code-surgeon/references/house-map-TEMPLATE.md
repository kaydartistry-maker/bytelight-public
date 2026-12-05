# House map: <your house name>

A blank map for a fork that has changed a lot from the stock house. Fill in
each section from your own repo and your own box: read the file, run the
command, then write it down with the file path you got it from. If you can't
confirm something, write "unconfirmed" rather than guessing.

Once this holds your real paths, hostnames and private features, it is private
to your house. Never commit it to a public repo or share it.

Last checked against commit: <sha>, on <date>

---

## 1. What the house is made of

| Folder | What it is | Built output |
|---|---|---|
| | | |

Other folders worth knowing (extensions, Workers, native shells, skills, docs):

-

Node version required (root `package.json` `engines`):

## 2. Scripts you will actually run

| Command | What it does |
|---|---|
| | |

Repo scripts (restart, tag, setup, maintenance):

-

Is there CI that runs checks on push? (yes / no, and where)

## 3. Ports and addresses

| Setting | Value | Where it's set |
|---|---|---|
| App port | | |
| Host | | |
| Internal (loopback-only) port | | |
| Dev server ports | | |
| Health check URL | | |
| Public address (private!) | | |

## 4. Config, identity and the process

- Config file:
- Env file(s):
- Settings stored in the database that override the config file:
- Process manager and process name:
- Log location:
- Companion identity file:

Where each engine gets its rules (engine parity):

- Engine A:
- Engine B:

Where the running companion reads skills from:

## 5. The database

- Live database path:
- Engine and journal mode:
- Backup folder (must be git-ignored):

### Migrations

- Folder:
- How they run (ledger, or every boot?):
- Where new ones get wired in:
- What test or check enforces the wiring:
- Numbering notes (gaps, collisions with other houses):

## 6. How the front end is served

- What serves the front end, from which folder, at which path:
- Is a build in the live checkout an instant deploy? (yes / no)
- What a backend change needs before it is live:
- Native app (if any): how it is built and when it needs rebuilding:

## 7. Folders git ignores

- Internal docs folder (plans, resume notes, smoke cards):
- Worktree folder:
- Secrets and config files:
- Data and logs:

## 8. Known landmines

-

## 9. Your own builds and private features

Features you designed and built yourself:

-

Features that never leave this house:

-
