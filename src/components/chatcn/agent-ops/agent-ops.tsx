"use client"

import * as React from "react"
import {
  AgentNotification,
  type AgentNotificationKind,
  AgentNotifications,
  dismissAgentNotification,
  notifyAgent,
} from "@/components/ui/chatcn/agent-notification"
import {
  ApprovalInbox,
  type ApprovalInboxScope,
  type PendingApproval,
} from "@/components/ui/chatcn/approval-inbox"
import {
  type BackgroundRunData,
  type BackgroundRunStatus,
  RunProgress,
} from "@/components/ui/chatcn/background-run"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { Conversation, ConversationContent } from "@/components/ui/chatcn/conversation"
import { Markdown } from "@/components/ui/chatcn/markdown"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/chatcn/popover"
import { Reasoning, reasoningPropsFromPart } from "@/components/ui/chatcn/reasoning"
import { ResizableGroup, ResizableHandle, ResizablePanel } from "@/components/ui/chatcn/resizable"
import { RunInbox } from "@/components/ui/chatcn/run-inbox"
import { RunStatus, type RunStatusValue } from "@/components/ui/chatcn/run-status"
import { ScrollToBottom } from "@/components/ui/chatcn/scroll-to-bottom"
import { toolBashRenderers } from "@/components/ui/chatcn/tool-bash"
import { renderToolPart, type ToolRendererMap } from "@/components/ui/chatcn/tool-fallback"
import { toolFileEditRenderers } from "@/components/ui/chatcn/tool-file-edit"
import { toolFileReadRenderers } from "@/components/ui/chatcn/tool-file-read"
import { toolFileWriteRenderers } from "@/components/ui/chatcn/tool-file-write"
import { toolSearchCodeRenderers } from "@/components/ui/chatcn/tool-search-code"
import { toolWebFetchRenderers } from "@/components/ui/chatcn/tool-web-fetch"
import { toolWebSearchRenderers } from "@/components/ui/chatcn/tool-web-search"
import { Trace, TraceItem } from "@/components/ui/chatcn/trace"
import {
  ArrowLeftIcon,
  BellIcon,
  GitPullRequestIcon,
  InboxIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import {
  type ChatcnApprovalScope,
  type ChatcnPart,
  type ChatcnReasoningPart,
  type ChatcnTextPart,
  type ChatcnToolPart,
  getToolName,
  isToolPart,
} from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** One background run. Everything `BackgroundRunRow` shows, plus what the detail pane needs. */
interface AgentOpsRun extends BackgroundRunData {
  /** The task as the person wrote it. Shown at the top of the run. */
  prompt?: React.ReactNode
  /**
   * What the agent did so far, in the chatcn message contract: reasoning, tool calls and text.
   * Tool parts in `approval-requested` also feed the approvals inbox.
   */
  parts?: ChatcnPart[]
  /** Where the result lives once done, for example the pull request. */
  link?: { label: string; href: string }
}

interface AgentOpsNotification {
  id: string
  kind: AgentNotificationKind
  title: string
  description?: string
  /** The run it is about. Adds Open run. */
  runId?: string
  /** Epoch ms. Drives the unread count on the bell. */
  createdAt?: number
}

type AgentOpsLayout = "narrow" | "medium" | "wide"

interface AgentOpsProps extends Omit<React.ComponentProps<"div">, "title"> {
  runs: AgentOpsRun[]
  /** Controlled selection. `null` means none. */
  selectedRunId?: string | null
  defaultSelectedRunId?: string
  onSelectedRunChange?: (runId: string | null) => void
  /** A run was opened from the list. Mark it read in your store. */
  onOpenRun?: (runId: string) => void
  onMarkAllRead?: () => void
  /** Approve a tool call, from the inbox or from the trace. */
  onApprove?: (
    approvalId: string,
    options: { scope: ChatcnApprovalScope; runId: string },
  ) => void | Promise<void>
  onDeny?: (approvalId: string, reason: string | undefined, options: { runId: string }) => void
  onCancelRun?: (runId: string) => void
  onRetryRun?: (runId: string) => void
  /** Newest last. Shown in the activity feed and toasted when the feed is out of view. */
  notifications?: AgentOpsNotification[]
  /** Toast notifications that arrive after mount while the activity column is hidden. Default true. */
  toasts?: boolean
  /** Header title. Default "Agents". */
  title?: React.ReactNode
  /** Extra controls at the end of the header, before the bell. */
  headerActions?: React.ReactNode
  /** Tool name to renderer for the trace. Defaults to the chatcn coding and web renderers. */
  toolRenderers?: ToolRendererMap
  /** Skeleton rows in the run list. */
  loading?: boolean
  /** Fill the viewport. Otherwise the block fills its parent: give the parent a height. */
  fullHeight?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

const defaultToolRenderers: ToolRendererMap = {
  ...toolSearchCodeRenderers,
  ...toolFileReadRenderers,
  ...toolFileEditRenderers,
  ...toolFileWriteRenderers,
  ...toolBashRenderers,
  ...toolWebSearchRenderers,
  ...toolWebFetchRenderers,
}

const RUN_STATUS: Record<BackgroundRunStatus, { value: RunStatusValue; label?: string }> = {
  queued: { value: "idle", label: "Queued" },
  running: { value: "running" },
  "needs-input": { value: "waiting", label: "Needs input" },
  done: { value: "done" },
  failed: { value: "failed" },
  cancelled: { value: "stopped", label: "Cancelled" },
}

/** Container widths where the layout changes, in px. Matches `@3xl` and `@6xl`. */
const MEDIUM = 768
const WIDE = 1152

/**
 * Layout from the block's own width, not the viewport, so it works in a docs column, a split
 * pane and a full page alike. Measured before paint, so there is no flash of the wrong layout.
 */
function useLayoutMode(ref: React.RefObject<HTMLElement | null>): AgentOpsLayout {
  const [mode, setMode] = React.useState<AgentOpsLayout>("wide")
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const w = el.getBoundingClientRect().width
      setMode(w >= WIDE ? "wide" : w >= MEDIUM ? "medium" : "narrow")
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return mode
}

const textOf = (node: React.ReactNode, fallback: string) =>
  typeof node === "string" || typeof node === "number" ? String(node) : fallback

function pick(value: unknown, ...keys: string[]) {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  for (const key of keys) if (typeof record[key] === "string") return record[key] as string
  return undefined
}

/** "Run" + command, "Edit" + path: the verb phrase an approval row leads with. */
function describeTool(part: ChatcnToolPart): { title: string; detail?: string } {
  const name = getToolName(part)
  const n = name.toLowerCase()
  const input = part.input
  if (/bash|shell|command|terminal|exec/.test(n))
    return { title: "Run", detail: pick(input, "command", "cmd") }
  if (/delete|remove/.test(n)) return { title: "Delete", detail: pick(input, "path", "file") }
  if (/edit|patch|replace/.test(n)) return { title: "Edit", detail: pick(input, "path", "file") }
  if (/write|create/.test(n)) return { title: "Write", detail: pick(input, "path", "file") }
  if (/fetch|browse|navigate/.test(n)) return { title: "Open", detail: pick(input, "url") }
  const words = name.replace(/^mcp__[^_]+__/, "").replace(/[_-]+/g, " ")
  return { title: part.title ?? words.charAt(0).toUpperCase() + words.slice(1) }
}

/** Every tool call waiting on a person, across runs, for the approvals inbox. */
function pendingApprovals(runs: AgentOpsRun[]): PendingApproval[] {
  const out: PendingApproval[] = []
  for (const run of runs) {
    for (const part of run.parts ?? []) {
      if (!isToolPart(part) || part.state !== "approval-requested" || !part.approval) continue
      const { title, detail } = describeTool(part)
      out.push({
        id: part.approval.id,
        runId: run.id,
        runTitle: textOf(run.title, "Run"),
        tool: getToolName(part),
        title,
        detail,
        reason: part.approval.requestReason,
        input: part.input,
      })
    }
  }
  return out
}

/** The run with the line it needs: a waiting run without a `request` asks for its approval. */
function withRequest(run: AgentOpsRun, approvals: PendingApproval[]): AgentOpsRun {
  if (run.status !== "needs-input" || run.request) return run
  const first = approvals.find((a) => a.runId === run.id)
  if (!first) return run
  return { ...run, request: `Approve ${first.title}${first.detail ? ` ${first.detail}` : ""}` }
}

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 45) return "now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m}${NBSP}m ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h}${NBSP}h ago` : `${Math.round(h / 24)}${NBSP}d ago`
}

/* -------------------------------------------------------------------------------------------------
 * Run detail: header, prompt and trace
 * -----------------------------------------------------------------------------------------------*/

type Chunk =
  | { kind: "trace"; key: string; parts: (ChatcnToolPart | ChatcnReasoningPart)[] }
  | { kind: "text"; key: string; part: ChatcnTextPart }

/** Tool calls and reasoning sit on one rail until the agent writes prose, which breaks it. */
function chunk(parts: ChatcnPart[]): Chunk[] {
  const out: Chunk[] = []
  parts.forEach((part, i) => {
    if (part.type === "text") {
      if ((part as ChatcnTextPart).text)
        out.push({ kind: "text", key: `t${i}`, part: part as ChatcnTextPart })
      return
    }
    if (part.type !== "reasoning" && !isToolPart(part)) return
    const last = out.at(-1)
    const item = part as ChatcnToolPart | ChatcnReasoningPart
    if (last?.kind === "trace") last.parts.push(item)
    else out.push({ kind: "trace", key: `r${i}`, parts: [item] })
  })
  return out
}

interface RunDetailProps {
  run: AgentOpsRun
  renderers: ToolRendererMap
  onBack?: () => void
  onApprove?: AgentOpsProps["onApprove"]
  onDeny?: AgentOpsProps["onDeny"]
  onCancel?: () => void
  onRetry?: () => void
}

function RunDetail({
  run,
  renderers,
  onBack,
  onApprove,
  onDeny,
  onCancel,
  onRetry,
}: RunDetailProps) {
  const status = RUN_STATUS[run.status]
  const active = run.status === "running" || run.status === "needs-input"
  const progress =
    run.progress ??
    (run.steps && run.steps.total > 0 ? run.steps.done / run.steps.total : undefined)
  const chunks = chunk(run.parts ?? [])
  const live = run.status === "running"
  const lastText = [...(run.parts ?? [])].reverse().find((p) => p.type === "text") as
    | ChatcnTextPart
    | undefined
  const headingId = React.useId()

  return (
    <section
      aria-labelledby={headingId}
      data-slot="agent-ops-run"
      data-run-status={run.status}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="border-chatcn-border relative flex shrink-0 items-start gap-3 border-b px-4 py-3.5 @3xl/agent-ops:px-6 @3xl/agent-ops:py-4">
        {onBack ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="All runs"
            onClick={onBack}
            className="-ms-1.5 mt-px shrink-0 pointer-coarse:-my-2 pointer-coarse:size-11 [&_svg]:rtl:-scale-x-100"
          >
            <ArrowLeftIcon />
          </Button>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2
            id={headingId}
            className="chatcn-text-16 text-chatcn-fg min-w-0 font-medium tracking-[-0.005em]"
          >
            <span className="block truncate">{run.title}</span>
          </h2>
          <div className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <RunStatus
              status={status.value}
              label={status.label}
              startedAt={run.startedAt}
              durationMs={run.durationMs}
              showElapsed={run.status !== "queued"}
              variant="plain"
            />
            {run.steps && run.status !== "queued" ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {active
                    ? `Step ${Math.min(run.steps.done + 1, run.steps.total)} of ${run.steps.total}`
                    : `${run.steps.done} of ${run.steps.total} steps`}
                </span>
              </>
            ) : null}
            {run.context ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 truncate font-mono">{run.context}</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {active && onCancel ? (
            <Button size="sm" onClick={onCancel} className="pointer-coarse:h-11">
              Cancel
            </Button>
          ) : null}
          {run.status === "failed" && onRetry ? (
            <Button size="sm" onClick={onRetry} className="pointer-coarse:h-11">
              <RotateCcwIcon />
              Retry
            </Button>
          ) : null}
          {run.link && run.status === "done" ? (
            <a
              href={run.link.href}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ size: "sm", variant: "outline" }),
                "pointer-coarse:h-11",
              )}
            >
              <GitPullRequestIcon />
              {run.link.label}
            </a>
          ) : null}
        </div>
        {active ? (
          <RunProgress
            value={progress}
            label={`${textOf(run.title, "Run")} progress`}
            className="absolute inset-x-0 -bottom-px"
          />
        ) : null}
      </div>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent
          label={`${textOf(run.title, "Run")} trace`}
          className="mx-auto flex w-full max-w-[46rem] flex-col gap-6 px-4 pt-6 pb-10 @3xl/agent-ops:px-8"
          viewportClassName="[mask-image:linear-gradient(to_bottom,transparent,black_16px)]"
        >
          {run.prompt ? (
            <p className="bg-chatcn-fill chatcn-text-15 text-chatcn-fg rounded-chatcn-lg ms-auto max-w-[85%] px-3.5 py-2 text-pretty">
              {run.prompt}
            </p>
          ) : null}

          {chunks.map((c) =>
            c.kind === "text" ? (
              <div key={c.key} className="chatcn-text-15 text-chatcn-fg">
                <Markdown streaming={live && c.part === lastText && c.part.state === "streaming"}>
                  {c.part.text}
                </Markdown>
              </div>
            ) : (
              <Trace key={c.key} className="-mx-2">
                {c.parts.map((part, i) =>
                  part.type === "reasoning" ? (
                    <TraceItem key={`reasoning-${i}`}>
                      <Reasoning
                        {...reasoningPropsFromPart(part as ChatcnReasoningPart)}
                        state={
                          (part as ChatcnReasoningPart).state === "streaming" ? "streaming" : "done"
                        }
                      />
                    </TraceItem>
                  ) : (
                    <TraceItem key={(part as ChatcnToolPart).toolCallId}>
                      {renderToolPart(part as ChatcnToolPart, renderers, {
                        variant: "inline",
                        stopped: run.status === "cancelled",
                        onApprove: onApprove
                          ? (id, scope) => void onApprove(id, { scope, runId: run.id })
                          : undefined,
                        onDeny: onDeny
                          ? (id, reason) => onDeny(id, reason, { runId: run.id })
                          : undefined,
                      })}
                    </TraceItem>
                  ),
                )}
              </Trace>
            ),
          )}

          {chunks.length === 0 ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle">
              {run.status === "queued"
                ? run.queuePosition
                  ? `Starts after ${run.queuePosition} ${run.queuePosition === 1 ? "run" : "runs"}. Steps show here as soon as it does.`
                  : "Waiting for a machine. Steps show here as soon as it starts."
                : "Starting the sandbox…"}
            </p>
          ) : null}

          {run.status === "failed" && run.error ? (
            <p
              role="alert"
              className="chatcn-text-14 text-chatcn-fg border-chatcn-red/40 border-s-2 ps-3 text-pretty"
            >
              {run.error}
            </p>
          ) : null}
        </ConversationContent>
        <ScrollToBottom />
      </Conversation>
    </section>
  )
}

function NoRunSelected() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 text-center">
      <InboxIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-2 size-5" />
      <p className="chatcn-text-14 text-chatcn-fg font-medium">Pick a run</p>
      <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-64 text-pretty">
        Its steps, tool calls and approvals show here, live while it runs.
      </p>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Activity feed
 * -----------------------------------------------------------------------------------------------*/

function ActivityFeed({
  notifications,
  runs,
  now,
  onOpenRun,
  className,
}: {
  notifications: AgentOpsNotification[]
  runs: AgentOpsRun[]
  now: number
  onOpenRun: (runId: string) => void
  className?: string
}) {
  const newest = [...notifications].reverse()
  if (newest.length === 0) {
    return (
      <p className={cn("chatcn-text-13 text-chatcn-fg-subtle px-2 py-6 text-center", className)}>
        Runs report here when they finish, fail or need you.
      </p>
    )
  }
  return (
    <ol aria-label="Activity" className={cn("flex flex-col gap-px", className)}>
      {newest.map((n) => {
        const run = n.runId ? runs.find((r) => r.id === n.runId) : undefined
        return (
          <li
            key={n.id}
            className="group/activity ease-chatcn-out relative transition-[opacity,translate] duration-280 starting:-translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0"
          >
            {run ? (
              // The whole row opens the run: one quiet target instead of a column of buttons.
              <button
                type="button"
                aria-label={`Open run: ${textOf(run.title, n.title)}`}
                onClick={() => onOpenRun(run.id)}
                className="chatcn-focus rounded-chatcn-md hover:bg-chatcn-fill-hover absolute inset-0 transition-colors duration-150"
              />
            ) : null}
            <AgentNotification
              kind={n.kind}
              title={n.title}
              description={n.description}
              run={[run ? textOf(run.title, "") : null, n.createdAt ? ago(now - n.createdAt) : null]
                .filter(Boolean)
                .join(" · ")}
              className="rounded-chatcn-md pointer-events-none bg-transparent px-2 py-2.5 pe-2 shadow-none"
            />
          </li>
        )
      })}
    </ol>
  )
}

/** Re-renders every 30 s so "2 m ago" stays true. */
function useNow(fallback: number) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  // Until then times read relative to the newest item, which the first client frame corrects.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now ?? fallback
}

/* -------------------------------------------------------------------------------------------------
 * AgentOps
 * -----------------------------------------------------------------------------------------------*/

/**
 * Mission control for background agents: every run in one list, every approval in one inbox,
 * the selected run's live trace, and an activity feed that toasts when it is out of view.
 * Approve from the inbox or from the trace; the run picks up where it stopped.
 *
 *   <AgentOps runs={runs} notifications={events} onApprove={approve} onDeny={deny} />
 */
function AgentOps({
  runs,
  selectedRunId: selectedProp,
  defaultSelectedRunId,
  onSelectedRunChange,
  onOpenRun,
  onMarkAllRead,
  onApprove,
  onDeny,
  onCancelRun,
  onRetryRun,
  notifications = [],
  toasts = true,
  title = "Agents",
  headerActions,
  toolRenderers = defaultToolRenderers,
  loading = false,
  fullHeight = false,
  className,
  ...props
}: AgentOpsProps) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const activityId = React.useId()
  const layout = useLayoutMode(rootRef)
  const now = useNow(Math.max(0, ...notifications.map((n) => n.createdAt ?? 0)))

  const approvals = React.useMemo(() => pendingApprovals(runs), [runs])
  const shownRuns = React.useMemo(
    () => runs.map((run) => withRequest(run, approvals)),
    [runs, approvals],
  )

  // Selection: controlled or not. On wide layouts something is always selected; on phones the
  // list comes first and a pick pushes the run.
  const [selectedState, setSelectedState] = React.useState<string | null>(
    defaultSelectedRunId ?? null,
  )
  const selectedId = selectedProp !== undefined ? selectedProp : selectedState
  const [pushed, setPushed] = React.useState(false)
  const select = (id: string | null) => {
    if (selectedProp === undefined) setSelectedState(id)
    onSelectedRunChange?.(id)
  }
  const fallbackId =
    shownRuns.find((r) => r.status === "needs-input")?.id ?? shownRuns[0]?.id ?? null
  const effectiveId =
    selectedId && shownRuns.some((r) => r.id === selectedId) ? selectedId : fallbackId
  const selected = shownRuns.find((r) => r.id === effectiveId)

  const openRun = (id: string) => {
    select(id)
    setPushed(true)
    onOpenRun?.(id)
  }

  const runOf = (approvalId: string) => approvals.find((a) => a.id === approvalId)?.runId ?? ""
  const approveMany = (ids: string[], scope: ApprovalInboxScope) => {
    for (const id of ids) void onApprove?.(id, { scope, runId: runOf(id) })
  }
  const denyMany = (ids: string[], reason?: string) => {
    for (const id of ids) onDeny?.(id, reason, { runId: runOf(id) })
  }

  const counts = {
    running: runs.filter((r) => r.status === "running").length,
    waiting: runs.filter((r) => r.status === "needs-input").length,
  }

  // Unread activity for the bell: anything newer than the last time the feed was opened.
  // Stamped after mount, never during render (Next.js prerender): nothing is unread at first.
  const [seenAt, setSeenAt] = React.useState<number | null>(null)
  React.useEffect(() => setSeenAt((t) => t ?? Date.now()), [])
  const unread =
    seenAt === null ? 0 : notifications.filter((n) => (n.createdAt ?? 0) > seenAt).length
  const feedVisible = layout === "wide"

  // Toast notifications that arrive after mount, while the activity column is out of view.
  const visibleRunRef = React.useRef<string | null>(null)
  visibleRunRef.current = layout !== "narrow" || pushed ? (effectiveId ?? null) : null

  const seen = React.useRef<Set<string> | null>(null)
  const toasted = React.useRef<{ id: string; runId?: string; waiting: boolean }[]>([])
  const openRunRef = React.useRef(openRun)
  openRunRef.current = openRun
  const runsRef = React.useRef(runs)
  runsRef.current = runs
  React.useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(notifications.map((n) => n.id))
      return
    }
    for (const n of notifications) {
      if (seen.current.has(n.id)) continue
      seen.current.add(n.id)
      if (!toasts || feedVisible) continue
      // The run is on screen already: its own trace says the same thing.
      if (n.runId && n.runId === visibleRunRef.current) continue
      const id = `agent-ops-${n.id}`
      const run = n.runId ? runsRef.current.find((r) => r.id === n.runId) : undefined
      toasted.current.push({ id, runId: n.runId, waiting: n.kind === "needs-input" })
      notifyAgent({
        id,
        kind: n.kind,
        title: n.title,
        description: n.description,
        run: run ? textOf(run.title, "") : undefined,
        action: run
          ? {
              label: "Open run",
              onClick: () => {
                openRunRef.current(run.id)
                dismissAgentNotification(id)
              },
            }
          : undefined,
      })
    }
  }, [notifications, toasts, feedVisible])
  // A request toast stays until handled: once its run stops waiting, it has been handled.
  React.useEffect(() => {
    for (const t of toasted.current) {
      if (!t.waiting) continue
      const run = runs.find((r) => r.id === t.runId)
      if (run && run.status !== "needs-input") {
        t.waiting = false
        dismissAgentNotification(t.id)
      }
    }
  }, [runs])
  React.useEffect(
    () => () => {
      for (const t of toasted.current) dismissAgentNotification(t.id)
    },
    [],
  )

  // Escape steps back from a pushed run on phones.
  const showDetailOnly = layout === "narrow" && pushed && selected
  React.useEffect(() => {
    if (!showDetailOnly) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return
      const target = event.target as HTMLElement | null
      if (target?.closest("input,textarea,[role=dialog]")) return
      setPushed(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [showDetailOnly])

  const runList = (
    <RunInbox
      runs={shownRuns}
      selectedId={layout === "narrow" ? undefined : (effectiveId ?? undefined)}
      onOpen={(run) => openRun(run.id)}
      onMarkAllRead={onMarkAllRead}
      loading={loading}
    />
  )

  const approvalsInbox = (
    <ApprovalInbox
      approvals={approvals}
      onApprove={approveMany}
      onDeny={denyMany}
      title="Needs you"
      showShortcuts={false}
      // In a slim column the run and tool filters crowd the heading out, so they step aside.
      className="shrink-0 @max-[22.5rem]/agent-ops-list:[&>header>div:has([aria-haspopup])]:hidden"
    />
  )

  const detail = selected ? (
    <RunDetail
      key={selected.id}
      run={selected}
      renderers={toolRenderers}
      onBack={layout === "narrow" ? () => setPushed(false) : undefined}
      onApprove={onApprove}
      onDeny={onDeny}
      onCancel={onCancelRun ? () => onCancelRun(selected.id) : undefined}
      onRetry={onRetryRun ? () => onRetryRun(selected.id) : undefined}
    />
  ) : (
    <NoRunSelected />
  )

  const scroller =
    "@container/agent-ops-list min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] chatcn-scroll"

  return (
    <div
      ref={rootRef}
      data-slot="agent-ops"
      data-layout={layout}
      className={cn(
        "bg-chatcn-bg text-chatcn-fg @container/agent-ops relative flex min-h-0 w-full min-w-0 flex-col overflow-hidden",
        fullHeight ? "h-dvh" : "h-full",
        className,
      )}
      {...props}
    >
      <header
        data-slot="agent-ops-header"
        className="border-chatcn-border flex h-12 shrink-0 items-center gap-3 border-b ps-4 pe-2 @3xl/agent-ops:ps-5 @3xl/agent-ops:pe-3"
      >
        <h1 className="chatcn-text-14 text-chatcn-fg shrink-0 font-medium">{title}</h1>
        <p className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate tabular-nums">
          <span aria-live="polite">
            {counts.running} running
            {counts.waiting > 0 ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="text-chatcn-fg font-medium">
                  {counts.waiting} {counts.waiting === 1 ? "needs" : "need"} you
                </span>
              </>
            ) : null}
          </span>
        </p>
        <div className="ms-auto flex shrink-0 items-center gap-1">
          {headerActions}
          {feedVisible ? null : (
            <Popover
              onOpenChange={(open) => {
                if (open) setSeenAt(Date.now())
              }}
            >
              <PopoverTrigger
                render={
                  <Button
                    size="icon-md"
                    variant="ghost"
                    aria-label={unread > 0 ? `Activity, ${unread} new` : "Activity"}
                    className="text-chatcn-fg-muted hover:text-chatcn-fg relative pointer-coarse:size-11"
                  />
                }
              >
                <BellIcon />
                {unread > 0 ? (
                  <span
                    aria-hidden="true"
                    className="bg-chatcn-fg text-chatcn-bg chatcn-text-12 absolute end-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 leading-none font-medium tabular-nums"
                  >
                    {unread}
                  </span>
                ) : null}
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="flex max-h-[26rem] w-[min(22rem,calc(100vw-2rem))] flex-col p-1.5"
              >
                <PopoverTitle className="px-2 pt-1.5 pb-1">Activity</PopoverTitle>
                <ActivityFeed
                  notifications={notifications}
                  runs={runs}
                  now={now}
                  onOpenRun={openRun}
                />
              </PopoverContent>
            </Popover>
          )}
        </div>
      </header>

      {layout === "narrow" ? (
        showDetailOnly ? (
          <div
            key="detail"
            className="ease-chatcn-out flex min-h-0 flex-1 flex-col transition-[opacity,translate] duration-280 starting:translate-x-4 starting:opacity-0 motion-reduce:starting:translate-x-0 rtl:starting:-translate-x-4"
          >
            {detail}
          </div>
        ) : (
          <div key="list" className={cn(scroller, "flex flex-col gap-5 p-3 pb-6")}>
            {approvals.length > 0 ? approvalsInbox : null}
            {runList}
          </div>
        )
      ) : (
        <ResizableGroup key={layout} direction="horizontal" className="min-h-0 flex-1">
          <ResizablePanel
            id="agent-ops-runs"
            defaultSize={layout === "wide" ? 26 : 40}
            minSize="280px"
            maxSize={layout === "wide" ? 34 : 50}
            className="bg-chatcn-bg-subtle flex flex-col"
          >
            <div className={cn(scroller, "flex flex-col gap-5 p-3 pb-6")}>
              {layout === "medium" && approvals.length > 0 ? approvalsInbox : null}
              {runList}
            </div>
          </ResizablePanel>
          <ResizableHandle aria-label="Resize run list" />
          <ResizablePanel
            id="agent-ops-detail"
            defaultSize={layout === "wide" ? 45 : 60}
            minSize="360px"
            className="flex flex-col"
          >
            {detail}
          </ResizablePanel>
          {layout === "wide" ? (
            <>
              <ResizableHandle aria-label="Resize activity" />
              <ResizablePanel
                id="agent-ops-side"
                defaultSize={29}
                minSize="300px"
                maxSize={34}
                className="bg-chatcn-bg-subtle flex flex-col"
              >
                <div className={cn(scroller, "flex flex-col gap-6 p-3 pb-6")}>
                  {approvalsInbox}
                  <section aria-labelledby={activityId} className="flex flex-col gap-1">
                    <h2
                      id={activityId}
                      className="chatcn-text-14 text-chatcn-fg flex items-baseline gap-1.5 px-2 font-medium"
                    >
                      Activity
                      {notifications.length > 0 ? (
                        <span className="chatcn-text-12 text-chatcn-fg-subtle font-normal tabular-nums">
                          {notifications.length}
                        </span>
                      ) : null}
                    </h2>
                    <ActivityFeed
                      notifications={notifications}
                      runs={runs}
                      now={now}
                      onOpenRun={openRun}
                    />
                  </section>
                </div>
              </ResizablePanel>
            </>
          ) : null}
        </ResizableGroup>
      )}

      {toasts && !feedVisible ? (
        <AgentNotifications position="bottom-right" offset={16} className="absolute" />
      ) : null}
    </div>
  )
}

export type { AgentOpsLayout, AgentOpsNotification, AgentOpsProps, AgentOpsRun }
export { AgentOps, pendingApprovals }
