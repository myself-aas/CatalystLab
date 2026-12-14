"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleXIcon,
  ExternalLinkIcon,
  GlobeIcon,
  InfoIcon,
  LockIcon,
  MonitorIcon,
  RotateCwIcon,
  SmartphoneIcon,
  SquareTerminalIcon,
  TabletIcon,
  TriangleAlertIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type WebPreviewDevice = "desktop" | "tablet" | "mobile"

type WebPreviewLogLevel = "log" | "info" | "warn" | "error"

interface WebPreviewLog {
  level: WebPreviewLogLevel
  message: string
  /** Epoch ms or a Date. Shown as `14:02:31`. */
  timestamp?: number | Date
  /** Where it came from, for example `page.tsx:12`. */
  source?: string
}

interface WebPreviewError {
  title?: string
  message?: string
}

interface WebPreviewProps extends Omit<React.ComponentProps<"div">, "onError"> {
  /** Current URL. Controlled with `onUrlChange`. */
  url?: string
  defaultUrl?: string
  /** Called when the user navigates: Enter in the URL bar, back, forward. */
  onUrlChange?: (url: string) => void
  /** HTML to show instead of loading the URL. The URL bar still shows `url`. */
  srcDoc?: string
  /** Map a URL to the iframe `src`, for example to route through a sandbox proxy. */
  resolveSrc?: (url: string) => string
  /** Override the loading state. By default it follows the iframe load event. */
  loading?: boolean
  /** Determinate progress from 0 to 1. Without it, the bar trickles like a browser. */
  progress?: number
  /** Shows the error view in place of the page. */
  error?: WebPreviewError | string | null
  /** Retry from the error view. Defaults to reloading the frame. */
  onRetry?: () => void
  device?: WebPreviewDevice
  defaultDevice?: WebPreviewDevice
  onDeviceChange?: (device: WebPreviewDevice) => void
  /** Logical widths for tablet and mobile. */
  deviceWidths?: { tablet?: number; mobile?: number }
  /** Console messages, oldest first. */
  logs?: WebPreviewLog[]
  consoleOpen?: boolean
  defaultConsoleOpen?: boolean
  onConsoleOpenChange?: (open: boolean) => void
  /** Shows Clear in the console. */
  onClearLogs?: () => void
  /** iframe sandbox tokens. Add `allow-same-origin` only for URLs on another origin than your app. */
  sandbox?: string
  /** Accessible name of the frame. */
  frameTitle?: string
  /** Extra toolbar actions after the device toggle. */
  actions?: React.ReactNode
  /** Shown when there is no URL and no `srcDoc`. */
  emptyState?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const DEVICES: { id: WebPreviewDevice; label: string; icon: React.ReactNode }[] = [
  { id: "desktop", label: "Desktop", icon: <MonitorIcon /> },
  { id: "tablet", label: "Tablet", icon: <TabletIcon /> },
  { id: "mobile", label: "Mobile", icon: <SmartphoneIcon /> },
]

const DEVICE_HEIGHT: Record<Exclude<WebPreviewDevice, "desktop">, number> = {
  tablet: 1024,
  mobile: 844,
}

/** Adds a scheme to bare hosts (`localhost:3000`, `example.com`) and keeps paths and data URLs. */
function normalizeUrl(input: string) {
  const value = input.trim()
  if (!value) return value
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^(about|data|blob|mailto):/i.test(value))
    return value
  if (value.startsWith("/")) return value
  const local = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?/i.test(value)
  return `${local ? "http" : "https"}://${value}`
}

/**
 * Splits a URL for the resting address field: the scheme goes, the host steps back and the path,
 * the part the agent navigates, reads in ink. `http://localhost:3000/billing` becomes
 * `localhost:3000` and `/billing`. Anything that is not http or https is shown as is.
 */
function addressParts(url: string) {
  const match = /^https?:\/\/([^/?#]+)(.*)$/i.exec(url)
  if (!match) return { host: "", path: url }
  const rest = match[2] ?? ""
  return { host: match[1] ?? "", path: rest === "/" ? "" : rest }
}

/** `app/billing/page.tsx:14` as folders that may give way and a file name that stays. */
function splitSource(source: string) {
  const cut = source.lastIndexOf("/") + 1
  return { dir: source.slice(0, cut), file: source.slice(cut) }
}

function formatTime(value: number | Date | undefined) {
  if (value === undefined) return ""
  const date = value instanceof Date ? value : new Date(value)
  return date.toLocaleTimeString(undefined, { hour12: false })
}

function useControllable<T>(prop: T | undefined, initial: T, onChange?: (value: T) => void) {
  const [state, setState] = React.useState(initial)
  const value = prop ?? state
  const set = (next: T) => {
    if (prop === undefined) setState(next)
    onChange?.(next)
  }
  return [value, set] as const
}

function useSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width, height } = entry.contentRect
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return size
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

/* -------------------------------------------------------------------------------------------------
 * Loading bar: 2 px in the foreground color. Trickles while indeterminate, then completes.
 * -----------------------------------------------------------------------------------------------*/

// design-lint-ignore-next-line scale-zero: a progress bar at 0% is empty by definition, it never enters from it
const EMPTY_BAR = "scaleX(0)"

function LoadingBar({ loading, progress }: { loading: boolean; progress?: number }) {
  const ref = React.useRef<HTMLSpanElement>(null)
  const animation = React.useRef<Animation | null>(null)
  const [visible, setVisible] = React.useState(false)
  const shownAt = React.useRef(0)

  // Wait 150 ms before showing, so instant loads never flash a bar.
  React.useEffect(() => {
    if (!loading) return
    const id = window.setTimeout(() => {
      shownAt.current = performance.now()
      setVisible(true)
    }, 150)
    return () => window.clearTimeout(id)
  }, [loading])

  React.useEffect(() => {
    const el = ref.current
    if (!el || !visible) return
    const reduce = prefersReducedMotion()
    if (loading && progress === undefined) {
      animation.current?.cancel()
      el.style.opacity = "1"
      animation.current = reduce
        ? null
        : el.animate([{ transform: "scaleX(0.02)" }, { transform: "scaleX(0.9)" }], {
            duration: 8000,
            easing: "cubic-bezier(0.1, 0.7, 0.2, 1)",
            fill: "forwards",
          })
      if (reduce) el.style.transform = "scaleX(0.6)"
      return
    }
    if (loading && progress !== undefined) {
      animation.current?.cancel()
      animation.current = null
      el.style.opacity = "1"
      el.style.transform = `scaleX(${Math.max(0.02, Math.min(1, progress))})`
      return
    }
    // Done: finish the run, hold for the 400 ms minimum, then fade.
    const current = getComputedStyle(el).transform
    animation.current?.cancel()
    el.style.transform = current === "none" ? EMPTY_BAR : current
    const hold = Math.max(0, 400 - (performance.now() - shownAt.current))
    const finish = el.animate([{ transform: el.style.transform }, { transform: "scaleX(1)" }], {
      duration: reduce ? 0 : 180,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      fill: "forwards",
      delay: hold,
    })
    finish.onfinish = () => {
      el.style.transform = "scaleX(1)"
      const fade = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" })
      fade.onfinish = () => {
        el.style.opacity = "0"
        el.style.transform = EMPTY_BAR
        setVisible(false)
      }
      animation.current = fade
    }
    animation.current = finish
  }, [loading, progress, visible])

  return (
    <span
      aria-hidden="true"
      data-slot="web-preview-loading-bar"
      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden"
    >
      <span
        ref={ref}
        className={cn(
          "bg-chatcn-accent block h-full w-full origin-left opacity-0 rtl:origin-right",
          progress !== undefined && "ease-chatcn-out transition-transform duration-200",
        )}
        style={{ transform: EMPTY_BAR }}
      />
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Console
 * -----------------------------------------------------------------------------------------------*/

type LogFilter = "all" | "error" | "warn"

function LogIcon({ level }: { level: WebPreviewLogLevel }) {
  if (level === "error") return <CircleXIcon className="text-chatcn-red" />
  if (level === "warn") return <TriangleAlertIcon className="text-chatcn-fg" />
  if (level === "info") return <InfoIcon className="text-chatcn-fg-subtle" />
  return <ChevronUpIcon className="text-chatcn-fg-faint rotate-90 rtl:-rotate-90" />
}

function WebPreviewConsole({
  logs,
  open,
  onClear,
  id,
}: {
  logs: WebPreviewLog[]
  open: boolean
  onClear?: () => void
  id: string
}) {
  const [filter, setFilter] = React.useState<LogFilter>("all")
  const listRef = React.useRef<HTMLDivElement>(null)
  const pinned = React.useRef(true)
  const errors = logs.filter((l) => l.level === "error").length
  const warnings = logs.filter((l) => l.level === "warn").length
  const shown = filter === "all" ? logs : logs.filter((l) => l.level === filter)

  React.useLayoutEffect(() => {
    const el = listRef.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [logs.length, filter, open])

  const filters: { id: LogFilter; label: string; count?: number }[] = [
    { id: "all", label: "All" },
    { id: "error", label: "Errors", count: errors },
    { id: "warn", label: "Warnings", count: warnings },
  ]

  return (
    <section
      id={id}
      aria-label="Console"
      data-slot="web-preview-console"
      data-open={open ? "" : undefined}
      inert={!open}
      className={cn(
        "bg-chatcn-bg border-chatcn-border @container/console absolute inset-x-0 bottom-0 z-30 flex h-[min(45%,260px)] flex-col border-t",
        "ease-chatcn-out transition-[translate,opacity] duration-220",
        "translate-y-full opacity-0 data-[open]:translate-y-0 data-[open]:opacity-100",
        "not-data-[open]:duration-160 motion-reduce:translate-y-0 motion-reduce:transition-opacity",
      )}
    >
      <div className="flex h-9 shrink-0 items-center gap-1 ps-2 pe-1">
        <div role="tablist" aria-label="Filter messages" className="flex items-center gap-0.5">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "chatcn-focus rounded-chatcn-sm chatcn-text-12 inline-flex h-6 items-center gap-1.5 px-2 font-medium",
                "ease-chatcn-standard transition-colors duration-150",
                filter === f.id
                  ? "bg-chatcn-fill text-chatcn-fg"
                  : "text-chatcn-fg-subtle hover:text-chatcn-fg",
              )}
            >
              {f.label}
              {f.count ? (
                <span className="text-chatcn-fg-subtle tabular-nums">{f.count}</span>
              ) : null}
            </button>
          ))}
        </div>
        {onClear ? (
          <Button size="xs" className="ms-auto" onClick={onClear} disabled={logs.length === 0}>
            Clear
          </Button>
        ) : null}
      </div>
      <div
        ref={listRef}
        role="log"
        aria-label="Console messages"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll a long log without a pointer
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="chatcn-focus border-chatcn-border chatcn-scroll min-h-0 flex-1 overflow-auto border-t focus-visible:-outline-offset-2"
      >
        {shown.length === 0 ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle px-3 py-3">
            {logs.length === 0
              ? "No messages yet. Logs from the page show up here."
              : "No messages match this filter."}
          </p>
        ) : (
          <ul className="chatcn-text-12 font-mono">
            {shown.map((log, i) => (
              <li
                key={i}
                data-level={log.level}
                className={cn(
                  // Narrow consoles give the message the full width; time and source step under it.
                  "border-chatcn-border/60 grid grid-cols-[14px_minmax(0,1fr)] items-start gap-x-2 border-b px-3 py-1.5 [&_svg]:size-3.5",
                  "@md/console:grid-cols-[14px_minmax(0,1fr)_auto]",
                  log.level === "error" && "bg-chatcn-fill/60",
                )}
              >
                <span className="grid h-[18px] place-items-center">
                  <LogIcon level={log.level} />
                </span>
                <span
                  className={cn(
                    "leading-[18px] break-words whitespace-pre-wrap",
                    log.level === "error"
                      ? "text-chatcn-fg"
                      : log.level === "warn"
                        ? "text-chatcn-fg"
                        : "text-chatcn-fg-muted",
                  )}
                >
                  <span className="sr-only">{log.level}: </span>
                  {log.message}
                </span>
                {log.timestamp !== undefined || log.source ? (
                  <span
                    data-slot="web-preview-log-meta"
                    className={cn(
                      "text-chatcn-fg-subtle col-start-2 flex min-w-0 gap-x-2 leading-[18px] tabular-nums",
                      "@md/console:col-start-3 @md/console:flex-col @md/console:items-end",
                    )}
                  >
                    {log.timestamp !== undefined ? (
                      <span className="shrink-0">{formatTime(log.timestamp)}</span>
                    ) : null}
                    {log.source ? (
                      <span
                        title={log.source}
                        className="flex max-w-full min-w-0 @md/console:max-w-48"
                      >
                        <span className="min-w-0 truncate">{splitSource(log.source).dir}</span>
                        <span className="shrink-0">{splitSource(log.source).file}</span>
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * WebPreview
 * -----------------------------------------------------------------------------------------------*/

function WebPreview({
  url: urlProp,
  defaultUrl = "",
  onUrlChange,
  srcDoc,
  resolveSrc,
  loading: loadingProp,
  progress,
  error,
  onRetry,
  device: deviceProp,
  defaultDevice = "desktop",
  onDeviceChange,
  deviceWidths,
  logs = [],
  consoleOpen: consoleOpenProp,
  defaultConsoleOpen = false,
  onConsoleOpenChange,
  onClearLogs,
  sandbox = "allow-scripts allow-forms allow-popups allow-modals",
  frameTitle = "Web preview",
  actions,
  emptyState,
  className,
  ...props
}: WebPreviewProps) {
  // History of visited URLs, like a browser tab.
  const [history, setHistory] = React.useState(() => {
    const start = urlProp ?? defaultUrl
    return { stack: start ? [start] : [], index: start ? 0 : -1 }
  })
  const current = history.stack[history.index] ?? ""
  const url = urlProp ?? current
  const [draft, setDraft] = React.useState(url)
  const [editing, setEditing] = React.useState(false)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [frameLoading, setFrameLoading] = React.useState(Boolean(url || srcDoc))
  const [device, setDevice] = useControllable(deviceProp, defaultDevice, onDeviceChange)
  const [consoleOpen, setConsoleOpen] = useControllable(
    consoleOpenProp,
    defaultConsoleOpen,
    onConsoleOpenChange,
  )
  const consoleId = React.useId()
  const stageRef = React.useRef<HTMLDivElement>(null)
  const screenRef = React.useRef<HTMLDivElement>(null)
  const stage = useSize(stageRef)

  // A controlled URL that changes from outside becomes a new history entry.
  React.useEffect(() => {
    if (urlProp === undefined) return
    setHistory((h) => {
      if (h.stack[h.index] === urlProp) return h
      const stack = [...h.stack.slice(0, h.index + 1), urlProp]
      return { stack, index: stack.length - 1 }
    })
  }, [urlProp])

  React.useEffect(() => {
    if (!editing) setDraft(url)
  }, [url, editing])

  const src =
    srcDoc !== undefined ? undefined : url ? (resolveSrc ? resolveSrc(url) : url) : undefined
  React.useEffect(() => {
    if (src || srcDoc !== undefined) setFrameLoading(true)
  }, [src, srcDoc, reloadKey])

  const navigate = (next: string) => {
    const value = normalizeUrl(next)
    if (!value) return
    if (value === url) {
      setReloadKey((k) => k + 1)
      return
    }
    setHistory((h) => {
      const stack = [...h.stack.slice(0, h.index + 1), value]
      return { stack, index: stack.length - 1 }
    })
    onUrlChange?.(value)
  }
  const go = (delta: number) => {
    const index = history.index + delta
    const target = history.stack[index]
    if (target === undefined) return
    setHistory((h) => ({ ...h, index }))
    onUrlChange?.(target)
  }
  const reload = () => setReloadKey((k) => k + 1)

  const errorInfo: WebPreviewError | null =
    typeof error === "string" ? { message: error } : (error ?? null)
  const loading = loadingProp ?? (frameLoading && !errorInfo)
  const empty = !url && srcDoc === undefined

  // Device geometry: the frame keeps the device's logical width and is scaled to fit.
  const pad = device === "desktop" ? 0 : 16
  const widths = { tablet: deviceWidths?.tablet ?? 768, mobile: deviceWidths?.mobile ?? 390 }
  const logicalWidth = device === "desktop" ? stage.width : widths[device]
  const availableWidth = Math.max(0, stage.width - pad * 2)
  const availableHeight = Math.max(0, stage.height - pad * 2 - (device === "desktop" ? 0 : 20))
  const scale =
    device === "desktop" || logicalWidth === 0 ? 1 : Math.min(1, availableWidth / logicalWidth)
  const logicalHeight =
    device === "desktop"
      ? stage.height
      : Math.min(DEVICE_HEIGHT[device], scale > 0 ? availableHeight / scale : DEVICE_HEIGHT[device])

  // Switching device settles the new frame in with a short scale and fade, never a width tween.
  const firstDevice = React.useRef(true)
  React.useEffect(() => {
    if (firstDevice.current) {
      firstDevice.current = false
      return
    }
    const el = screenRef.current
    if (!el) return
    const reduce = prefersReducedMotion()
    el.animate(
      reduce
        ? [{ opacity: 0.4 }, { opacity: 1 }]
        : [
            { opacity: 0.4, transform: "scale(0.97)" },
            { opacity: 1, transform: "scale(1)" },
          ],
      { duration: reduce ? 150 : 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    )
  }, [device])

  const errorCount = logs.filter((l) => l.level === "error").length
  const warnCount = logs.filter((l) => l.level === "warn").length
  const secure = url.startsWith("https://")
  // At rest the field shows where you are, path in ink; focus brings back the full URL to edit.
  const pretty = !editing && draft === url && /^https?:\/\//i.test(url) ? addressParts(url) : null

  return (
    <div
      data-slot="web-preview"
      data-device={device}
      className={cn(
        "bg-chatcn-bg rounded-chatcn-lg shadow-chatcn-sm flex min-h-0 min-w-0 flex-col overflow-hidden",
        className,
      )}
      {...props}
    >
      {/* Toolbar */}
      <div
        data-slot="web-preview-toolbar"
        className="border-chatcn-border flex h-11 shrink-0 items-center gap-1 border-b px-1.5"
      >
        <div className="flex items-center">
          <Tooltip content="Back" side="bottom">
            <Button
              size="icon-sm"
              aria-label="Back"
              disabled={history.index <= 0}
              onClick={() => go(-1)}
            >
              <ArrowLeftIcon className="rtl:-scale-x-100" />
            </Button>
          </Tooltip>
          <Tooltip content="Forward" side="bottom">
            <Button
              size="icon-sm"
              aria-label="Forward"
              disabled={history.index >= history.stack.length - 1}
              onClick={() => go(1)}
            >
              <ArrowRightIcon className="rtl:-scale-x-100" />
            </Button>
          </Tooltip>
          <Tooltip content="Reload" side="bottom">
            <Button size="icon-sm" aria-label="Reload" disabled={empty} onClick={reload}>
              <RotateCwIcon />
            </Button>
          </Tooltip>
        </div>

        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault()
            navigate(draft)
            ;(event.currentTarget.elements.namedItem("url") as HTMLInputElement | null)?.blur()
          }}
        >
          <label
            className={cn(
              "rounded-chatcn-md bg-chatcn-fill text-chatcn-fg-subtle flex h-8 min-w-0 items-center gap-2 px-2.5",
              "ease-chatcn-standard transition-[background-color,box-shadow] duration-150",
              "hover:bg-chatcn-fill-hover focus-within:bg-chatcn-card focus-within:shadow-chatcn-xs focus-within:hover:bg-chatcn-card",
              "[&_svg]:size-3.5 [&_svg]:shrink-0",
            )}
          >
            <span className="sr-only">Address</span>
            {secure ? <LockIcon /> : <GlobeIcon />}
            <span className="relative flex min-w-0 flex-1">
              <input
                name="url"
                value={draft}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                inputMode="url"
                placeholder="localhost:3000…"
                onFocus={(event) => {
                  setEditing(true)
                  event.currentTarget.select()
                }}
                onBlur={() => setEditing(false)}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  // Enter while composing with an IME confirms the composition, not the URL.
                  if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault()
                  if (event.key === "Escape") {
                    setDraft(url)
                    event.currentTarget.blur()
                  }
                }}
                className={cn(
                  "chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle min-w-0 flex-1 truncate bg-transparent outline-none",
                  pretty && "text-transparent",
                )}
              />
              {pretty ? (
                <span
                  aria-hidden="true"
                  data-slot="web-preview-address"
                  className="chatcn-text-13 pointer-events-none absolute inset-0 flex items-center"
                >
                  <span
                    className={cn(
                      "min-w-0 truncate",
                      pretty.path ? "text-chatcn-fg-subtle shrink-[0.5]" : "text-chatcn-fg",
                    )}
                  >
                    {pretty.host}
                  </span>
                  {pretty.path ? (
                    <span className="text-chatcn-fg min-w-0 truncate">{pretty.path}</span>
                  ) : null}
                </span>
              ) : null}
            </span>
          </label>
        </form>

        <div role="radiogroup" aria-label="Device size" className="flex items-center max-sm:hidden">
          {DEVICES.map((d) => (
            <Tooltip key={d.id} content={d.label} side="bottom">
              <Button
                size="icon-sm"
                role="radio"
                aria-checked={device === d.id}
                aria-label={d.label}
                onClick={() => setDevice(d.id)}
                className={cn(device === d.id && "bg-chatcn-fill text-chatcn-fg")}
              >
                {d.icon}
              </Button>
            </Tooltip>
          ))}
        </div>
        {url && /^https?:/.test(url) ? (
          <Tooltip content="Open in new tab" side="bottom">
            <a
              href={url}
              target="_blank"
              rel="noreferrer noopener"
              aria-label="Open in new tab"
              className="chatcn-focus rounded-chatcn-sm text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg grid size-7 place-items-center transition-colors duration-150 [&_svg]:size-3.5"
            >
              <ExternalLinkIcon className="rtl:-scale-x-100" />
            </a>
          </Tooltip>
        ) : null}
        {actions}
      </div>

      {/* Stage */}
      <div
        ref={stageRef}
        data-slot="web-preview-stage"
        className={cn(
          "relative min-h-0 flex-1 overflow-hidden",
          device === "desktop" ? "bg-chatcn-bg" : "bg-chatcn-bg-subtle",
        )}
      >
        <LoadingBar loading={loading && !empty} progress={progress} />

        {empty ? (
          (emptyState ?? (
            <div className="flex size-full flex-col items-center justify-center gap-1 p-6 text-center">
              <p className="chatcn-text-14 text-chatcn-fg font-medium">Nothing to preview yet</p>
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                Enter a URL above, or start the dev server and the preview opens here.
              </p>
            </div>
          ))
        ) : (
          <div
            ref={screenRef}
            data-slot="web-preview-screen"
            className="origin-top"
            // Inline on purpose: the scale math depends on this box being out of flow.
            style={{ position: "absolute", left: "50%", translate: "-50% 0", top: pad }}
          >
            <div
              className={cn(
                "bg-chatcn-bg origin-top overflow-hidden",
                device !== "desktop" && "rounded-chatcn-xl shadow-chatcn-lg",
              )}
              style={{
                width: logicalWidth || "100%",
                height: logicalHeight || "100%",
                transform: scale === 1 ? undefined : `scale(${scale})`,
              }}
            >
              <iframe
                key={reloadKey}
                title={frameTitle}
                src={src}
                srcDoc={srcDoc}
                sandbox={sandbox}
                referrerPolicy="no-referrer"
                onLoad={() => setFrameLoading(false)}
                className={cn("size-full border-0 bg-transparent", errorInfo && "invisible")}
              />
            </div>
          </div>
        )}

        {device !== "desktop" && !empty && stage.width > 0 ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle pointer-events-none absolute inset-x-0 bottom-1 text-center tabular-nums">
            {logicalWidth}
            {" "}×{" "}
            {Math.round(logicalHeight)}
            {scale < 1 ? ` · ${Math.round(scale * 100)}%` : ""}
          </span>
        ) : null}

        {errorInfo ? (
          <div
            role="alert"
            data-slot="web-preview-error"
            className={cn(
              "bg-chatcn-bg absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center",
              // Keep the message clear of the open console.
              consoleOpen && "pb-[calc(min(45%,260px)+1.5rem)]",
            )}
          >
            <CircleAlertIcon className="text-chatcn-fg-subtle size-5" />
            <div className="flex max-w-sm flex-col gap-1">
              <p className="chatcn-text-14 text-chatcn-fg font-medium">
                {errorInfo.title ?? "This page could not load"}
              </p>
              {errorInfo.message ? (
                <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
                  {errorInfo.message}
                </p>
              ) : null}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (onRetry) onRetry()
                else reload()
              }}
            >
              <RotateCwIcon />
              Retry
            </Button>
          </div>
        ) : null}

        <WebPreviewConsole logs={logs} open={consoleOpen} onClear={onClearLogs} id={consoleId} />
      </div>

      {/* Status bar */}
      <div
        data-slot="web-preview-statusbar"
        className="border-chatcn-border flex h-8 shrink-0 items-center gap-2 border-t px-1.5"
      >
        <button
          type="button"
          aria-expanded={consoleOpen}
          aria-controls={consoleId}
          onClick={() => setConsoleOpen(!consoleOpen)}
          className={cn(
            "chatcn-focus rounded-chatcn-sm chatcn-text-12 inline-flex h-6 items-center gap-1.5 px-2 font-medium",
            "ease-chatcn-standard transition-colors duration-150 [&_svg]:size-3.5",
            consoleOpen
              ? "bg-chatcn-fill text-chatcn-fg"
              : "text-chatcn-fg-subtle hover:text-chatcn-fg",
          )}
        >
          <SquareTerminalIcon />
          Console
          {errorCount > 0 ? (
            <span className="text-chatcn-red inline-flex items-center gap-1 tabular-nums">
              <CircleXIcon className="size-3" />
              {errorCount}
              <span className="sr-only">{errorCount === 1 ? "error" : "errors"}</span>
            </span>
          ) : null}
          {warnCount > 0 ? (
            <span className="text-chatcn-fg-muted inline-flex items-center gap-1 tabular-nums">
              <TriangleAlertIcon className="size-3" />
              {warnCount}
              <span className="sr-only">{warnCount === 1 ? "warning" : "warnings"}</span>
            </span>
          ) : null}
          <ChevronUpIcon
            aria-hidden="true"
            className={cn(
              "text-chatcn-fg-subtle ease-chatcn-out transition-transform duration-200 motion-reduce:transition-none",
              consoleOpen && "rotate-180",
            )}
          />
        </button>
        <span
          aria-live="polite"
          className="chatcn-text-12 text-chatcn-fg-subtle ms-auto truncate pe-1.5"
        >
          {errorInfo ? "Failed to load" : loading && !empty ? "Loading…" : ""}
        </span>
      </div>
    </div>
  )
}

export type {
  WebPreviewDevice,
  WebPreviewError,
  WebPreviewLog,
  WebPreviewLogLevel,
  WebPreviewProps,
}
export { normalizeUrl, WebPreview }
