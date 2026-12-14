"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { DropZone } from "@/components/ui/chatcn/drop-zone"
import { formatBytes } from "@/components/ui/chatcn/file-card"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  CircleAlertIcon,
  ClockIcon,
  FileCodeIcon,
  FileIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type KnowledgeFileStatus = "queued" | "indexing" | "ready" | "failed"

interface KnowledgeFile {
  id: string
  /** File name with extension. */
  name: string
  /** Size in bytes. */
  size?: number
  status: KnowledgeFileStatus
  /** 0 to 1 while indexing. Without it, indexing shows a spinner. */
  progress?: number
  /** Tokens the file adds to project context once ready. */
  tokens?: number
  /** Why indexing failed, and how to fix it. */
  error?: React.ReactNode
  /** "Added Oct 14 by Priya". */
  detail?: React.ReactNode
}

interface KnowledgeBaseProps extends Omit<React.ComponentProps<"div">, "title" | "children"> {
  files: KnowledgeFile[]
  /** Files picked or dropped. Omit to hide Add files. */
  onAdd?: (files: File[]) => void
  onRemove?: (id: string) => void
  onRetry?: (id: string) => void
  /** Same syntax as `<input accept>`. */
  accept?: string
  /** Largest file in bytes. */
  maxSize?: number
  /** Context the project can hold, in tokens. Shows how much the ready files use. */
  capacity?: number
  title?: React.ReactNode
  description?: React.ReactNode
  /** The accepted types and size, under the empty state. */
  hint?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function formatTokens(n: number) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`
  return String(Math.round(n))
}

/** File name that gives way in the middle: the extension always stays readable. */
function FileName({ name }: { name: string }) {
  const dot = name.lastIndexOf(".")
  const cut = dot > 0 && name.length - dot <= 8 ? dot : name.length
  return (
    <span title={name} className="chatcn-text-14 text-chatcn-fg flex min-w-0" dir="ltr">
      <span className="truncate">{name.slice(0, cut)}</span>
      {cut < name.length ? <span className="shrink-0">{name.slice(cut)}</span> : null}
    </span>
  )
}

function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? ""
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return <FileImageIcon />
  if (["csv", "xlsx", "xls", "tsv"].includes(ext)) return <FileSpreadsheetIcon />
  if (
    ["ts", "tsx", "js", "jsx", "py", "go", "rs", "json", "yaml", "yml", "sql", "sh"].includes(ext)
  )
    return <FileCodeIcon />
  if (["pdf", "md", "txt", "doc", "docx", "rtf"].includes(ext)) return <FileTextIcon />
  return <FileIcon />
}

/* -------------------------------------------------------------------------------------------------
 * KnowledgeBase
 * -----------------------------------------------------------------------------------------------*/

/**
 * Project files the assistant reads in every chat, each with its indexing state: queued,
 * indexing with progress, ready with the tokens it adds, or failed with the reason and Retry.
 * Drop files anywhere on it, or use Add files.
 */
function KnowledgeBase({
  files,
  onAdd,
  onRemove,
  onRetry,
  accept,
  maxSize,
  capacity,
  title = "Project knowledge",
  description = "Files the assistant reads in every chat in this project.",
  hint = `PDF, DOCX, Markdown, CSV and code, up to 30${NBSP}MB each`,
  className,
  ...props
}: KnowledgeBaseProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const used = files.reduce((sum, f) => sum + (f.status === "ready" ? (f.tokens ?? 0) : 0), 0)
  const fraction = capacity ? Math.min(1, used / capacity) : undefined
  const busy = files.filter((f) => f.status === "indexing" || f.status === "queued").length
  const failed = files.filter((f) => f.status === "failed").length

  const summary = [
    `${files.length} ${files.length === 1 ? "file" : "files"}`,
    busy ? `${busy} indexing` : null,
    failed ? `${failed} failed` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const picker = onAdd ? (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          const list = Array.from(event.target.files ?? [])
          if (list.length) onAdd(list)
          event.target.value = ""
        }}
      />
      <Button
        size="sm"
        variant="outline"
        onClick={() => inputRef.current?.click()}
        className="pointer-coarse:h-11"
      >
        <PlusIcon />
        Add files
      </Button>
    </>
  ) : null

  const body = (
    <div
      data-slot="knowledge-base"
      className={cn("@container/kb flex min-w-0 flex-col gap-3", className)}
      {...props}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="chatcn-text-14 text-chatcn-fg font-medium">{title}</h3>
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{description}</p>
          ) : null}
        </div>
        {files.length > 0 ? picker : null}
      </div>

      {files.length > 0 ? (
        <>
          <div className="chatcn-text-12 text-chatcn-fg-subtle flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 tabular-nums">
            <span aria-live="polite">{summary}</span>
            {fraction !== undefined && capacity ? (
              <span className="flex items-center gap-2">
                {/* biome-ignore lint/a11y/useSemanticElements: native <meter> cannot be styled consistently across browsers */}
                <span
                  role="meter"
                  aria-label="Project knowledge used"
                  aria-valuemin={0}
                  aria-valuemax={capacity}
                  aria-valuenow={used}
                  aria-valuetext={`${Math.round(fraction * 100)}% of project knowledge used`}
                  className="bg-chatcn-fill-active block h-1 w-16 overflow-hidden rounded-full"
                >
                  <span
                    className={cn(
                      "block h-full origin-left rounded-full rtl:origin-right",
                      "ease-chatcn-out transition-transform duration-280 motion-reduce:transition-none",
                      fraction >= 0.9 ? "bg-chatcn-fg" : "bg-chatcn-fg-subtle",
                    )}
                    style={{ transform: `scaleX(${fraction})` }}
                  />
                </span>
                <span className={cn(fraction >= 0.9 && "text-chatcn-fg")}>
                  {Math.round(fraction * 100)}% of {formatTokens(capacity)} tokens
                </span>
              </span>
            ) : null}
          </div>
          <ul className="divide-chatcn-border border-chatcn-border flex flex-col divide-y border-t">
            {files.map((file) => (
              <KnowledgeFileRow
                key={file.id}
                file={file}
                onRemove={onRemove ? () => onRemove(file.id) : undefined}
                onRetry={onRetry ? () => onRetry(file.id) : undefined}
              />
            ))}
          </ul>
        </>
      ) : (
        <div className="outline-chatcn-border-strong rounded-chatcn-lg flex flex-col items-center gap-3 px-6 py-10 text-center outline-1 -outline-offset-1 outline-dashed">
          <div className="flex flex-col gap-1">
            <p className="chatcn-text-14 text-chatcn-fg font-medium">No files yet</p>
            <p className="chatcn-text-13 text-chatcn-fg-muted max-w-[42ch] text-pretty">
              Add specs, docs or data the assistant should know in every chat. Drop them here or
              pick them from your computer.
            </p>
          </div>
          {picker}
          {hint ? <p className="chatcn-text-12 text-chatcn-fg-subtle">{hint}</p> : null}
        </div>
      )}
    </div>
  )

  if (!onAdd) return body
  return (
    <DropZone
      accept={accept}
      maxSize={maxSize}
      onFiles={onAdd}
      label="Drop to add to project knowledge"
      hint={hint}
      className="rounded-chatcn-lg"
    >
      {body}
    </DropZone>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Row
 * -----------------------------------------------------------------------------------------------*/

function KnowledgeFileRow({
  file,
  onRemove,
  onRetry,
}: {
  file: KnowledgeFile
  onRemove?: () => void
  onRetry?: () => void
}) {
  const percent =
    file.progress !== undefined
      ? Math.round(Math.max(0, Math.min(1, file.progress)) * 100)
      : undefined
  const meta = [
    file.size !== undefined ? formatBytes(file.size) : null,
    file.status === "ready" && file.tokens !== undefined
      ? `${formatTokens(file.tokens)}${NBSP}tokens`
      : null,
    file.detail ?? null,
  ].filter(Boolean)

  return (
    <li
      data-slot="knowledge-file"
      data-file-status={file.status}
      className="group/file flex min-h-14 items-center gap-3 py-2.5 transition-opacity duration-150 starting:opacity-0"
    >
      <span
        aria-hidden="true"
        className={cn(
          // Icon on the list's left edge, so it shares one edge with the heading and hairlines.
          "grid h-8 w-4 shrink-0 place-items-center [&_svg]:size-4",
          file.status === "ready" ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
        )}
      >
        {iconFor(file.name)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <FileName name={file.name} />
        {file.status === "failed" && file.error ? (
          <p className="chatcn-text-12 text-chatcn-fg-muted flex min-w-0 items-start gap-1.5 text-pretty">
            <CircleAlertIcon
              aria-hidden="true"
              className="text-chatcn-red mt-px size-3.5 shrink-0"
            />
            <span className="min-w-0">{file.error}</span>
          </p>
        ) : meta.length ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1 tabular-nums">
            {meta.map((m, i) => (
              <React.Fragment key={i}>
                {i > 0 ? <span aria-hidden="true">·</span> : null}
                <span className="truncate">{m}</span>
              </React.Fragment>
            ))}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <FileStatus
          status={file.status}
          percent={percent}
          name={file.name}
          // In a narrow list the error line and Retry already say it failed; the word steps aside
          // so the reason keeps its width.
          className={
            file.status === "failed" && file.error && onRetry ? "@max-[28rem]/kb:hidden" : undefined
          }
        />
        {file.status === "failed" && onRetry ? (
          <Button size="sm" onClick={onRetry} className="pointer-coarse:h-11">
            <RotateCcwIcon />
            Retry
          </Button>
        ) : null}
        {onRemove ? (
          <Tooltip content="Remove">
            <Button
              size="icon-sm"
              aria-label={`Remove ${file.name}`}
              onClick={onRemove}
              className="opacity-0 group-focus-within/file:opacity-100 group-hover/file:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
            >
              <Trash2Icon />
            </Button>
          </Tooltip>
        ) : null}
      </div>
    </li>
  )
}

function FileStatus({
  status,
  percent,
  name,
  className,
}: {
  status: KnowledgeFileStatus
  percent?: number
  name: string
  className?: string
}) {
  const label = "chatcn-text-12 inline-flex items-center gap-1.5 tabular-nums [&_svg]:size-3.5"
  let content: React.ReactNode
  if (status === "queued") {
    content = (
      <span className={cn(label, "text-chatcn-fg-subtle")}>
        <ClockIcon aria-hidden="true" />
        Queued
      </span>
    )
  } else if (status === "indexing") {
    content =
      percent !== undefined ? (
        <span className={cn(label, "text-chatcn-fg-muted")}>
          <span
            role="progressbar"
            aria-label={`Indexing ${name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="bg-chatcn-fill-active block h-1 w-14 overflow-hidden rounded-full"
          >
            <span
              className="bg-chatcn-accent block h-full origin-left rounded-full transition-transform duration-280 ease-linear motion-reduce:transition-none rtl:origin-right"
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          </span>
          <span className="w-8 text-end">{percent}%</span>
        </span>
      ) : (
        <span className={cn(label, "text-chatcn-fg-muted")}>
          <Spinner />
          Indexing
        </span>
      )
  } else if (status === "failed") {
    content = <span className={cn(label, "text-chatcn-red")}>Failed</span>
  } else {
    content = <span className={cn(label, "text-chatcn-fg-subtle")}>Ready</span>
  }
  // Indexing to ready is one object changing: swap with the kit's blur crossfade.
  const key = status === "indexing" ? `indexing-${percent === undefined}` : status
  return (
    <span
      key={key}
      className={cn(
        "inline-flex motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
        className,
      )}
    >
      {content}
    </span>
  )
}

export type { KnowledgeBaseProps, KnowledgeFile, KnowledgeFileStatus }
export { KnowledgeBase }
