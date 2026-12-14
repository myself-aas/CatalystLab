"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface ThreadSummaryPoint {
  id?: string
  text: React.ReactNode
  /** The message this point comes from. Shows a Jump to link. */
  messageId?: string
}

interface ThreadSummaryFile {
  path: string
  status?: "added" | "modified" | "deleted" | "renamed"
  messageId?: string
}

type ThreadSummaryStatus = "loading" | "streaming" | "done" | "error"

interface ThreadSummaryProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** Heading. Default "Catch up". */
  title?: React.ReactNode
  /** Quiet detail after the title, such as "86 messages since yesterday". */
  meta?: React.ReactNode
  /** What happened, most important first. The first `collapsedCount` show while collapsed. */
  summary?: ThreadSummaryPoint[]
  decisions?: ThreadSummaryPoint[]
  questions?: ThreadSummaryPoint[]
  files?: ThreadSummaryFile[]
  /** Called with a point's `messageId` from its Jump to link. */
  onJump?: (messageId: string) => void
  /**
   * `loading` before the first words arrive, `streaming` while the summary is written, `done`,
   * or `error`. Default `done`.
   */
  status?: ThreadSummaryStatus
  /** What is being read while loading, for example "Reading 86 messages". */
  loadingText?: React.ReactNode
  errorText?: React.ReactNode
  onRetry?: () => void
  /** Shows the regenerate button. */
  onRegenerate?: () => void
  /** Messages since this summary was written. Shows a note with Update. */
  newMessages?: number
  /** Shows a close button. */
  onDismiss?: () => void
  /** Shown when there is nothing to summarize. */
  emptyText?: React.ReactNode
  /** Summary points shown while collapsed. Default 3. */
  collapsedCount?: number
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/* -------------------------------------------------------------------------------------------------
 * Pieces
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function plural(n: number, one: string, many: string) {
  return `${n}${NBSP}${n === 1 ? one : many}`
}

function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

function JumpLink({
  messageId,
  context,
  onJump,
}: {
  messageId?: string
  context: string
  onJump?: (id: string) => void
}) {
  if (!messageId || !onJump) return null
  return (
    <button
      type="button"
      onClick={() => onJump(messageId)}
      aria-label={context ? `Jump to: ${context}` : "Jump to message"}
      className={cn(
        "chatcn-focus chatcn-text-12 text-chatcn-fg-subtle hover:text-chatcn-fg rounded-chatcn-xs relative ms-auto h-5 shrink-0 ps-2 font-medium whitespace-nowrap",
        "transition-colors duration-150",
        // Revealed instantly on row hover or focus, always visible on touch.
        "opacity-0 group-hover/point:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        "pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']",
      )}
    >
      Jump to
    </button>
  )
}

function PointRow({
  point,
  marker,
  onJump,
  caret,
}: {
  point: ThreadSummaryPoint
  marker: React.ReactNode
  onJump?: (id: string) => void
  caret?: boolean
}) {
  return (
    <li data-slot="thread-summary-point" className="group/point flex min-w-0 items-start gap-2.5">
      <span aria-hidden="true" className="flex h-5 w-3.5 shrink-0 items-center justify-center">
        {marker}
      </span>
      <span className="chatcn-text-14 text-chatcn-fg min-w-0 flex-1 text-pretty">
        {point.text}
        {caret ? <StreamingCaret activity={textOf(point.text)} className="ms-0.5" /> : null}
      </span>
      <JumpLink messageId={point.messageId} context={textOf(point.text)} onJump={onJump} />
    </li>
  )
}

const dot = <span className="bg-chatcn-fg-subtle size-1 rounded-full" />

function Section({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: React.ReactNode
}) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-1.5">
      <h4
        id={id}
        className="chatcn-text-12 text-chatcn-fg-muted flex items-center gap-1.5 font-medium"
      >
        {title}
        <span className="text-chatcn-fg-subtle tabular-nums">{count}</span>
      </h4>
      <ul className="flex min-w-0 flex-col gap-1.5">{children}</ul>
    </section>
  )
}

const FILE_STATUS = {
  added: { letter: "A", word: "Added", tone: "text-chatcn-green bg-chatcn-green-bg" },
  modified: { letter: "M", word: "Modified", tone: "text-chatcn-amber bg-chatcn-amber-bg" },
  deleted: { letter: "D", word: "Deleted", tone: "text-chatcn-red bg-chatcn-red-bg" },
  renamed: { letter: "R", word: "Renamed", tone: "text-chatcn-blue bg-chatcn-blue-bg" },
} as const

function FileRow({ file, onJump }: { file: ThreadSummaryFile; onJump?: (id: string) => void }) {
  const status = FILE_STATUS[file.status ?? "modified"]
  const slash = file.path.lastIndexOf("/")
  const dir = slash >= 0 ? file.path.slice(0, slash + 1) : ""
  const base = slash >= 0 ? file.path.slice(slash + 1) : file.path
  return (
    <li data-slot="thread-summary-file" className="group/point flex min-w-0 items-center gap-2.5">
      <span
        className={cn(
          "rounded-chatcn-xs grid h-4 w-3.5 shrink-0 place-items-center font-mono text-[10px] leading-none font-medium",
          status.tone,
        )}
      >
        <span aria-hidden="true">{status.letter}</span>
        <span className="sr-only">{status.word}</span>
      </span>
      {/* The directory gives way first: the file name always stays readable. */}
      <span className="chatcn-text-13 flex h-5 min-w-0 flex-1 items-center font-mono" dir="ltr">
        <span className="text-chatcn-fg-subtle min-w-0 truncate">{dir}</span>
        <span className="text-chatcn-fg shrink-0">{base}</span>
      </span>
      <JumpLink messageId={file.messageId} context={file.path} onJump={onJump} />
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ThreadSummary
 * -----------------------------------------------------------------------------------------------*/

/**
 * A catch-up card for a long thread or a returning user: summary points, key decisions, open
 * questions and files touched, each with a Jump to link back into the thread. Collapsed, it shows
 * the first few points; expanding reveals the rest with a 200 ms height transition. While the
 * summary streams, points append in place with the caret on the newest one.
 */
function ThreadSummary({
  title = "Catch up",
  meta,
  summary = [],
  decisions = [],
  questions = [],
  files = [],
  onJump,
  status = "done",
  loadingText = "Reading the thread",
  errorText,
  onRetry,
  onRegenerate,
  newMessages,
  onDismiss,
  emptyText = "Nothing to catch up on yet. A summary appears once the thread gets long.",
  collapsedCount = 3,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  ...props
}: ThreadSummaryProps) {
  const [inner, setInner] = React.useState(defaultOpen)
  const open = openProp ?? inner
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setInner(next)
    onOpenChange?.(next)
  }
  const titleId = React.useId()
  const streaming = status === "streaming"
  const loading = status === "loading"
  const error = status === "error"

  const head = summary.slice(0, collapsedCount)
  const rest = summary.slice(collapsedCount)
  const hiddenCount = rest.length + decisions.length + questions.length + files.length
  const empty =
    status === "done" && summary.length + decisions.length + questions.length + files.length === 0

  // The caret follows whatever was written last.
  const lastSection = files.length
    ? "files"
    : questions.length
      ? "questions"
      : decisions.length
        ? "decisions"
        : "summary"
  const caretOn = (section: string, index: number, length: number) =>
    streaming && section === lastSection && index === length - 1

  const hiddenParts = [
    rest.length ? plural(rest.length, "more point", "more points") : null,
    decisions.length ? plural(decisions.length, "decision", "decisions") : null,
    questions.length ? plural(questions.length, "open question", "open questions") : null,
    files.length ? plural(files.length, "file", "files") : null,
  ].filter(Boolean)

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      render={<section aria-labelledby={titleId} />}
      data-slot="thread-summary"
      data-summary-state={status}
      className={cn(
        "rounded-chatcn-xl bg-chatcn-card shadow-chatcn-sm flex w-full max-w-[68ch] min-w-0 flex-col",
        className,
      )}
      {...props}
    >
      {/* Header */}
      <div className="flex min-h-12 items-center gap-2 ps-4 pe-2 pt-2">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h3 id={titleId} className="chatcn-text-14 text-chatcn-fg shrink-0 font-medium">
            {title}
          </h3>
          {loading || streaming ? (
            <span
              role="status"
              className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5 self-center"
            >
              <Spinner className="size-3 shrink-0" />
              <span className="truncate">{streaming ? "Writing summary" : loadingText}</span>
            </span>
          ) : meta ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate tabular-nums">
              {meta}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onRegenerate && !error ? (
            <Tooltip content="Regenerate summary">
              <Button
                size="icon-sm"
                aria-label="Regenerate summary"
                disabled={loading || streaming}
                onClick={onRegenerate}
                className="text-chatcn-fg-subtle hover:text-chatcn-fg pointer-coarse:size-11"
              >
                <RefreshCwIcon />
              </Button>
            </Tooltip>
          ) : null}
          {onDismiss ? (
            <Button
              size="icon-sm"
              aria-label="Close summary"
              onClick={onDismiss}
              className="text-chatcn-fg-subtle hover:text-chatcn-fg pointer-coarse:size-11"
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
      </div>

      {/* Body */}
      <div className="flex min-w-0 flex-col gap-4 px-4 pt-1.5 pb-4">
        {newMessages && status === "done" ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle -mt-1.5 flex flex-wrap items-center gap-x-1.5">
            <span className="tabular-nums">
              {plural(newMessages, "new message", "new messages")} since this summary
            </span>
            {onRegenerate ? (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="chatcn-focus rounded-chatcn-xs text-chatcn-fg-muted hover:text-chatcn-fg decoration-chatcn-border-strong font-medium underline decoration-1 underline-offset-[0.22em] transition-colors duration-150"
                >
                  Update
                </button>
              </>
            ) : null}
          </p>
        ) : null}

        {error ? (
          <div role="alert" className="flex min-w-0 items-start gap-2.5">
            <span className="flex h-5 shrink-0 items-center">
              <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4" />
            </span>
            <p className="chatcn-text-14 text-chatcn-fg-muted min-w-0 flex-1 text-pretty">
              {errorText ?? "The summary could not be written. Try again in a moment."}
            </p>
            {onRetry ? (
              <Button size="xs" variant="outline" onClick={onRetry} className="shrink-0">
                <RotateCcwIcon />
                Retry
              </Button>
            ) : null}
          </div>
        ) : loading && summary.length === 0 ? (
          // Static bars at the size of three summary points: no shimmer, no pulse.
          <ul aria-hidden="true" className="flex flex-col gap-1.5">
            {[92, 78, 64].map((w) => (
              <li key={w} className="flex items-center gap-2.5">
                <span className="flex h-5 w-3.5 shrink-0 items-center justify-center">{dot}</span>
                <span
                  className="bg-chatcn-fill block h-2.5 rounded-full"
                  style={{ width: `${w}%` }}
                />
              </li>
            ))}
          </ul>
        ) : empty ? (
          <p className="chatcn-text-14 text-chatcn-fg-muted text-pretty">{emptyText}</p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-1.5" aria-label="Summary">
            {head.map((p, i) => (
              <PointRow
                key={p.id ?? i}
                point={p}
                marker={dot}
                onJump={onJump}
                caret={caretOn("summary", i, summary.length)}
              />
            ))}
          </ul>
        )}

        {!error && hiddenCount > 0 ? (
          <Collapsible.Panel
            className={cn(
              "-mt-4 h-(--collapsible-panel-height) overflow-hidden",
              "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
              "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
              streaming && "h-auto transition-none",
            )}
          >
            <div className="flex min-w-0 flex-col gap-4 pt-1.5">
              {rest.length ? (
                <ul className="flex min-w-0 flex-col gap-1.5">
                  {rest.map((p, i) => (
                    <PointRow
                      key={p.id ?? i}
                      point={p}
                      marker={dot}
                      onJump={onJump}
                      caret={caretOn("summary", i + head.length, summary.length)}
                    />
                  ))}
                </ul>
              ) : null}
              {decisions.length ? (
                <Section title="Decisions" count={decisions.length}>
                  {decisions.map((p, i) => (
                    <PointRow
                      key={p.id ?? i}
                      point={p}
                      marker={<CheckIcon className="text-chatcn-fg-subtle size-3.5" />}
                      onJump={onJump}
                      caret={caretOn("decisions", i, decisions.length)}
                    />
                  ))}
                </Section>
              ) : null}
              {questions.length ? (
                <Section title="Open questions" count={questions.length}>
                  {questions.map((p, i) => (
                    <PointRow
                      key={p.id ?? i}
                      point={p}
                      marker={<CircleHelpIcon className="text-chatcn-amber size-3.5" />}
                      onJump={onJump}
                      caret={caretOn("questions", i, questions.length)}
                    />
                  ))}
                </Section>
              ) : null}
              {files.length ? (
                <Section title="Files touched" count={files.length}>
                  {files.map((f) => (
                    <FileRow key={f.path} file={f} onJump={onJump} />
                  ))}
                </Section>
              ) : null}
            </div>
          </Collapsible.Panel>
        ) : null}
      </div>

      {/* Footer toggle */}
      {!error && hiddenCount > 0 ? (
        <Collapsible.Trigger
          className={cn(
            "group/toggle border-chatcn-border flex min-h-10 w-full min-w-0 items-center gap-2 border-t ps-4 pe-3 text-start",
            "chatcn-text-13 text-chatcn-fg-muted hover:text-chatcn-fg hover:bg-chatcn-alpha-100 rounded-b-chatcn-xl",
            "ease-chatcn-standard transition-colors duration-150 outline-none select-none",
            "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
            "pointer-coarse:min-h-11",
          )}
        >
          <span className="font-medium">{open ? "Show less" : "Show more"}</span>
          {!open && hiddenParts.length ? (
            <span className="text-chatcn-fg-subtle min-w-0 truncate tabular-nums">
              {hiddenParts.join(" · ")}
            </span>
          ) : null}
          <ChevronDownIcon
            aria-hidden="true"
            className="text-chatcn-fg-subtle ease-chatcn-out ms-auto size-4 shrink-0 transition-transform duration-200 group-data-[panel-open]/toggle:rotate-180 motion-reduce:transition-none"
          />
        </Collapsible.Trigger>
      ) : null}
    </Collapsible.Root>
  )
}

export type { ThreadSummaryFile, ThreadSummaryPoint, ThreadSummaryProps, ThreadSummaryStatus }
export { ThreadSummary }
