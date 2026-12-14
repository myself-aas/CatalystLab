"use client"

import * as React from "react"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/chatcn/dialog"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { useChatcnMiddleTruncate } from "@/hooks/use-chatcn-middle-truncate"
import {
  CircleXIcon,
  DownloadIcon,
  EyeIcon,
  FileArchiveIcon,
  FileCodeIcon,
  FileHeadphoneIcon,
  FileIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoCameraIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type FileCardState = "generating" | "ready" | "error"

interface FileCardProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** File name with extension, for example `q3-revenue.xlsx`. */
  name: string
  /** Size in bytes. Formatted as `4.2 MB`. */
  size?: number
  /** MIME type. The extension is used when it is missing. */
  type?: string
  /** Extra detail after the type and size, for example `12 pages`. */
  detail?: React.ReactNode
  state?: FileCardState
  /** 0 to 1 while generating. Without it, generation shows an indeterminate spinner. */
  progress?: number
  /** Download URL. Renders a real link with the `download` attribute. */
  href?: string
  /** Called instead of following `href`, for blob downloads or analytics. */
  onDownload?: () => void
  /** URL to preview in a dialog: images render inline, everything else in a frame. */
  previewUrl?: string
  /** Custom preview content for the dialog, for example a table or rendered markdown. */
  renderPreview?: () => React.ReactNode
  errorText?: React.ReactNode
  onRetry?: () => void
  variant?: "default" | "compact"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = "\u00a0"

/** `4.2 MB`, with a non-breaking space so the unit never wraps away from its number. */
function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes}${NBSP}B`
  const units = ["KB", "MB", "GB", "TB"]
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)}${NBSP}${units[unit]}`
}

function extensionOf(name: string) {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
}

type Kind =
  | "document"
  | "pdf"
  | "sheet"
  | "slides"
  | "code"
  | "image"
  | "video"
  | "audio"
  | "archive"
  | "file"

const BY_EXTENSION: Record<string, Kind> = {
  pdf: "pdf",
  doc: "document",
  docx: "document",
  txt: "document",
  md: "document",
  rtf: "document",
  odt: "document",
  xls: "sheet",
  xlsx: "sheet",
  csv: "sheet",
  tsv: "sheet",
  ods: "sheet",
  ppt: "slides",
  pptx: "slides",
  key: "slides",
  odp: "slides",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  svg: "image",
  mp4: "video",
  mov: "video",
  webm: "video",
  mp3: "audio",
  wav: "audio",
  m4a: "audio",
  ogg: "audio",
  zip: "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
  "7z": "archive",
  rar: "archive",
  json: "code",
  js: "code",
  ts: "code",
  tsx: "code",
  jsx: "code",
  py: "code",
  rb: "code",
  go: "code",
  rs: "code",
  html: "code",
  css: "code",
  sql: "code",
  sh: "code",
  yaml: "code",
  yml: "code",
  ipynb: "code",
}

function kindOf(name: string, type?: string): Kind {
  const ext = BY_EXTENSION[extensionOf(name)]
  if (ext) return ext
  if (!type) return "file"
  if (type === "application/pdf") return "pdf"
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (type.startsWith("text/")) return "document"
  if (/zip|tar|compressed/.test(type)) return "archive"
  if (/sheet|excel|csv/.test(type)) return "sheet"
  if (/presentation|powerpoint/.test(type)) return "slides"
  if (/json|javascript|xml/.test(type)) return "code"
  return "file"
}

const ICONS: Record<Kind, React.ComponentType<{ className?: string }>> = {
  document: FileTextIcon,
  pdf: FileTextIcon,
  sheet: FileSpreadsheetIcon,
  slides: FileImageIcon,
  code: FileCodeIcon,
  image: FileImageIcon,
  video: FileVideoCameraIcon,
  audio: FileHeadphoneIcon,
  archive: FileArchiveIcon,
  file: FileIcon,
}

/** Short type label: the extension in capitals, or a word for files without one. */
function typeLabel(name: string, kind: Kind) {
  const ext = extensionOf(name)
  if (ext) return ext.toUpperCase()
  return kind === "file" ? "File" : kind.charAt(0).toUpperCase() + kind.slice(1)
}

/**
 * Truncates in the middle so the extension always shows and the ellipsis sits flush against
 * both halves: `quarterly-rep…2026.pdf`. Reflows with the card; the full name stays in the
 * title and is what screen readers hear.
 */
function MiddleTruncate({ text, className }: { text: string; className?: string }) {
  const fit = useChatcnMiddleTruncate(text)
  return (
    <span
      ref={fit.ref}
      title={fit.title}
      data-slot="file-card-name"
      className={cn("block min-w-0 overflow-hidden whitespace-nowrap", className)}
    >
      <span ref={fit.textRef} style={fit.textStyle} aria-hidden="true" dir="auto">
        {fit.text}
      </span>
      <span dir="auto" className="block h-0 overflow-hidden">
        {text}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * FileCard
 * -----------------------------------------------------------------------------------------------*/

function FileCard({
  name,
  size,
  type,
  detail,
  state = "ready",
  progress,
  href,
  onDownload,
  previewUrl,
  renderPreview,
  errorText,
  onRetry,
  variant = "default",
  className,
  ...props
}: FileCardProps) {
  const [previewOpen, setPreviewOpen] = React.useState(false)
  // A file that finishes (or fails) while on screen lands: glyph and action swap in with a short
  // blur, in place. Cards that mount already ready stay still.
  const [shownState, setShownState] = React.useState(state)
  const [swapped, setSwapped] = React.useState(false)
  if (shownState !== state) {
    setShownState(state)
    setSwapped(true)
  }
  const swap = swapped && "motion-safe:animate-[chatcn-swap_180ms_var(--chatcn-ease-out)]"
  const kind = kindOf(name, type)
  const Icon = ICONS[kind]
  const label = typeLabel(name, kind)
  const ready = state === "ready"
  const canPreview = ready && (previewUrl !== undefined || renderPreview !== undefined)
  const canDownload = ready && (href !== undefined || onDownload !== undefined)
  const compact = variant === "compact"

  const meta =
    state === "generating"
      ? progress !== undefined
        ? `Generating ${Math.round(progress * 100)}%`
        : "Generating…"
      : state === "error"
        ? (errorText ?? "Could not create the file")
        : [label, size !== undefined ? formatBytes(size) : null].filter(Boolean).join(" · ")

  const download = canDownload ? (
    href ? (
      <a
        href={href}
        download={name}
        onClick={onDownload}
        aria-label={compact ? `Download ${name}` : undefined}
        className={cn(
          buttonVariants({
            variant: compact ? "ghost" : "outline",
            size: compact ? "icon-xs" : "sm",
          }),
          "pointer-coarse:h-11",
          compact && "pointer-coarse:w-11",
        )}
      >
        <DownloadIcon />
        {compact ? null : "Download"}
      </a>
    ) : (
      <Button
        variant={compact ? "ghost" : "outline"}
        size={compact ? "icon-xs" : "sm"}
        onClick={onDownload}
        aria-label={compact ? `Download ${name}` : undefined}
        className={cn("pointer-coarse:h-11", compact && "pointer-coarse:w-11")}
      >
        <DownloadIcon />
        {compact ? null : "Download"}
      </Button>
    )
  ) : null

  const preview = canPreview ? (
    <Tooltip content="Preview">
      <Button
        variant="ghost"
        size={compact ? "icon-xs" : "icon-sm"}
        aria-label={`Preview ${name}`}
        onClick={() => setPreviewOpen(true)}
        className="pointer-coarse:size-11"
      >
        <EyeIcon />
      </Button>
    </Tooltip>
  ) : null

  return (
    <div
      data-slot="file-card"
      data-file-state={state}
      data-variant={variant}
      aria-busy={state === "generating" || undefined}
      className={cn(
        "bg-chatcn-card shadow-chatcn-xs text-chatcn-fg relative flex min-w-0 items-center overflow-hidden",
        compact
          ? "rounded-chatcn-md h-9 max-w-xs gap-2 ps-2.5 pe-1"
          : "rounded-chatcn-lg max-w-sm gap-3 p-2.5 pe-3",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "text-chatcn-fg-muted grid shrink-0 place-items-center",
          compact ? "[&_svg]:size-4" : "bg-chatcn-fill rounded-chatcn-md size-10 [&_svg]:size-5",
          state === "error" && "text-chatcn-red",
        )}
      >
        <span key={state} className={cn("grid place-items-center", swap)}>
          {state === "generating" ? (
            <Spinner className={compact ? "size-3.5" : "size-4"} />
          ) : state === "error" ? (
            <CircleXIcon />
          ) : (
            <Icon />
          )}
        </span>
      </span>

      <span className={cn("flex min-w-0 flex-1", compact ? "items-baseline gap-2" : "flex-col")}>
        <MiddleTruncate text={name} className="chatcn-text-14 font-medium" />
        <span
          // An error says how to fix it, so on a full card it wraps instead of losing the fix.
          title={state === "error" && typeof meta === "string" ? meta : undefined}
          className={cn(
            "chatcn-text-12 tabular-nums",
            state === "error" && !compact ? "line-clamp-2 text-pretty" : "truncate",
            state === "error" ? "text-chatcn-red" : "text-chatcn-fg-subtle",
            compact && state === "ready" && "shrink-0",
          )}
        >
          {compact && state === "ready" ? (size !== undefined ? formatBytes(size) : label) : meta}
          {!compact && detail && state === "ready" ? <> · {detail}</> : null}
        </span>
      </span>

      {state === "error" && onRetry ? (
        <Button
          variant="ghost"
          size={compact ? "xs" : "sm"}
          onClick={onRetry}
          className={cn("pointer-coarse:h-11", swap)}
        >
          <RotateCcwIcon />
          Retry
        </Button>
      ) : null}

      {ready ? (
        <span className={cn("flex shrink-0 items-center gap-1", swap)}>
          {preview}
          {download}
        </span>
      ) : null}

      {state === "generating" && progress !== undefined ? (
        <span
          role="progressbar"
          aria-label={`Generating ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          className="bg-chatcn-fill absolute inset-x-0 bottom-0 h-0.5"
        >
          <span
            className="bg-chatcn-accent ease-chatcn-out block h-full origin-left transition-transform duration-300 rtl:origin-right"
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress))})` }}
          />
        </span>
      ) : null}

      <span aria-live="polite" className="sr-only">
        {state === "ready" ? `${name} is ready` : state === "error" ? `${name} failed` : ""}
      </span>

      {canPreview ? (
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent size="xl" className="h-[min(48rem,calc(100dvh-2rem))]">
            <DialogHeader className="pb-4">
              <DialogTitle className="truncate">{name}</DialogTitle>
              <DialogDescription className="chatcn-text-13 text-chatcn-fg-subtle tabular-nums">
                {meta}
              </DialogDescription>
            </DialogHeader>
            <div className="border-chatcn-border chatcn-scroll flex min-h-0 flex-1 flex-col overflow-auto border-t">
              {renderPreview ? (
                renderPreview()
              ) : previewUrl && kind === "image" ? (
                <div className="grid min-h-0 flex-1 place-items-center p-6">
                  <img
                    src={previewUrl}
                    alt={`Preview of ${name}`}
                    className="rounded-chatcn-md max-h-full max-w-full object-contain"
                  />
                </div>
              ) : previewUrl ? (
                <iframe
                  src={previewUrl}
                  title={`Preview of ${name}`}
                  sandbox="allow-same-origin allow-scripts"
                  className="bg-chatcn-bg min-h-0 w-full flex-1"
                />
              ) : null}
            </div>
            {canDownload ? (
              <div className="border-chatcn-border flex justify-end border-t px-5 py-3">
                {download}
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}

export type { FileCardProps, FileCardState }
export { FileCard, formatBytes }
