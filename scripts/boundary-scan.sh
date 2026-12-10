#!/usr/bin/env bash
# Fail-closed publication-boundary scan. The single scanner shared by the local
# legacy pre-commit / pre-push adapters and
# promote-canonical. Scans added content (a range) or tracked working-tree text for:
#   - denylisted private terms (hashed, .vjs/publication-denylist.txt)
#   - secret-shaped tokens (keys, GitHub tokens, private keys)
#   - dev-machine home paths
# Records ARE in scope (the 2026-06-10 leak came from records that the old gate
# skipped). Only vendored/minified assets are excluded (they carry no authored
# private data and would false-positive on library internals).
#
# EVERY FINDING NAMES ITS FILE AND LINE, as of 2026-08-06. It did not before, and
# that made the gate unusable for the one job it exists for. The tree scan ran
# `git grep -h`, which SUPPRESSES filenames, so the whole repository arrived as one
# concatenated blob and all 610 standing findings printed the identical string "in
# the HEAD tree". A release blocker you cannot locate is a release blocker you
# cannot clear: the number could only ever go up or down, never be worked. The
# scan was accurate and useless at the same time.
#
# The finding still NEVER prints the term. A denylisted term is denylisted because
# writing it down publishes it, and this output lands in CI logs and commit
# records. `file:line` is the whole disclosure, which is enough to fix it and not
# enough to leak it.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
RANGE="${1:-}"
EXCL=(":(exclude)*/vendor/*" ":(exclude)*.min.*")
TMP=$(mktemp)
ERR=$(mktemp)
trap 'rm -f "$TMP" "$ERR"' EXIT
if [ -n "$RANGE" ]; then
  # Disable repository-configured output adapters: scan actual added text.
  if ! git -c core.quotePath=false diff --no-color --no-ext-diff --no-textconv \
      --src-prefix=a/ --dst-prefix=b/ --unified=0 "$RANGE" -- . "${EXCL[@]}" > "$TMP" 2> "$ERR"; then
    echo "boundary-scan: BLOCKED (Git diff failed)" >&2
    exit 1
  fi
  if [ -s "$ERR" ]; then
    echo "boundary-scan: BLOCKED (Git diff diagnostics)" >&2
    exit 1
  fi
  SCOPE="in added content"
else
  rc=0
  git grep -I --no-color -n -z "" -- . "${EXCL[@]}" > "$TMP" 2> "$ERR" || rc=$?
  # Git also uses exit 1 for unreadable files: only a silent no-match is safe.
  if [ "$rc" -gt 1 ] || [ -s "$ERR" ]; then
    echo "boundary-scan: BLOCKED (Git grep failed)" >&2
    exit 1
  fi
  SCOPE="in tracked working-tree content"
fi
rc=0
python3 -I - "$TMP" "$SCOPE" "$RANGE" <<'PY' || rc=$?
import hashlib, re, sys, json, ast
scope = sys.argv[2]
is_range = bool(sys.argv[3])
fail = False
# Synthetic fixtures that legitimately carry secret/path SHAPES (they test the
# scanner itself). Precedent: promote-canonical.sh allowlisted this sequence.
ALLOW = ["0123456789abcdefghij", "/home/other/"]
def allowed(m): return any(a in m for a in ALLOW)
sys.path.insert(0, "scripts/lib")
import denylist
deny = denylist.load()

def rows(path, is_range):
    """Yield (file, lineno, content) for every scannable line.

    The content is yielded WITHOUT its address prefix. Scanning the prefix too
    would let a path spell a denylisted term into every finding under it, turning
    one badly-named file into hundreds of phantom hits."""
    if not is_range:
        raw = open(path, "rb").read()
        pos = 0
        while pos < len(raw):
            filename_end = raw.find(b"\0", pos)
            number_end = raw.find(b"\0", filename_end + 1)
            content_end = raw.find(b"\n", number_end + 1)
            if min(filename_end, number_end, content_end) < 0:
                raise SystemExit("boundary-scan: BLOCKED (malformed Git grep output)")
            filename = raw[pos:filename_end].decode("utf-8", "replace")
            number = raw[filename_end+1:number_end]
            if not number.isdigit():
                raise SystemExit("boundary-scan: BLOCKED (malformed line number)")
            yield filename, int(number), raw[number_end+1:content_end].decode("utf-8", "replace")
            pos = content_end + 1
        return
    cur, lineno, old_left, new_left = "?", 0, 0, 0
    for raw in open(path, encoding="utf-8", errors="replace"):
        raw = raw.rstrip("\n")
        # Inside a hunk, +++ is content, not a filename header.
        if old_left or new_left:
            if raw.startswith("+") and new_left:
                yield cur, lineno, raw[1:]
                lineno += 1
                new_left -= 1
            elif raw.startswith("-") and old_left:
                old_left -= 1
            elif raw.startswith(" ") and old_left and new_left:
                lineno += 1
                old_left -= 1
                new_left -= 1
            elif not raw.startswith("\\ No newline at end of file"):
                raise SystemExit("boundary-scan: BLOCKED (malformed diff hunk)")
        elif raw.startswith("+++ "):
            cur = raw[4:]
            if cur.startswith('"'):
                cur = ast.literal_eval(cur)
            cur = cur[2:] if cur.startswith("b/") else cur
        elif raw.startswith("@@"):
            m = re.match(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@", raw)
            if not m:
                raise SystemExit("boundary-scan: BLOCKED (malformed diff header)")
            old_left = int(m.group(2)) if m.group(2) is not None else 1
            lineno = int(m.group(3))
            new_left = int(m.group(4)) if m.group(4) is not None else 1
    if old_left or new_left:
        raise SystemExit("boundary-scan: BLOCKED (truncated diff)")

PATTERNS = [(r"sk-[A-Za-z0-9]{48}", "openai key"),
            (r"gh[pousr]_[A-Za-z0-9_]{36,}", "github token"),
            (r"AKIA[0-9A-Z]{16}", "aws key"),
            (r"-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY", "private key"),
            (r"/home/[a-z][a-z0-9_-]+/", "dev-machine home path")]

# Deduplicate by (file, line, label): one line carrying a term three times is one
# place to go and fix, and a 610-line report whose length is driven by repetition
# hides how much work there actually is.
seen = set()
TOKEN = re.compile(r"(?:[^\W_]|-)+")

def safe_address(where):
    # Diagnostic locations can themselves contain credential-shaped strings.
    for pattern, _ in PATTERNS:
        where = re.sub(pattern, "[REDACTED]", where)
    where = TOKEN.sub(lambda m: "[REDACTED]" if hashlib.sha256(m.group().lower().encode()).hexdigest() in deny else m.group(), where)
    return json.dumps(where, ensure_ascii=True)

def report(where, label):
    global fail
    key = (where, label)
    if key in seen:
        return
    seen.add(key)
    print(f"FAIL: {label} {scope}: {safe_address(where)}")
    fail = True

for fname, lineno, content in rows(sys.argv[1], is_range):
    where = f"{fname}:{lineno}"
    for tok in TOKEN.findall(content):
        if len(tok) >= 3 and hashlib.sha256(tok.lower().encode()).hexdigest() in deny:
            report(where, "denylisted private term (hash match)")
    for pat, label in PATTERNS:
        for m in re.finditer(pat, content):
            if allowed(m.group(0)):
                continue
            report(where, label)

if fail:
    files = sorted({w.rsplit(":", 1)[0] for w, _ in seen})
    print(f"\n{len(seen)} finding(s) across {len(files)} file(s).", file=sys.stderr)
sys.exit(1 if fail else 0)
PY
[ $rc -eq 0 ] && echo "boundary-scan: clean" || echo "boundary-scan: BLOCKED"
exit $rc
