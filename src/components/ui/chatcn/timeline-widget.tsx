"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

// Separated facts: each fact carries its dot in the gap before it, and the row clips the dot of
// whichever fact starts a line, so a wrapped row never starts or ends on a separator.
const factRow = "flex flex-wrap overflow-hidden gap-x-3"
const fact =
  "relative -ms-3 ps-3 before:absolute before:start-0 before:w-3 before:text-center before:text-chatcn-fg-subtle before:content-['·']"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type TimelineStatus = "done" | "current" | "upcoming" | "skipped"

interface TimelineItem {
  id: string
  title: string
  /** A time or date in the reader's words: "09:40", "Tue, Oct 21", "Q3 2026". */
  time?: string
  description?: string
  /** Short facts joined with dots. */
  meta?: string[]
  /** Steps use status; events can leave it out. */
  status?: TimelineStatus
  /** Group heading such as a day. Items with the same group render under one heading. */
  group?: string
}

interface TimelineWidgetProps extends Omit<React.ComponentProps<"div">, "title"> {
  title?: React.ReactNode
  description?: React.ReactNode
  items?: TimelineItem[]
  /** `steps` shows progress (done, current, upcoming); `events` is a plain chronology. */
  variant?: "events" | "steps"
  /** Rows to reserve while items stream in. */
  expectedCount?: number
  loading?: boolean
  streaming?: boolean
  card?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Node
 * -----------------------------------------------------------------------------------------------*/

const STATUS_WORDS: Record<TimelineStatus, string> = {
  done: "Done",
  current: "In progress",
  upcoming: "Upcoming",
  skipped: "Skipped",
}

function Node({ status, variant }: { status?: TimelineStatus; variant: "events" | "steps" }) {
  if (variant === "events" || !status) {
    return (
      <span className="bg-chatcn-fg-subtle size-2 rounded-full ring-4 ring-[var(--chatcn-card)]" />
    )
  }
  return (
    <span
      className={cn(
        "grid size-3 place-items-center rounded-full ring-4 ring-[var(--chatcn-card)]",
        "ease-chatcn-out transition-[background-color,box-shadow] duration-150",
        status === "done" && "bg-chatcn-accent",
        status === "current" && "shadow-[inset_0_0_0_1.5px_var(--chatcn-fg)]",
        status === "upcoming" && "shadow-[inset_0_0_0_1.5px_var(--chatcn-border-strong)]",
        status === "skipped" && "shadow-[inset_0_0_0_1.5px_var(--chatcn-border-strong)]",
      )}
    >
      {status === "current" ? <span className="bg-chatcn-accent size-1.5 rounded-full" /> : null}
      {status === "skipped" ? <span className="bg-chatcn-border-strong h-[1.5px] w-1.5" /> : null}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * TimelineWidget
 * -----------------------------------------------------------------------------------------------*/

/**
 * Events or steps on a vertical rail. In `steps` the rail is solid up to the current step and
 * quiet after it, so progress reads without color. Items group under day headings when they
 * carry `group`.
 */
function TimelineWidget({
  title,
  description,
  items: itemsProp,
  variant = "events",
  expectedCount,
  loading = false,
  streaming = false,
  card = true,
  className,
  ...props
}: TimelineWidgetProps) {
  const items = React.useMemo(
    () => (itemsProp ?? []).filter((it) => it && typeof it.title === "string"),
    [itemsProp],
  )
  const pending = loading || (items.length === 0 && streaming)
  const reserved = Math.max(0, (expectedCount ?? (pending ? 3 : 0)) - items.length)
  const groups: { name?: string; items: TimelineItem[] }[] = []
  for (const it of items) {
    const last = groups.at(-1)
    if (last && last.name === it.group) last.items.push(it)
    else groups.push({ name: it.group, items: [it] })
  }
  const lastDone = variant === "steps" ? items.findLastIndex((it) => it.status === "done") : -1

  let index = -1
  return (
    <div
      data-slot="timeline-widget"
      data-variant={variant}
      aria-busy={pending || streaming || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-3",
        card && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm p-4",
        className,
      )}
      {...props}
    >
      {title || description ? (
        <div className="flex flex-col gap-0.5">
          {title ? <h3 className="font-medium text-balance">{title}</h3> : null}
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{description}</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-3">
        {groups.map((group, gi) => (
          <section key={`${group.name ?? ""}-${gi}`} className="flex flex-col gap-1">
            {group.name ? (
              <h4 className="chatcn-text-12 text-chatcn-fg-subtle font-medium">{group.name}</h4>
            ) : null}
            <ol className="flex flex-col">
              {group.items.map((it) => {
                index++
                const i = index
                // The rail stops at the end of each group; the reserved rows continue the last one.
                const isLast =
                  it === group.items.at(-1) && !(gi === groups.length - 1 && reserved > 0)
                // The rail below a node is solid while progress continues past it.
                const solid =
                  variant === "steps"
                    ? i < lastDone || (i === lastDone && items[i + 1]?.status === "current")
                    : false
                return (
                  <li
                    key={it.id}
                    data-status={it.status}
                    aria-current={it.status === "current" ? "step" : undefined}
                    className={cn(
                      "grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2",
                      streaming &&
                        "motion-safe:animate-[chatcn-rise_200ms_var(--chatcn-ease-out-soft)]",
                    )}
                  >
                    <span aria-hidden="true" className="relative flex justify-center">
                      {/* Centered on the 20 px title line (4 + 12 / 2 = 10), not below it. */}
                      <span className="relative z-[1] mt-1 flex h-3 items-center">
                        <Node status={it.status} variant={variant} />
                      </span>
                      {isLast ? null : (
                        <span
                          className={cn(
                            "absolute top-[10px] -bottom-[4px] w-px",
                            solid ? "bg-chatcn-accent" : "bg-chatcn-border",
                          )}
                        />
                      )}
                    </span>
                    <div className={cn("flex min-w-0 flex-col gap-0.5", isLast ? "pb-0" : "pb-4")}>
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span
                          className={cn(
                            "min-w-0 flex-1 text-pretty",
                            it.status === "upcoming" || it.status === "skipped"
                              ? "text-chatcn-fg-muted"
                              : "text-chatcn-fg font-medium",
                            it.status === "skipped" &&
                              "line-through decoration-[var(--chatcn-border-strong)]",
                          )}
                        >
                          {it.title}
                        </span>
                        {it.time ? (
                          <time className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
                            {it.time}
                          </time>
                        ) : null}
                      </div>
                      {variant === "steps" && it.status ? (
                        <span className="sr-only">{STATUS_WORDS[it.status]}</span>
                      ) : null}
                      {it.description ? (
                        <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                          {it.description}
                        </p>
                      ) : null}
                      {it.meta && it.meta.length > 0 ? (
                        <p className={cn(factRow, "chatcn-text-12 text-chatcn-fg-subtle")}>
                          {it.meta.map((m) => (
                            <span key={m} className={fact}>
                              {m}
                            </span>
                          ))}
                        </p>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
        {reserved > 0 ? (
          <ol aria-hidden="true" className="flex flex-col">
            {Array.from({ length: reserved }, (_, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2">
                <span className="relative flex justify-center">
                  <span className="bg-chatcn-fill relative z-[1] mt-1.5 size-2 rounded-full" />
                  {i < reserved - 1 ? (
                    <span className="bg-chatcn-border absolute top-[10px] -bottom-[4px] w-px" />
                  ) : null}
                </span>
                <span className="flex flex-col gap-2 pt-1.5 pb-5">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-2/5" />
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-3/5" />
                </span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  )
}

export type { TimelineItem, TimelineStatus, TimelineWidgetProps }
export { TimelineWidget }
