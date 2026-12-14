"use client"

import * as React from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { useChatcnMiddleTruncate } from "@/hooks/use-chatcn-middle-truncate"
import {
  FileCodeIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  ImageIcon,
  LinkIcon,
  QuoteIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ContextKind = "file" | "folder" | "selection" | "url" | "page" | "image"

interface ContextItem {
  id: string
  kind: ContextKind
  /** Short name: a file name, a page title, a hostname. */
  label: string
  /** Mono detail after the label: a line range, a path segment. */
  detail?: string
  /** Full value for the native tooltip, for example the complete path or URL. */
  title?: string
  /** Override the kind icon. */
  icon?: React.ReactNode
}

const CODE_EXT =
  /\.(tsx?|jsx?|mjs|py|rb|go|rs|java|kt|swift|c|cpp|h|cs|php|sh|sql|json|ya?ml|toml|css|html|prisma)$/i

function KindIcon({ item }: { item: ContextItem }) {
  if (item.icon) return <>{item.icon}</>
  switch (item.kind) {
    case "file":
      return CODE_EXT.test(item.label) ? <FileCodeIcon /> : <FileTextIcon />
    case "folder":
      return <FolderIcon />
    case "selection":
      return <QuoteIcon />
    case "url":
      return <LinkIcon />
    case "page":
      return <GlobeIcon />
    case "image":
      return <ImageIcon />
  }
}

const KIND_NAME: Record<ContextKind, string> = {
  file: "File",
  folder: "Folder",
  selection: "Selection",
  url: "Link",
  page: "Page",
  image: "Image",
}

/* -------------------------------------------------------------------------------------------------
 * Label
 * -----------------------------------------------------------------------------------------------*/

/**
 * File and image names truncate in the middle and keep their extension (`subscription…2026.ts`),
 * the way an editor tab does; titles, hosts and selections truncate at the end.
 */
function ChipLabel({ item, className }: { item: ContextItem; className?: string }) {
  const fit = useChatcnMiddleTruncate(item.label)
  if (item.kind !== "file" && item.kind !== "image")
    return <span className={cn("min-w-0 truncate", className)}>{item.label}</span>
  return (
    <span
      ref={fit.ref}
      title={item.title ? undefined : fit.title}
      className={cn("block min-w-0 overflow-hidden whitespace-nowrap", className)}
    >
      <span ref={fit.textRef} style={fit.textStyle} aria-hidden="true" dir="auto">
        {fit.text}
      </span>
      <span dir="auto" className="block h-0 overflow-hidden">
        {item.label}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Chip
 * -----------------------------------------------------------------------------------------------*/

const EXIT_MS = 140

function ContextChip({ item, onRemove }: { item: ContextItem; onRemove?: () => void }) {
  const [leaving, setLeaving] = React.useState(false)
  const timer = React.useRef<number>(undefined)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <li
      data-slot="context-chip"
      data-kind={item.kind}
      title={item.title}
      className={cn(
        "group/chip rounded-chatcn-sm bg-chatcn-fill chatcn-text-12 text-chatcn-fg-muted inline-flex h-6 max-w-56 min-w-0 items-center gap-1 ps-1.5",
        "shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]",
        "ease-chatcn-out transition-[opacity,scale] duration-140",
        "motion-safe:animate-[chatcn-tooltip-in_150ms_var(--chatcn-ease-out)]",
        onRemove ? "pe-0.5" : "pe-2",
        leaving && "pointer-events-none scale-96 opacity-0 motion-reduce:scale-100",
      )}
    >
      <span
        aria-hidden="true"
        className="text-chatcn-fg-subtle grid shrink-0 place-items-center [&_svg]:size-3.5"
      >
        <KindIcon item={item} />
      </span>
      <span className="sr-only">{KIND_NAME[item.kind]}: </span>
      <ChipLabel item={item} className="text-chatcn-fg font-medium" />
      {item.detail ? (
        <span className="text-chatcn-fg-subtle shrink-0 font-mono tabular-nums">{item.detail}</span>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${item.label} from context`}
          data-slot="context-chip-remove"
          onClick={(event) => {
            if (leaving) return
            const button = event.currentTarget
            const hadFocus = document.activeElement === button
            setLeaving(true)
            timer.current = window.setTimeout(() => {
              if (hadFocus) {
                const all = Array.from(
                  button
                    .closest("[data-slot=context-chips]")
                    ?.querySelectorAll<HTMLElement>(
                      "[data-slot=context-chip-remove],[data-slot=context-chips-more]",
                    ) ?? [],
                )
                const i = all.indexOf(button)
                ;(all[i + 1] ?? all[i - 1])?.focus({ preventScroll: true })
              }
              onRemove()
            }, EXIT_MS)
          }}
          className={cn(
            "chatcn-focus rounded-chatcn-xs text-chatcn-fg-subtle relative grid size-5 shrink-0 place-items-center",
            // With a mouse the cross stays faint until the chip is hovered, so names read first.
            "pointer-fine:text-chatcn-fg-faint pointer-fine:group-hover/chip:text-chatcn-fg-subtle pointer-fine:focus-visible:text-chatcn-fg",
            "hover:bg-chatcn-fill-active pointer-fine:hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
            "after:absolute after:-inset-3 after:content-[''] pointer-fine:after:hidden [&_svg]:size-3",
          )}
        >
          <XIcon />
        </button>
      ) : null}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ContextChips
 * -----------------------------------------------------------------------------------------------*/

interface ContextChipsProps extends React.ComponentProps<"div"> {
  items: ContextItem[]
  /** Shows remove buttons. */
  onRemove?: (id: string) => void
  /** Chips shown before the rest fold into a "+3" button. Default 3. */
  max?: number
}

/**
 * Context the agent will read with the next message: files, a selection, a URL, the current
 * page. Sits above the input. Past `max`, the rest fold into a "+3" button that lists them.
 */
function ContextChips({ items, onRemove, max = 3, className, ...props }: ContextChipsProps) {
  if (items.length === 0) return null
  const shown = items.slice(0, max)
  const hidden = items.slice(max)

  return (
    <div
      data-slot="context-chips"
      className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}
      {...props}
    >
      <ul aria-label="Attached context" className="flex min-w-0 flex-wrap items-center gap-1">
        {shown.map((item) => (
          <ContextChip
            key={item.id}
            item={item}
            onRemove={onRemove ? () => onRemove(item.id) : undefined}
          />
        ))}
        {hidden.length > 0 ? (
          <li className="flex">
            <Popover>
              <PopoverTrigger
                data-slot="context-chips-more"
                aria-label={`Show ${hidden.length} more`}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm chatcn-text-12 text-chatcn-fg-muted inline-flex h-6 shrink-0 items-center px-1.5 font-medium tabular-nums",
                  "hover:bg-chatcn-fill-hover hover:text-chatcn-fg data-[popup-open]:bg-chatcn-fill-hover ease-chatcn-standard transition-colors duration-150",
                  "pointer-coarse:h-11",
                )}
              >
                +{hidden.length}
              </PopoverTrigger>
              <PopoverContent aria-label="More context" side="top" align="start" className="w-64">
                <ul aria-label="More context" className="flex flex-col">
                  {hidden.map((item) => (
                    <li
                      key={item.id}
                      title={item.title ?? item.label}
                      className="rounded-chatcn-md chatcn-text-13 flex h-8 items-center gap-2 ps-2 pe-1 pointer-coarse:h-11"
                    >
                      <span
                        aria-hidden="true"
                        className="text-chatcn-fg-subtle grid place-items-center [&_svg]:size-4"
                      >
                        <KindIcon item={item} />
                      </span>
                      <span className="text-chatcn-fg min-w-0 truncate">{item.label}</span>
                      {item.detail ? (
                        <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 font-mono tabular-nums">
                          {item.detail}
                        </span>
                      ) : null}
                      {onRemove ? (
                        <button
                          type="button"
                          aria-label={`Remove ${item.label} from context`}
                          onClick={() => onRemove(item.id)}
                          className="chatcn-focus rounded-chatcn-sm text-chatcn-fg-subtle hover:bg-chatcn-fill-hover hover:text-chatcn-fg ms-auto grid size-6 shrink-0 place-items-center transition-colors duration-150 [&_svg]:size-3.5"
                        >
                          <XIcon />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          </li>
        ) : null}
      </ul>
    </div>
  )
}

export type { ContextChipsProps, ContextItem, ContextKind }
export { ContextChips }
