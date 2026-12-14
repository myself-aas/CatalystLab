"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  GlobeIcon,
  HandIcon,
  LockIcon,
  ShieldCheckIcon,
  ToolIcon,
  ZapIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Modes
 * -----------------------------------------------------------------------------------------------*/

interface ApprovalModeOption {
  id: string
  label: string
  description: string
  icon?: React.ReactNode
  /** The agent acts without asking. Shows a warning tag and asks once before turning on. */
  risky?: boolean
  /** The warning tag on a risky mode, so it never repeats the label. Default "Unsupervised". */
  riskyTag?: string
  disabled?: boolean
}

/** Manual, Auto and Skip. Pass your own list to `modes` to change the copy or add one. */
const approvalModes: ApprovalModeOption[] = [
  {
    id: "manual",
    label: "Manual",
    description: "Asks before every click, form and download, and waits for you.",
    icon: <HandIcon />,
  },
  {
    id: "auto",
    label: "Auto",
    description:
      "Reads, scrolls and navigates on its own. Asks before it submits a form, sends a message or downloads a file.",
    icon: <ShieldCheckIcon />,
  },
  {
    id: "skip",
    label: "Skip approvals",
    description: "Acts on every site without asking. For trusted tasks you are watching.",
    icon: <ZapIcon />,
    risky: true,
  },
]

interface ApprovalModeProps extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  modes?: ApprovalModeOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Accessible name of the group. Default "Approval mode". */
  label?: string
  /** Turn off the inline confirmation for risky modes. */
  skipConfirm?: boolean
  disabled?: boolean
}

/**
 * Manual, Auto or Skip, each with one sentence that says what the agent will do without you.
 * Native radio inputs underneath: arrow keys move, Space selects, and screen readers hear a
 * radio group. A risky mode asks once, inline, before it turns on.
 */
function ApprovalMode({
  modes = approvalModes,
  value: valueProp,
  defaultValue,
  onValueChange,
  label = "Approval mode",
  skipConfirm = false,
  disabled,
  className,
  ...props
}: ApprovalModeProps) {
  const [valueState, setValueState] = React.useState(defaultValue ?? modes[0]?.id ?? "")
  const value = valueProp ?? valueState
  const [confirming, setConfirming] = React.useState<string>()
  const confirmed = React.useRef(new Set<string>())
  const name = React.useId()

  const commit = (id: string) => {
    if (valueProp === undefined) setValueState(id)
    onValueChange?.(id)
  }

  const choose = (mode: ApprovalModeOption) => {
    if (mode.id === value) return
    if (mode.risky && !skipConfirm && !confirmed.current.has(mode.id)) {
      setConfirming(mode.id)
      return
    }
    setConfirming(undefined)
    commit(mode.id)
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="approval-mode"
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex flex-col p-1",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {modes.map((mode) => {
        const checked = mode.id === value
        const pending = confirming === mode.id
        return (
          <div key={mode.id} data-slot="approval-mode-option" className="flex flex-col">
            <label
              data-checked={checked ? "" : undefined}
              data-disabled={disabled || mode.disabled ? "" : undefined}
              className={cn(
                "group/option rounded-chatcn-md relative flex cursor-pointer gap-3 px-3 py-2.5 select-none",
                "ease-chatcn-standard transition-colors duration-150",
                "hover:bg-chatcn-fill-hover data-[checked]:bg-chatcn-fill",
                "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2",
                "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
              )}
            >
              <input
                type="radio"
                name={name}
                value={mode.id}
                checked={confirming ? pending : checked}
                disabled={disabled || mode.disabled}
                onChange={() => choose(mode)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full",
                  "ease-chatcn-out transition-[box-shadow] duration-150",
                  checked
                    ? "shadow-[inset_0_0_0_5px_var(--chatcn-fg)]"
                    : "shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="chatcn-text-14 text-chatcn-fg flex items-center gap-2 font-medium">
                  {mode.label}
                  {mode.risky ? (
                    <span
                      className={cn(
                        "chatcn-text-12 rounded-chatcn-xs inline-flex h-5 items-center px-1.5 font-medium",
                        checked
                          ? "bg-chatcn-fg text-chatcn-bg"
                          : "text-chatcn-fg-subtle shadow-[inset_0_0_0_1px_var(--chatcn-border)]",
                      )}
                    >
                      {mode.riskyTag ?? "Unsupervised"}
                    </span>
                  ) : null}
                </span>
                <span className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
                  {mode.description}
                </span>
              </span>
              {mode.icon ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-4",
                    checked ? "text-chatcn-fg" : "text-chatcn-fg-faint",
                  )}
                >
                  {mode.icon}
                </span>
              ) : null}
            </label>

            {pending ? (
              <RiskyConfirm
                mode={mode}
                onCancel={(root) => {
                  setConfirming(undefined)
                  // Back to the mode that is still on, so arrow keys keep working from there.
                  root
                    ?.closest("[data-slot=approval-mode]")
                    ?.querySelector<HTMLInputElement>(`input[value="${value}"]`)
                    ?.focus()
                }}
                onConfirm={() => {
                  confirmed.current.add(mode.id)
                  setConfirming(undefined)
                  commit(mode.id)
                }}
              />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function RiskyConfirm({
  mode,
  onCancel,
  onConfirm,
}: {
  mode: ApprovalModeOption
  onCancel: (from: HTMLElement | null) => void
  onConfirm: () => void
}) {
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => cancelRef.current?.focus({ preventScroll: true }), [])
  const cancel = () => onCancel(cancelRef.current)
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would nest form semantics in a radio group
    <div
      role="group"
      aria-label={`Confirm ${mode.label.toLowerCase()}`}
      data-slot="approval-mode-confirm"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          cancel()
        }
      }}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 ps-10 pe-2",
        "ease-chatcn-out transition-[opacity,translate] duration-200",
        "starting:-translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0",
      )}
    >
      <p className="chatcn-text-13 text-chatcn-fg-muted min-w-48 flex-1 text-pretty">
        Every action will run without asking. Hard blocks still apply.
      </p>
      <div className="flex shrink-0 gap-1.5">
        <Button ref={cancelRef} size="sm" onClick={cancel}>
          Cancel
        </Button>
        <Button size="sm" variant="solid" onClick={onConfirm}>
          Skip approvals
        </Button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Grants
 * -----------------------------------------------------------------------------------------------*/

type ApprovalGrantScope = "once" | "session" | "always"

interface ApprovalGrant {
  id: string
  kind: "site" | "tool"
  /** Host for sites (`github.com`), tool name for tools (`edit_file`). Set in mono. */
  name: string
  /** Human label for tools, for example "Edit files". */
  label?: React.ReactNode
  scope: ApprovalGrantScope
  /** One quiet line: where and when it was granted. */
  detail?: React.ReactNode
  /** Favicon or tool icon. Defaults to a globe or a wrench. */
  icon?: React.ReactNode
}

const SCOPE_LABEL: Record<ApprovalGrantScope, string> = {
  once: "Allowed once",
  session: "This session",
  always: "Always allowed",
}

const EXIT_MS = 160

interface ApprovalGrantsProps extends React.ComponentProps<"div"> {
  grants: ApprovalGrant[]
  onRevoke?: (grant: ApprovalGrant) => void
  /** Revoke everything in one go. Shows a Revoke all button when there are two or more grants. */
  onRevokeAll?: () => void
}

/**
 * What the agent may do without asking, per site and per tool, each with its scope and a Revoke
 * button. Revoked rows fold away in 160 ms; the list never jumps.
 */
function ApprovalGrants({
  grants,
  onRevoke,
  onRevokeAll,
  className,
  ...props
}: ApprovalGrantsProps) {
  const [leaving, setLeaving] = React.useState<Set<string>>(() => new Set())
  const timers = React.useRef<number[]>([])
  React.useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t)
    },
    [],
  )

  const revoke = (grant: ApprovalGrant, button: HTMLButtonElement) => {
    // Keep keyboard focus in the list: move it to the next Revoke button, or the previous one.
    const all = Array.from(
      button
        .closest("[data-slot=approval-grants]")
        ?.querySelectorAll<HTMLButtonElement>(
          "[data-slot=approval-grant-revoke]:not([disabled])",
        ) ?? [],
    )
    const i = all.indexOf(button)
    const nextFocus = all[i + 1] ?? all[i - 1]
    const hadFocus = document.activeElement === button
    setLeaving((prev) => new Set(prev).add(grant.id))
    timers.current.push(
      window.setTimeout(() => {
        if (hadFocus) nextFocus?.focus({ preventScroll: true })
        onRevoke?.(grant)
        setLeaving((prev) => {
          const next = new Set(prev)
          next.delete(grant.id)
          return next
        })
      }, EXIT_MS),
    )
  }

  const sites = grants.filter((g) => g.kind === "site")
  const tools = grants.filter((g) => g.kind === "tool")

  return (
    <div data-slot="approval-grants" className={cn("flex flex-col gap-4", className)} {...props}>
      {grants.length === 0 ? (
        <div className="flex flex-col gap-1 px-1 py-2">
          <p className="chatcn-text-14 text-chatcn-fg font-medium">No saved permissions</p>
          <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-sm text-pretty">
            When you choose Always allow, the site or tool shows up here so you can take it back.
          </p>
        </div>
      ) : (
        [
          { title: "Sites", items: sites },
          { title: "Tools", items: tools },
        ].map(({ title, items }) =>
          items.length === 0 ? null : (
            <section key={title} className="flex flex-col gap-1">
              <div className="flex h-7 items-center justify-between px-1">
                <h4 className="chatcn-text-12 text-chatcn-fg-subtle font-medium">
                  {title}
                  <span className="ms-1.5 font-normal tabular-nums">{items.length}</span>
                </h4>
                {title === "Sites" && onRevokeAll && grants.length > 1 ? (
                  <Button size="xs" onClick={onRevokeAll}>
                    Revoke all
                  </Button>
                ) : null}
              </div>
              <ul className="flex flex-col">
                {items.map((grant) => (
                  <GrantRow
                    key={grant.id}
                    grant={grant}
                    leaving={leaving.has(grant.id)}
                    onRevoke={onRevoke ? revoke : undefined}
                  />
                ))}
              </ul>
            </section>
          ),
        )
      )}
    </div>
  )
}

function GrantRow({
  grant,
  leaving,
  onRevoke,
}: {
  grant: ApprovalGrant
  leaving: boolean
  onRevoke?: (grant: ApprovalGrant, button: HTMLButtonElement) => void
}) {
  return (
    <li
      data-slot="approval-grant"
      data-scope={grant.scope}
      className={cn(
        "ease-chatcn-out grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-160",
        leaving && "grid-rows-[0fr] opacity-0",
        "motion-reduce:transition-opacity",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="rounded-chatcn-md hover:bg-chatcn-fill-hover ease-chatcn-standard flex min-h-11 items-center gap-2.5 px-1 py-1.5 transition-colors duration-150">
          {/* The mark sits inline on the name's line, at text size, not in a tile. */}
          <span
            aria-hidden="true"
            className="text-chatcn-fg-subtle grid h-5 w-4 shrink-0 place-items-center self-start [&_img]:size-4 [&_svg]:size-4"
          >
            {grant.icon ?? (grant.kind === "site" ? <GlobeIcon /> : <ToolIcon />)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="chatcn-text-14 text-chatcn-fg flex min-w-0 items-baseline gap-2">
              {grant.label ? <span className="shrink-0 font-medium">{grant.label}</span> : null}
              <span
                className={cn(
                  "truncate font-mono",
                  grant.label
                    ? "chatcn-text-12 text-chatcn-fg-subtle"
                    : "chatcn-text-13 font-medium",
                )}
              >
                {grant.name}
              </span>
            </span>
            <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
              <span className={cn(grant.scope === "always" && "text-chatcn-fg-muted font-medium")}>
                {SCOPE_LABEL[grant.scope]}
              </span>
              {grant.detail ? (
                <>
                  <span aria-hidden="true"> · </span>
                  {grant.detail}
                </>
              ) : null}
            </span>
          </span>
          {onRevoke ? (
            <Button
              size="xs"
              data-slot="approval-grant-revoke"
              disabled={leaving}
              aria-label={`Revoke ${grant.name}`}
              onClick={(event) => onRevoke(grant, event.currentTarget)}
              className="pointer-coarse:h-9"
            >
              Revoke
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Hard blocks
 * -----------------------------------------------------------------------------------------------*/

const hardBlocks = [
  "Purchases and payments",
  "Creating accounts",
  "Deleting data permanently",
  "Changing passwords and security settings",
]

interface ApprovalHardBlocksProps extends Omit<React.ComponentProps<"div">, "title"> {
  items?: React.ReactNode[]
  title?: React.ReactNode
  description?: React.ReactNode
}

/**
 * Actions that stay blocked in every mode. Calm on purpose: a lock and a plain list on an inset
 * surface, not a red alert. Nothing is wrong; these are simply yours to do.
 */
function ApprovalHardBlocks({
  items = hardBlocks,
  title = "Always blocked",
  description = "These stay blocked in every mode. The agent stops and hands them to you.",
  className,
  ...props
}: ApprovalHardBlocksProps) {
  return (
    <div
      data-slot="approval-hard-blocks"
      className={cn(
        "bg-chatcn-inset rounded-chatcn-lg dark:shadow-chatcn-border flex gap-3 p-4",
        className,
      )}
      {...props}
    >
      <LockIcon aria-hidden="true" className="text-chatcn-fg-muted mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <p className="chatcn-text-14 text-chatcn-fg font-medium">{title}</p>
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{description}</p>
        </div>
        <ul className="chatcn-text-13 text-chatcn-fg-muted grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2">
              {/* The bullet sits on the first line, so a wrapped item reads as one. */}
              <span aria-hidden="true" className="flex h-5 shrink-0 items-center">
                <span className="bg-chatcn-fg-faint size-1 rounded-full" />
              </span>
              <span className="min-w-0 text-pretty">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

interface HardBlockNoticeProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** What the agent was about to do, for example "Place order". */
  action: React.ReactNode
  /** Where, set in mono. */
  target?: React.ReactNode
  /** Why it is blocked. Default: blocked in every approval mode. */
  reason?: React.ReactNode
  onTakeOver?: () => void
}

/**
 * Inline notice for the moment the agent reaches a hard block inside a run. One line, a lock, and
 * Take over. It reads like a handoff, not an error.
 */
function HardBlockNotice({
  action,
  target,
  reason = "Blocked in every approval mode. Finish this step yourself and the agent will carry on.",
  onTakeOver,
  className,
  ...props
}: HardBlockNoticeProps) {
  return (
    <div
      role="status"
      data-slot="hard-block-notice"
      className={cn(
        "bg-chatcn-inset rounded-chatcn-lg dark:shadow-chatcn-border flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2 py-3 ps-4 pe-3",
        className,
      )}
      {...props}
    >
      <LockIcon aria-hidden="true" className="text-chatcn-fg-muted mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
        <div className="chatcn-text-14 text-chatcn-fg min-w-0 truncate font-medium">
          {action}
          {target ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle ms-2 font-mono font-normal">
              {target}
            </span>
          ) : null}
        </div>
        <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{reason}</p>
      </div>
      {onTakeOver ? (
        <Button
          size="sm"
          variant="outline"
          onClick={onTakeOver}
          className="ms-auto shrink-0 self-center"
        >
          <HandIcon />
          Take over
        </Button>
      ) : null}
    </div>
  )
}

export type {
  ApprovalGrant,
  ApprovalGrantScope,
  ApprovalGrantsProps,
  ApprovalHardBlocksProps,
  ApprovalModeOption,
  ApprovalModeProps,
  HardBlockNoticeProps,
}
export {
  ApprovalGrants,
  ApprovalHardBlocks,
  ApprovalMode,
  approvalModes,
  HardBlockNotice,
  hardBlocks,
}
