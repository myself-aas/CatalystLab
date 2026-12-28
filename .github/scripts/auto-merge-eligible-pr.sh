#!/usr/bin/env bash
set -euo pipefail

log() { printf '[auto-merge] %s\n' "$*"; }

if [[ ! "${HEAD_SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
  log "No valid commit SHA in event; nothing to do."
  exit 0
fi

# Resolve an open main-targeting PR for this exact commit; never trust a PR
# number or branch name supplied by an arbitrary workflow payload.
PR_NUMBER="$(gh api "/repos/${REPOSITORY}/commits/${HEAD_SHA}/pulls" \
  --jq ".[] | select(.state == \"open\" and .base.ref == \"main\" and .head.sha == \"${HEAD_SHA}\") | .number" \
  | head -n 1)"
if [[ -z "$PR_NUMBER" ]]; then
  log "No open PR targeting main for ${HEAD_SHA}; skipping."
  exit 0
fi

PR_JSON="$(gh pr view "$PR_NUMBER" --repo "$REPOSITORY" \
  --json state,isDraft,baseRefName,headRefOid,mergeable,reviewDecision,statusCheckRollup,labels)"

# Opt-in only. Passing checks alone must never merge a PR: a human applies the 'automerge' label
# (write access required) to a PR they have reviewed. Without it the PR waits for a human merge.
if [[ "$(jq -r '[.labels[]?.name] | index("automerge") != null' <<<"$PR_JSON")" != "true" ]]; then
  log "PR #${PR_NUMBER} has no 'automerge' label; leaving the merge to a human."
  exit 0
fi

if [[ "$(jq -r '.state' <<<"$PR_JSON")" != "OPEN" || \
      "$(jq -r '.isDraft' <<<"$PR_JSON")" == "true" || \
      "$(jq -r '.baseRefName' <<<"$PR_JSON")" != "main" || \
      "$(jq -r '.headRefOid' <<<"$PR_JSON")" != "$HEAD_SHA" ]]; then
  log "PR #${PR_NUMBER} is closed, draft, retargeted, or has a newer head; skipping."
  exit 0
fi

if [[ "$(jq -r '.mergeable' <<<"$PR_JSON")" != "MERGEABLE" ]]; then
  log "PR #${PR_NUMBER} is not currently mergeable; waiting."
  exit 0
fi

REVIEW_DECISION="$(jq -r '.reviewDecision // ""' <<<"$PR_JSON")"
if [[ "$REVIEW_DECISION" == "CHANGES_REQUESTED" || "$REVIEW_DECISION" == "REVIEW_REQUIRED" ]]; then
  log "PR #${PR_NUMBER} has review decision ${REVIEW_DECISION}; waiting for review."
  exit 0
fi

# Require both repository-wide gate workflows, then block on every check/status
# reported for this commit unless it succeeded or was intentionally skipped.
for required_check in \
  "Gates (Node 24)" \
  "Tests, linters and image scan" \
  "Build multi-platform image (no publish)"; do
  if ! jq -e --arg name "$required_check" '
    any(.statusCheckRollup[]?;
      .__typename == "CheckRun" and .name == $name and
      .status == "COMPLETED" and .conclusion == "SUCCESS")
  ' <<<"$PR_JSON" >/dev/null; then
    log "Required check '${required_check}' is not successful yet; waiting."
    exit 0
  fi
done

if ! jq -e '
  [ .statusCheckRollup[]? |
    if .__typename == "CheckRun" then
      select(.status != "COMPLETED" or (.conclusion != "SUCCESS" and .conclusion != "SKIPPED"))
    elif .__typename == "StatusContext" then
      select(.state != "SUCCESS")
    else empty end
  ] | length == 0
' <<<"$PR_JSON" >/dev/null; then
  log "At least one check or commit status is pending or unsuccessful; waiting."
  exit 0
fi

# Read the latest successful pull_request run for each always-on workflow and
# verify artifacts belong to those exact run IDs and this exact PR head commit.
RUNS_JSON="$(gh api "/repos/${REPOSITORY}/actions/runs?head_sha=${HEAD_SHA}&per_page=100")"
find_successful_run() {
  local workflow_name="$1"
  jq -cer --arg name "$workflow_name" --arg sha "$HEAD_SHA" '
    [.workflow_runs[] | select(.name == $name and .event == "pull_request" and
      .head_sha == $sha and .status == "completed" and .conclusion == "success")]
    | sort_by(.created_at) | last
  ' <<<"$RUNS_JSON"
}

CI_RUN="$(find_successful_run "CI" 2>/dev/null || true)"
DEVOPS_RUN="$(find_successful_run "DevOps assessment gates" 2>/dev/null || true)"
if [[ -z "$CI_RUN" || -z "$DEVOPS_RUN" ]]; then
  log "Could not find successful CI and DevOps assessment runs for this exact SHA; waiting."
  exit 0
fi

CI_RUN_ID="$(jq -r '.id' <<<"$CI_RUN")"
DEVOPS_RUN_ID="$(jq -r '.id' <<<"$DEVOPS_RUN")"

require_artifact() {
  local run_id="$1"
  local artifact_name="$2"
  local artifacts
  artifacts="$(gh api "/repos/${REPOSITORY}/actions/runs/${run_id}/artifacts")"
  if ! jq -e --arg name "$artifact_name" '
    any(.artifacts[]?; .name == $name and .expired == false and .size_in_bytes > 0)
  ' <<<"$artifacts" >/dev/null; then
    log "Required, unexpired artifact '${artifact_name}' missing from run ${run_id}; waiting."
    return 1
  fi
}

require_dockerbuild_record() {
  local run_id="$1"
  local artifacts
  artifacts="$(gh api "/repos/${REPOSITORY}/actions/runs/${run_id}/artifacts")"
  if ! jq -e '
    any(.artifacts[]?; (.name | endswith(".dockerbuild")) and
      .expired == false and .size_in_bytes > 0)
  ' <<<"$artifacts" >/dev/null; then
    log "Buildx .dockerbuild record missing from run ${run_id}; waiting."
    return 1
  fi
}

require_artifact "$CI_RUN_ID" "dist" || exit 0
require_artifact "$DEVOPS_RUN_ID" "devops-assessment-coverage" || exit 0
require_artifact "$DEVOPS_RUN_ID" "catalystlab-devops-assessment-oci-${HEAD_SHA}" || exit 0
require_dockerbuild_record "$DEVOPS_RUN_ID" || exit 0

log "PR #${PR_NUMBER}: checks passed and dist, coverage, and Buildx artifacts are present. Merging."
gh pr merge "$PR_NUMBER" --merge --repo "$REPOSITORY"
