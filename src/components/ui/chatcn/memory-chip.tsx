"use client"

import type * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { CircleAlertIcon, MemoryIcon, RotateCcwIcon, Undo2Icon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * - `updated`: the turn saved or changed memories. View and Undo.
 * - `forgotten`: the turn removed memories. View and Undo.
 * - `referenced`: the answer used saved memories. View only, so people can see why.
 */
type MemoryChipKind = "updated" | "forgotten" | "referenced"

/** `saving` while the write is in flight, `done` after, `undone` once reverted, `error` if it failed. */
type MemoryChipStatus = "saving" | "done" | "undone" | "error"

interface MemoryChipEntry {
  id: string
  text: React.ReactNode
  /** The previous text for an edit, shown struck through above the new one. */
  previous?: React.ReactNode
}

interface MemoryChipProps extends Omit<React.ComponentProps<"div">, "children"> {
  kind?: MemoryChipKind
  status?: MemoryChipStatus
  /** What was saved, changed, removed or used. Shown by View. */
  memories?: MemoryChipEntry[]
  /** Revert the change. Shows Undo while the status is `done`. Omit for `referenced`. */
  onUndo?: () => void
  /** Open the memory manager. Shows Manage memories in the popover. */
  onManage?: () => void
  /** Retry a failed write. */
  onRetry?: () => void
  /** Override the label. */
  label?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Copy
 * -----------------------------------------------------------------------------------------------*/

function labelFor(kind: MemoryChipKind, status: MemoryChipStatus, count: number) {
  if (status === "saving") return kind === "forgotten" ? "Forgetting" : "Updating memory"
  if (status === "error") return kind === "forgotten" ? "Couldn't forget" : "Couldn't save memory"
  if (status === "undone") return "Change undone"
  if (kind === "referenced") return `Used ${count} ${count === 1 ? "memory" : "memories"}`
  if (kind === "forgotten") return count > 1 ? `Forgot ${count} memories` : "Memory forgotten"
  return "Memory updated"
}

/* -------------------------------------------------------------------------------------------------
 * MemoryChip
 * -----------------------------------------------------------------------------------------------*/

/**
 * The quiet line under an assistant turn that says memory changed: "Memory updated", with View
 * to read exactly what was saved and Undo to take it back. It fades in once the message is done,
 * never mid-stream. The `referenced` kind says which memories shaped the answer.
 */
function MemoryChip({
  kind = "updated",
  status = "done",
  memories = [],
  onUndo,
  onManage,
  onRetry,
  label,
  className,
  ...props
}: MemoryChipProps) {
  const text = label ?? labelFor(kind, status, memories.length)
  const canView = memories.length > 0 && status !== "saving" && status !== "error"
  const canUndo = kind !== "referenced" && status === "done" && onUndo !== undefined

  return (
    <div
      data-slot="memory-chip"
      data-kind={kind}
      data-memory-status={status}
      className={cn(
        "chatcn-text-12 text-chatcn-fg-subtle inline-flex min-w-0 items-center gap-1.5",
        "ease-chatcn-out-soft transition-opacity duration-200 starting:opacity-0",
        className,
      )}
      {...props}
    >
      <span className="grid size-3.5 shrink-0 place-items-center [&_svg]:size-3.5">
        <span
          key={status === "saving" ? "saving" : status === "error" ? "error" : "idle"}
          className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
        >
          {status === "saving" ? (
            <Spinner className="size-3.5" />
          ) : status === "error" ? (
            <CircleAlertIcon aria-hidden="true" className="text-chatcn-red" />
          ) : (
            <MemoryIcon aria-hidden="true" />
          )}
        </span>
      </span>

      <span
        aria-live="polite"
        className={cn("min-w-0 truncate", status === "error" && "text-chatcn-fg-muted")}
      >
        {text}
      </span>

      {canView ? (
        <Popover>
          <PopoverTrigger
            data-slot="memory-chip-view"
            className={cn(
              "chatcn-focus rounded-chatcn-xs text-chatcn-fg-muted hover:text-chatcn-fg relative shrink-0 font-medium",
              "decoration-chatcn-border-strong underline decoration-1 underline-offset-[0.22em] transition-colors duration-150",
              "data-[popup-open]:text-chatcn-fg",
              "pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']",
            )}
          >
            View
          </PopoverTrigger>
          <PopoverContent aria-label="Memories used" side="top" align="start" className="w-80 p-0">
            <MemoryChipPanel kind={kind} memories={memories} onManage={onManage} />
          </PopoverContent>
        </Popover>
      ) : null}

      {canUndo ? (
        <>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            data-slot="memory-chip-undo"
            onClick={onUndo}
            className={cn(
              "chatcn-focus rounded-chatcn-xs text-chatcn-fg-muted hover:text-chatcn-fg relative inline-flex shrink-0 items-center gap-1 font-medium",
              "transition-colors duration-150 [&_svg]:size-3",
              "pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']",
            )}
          >
            <Undo2Icon aria-hidden="true" />
            Undo
          </button>
        </>
      ) : null}

      {status === "error" && onRetry ? (
        <Button size="xs" onClick={onRetry} className="-my-1 ms-0.5">
          <RotateCcwIcon />
          Retry
        </Button>
      ) : null}
    </div>
  )
}

function MemoryChipPanel({
  kind,
  memories,
  onManage,
}: {
  kind: MemoryChipKind
  memories: MemoryChipEntry[]
  onManage?: () => void
}) {
  const heading =
    kind === "referenced"
      ? "Memories used in this answer"
      : kind === "forgotten"
        ? "Removed from memory"
        : "Saved to memory"
  return (
    <div data-slot="memory-chip-panel" className="flex flex-col">
      <p className="chatcn-text-12 text-chatcn-fg-subtle px-3.5 pt-3 pb-1.5 font-medium">
        {heading}
      </p>
      <ul className="chatcn-scroll flex max-h-64 flex-col overflow-y-auto px-3.5 pb-3">
        {memories.map((memory) => (
          <li
            key={memory.id}
            className="border-chatcn-border flex flex-col gap-1 border-t py-2 first:border-t-0 first:pt-0.5"
          >
            {memory.previous ? (
              <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty line-through decoration-1">
                {memory.previous}
              </span>
            ) : null}
            <span
              className={cn(
                "chatcn-text-13 text-chatcn-fg text-pretty",
                kind === "forgotten" && "text-chatcn-fg-muted line-through decoration-1",
              )}
            >
              {memory.text}
            </span>
          </li>
        ))}
      </ul>
      {onManage ? (
        <div className="border-chatcn-border flex justify-end border-t p-1.5">
          <Button size="sm" onClick={onManage}>
            Manage memories
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export type { MemoryChipEntry, MemoryChipKind, MemoryChipProps, MemoryChipStatus }
export { MemoryChip }
