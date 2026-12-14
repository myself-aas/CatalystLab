"use client"

import type * as React from "react"
import {
  AgentIcon,
  BracesIcon,
  FileCodeIcon,
  FileTextIcon,
  FolderIcon,
  LinkIcon,
  PlugIcon,
  UserRoundIcon,
} from "@/lib/chatcn-icons"
import { KIND_NAME, type MentionKind } from "@/lib/chatcn-rich-input"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Kind icons, shared with the mention menu
 * -----------------------------------------------------------------------------------------------*/

type InlineChipKind = MentionKind | "command" | "variable"

const CODE_EXT =
  /\.(tsx?|jsx?|mjs|cjs|py|rb|go|rs|java|kt|swift|c|cpp|h|cs|php|sh|sql|json|ya?ml|toml|css|html|prisma|vue|svelte)$/i

/** The default icon for a mention kind. Files pick code or text by extension. */
function MentionKindIcon({ kind, label = "" }: { kind: MentionKind; label?: string }) {
  switch (kind) {
    case "file":
      return CODE_EXT.test(label) ? <FileCodeIcon /> : <FileTextIcon />
    case "folder":
      return <FolderIcon />
    case "symbol":
      return <BracesIcon />
    case "person":
      return <UserRoundIcon />
    case "agent":
      return <AgentIcon />
    case "connector":
      return <PlugIcon />
    case "url":
      return <LinkIcon />
  }
}

/* -------------------------------------------------------------------------------------------------
 * InlineChip
 *
 * Geometry: 20 px tall inside a 24 px line, so a chip never grows the line box or pushes the text
 * around it. The label carries the chip's baseline, so chip text and prose share one baseline.
 * 4 px radius, 13 px medium type. Mentions sit on a quiet fill with a hairline,
 * commands read as ink, variables are dashed outlines that ask to be filled. Selected chips invert.
 * -----------------------------------------------------------------------------------------------*/

interface InlineChipProps extends Omit<React.ComponentProps<"span">, "children"> {
  kind: InlineChipKind
  /** What the chip shows: a file name, a person, a command name without the slash. */
  label: string
  /** Full value for the tooltip, for example the complete path. */
  value?: string
  /** Overrides the kind icon. Decorative. */
  icon?: React.ReactNode
  /** Selected as a unit, for example by Tab or a click inside an editor. */
  selected?: boolean
  /**
   * Makes the chip focusable outside an editor; Backspace or Delete calls this. Inside the rich
   * prompt input the editor removes chips itself.
   */
  onRemove?: () => void
}

/**
 * A token inside text: a mention, a command or a prompt variable. Reads as "File: runs.ts" to
 * screen readers and as one character to the caret, so Backspace removes it whole.
 */
function InlineChip({
  kind,
  label,
  value,
  icon,
  selected = false,
  onRemove,
  className,
  onKeyDown,
  ...props
}: InlineChipProps) {
  const isMention = kind !== "command" && kind !== "variable"
  const removable = Boolean(onRemove)

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: role is button whenever a handler is set
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is only set with role button
    <span
      data-slot="inline-chip"
      data-kind={kind}
      data-selected={selected ? "" : undefined}
      title={value && value !== label ? value : undefined}
      tabIndex={removable ? 0 : undefined}
      role={removable ? "button" : undefined}
      aria-label={removable ? `${KIND_NAME[kind]}: ${label}` : undefined}
      aria-keyshortcuts={removable ? "Backspace Delete" : undefined}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (!removable || event.defaultPrevented) return
        if (event.key === "Backspace" || event.key === "Delete") {
          event.preventDefault()
          // Hand focus to the neighbour the way text deletion moves the caret.
          const chip = event.currentTarget
          const all = Array.from(
            chip.parentElement?.querySelectorAll<HTMLElement>(
              '[data-slot="inline-chip"][tabindex]',
            ) ?? [],
          )
          const i = all.indexOf(chip)
          const next =
            event.key === "Backspace" ? (all[i - 1] ?? all[i + 1]) : (all[i + 1] ?? all[i - 1])
          next?.focus()
          onRemove?.()
        }
      }}
      className={cn(
        "rounded-chatcn-xs chatcn-text-13 relative mx-px inline-flex h-5 max-w-64 items-center gap-1 align-baseline font-medium whitespace-nowrap select-none",
        "[&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0",
        // Shadows vanish in forced colors; keep an edge.
        "forced-colors:outline-1 forced-colors:outline-solid",
        isMention &&
          "bg-chatcn-fill text-chatcn-fg ps-1 pe-1.5 shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]",
        kind === "command" && "bg-chatcn-fill text-chatcn-fg px-1.5",
        kind === "variable" &&
          "text-chatcn-fg-muted outline-chatcn-border-strong px-1.5 outline-1 -outline-offset-1 outline-dashed",
        selected &&
          (kind === "variable"
            ? "bg-chatcn-fill text-chatcn-fg outline-chatcn-fg outline-solid"
            : "bg-chatcn-accent text-chatcn-accent-fg shadow-none"),
        removable && "chatcn-focus cursor-default",
        className,
      )}
      {...props}
    >
      {isMention ? (
        <span
          aria-hidden="true"
          className={cn(
            "grid shrink-0 place-items-center self-center",
            // Selected, the icon steps back on the accent's own ink, so a themed accent stays legible.
            selected ? "opacity-70" : "text-chatcn-fg-subtle",
          )}
        >
          {icon ?? <MentionKindIcon kind={kind} label={label} />}
        </span>
      ) : null}
      {removable ? null : <span className="sr-only">{KIND_NAME[kind]}: </span>}
      <span className="min-w-0 self-baseline truncate">
        {kind === "command" ? (
          <span aria-hidden="true" className={selected ? "opacity-60" : "text-chatcn-fg-subtle"}>
            /
          </span>
        ) : null}
        {label}
      </span>
    </span>
  )
}

export type { InlineChipKind, InlineChipProps }
export { InlineChip, MentionKindIcon }
