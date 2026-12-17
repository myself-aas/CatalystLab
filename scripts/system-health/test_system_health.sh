#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPT="$ROOT/scripts/system_health.sh"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

fail() { printf 'FAIL: %s\n' "$1" >&2; exit 1; }
assert_eq() { [[ "$1" == "$2" ]] || fail "$3 (expected '$2', got '$1')"; }

[[ -f "$SCRIPT" ]] || fail 'health script exists'
# shellcheck source=../system_health.sh
source "$SCRIPT"

assert_eq "$(calculate_cpu_percent 'cpu 100 0 50 850 0 0 0 0' 'cpu 150 0 75 875 0 0 0 0')" '75' 'CPU delta calculation'

WARNINGS=()
STATUS=0
evaluate_thresholds 95 50 10 90 85 80
assert_eq "$STATUS" 1 'CPU threshold returns warning'
[[ "${WARNINGS[*]}" == *CPU* ]] || fail 'CPU warning text is present'

WARNINGS=()
STATUS=0
evaluate_thresholds 10 90 10 90 85 80
assert_eq "$STATUS" 1 'memory threshold returns warning'
[[ "${WARNINGS[*]}" == *Memory* ]] || fail 'memory warning text is present'

WARNINGS=()
STATUS=0
evaluate_thresholds 10 10 90 90 85 80
assert_eq "$STATUS" 1 'disk threshold returns warning'
[[ "${WARNINGS[*]}" == *Disk* ]] || fail 'disk warning text is present'

run_expect_exit() {
  local expected="$1"; shift
  local actual=0
  "$@" >/dev/null 2>&1 || actual=$?
  assert_eq "$actual" "$expected" "exit status of $*"
}

run_expect_exit 0 env SYSTEM_HEALTH_PROC_ROOT="$TMP_DIR/missing-proc" bash "$SCRIPT" --help
run_expect_exit 2 bash "$SCRIPT" --cpu 0 --log "$TMP_DIR/bad.log"
run_expect_exit 2 bash "$SCRIPT" --cpu nope --log "$TMP_DIR/bad.log"
run_expect_exit 2 bash "$SCRIPT" --cpu 999999999999999999999 --log "$TMP_DIR/bad.log"
validate_threshold CPU 08
run_expect_exit 2 env SYSTEM_HEALTH_PROC_ROOT="$TMP_DIR/missing-proc" bash "$SCRIPT" --log "$TMP_DIR/missing.log"

mkdir -p "$TMP_DIR/bin"
cat > "$TMP_DIR/bin/df" <<'DF'
#!/usr/bin/env bash
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/test 100 90 10 90%% /test\n'
DF
chmod +x "$TMP_DIR/bin/df"
run_expect_exit 1 env PATH="$TMP_DIR/bin:$PATH" bash "$SCRIPT" --cpu 100 --mem 100 --disk 80 --log "$TMP_DIR/warning.log"

run_expect_exit 0 bash "$SCRIPT" --cpu 100 --mem 100 --disk 100 --log "$TMP_DIR/healthy.log"
[[ -s "$TMP_DIR/healthy.log" ]] || fail 'timestamped health record is appended'
grep -Eq '^Timestamp: [0-9]{4}-[0-9]{2}-[0-9]{2}T' "$TMP_DIR/healthy.log" || fail 'log record has an ISO UTC timestamp'

if command -v jq >/dev/null 2>&1; then
  bash "$SCRIPT" --json --cpu 100 --mem 100 --disk 100 --log "$TMP_DIR/json.log" > "$TMP_DIR/result.json"
  jq -e '.timestamp and (.filesystems | length > 0) and (.top_processes | length <= 5)' "$TMP_DIR/result.json" >/dev/null || fail 'JSON output is valid and contains required measurements'
  jq -e . "$TMP_DIR/json.log" >/dev/null || fail 'JSON log record is valid JSON'
fi

truncate -s 1048577 "$TMP_DIR/rotation.log"
run_expect_exit 0 bash "$SCRIPT" --cpu 100 --mem 100 --disk 100 --log "$TMP_DIR/rotation.log"
[[ -s "$TMP_DIR/rotation.log.1" ]] || fail 'oversized log is rotated to backup 1'
grep -q '^Timestamp:' "$TMP_DIR/rotation.log" || fail 'new log receives record after rotation'
grep -q '^OnUnitActiveSec=5min$' "$ROOT/scripts/system-health/system-health.timer" || fail 'systemd timer runs every five minutes'
grep -q '^Persistent=true$' "$ROOT/scripts/system-health/system-health.timer" || fail 'systemd timer catches up after downtime'

printf 'PASS: system health script checks\n'
