"use client"

import * as React from "react"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { ChevronRightIcon, CircleXIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type StackFrameKind = "app" | "dependency" | "internal"

interface StackFrame {
  /** Function name, `<anonymous>` when there is none. */
  fn?: string
  file?: string
  line?: number
  column?: number
  async?: boolean
  kind: StackFrameKind
  /** Package name for dependency frames, read from the `node_modules` path. */
  pkg?: string
  /** The original line. */
  raw: string
}

interface ParsedStack {
  name?: string
  message?: string
  frames: StackFrame[]
}

interface StackTraceProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** A raw stack (`error.stack`). V8 (Node, Chrome) and Firefox/Safari formats are parsed. */
  trace: string
  /** Override the error name read from the first line. */
  name?: string
  /** Override the error message read from the first lines. */
  message?: React.ReactNode
  /** Project root, stripped from paths so `src/lib/stripe.ts` reads instead of the full path. */
  appRoot?: string
  /** Decide which frames are yours. Default: anything outside `node_modules` and runtime internals. */
  isAppFrame?: (frame: StackFrame) => boolean
  /** Link for a frame, for example `vscode://file/${file}:${line}:${column}`. */
  getFrameHref?: (frame: StackFrame) => string | undefined
  /** Called when a frame location is clicked. Use instead of links to open an editor panel. */
  onFrameClick?: (frame: StackFrame) => void
  /** Open every folded group of dependency frames. Default false. */
  defaultExpanded?: boolean
  /** `card` has its own surface and header. `compact` is just the frames, for embedding. */
  variant?: "card" | "compact"
}

/* -------------------------------------------------------------------------------------------------
 * Parsing
 * -----------------------------------------------------------------------------------------------*/

const V8_FRAME = /^\s*at\s+(?:(async)\s+)?(?:(.*?)\s+\((.*)\)|(.*))\s*$/
const GECKO_FRAME = /^\s*(.*?)@(.*?)(?::(\d+))?(?::(\d+))?\s*$/
const LOCATION = /^(.*?):(\d+)(?::(\d+))?$/

function classify(file: string | undefined): { kind: StackFrameKind; pkg?: string } {
  if (!file) return { kind: "internal" }
  if (/^(node:|internal\/)/.test(file)) return { kind: "internal", pkg: "node" }
  if (/^(native|<anonymous>)/.test(file)) return { kind: "internal", pkg: "runtime" }
  const nm = file.match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/)
  if (nm) return { kind: "dependency", pkg: nm[1] }
  return { kind: "app" }
}

function splitLocation(location: string) {
  const clean = location
    .replace(/^file:\/\//, "")
    .replace(/^webpack-internal:\/\/\/(\([^)]*\)\/)?/, "")
  const m = clean.match(LOCATION)
  if (!m) return { file: clean || undefined }
  return { file: m[1], line: Number(m[2]), column: m[3] ? Number(m[3]) : undefined }
}

/** Parses `error.stack` text into a name, message and frames. */
function parseStackTrace(trace: string): ParsedStack {
  const lines = trace.replace(/\r\n/g, "\n").split("\n")
  const frames: StackFrame[] = []
  const head: string[] = []
  for (const raw of lines) {
    const v8 = raw.match(V8_FRAME)
    if (v8) {
      const location = v8[3] ?? v8[4] ?? ""
      const fn = v8[2]?.replace(/^new\s+/, "new ")
      const loc = splitLocation(location)
      frames.push({
        fn: fn || undefined,
        async: v8[1] === "async",
        raw: raw.trim(),
        ...loc,
        ...classify(loc.file),
      })
      continue
    }
    // Firefox and Safari: `fn@url:line:col`, no spaces before the location.
    const gecko = /^[^\s@]*@\S+:\d+/.test(raw.trim()) ? raw.trim().match(GECKO_FRAME) : null
    if (gecko) {
      const loc = splitLocation(
        `${gecko[2]}${gecko[3] ? `:${gecko[3]}` : ""}${gecko[4] ? `:${gecko[4]}` : ""}`,
      )
      frames.push({ fn: gecko[1] || undefined, raw: raw.trim(), ...loc, ...classify(loc.file) })
      continue
    }
    if (frames.length === 0 && raw.trim()) head.push(raw)
  }
  const first = head.join("\n")
  const m = first.match(/^([\w$.]*(?:Error|Exception|Warning)|[A-Z][\w$]*):\s?([\s\S]*)$/)
  return m ? { name: m[1], message: m[2], frames } : { message: first || undefined, frames }
}

/* -------------------------------------------------------------------------------------------------
 * Frames
 * -----------------------------------------------------------------------------------------------*/

function displayPath(file: string, appRoot?: string) {
  let path = file
  if (appRoot) {
    const root = appRoot.endsWith("/") ? appRoot : `${appRoot}/`
    if (path.startsWith(root)) path = path.slice(root.length)
  }
  // Long dependency paths keep only what follows the package folder.
  const nm = path.lastIndexOf("node_modules/")
  if (nm >= 0) path = path.slice(nm + "node_modules/".length)
  return path
}

function Location({
  frame,
  appRoot,
  getFrameHref,
  onFrameClick,
}: Pick<StackTraceProps, "appRoot" | "getFrameHref" | "onFrameClick"> & { frame: StackFrame }) {
  if (!frame.file) return null
  const path = displayPath(frame.file, appRoot)
  const slash = path.lastIndexOf("/")
  const dir = slash >= 0 ? path.slice(0, slash + 1) : ""
  const base = slash >= 0 ? path.slice(slash + 1) : path
  const position = `${frame.line !== undefined ? `:${frame.line}` : ""}${frame.column !== undefined ? `:${frame.column}` : ""}`
  const text = `${path}${position}`
  // The file and line are what you open, so they never cut: the folder gives way from its start
  // ("…/lib/stripe.ts:42:31"), its inner run isolated so slashes keep their order.
  const parts = (
    <>
      {dir ? (
        <span className="text-chatcn-fg-subtle min-w-[2ch] truncate [direction:rtl]">
          <span className="[direction:ltr] [unicode-bidi:isolate]">{dir}</span>
        </span>
      ) : null}
      <span className="flex max-w-full min-w-0 shrink-0">
        <span className="min-w-0 truncate">{base}</span>
        {position ? (
          <span className="text-chatcn-fg-subtle shrink-0 tabular-nums">{position}</span>
        ) : null}
      </span>
    </>
  )
  const linkClass = cn(
    "chatcn-focus rounded-chatcn-xs flex min-w-0 underline-offset-2",
    "decoration-chatcn-border-strong hover:text-chatcn-fg hover:underline",
  )
  const link = getFrameHref?.(frame)
  if (link) {
    return (
      <a
        href={link}
        aria-label={text}
        className={linkClass}
        onClick={() => onFrameClick?.(frame)}
        title={frame.file}
      >
        {parts}
      </a>
    )
  }
  if (onFrameClick) {
    return (
      <button
        type="button"
        aria-label={text}
        className={cn(linkClass, "text-start")}
        onClick={() => onFrameClick(frame)}
        title={frame.file}
      >
        {parts}
      </button>
    )
  }
  return (
    <span className="flex min-w-0" title={frame.file}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="flex min-w-0">
        {parts}
      </span>
    </span>
  )
}

function FrameRow({
  frame,
  origin,
  ...rest
}: Pick<StackTraceProps, "appRoot" | "getFrameHref" | "onFrameClick"> & {
  frame: StackFrame
  origin?: boolean
}) {
  const app = frame.kind === "app"
  return (
    <li
      data-slot="stack-trace-frame"
      data-frame-kind={frame.kind}
      data-origin={origin ? "" : undefined}
      className={cn(
        // Frames start on the message's column (14 px inset + 16 px glyph column + 10 px gap).
        "relative flex min-h-7 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1 ps-10 pe-3.5",
        origin && "bg-chatcn-fill",
      )}
    >
      {origin ? (
        <span aria-hidden="true" className="bg-chatcn-fg absolute inset-y-0 start-0 w-0.5" />
      ) : null}
      <span
        className={cn(
          "shrink-0 font-mono",
          app ? "text-chatcn-fg font-medium" : "text-chatcn-fg-subtle",
        )}
      >
        {frame.async ? <span className="text-chatcn-fg-subtle font-normal">async </span> : null}
        {frame.fn ?? "<anonymous>"}
      </span>
      <span
        className={cn(
          "flex min-w-0 flex-1 font-mono",
          app ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
        )}
      >
        <Location frame={frame} {...rest} />
      </span>
      {origin ? <span className="sr-only">Where the error was thrown</span> : null}
    </li>
  )
}

type Group =
  | { type: "app"; frame: StackFrame; index: number }
  | { type: "folded"; frames: StackFrame[]; key: string }

function groupFrames(frames: StackFrame[]): Group[] {
  const groups: Group[] = []
  frames.forEach((frame, index) => {
    if (frame.kind === "app") {
      groups.push({ type: "app", frame, index })
      return
    }
    const last = groups.at(-1)
    if (last?.type === "folded") last.frames.push(frame)
    else groups.push({ type: "folded", frames: [frame], key: `f${index}` })
  })
  return groups
}

function foldedLabel(frames: StackFrame[]) {
  const pkgs = [...new Set(frames.map((f) => f.pkg).filter(Boolean))]
  const count = `${frames.length} ${frames.length === 1 ? "frame" : "frames"}`
  if (pkgs.length === 0) return count
  const names =
    pkgs.length > 2 ? `${pkgs.slice(0, 2).join(", ")} and ${pkgs.length - 2} more` : pkgs.join(", ")
  return `${count} from ${names}`
}

function FoldedFrames({
  frames,
  defaultOpen,
  ...rest
}: Pick<StackTraceProps, "appRoot" | "getFrameHref" | "onFrameClick"> & {
  frames: StackFrame[]
  defaultOpen: boolean
}) {
  const [open, setOpen] = React.useState(defaultOpen)
  const id = React.useId()
  return (
    <li data-slot="stack-trace-folded">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "chatcn-text-12 text-chatcn-fg-subtle hover:text-chatcn-fg-muted flex h-7 w-full items-center gap-2.5 ps-3.5 pe-3.5 text-start",
          "focus-visible:outline-chatcn-accent outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
        )}
      >
        {/* The chevron sits in the same 16 px column as the error glyph above. */}
        <span className="grid size-4 shrink-0 place-items-center">
          <ChevronRightIcon
            aria-hidden="true"
            className={cn("size-3.5 rtl:-scale-x-100", open && "rotate-90 rtl:-rotate-90")}
          />
        </span>
        <span className="truncate">{foldedLabel(frames)}</span>
      </button>
      {open ? (
        <ul id={id} className="chatcn-text-12">
          {frames.map((frame, i) => (
            <FrameRow key={i} frame={frame} {...rest} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * StackTrace
 * -----------------------------------------------------------------------------------------------*/

function StackTrace({
  trace,
  name: nameProp,
  message: messageProp,
  appRoot,
  isAppFrame,
  getFrameHref,
  onFrameClick,
  defaultExpanded = false,
  variant = "card",
  className,
  ...props
}: StackTraceProps) {
  const parsed = React.useMemo(() => {
    const p = parseStackTrace(trace)
    if (!isAppFrame) return p
    return {
      ...p,
      frames: p.frames.map((f) => ({
        ...f,
        kind: isAppFrame(f)
          ? ("app" as const)
          : f.kind === "app"
            ? ("dependency" as const)
            : f.kind,
      })),
    }
  }, [trace, isAppFrame])

  const name = nameProp ?? parsed.name
  const message = messageProp ?? parsed.message
  const groups = groupFrames(parsed.frames)
  const origin = parsed.frames.findIndex((f) => f.kind === "app")
  const shared = { appRoot, getFrameHref, onFrameClick }
  const card = variant === "card"

  const list =
    parsed.frames.length === 0 ? (
      <p className="chatcn-text-12 text-chatcn-fg-subtle py-2 ps-10 pe-3.5">No stack frames</p>
    ) : (
      <ol aria-label="Stack frames" className="chatcn-text-12 py-1">
        {groups.map((group) =>
          group.type === "app" ? (
            <FrameRow
              key={`a${group.index}`}
              frame={group.frame}
              origin={group.index === origin}
              {...shared}
            />
          ) : (
            <FoldedFrames
              key={group.key}
              frames={group.frames}
              defaultOpen={defaultExpanded || origin < 0}
              {...shared}
            />
          ),
        )}
      </ol>
    )

  if (!card) {
    return (
      <div
        data-slot="stack-trace"
        data-variant="compact"
        className={cn("min-w-0", className)}
        {...props}
      >
        {list}
      </div>
    )
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls
    <div
      data-slot="stack-trace"
      data-variant="card"
      role="group"
      aria-label={name ? `${name} stack trace` : "Stack trace"}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div className="border-chatcn-border/70 flex items-start gap-2.5 border-b py-3 ps-3.5 pe-2">
        <CircleXIcon aria-hidden="true" className="text-chatcn-red mt-0.5 size-4 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {name ? <span className="chatcn-text-13 text-chatcn-red font-medium">{name}</span> : null}
          {message ? (
            <p className="chatcn-text-13 text-chatcn-fg font-mono [overflow-wrap:anywhere] whitespace-pre-wrap">
              {message}
            </p>
          ) : null}
        </div>
        <CopyButton
          size="icon-xs"
          label="Copy stack trace"
          value={trace}
          className="-mt-0.5 pointer-coarse:size-11"
        />
      </div>
      {list}
    </div>
  )
}

export type { ParsedStack, StackFrame, StackFrameKind, StackTraceProps }
export { parseStackTrace, StackTrace }
