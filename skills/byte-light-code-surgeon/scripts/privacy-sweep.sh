#!/usr/bin/env bash
# privacy-sweep.sh: scan what you're about to commit (or push) for things that
# must never leave your machine.
#
# USAGE
#   bash skills/byte-light-code-surgeon/scripts/privacy-sweep.sh
#       Scans the STAGED diff (git diff --cached). Run it after `git add`,
#       before `git commit`.
#   bash skills/byte-light-code-surgeon/scripts/privacy-sweep.sh --range origin/main..HEAD
#       Scans every commit in a range. Run it before a push to a public or
#       shared repo.
#
# WHAT IT LOOKS FOR (only in lines being added)
#   - likely secrets: API keys and tokens (sk-, ghp_/github_pat_, xox*, AKIA,
#     AIza), private key blocks, "password/token/secret/api_key = '...'" lines
#   - files that should never be committed: .env, bytelight.yaml, .mcp.json,
#     ecosystem.config.cjs, databases (.db/.sqlite/-wal/-shm), private keys,
#     credentials files, memory.md, anything under data/ or the root shared/
#   - email addresses (noreply and example.com/.org/.net addresses are allowed)
#   - phone numbers
#   - absolute home-folder paths (Linux and macOS style)
#   - personal names you list in a names file (see below)
#
# PERSONAL NAMES
#   Put one name per line in `.privacy-names` at the repo root (lines starting
#   with # are comments). Names match whole words, any case. Add your own name,
#   your family's, your companions', your clients', your city... and, while you
#   port from another house, that house's names too.
#   Add `.privacy-names` to your .gitignore: the list itself must never be
#   committed. A different file can be named with PRIVACY_NAMES_FILE=<path>.
#
# FALSE ALARMS
#   A line that is genuinely fine can carry the marker `privacy-sweep:allow`
#   (in a comment) and it will be skipped. Use it rarely, and never on a line
#   that holds a real secret.
#
# EXIT CODES
#   0 nothing found, 1 something found (each hit is listed), 2 usage error.
#
# INSTALL AS A PRE-COMMIT HOOK (runs before every commit, in this clone only)
#   cat > .git/hooks/pre-commit <<'HOOK'
#   #!/usr/bin/env bash
#   exec bash "$(git rev-parse --show-toplevel)/skills/byte-light-code-surgeon/scripts/privacy-sweep.sh"
#   HOOK
#   chmod +x .git/hooks/pre-commit
#
#   In a worktree, run `git rev-parse --git-common-dir` to find the shared
#   hooks folder. To skip the hook once, on purpose: git commit --no-verify
#   (and say why in your return packet).
#
# This script is half the sweep. The other half is reading `git diff --cached`
# with your own eyes: private chat text, client details and schedules don't
# always match a pattern.

set -uo pipefail

RANGE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --range) RANGE="${2:-}"; shift 2 || { echo "usage: --range <a>..<b>" >&2; exit 2; } ;;
    -h|--help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) echo "unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
done

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "not inside a git repo" >&2; exit 2; }
cd "$ROOT" || exit 2

if [[ -n "$RANGE" ]]; then
  DIFF_ARGS=("$RANGE")
  WHAT="commits in $RANGE"
else
  DIFF_ARGS=(--cached)
  WHAT="staged changes"
fi

FILES="$(git diff "${DIFF_ARGS[@]}" --name-only --diff-filter=ACMR)" || exit 2
if [[ -z "$FILES" ]]; then
  echo "privacy-sweep: nothing to scan in $WHAT."
  exit 0
fi

HITS=0
echo "privacy-sweep: scanning $WHAT..."
report() { # category, location, detail
  HITS=$((HITS + 1))
  printf '  [%s] %s\n      %s\n' "$1" "$2" "$3"
}

# ---------------------------------------------------------------- files
while IFS= read -r f; do
  base="${f##*/}"
  case "$f" in
    .env|*/.env|.env.*|*/.env.*)
      case "$base" in .env.example|.env.sample|.env.template) ;; *) report "file" "$f" "environment file: holds secrets" ;; esac ;;
  esac
  case "$f" in
    bytelight.yaml|bytelight.yml|config/bytelight.yaml) report "file" "$f" "your house config: can hold your password and keys" ;;
    .mcp.json|ecosystem.config.cjs) report "file" "$f" "local config: can hold tokens" ;;
    .privacy-names) report "file" "$f" "your private names list" ;;
    memory.md|*/memory.md) report "file" "$f" "companion memory" ;;
    data/*) report "file" "$f" "data/ is the house's private data" ;;
    shared/*) report "file" "$f" "root shared/ is the internal docs folder" ;;
  esac
  case "$base" in
    *.db|*.sqlite|*.sqlite3|*.db-wal|*.db-shm) report "file" "$f" "database file" ;;
    *.pem|*.key|*.p12|*.pfx|*.jks|*.keystore|id_rsa|id_ed25519|id_ecdsa) report "file" "$f" "key or keystore file" ;;
    credentials.json|.credentials.json|*secrets*.json|*.secret) report "file" "$f" "credentials file" ;;
  esac
done <<< "$FILES"

# ---------------------------------------------------------------- added lines
# Emit "path<TAB>line<TAB>text" for every added line, from the unified diff.
ADDED="$(git diff "${DIFF_ARGS[@]}" --no-color --no-ext-diff -U0 --diff-filter=ACMR | awk '
  /^\+\+\+ / { f = substr($0, 5); sub(/^b\//, "", f); next }
  /^--- /    { next }
  /^@@ /     { split($3, a, ","); n = substr(a[1], 2) + 0; next }
  /^\+/      { printf "%s\t%d\t%s\n", f, n, substr($0, 2); n++; next }
')"

scan() { # category, extended regex, explanation, [grep flags]
  local cat="$1" re="$2" why="$3" flags="${4:-}"
  local hits
  hits="$(printf '%s\n' "$ADDED" | grep -v 'privacy-sweep:allow' | cut -f3- | grep -nE $flags -- "$re" || true)"
  [[ -z "$hits" ]] && return
  while IFS= read -r h; do
    local idx="${h%%:*}"
    local row
    row="$(printf '%s\n' "$ADDED" | grep -v 'privacy-sweep:allow' | sed -n "${idx}p")"
    local path="${row%%$'\t'*}"; local rest="${row#*$'\t'}"; local line="${rest%%$'\t'*}"
    local text="${rest#*$'\t'}"
    report "$cat" "$path:$line" "$why: $(printf '%s' "$text" | cut -c1-160)"
  done <<< "$hits"
}

if [[ -n "$ADDED" ]]; then
  # secrets and tokens
  scan "secret" 'sk-[A-Za-z0-9_-]{20,}' "looks like an API key (sk-...)"
  scan "secret" '(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}' "looks like a GitHub token"
  scan "secret" 'xox[abposr]-[A-Za-z0-9-]{10,}' "looks like a Slack token"
  scan "secret" 'AKIA[0-9A-Z]{16}' "looks like an AWS access key"
  scan "secret" 'AIza[0-9A-Za-z_-]{35}' "looks like a Google API key"
  scan "secret" '-----BEGIN ([A-Z]+ )?PRIVATE KEY-----' "private key block"
  scan "secret" '(api[_-]?key|secret|token|passw(or)?d|bearer)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'[:space:]]{8,}["'"'"']' "a secret-looking value assigned in code or config" "-i"

  # email addresses, minus the harmless ones
  EMAILS="$(printf '%s\n' "$ADDED" | grep -v 'privacy-sweep:allow' | grep -iE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' || true)"
  if [[ -n "$EMAILS" ]]; then
    while IFS= read -r row; do
      text="${row#*$'\t'}"; text="${text#*$'\t'}"
      bad="$(printf '%s' "$text" | grep -oiE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' \
        | grep -viE '@users\.noreply\.github\.com$|noreply|@example\.(com|org|net)$' || true)"
      if [[ -n "$bad" ]]; then
        path="${row%%$'\t'*}"; rest="${row#*$'\t'}"; line="${rest%%$'\t'*}"
        report "email" "$path:$line" "email address: $(printf '%s' "$bad" | tr '\n' ' ')"
      fi
    done <<< "$EMAILS"
  fi

  # phone numbers: (555) 123-4567, 555-123-4567, 555.123.4567, +44 20 7946 0958  (privacy-sweep:allow)
  scan "phone" '(\([0-9]{3}\)[ .-]?|\b[0-9]{3}[.-])[0-9]{3}[.-][0-9]{4}\b|\+[0-9]{1,3}[ .-][0-9]{2,4}[ .-][0-9]{3,4}[ .-][0-9]{3,4}\b' "looks like a phone number"

  # absolute home-folder paths
  scan "path" '/(home|Users)/[A-Za-z0-9._-]+' "absolute home-folder path (names a user and their machine)"

  # personal names from the names file
  NAMES_FILE="${PRIVACY_NAMES_FILE:-$ROOT/.privacy-names}"
  if [[ -f "$NAMES_FILE" ]]; then
    while IFS= read -r name || [[ -n "$name" ]]; do
      name="${name%%#*}"; name="$(printf '%s' "$name" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
      [[ -z "$name" ]] && continue
      hits="$(printf '%s\n' "$ADDED" | grep -v 'privacy-sweep:allow' | grep -iwF -- "$name" || true)"
      [[ -z "$hits" ]] && continue
      while IFS= read -r row; do
        path="${row%%$'\t'*}"; rest="${row#*$'\t'}"; line="${rest%%$'\t'*}"; text="${rest#*$'\t'}"
        # the name must be in the text itself, not only in the path
        printf '%s' "$text" | grep -qiwF -- "$name" || continue
        report "name" "$path:$line" "personal name '$name': $(printf '%s' "$text" | cut -c1-160)"
      done <<< "$hits"
    done < "$NAMES_FILE"
  else
    echo "privacy-sweep: no names file at ${NAMES_FILE#$ROOT/} (personal names not checked; see --help)."
  fi
fi

if [[ "$HITS" -gt 0 ]]; then
  echo "" >&2
  echo "privacy-sweep: found $HITS possible leak(s) in $WHAT (listed above)." >&2
  echo "Unstage what shouldn't go (git restore --staged <file>), fix the lines," >&2
  echo "then run the sweep again. A genuine false alarm can carry 'privacy-sweep:allow'." >&2
  exit 1
fi

echo "privacy-sweep: clean ($WHAT, $(printf '%s\n' "$FILES" | wc -l | tr -d ' ') file(s))."
exit 0
