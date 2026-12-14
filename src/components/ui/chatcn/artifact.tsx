"use client"

import * as React from "react"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  CircleXIcon,
  CodeIcon,
  FileTextIcon,
  GlobeIcon,
  ImageIcon,
  PanelRightIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ArtifactKind = "code" | "document" | "html" | "image"

type ArtifactStatus = "streaming" | "done" | "error"

interface ArtifactProps extends Omit<React.ComponentProps<"button">, "title" | "content"> {
  title: React.ReactNode
  kind?: ArtifactKind
  /** Short type label, for example `React component`. Defaults to the kind. */
  label?: React.ReactNode
  /** Version number, shown as `v2` once there is more than one. */
  version?: number
  status?: ArtifactStatus
  /** The artifact source. Drives the live line count and the thumbnail. */
  content?: string
  /** Override the line count. */
  lineCount?: number
  /** Thumbnail for image artifacts. */
  imageSrc?: string
  /** Shown under the title when `status` is `error`. */
  errorText?: React.ReactNode
  /** True while this artifact is showing in the panel. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = "\u00a0"

const KIND: Record<ArtifactKind, { label: string; icon: React.ReactNode }> = {
  code: { label: "Code", icon: <CodeIcon /> },
  document: { label: "Document", icon: <FileTextIcon /> },
  html: { label: "Web page", icon: <GlobeIcon /> },
  image: { label: "Image", icon: <ImageIcon /> },
}

function countLines(content: string | undefined) {
  if (!content) return 0
  const n = content.split("\n").length
  // A trailing newline does not start a line anyone can see.
  return content.endsWith("\n") ? n - 1 : n
}

/* -------------------------------------------------------------------------------------------------
 * Thumbnail: a minimap of the source. While the model writes it follows the newest lines, with
 * the line being written in ink, so the card shows where the hand is. Once done it settles on
 * the first lines, the shape a reader meets first.
 * -----------------------------------------------------------------------------------------------*/

const THUMB_LINES = 8

function ArtifactThumbnail({
  kind,
  content,
  imageSrc,
  streaming = false,
}: {
  kind: ArtifactKind
  content?: string
  imageSrc?: string
  /** Follow the newest lines and ink the one being written. */
  streaming?: boolean
}) {
  // The minimap crossfades only when writing ends, never on first paint.
  const mounted = React.useRef(false)
  React.useEffect(() => {
    mounted.current = true
  }, [])
  const lines = React.useMemo(() => {
    if (!content) return []
    const all = content.split("\n")
    // A trailing newline is a caret on an empty line; the last visible line is the one before.
    if (streaming && all.length > 1 && all[all.length - 1] === "") all.pop()
    return (streaming ? all.slice(-THUMB_LINES) : all.slice(0, THUMB_LINES)).map((line) => {
      const indent = line.length - line.trimStart().length
      const text = line.trim().length
      return { indent: Math.min(indent, 12), width: Math.min(text, 40) }
    })
  }, [content, streaming])

  return (
    <span
      aria-hidden="true"
      data-slot="artifact-thumbnail"
      className={cn(
        "rounded-chatcn-sm bg-chatcn-inset shadow-chatcn-border relative grid h-12 w-10 shrink-0 overflow-hidden",
        "outline outline-1 -outline-offset-1 outline-transparent",
      )}
    >
      {kind === "image" && imageSrc ? (
        <img src={imageSrc} alt="" className="size-full object-cover" />
      ) : lines.length > 0 ? (
        <span
          key={streaming ? "tail" : "head"}
          data-slot="artifact-thumbnail-lines"
          data-follow={streaming ? "" : undefined}
          className={cn(
            "flex flex-col gap-[3px] px-[5px] pt-[6px]",
            mounted.current && "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
          )}
        >
          {lines.map((line, i) => (
            <span
              key={i}
              data-writing={streaming && i === lines.length - 1 ? "" : undefined}
              className={cn(
                "block h-[2px] rounded-full",
                streaming && i === lines.length - 1
                  ? "bg-chatcn-fg-muted"
                  : "bg-chatcn-fg-faint/60",
              )}
              style={{
                marginInlineStart: `${line.indent * 1.5}px`,
                // The tile has 30 px inside its padding: an indented line gives way, never runs off.
                width:
                  line.width === 0
                    ? 0
                    : `${Math.max(3, Math.min(line.width * 0.75, 30 - line.indent * 1.5))}px`,
              }}
            />
          ))}
        </span>
      ) : (
        <span className="text-chatcn-fg-subtle grid place-items-center [&_svg]:size-4">
          {KIND[kind].icon}
        </span>
      )}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Artifact
 * -----------------------------------------------------------------------------------------------*/

/**
 * The inline card for an artifact inside a message. It opens the artifact panel, and while the
 * model writes it shows a live line count and a minimap of the first lines.
 */
function Artifact({
  title,
  kind = "code",
  label,
  version,
  status = "done",
  content,
  lineCount,
  imageSrc,
  errorText,
  open = false,
  onOpenChange,
  className,
  onClick,
  disabled,
  ...props
}: ArtifactProps) {
  const lines = lineCount ?? countLines(content)
  const streaming = status === "streaming"
  const failed = status === "error"
  const typeLabel = label ?? KIND[kind].label

  // Announce completion once, politely. Never per line.
  const [announce, setAnnounce] = React.useState("")
  const prev = React.useRef(status)
  React.useEffect(() => {
    if (prev.current === "streaming" && status === "done") setAnnounce("Artifact ready")
    if (prev.current === "streaming" && status === "error") setAnnounce("Artifact stopped")
    prev.current = status
  }, [status])

  const lineText =
    kind === "image" ? null : (
      <span className="tabular-nums">
        {lines}
        {NBSP}
        {lines === 1 ? "line" : "lines"}
      </span>
    )

  return (
    <>
      <button
        type="button"
        data-slot="artifact"
        data-artifact-state={status}
        data-open={open ? "" : undefined}
        aria-expanded={open}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) onOpenChange?.(!open)
        }}
        className={cn(
          "group/artifact chatcn-focus rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm relative flex w-full max-w-md min-w-0 items-center gap-3 p-2 pe-3 text-start select-none",
          "ease-chatcn-standard transition-[box-shadow,background-color,scale] duration-150",
          "active:scale-[0.99] active:duration-100 motion-reduce:active:scale-100",
          "[@media(hover:hover)]:hover:shadow-chatcn-sm-hover",
          "data-[open]:bg-chatcn-bg-subtle",
          "disabled:pointer-events-none disabled:opacity-50",
          className,
        )}
        {...props}
      >
        <ArtifactThumbnail
          kind={kind}
          content={content}
          imageSrc={imageSrc}
          streaming={streaming}
        />

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="chatcn-text-14 text-chatcn-fg truncate font-medium">{title}</span>
          <span
            className={cn(
              "chatcn-text-12 flex min-w-0 items-center gap-1.5 whitespace-nowrap",
              failed ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
            )}
          >
            <span
              className={cn(
                "relative grid size-3.5 shrink-0 place-items-center [&_svg]:size-3.5",
                failed && "text-chatcn-red",
              )}
            >
              <span
                key={status}
                className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
              >
                {streaming ? <Spinner /> : failed ? <CircleXIcon /> : KIND[kind].icon}
              </span>
            </span>
            {streaming ? (
              <>
                <span className="text-chatcn-fg-muted">Writing…</span>
                {lineText ? <span aria-hidden="true">·</span> : null}
                {lineText}
              </>
            ) : failed ? (
              <span className="truncate">{errorText ?? "Stopped before it finished"}</span>
            ) : (
              <>
                <span className="truncate">{typeLabel}</span>
                {version !== undefined && version > 1 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">v{version}</span>
                  </>
                ) : null}
                {lineText ? <span aria-hidden="true">·</span> : null}
                {lineText}
              </>
            )}
          </span>
        </span>

        {/* Open or close affordance. Same footprint in both states, so nothing shifts. */}
        <span
          aria-hidden="true"
          className={cn(
            "chatcn-text-12 text-chatcn-fg-subtle rounded-chatcn-sm relative flex h-7 shrink-0 items-center gap-1.5 px-2 font-medium",
            "ease-chatcn-standard transition-colors duration-150",
            "[@media(hover:hover)]:group-hover/artifact:text-chatcn-fg group-data-[open]/artifact:text-chatcn-fg",
            "[&_svg]:size-3.5",
          )}
        >
          <span className="relative grid size-3.5 place-items-center">
            <PanelRightIcon
              className={cn(
                "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150 rtl:-scale-x-100",
                open ? "scale-75 opacity-0 blur-[2px]" : "opacity-100",
              )}
            />
            <XIcon
              className={cn(
                "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                open ? "opacity-100" : "scale-75 opacity-0 blur-[2px]",
              )}
            />
          </span>
          <span className="grid">
            <span className={cn("col-start-1 row-start-1", open && "invisible")}>Open</span>
            <span className={cn("col-start-1 row-start-1", !open && "invisible")}>Close</span>
          </span>
        </span>
      </button>
      <span aria-live="polite" className="sr-only">
        {announce}
      </span>
    </>
  )
}

export type { ArtifactKind, ArtifactProps, ArtifactStatus }
export { Artifact, ArtifactThumbnail, countLines }
