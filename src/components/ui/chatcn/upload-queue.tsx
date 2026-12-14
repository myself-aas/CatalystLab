"use client"

import * as React from "react"
import {
  Attachment,
  AttachmentList,
  type FileKind,
  fileKind,
  formatBytes,
} from "@/components/ui/chatcn/attachment"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { useChatcnMiddleTruncate } from "@/hooks/use-chatcn-middle-truncate"
import {
  ChevronsDownUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleStopIcon,
  FileArchiveIcon,
  FileCodeIcon,
  FileHeadphoneIcon,
  FileIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoCameraIcon,
  ListIcon,
  RotateCcwIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type UploadQueueStatus = "queued" | "uploading" | "processing" | "done" | "failed" | "canceled"

interface UploadQueueFile {
  id: string
  name: string
  /** Bytes. */
  size: number
  /** MIME type. Picks the icon together with the extension. */
  type?: string
  status: UploadQueueStatus
  /** 0 to 1 while `uploading`. */
  progress?: number
  /** Current transfer rate from your uploader. Measured from `progress` when omitted. */
  bytesPerSecond?: number
  /** Why the upload failed. Say how to fix it: "Larger than 50 MB. Split the file and try again." */
  error?: React.ReactNode
  /** Label while `processing`. Defaults to "Processing". */
  processingLabel?: string
  /** Image preview for the attached row. */
  previewUrl?: string
}

interface UploadQueueProps extends Omit<React.ComponentProps<"div">, "title"> {
  files: UploadQueueFile[]
  /** Shows a cancel button on queued and uploading files. */
  onCancel?: (id: string) => void
  /** Shows Cancel all in the header while anything is queued or uploading. */
  onCancelAll?: () => void
  /** Shows Retry on failed and canceled files. */
  onRetry?: (id: string) => void
  /** Shows Remove on settled files and on the attached chips. */
  onRemove?: (id: string) => void
  /** Replaces the header title. */
  title?: React.ReactNode
  /**
   * Once every file is done, the queue folds into a row of attachment chips. Default true.
   * `expanded` keeps the details open; the row has a button to reopen them.
   */
  collapseWhenDone?: boolean
  expanded?: boolean
  defaultExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  /** How long the finished list stays before folding, so the last check registers. Default 800 ms. */
  collapseDelay?: number
  /** Height of the file list before it scrolls. Number means px. Default 320. */
  maxHeight?: number | string
  /** `card` draws its own surface; `plain` sits inside yours. */
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

const KIND_ICON: Record<FileKind, React.ComponentType<{ className?: string }>> = {
  image: FileImageIcon,
  code: FileCodeIcon,
  sheet: FileSpreadsheetIcon,
  archive: FileArchiveIcon,
  video: FileVideoCameraIcon,
  audio: FileHeadphoneIcon,
  text: FileTextIcon,
  file: FileIcon,
}

const clamp01 = (n: number | undefined) => Math.min(1, Math.max(0, n ?? 0))

const UNITS = ["B", "KB", "MB", "GB", "TB"]

/** `31.4 of 96.0 MB`: both numbers in the unit of the total, so the pair reads at a glance. */
function formatBytesOf(done: number, total: number) {
  let unit = 0
  let scale = 1
  while (total / scale >= 1000 && unit < UNITS.length - 1) {
    scale *= 1000
    unit += 1
  }
  const fmt = (n: number) => {
    const v = n / scale
    return unit === 0 ? String(Math.round(v)) : v.toFixed(1)
  }
  return `${fmt(done)} of ${fmt(total)}${NBSP}${UNITS[unit]}`
}

/** `3.4 MB/s`. */
function formatSpeed(bytesPerSecond: number) {
  return `${formatBytes(Math.max(0, bytesPerSecond))}/s`
}

/**
 * Time left, rounded more coarsely as it grows so it settles instead of flickering:
 * whole seconds under 10 s, steps of 5 s under a minute, 10 s under 10 minutes, then minutes.
 */
function formatTimeLeft(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return ""
  if (seconds < 1.5) return "Almost done"
  if (seconds < 10) return `${Math.ceil(seconds)}${NBSP}s left`
  if (seconds < 60) return `${Math.min(55, Math.ceil(seconds / 5) * 5)}${NBSP}s left`
  if (seconds < 600) {
    const rounded = Math.ceil(seconds / 10) * 10
    const m = Math.floor(rounded / 60)
    const s = rounded % 60
    return s === 0 ? `${m}${NBSP}m left` : `${m}${NBSP}m ${s}${NBSP}s left`
  }
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}${NBSP}m left`
  const h = Math.floor(seconds / 3600)
  return `${h}${NBSP}h ${Math.ceil((seconds % 3600) / 60)}${NBSP}m left`
}

/**
 * The name truncates in the middle, flush around the ellipsis, and the extension never does:
 * `subscriptions_20…q1.csv`. It keeps its own direction and hugs the start of the row, so a
 * Latin name in a right-to-left page still starts at the right edge and reads left to right.
 */
function FileName({ name, className }: { name: string; className?: string }) {
  const fit = useChatcnMiddleTruncate(name)
  return (
    <span
      ref={fit.ref}
      title={fit.title}
      data-slot="upload-queue-name"
      className={cn("block min-w-0 overflow-hidden whitespace-nowrap", className)}
    >
      <span ref={fit.textRef} style={fit.textStyle} aria-hidden="true" dir="auto">
        {fit.text}
      </span>
      <span dir="auto" className="block h-0 overflow-hidden">
        {name}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Rates: smoothed and shown at most once a second, so speed and time left never jitter.
 * -----------------------------------------------------------------------------------------------*/

interface RateSample {
  bytes: number
  t: number
  ema?: number
}

function useUploadRates(files: UploadQueueFile[]) {
  const samples = React.useRef(new Map<string, RateSample>())
  const shownAt = React.useRef(0)
  const latest = React.useRef<Record<string, number>>({})
  const [rates, setRates] = React.useState<Record<string, number>>({})

  React.useEffect(() => {
    const now = performance.now()
    const live = new Set<string>()
    let fresh = false
    for (const file of files) {
      if (file.status !== "uploading") continue
      live.add(file.id)
      const bytes = clamp01(file.progress) * file.size
      const prev = samples.current.get(file.id)
      let sample = file.bytesPerSecond
      if (sample === undefined && prev) {
        // Re-renders without new bytes carry no information; keep the last sample point.
        if (bytes === prev.bytes || now - prev.t < 50) continue
        sample = ((bytes - prev.bytes) / (now - prev.t)) * 1000
      }
      const ema =
        sample === undefined || sample < 0
          ? prev?.ema
          : prev?.ema === undefined
            ? sample
            : prev.ema * 0.8 + sample * 0.2
      samples.current.set(file.id, { bytes, t: now, ema })
      if (ema !== undefined) {
        if (latest.current[file.id] === undefined) fresh = true
        latest.current[file.id] = ema
      }
    }
    for (const id of samples.current.keys()) {
      if (!live.has(id)) {
        samples.current.delete(id)
        delete latest.current[id]
        fresh = true
      }
    }
    if (fresh || now - shownAt.current >= 1000) {
      shownAt.current = now
      setRates({ ...latest.current })
    }
  }, [files])

  return rates
}

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

function ProgressBar({
  value,
  label,
  valueText,
  className,
}: {
  value: number
  label: string
  valueText?: string
  className?: string
}) {
  const pct = Math.round(clamp01(value) * 100)
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={valueText ?? `${pct}%`}
      data-slot="upload-queue-progress"
      className={cn("bg-chatcn-fill-active h-1 overflow-hidden rounded-full", className)}
    >
      <div
        className={cn(
          "bg-chatcn-accent h-full w-full origin-left rounded-full rtl:origin-right",
          // Linear: progress maps to bytes, not to a feeling.
          "transition-transform duration-200 ease-linear motion-reduce:transition-none",
        )}
        style={{ transform: `scaleX(${clamp01(value)})` }}
      />
    </div>
  )
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label}>
      <Button
        size="icon-sm"
        aria-label={label}
        onClick={onClick}
        className="text-chatcn-fg-subtle pointer-coarse:size-11"
      >
        {children}
      </Button>
    </Tooltip>
  )
}

/** Header glyph, swapped with the kit's blur crossfade. */
function QueueGlyph({ tone }: { tone: "active" | "done" | "failed" | "canceled" }) {
  const glyph =
    tone === "active" ? (
      <Spinner className="size-4" />
    ) : tone === "done" ? (
      <CircleCheckIcon />
    ) : tone === "failed" ? (
      <CircleAlertIcon />
    ) : (
      <CircleStopIcon />
    )
  return (
    <span
      className={cn(
        "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
        tone === "active"
          ? "text-chatcn-blue"
          : tone === "done"
            ? "text-chatcn-green"
            : tone === "failed"
              ? "text-chatcn-red"
              : "text-chatcn-fg-subtle",
      )}
    >
      <span
        key={tone}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyph}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Row
 * -----------------------------------------------------------------------------------------------*/

interface UploadQueueItemProps extends Omit<React.ComponentProps<"li">, "onCancel"> {
  file: UploadQueueFile
  /** Smoothed bytes per second while uploading. */
  rate?: number
  /** Only one processing label per queue shimmers. */
  shimmer?: boolean
  /** Fade in: true for files added after the list first rendered. */
  entering?: boolean
  onCancel?: (id: string) => void
  onRetry?: (id: string) => void
  onRemove?: (id: string) => void
}

/** One file: type icon, name with its extension kept, size, progress, speed and time left. */
function UploadQueueItem({
  file,
  rate,
  shimmer = false,
  entering = false,
  onCancel,
  onRetry,
  onRemove,
  className,
  ...props
}: UploadQueueItemProps) {
  const { status, name, size } = file
  const Icon = KIND_ICON[fileKind(name, file.type)]
  const progress = clamp01(file.progress)
  const pct = Math.round(progress * 100)
  const left = rate && rate > 0 ? ((1 - progress) * size) / rate : undefined
  const settled = status === "done" || status === "failed" || status === "canceled"

  const sizeText = status === "uploading" ? formatBytesOf(progress * size, size) : formatBytes(size)

  let line: React.ReactNode
  if (status === "uploading") {
    // Narrow queues keep the time left and drop the speed, so the bar keeps a useful length.
    const speed =
      rate && rate > 0 ? (
        <>
          <span className="hidden @sm/upload-queue:inline">{formatSpeed(rate)}, </span>
          {formatTimeLeft(left ?? 0)}
        </>
      ) : (
        `${pct}%`
      )
    line = (
      <>
        <ProgressBar
          value={progress}
          label={`Uploading ${name}`}
          valueText={left !== undefined ? `${pct}%, ${formatTimeLeft(left)}` : `${pct}%`}
          className="min-w-8 flex-1"
        />
        <span dir="ltr" className="text-chatcn-fg-subtle shrink-0 tabular-nums">
          {speed}
        </span>
      </>
    )
  } else if (status === "processing") {
    const label = file.processingLabel ?? "Processing"
    line = shimmer ? (
      <ShimmerText className="truncate">{label}</ShimmerText>
    ) : (
      <span className="text-chatcn-fg-subtle truncate">{label}</span>
    )
  } else if (status === "failed") {
    line = (
      <span className="text-chatcn-red line-clamp-2 text-pretty">
        {file.error ?? "Upload failed. Check your connection and retry."}
      </span>
    )
  } else {
    line = (
      <span className="text-chatcn-fg-subtle truncate">
        {status === "queued" ? "Queued" : status === "canceled" ? "Canceled" : "Uploaded"}
      </span>
    )
  }

  return (
    <li
      data-slot="upload-queue-item"
      data-upload-state={status}
      className={cn(
        "grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2.5 py-2 ps-3.5 pe-2",
        entering && "motion-safe:animate-[chatcn-rise_150ms_var(--chatcn-ease-out)]",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "row-span-2 grid size-4 place-items-center self-start pt-0.5 [&_svg]:size-4",
          status === "canceled" || status === "queued"
            ? "text-chatcn-fg-subtle"
            : "text-chatcn-fg-muted",
        )}
        // Keeps the glyph on the name's line height: 20 px line, 16 px icon.
        style={{ height: "1.25rem" }}
      >
        <Icon aria-hidden="true" />
      </span>

      <span className="chatcn-text-13 flex min-w-0 items-baseline gap-3">
        <FileName
          name={name}
          className={cn(
            "flex-1 font-medium",
            status === "canceled" ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
          )}
        />
        <span dir="ltr" className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
          {sizeText}
        </span>
      </span>

      <span className="col-start-3 row-span-2 row-start-1 flex items-center gap-0.5">
        {/* Room for two actions on every row, so sizes and actions line up in columns. */}
        <span className="flex min-w-14.5 items-center justify-end gap-0.5">
          {(status === "queued" || status === "uploading") && onCancel ? (
            <IconAction label={`Cancel ${name}`} onClick={() => onCancel(file.id)}>
              <XIcon />
            </IconAction>
          ) : null}
          {(status === "failed" || status === "canceled") && onRetry ? (
            <IconAction label={`Retry ${name}`} onClick={() => onRetry(file.id)}>
              <RotateCcwIcon />
            </IconAction>
          ) : null}
          {settled && onRemove ? (
            <IconAction label={`Remove ${name}`} onClick={() => onRemove(file.id)}>
              <XIcon />
            </IconAction>
          ) : null}
        </span>
        {/* One fixed-width status slot on every row, so actions line up in a column. */}
        <span
          data-slot="upload-queue-status"
          // Below 384 px the row's own line already says Processing, Uploaded or the error, so
          // the glyph gives its 28 px back to the file name.
          className={cn(
            "hidden size-7 shrink-0 place-items-center @sm/upload-queue:grid [&_svg]:size-4",
            status === "processing"
              ? "text-chatcn-blue"
              : status === "done"
                ? "text-chatcn-green"
                : "text-chatcn-red",
          )}
        >
          {status === "processing" || status === "done" || status === "failed" ? (
            <span
              key={status}
              className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
            >
              {status === "processing" ? (
                <Spinner label={`Processing ${name}`} className="size-4" />
              ) : status === "done" ? (
                <CircleCheckIcon aria-label="Uploaded" role="img" />
              ) : (
                <CircleAlertIcon aria-label="Failed" role="img" />
              )}
            </span>
          ) : null}
        </span>
      </span>

      <span className="chatcn-text-12 col-start-2 flex min-h-4 min-w-0 items-center gap-2.5">
        {line}
      </span>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Summary
 * -----------------------------------------------------------------------------------------------*/

function summarize(files: UploadQueueFile[], rates: Record<string, number>) {
  const count = (s: UploadQueueStatus) => files.filter((f) => f.status === s).length
  const queued = count("queued")
  const uploading = count("uploading")
  const processing = count("processing")
  const done = count("done")
  const failed = count("failed")
  const canceled = count("canceled")
  const counted = files.filter((f) => f.status !== "canceled")
  const total = counted.reduce((sum, f) => sum + f.size, 0)
  const sent = counted.reduce(
    (sum, f) =>
      sum +
      (f.status === "done" || f.status === "processing"
        ? f.size
        : f.status === "uploading"
          ? clamp01(f.progress) * f.size
          : 0),
    0,
  )
  const waiting = files
    .filter((f) => f.status === "queued" || f.status === "uploading")
    .reduce((sum, f) => sum + (1 - clamp01(f.progress)) * f.size, 0)
  const speed = files.reduce(
    (sum, f) => sum + (f.status === "uploading" ? (rates[f.id] ?? 0) : 0),
    0,
  )
  return {
    queued,
    uploading,
    processing,
    done,
    failed,
    canceled,
    total,
    sent,
    transferring: queued + uploading > 0,
    active: queued + uploading + processing > 0,
    left: speed > 0 ? waiting / speed : undefined,
    counted: counted.length,
  }
}

const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`

/* -------------------------------------------------------------------------------------------------
 * UploadQueue
 * -----------------------------------------------------------------------------------------------*/

/**
 * Several uploads at once: an overall header with total progress, time left and Cancel all, then
 * one row per file. When every file is done the queue folds into a row of attachment chips, with
 * a button to bring the details back.
 */
function UploadQueue({
  files,
  onCancel,
  onCancelAll,
  onRetry,
  onRemove,
  title,
  collapseWhenDone = true,
  expanded: expandedProp,
  defaultExpanded,
  onExpandedChange,
  collapseDelay = 800,
  maxHeight = 320,
  variant = "card",
  className,
  ...props
}: UploadQueueProps) {
  const rates = useUploadRates(files)
  const sum = summarize(files, rates)
  const allDone = files.length > 0 && sum.done === files.length

  // Details are open unless every file is done; then they fold after `collapseDelay`.
  const [expandedState, setExpandedState] = React.useState(defaultExpanded ?? !allDone)
  const expanded = expandedProp ?? expandedState
  const setExpanded = React.useCallback(
    (next: boolean) => {
      if (expandedProp === undefined) setExpandedState(next)
      onExpandedChange?.(next)
    },
    [expandedProp, onExpandedChange],
  )
  const wasDone = React.useRef(allDone)
  React.useEffect(() => {
    const before = wasDone.current
    wasDone.current = allDone
    if (!collapseWhenDone) return
    if (!allDone) {
      if (before && expandedProp === undefined) setExpandedState(true)
      return
    }
    if (before) return
    const id = window.setTimeout(() => setExpanded(false), collapseDelay)
    return () => window.clearTimeout(id)
  }, [allDone, collapseWhenDone, collapseDelay, expandedProp, setExpanded])

  // Rows already here at mount appear as they are; files added later fade in.
  const initialIds = React.useRef<Set<string> | null>(null)
  if (initialIds.current === null) initialIds.current = new Set(files.map((f) => f.id))

  // Announce failures and the end, never progress.
  const [announcement, setAnnouncement] = React.useState("")
  const prevStatus = React.useRef(new Map(files.map((f) => [f.id, f.status])))
  React.useEffect(() => {
    const prev = prevStatus.current
    for (const f of files) {
      const before = prev.get(f.id)
      if (before !== undefined && before !== "failed" && f.status === "failed") {
        setAnnouncement(`Upload failed: ${f.name}`)
      }
    }
    if (allDone && files.some((f) => prev.get(f.id) !== "done")) {
      setAnnouncement(`${plural(files.length, "file")} uploaded`)
    }
    prevStatus.current = new Map(files.map((f) => [f.id, f.status]))
  }, [files, allDone])

  const live = (
    <span aria-live="polite" className="sr-only">
      {announcement}
    </span>
  )

  if (files.length === 0) return null

  if (collapseWhenDone && allDone && !expanded) {
    return (
      <div
        data-slot="upload-queue"
        data-upload-queue-state="attached"
        className={cn("flex min-w-0 items-center gap-1", className)}
        {...props}
      >
        <AttachmentList className="min-w-0 flex-1">
          {files.map((f) => (
            <Attachment
              key={f.id}
              name={f.name}
              size={f.size}
              type={f.type}
              previewUrl={f.previewUrl}
              onRemove={onRemove ? () => onRemove(f.id) : undefined}
            />
          ))}
        </AttachmentList>
        <Tooltip content="Show upload details">
          <Button
            size="icon-sm"
            aria-label="Show upload details"
            aria-expanded={false}
            onClick={() => setExpanded(true)}
            className="text-chatcn-fg-subtle pointer-coarse:size-11"
          >
            <ListIcon />
          </Button>
        </Tooltip>
        {live}
      </div>
    )
  }

  const current = Math.min(sum.counted, sum.done + sum.processing + 1)
  const tone: "active" | "done" | "failed" | "canceled" = sum.active
    ? "active"
    : sum.failed > 0
      ? "failed"
      : sum.done > 0
        ? "done"
        : "canceled"
  const heading =
    title ??
    (sum.transferring
      ? sum.counted === 1
        ? "Uploading 1 file"
        : `Uploading ${current} of ${plural(sum.counted, "file")}`
      : sum.processing > 0
        ? `Processing ${plural(sum.processing, "file")}`
        : sum.failed > 0
          ? sum.counted === 1
            ? "Upload failed"
            : `${sum.failed} of ${plural(sum.counted, "upload")} failed`
          : sum.done > 0
            ? `${plural(sum.done, "file")} attached`
            : "Uploads canceled")

  // With one file the row already shows its size, progress and time left.
  const single = files.length === 1
  const meta = single
    ? null
    : sum.transferring
      ? [
          formatBytesOf(sum.sent, sum.total),
          sum.left !== undefined ? formatTimeLeft(sum.left) : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : sum.total > 0
        ? formatBytes(sum.total)
        : null

  const firstProcessing = files.find((f) => f.status === "processing")?.id

  return (
    <div
      data-slot="upload-queue"
      data-upload-queue-state={tone === "active" ? "uploading" : tone}
      data-variant={variant}
      className={cn(
        "chatcn-text-14 text-chatcn-fg @container/upload-queue min-w-0",
        variant === "card" &&
          "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div
        data-slot="upload-queue-header"
        className="flex min-h-10 items-center gap-2.5 py-1.5 ps-3.5 pe-2 @sm/upload-queue:py-0 pointer-coarse:min-h-11"
      >
        <QueueGlyph tone={tone} />
        {/* The title never truncates: in a narrow queue the totals step down under it instead. */}
        <div className="flex min-w-0 flex-1 flex-col @sm/upload-queue:flex-row @sm/upload-queue:items-baseline @sm/upload-queue:gap-2.5">
          <h3 className="chatcn-text-14 min-w-0 truncate font-medium tabular-nums @sm/upload-queue:flex-1">
            {heading}
          </h3>
          {meta ? (
            <span
              dir="ltr"
              className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 text-start tabular-nums"
            >
              {meta}
            </span>
          ) : null}
        </div>
        {sum.transferring && onCancelAll ? (
          <Button size="sm" onClick={onCancelAll} className="pointer-coarse:h-11">
            Cancel all
          </Button>
        ) : null}
        {collapseWhenDone && allDone ? (
          <Tooltip content="Hide upload details">
            <Button
              size="icon-sm"
              aria-label="Hide upload details"
              aria-expanded={true}
              onClick={() => setExpanded(false)}
              className="text-chatcn-fg-subtle pointer-coarse:size-11"
            >
              <ChevronsDownUpIcon />
            </Button>
          </Tooltip>
        ) : null}
      </div>

      {sum.transferring && !single ? (
        <div className="px-3.5 pb-1.5">
          <ProgressBar
            value={sum.total > 0 ? sum.sent / sum.total : 0}
            label="Total upload progress"
            valueText={
              sum.left !== undefined
                ? `${Math.round((sum.sent / Math.max(1, sum.total)) * 100)}%, ${formatTimeLeft(sum.left)}`
                : undefined
            }
          />
        </div>
      ) : null}

      <ul
        aria-label="Uploads"
        data-slot="upload-queue-list"
        style={{ maxHeight }}
        className="chatcn-scroll overflow-y-auto overscroll-contain pb-1"
      >
        {files.map((file) => (
          <UploadQueueItem
            key={file.id}
            file={file}
            rate={rates[file.id]}
            shimmer={file.id === firstProcessing}
            entering={!initialIds.current?.has(file.id)}
            onCancel={onCancel}
            onRetry={onRetry}
            onRemove={onRemove}
          />
        ))}
      </ul>
      {live}
    </div>
  )
}

export type { UploadQueueFile, UploadQueueItemProps, UploadQueueProps, UploadQueueStatus }
export { formatBytesOf, formatSpeed, formatTimeLeft, UploadQueue, UploadQueueItem }
