#!/usr/bin/env bash
set -euo pipefail
umask 077

CPU_THRESHOLD=90
MEM_THRESHOLD=85
DISK_THRESHOLD=80
JSON_OUTPUT=false
LOG_FILE="${SYSTEM_HEALTH_LOG:-health_log.txt}"
PROC_ROOT="${SYSTEM_HEALTH_PROC_ROOT:-/proc}"
WARNINGS=()
STATUS=0

usage() {
  cat <<'USAGE'
Usage: system_health.sh [--json] [--cpu PCT] [--mem PCT] [--disk PCT] [--log PATH] [--help]

Collect CPU, memory, all mounted filesystem usage, load average and top five
processes by resident memory. Append a timestamped record to health_log.txt.

Options:
  --json       Emit one JSON object instead of human-readable text.
  --cpu PCT    CPU warning threshold, 1-100 (default: 90).
  --mem PCT    Memory warning threshold, 1-100 (default: 85).
  --disk PCT   Filesystem warning threshold, 1-100 (default: 80).
  --log PATH   Log destination (default: health_log.txt).
  --help       Show this help without collecting metrics.

Exit codes: 0 healthy; 1 one or more thresholds exceeded; 2 invalid input or
required system data could not be collected. JSON mode requires Python 3.
SYSTEM_HEALTH_PROC_ROOT and SYSTEM_HEALTH_LOG may be set for test fixtures.
USAGE
}

critical() {
  printf '[CRITICAL] %s\n' "$1" >&2
  exit 2
}

validate_threshold() {
  local name="$1" value="$2"
  [[ "$value" =~ ^[0-9]+$ ]] || critical "$name must be an integer from 1 to 100."
  ((${#value} <= 3)) || critical "$name must be an integer from 1 to 100."
  local normalized=$((10#$value))
  (( normalized >= 1 && normalized <= 100 )) || critical "$name must be an integer from 1 to 100."
}

parse_args() {
  while (($#)); do
    case "$1" in
      --json) JSON_OUTPUT=true; shift ;;
      --cpu|--mem|--disk|--log)
        (($# >= 2)) || critical "$1 requires a value."
        local option="$1" value="$2"
        case "$option" in
          --cpu) validate_threshold CPU "$value"; CPU_THRESHOLD=$((10#$value)) ;;
          --mem) validate_threshold memory "$value"; MEM_THRESHOLD=$((10#$value)) ;;
          --disk) validate_threshold disk "$value"; DISK_THRESHOLD=$((10#$value)) ;;
          --log) [[ -n "$value" ]] || critical '--log path cannot be empty.'; LOG_FILE="$value" ;;
        esac
        shift 2
        ;;
      --help|-h) usage; exit 0 ;;
      *) critical "unknown option: $1" ;;
    esac
  done
}

calculate_cpu_percent() {
  local previous="$1" current="$2"
  awk -v before="$previous" -v after="$current" 'BEGIN {
    pn = split(before, p, " "); cn = split(after, c, " ");
    for (i = 2; i <= pn; i++) { ptotal += p[i]; if (i == 5 || i == 6) pidle += p[i]; }
    for (i = 2; i <= cn; i++) { ctotal += c[i]; if (i == 5 || i == 6) cidle += c[i]; }
    total = ctotal - ptotal; idle = cidle - pidle;
    if (total <= 0 || idle < 0 || idle > total) exit 2;
    usage = int(((total - idle) * 100 / total) + 0.5);
    if (usage > 100) usage = 100;
    printf "%d", usage;
  }'
}

read_cpu_snapshot() {
  awk '/^cpu / { for (i = 2; i <= NF; i++) printf "%s%s", $i, (i == NF ? "" : " "); found = 1; exit }
    END { if (!found) exit 2 }' "$PROC_ROOT/stat"
}

read_memory_percent() {
  awk '
    $1 == "MemTotal:" { total = $2 }
    $1 == "MemAvailable:" { available = $2 }
    END {
      if (total <= 0 || available < 0 || available > total) exit 2;
      value = int(((total - available) * 100 / total) + 0.5);
      printf "%d", value;
    }
  ' "$PROC_ROOT/meminfo"
}

read_filesystems() {
  local output
  output="$(df -P -k)" || return 2
  awk 'NR > 1 {
    percent = $5; gsub(/%/, "", percent);
    if (percent !~ /^[0-9]+$/ || $6 == "") next;
    printf "%s\t%s\n", percent, $6;
  }' <<<"$output"
}

read_load_average() {
  awk 'NR == 1 { if (NF < 3) exit 2; printf "%s,%s,%s", $1, $2, $3; found = 1 }
    END { if (!found) exit 2 }' "$PROC_ROOT/loadavg"
}

read_top_processes() {
  ps -eo pid=,rss=,args= --sort=-rss | awk '
    NR <= 5 {
      pid = $1; rss = $2; $1 = ""; $2 = "";
      sub(/^[[:space:]]+/, "");
      printf "%s\t%s\t%s\n", pid, rss, $0;
    }
  '
}

evaluate_thresholds() {
  local cpu="$1" memory="$2" max_disk="$3" cpu_limit="$4" mem_limit="$5" disk_limit="$6"
  WARNINGS=()
  STATUS=0
  if (( cpu > cpu_limit )); then WARNINGS+=("CPU usage ${cpu}% exceeds ${cpu_limit}%."); fi
  if (( memory > mem_limit )); then WARNINGS+=("Memory usage ${memory}% exceeds ${mem_limit}%."); fi
  if (( max_disk > disk_limit )); then WARNINGS+=("Disk usage ${max_disk}% exceeds ${disk_limit}%."); fi
  if ((${#WARNINGS[@]})); then STATUS=1; fi
}

rotate_log_if_needed() {
  local size index
  [[ -e "$LOG_FILE" ]] || return 0
  size="$(stat -c '%s' -- "$LOG_FILE")" || critical "cannot read log size: $LOG_FILE"
  (( size > 1048576 )) || return 0
  rm -f -- "$LOG_FILE.5"
  for index in 4 3 2 1; do
    if [[ -e "$LOG_FILE.$index" ]]; then
      mv -f -- "$LOG_FILE.$index" "$LOG_FILE.$((index + 1))" || critical "cannot rotate log: $LOG_FILE"
    fi
  done
  mv -f -- "$LOG_FILE" "$LOG_FILE.1" || critical "cannot rotate log: $LOG_FILE"
}

emit_record() {
  local timestamp="$1" cpu="$2" memory="$3" max_disk="$4" filesystem_data="$5" load_data="$6" process_data="$7"
  local output warning_data status_label
  warning_data="$(printf '%s\n' "${WARNINGS[@]}")"
  status_label=healthy
  [[ $STATUS -eq 0 ]] || status_label=warning
  if [[ "$JSON_OUTPUT" == true ]]; then
    command -v python3 >/dev/null 2>&1 || critical 'python3 is required for --json output.'
    output="$(TIMESTAMP="$timestamp" CPU_PERCENT="$cpu" MEMORY_PERCENT="$memory" DISK_PERCENT="$max_disk" \
      FILESYSTEM_DATA="$filesystem_data" LOAD_DATA="$load_data" PROCESS_DATA="$process_data" \
      WARNING_DATA="$warning_data" HEALTH_STATUS="$status_label" python3 -c '
import json, os
filesystems = []
for row in os.environ.get("FILESYSTEM_DATA", "").splitlines():
    fields = row.split("\t", 1)
    if len(fields) == 2:
        filesystems.append({"used_percent": int(fields[0]), "mount_point": fields[1]})
processes = []
for row in os.environ.get("PROCESS_DATA", "").splitlines():
    fields = row.split("\t", 2)
    if len(fields) == 3:
        processes.append({"pid": int(fields[0]), "rss_kb": int(fields[1]), "command": fields[2]})
print(json.dumps({
    "timestamp": os.environ["TIMESTAMP"],
    "cpu_usage_percent": int(os.environ["CPU_PERCENT"]),
    "memory_usage_percent": int(os.environ["MEMORY_PERCENT"]),
    "disk_usage_percent": int(os.environ["DISK_PERCENT"]),
    "filesystems": filesystems,
    "load_average": [float(value) for value in os.environ["LOAD_DATA"].split(",")],
    "top_processes": processes,
    "warnings": os.environ.get("WARNING_DATA", "").splitlines(),
    "status": os.environ["HEALTH_STATUS"],
}, separators=(",", ":")))
')" || critical 'could not format JSON health record.'
  else
    output="$(printf 'Timestamp: %s\nCPU: %s%%\nMemory: %s%%\nDisk max: %s%%\nLoad average: %s\n' "$timestamp" "$cpu" "$memory" "$max_disk" "$load_data")"
    while IFS=$'\t' read -r percent mount_point; do
      [[ -n "$mount_point" ]] && output+=$'\n'"Filesystem ${mount_point}: ${percent}%"
    done <<<"$filesystem_data"
    output+=$'\nTop processes by RSS (PID RSS_KB COMMAND):'
    while IFS=$'\t' read -r pid rss command; do
      [[ -n "$pid" ]] && output+=$'\n'"${pid} ${rss} ${command}"
    done <<<"$process_data"
    local warning
    for warning in "${WARNINGS[@]}"; do output+=$'\n'"[WARNING] ${warning}"; done
    [[ $STATUS -eq 0 ]] && output+=$'\n[HEALTHY] All configured thresholds are within limits.'
  fi

  mkdir -p -- "$(dirname -- "$LOG_FILE")" || critical "cannot create log directory: $(dirname -- "$LOG_FILE")"
  rotate_log_if_needed
  printf '%s\n' "$output" | tee -a "$LOG_FILE"
}
main() {
  parse_args "$@"
  [[ -r "$PROC_ROOT/stat" ]] || critical "cannot read CPU data: $PROC_ROOT/stat"
  [[ -r "$PROC_ROOT/meminfo" ]] || critical "cannot read memory data: $PROC_ROOT/meminfo"
  [[ -r "$PROC_ROOT/loadavg" ]] || critical "cannot read load data: $PROC_ROOT/loadavg"
  command -v df >/dev/null 2>&1 || critical 'df command is required.'
  command -v ps >/dev/null 2>&1 || critical 'ps command is required.'

  local cpu_before cpu_after cpu memory filesystems max_disk load processes timestamp
  cpu_before="$(read_cpu_snapshot)" || critical 'could not read first CPU sample.'
  sleep 0.1
  cpu_after="$(read_cpu_snapshot)" || critical 'could not read second CPU sample.'
  cpu="$(calculate_cpu_percent "cpu $cpu_before" "cpu $cpu_after")" || critical 'could not calculate CPU usage.'
  memory="$(read_memory_percent)" || critical 'could not calculate memory usage.'
  filesystems="$(read_filesystems)" || critical 'could not collect mounted filesystem usage.'
  [[ -n "$filesystems" ]] || critical 'no mounted filesystem usage was collected.'
  max_disk="$(awk -F '\t' 'BEGIN { max = -1 } $1 > max { max = $1 } END { if (max < 0) exit 2; printf "%d", max }' <<<"$filesystems")" || critical 'could not calculate maximum filesystem usage.'
  load="$(read_load_average)" || critical 'could not read load average.'
  processes="$(read_top_processes)" || critical 'could not collect top memory processes.'
  timestamp="$(date -u '+%Y-%m-%dT%H:%M:%SZ')" || critical 'could not read UTC time.'
  evaluate_thresholds "$cpu" "$memory" "$max_disk" "$CPU_THRESHOLD" "$MEM_THRESHOLD" "$DISK_THRESHOLD"
  emit_record "$timestamp" "$cpu" "$memory" "$max_disk" "$filesystems" "$load" "$processes"
  exit "$STATUS"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
