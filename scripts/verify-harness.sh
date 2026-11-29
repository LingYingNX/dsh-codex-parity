#!/usr/bin/env bash
# Repository-specific harness check. Keep this small: it verifies the files and
# commands this repo actually depends on, not a generic multi-platform framework.
set -euo pipefail

FORMAT="text"
for arg in "$@"; do
  case "$arg" in
    --format=github) FORMAT="github" ;;
    --format=text) FORMAT="text" ;;
    --level=*) ;;
    --help|-h)
      echo "Usage: scripts/verify-harness.sh [--level=N] [--format=text|github]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

failed=0
pass() { echo "  PASS  $1"; }
fail() {
  failed=$((failed + 1))
  if [[ "$FORMAT" == "github" ]]; then
    echo "::error file=${2:-AGENTS.md}::$1"
  else
    echo "  FAIL  $1"
  fi
}

[[ -f AGENTS.md ]] && pass "AGENTS.md exists" || fail "AGENTS.md missing" "AGENTS.md"
if [[ -f AGENTS.md ]]; then
  lines=$(wc -l < AGENTS.md)
  (( lines < 150 )) && pass "AGENTS.md is index-format (${lines} lines)" \
    || fail "AGENTS.md is ${lines} lines (should be under 150)" "AGENTS.md"
  grep -qi '^## *\(available \)\?commands' AGENTS.md \
    && pass "Commands section found" \
    || fail "AGENTS.md missing ## Commands section" "AGENTS.md"
fi

[[ -f docs/ARCHITECTURE.md ]] && pass "docs/ARCHITECTURE.md exists" \
  || fail "docs/ARCHITECTURE.md missing" "docs/ARCHITECTURE.md"
[[ -f .github/workflows/harness-verify.yml ]] && pass "CI harness workflow exists" \
  || fail "CI harness workflow missing" ".github/workflows/harness-verify.yml"
if [[ -f .github/workflows/harness-verify.yml ]]; then
  workflow=$(cat .github/workflows/harness-verify.yml)
  [[ "$workflow" == *"verify-harness.sh"* ]] \
    && pass "CI runs verify-harness.sh" \
    || fail "CI does not run verify-harness.sh" ".github/workflows/harness-verify.yml"
  [[ "$workflow" == *"npm test"* ]] \
    && pass "CI runs the plugin tests" \
    || fail "CI does not run npm test" ".github/workflows/harness-verify.yml"
fi

# Local-only artifacts are intentionally absent from a clean checkout.
if [[ -f AGENTS.md ]]; then
  broken=0
  while IFS= read -r ref; do
    clean="${ref%%#*}"
    clean="${clean%%\?*}"
    [[ -z "$clean" ]] && continue
    [[ "$clean" =~ ^https?:// ]] && continue
    [[ "$clean" == artifacts/* || "$clean" == ./artifacts/* ]] && continue
    if [[ ! -e "$clean" ]]; then
      fail "Broken reference in AGENTS.md: ${ref}" "AGENTS.md"
      broken=1
    fi
  done < <(grep -oP '\]\(\K[^)]+' AGENTS.md 2>/dev/null || true)
  (( broken == 0 )) && pass "AGENTS.md local references resolve"
fi

for dir in \
  "DSH-插件工作台/01-插件-dsh-codex-parity" \
  "DSH-插件工作台/04-插件-dsh-codex-typography"; do
  name=$(basename "$dir")
  for file in package.json dist/formal-host.mjs dist/formal-client.cjs cordis.patch.yml README.md; do
    [[ -f "$dir/$file" ]] && pass "$name/$file exists" \
      || fail "$name/$file missing" "$dir/$file"
  done
  if [[ -f "$dir/package.json" ]]; then
    grep -q '"test"' "$dir/package.json" \
      && pass "$name has a test script" \
      || fail "$name has no test script" "$dir/package.json"
    grep -q '"pack"' "$dir/package.json" \
      && pass "$name has a pack script" \
      || fail "$name has no pack script" "$dir/package.json"
  fi
  [[ -f "$dir/scripts/pack.mjs" ]] && pass "$name packer exists" \
    || fail "$name packer missing" "$dir/scripts/pack.mjs"
  compgen -G "$dir/release/*.tgz" > /dev/null \
    && pass "$name release tarball exists" \
    || fail "$name release tarball missing" "$dir/release"
done

if (( failed > 0 )); then
  echo "Harness verification failed: ${failed} problem(s)"
  exit 1
fi
echo "Harness verification passed"
