"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  type ChatcnExportOptions,
  downloadText,
  exportFilename,
  printHtml,
  toJSON,
  toMarkdown,
  toPrintHtml,
} from "@/lib/chatcn-export"
import {
  CheckIcon,
  CircleAlertIcon,
  CopyIcon,
  DownloadIcon,
  FileCodeIcon,
  LinkIcon,
  PrinterIcon,
  ShareIcon,
} from "@/lib/chatcn-icons"
import type { ChatcnMessage } from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ExportFormat = "copy-markdown" | "download-markdown" | "download-json" | "print" | "copy-link"

interface ExportMenuProps {
  /** The conversation. A function is called only when an export runs. */
  messages: ChatcnMessage[] | (() => ChatcnMessage[])
  /** Title for the Markdown heading, the print page and file names. */
  title?: string
  /** Passed to the Markdown, JSON and print helpers. */
  options?: Omit<ChatcnExportOptions, "title" | "includeReasoning">
  /** Include reasoning. Controlled; pair with `onIncludeReasoningChange`. */
  includeReasoning?: boolean
  defaultIncludeReasoning?: boolean
  onIncludeReasoningChange?: (include: boolean) => void
  /**
   * Show the Include reasoning toggle. Defaults to on when any message has a reasoning part.
   */
  reasoningToggle?: boolean
  /** Which actions to offer, in this order. Copy link shows only with `link` or `onCreateLink`. */
  formats?: ExportFormat[]
  /** A ready share link for Copy link. */
  link?: string
  /** Creates a share link on demand. The item shows Creating link until it resolves. */
  onCreateLink?: () => Promise<string> | string
  /** Replace the default print, which prints only the conversation from a hidden frame. */
  onPrint?: (html: string) => void
  /** Called after each export with what was produced. */
  onExport?: (format: ExportFormat, content: string) => void
  /** Your own trigger, for example an icon button in the chat header. */
  trigger?: React.ReactElement
  align?: "start" | "center" | "end"
  side?: "top" | "bottom"
  disabled?: boolean
  /**
   * Show the size of each download beside it, recounted live when Include reasoning changes.
   * Needs `messages` as an array; with a function the rows show the file extension instead.
   */
  showSizes?: boolean
  /** Open on mount, for docs and tests. */
  defaultOpen?: boolean
  className?: string
}

type ItemPhase = "idle" | "pending" | "done" | "error"

const DEFAULT_FORMATS: ExportFormat[] = [
  "copy-markdown",
  "download-markdown",
  "download-json",
  "print",
  "copy-link",
]

const NBSP = "\u00a0"

/** `4200` becomes `4.2 KB`. Decimal units, the way macOS counts a file. */
function formatBytes(bytes: number) {
  if (bytes < 1000) return `${bytes}${NBSP}B`
  const units = ["KB", "MB", "GB"]
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)}${NBSP}${units[unit]}`
}

/* -------------------------------------------------------------------------------------------------
 * Item glyph
 * -----------------------------------------------------------------------------------------------*/

/** The icon slot of an async item: idle icon, spinner, check or alert, crossfaded in place. */
function Glyph({
  phase,
  icon,
  instant,
}: {
  phase: ItemPhase
  icon: React.ReactNode
  instant: boolean
}) {
  return (
    <span
      key={phase}
      aria-hidden="true"
      className={cn(
        "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
        phase === "done"
          ? "text-chatcn-green"
          : phase === "error"
            ? "text-chatcn-red"
            : "text-chatcn-fg-subtle group-data-[highlighted]/menu-item:text-chatcn-fg",
        !instant &&
          phase !== "idle" &&
          "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
      )}
    >
      {phase === "pending" ? (
        <Spinner className="size-3.5" />
      ) : phase === "done" ? (
        <CheckIcon />
      ) : phase === "error" ? (
        <CircleAlertIcon />
      ) : (
        icon
      )}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ExportMenu
 * -----------------------------------------------------------------------------------------------*/

/**
 * Export or share a conversation: copy as Markdown, download Markdown or JSON, print or save as
 * PDF, and copy a share link. Copy actions confirm inside the menu (Copied, Link copied) and
 * then close; creating a link shows a spinner in the item until it resolves. Downloads and print
 * close at once, since the browser takes over.
 */
function ExportMenu({
  messages,
  title,
  options,
  includeReasoning: reasoningProp,
  defaultIncludeReasoning = false,
  onIncludeReasoningChange,
  reasoningToggle,
  formats = DEFAULT_FORMATS,
  link,
  onCreateLink,
  onPrint,
  onExport,
  trigger,
  align = "end",
  side = "bottom",
  disabled = false,
  showSizes = true,
  defaultOpen = false,
  className,
}: ExportMenuProps) {
  const [open, setOpen] = React.useState(defaultOpen)
  const [phases, setPhases] = React.useState<Partial<Record<ExportFormat, ItemPhase>>>({})
  const [instant, setInstant] = React.useState(false)
  // Sizes crossfade only when a pointer toggles reasoning, never on open or from the keyboard.
  const [recount, setRecount] = React.useState(false)
  const [announce, setAnnounce] = React.useState("")
  const [innerReasoning, setInnerReasoning] = React.useState(defaultIncludeReasoning)
  const includeReasoning = reasoningProp ?? innerReasoning
  const closeTimer = React.useRef(0)

  const list = React.useCallback(
    () => (typeof messages === "function" ? messages() : messages),
    [messages],
  )
  const hasReasoning = React.useMemo(
    () =>
      typeof messages !== "function" &&
      messages.some((m) => m.parts.some((p) => p.type === "reasoning")),
    [messages],
  )
  const empty = typeof messages !== "function" && messages.length === 0
  const showToggle = reasoningToggle ?? hasReasoning
  const canLink = Boolean(link || onCreateLink)
  const shown = formats.filter((f) => f !== "copy-link" || canLink)

  React.useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  // What each download weighs, counted only while the menu is open. Toggling Include reasoning
  // recounts in place, so the toggle's effect is visible before anything is written.
  const sizes = React.useMemo(() => {
    if (!open || !showSizes || typeof messages === "function" || messages.length === 0) return null
    // A fixed date for counting: the stamp's length never changes, and a render must not read the
    // clock (Next.js prerender). The real export stamps the moment it is written.
    const opts: ChatcnExportOptions = { ...options, title, includeReasoning, date: new Date(0) }
    const bytes = (text: string) => new TextEncoder().encode(text).length
    return {
      "download-markdown": formatBytes(bytes(toMarkdown(messages, opts))),
      "download-json": formatBytes(bytes(toJSON(messages, opts))),
    } as Partial<Record<ExportFormat, string>>
  }, [open, showSizes, messages, options, title, includeReasoning])

  const exportOptions = (): ChatcnExportOptions => ({ ...options, title, includeReasoning })

  const setPhase = (format: ExportFormat, phase: ItemPhase) =>
    setPhases((prev) => ({ ...prev, [format]: phase }))

  /** Confirms in the item, then closes. Interruptible: reopening clears the timer. */
  const confirmThenClose = (format: ExportFormat, message: string) => {
    setPhase(format, "done")
    setAnnounce(message)
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setOpen(false), 900)
  }

  const run = async (format: ExportFormat, event: React.MouseEvent) => {
    setInstant(event.detail === 0)
    const opts = exportOptions()
    if (format === "copy-markdown") {
      const md = toMarkdown(list(), opts)
      try {
        await navigator.clipboard.writeText(md)
        onExport?.(format, md)
        confirmThenClose(format, "Markdown copied")
      } catch {
        setPhase(format, "error")
        setAnnounce("Could not copy. Allow clipboard access, then try again.")
      }
      return
    }
    if (format === "copy-link") {
      setPhase(format, "pending")
      try {
        const url = link ?? (await onCreateLink?.())
        if (!url) throw new Error("No link")
        await navigator.clipboard.writeText(url)
        onExport?.(format, url)
        confirmThenClose(format, "Link copied")
      } catch {
        setPhase(format, "error")
        setAnnounce("Could not create a link. Check your connection, then try again.")
      }
      return
    }
    if (format === "download-markdown") {
      const md = toMarkdown(list(), opts)
      downloadText(exportFilename(title, "md"), md, "text/markdown")
      onExport?.(format, md)
    } else if (format === "download-json") {
      const json = toJSON(list(), opts)
      downloadText(exportFilename(title, "json"), json, "application/json")
      onExport?.(format, json)
    } else if (format === "print") {
      const html = toPrintHtml(list(), opts)
      if (onPrint) onPrint(html)
      else printHtml(html)
      onExport?.(format, html)
    }
    setOpen(false)
  }

  const label = (format: ExportFormat) => {
    const phase = phases[format] ?? "idle"
    if (format === "copy-markdown")
      return phase === "done"
        ? "Copied"
        : phase === "error"
          ? "Copy failed, try again"
          : "Copy as Markdown"
    if (format === "copy-link")
      return phase === "pending"
        ? "Creating link…"
        : phase === "done"
          ? "Link copied"
          : phase === "error"
            ? "Link failed, try again"
            : "Copy link"
    if (format === "download-markdown") return "Download Markdown"
    if (format === "download-json") return "Download JSON"
    return "Print or save as PDF"
  }

  const icons: Record<ExportFormat, React.ReactNode> = {
    "copy-markdown": <CopyIcon />,
    "download-markdown": <DownloadIcon />,
    "download-json": <FileCodeIcon />,
    print: <PrinterIcon />,
    "copy-link": <LinkIcon />,
  }
  const hints: Partial<Record<ExportFormat, string>> = sizes ?? {
    "download-markdown": ".md",
    "download-json": ".json",
  }

  // One separator between what you take away (copy, download) and what you hand on (print, link).
  const group = (f: ExportFormat) => (f === "print" || f === "copy-link" ? 1 : 0)

  const triggerElement = trigger ?? (
    <Button size="sm" className={cn("pointer-coarse:h-11", className)}>
      <ShareIcon />
      Export
    </Button>
  )

  return (
    <>
      <Menu
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) {
            window.clearTimeout(closeTimer.current)
            setPhases({})
            setRecount(false)
          }
        }}
      >
        <MenuTrigger disabled={disabled || empty} render={triggerElement} />
        <MenuContent align={align} side={side} className="min-w-60">
          {shown.map((format, i) => {
            const phase = phases[format] ?? "idle"
            const async = format === "copy-markdown" || format === "copy-link"
            const prev = shown[i - 1]
            return (
              <React.Fragment key={format}>
                {prev && group(prev) !== group(format) ? <MenuSeparator /> : null}
                <MenuItem
                  closeOnClick={!async}
                  data-export-format={format}
                  data-export-state={phase}
                  aria-busy={phase === "pending" || undefined}
                  onClick={(event) => {
                    if (phase === "pending") return
                    void run(format, event)
                  }}
                >
                  <Glyph phase={phase} icon={icons[format]} instant={instant} />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      phase === "error" && "text-chatcn-fg-muted",
                    )}
                  >
                    {label(format)}
                  </span>
                  {hints[format] ? (
                    <MenuShortcut data-slot="export-menu-size" className="min-w-14 text-end">
                      <span
                        key={hints[format]}
                        className={cn(
                          "inline-block",
                          recount &&
                            "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
                        )}
                      >
                        {hints[format]}
                      </span>
                    </MenuShortcut>
                  ) : null}
                </MenuItem>
              </React.Fragment>
            )
          })}
          {showToggle ? (
            <>
              <MenuSeparator />
              <MenuCheckboxItem
                checked={includeReasoning}
                onClick={(event) => setRecount(event.detail !== 0)}
                onCheckedChange={(checked) => {
                  if (reasoningProp === undefined) setInnerReasoning(checked)
                  onIncludeReasoningChange?.(checked)
                }}
                className="ps-8"
              >
                Include reasoning
              </MenuCheckboxItem>
            </>
          ) : null}
        </MenuContent>
      </Menu>
      <span aria-live="polite" className="sr-only">
        {announce}
      </span>
    </>
  )
}

export type { ExportFormat, ExportMenuProps }
export { ExportMenu }
