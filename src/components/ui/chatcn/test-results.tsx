"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StackTrace, type StackTraceProps } from "@/components/ui/chatcn/stack-trace"
import {
  CheckIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleIcon,
  CircleXIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type TestStatus = "passed" | "failed" | "skipped" | "running" | "queued"

interface TestError {
  message: string
  /** Raw stack, shown with app frames first and dependency frames folded. */
  stack?: string
  expected?: string
  actual?: string
}

interface TestCase {
  id: string
  name: string
  /** Test file path. Tests are grouped by file. */
  file: string
  /** `describe` blocks, outermost first. */
  suite?: string[]
  status: TestStatus
  durationMs?: number
  error?: TestError
}

type TestFilter = "all" | "failed" | "passed" | "skipped"

interface TestResultsProps extends Omit<React.ComponentProps<"div">, "children" | "title"> {
  tests: TestCase[]
  /** The suite is still running: progress bar and spinner. */
  running?: boolean
  /** Total tests expected, for progress while running. Defaults to `tests.length`. */
  total?: number
  /** Total run time in ms. */
  durationMs?: number
  /** Header label. Default "Tests". */
  title?: React.ReactNode
  /** Shows Rerun failed. */
  onRerunFailed?: () => void
  /** Shows a rerun action on each failed test. */
  onRerun?: (test: TestCase) => void
  /** Filter by status. Controlled. The count buttons in the header set it. */
  filter?: TestFilter
  defaultFilter?: TestFilter
  onFilterChange?: (filter: TestFilter) => void
  /** Passed to the stack trace of each failure. */
  appRoot?: string
  getFrameHref?: StackTraceProps["getFrameHref"]
  /** Height of the scroll area. */
  maxHeight?: number | string
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = "\u00a0"

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}${NBSP}ms`
  const s = ms / 1000
  if (s < 60) return `${s < 10 ? s.toFixed(2) : s.toFixed(1)}${NBSP}s`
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

function StatusGlyph({ status, muted }: { status: TestStatus; muted?: boolean }) {
  const base = cn(
    "grid size-4 shrink-0 place-items-center [&_svg]:size-3.5",
    muted && "text-chatcn-fg-faint!",
  )
  switch (status) {
    case "passed":
      return (
        <span className={cn(base, "text-chatcn-green")}>
          <CheckIcon aria-hidden="true" />
        </span>
      )
    case "failed":
      return (
        <span className={cn(base, "text-chatcn-red")}>
          <CircleXIcon aria-hidden="true" />
        </span>
      )
    case "skipped":
      return (
        <span className={cn(base, "text-chatcn-fg-faint")}>
          <CircleDashedIcon aria-hidden="true" />
        </span>
      )
    case "running":
      return (
        <span className={cn(base, "text-chatcn-blue")}>
          <Spinner />
        </span>
      )
    default:
      return (
        <span className={cn(base, "text-chatcn-fg-faint [&_svg]:size-3")}>
          <CircleIcon aria-hidden="true" />
        </span>
      )
  }
}

const STATUS_WORD: Record<TestStatus, string> = {
  passed: "Passed",
  failed: "Failed",
  skipped: "Skipped",
  running: "Running",
  queued: "Queued",
}

/** The status a file shows: a failure wins, then running, then queued. */
function fileStatus(tests: TestCase[]): TestStatus {
  if (tests.some((t) => t.status === "failed")) return "failed"
  if (tests.some((t) => t.status === "running")) return "running"
  if (tests.some((t) => t.status === "queued")) return "queued"
  if (tests.every((t) => t.status === "skipped")) return "skipped"
  return "passed"
}

function matches(test: TestCase, filter: TestFilter) {
  return filter === "all" || test.status === filter
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

function CountToggle({
  status,
  count,
  pressed,
  onPress,
}: {
  status: "failed" | "passed" | "skipped"
  count: number
  pressed: boolean
  onPress: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={count === 0 && !pressed}
      onClick={onPress}
      className={cn(
        "chatcn-focus rounded-chatcn-sm chatcn-text-13 inline-flex h-7 items-center gap-1.5 px-2 tabular-nums",
        "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
        "disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11",
        pressed && "bg-chatcn-fill-active text-chatcn-fg hover:bg-chatcn-fill-active",
      )}
    >
      <StatusGlyph status={status} muted={count === 0} />
      <span
        className={cn(
          "font-medium",
          status === "failed" && count > 0 ? "text-chatcn-red" : "text-chatcn-fg",
        )}
      >
        {count}
      </span>
      <span>{status}</span>
    </button>
  )
}

function Chevron() {
  return (
    <ChevronRightIcon
      aria-hidden="true"
      className={cn(
        "text-chatcn-fg-subtle size-3.5 shrink-0 rtl:-scale-x-100",
        "ease-chatcn-out transition-transform duration-150 motion-reduce:transition-none",
        "group-data-[panel-open]/trigger:rotate-90 rtl:group-data-[panel-open]/trigger:-rotate-90",
      )}
    />
  )
}

const panelClass = cn(
  "h-(--collapsible-panel-height) overflow-hidden",
  "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
  "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
)

function TestErrorDetails({
  error,
  appRoot,
  getFrameHref,
}: {
  error: TestError
  appRoot?: string
  getFrameHref?: StackTraceProps["getFrameHref"]
}) {
  return (
    <div
      data-slot="test-results-error"
      // The panel's edge lines up with the test name above it (one left edge for the row).
      className="rounded-chatcn-md bg-chatcn-inset ms-[4.875rem] me-3 mb-2 flex flex-col gap-2 overflow-hidden py-2.5"
    >
      <p className="chatcn-text-12 text-chatcn-red px-3 font-mono [overflow-wrap:anywhere] whitespace-pre-wrap">
        {error.message}
      </p>
      {error.expected !== undefined || error.actual !== undefined ? (
        <dl className="chatcn-text-12 grid grid-cols-[auto_1fr] gap-x-3 px-3 font-mono">
          <dt className="text-chatcn-diff-add-fg">- Expected</dt>
          <dd className="text-chatcn-fg whitespace-pre-wrap">{error.expected}</dd>
          <dt className="text-chatcn-diff-del-fg">+ Received</dt>
          <dd className="text-chatcn-fg whitespace-pre-wrap">{error.actual}</dd>
        </dl>
      ) : null}
      {error.stack ? (
        <StackTrace
          variant="compact"
          trace={error.stack}
          appRoot={appRoot}
          getFrameHref={getFrameHref}
          className="-my-1"
        />
      ) : null}
    </div>
  )
}

function TestRow({
  test,
  onRerun,
  appRoot,
  getFrameHref,
  running,
}: {
  test: TestCase
  onRerun?: (test: TestCase) => void
  appRoot?: string
  getFrameHref?: StackTraceProps["getFrameHref"]
  running: boolean
}) {
  const failed = test.status === "failed" && test.error
  const label = (
    <>
      <StatusGlyph status={test.status} />
      <span className="sr-only">{STATUS_WORD[test.status]}: </span>
      <span className="min-w-0 flex-1 truncate">
        {test.suite?.length ? (
          <span className="text-chatcn-fg-subtle">{test.suite.join(" › ")} › </span>
        ) : null}
        {/* Passing steps back to muted ink, so the failure is the one line that reads first. */}
        <span
          className={cn(
            test.status === "skipped"
              ? "text-chatcn-fg-subtle"
              : test.status === "passed"
                ? "text-chatcn-fg-muted"
                : "text-chatcn-fg",
            test.status === "failed" && "font-medium",
          )}
        >
          {test.name}
        </span>
      </span>
      {test.durationMs !== undefined ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
          {formatDuration(test.durationMs)}
        </span>
      ) : null}
    </>
  )
  const rowClass =
    "flex h-8 w-full min-w-0 items-center gap-2 ps-8 pe-3 text-start pointer-coarse:h-11"

  if (!failed) {
    return (
      <li
        data-slot="test-results-test"
        data-test-status={test.status}
        className={cn(rowClass, "chatcn-text-13")}
      >
        <span className="size-3.5 shrink-0" />
        {label}
      </li>
    )
  }

  return (
    <li data-slot="test-results-test" data-test-status={test.status}>
      <Collapsible.Root defaultOpen>
        <div className="group/row relative flex items-center">
          <Collapsible.Trigger
            className={cn(
              rowClass,
              "group/trigger chatcn-text-13 hover:bg-chatcn-fill-hover outline-none",
              "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
              onRerun && "pe-11",
            )}
          >
            <Chevron />
            {label}
          </Collapsible.Trigger>
          {onRerun ? (
            <Button
              size="icon-xs"
              aria-label={`Rerun ${test.name}`}
              disabled={running}
              onClick={() => onRerun(test)}
              className="absolute end-2 pointer-coarse:size-11"
            >
              <RotateCcwIcon />
            </Button>
          ) : null}
        </div>
        <Collapsible.Panel className={panelClass}>
          <TestErrorDetails
            error={test.error as TestError}
            appRoot={appRoot}
            getFrameHref={getFrameHref}
          />
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  )
}

function FileGroup({
  file,
  tests,
  shown,
  filter,
  ...rest
}: {
  file: string
  tests: TestCase[]
  shown: TestCase[]
  filter: TestFilter
  onRerun?: (test: TestCase) => void
  appRoot?: string
  getFrameHref?: StackTraceProps["getFrameHref"]
  running: boolean
}) {
  const status = fileStatus(tests)
  const failed = status === "failed"
  // Files open by themselves when they fail, until the reader toggles them.
  const [open, setOpen] = React.useState(failed)
  const touched = React.useRef(false)
  React.useEffect(() => {
    if (failed && !touched.current) setOpen(true)
  }, [failed])
  // A filter is a request to see those tests, so it opens every file that has them.
  React.useEffect(() => {
    if (filter !== "all") setOpen(true)
  }, [filter])
  const duration = tests.reduce((sum, t) => sum + (t.durationMs ?? 0), 0)
  const failures = tests.filter((t) => t.status === "failed").length

  return (
    <li data-slot="test-results-file" data-test-status={status}>
      <Collapsible.Root
        open={open}
        onOpenChange={(next) => {
          touched.current = true
          setOpen(next)
        }}
      >
        <Collapsible.Trigger
          className={cn(
            "group/trigger flex h-9 w-full min-w-0 items-center gap-2 ps-3 pe-3 text-start outline-none pointer-coarse:h-11",
            "hover:bg-chatcn-fill-hover",
            "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
          )}
        >
          <Chevron />
          <StatusGlyph status={status} />
          <span className="sr-only">{STATUS_WORD[status]}: </span>
          <span
            className={cn(
              "chatcn-text-13 min-w-0 truncate font-mono",
              status === "failed" || status === "running"
                ? "text-chatcn-fg"
                : "text-chatcn-fg-muted",
            )}
          >
            {file}
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
            {tests.length} {tests.length === 1 ? "test" : "tests"}
            {failures > 0 ? (
              <span className="text-chatcn-red">{`, ${failures} failed`}</span>
            ) : null}
          </span>
          <span className="flex-1" />
          {duration > 0 ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
              {formatDuration(duration)}
            </span>
          ) : null}
        </Collapsible.Trigger>
        <Collapsible.Panel className={panelClass}>
          <ul className="pb-1">
            {shown.map((test) => (
              <TestRow key={test.id} test={test} {...rest} />
            ))}
          </ul>
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * TestResults
 * -----------------------------------------------------------------------------------------------*/

function TestResults({
  tests,
  running = false,
  total,
  durationMs,
  title = "Tests",
  onRerunFailed,
  onRerun,
  filter: filterProp,
  defaultFilter = "all",
  onFilterChange,
  appRoot,
  getFrameHref,
  maxHeight,
  className,
  ...props
}: TestResultsProps) {
  const [filterState, setFilterState] = React.useState<TestFilter>(defaultFilter)
  const filter = filterProp ?? filterState
  const setFilter = (next: TestFilter) => {
    if (filterProp === undefined) setFilterState(next)
    onFilterChange?.(next)
  }

  const counts = React.useMemo(() => {
    const c = { passed: 0, failed: 0, skipped: 0, running: 0, queued: 0 }
    for (const t of tests) c[t.status]++
    return c
  }, [tests])
  const finished = counts.passed + counts.failed + counts.skipped
  const expected = Math.max(total ?? tests.length, tests.length, 1)
  const progress = Math.min(1, finished / expected)

  const files = React.useMemo(() => {
    const map = new Map<string, TestCase[]>()
    for (const t of tests) {
      const list = map.get(t.file)
      if (list) list.push(t)
      else map.set(t.file, [t])
    }
    return [...map.entries()]
  }, [tests])

  const visibleFiles = files
    .map(([file, list]) => ({ file, list, shown: list.filter((t) => matches(t, filter)) }))
    .filter((f) => f.shown.length > 0)

  const toggle = (status: "failed" | "passed" | "skipped") =>
    setFilter(filter === status ? "all" : status)

  return (
    <div
      data-slot="test-results"
      data-test-state={
        running ? "running" : counts.failed > 0 ? "failed" : tests.length ? "passed" : "empty"
      }
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg relative flex flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div
        data-slot="test-results-header"
        className="border-chatcn-border/70 relative flex min-h-11 flex-wrap items-center gap-x-1 gap-y-1 border-b py-1.5 ps-3.5 pe-3.5"
      >
        <span className="chatcn-text-14 me-2 font-medium">{title}</span>
        {running ? (
          <span className="chatcn-text-13 text-chatcn-fg-muted me-1 inline-flex items-center gap-1.5 tabular-nums">
            <Spinner className="text-chatcn-fg" />
            {`${finished} of ${expected}`}
          </span>
        ) : null}
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls */}
        <span className="flex items-center" role="group" aria-label="Filter by status">
          <CountToggle
            status="failed"
            count={counts.failed}
            pressed={filter === "failed"}
            onPress={() => toggle("failed")}
          />
          <CountToggle
            status="passed"
            count={counts.passed}
            pressed={filter === "passed"}
            onPress={() => toggle("passed")}
          />
          {counts.skipped > 0 || filter === "skipped" ? (
            <CountToggle
              status="skipped"
              count={counts.skipped}
              pressed={filter === "skipped"}
              onPress={() => toggle("skipped")}
            />
          ) : null}
        </span>
        <span className="flex-1" />
        {!running && durationMs !== undefined ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle me-1 tabular-nums">
            {formatDuration(durationMs)}
          </span>
        ) : null}
        {/* Only offered when it can do something: a disabled button with nothing to rerun is noise. */}
        {onRerunFailed && !running && counts.failed > 0 ? (
          <Button
            size="sm"
            variant="outline"
            onClick={onRerunFailed}
            className="pointer-coarse:h-11"
          >
            <RotateCcwIcon />
            Rerun failed
          </Button>
        ) : null}
        {/* Determinate progress: 2 px, ink fill, scaled rather than resized. */}
        <span
          aria-hidden="true"
          className={cn(
            "bg-chatcn-fill absolute inset-x-0 -bottom-px h-0.5 overflow-hidden",
            "ease-chatcn-out transition-opacity duration-150",
            running ? "opacity-100" : "opacity-0",
          )}
        >
          <span
            className="bg-chatcn-accent block h-full origin-left transition-transform duration-300 ease-linear rtl:origin-right"
            style={{ transform: `scaleX(${progress})` }}
          />
        </span>
      </div>
      {running ? (
        <span
          role="progressbar"
          aria-label="Tests run"
          aria-valuemin={0}
          aria-valuemax={expected}
          aria-valuenow={finished}
          className="sr-only"
        />
      ) : null}

      <div style={{ maxHeight }} className="chatcn-scroll min-h-0 overflow-auto">
        {tests.length === 0 ? (
          <div className="flex flex-col gap-1 px-4 py-8 text-center">
            <p className="chatcn-text-14 text-chatcn-fg font-medium">
              {running ? "Collecting tests…" : "No tests found"}
            </p>
            {running ? null : (
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                Test files need to match the include pattern in your test config, for example{" "}
                <code className="font-mono">**/*.test.ts</code>.
              </p>
            )}
          </div>
        ) : visibleFiles.length === 0 ? (
          <p className="chatcn-text-13 text-chatcn-fg-subtle px-4 py-6 text-center">
            No {filter} tests.{" "}
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="chatcn-focus rounded-chatcn-xs text-chatcn-fg underline underline-offset-2"
            >
              Show all
            </button>
          </p>
        ) : (
          <ul aria-label="Test files" className="py-1">
            {visibleFiles.map(({ file, list, shown }) => (
              <FileGroup
                key={file}
                file={file}
                tests={list}
                shown={shown}
                filter={filter}
                onRerun={onRerun}
                appRoot={appRoot}
                getFrameHref={getFrameHref}
                running={running}
              />
            ))}
          </ul>
        )}
      </div>

      <span aria-live="polite" className="sr-only">
        {running
          ? ""
          : tests.length
            ? `${counts.failed} failed, ${counts.passed} passed, ${counts.skipped} skipped`
            : ""}
      </span>
    </div>
  )
}

export type { TestCase, TestError, TestFilter, TestResultsProps, TestStatus }
export { TestResults }
