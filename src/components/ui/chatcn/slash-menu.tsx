"use client"

import * as React from "react"
import { Kbd } from "@/components/ui/chatcn/kbd"
import {
  MentionMenuEmpty,
  MentionMenuGroup,
  MentionMenuHighlight,
  MentionMenuItem,
  MentionMenuPopup,
  type MentionMenuPopupProps,
} from "@/components/ui/chatcn/mention-menu"
import { LockIcon } from "@/lib/chatcn-icons"
import { rankCommands, type SlashCommand } from "@/lib/chatcn-rich-input"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Usage line
 * -----------------------------------------------------------------------------------------------*/

function variableCount(template: string) {
  return new Set(Array.from(template.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g), (m) => m[1])).size
}

/** What the footer says about the active command: its arguments, or what a template does. */
function usage(command: SlashCommand | undefined) {
  if (!command) return null
  if (command.template) {
    const n = variableCount(command.template)
    return (
      <span>
        Inserts a prompt
        {n ? (
          <>
            {" "}
            with {n} {n === 1 ? "variable" : "variables"}. <Kbd>Tab</Kbd> moves between them.
          </>
        ) : (
          "."
        )}
      </span>
    )
  }
  if (command.immediate) return <span>Runs right away.</span>
  if (command.argumentHint) {
    return (
      <span className="flex min-w-0 items-baseline gap-1.5 font-mono">
        <span className="text-chatcn-fg-muted shrink-0">/{command.name}</span>
        <span className="truncate">{command.argumentHint}</span>
      </span>
    )
  }
  return null
}

/* -------------------------------------------------------------------------------------------------
 * SlashMenu
 * -----------------------------------------------------------------------------------------------*/

interface SlashMenuProps
  extends Omit<
    MentionMenuPopupProps,
    "children" | "label" | "resetKey" | "status" | "footer" | "onSelect"
  > {
  commands: SlashCommand[]
  /** Text typed after the `/`. */
  query: string
  onSelect: (command: SlashCommand) => void
  /** Command names used recently, most recent first. Shown first while the query is empty. */
  recent?: string[]
  /** Most rows. Default 50. */
  limit?: number
  /** Second line of the empty state. */
  emptyHint?: React.ReactNode
  /** Shows the active command's arguments under the list. Default true. */
  showUsage?: boolean
  /** Accessible name. Default "Commands". */
  label?: string
}

/**
 * The `/` popup: commands and skills grouped by category, with descriptions, shortcuts and the
 * active command's arguments. Built from the MentionMenu parts, so keys work the same way.
 */
function SlashMenu({
  commands,
  query,
  onSelect,
  recent,
  limit,
  emptyHint = "Commands start with a letter. Press Esc to type a plain slash.",
  showUsage = true,
  label = "Commands",
  width = 400,
  onActiveChange,
  ...props
}: SlashMenuProps) {
  const groups = React.useMemo(
    () => rankCommands(commands, query, { recent, limit }),
    [commands, query, recent, limit],
  )
  // When some commands carry an icon, the rest keep an empty slot so every name starts on the
  // same edge instead of jumping left and right down the list.
  const anyIcon = groups.some((group) => group.items.some(({ item }) => item.icon))
  const [activeName, setActiveName] = React.useState<string>()
  const active = commands.find((c) => c.name === activeName)
  const footer = showUsage ? usage(active) : null

  return (
    <MentionMenuPopup
      label={label}
      resetKey={query}
      width={width}
      status={
        groups.length === 0 ? <MentionMenuEmpty query={`/${query}`} hint={emptyHint} /> : null
      }
      footer={footer}
      onActiveChange={(id) => {
        onActiveChange?.(id)
        const row = id ? document.getElementById(id) : null
        setActiveName(row?.dataset.value)
      }}
      {...props}
    >
      {groups.map((group) => (
        <MentionMenuGroup key={group.key} heading={group.label}>
          {group.items.map(({ item, labelIndices, detailIndices }) => (
            <MentionMenuItem
              key={item.name}
              value={item.name}
              disabled={item.disabled}
              onSelect={() => onSelect(item)}
            >
              {item.icon ? (
                <span
                  aria-hidden="true"
                  className="text-chatcn-fg-subtle group-data-[active]/mention-item:text-chatcn-fg grid shrink-0 place-items-center"
                >
                  {item.icon}
                </span>
              ) : anyIcon ? (
                <span aria-hidden="true" className="size-4 shrink-0" />
              ) : null}
              <span className="flex min-w-0 shrink-0 items-baseline font-medium">
                <span aria-hidden="true" className="text-chatcn-fg-subtle">
                  /
                </span>
                <MentionMenuHighlight text={item.name} indices={labelIndices} />
              </span>
              {item.disabled && item.disabledReason ? (
                <span className="chatcn-text-13 text-chatcn-fg-subtle flex min-w-0 items-center gap-1">
                  <LockIcon className="size-3.5!" />
                  <span className="truncate">{item.disabledReason}</span>
                </span>
              ) : (
                <MentionMenuHighlight
                  text={item.description}
                  indices={detailIndices}
                  className="chatcn-text-13 text-chatcn-fg-subtle min-w-0 flex-1"
                />
              )}
              {item.shortcut?.length ? (
                <span aria-hidden="true" className="ms-auto flex shrink-0 gap-0.5 ps-2">
                  {item.shortcut.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </span>
              ) : null}
            </MentionMenuItem>
          ))}
        </MentionMenuGroup>
      ))}
    </MentionMenuPopup>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Argument hint
 * -----------------------------------------------------------------------------------------------*/

/**
 * Ghost text after an inserted command, the way a terminal shows usage: `<pr-number> [--strict]`.
 * Decorative and click-through; it disappears as soon as an argument is typed.
 */
function SlashArgumentHint({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="slash-argument-hint"
      aria-hidden="true"
      className={cn(
        "text-chatcn-fg-subtle pointer-events-none font-mono whitespace-pre select-none",
        className,
      )}
      {...props}
    />
  )
}

export type { SlashMenuProps }
export { SlashArgumentHint, SlashMenu }
