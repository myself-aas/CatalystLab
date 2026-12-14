"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Terminal } from "@/components/ui/chatcn/terminal"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  ChevronUpIcon,
  CircleAlertIcon,
  CircleDotIcon,
  ExternalLinkIcon,
  FolderIcon,
  PlayIcon,
  RotateCwIcon,
  SquareIcon,
  SquareTerminalIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type SandboxStatus = "starting" | "ready" | "stopped" | "error"

interface SandboxPort {
  port: number
  /** What listens there, for example `next dev`. */
  label?: string
  /** Public URL. Shown as a link. */
  url?: string
  /** `starting` while the process binds the port. Default `open`. */
  state?: "open" | "starting"
}

interface SandboxProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Sandbox id or name, set in mono. */
  name: string
  status: SandboxStatus
  /** Replaces the status word, for example "Installing dependencies". */
  statusText?: React.ReactNode
  /** Runtime, region or image, shown under the name. */
  meta?: React.ReactNode
  /** Epoch ms when the sandbox became ready. Drives the uptime counter. */
  readyAt?: number
  /** CPU use from 0 to 1. */
  cpu?: number
  /** Memory in bytes. */
  memory?: { used: number; total: number }
  ports?: SandboxPort[]
  /** Raw log output, escape codes included. Shown in the logs drawer. */
  logs?: string
  logsOpen?: boolean
  defaultLogsOpen?: boolean
  onLogsOpenChange?: (open: boolean) => void
  /** Number of files, shown on the files shortcut. */
  fileCount?: number
  /** Shows the files shortcut. */
  onOpenFiles?: () => void
  onStart?: () => void
  onStop?: () => void
  onRestart?: () => void
  /** Why the sandbox failed, and how to fix it. Shown on `error`. */
  error?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = "\u00a0"

function formatBytes(bytes: number) {
  const mb = bytes / 1024 / 1024
  if (mb < 1024) return `${Math.round(mb)}${NBSP}MB`
  const gb = mb / 1024
  return `${gb < 10 ? Number(gb.toFixed(1)) : Math.round(gb)}${NBSP}GB`
}

function formatUptime(ms: number) {
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}${NBSP}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}${NBSP}m ${s % 60}${NBSP}s`
  return `${Math.floor(m / 60)}${NBSP}h ${m % 60}${NBSP}m`
}

function useUptime(readyAt: number | undefined, active: boolean) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!active || readyAt === undefined) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [active, readyAt])
  return active && readyAt !== undefined ? Math.max(0, (now ?? readyAt) - readyAt) : undefined
}

const STATUS_WORD: Record<SandboxStatus, string> = {
  starting: "Starting",
  ready: "Ready",
  stopped: "Stopped",
  error: "Failed to start",
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

/**
 * One running signal at a time: while the open logs stream with their caret, the mark holds still
 * (a ring with a dot); with the logs folded, the spinner carries the motion.
 */
function StatusMark({ status, streaming = false }: { status: SandboxStatus; streaming?: boolean }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center">
      <span
        key={status === "starting" && streaming ? "streaming" : status}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {status === "starting" && streaming ? (
          <CircleDotIcon aria-hidden="true" className="text-chatcn-fg size-4" />
        ) : status === "starting" ? (
          <Spinner className="text-chatcn-fg" />
        ) : status === "error" ? (
          <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4" />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              status === "ready"
                ? "bg-chatcn-fg"
                : "shadow-[inset_0_0_0_1.5px_var(--chatcn-fg-faint)]",
            )}
          />
        )}
      </span>
    </span>
  )
}

function Meter({
  label,
  value,
  detail,
  fraction,
  placeholder = "Not running",
}: {
  placeholder?: string
  label: string
  value: React.ReactNode
  detail?: React.ReactNode
  fraction: number | undefined
}) {
  const known = fraction !== undefined
  const f = Math.max(0, Math.min(1, fraction ?? 0))
  return (
    <div data-slot="sandbox-meter" className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="chatcn-text-12 text-chatcn-fg-subtle">{label}</span>
        <span className="chatcn-text-12 text-chatcn-fg truncate tabular-nums">
          {known ? value : <span className="text-chatcn-fg-subtle">{placeholder}</span>}
          {known && detail ? <span className="text-chatcn-fg-subtle">{detail}</span> : null}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: native meter cannot be styled the same in every engine */}
      <span
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        // A meter always needs a value; with no reading it reports 0 and says why in words.
        aria-valuenow={known ? Math.round(f * 100) : 0}
        aria-valuetext={known ? undefined : placeholder}
        className="bg-chatcn-fill block h-0.5 overflow-hidden rounded-full"
      >
        <span
          className={cn(
            "block h-full origin-left rounded-full rtl:origin-right",
            "ease-chatcn-out transition-transform duration-300 motion-reduce:transition-none",
            f > 0.9 ? "bg-chatcn-red" : "bg-chatcn-fg",
          )}
          style={{ transform: `scaleX(${f})` }}
        />
      </span>
    </div>
  )
}

function PortRow({ port }: { port: SandboxPort }) {
  const starting = port.state === "starting"
  return (
    <li
      data-slot="sandbox-port"
      className="flex h-8 min-w-0 items-center gap-3 pointer-coarse:h-11"
    >
      <span className="chatcn-text-13 text-chatcn-fg w-12 shrink-0 font-mono font-medium tabular-nums">
        {port.port}
      </span>
      <span className="chatcn-text-13 text-chatcn-fg-subtle w-24 shrink-0 truncate">
        {port.label}
      </span>
      {starting ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle inline-flex items-center gap-1.5">
          <Spinner />
          Binding
        </span>
      ) : port.url ? (
        <a
          href={port.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            "chatcn-focus rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-muted group/link inline-flex min-w-0 items-center gap-1 font-mono",
            "hover:text-chatcn-fg decoration-chatcn-border-strong underline-offset-2 hover:underline",
          )}
        >
          <span className="truncate">{port.url.replace(/^https?:\/\//, "")}</span>
          <ExternalLinkIcon
            aria-hidden="true"
            className="size-3 shrink-0 opacity-60 group-hover/link:opacity-100"
          />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : (
        <span className="chatcn-text-12 text-chatcn-fg-subtle">Private</span>
      )}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Sandbox
 * -----------------------------------------------------------------------------------------------*/

function Sandbox({
  name,
  status,
  statusText,
  meta,
  readyAt,
  cpu,
  memory,
  ports = [],
  logs,
  logsOpen: logsOpenProp,
  defaultLogsOpen = false,
  onLogsOpenChange,
  fileCount,
  onOpenFiles,
  onStart,
  onStop,
  onRestart,
  error,
  className,
  ...props
}: SandboxProps) {
  const [logsOpenState, setLogsOpenState] = React.useState(defaultLogsOpen)
  const logsOpen = logsOpenProp ?? logsOpenState
  const setLogsOpen = (next: boolean) => {
    if (logsOpenProp === undefined) setLogsOpenState(next)
    onLogsOpenChange?.(next)
  }

  const live = status === "ready" || status === "starting"
  const uptime = useUptime(readyAt, status === "ready")
  const logLines = logs ? logs.split("\n").filter(Boolean).length : 0

  return (
    <div
      data-slot="sandbox"
      data-sandbox-state={status}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg flex flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="chatcn-text-14 truncate font-mono font-medium">{name}</span>
          </div>
          <div className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5">
            <StatusMark status={status} streaming={logsOpen && Boolean(logs)} />
            <span
              aria-live="polite"
              className={cn(
                "truncate",
                status === "error" ? "text-chatcn-red" : "text-chatcn-fg-muted",
              )}
            >
              {statusText ?? STATUS_WORD[status]}
            </span>
            {uptime !== undefined ? (
              <span className="shrink-0 tabular-nums">{`up ${formatUptime(uptime)}`}</span>
            ) : null}
            {meta ? (
              <>
                <span aria-hidden="true" className="text-chatcn-fg-faint">
                  ·
                </span>
                <span className="truncate">{meta}</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onRestart && status === "ready" ? (
            <Tooltip content="Restart">
              <Button
                size="icon-sm"
                aria-label="Restart sandbox"
                onClick={onRestart}
                className="pointer-coarse:size-11"
              >
                <RotateCwIcon />
              </Button>
            </Tooltip>
          ) : null}
          {live && onStop ? (
            <Button size="sm" variant="outline" onClick={onStop} className="pointer-coarse:h-11">
              <SquareIcon />
              Stop
            </Button>
          ) : !live && onStart ? (
            <Button size="sm" variant="outline" onClick={onStart} className="pointer-coarse:h-11">
              <PlayIcon />
              {status === "error" ? "Start again" : "Start"}
            </Button>
          ) : null}
        </div>
      </div>

      {status === "error" && error ? (
        <div
          role="alert"
          className="chatcn-text-13 text-chatcn-fg-muted border-chatcn-border/70 border-t px-4 py-3 text-pretty"
        >
          {error}
        </div>
      ) : null}

      {/* Resources */}
      <div className="border-chatcn-border/70 grid grid-cols-2 gap-6 border-t px-4 py-3.5">
        <Meter
          label="CPU"
          fraction={status === "ready" ? cpu : undefined}
          placeholder={status === "starting" ? "Waiting" : undefined}
          value={`${Math.round((cpu ?? 0) * 100)}%`}
        />
        <Meter
          label="Memory"
          fraction={status === "ready" && memory ? memory.used / memory.total : undefined}
          placeholder={status === "starting" ? "Waiting" : undefined}
          value={memory ? formatBytes(memory.used) : ""}
          detail={memory ? ` of ${formatBytes(memory.total)}` : undefined}
        />
      </div>

      {/* Ports */}
      <div className="border-chatcn-border/70 flex flex-col gap-1 border-t px-4 pt-3 pb-2">
        <h4 className="chatcn-text-12 text-chatcn-fg-subtle">Ports</h4>
        {ports.length > 0 && live ? (
          <ul aria-label="Open ports">
            {ports.map((port) => (
              <PortRow key={port.port} port={port} />
            ))}
          </ul>
        ) : (
          <p className="chatcn-text-13 text-chatcn-fg-subtle flex h-8 items-center">
            {status === "starting"
              ? "No open ports yet"
              : status === "ready"
                ? "Nothing is listening"
                : "Start the sandbox to open ports"}
          </p>
        )}
      </div>

      {/* Footer: logs drawer and files shortcut */}
      <Collapsible.Root open={logsOpen} onOpenChange={setLogsOpen}>
        <div className="border-chatcn-border/70 flex h-10 items-center gap-1 border-t px-2">
          <Collapsible.Trigger
            disabled={logs === undefined}
            className={cn(
              "group/logs chatcn-focus rounded-chatcn-sm chatcn-text-13 text-chatcn-fg-muted inline-flex h-7 items-center gap-1.5 px-2 pointer-coarse:h-11",
              "hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
              "data-[panel-open]:text-chatcn-fg disabled:pointer-events-none disabled:opacity-50",
            )}
          >
            <SquareTerminalIcon aria-hidden="true" className="size-3.5" />
            Logs
            {logLines > 0 ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">{logLines}</span>
            ) : null}
            <ChevronUpIcon
              aria-hidden="true"
              className={cn(
                "text-chatcn-fg-subtle size-3.5 rotate-180",
                "ease-chatcn-out transition-transform duration-200 motion-reduce:transition-none",
                "group-data-[panel-open]/logs:rotate-0",
              )}
            />
          </Collapsible.Trigger>
          <span className="flex-1" />
          {onOpenFiles ? (
            <Button
              size="sm"
              onClick={onOpenFiles}
              disabled={status !== "ready"}
              className="pointer-coarse:h-11"
            >
              <FolderIcon />
              Files
              {fileCount !== undefined ? (
                <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
                  {fileCount.toLocaleString()}
                </span>
              ) : null}
            </Button>
          ) : null}
        </div>
        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          {/* Full bleed under a hairline: the logs are part of this card, not a card inside it. */}
          <div className="border-chatcn-border/70 border-t">
            <Terminal
              hideHeader
              text={logs ?? ""}
              running={status === "starting"}
              height={200}
              aria-label={`${name} logs`}
              className="rounded-none! shadow-none! [&>section]:px-4"
            />
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </div>
  )
}

export type { SandboxPort, SandboxProps, SandboxStatus }
export { Sandbox }
