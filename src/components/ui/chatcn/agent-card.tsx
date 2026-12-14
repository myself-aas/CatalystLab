"use client"

import * as React from "react"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { CheckIcon, CircleXIcon, HandIcon, ModelIcon, ToolIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type AgentStatus = "idle" | "running" | "waiting" | "done" | "failed" | "offline"

interface AgentCardProps extends Omit<React.ComponentProps<"div">, "title"> {
  name: string
  /** What the agent is for, in a sentence or two. */
  description?: React.ReactNode
  /** Model id, set in mono: "claude-sonnet-5-5". */
  model?: React.ReactNode
  /** Tool names the agent may call. */
  tools?: string[]
  /** How many tools show before "+3". Default 4. */
  maxTools?: number
  status?: AgentStatus
  /** Your own mark for the agent. Defaults to a neutral monogram from the name. */
  avatar?: React.ReactNode
  /** `card` for a profile, `row` for a roster or picker. */
  variant?: "card" | "row"
  /** Buttons at the end of the card footer or row. */
  actions?: React.ReactNode
}

const STATUS_TEXT: Record<AgentStatus, string> = {
  idle: "Idle",
  running: "Running",
  waiting: "Waiting for input",
  done: "Done",
  failed: "Failed",
  offline: "Offline",
}

/* -------------------------------------------------------------------------------------------------
 * Monogram
 * -----------------------------------------------------------------------------------------------*/

function initialsOf(name: string) {
  const words = name
    .replace(/\bagent\b/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const source = words.length > 0 ? words : [name]
  return source
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("")
}

/**
 * A stable, color-free mark for an agent: one or two letters on a neutral disc. Agents stay
 * distinguishable without hue, which is the point in a monochrome kit.
 */
function AgentMonogram({
  name,
  size = "md",
  className,
}: {
  name: string
  size?: "sm" | "md"
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="agent-monogram"
      className={cn(
        "bg-chatcn-fill text-chatcn-fg-muted shadow-chatcn-border grid shrink-0 place-items-center rounded-full font-medium select-none",
        size === "md" ? "chatcn-text-13 size-8" : "chatcn-text-12 size-6",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Status
 * -----------------------------------------------------------------------------------------------*/

/**
 * Status in the kit's shared vocabulary: blue works, amber needs you, green is done, red failed.
 * The glyph carries the hue and the label always says it in words.
 */
function AgentStatusBadge({ status }: { status: AgentStatus }) {
  let glyph: React.ReactNode
  switch (status) {
    case "running":
      glyph = <Spinner className="text-chatcn-blue size-3.5" />
      break
    case "waiting":
      glyph = <HandIcon className="text-chatcn-amber size-3.5" />
      break
    case "done":
      glyph = <CheckIcon className="text-chatcn-green size-3.5" />
      break
    case "failed":
      glyph = <CircleXIcon className="text-chatcn-red size-3.5" />
      break
    case "offline":
      glyph = <span className="bg-chatcn-fg-faint size-1.5 rounded-full" />
      break
    default:
      glyph = (
        <span className="size-2 rounded-full shadow-[inset_0_0_0_1.5px_var(--chatcn-border-strong)]" />
      )
  }
  return (
    <span
      data-slot="agent-status"
      data-agent-status={status}
      className={cn(
        "chatcn-text-12 inline-flex shrink-0 items-center gap-1.5",
        status === "running" || status === "waiting" ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
        status === "failed" && "text-chatcn-red",
      )}
    >
      <span aria-hidden="true" className="grid size-3.5 place-items-center">
        {glyph}
      </span>
      {STATUS_TEXT[status]}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Tools
 * -----------------------------------------------------------------------------------------------*/

function ToolChip({ children, enter }: { children: React.ReactNode; enter?: boolean }) {
  return (
    <li
      className={cn(
        "rounded-chatcn-xs bg-chatcn-fill chatcn-text-12 text-chatcn-fg-muted inline-flex h-5 items-center px-1.5 font-mono",
        enter && "ease-chatcn-out transition-opacity duration-150 starting:opacity-0",
      )}
    >
      {children}
    </li>
  )
}

/**
 * Tool chips past `max` fold behind +N. The tooltip previews them; a click opens the rest in place,
 * fading in where they belong, and the same button folds them again.
 */
function AgentTools({ tools, max }: { tools: string[]; max: number }) {
  const [expanded, setExpanded] = React.useState(false)
  const shown = expanded ? tools : tools.slice(0, max)
  const rest = tools.slice(max)
  const toggle = (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={
        expanded ? "Show fewer tools" : `Show ${rest.length} more tools: ${rest.join(", ")}`
      }
      onClick={() => setExpanded((v) => !v)}
      className="chatcn-focus rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-subtle hover:text-chatcn-fg hover:bg-chatcn-fill-hover ease-chatcn-standard inline-flex h-5 items-center px-1.5 tabular-nums transition-colors duration-150 pointer-coarse:h-8"
    >
      {expanded ? "Fewer" : `+${rest.length}`}
    </button>
  )
  return (
    <ul aria-label="Tools" className="flex min-w-0 flex-wrap gap-1">
      {shown.map((tool, i) => (
        <ToolChip key={tool} enter={i >= max}>
          {tool}
        </ToolChip>
      ))}
      {rest.length > 0 ? (
        <li className="inline-flex">
          {expanded ? toggle : <Tooltip content={rest.join(", ")}>{toggle}</Tooltip>}
        </li>
      ) : null}
    </ul>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AgentCard
 * -----------------------------------------------------------------------------------------------*/

/**
 * Who an agent is: name, what it does, the model behind it, the tools it may call and what it is
 * doing now. `card` for a profile or a picker grid, `row` for a roster.
 */
function AgentCard({
  name,
  description,
  model,
  tools,
  maxTools = 4,
  status,
  avatar,
  variant = "card",
  actions,
  className,
  ...props
}: AgentCardProps) {
  const id = React.useId()
  const mark = avatar ?? <AgentMonogram name={name} size={variant === "row" ? "sm" : "md"} />

  if (variant === "row") {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a labelled group of agent details, not a form
      <div
        role="group"
        aria-labelledby={`${id}-name`}
        data-slot="agent-card"
        data-variant="row"
        className={cn(
          "chatcn-text-14 text-chatcn-fg flex min-h-11 min-w-0 items-center gap-3 px-2 py-1.5",
          className,
        )}
        {...props}
      >
        {mark}
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span id={`${id}-name`} className="shrink-0 truncate font-medium">
            {name}
          </span>
          {model ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate font-mono">
              {model}
            </span>
          ) : null}
        </span>
        {status ? <AgentStatusBadge status={status} /> : null}
        {actions ? <span className="flex shrink-0 items-center gap-1">{actions}</span> : null}
      </div>
    )
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of agent details, not a form
    <div
      role="group"
      aria-labelledby={`${id}-name`}
      data-slot="agent-card"
      data-variant="card"
      className={cn(
        "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col gap-3 p-4",
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-start gap-3">
        {mark}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-h-5 min-w-0 items-center gap-2">
            <h3 id={`${id}-name`} className="min-w-0 flex-1 truncate font-medium">
              {name}
            </h3>
            {status ? <AgentStatusBadge status={status} /> : null}
          </div>
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted line-clamp-3 text-pretty">
              {description}
            </p>
          ) : null}
        </div>
      </div>

      {model || (tools && tools.length > 0) ? (
        <dl className="chatcn-text-13 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 ps-11">
          {model ? (
            <>
              <dt className="text-chatcn-fg-subtle flex h-5 items-center gap-1.5">
                <ModelIcon aria-hidden="true" className="size-3.5" />
                Model
              </dt>
              <dd className="chatcn-text-12 text-chatcn-fg flex min-h-5 min-w-0 items-center truncate font-mono">
                {model}
              </dd>
            </>
          ) : null}
          {tools && tools.length > 0 ? (
            <>
              <dt className="text-chatcn-fg-subtle flex h-5 items-center gap-1.5">
                <ToolIcon aria-hidden="true" className="size-3.5" />
                Tools
              </dt>
              <dd className="min-w-0">
                <AgentTools tools={tools} max={maxTools} />
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}

      {actions ? (
        <div className="flex items-center justify-end gap-1.5 ps-11">{actions}</div>
      ) : null}
    </div>
  )
}

export type { AgentCardProps, AgentStatus }
export { AgentCard, AgentMonogram, AgentStatusBadge }
