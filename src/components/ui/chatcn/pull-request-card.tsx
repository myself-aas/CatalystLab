"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { ChangeBar, type ChangedFile, ChangedFiles } from "@/components/ui/chatcn/changed-files"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { diffStats } from "@/lib/chatcn-diff"
import {
  ArrowRightIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleMinusIcon,
  CircleXIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  MessageSquareIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type PullRequestStatus = "open" | "draft" | "merged" | "closed"

type PullRequestCheckStatus = "passed" | "failed" | "running" | "pending" | "skipped"

interface PullRequestCheck {
  /** Check name as the CI reports it, for example `ci / test (node 22)`. */
  name: string
  status: PullRequestCheckStatus
  /** Short result line, for example "3 tests failed". */
  description?: React.ReactNode
  /** Run time in ms, shown once the check finishes. */
  durationMs?: number
  /** Link to the check run. */
  href?: string
  /** Required checks gate Merge. Defaults to `true`. */
  required?: boolean
}

type PullRequestReviewState = "approved" | "changes-requested" | "review-required" | "commented"

interface PullRequestReview {
  state: PullRequestReviewState
  /** Who approved, requested changes, or is requested to review. */
  reviewers?: string[]
}

interface PullRequestAuthor {
  name: string
  /** `agent` adds a quiet Agent label next to the name. */
  kind?: "agent" | "person"
  /** An avatar or provider mark, drawn at 16 px. */
  avatar?: React.ReactNode
}

type PullRequestMergeable = "ready" | "conflicts" | "blocked" | "unknown"

interface PullRequestCardProps extends Omit<React.ComponentProps<"div">, "title"> {
  title: React.ReactNode
  number: number
  status: PullRequestStatus
  /** `owner/name`. */
  repo?: string
  /** Head branch. */
  branch?: string
  /** Base branch. Defaults to `main`. */
  baseBranch?: string
  author?: PullRequestAuthor
  /** Extra text in the meta line, for example "opened 4 min ago". */
  meta?: React.ReactNode
  /** Changed files. Shows the totals with the five-cell bar and an expandable file list. */
  files?: ChangedFile[]
  /** Totals when you do not have the file list. Ignored when `files` is set. */
  stats?: { files: number; additions: number; deletions: number }
  checks?: PullRequestCheck[]
  review?: PullRequestReview
  /** What the host reports about the merge. Defaults to `ready` for open pull requests. */
  mergeable?: PullRequestMergeable
  /** Words for `mergeable="blocked"` or `canMerge={false}`. Say how to unblock it. */
  blockedReason?: React.ReactNode
  /** Overrides the merge gate. `true` allows Merge even with pending checks or no review. */
  canMerge?: boolean
  /** The merge request is in flight. */
  merging?: boolean
  /** Why the last merge attempt failed. Shows Retry. */
  mergeError?: React.ReactNode
  /** Label on the merge button. Defaults to "Merge". */
  mergeLabel?: string
  /** Who merged and into what, shown on a merged pull request. Defaults to the base branch. */
  mergedBy?: string
  onMerge?: () => void
  /** Shows "Ready for review" on a draft. */
  onReadyForReview?: () => void
  /** Called when a file in the expanded list is chosen. */
  onFileSelect?: (path: string) => void
  /** Link to the pull request. */
  href?: string
  /** Checks list open state. Opens by itself when a check fails. */
  checksOpen?: boolean
  defaultChecksOpen?: boolean
  onChecksOpenChange?: (open: boolean) => void
  /** Static skeleton while the pull request loads. */
  loading?: boolean
  /** `card` draws its own surface, `plain` sits inside yours, `compact` is one line for chat lists. */
  variant?: "card" | "plain" | "compact"
  /** Extra controls at the start of the footer. */
  actions?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}${NBSP}ms`
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(1)}${NBSP}s`
  if (s < 60) return `${Math.round(s)}${NBSP}s`
  return formatLong(s)
}

/** A minute and up: "4 m 12 s", then "2 h 5 m", then "3 d 4 h", never "1 m 60 s". */
function formatLong(seconds: number) {
  const t = Math.round(seconds)
  if (t < 3600) return `${Math.floor(t / 60)}${NBSP}m ${t % 60}${NBSP}s`
  const h = Math.floor(t / 3600)
  if (h < 24) return `${h}${NBSP}h ${Math.floor((t % 3600) / 60)}${NBSP}m`
  return `${Math.floor(h / 24)}${NBSP}d ${h % 24}${NBSP}h`
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "Ines", "Ines and Tomas", "Ines, Tomas and 2 others". */
function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? ""
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`
}

const CHECK_ORDER: Record<PullRequestCheckStatus, number> = {
  failed: 0,
  running: 1,
  pending: 2,
  passed: 3,
  skipped: 4,
}

/** Failing checks first, then running, pending, passed and skipped. Stable inside a group. */
function sortChecks(checks: ReadonlyArray<PullRequestCheck>) {
  return checks
    .map((check, index) => ({ check, index }))
    .sort((a, b) => CHECK_ORDER[a.check.status] - CHECK_ORDER[b.check.status] || a.index - b.index)
    .map((entry) => entry.check)
}

function summarizeChecks(checks: ReadonlyArray<PullRequestCheck>) {
  let passed = 0
  let failed = 0
  let running = 0
  let pending = 0
  let skipped = 0
  let requiredFailed = 0
  let requiredWaiting = 0
  for (const check of checks) {
    const required = check.required !== false
    if (check.status === "passed") passed++
    else if (check.status === "failed") {
      failed++
      if (required) requiredFailed++
    } else if (check.status === "running") {
      running++
      if (required) requiredWaiting++
    } else if (check.status === "pending") {
      pending++
      if (required) requiredWaiting++
    } else skipped++
  }
  return { passed, failed, running, pending, skipped, requiredFailed, requiredWaiting }
}

type ChecksSummary = ReturnType<typeof summarizeChecks>

type ChecksPhase = "none" | "failed" | "running" | "pending" | "passed"

/** The worst state among the checks that matter. Optional checks still waiting never hold it up. */
function checksPhase(s: ChecksSummary, total: number): ChecksPhase {
  if (total === 0) return "none"
  if (s.failed) return "failed"
  if (s.requiredWaiting === 0) return "passed"
  return s.running ? "running" : "pending"
}

function checksText(s: ChecksSummary, total: number): { label: string; detail?: string } {
  const phase = checksPhase(s, total)
  const waiting = s.running + s.pending
  const skipped = s.skipped ? `, ${s.skipped} skipped` : ""
  if (phase === "none") return { label: "No checks" }
  if (phase === "passed")
    return waiting
      ? {
          label: "All required checks passed",
          detail: `${s.passed} passing, ${waiting} optional pending${skipped}`,
        }
      : { label: "All checks passed", detail: `${plural(s.passed, "check")}${skipped}` }
  const parts: string[] = []
  if (s.failed) parts.push(`${s.failed} failing`)
  if (waiting) parts.push(`${waiting} pending`)
  if (s.passed) parts.push(`${s.passed} passing`)
  return { label: parts.join(", ") }
}

interface MergeGate {
  allowed: boolean
  /** Why Merge is not available, in words. */
  reason?: React.ReactNode
  tone: "ready" | "blocked" | "conflict"
}

/** Decides whether Merge is offered, and if not, the one sentence that says why. */
function mergeGate(props: {
  status: PullRequestStatus
  baseBranch: string
  mergeable?: PullRequestMergeable
  blockedReason?: React.ReactNode
  canMerge?: boolean
  checks: ChecksSummary
  review?: PullRequestReview
}): MergeGate {
  const { status, baseBranch, mergeable, blockedReason, canMerge, checks, review } = props
  if (status === "draft")
    return {
      allowed: false,
      tone: "blocked",
      reason: "This is a draft. Mark it ready for review before merging.",
    }
  if (status !== "open") return { allowed: false, tone: "blocked" }
  if (mergeable === "conflicts")
    return {
      allowed: false,
      tone: "conflict",
      reason: `This branch has conflicts with ${baseBranch}. Resolve them, then merge.`,
    }
  if (canMerge === true) return { allowed: true, tone: "ready" }
  if (mergeable === "blocked" || canMerge === false)
    return {
      allowed: false,
      tone: "blocked",
      reason: blockedReason ?? "Branch protection blocks merging. Ask a maintainer to merge.",
    }
  if (checks.requiredFailed > 0)
    return {
      allowed: false,
      tone: "conflict",
      reason: `${plural(checks.requiredFailed, "required check")} ${
        checks.requiredFailed === 1 ? "is" : "are"
      } failing. Fix or rerun ${checks.requiredFailed === 1 ? "it" : "them"} to merge.`,
    }
  if (checks.requiredWaiting > 0)
    return {
      allowed: false,
      tone: "blocked",
      reason: `Waiting for ${plural(checks.requiredWaiting, "required check")} to finish.`,
    }
  if (review?.state === "changes-requested")
    return {
      allowed: false,
      tone: "blocked",
      reason: review.reviewers?.length
        ? `${joinNames(review.reviewers)} requested changes. Address the review to merge.`
        : "Changes were requested. Address the review to merge.",
    }
  if (review?.state === "review-required")
    return { allowed: false, tone: "blocked", reason: "An approving review is required to merge." }
  return { allowed: true, tone: "ready" }
}

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

const STATUS: Record<
  PullRequestStatus,
  { label: string; tone: string; icon: React.ComponentType<{ className?: string }> }
> = {
  open: { label: "Open", tone: "text-chatcn-green", icon: GitPullRequestIcon },
  // No dedicated draft or closed pull request glyphs in the set yet: the word carries the state.
  draft: { label: "Draft", tone: "text-chatcn-fg-subtle", icon: GitPullRequestIcon },
  merged: { label: "Merged", tone: "text-chatcn-purple", icon: GitMergeIcon },
  closed: { label: "Closed", tone: "text-chatcn-red", icon: GitPullRequestIcon },
}

/** Status glyph. Swaps with the kit's blur crossfade, so open to merged reads as one object. */
function PullRequestGlyph({ status }: { status: PullRequestStatus }) {
  const { icon: Icon, tone } = STATUS[status]
  return (
    <span
      data-slot="pull-request-glyph"
      className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}
    >
      <span
        key={status}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        <Icon aria-hidden="true" />
      </span>
    </span>
  )
}

/** The status word in its hue, for the meta line. The hue backs up the word, never replaces it. */
function PullRequestStatusLabel({ status }: { status: PullRequestStatus }) {
  return (
    <span data-slot="pull-request-status" className={cn("font-medium", STATUS[status].tone)}>
      {STATUS[status].label}
    </span>
  )
}

function CheckGlyph({ status }: { status: PullRequestCheckStatus }) {
  switch (status) {
    case "passed":
      return <CircleCheckIcon aria-hidden="true" className="text-chatcn-green" />
    case "failed":
      return <CircleXIcon aria-hidden="true" className="text-chatcn-red" />
    case "running":
      return <Spinner className="text-chatcn-blue size-4" />
    case "pending":
      return <CircleDashedIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
    case "skipped":
      return <CircleMinusIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
  }
}

const CHECK_WORD: Record<PullRequestCheckStatus, string> = {
  passed: "Passed",
  failed: "Failed",
  running: "Running",
  pending: "Queued",
  skipped: "Skipped",
}

/** Glyph for the checks summary row: the worst state wins. */
function summaryGlyph(phase: ChecksPhase) {
  switch (phase) {
    case "failed":
      return <CircleXIcon aria-hidden="true" className="text-chatcn-red" />
    case "running":
      return <Spinner className="text-chatcn-blue size-4" />
    case "passed":
      return <CircleCheckIcon aria-hidden="true" className="text-chatcn-green" />
    default:
      return <CircleDashedIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
  }
}

/** Mini check counts for the compact row: glyph plus number for each non-zero group. */
function CheckCounts({ summary }: { summary: ChecksSummary }) {
  const waiting = summary.running + summary.pending
  const items: Array<[string, number, React.ReactNode]> = [
    ["failing", summary.failed, <CircleXIcon key="f" className="text-chatcn-red" />],
    [
      "pending",
      waiting,
      summary.running ? (
        <Spinner key="r" className="text-chatcn-blue size-3.5" />
      ) : (
        <CircleDashedIcon key="p" className="text-chatcn-fg-subtle" />
      ),
    ],
    ["passing", summary.passed, <CircleCheckIcon key="ok" className="text-chatcn-green" />],
  ]
  const trouble = summary.failed > 0 || waiting > 0
  return (
    <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-2 tabular-nums [&_svg]:size-3.5">
      {items
        .filter(([, n]) => n > 0)
        .map(([word, n, glyph]) => (
          <span
            key={word}
            className={cn(
              "flex items-center gap-1",
              // In a narrow row only what needs you is counted; passing checks step aside.
              word === "passing" && trouble && "@max-[24rem]/pr:hidden",
            )}
          >
            <span aria-hidden="true" className="grid place-items-center">
              {glyph}
            </span>
            {n}
            <span className="sr-only"> {word}</span>
          </span>
        ))}
    </span>
  )
}

function DiffCounts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span dir="ltr" className="chatcn-text-12 inline-flex shrink-0 gap-1.5 font-mono tabular-nums">
      <span
        aria-hidden="true"
        className={additions > 0 ? "text-chatcn-diff-add-fg font-medium" : "text-chatcn-fg-subtle"}
      >
        +{additions.toLocaleString("en-US")}
      </span>
      <span
        aria-hidden="true"
        className={deletions > 0 ? "text-chatcn-diff-del-fg" : "text-chatcn-fg-subtle"}
      >
        -{deletions.toLocaleString("en-US")}
      </span>
      <span className="sr-only">
        {additions} added, {deletions} removed
      </span>
    </span>
  )
}

function AgentLabel() {
  return (
    <span className="rounded-chatcn-xs bg-chatcn-fill text-chatcn-fg-muted chatcn-text-12 px-1 leading-4">
      Agent
    </span>
  )
}

const rowBase = "flex min-h-10 w-full min-w-0 items-center gap-2.5 ps-3.5 pe-2.5 text-start"

const triggerClass = cn(
  rowBase,
  "group/pr-row outline-none select-none pointer-coarse:min-h-11",
  "ease-chatcn-standard hover:bg-chatcn-alpha-100 transition-colors duration-150",
  "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
)

const panelClass = cn(
  "h-(--collapsible-panel-height) overflow-hidden",
  "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
  "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
)

function RowChevron() {
  return (
    <ChevronDownIcon
      aria-hidden="true"
      className={cn(
        "text-chatcn-fg-subtle ease-chatcn-out size-4 shrink-0 transition-transform duration-200",
        "group-data-[panel-open]/pr-row:rotate-180 motion-reduce:transition-none",
      )}
    />
  )
}

/** One line of the merge box: glyph, label, then quiet detail. */
function RowText({ label, detail }: { label: React.ReactNode; detail?: React.ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 py-2.5">
      <span dir="auto" className="chatcn-text-13 font-medium">
        {label}
      </span>
      {detail ? (
        <span dir="auto" className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 text-pretty">
          {detail}
        </span>
      ) : null}
    </span>
  )
}

/** Row glyph. A new `state` swaps it with the 150 ms blur crossfade. */
function RowGlyph({ children, state }: { children: React.ReactNode; state?: string }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center [&_svg]:size-4">
      <span
        key={state}
        className={cn(
          "grid place-items-center",
          state !== undefined && "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
        )}
      >
        {children}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Checks
 * -----------------------------------------------------------------------------------------------*/

function ChecksList({ checks }: { checks: PullRequestCheck[] }) {
  return (
    <ul data-slot="pull-request-checks" className="flex flex-col pb-1.5">
      {checks.map((check, i) => (
        <li
          key={`${check.name}-${i}`}
          data-slot="pull-request-check"
          data-check-status={check.status}
          className="flex min-h-8 min-w-0 items-center gap-2.5 ps-3.5 pe-1.5 pointer-coarse:min-h-11"
        >
          <span className="grid size-4 shrink-0 place-items-center [&_svg]:size-3.5">
            <CheckGlyph status={check.status} />
          </span>
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="chatcn-text-13 text-chatcn-fg min-w-0 shrink-0 truncate">
              {check.name}
            </span>
            {check.required === false ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">Optional</span>
            ) : null}
            {check.description ? (
              <span
                className={cn(
                  "chatcn-text-12 min-w-0 truncate",
                  check.status === "failed" ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
                )}
              >
                {check.description}
              </span>
            ) : null}
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
            {check.durationMs !== undefined &&
            (check.status === "passed" || check.status === "failed")
              ? formatDuration(check.durationMs)
              : CHECK_WORD[check.status]}
          </span>
          <span className="sr-only">, {CHECK_WORD[check.status]}</span>
          {check.href ? (
            <Tooltip content="Details">
              <a
                href={check.href}
                target="_blank"
                rel="noreferrer"
                aria-label={`Details for ${check.name}`}
                className={cn(buttonVariants({ size: "icon-xs" }), "pointer-coarse:size-11")}
              >
                <ExternalLinkIcon />
              </a>
            </Tooltip>
          ) : (
            <span aria-hidden="true" className="size-6 shrink-0" />
          )}
        </li>
      ))}
    </ul>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Skeleton
 * -----------------------------------------------------------------------------------------------*/

function Bar({ className }: { className: string }) {
  return <span className={cn("bg-chatcn-fill rounded-chatcn-xs block", className)} />
}

function PullRequestSkeleton({ compact }: { compact?: boolean }) {
  if (compact)
    return (
      <span className="flex h-full w-full items-center gap-2.5">
        <Bar className="size-4 rounded-full" />
        <Bar className="h-2.5 w-2/5" />
        <span className="flex-1" />
        <Bar className="h-2.5 w-16" />
      </span>
    )
  return (
    <div role="status" aria-busy="true" aria-label="Loading pull request">
      <div className="flex gap-2.5 px-3.5 pt-3.5 pb-3">
        <Bar className="mt-0.5 size-4 rounded-full" />
        <div className="flex flex-1 flex-col gap-2.5 pt-1">
          <Bar className="h-3 w-3/5" />
          <Bar className="h-2.5 w-2/5" />
        </div>
      </div>
      <div className="border-chatcn-border flex flex-col border-t">
        {["w-1/3", "w-1/4", "w-2/5"].map((w) => (
          <div
            key={w}
            className="border-chatcn-border flex h-10 items-center gap-2.5 border-b px-3.5 last:border-b-0"
          >
            <Bar className="size-4 rounded-full" />
            <Bar className={cn("h-2.5", w)} />
          </div>
        ))}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * PullRequestCard
 * -----------------------------------------------------------------------------------------------*/

/**
 * A pull request an agent opened, with the merge box under it: status, branches, author, the
 * change totals with the five-cell bar, checks (failing first), review and whether it can merge.
 * Merge is only offered when the host would allow it; otherwise the card says why in words.
 */
function PullRequestCard({
  title,
  number,
  status,
  repo,
  branch,
  baseBranch = "main",
  author,
  meta,
  files,
  stats,
  checks = [],
  review,
  mergeable,
  blockedReason,
  canMerge,
  merging = false,
  mergeError,
  mergeLabel = "Merge",
  mergedBy,
  onMerge,
  onReadyForReview,
  onFileSelect,
  href,
  checksOpen: checksOpenProp,
  defaultChecksOpen,
  onChecksOpenChange,
  loading = false,
  variant = "card",
  actions,
  className,
  ...props
}: PullRequestCardProps) {
  const summary = React.useMemo(() => summarizeChecks(checks), [checks])
  const sorted = React.useMemo(() => sortChecks(checks), [checks])
  const totals = files ? diffStats(files) : stats
  const gate = mergeGate({
    status,
    baseBranch,
    mergeable,
    blockedReason,
    canMerge,
    checks: summary,
    review,
  })
  const reasonId = React.useId()

  // Uncontrolled checks list opens itself when a check fails, the moment you need to look.
  const [checksOpenState, setChecksOpenState] = React.useState(
    defaultChecksOpen ?? summary.failed > 0,
  )
  const checksOpen = checksOpenProp ?? checksOpenState
  const prevFailed = React.useRef(summary.failed)
  React.useEffect(() => {
    if (summary.failed > prevFailed.current && checksOpenProp === undefined)
      setChecksOpenState(true)
    prevFailed.current = summary.failed
  }, [summary.failed, checksOpenProp])
  const setChecksOpen = (next: boolean) => {
    if (checksOpenProp === undefined) setChecksOpenState(next)
    onChecksOpenChange?.(next)
  }

  const isCompact = variant === "compact"
  const surface =
    variant === "card"
      ? "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden forced-colors:outline-1 forced-colors:outline-solid"
      : variant === "compact"
        ? "rounded-chatcn-md bg-chatcn-card shadow-chatcn-xs forced-colors:outline-1 forced-colors:outline-solid"
        : undefined

  const announcement =
    status === "merged"
      ? `Pull request ${number} merged`
      : status === "closed"
        ? `Pull request ${number} closed`
        : mergeError
          ? `Merge of pull request ${number} failed`
          : ""

  /* ----------------------------------------------------------------------------- compact */
  if (isCompact) {
    const label = `${STATUS[status].label} pull request ${number}${repo ? ` in ${repo}` : ""}`
    const inner = loading ? (
      <PullRequestSkeleton compact />
    ) : (
      <>
        <PullRequestGlyph status={status} />
        <span className="sr-only">{label}: </span>
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="chatcn-text-13 min-w-0 truncate font-medium">{title}</span>
          <span
            aria-hidden="true"
            className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 font-mono tabular-nums @max-[24rem]/pr:hidden"
          >
            #{number}
          </span>
          {/* The repo is left out of the line: a list of rows names it once, above. */}
        </span>
        {checks.length > 0 && (status === "open" || status === "draft") ? (
          <CheckCounts summary={summary} />
        ) : null}
        {totals ? <DiffCounts additions={totals.additions} deletions={totals.deletions} /> : null}
      </>
    )
    return (
      <div
        data-slot="pull-request-card"
        data-variant="compact"
        data-pull-request-state={loading ? "loading" : status}
        aria-busy={loading || undefined}
        // A narrow row gives its room to the title: the number and passing count step aside.
        className={cn(
          "chatcn-text-14 text-chatcn-fg @container/pr relative min-w-0",
          surface,
          className,
        )}
        {...props}
      >
        {href && !loading ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className={cn(
              "rounded-chatcn-md flex h-10 min-w-0 items-center gap-2.5 ps-3 pe-3 outline-none pointer-coarse:h-11",
              "ease-chatcn-standard hover:bg-chatcn-alpha-100 transition-colors duration-150",
              "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
            )}
          >
            {inner}
          </a>
        ) : (
          <div className="flex h-10 min-w-0 items-center gap-2.5 ps-3 pe-3 pointer-coarse:h-11">
            {inner}
          </div>
        )}
      </div>
    )
  }

  /* ----------------------------------------------------------------------------- card */
  if (loading) {
    return (
      <div
        data-slot="pull-request-card"
        data-variant={variant}
        data-pull-request-state="loading"
        className={cn("chatcn-text-14 text-chatcn-fg", surface, className)}
        {...props}
      >
        <PullRequestSkeleton />
      </div>
    )
  }

  const open = status === "open"
  const phase = checksPhase(summary, checks.length)
  const checkLine = checksText(summary, checks.length)
  const showChecks = checks.length > 0 && status !== "closed"
  const reviewers = review?.reviewers ?? []

  const reviewRow =
    review && (open || status === "draft") ? (
      <div data-slot="pull-request-review" data-review-state={review.state} className={rowBase}>
        <RowGlyph state={review.state}>
          {review.state === "approved" ? (
            <CircleCheckIcon aria-hidden="true" className="text-chatcn-green" />
          ) : review.state === "changes-requested" ? (
            <CircleAlertIcon aria-hidden="true" className="text-chatcn-amber" />
          ) : review.state === "commented" ? (
            <MessageSquareIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
          ) : (
            <CircleDashedIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
          )}
        </RowGlyph>
        <RowText
          label={
            review.state === "approved"
              ? "Approved"
              : review.state === "changes-requested"
                ? "Changes requested"
                : review.state === "commented"
                  ? "Reviewed with comments"
                  : "Review required"
          }
          detail={
            reviewers.length
              ? review.state === "review-required"
                ? `Waiting on ${joinNames(reviewers)}`
                : `by ${joinNames(reviewers)}`
              : undefined
          }
        />
      </div>
    ) : null

  let mergeRow: React.ReactNode = null
  if (status === "merged") {
    mergeRow = (
      <div data-slot="pull-request-merge" className={rowBase}>
        <RowGlyph state="merged">
          <GitMergeIcon aria-hidden="true" className="text-chatcn-purple" />
        </RowGlyph>
        <RowText
          label={
            <>
              Merged into <span className="font-mono">{baseBranch}</span>
            </>
          }
          detail={mergedBy ? `by ${mergedBy}` : undefined}
        />
      </div>
    )
  } else if (status === "closed") {
    mergeRow = (
      <div data-slot="pull-request-merge" className={rowBase}>
        <RowGlyph state="closed">
          <CircleMinusIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
        </RowGlyph>
        <RowText label="Closed without merging" detail={mergedBy ? `by ${mergedBy}` : undefined} />
      </div>
    )
  } else if (merging) {
    mergeRow = (
      <div data-slot="pull-request-merge" className={rowBase}>
        <RowGlyph state="merging">
          <Spinner className="text-chatcn-blue size-4" />
        </RowGlyph>
        <span className="chatcn-text-13 py-2.5">
          <ShimmerText>
            Merging into <span className="font-mono">{baseBranch}</span>
          </ShimmerText>
        </span>
      </div>
    )
  } else if (mergeError) {
    mergeRow = (
      <div data-slot="pull-request-merge" className={rowBase}>
        <RowGlyph state="error">
          <CircleXIcon aria-hidden="true" className="text-chatcn-red" />
        </RowGlyph>
        <RowText label="Merge failed" detail={<span id={reasonId}>{mergeError}</span>} />
      </div>
    )
  } else if (open || status === "draft") {
    mergeRow = (
      <div data-slot="pull-request-merge" data-merge-gate={gate.tone} className={rowBase}>
        <RowGlyph state={gate.allowed ? "ready" : gate.tone}>
          {gate.allowed ? (
            <CircleCheckIcon aria-hidden="true" className="text-chatcn-green" />
          ) : gate.tone === "conflict" ? (
            <CircleXIcon aria-hidden="true" className="text-chatcn-red" />
          ) : (
            <CircleAlertIcon aria-hidden="true" className="text-chatcn-amber" />
          )}
        </RowGlyph>
        <RowText
          label={
            gate.allowed
              ? "Ready to merge"
              : gate.tone === "conflict"
                ? mergeable === "conflicts"
                  ? "Conflicts"
                  : "Checks failing"
                : "Merging blocked"
          }
          detail={
            gate.allowed ? (
              `No conflicts with ${baseBranch}`
            ) : (
              <span id={reasonId} data-slot="pull-request-merge-reason">
                {gate.reason}
              </span>
            )
          }
        />
      </div>
    )
  }

  const canShowMerge = open && onMerge !== undefined
  const hasFooter = Boolean(
    href || actions || canShowMerge || (status === "draft" && onReadyForReview),
  )

  return (
    <div
      data-slot="pull-request-card"
      data-variant={variant}
      data-pull-request-state={merging ? "merging" : status}
      className={cn("chatcn-text-14 text-chatcn-fg min-w-0", surface, className)}
      {...props}
    >
      {/* Header: glyph, title and number, then status, repo, author and branches. */}
      <div className="flex gap-2.5 ps-3.5 pe-2 pt-3 pb-3">
        <span className="flex h-5 items-center">
          <PullRequestGlyph status={status} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="chatcn-text-14 min-w-0 font-medium text-balance [overflow-wrap:anywhere]">
            {title}{" "}
            <span className="text-chatcn-fg-subtle font-mono font-normal tabular-nums">
              #{number}
            </span>
          </h3>
          <p className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <PullRequestStatusLabel status={status} />
            {repo ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-chatcn-fg-muted min-w-0 truncate">{repo}</span>
              </>
            ) : null}
            {author ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="flex min-w-0 items-center gap-1.5">
                  {author.avatar ? (
                    <span className="grid size-4 shrink-0 place-items-center overflow-hidden rounded-full [&_img]:size-full [&_svg]:size-3">
                      {author.avatar}
                    </span>
                  ) : null}
                  <span className="text-chatcn-fg-muted truncate">{author.name}</span>
                  {author.kind === "agent" ? <AgentLabel /> : null}
                </span>
              </>
            ) : null}
            {meta ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{meta}</span>
              </>
            ) : null}
          </p>
          {branch ? (
            <p className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5">
              <GitBranchIcon aria-hidden="true" className="shrink-0" />
              <span className="text-chatcn-fg-muted min-w-0 truncate font-mono">{branch}</span>
              <ArrowRightIcon aria-label="into" className="shrink-0 rtl:rotate-180" />
              <span className="text-chatcn-fg-muted shrink-0 font-mono">{baseBranch}</span>
            </p>
          ) : null}
        </div>
        {href ? (
          <CopyButton
            value={href}
            label="Copy pull request link"
            className="text-chatcn-fg-subtle -mt-1 pointer-coarse:size-11"
          />
        ) : null}
      </div>

      {/* Merge box: one row per fact, hairlines between, nothing nested in a card. */}
      <div className="border-chatcn-border divide-chatcn-border flex flex-col divide-y border-t">
        {totals ? (
          files && files.length > 0 ? (
            <Collapsible.Root render={<div />} data-slot="pull-request-files">
              <Collapsible.Trigger className={triggerClass}>
                <RowGlyph>
                  <FileCodeIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
                </RowGlyph>
                <RowText label={`${plural(totals.files, "file")} changed`} />
                <DiffCounts additions={totals.additions} deletions={totals.deletions} />
                <ChangeBar additions={totals.additions} deletions={totals.deletions} />
                <RowChevron />
              </Collapsible.Trigger>
              <Collapsible.Panel className={panelClass}>
                <ChangedFiles
                  files={files}
                  title={null}
                  defaultValue={null}
                  onValueChange={onFileSelect}
                  className="pt-0.5"
                />
              </Collapsible.Panel>
            </Collapsible.Root>
          ) : (
            <div data-slot="pull-request-files" className={rowBase}>
              <RowGlyph>
                <FileCodeIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
              </RowGlyph>
              <RowText label={`${plural(totals.files, "file")} changed`} />
              <DiffCounts additions={totals.additions} deletions={totals.deletions} />
              <ChangeBar additions={totals.additions} deletions={totals.deletions} />
              <span aria-hidden="true" className="size-4 shrink-0" />
            </div>
          )
        ) : null}

        {showChecks ? (
          <Collapsible.Root
            open={checksOpen}
            onOpenChange={setChecksOpen}
            render={<div />}
            data-slot="pull-request-checks-summary"
          >
            <Collapsible.Trigger className={triggerClass}>
              <RowGlyph state={phase}>{summaryGlyph(phase)}</RowGlyph>
              <RowText label={checkLine.label} detail={checkLine.detail} />
              <RowChevron />
            </Collapsible.Trigger>
            <Collapsible.Panel className={panelClass}>
              <ChecksList checks={sorted} />
            </Collapsible.Panel>
          </Collapsible.Root>
        ) : null}

        {reviewRow}
        {mergeRow}
      </div>

      {hasFooter ? (
        <div className="border-chatcn-border flex items-center gap-1.5 border-t px-2 py-1.5">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ size: "sm" }), "pointer-coarse:h-11")}
            >
              <ExternalLinkIcon />
              Open pull request
            </a>
          ) : null}
          {actions}
          <span className="flex-1" />
          {status === "draft" && onReadyForReview ? (
            <Button
              size="sm"
              variant="outline"
              className="pointer-coarse:h-11"
              onClick={onReadyForReview}
            >
              Ready for review
            </Button>
          ) : null}
          {canShowMerge ? (
            mergeError && !merging ? (
              <Button size="sm" variant="solid" className="pointer-coarse:h-11" onClick={onMerge}>
                <RotateCcwIcon />
                Retry merge
              </Button>
            ) : (
              <Button
                size="sm"
                variant={gate.allowed ? "solid" : "outline"}
                className="pointer-coarse:h-11"
                disabled={!gate.allowed || merging}
                aria-describedby={!gate.allowed && gate.reason ? reasonId : undefined}
                aria-busy={merging || undefined}
                onClick={onMerge}
              >
                {merging ? <Spinner /> : <GitMergeIcon />}
                {merging ? "Merging" : mergeLabel}
              </Button>
            )
          ) : null}
        </div>
      ) : null}

      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

export type {
  PullRequestAuthor,
  PullRequestCardProps,
  PullRequestCheck,
  PullRequestCheckStatus,
  PullRequestMergeable,
  PullRequestReview,
  PullRequestReviewState,
  PullRequestStatus,
}
export { mergeGate, PullRequestCard, sortChecks, summarizeChecks }
