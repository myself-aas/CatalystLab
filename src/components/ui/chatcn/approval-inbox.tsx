"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import {
  CheckIcon,
  ChevronDownIcon,
  FileTextIcon,
  GlobeIcon,
  InboxIcon,
  MinusIcon,
  PencilIcon,
  PlugIcon,
  SquareTerminalIcon,
  ToolIcon,
  Trash2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface PendingApproval {
  id: string
  /** Run the request came from. Used for the run filter. */
  runId: string
  runTitle: string
  /** Tool name from the model, for example `run_command`. Used for the tool filter and icon. */
  tool: string
  /** What will happen, as a verb phrase: "Run pnpm db:migrate". */
  title: React.ReactNode
  /** Mono context: the command, path or URL. */
  detail?: string
  /** Why the agent wants it. Shown when the row is expanded. */
  reason?: React.ReactNode
  /** Tool input, shown as JSON when the row is expanded. */
  input?: unknown
  /** Epoch ms when the request arrived. */
  requestedAt?: number
  icon?: React.ReactNode
}

type ApprovalInboxScope = "once" | "always"

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "
const EXIT_MS = 160

function iconFor(tool: string) {
  const n = tool.toLowerCase()
  if (/bash|shell|command|terminal|exec|run/.test(n)) return <SquareTerminalIcon />
  if (/fetch|browse|url|http|navigate|click/.test(n)) return <GlobeIcon />
  if (/delete|remove|unlink|rm\b/.test(n)) return <Trash2Icon />
  if (/edit|write|patch|replace|create/.test(n)) return <PencilIcon />
  if (/read|open|view|file/.test(n)) return <FileTextIcon />
  if (/mcp|connector|plugin/.test(n)) return <PlugIcon />
  return <ToolIcon />
}

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 45) return "now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m}${NBSP}m`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}${NBSP}h`
  return `${Math.round(h / 24)}${NBSP}d`
}

/** A clock that ticks every 30 s: "2 m ago" does not need a faster one. */
function useNow(active: boolean, fallback: number) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  // Until then times read relative to the newest request, so the first render is stable.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    setNow(Date.now())
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [active])
  return now ?? fallback
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

/** A keyboard Enter or Space on a button arrives as a click with `detail === 0`. */
const fromKeyboard = (event: React.MouseEvent) => event.detail === 0

/* -------------------------------------------------------------------------------------------------
 * Checkbox
 * -----------------------------------------------------------------------------------------------*/

function Check({
  checked,
  onCheckedChange,
  label,
}: {
  checked: boolean | "mixed"
  onCheckedChange: (next: boolean) => void
  label: string
}) {
  const on = checked !== false
  return (
    // biome-ignore lint/a11y/useSemanticElements: a native checkbox cannot be styled to this spec in every engine, and this one needs the mixed state
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      data-slot="approval-inbox-check"
      onClick={() => onCheckedChange(checked !== true)}
      className={cn(
        "chatcn-focus rounded-chatcn-sm group/check relative grid size-7 shrink-0 place-items-center",
        "pointer-coarse:size-11",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-4 place-items-center rounded-[4px] [&_svg]:size-3",
          "ease-chatcn-out transition-[background-color,box-shadow] duration-150",
          on
            ? "bg-chatcn-accent text-chatcn-accent-fg"
            : "shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)] group-hover/check:shadow-[inset_0_0_0_1px_var(--chatcn-fg-subtle)]",
        )}
      >
        {checked === "mixed" ? (
          <MinusIcon strokeWidth={2} />
        ) : (
          <CheckIcon
            strokeWidth={2}
            className={cn(
              "ease-chatcn-out transition-[opacity,scale] duration-150",
              on ? "scale-100 opacity-100" : "scale-50 opacity-0",
            )}
          />
        )}
      </span>
    </button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Filter menu
 * -----------------------------------------------------------------------------------------------*/

function FilterMenu({
  label,
  allLabel,
  value,
  options,
  onValueChange,
  mono,
}: {
  label: string
  allLabel: string
  value: string
  options: { value: string; label: string; count: number }[]
  onValueChange: (value: string) => void
  mono?: boolean
}) {
  const current = options.find((o) => o.value === value)
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="xs"
            className={cn(
              "data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg max-w-40 gap-1 pe-1.5",
              value !== "all" && "bg-chatcn-fill text-chatcn-fg",
            )}
          />
        }
      >
        <span className={cn("truncate", mono && value !== "all" && "font-mono")}>
          {current?.label ?? allLabel}
        </span>
        <ChevronDownIcon aria-hidden="true" className="opacity-60" />
      </MenuTrigger>
      <MenuContent align="end" className="w-60">
        <MenuRadioGroup value={value} onValueChange={(v) => onValueChange(v as string)}>
          <MenuGroup>
            <MenuLabel>{label}</MenuLabel>
            <MenuRadioItem value="all">{allLabel}</MenuRadioItem>
            {options.map((o) => (
              <MenuRadioItem key={o.value} value={o.value}>
                <span className={cn("min-w-0 flex-1 truncate", mono && "chatcn-text-13 font-mono")}>
                  {o.label}
                </span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">{o.count}</span>
              </MenuRadioItem>
            ))}
          </MenuGroup>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Row
 * -----------------------------------------------------------------------------------------------*/

function ApprovalRow({
  approval,
  selected,
  leaving,
  instant,
  now,
  onSelect,
  onApprove,
  onDeny,
}: {
  approval: PendingApproval
  selected: boolean
  leaving: boolean
  instant: boolean
  now: number
  onSelect: (next: boolean) => void
  onApprove: (scope: ApprovalInboxScope, keyboard: boolean) => void
  onDeny: (reason: string | undefined, keyboard: boolean) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [note, setNote] = React.useState("")
  const hasDetails = approval.reason !== undefined || approval.input !== undefined

  return (
    <li
      data-slot="approval-inbox-row"
      data-id={approval.id}
      data-selected={selected ? "" : undefined}
      data-leaving={leaving ? "" : undefined}
      className={cn(
        "grid grid-rows-[1fr]",
        !instant && "ease-chatcn-out transition-[grid-template-rows,opacity] duration-160",
        leaving && "pointer-events-none grid-rows-[0fr] opacity-0",
        "motion-reduce:transition-opacity",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <Collapsible.Root
          open={open}
          onOpenChange={setOpen}
          render={<div />}
          className={cn(
            "group/row border-chatcn-border/70 border-t",
            "ease-chatcn-standard transition-colors duration-150",
            selected && "bg-chatcn-alpha-100",
          )}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: row-level shortcuts for keyboard users; every action also has a button */}
          <div
            className="flex min-w-0 items-start gap-1 py-2 ps-1.5 pe-2"
            onKeyDown={(event) => {
              if (event.target instanceof HTMLInputElement) return
              if (event.metaKey || event.ctrlKey || event.altKey) return
              const key = event.key.toLowerCase()
              if (key === "a") onApprove("once", true)
              else if (key === "d") onDeny(undefined, true)
              else if (key === "x") onSelect(!selected)
              else return
              event.preventDefault()
            }}
          >
            <Check
              checked={selected}
              onCheckedChange={onSelect}
              label={`Select ${typeof approval.title === "string" ? approval.title : "request"}`}
            />
            <Collapsible.Trigger
              disabled={!hasDetails}
              className={cn(
                "rounded-chatcn-md flex min-w-0 flex-1 items-start gap-2.5 px-1.5 py-1 text-start outline-none",
                "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
                "enabled:cursor-pointer",
              )}
            >
              <span
                aria-hidden="true"
                className="text-chatcn-fg-subtle mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-4"
              >
                {approval.icon ?? iconFor(approval.tool)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="chatcn-text-14 text-chatcn-fg flex min-w-0 items-baseline gap-2">
                  <span className="shrink-0 font-medium">{approval.title}</span>
                  {approval.detail ? (
                    <span className="chatcn-text-12 text-chatcn-fg-subtle truncate font-mono">
                      {approval.detail}
                    </span>
                  ) : null}
                </span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5">
                  {/* Keeps a few letters on narrow screens, so the line never starts with a separator. */}
                  <span className="min-w-12 truncate">{approval.runTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 font-mono">{approval.tool}</span>
                  {approval.requestedAt !== undefined ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0 tabular-nums">
                        {ago(now - approval.requestedAt)}
                      </span>
                    </>
                  ) : null}
                </span>
              </span>
              {hasDetails ? (
                <ChevronDownIcon
                  aria-hidden="true"
                  className={cn(
                    "text-chatcn-fg-subtle mt-0.5 size-4 shrink-0",
                    "ease-chatcn-out transition-transform duration-200 group-data-[open]/row:rotate-180 motion-reduce:transition-none",
                  )}
                />
              ) : null}
            </Collapsible.Trigger>
            <div className="flex shrink-0 items-center gap-1 pt-0.5">
              <Button
                size="sm"
                onClick={(event) => onDeny(undefined, fromKeyboard(event))}
                className="pointer-coarse:h-11"
              >
                Deny
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={(event) => onApprove("once", fromKeyboard(event))}
                className="pointer-coarse:h-11"
              >
                Allow
              </Button>
            </div>
          </div>

          <Collapsible.Panel
            className={cn(
              "h-(--collapsible-panel-height) overflow-hidden",
              "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
              "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
            )}
          >
            {/* Starts under the title: check 28 + gap 4 + trigger padding 6 + icon 16 + gap 10, plus the row inset. */}
            <div className="flex flex-col gap-3 ps-[4.375rem] pe-3 pb-3 pointer-coarse:ps-[5.375rem]">
              {approval.reason ? (
                <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{approval.reason}</p>
              ) : null}
              {approval.input !== undefined ? (
                <section
                  data-slot="approval-inbox-input"
                  aria-label="Tool input"
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: long input scrolls, so keyboard users must be able to reach it
                  tabIndex={0}
                  className="rounded-chatcn-md bg-chatcn-inset chatcn-focus chatcn-scroll max-h-56 overflow-auto px-3 py-2.5"
                >
                  <pre className="chatcn-text-12 text-chatcn-fg-muted font-mono [overflow-wrap:anywhere] whitespace-pre-wrap">
                    {stringify(approval.input)}
                  </pre>
                </section>
              ) : null}
              <form
                className="flex flex-wrap items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault()
                  onDeny(note.trim() || undefined, false)
                }}
              >
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Tell the agent what to do instead…"
                  aria-label="Note for the agent"
                  className={cn(
                    "rounded-chatcn-sm chatcn-text-13 text-chatcn-fg chatcn-focus h-7 min-w-40 flex-1 bg-transparent px-2",
                    "placeholder:text-chatcn-fg-subtle shadow-[inset_0_0_0_1px_var(--chatcn-border)] pointer-coarse:h-11",
                  )}
                />
                <Button type="submit" size="sm" disabled={note.trim() === ""}>
                  Deny with note
                </Button>
                <Button size="sm" onClick={(event) => onApprove("always", fromKeyboard(event))}>
                  Always allow <span className="font-mono">{approval.tool}</span>
                </Button>
              </form>
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
      </div>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ApprovalInbox
 * -----------------------------------------------------------------------------------------------*/

interface ApprovalInboxProps extends Omit<React.ComponentProps<"section">, "title"> {
  approvals: PendingApproval[]
  onApprove?: (ids: string[], scope: ApprovalInboxScope) => void
  onDeny?: (ids: string[], reason?: string) => void
  /** Heading. Default "Approvals". */
  title?: React.ReactNode
  /** Show the keyboard hint row under the list. Default true. */
  showShortcuts?: boolean
}

/**
 * Every pending approval across runs in one list. Select rows (or all) to approve or deny them in
 * one go, filter by run or tool, and expand any row to read the reason and the exact tool input.
 * A, D and X act on the focused row. Handled rows fold away; with the keyboard they go at once.
 */
function ApprovalInbox({
  approvals,
  onApprove,
  onDeny,
  title = "Approvals",
  showShortcuts = true,
  className,
  ...props
}: ApprovalInboxProps) {
  const [runFilter, setRunFilter] = React.useState("all")
  const [toolFilter, setToolFilter] = React.useState("all")
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const [leaving, setLeaving] = React.useState<Set<string>>(() => new Set())
  const [instant, setInstant] = React.useState(false)
  const timers = React.useRef<number[]>([])
  React.useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t)
    },
    [],
  )
  const now = useNow(approvals.length > 0, Math.max(0, ...approvals.map((a) => a.requestedAt ?? 0)))
  const headingId = React.useId()
  const listRef = React.useRef<HTMLUListElement>(null)

  // Drop selections and filters that point at approvals that no longer exist.
  const ids = approvals.map((a) => a.id).join("|")
  React.useEffect(() => {
    const present = new Set(ids.split("|"))
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => present.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [ids])

  const runs = Array.from(
    approvals.reduce(
      (m, a) => m.set(a.runId, { label: a.runTitle, count: (m.get(a.runId)?.count ?? 0) + 1 }),
      new Map<string, { label: string; count: number }>(),
    ),
    ([value, { label, count }]) => ({ value, label, count }),
  )
  const tools = Array.from(
    approvals.reduce((m, a) => m.set(a.tool, (m.get(a.tool) ?? 0) + 1), new Map<string, number>()),
    ([value, count]) => ({ value, label: value, count }),
  )
  const effectiveRun =
    runFilter !== "all" && !runs.some((r) => r.value === runFilter) ? "all" : runFilter
  const effectiveTool =
    toolFilter !== "all" && !tools.some((t) => t.value === toolFilter) ? "all" : toolFilter

  const shown = approvals.filter(
    (a) =>
      (effectiveRun === "all" || a.runId === effectiveRun) &&
      (effectiveTool === "all" || a.tool === effectiveTool),
  )
  const shownSelected = shown.filter((a) => selected.has(a.id))
  const allChecked: boolean | "mixed" =
    shownSelected.length === 0 ? false : shownSelected.length === shown.length ? true : "mixed"

  /** Folds rows away, then reports. Keyboard actions skip the fold. */
  const settle = (targets: string[], keyboard: boolean, report: () => void) => {
    // Keep focus in the list: the next row that is not leaving gets it.
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-slot=approval-inbox-row]") ?? [],
    )
    const active = document.activeElement
    const focusedRow = rows.find((r) => r.contains(active))
    const shouldMove = focusedRow && targets.some((id) => focusedRow.dataset.id === id)
    const i = focusedRow ? rows.indexOf(focusedRow) : -1
    const rest = rows.filter((r) => !targets.includes(r.dataset.id ?? ""))
    const nextRow = rest.find((r) => rows.indexOf(r) > i) ?? rest[rest.length - 1]

    setInstant(keyboard)
    setLeaving((prev) => new Set([...prev, ...targets]))
    setSelected((prev) => new Set([...prev].filter((id) => !targets.includes(id))))
    const finish = () => {
      report()
      setLeaving((prev) => new Set([...prev].filter((id) => !targets.includes(id))))
      if (shouldMove) {
        const target =
          nextRow?.querySelector<HTMLElement>("[data-slot=approval-inbox-check]") ?? null
        if (target) target.focus()
        else listRef.current?.closest("section")?.querySelector<HTMLElement>("button")?.focus()
      }
    }
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (keyboard || reduced) finish()
    else timers.current.push(window.setTimeout(finish, EXIT_MS))
  }

  const approve = (targets: string[], scope: ApprovalInboxScope, keyboard: boolean) =>
    settle(targets, keyboard, () => onApprove?.(targets, scope))
  const deny = (targets: string[], reason: string | undefined, keyboard: boolean) =>
    settle(targets, keyboard, () => onDeny?.(targets, reason))

  const batch = shownSelected.length > 0
  const filtered = effectiveRun !== "all" || effectiveTool !== "all"

  return (
    <section
      aria-labelledby={headingId}
      data-slot="approval-inbox"
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col overflow-hidden",
        "chatcn-text-14 text-chatcn-fg forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <header className="flex h-12 min-w-0 items-center gap-1 ps-1.5 pe-2">
        {approvals.length > 0 ? (
          <Check
            checked={allChecked}
            onCheckedChange={(next) =>
              setSelected(next ? new Set(shown.map((a) => a.id)) : new Set())
            }
            label="Select all shown"
          />
        ) : null}
        <div className="flex min-w-0 flex-1 items-center gap-2 px-1.5">
          <h2 id={headingId} className="chatcn-text-14 min-w-0 font-medium">
            <span className="block truncate">
              {batch ? `${shownSelected.length} selected` : title}
            </span>
          </h2>
          {!batch && approvals.length > 0 ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 whitespace-nowrap tabular-nums">
              {filtered ? `${shown.length} of ${approvals.length}` : `${approvals.length} waiting`}
            </span>
          ) : null}
        </div>
        {batch ? (
          <div
            key="batch"
            className="flex shrink-0 items-center gap-1 motion-safe:animate-[chatcn-tooltip-in_150ms_var(--chatcn-ease-out)]"
          >
            <Button
              size="sm"
              onClick={(event) =>
                deny(
                  shownSelected.map((a) => a.id),
                  undefined,
                  fromKeyboard(event),
                )
              }
            >
              Deny {shownSelected.length}
            </Button>
            <Button
              size="sm"
              variant="solid"
              onClick={(event) =>
                approve(
                  shownSelected.map((a) => a.id),
                  "once",
                  fromKeyboard(event),
                )
              }
            >
              Allow {shownSelected.length}
            </Button>
          </div>
        ) : approvals.length > 0 ? (
          <div key="filters" className="flex shrink-0 items-center gap-1">
            {runs.length > 1 ? (
              <FilterMenu
                label="Run"
                allLabel="All runs"
                value={effectiveRun}
                options={runs}
                onValueChange={setRunFilter}
              />
            ) : null}
            {tools.length > 1 ? (
              <FilterMenu
                label="Tool"
                allLabel="All tools"
                value={effectiveTool}
                options={tools}
                onValueChange={setToolFilter}
                mono
              />
            ) : null}
          </div>
        ) : null}
      </header>

      {approvals.length === 0 ? (
        <div
          data-slot="approval-inbox-empty"
          className="border-chatcn-border/70 flex flex-col items-center gap-1 border-t px-6 py-12 text-center"
        >
          <InboxIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-2 size-5" />
          <p className="chatcn-text-14 text-chatcn-fg font-medium">Nothing waiting for you</p>
          <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-72 text-pretty">
            Approvals from every run land here. Agents keep working on other steps while they wait.
          </p>
        </div>
      ) : shown.length === 0 ? (
        <div className="border-chatcn-border/70 flex flex-col items-center gap-2 border-t px-6 py-10 text-center">
          <p className="chatcn-text-13 text-chatcn-fg-subtle">No approvals match these filters.</p>
          <Button
            size="sm"
            onClick={() => {
              setRunFilter("all")
              setToolFilter("all")
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : (
        <ul ref={listRef} aria-labelledby={headingId} className="flex flex-col">
          {shown.map((approval) => (
            <ApprovalRow
              key={approval.id}
              approval={approval}
              selected={selected.has(approval.id)}
              leaving={leaving.has(approval.id)}
              instant={instant}
              now={now}
              onSelect={(next) =>
                setSelected((prev) => {
                  const out = new Set(prev)
                  if (next) out.add(approval.id)
                  else out.delete(approval.id)
                  return out
                })
              }
              onApprove={(scope, keyboard) => approve([approval.id], scope, keyboard)}
              onDeny={(reason, keyboard) => deny([approval.id], reason, keyboard)}
            />
          ))}
        </ul>
      )}

      {showShortcuts && shown.length > 0 ? (
        <footer className="border-chatcn-border/70 chatcn-text-12 text-chatcn-fg-subtle flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-2.5 pointer-coarse:hidden">
          <span className="flex items-center gap-1.5">
            <Kbd>A</Kbd> Allow
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>D</Kbd> Deny
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>X</Kbd> Select
          </span>
          <span className="ms-auto">On the focused row</span>
        </footer>
      ) : null}
    </section>
  )
}

export type { ApprovalInboxProps, ApprovalInboxScope, PendingApproval }
export { ApprovalInbox }
