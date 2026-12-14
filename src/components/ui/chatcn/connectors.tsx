"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { SettingsSegmented } from "@/components/ui/chatcn/settings-panel"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  ChevronDownIcon,
  CircleAlertIcon,
  EllipsisIcon,
  LockIcon,
  LogOutIcon,
  RefreshCwIcon,
  SearchIcon,
  TriangleAlertIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ConnectorStatus =
  | "available"
  | "connecting"
  | "connected"
  | "needs-reauth"
  | "error"
  | "disabled"

/** What the agent may do with a tool: run it, ask first, or never. */
type ToolPermission = "allow" | "ask" | "deny"

interface ConnectorTool {
  /** Tool name from the server, set in mono: `create_issue`. */
  name: string
  /** Human label: "Create issues". */
  label?: string
  description?: string
  permission: ToolPermission
  /** `read` tools look things up, `write` tools change something. Groups the list. */
  kind?: "read" | "write"
}

interface Connector {
  id: string
  name: string
  description?: React.ReactNode
  /**
   * The provider's mark. chatcn ships no third-party logos; pass your own image or SVG. Without
   * one, the first letter of the name stands in.
   */
  icon?: React.ReactNode
  /** Groups the directory: "Development", "Productivity". */
  category?: string
  status: ConnectorStatus
  /** Who it is connected as: "aadi@tidewaterpay.com". */
  account?: React.ReactNode
  /** Why the last attempt failed, and what to do. */
  error?: React.ReactNode
  /** Why it is disabled, for the `disabled` status. Default "Managed by your admin". */
  adminNote?: React.ReactNode
  tools?: ConnectorTool[]
}

interface ConnectorsProps extends Omit<React.ComponentProps<"div">, "children"> {
  connectors: Connector[]
  onConnect?: (id: string) => void
  /** Called after the inline confirmation. */
  onDisconnect?: (id: string) => void
  onReconnect?: (id: string) => void
  onPermissionChange?: (connectorId: string, tool: string, permission: ToolPermission) => void
  /** Set every tool of a connector at once. Falls back to `onPermissionChange` per tool. */
  onPermissionChangeAll?: (connectorId: string, permission: ToolPermission) => void
  /** Show the search field. Default true. */
  searchable?: boolean
  /** Show the All, Connected, Available filter. Default true. */
  filterable?: boolean
  /** A connector whose tools start expanded. */
  defaultExpanded?: string
  /** Something at the end of the toolbar, such as an Add custom connector button. */
  action?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * ToolPermissionControl
 * -----------------------------------------------------------------------------------------------*/

const PERMISSIONS: { value: ToolPermission; label: string }[] = [
  { value: "allow", label: "Allow" },
  { value: "ask", label: "Ask" },
  { value: "deny", label: "Deny" },
]

interface ToolPermissionControlProps
  extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  /** Undefined shows no selection, for a mixed "set all" control. */
  value?: ToolPermission
  onValueChange?: (value: ToolPermission) => void
  /** Accessible name: "create_issue permission". */
  label: string
  disabled?: boolean
}

/**
 * Allow, Ask or Deny as one small segmented radio group. Arrow keys move and select. The choice
 * swaps instantly: people set a dozen of these in a row.
 */
function ToolPermissionControl({
  value,
  onValueChange,
  label,
  disabled,
  className,
  ...props
}: ToolPermissionControlProps) {
  return (
    <SettingsSegmented
      size="xs"
      aria-label={label}
      value={value ?? ""}
      onValueChange={(v) => onValueChange?.(v as ToolPermission)}
      disabled={disabled}
      data-slot="tool-permission"
      data-permission={value ?? "mixed"}
      options={PERMISSIONS}
      className={className}
      {...props}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

/** The provider mark in a quiet frame, or the first letter of the name. Never a colored tile. */
function ConnectorMark({ name, icon }: { name: string; icon?: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      data-slot="connector-mark"
      className={cn(
        "bg-chatcn-fill text-chatcn-fg-muted rounded-chatcn-md grid size-8 shrink-0 place-items-center overflow-hidden",
        "chatcn-text-13 font-medium [&_img]:size-5 [&_img]:object-contain [&_svg]:size-4",
      )}
    >
      {icon ?? name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

function ConnectorStatusLabel({ connector }: { connector: Connector }) {
  const { status } = connector
  const base = "chatcn-text-12 inline-flex shrink-0 items-center gap-1.5 [&_svg]:size-3.5"
  let content: React.ReactNode = null
  if (status === "connected") {
    content = (
      <span className={cn(base, "text-chatcn-fg-subtle")}>
        <span aria-hidden="true" className="bg-chatcn-fg size-1.5 rounded-full" />
        Connected
      </span>
    )
  } else if (status === "connecting") {
    content = (
      <span className={cn(base, "text-chatcn-fg-muted")}>
        <Spinner />
        Connecting
      </span>
    )
  } else if (status === "needs-reauth") {
    content = (
      <span className={cn(base, "text-chatcn-fg")}>
        <TriangleAlertIcon aria-hidden="true" className="text-chatcn-fg" />
        Reconnect needed
      </span>
    )
  } else if (status === "error") {
    content = (
      <span className={cn(base, "text-chatcn-fg")}>
        <CircleAlertIcon aria-hidden="true" className="text-chatcn-red" />
        Couldn't connect
      </span>
    )
  } else if (status === "disabled") {
    content = (
      <span className={cn(base, "text-chatcn-fg-subtle")}>
        <LockIcon aria-hidden="true" />
        Off
      </span>
    )
  }
  if (!content) return null
  return (
    <span
      key={status}
      className="inline-flex motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
    >
      {content}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ConnectorRow
 * -----------------------------------------------------------------------------------------------*/

interface ConnectorRowProps extends Omit<React.ComponentProps<"div">, "children"> {
  connector: Connector
  /** Tools panel open state. Controlled. */
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  onConnect?: () => void
  onDisconnect?: () => void
  onReconnect?: () => void
  onPermissionChange?: (tool: string, permission: ToolPermission) => void
  onPermissionChangeAll?: (permission: ToolPermission) => void
}

/**
 * One connector: mark, name, status and the one action that matters for its state. Connected
 * ones expand into their tools, each with Allow, Ask or Deny. Disconnect asks once, inline.
 */
function ConnectorRow({
  connector,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  onConnect,
  onDisconnect,
  onReconnect,
  onPermissionChange,
  onPermissionChangeAll,
  className,
  ...props
}: ConnectorRowProps) {
  const [openState, setOpenState] = React.useState(defaultOpen)
  const tools = connector.tools ?? []
  const hasTools = connector.status === "connected" && tools.length > 0
  const open = hasTools && (openProp ?? openState)
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }
  const [confirming, setConfirming] = React.useState(false)
  const menuTriggerRef = React.useRef<HTMLButtonElement>(null)

  // Leaving the connected state closes the confirmation.
  React.useEffect(() => {
    if (connector.status !== "connected") setConfirming(false)
  }, [connector.status])

  const { status } = connector
  const secondary =
    status === "error" && connector.error
      ? connector.error
      : status === "disabled"
        ? (connector.adminNote ?? "Managed by your admin")
        : (status === "connected" || status === "needs-reauth") && connector.account
          ? connector.account
          : connector.description

  const set = new Set(tools.map((t) => t.permission))
  const all = set.size === 1 ? tools[0]?.permission : undefined

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      render={<div />}
      data-slot="connector"
      data-connector-status={status}
      className={cn("group/connector flex flex-col", className)}
      {...props}
    >
      <div className="flex min-h-16 items-center gap-3 py-3">
        <ConnectorMark name={connector.name} icon={connector.icon} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="chatcn-text-14 text-chatcn-fg truncate font-medium">
              {connector.name}
            </span>
            <span aria-live="polite" className="inline-flex">
              <ConnectorStatusLabel connector={connector} />
            </span>
          </div>
          {secondary ? (
            <p
              className={cn(
                "chatcn-text-13 min-w-0 truncate",
                status === "error" ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
              )}
            >
              {secondary}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {status === "available" || status === "connecting" ? (
            <Button
              size="sm"
              variant="outline"
              disabled={status === "connecting" || !onConnect}
              onClick={onConnect}
              aria-label={`Connect ${connector.name}`}
              className="min-w-20 pointer-coarse:h-11"
            >
              {status === "connecting" ? <Spinner /> : null}
              {status === "connecting" ? "Connecting" : "Connect"}
            </Button>
          ) : status === "needs-reauth" ? (
            <Button
              size="sm"
              variant="solid"
              onClick={onReconnect}
              aria-label={`Reconnect ${connector.name}`}
              className="pointer-coarse:h-11"
            >
              Reconnect
            </Button>
          ) : status === "error" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={onConnect}
              aria-label={`Try again to connect ${connector.name}`}
              className="pointer-coarse:h-11"
            >
              <RefreshCwIcon />
              Try again
            </Button>
          ) : null}

          {hasTools ? (
            <Collapsible.Trigger
              render={<Button size="sm" />}
              aria-label={`${tools.length} ${tools.length === 1 ? "tool" : "tools"} for ${connector.name}`}
              className="pointer-coarse:h-11"
            >
              <span className="tabular-nums">
                {tools.length} {tools.length === 1 ? "tool" : "tools"}
              </span>
              <ChevronDownIcon
                aria-hidden="true"
                className="ease-chatcn-out transition-transform duration-200 group-data-[open]/connector:rotate-180 motion-reduce:transition-none"
              />
            </Collapsible.Trigger>
          ) : null}

          {status === "connected" || status === "needs-reauth" ? (
            <Menu>
              <MenuTrigger
                ref={menuTriggerRef}
                render={<Button size="icon-sm" />}
                aria-label={`More for ${connector.name}`}
                className="pointer-coarse:size-11"
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuContent align="end">
                {onReconnect ? (
                  <MenuItem onClick={onReconnect}>
                    <RefreshCwIcon />
                    Reconnect
                  </MenuItem>
                ) : null}
                {onReconnect ? <MenuSeparator /> : null}
                <MenuItem onClick={() => setConfirming(true)}>
                  <LogOutIcon />
                  Disconnect…
                </MenuItem>
              </MenuContent>
            </Menu>
          ) : null}
        </div>
      </div>

      {confirming ? (
        <DisconnectConfirm
          name={connector.name}
          toolCount={tools.length}
          onCancel={() => {
            setConfirming(false)
            menuTriggerRef.current?.focus()
          }}
          onConfirm={() => {
            setConfirming(false)
            onDisconnect?.()
          }}
        />
      ) : null}

      {hasTools ? (
        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          <ConnectorTools
            connector={connector}
            all={all}
            onPermissionChange={onPermissionChange}
            onPermissionChangeAll={onPermissionChangeAll}
          />
        </Collapsible.Panel>
      ) : null}
    </Collapsible.Root>
  )
}

function ConnectorTools({
  connector,
  all,
  onPermissionChange,
  onPermissionChangeAll,
}: {
  connector: Connector
  all: ToolPermission | undefined
  onPermissionChange?: (tool: string, permission: ToolPermission) => void
  onPermissionChangeAll?: (permission: ToolPermission) => void
}) {
  const tools = connector.tools ?? []
  const groups = [
    { key: "read", title: "Read", items: tools.filter((t) => t.kind === "read") },
    { key: "write", title: "Write", items: tools.filter((t) => t.kind === "write") },
    { key: "other", title: undefined, items: tools.filter((t) => !t.kind) },
  ].filter((g) => g.items.length > 0)

  return (
    <div data-slot="connector-tools" className="flex flex-col gap-3 ps-11 pb-4">
      <div className="bg-chatcn-bg-subtle rounded-chatcn-md flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-1.5 ps-3 pe-1.5">
        <p className="chatcn-text-13 text-chatcn-fg-muted">
          All tools
          {all === undefined ? <span className="text-chatcn-fg-subtle"> · mixed</span> : null}
        </p>
        <ToolPermissionControl
          label={`All ${connector.name} tools permission`}
          value={all}
          onValueChange={(permission) => {
            if (onPermissionChangeAll) onPermissionChangeAll(permission)
            else for (const tool of tools) onPermissionChange?.(tool.name, permission)
          }}
        />
      </div>
      {groups.map((group) => (
        <section key={group.key} aria-label={group.title} className="flex flex-col">
          {group.title ? (
            <h4 className="chatcn-text-12 text-chatcn-fg-subtle flex h-7 items-center gap-1.5 font-medium">
              {group.title}
              <span className="font-normal tabular-nums">{group.items.length}</span>
            </h4>
          ) : null}
          <ul className="flex flex-col">
            {group.items.map((tool) => (
              <li
                key={tool.name}
                data-slot="connector-tool"
                data-permission={tool.permission}
                className="flex min-h-11 items-center gap-3 py-1.5"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="chatcn-text-13 text-chatcn-fg truncate">
                    {tool.label ?? tool.name}
                  </span>
                  <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
                    {tool.label ? <span className="font-mono">{tool.name}</span> : null}
                    {tool.label && tool.description ? <span aria-hidden="true"> · </span> : null}
                    {tool.description}
                  </span>
                </div>
                <ToolPermissionControl
                  label={`${tool.label ?? tool.name} permission`}
                  value={tool.permission}
                  onValueChange={(permission) => onPermissionChange?.(tool.name, permission)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function DisconnectConfirm({
  name,
  toolCount,
  onCancel,
  onConfirm,
}: {
  name: string
  toolCount: number
  onCancel: () => void
  onConfirm: () => void
}) {
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    // After the menu closes and returns focus to its trigger.
    const id = window.requestAnimationFrame(() => cancelRef.current?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(id)
  }, [])
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset implies form semantics here
    <div
      role="group"
      aria-label={`Confirm disconnect ${name}`}
      data-slot="connector-confirm"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          onCancel()
        }
      }}
      className={cn(
        "bg-chatcn-bg-subtle rounded-chatcn-md ms-11 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 py-2 ps-3 pe-1.5",
        "ease-chatcn-out transition-[opacity,translate] duration-200 starting:-translate-y-1 starting:opacity-0",
        "motion-reduce:starting:translate-y-0",
      )}
    >
      <p className="chatcn-text-13 text-chatcn-fg-muted min-w-48 flex-1 text-pretty">
        Disconnect {name}?{" "}
        {toolCount > 0
          ? `Chats lose access to its ${toolCount} ${toolCount === 1 ? "tool" : "tools"}. Your permission choices are kept.`
          : "Chats lose access to it."}
      </p>
      <div className="flex shrink-0 gap-1.5">
        <Button ref={cancelRef} size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="solid" onClick={onConfirm}>
          Disconnect
        </Button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Connectors
 * -----------------------------------------------------------------------------------------------*/

type ConnectorFilter = "all" | "connected" | "available"

/**
 * The connector directory: search, a Connected and Available filter, rows grouped by category,
 * and per-tool permissions for anything connected. Provider marks come in through `icon`.
 */
function Connectors({
  connectors,
  onConnect,
  onDisconnect,
  onReconnect,
  onPermissionChange,
  onPermissionChangeAll,
  searchable = true,
  filterable = true,
  defaultExpanded,
  action,
  className,
  ...props
}: ConnectorsProps) {
  const [query, setQuery] = React.useState("")
  const [filter, setFilter] = React.useState<ConnectorFilter>("all")
  const [expanded, setExpanded] = React.useState<string | undefined>(defaultExpanded)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()

  const isOn = (c: Connector) => c.status === "connected" || c.status === "needs-reauth"
  const counts = {
    all: connectors.length,
    connected: connectors.filter(isOn).length,
    available: connectors.filter((c) => !isOn(c)).length,
  }

  const shown = connectors.filter((c) => {
    if (filter === "connected" && !isOn(c)) return false
    if (filter === "available" && isOn(c)) return false
    if (!q) return true
    const desc = typeof c.description === "string" ? c.description.toLowerCase() : ""
    return (
      c.name.toLowerCase().includes(q) ||
      desc.includes(q) ||
      (c.category?.toLowerCase().includes(q) ?? false)
    )
  })

  const useCategories = shown.some((c) => c.category)
  const groups = useCategories
    ? Array.from(
        shown.reduce((map, c) => {
          const key = c.category ?? "Other"
          map.set(key, [...(map.get(key) ?? []), c])
          return map
        }, new Map<string, Connector[]>()),
        ([title, items]) => ({ title: title as string | undefined, items }),
      )
    : [{ title: undefined as string | undefined, items: shown }]

  return (
    <div
      data-slot="connectors"
      className={cn("chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-4", className)}
      {...props}
    >
      {searchable || filterable || action ? (
        <div className="flex flex-wrap items-center gap-2">
          {searchable ? (
            <div
              className={cn(
                "bg-chatcn-fill rounded-chatcn-md relative flex h-8 min-w-44 flex-1 items-center gap-2 ps-2.5 pe-1",
                "has-[input:focus-visible]:shadow-[0_0_0_1px_var(--chatcn-gray-900),0_0_0_4px_var(--chatcn-alpha-300)]",
                "pointer-coarse:h-11",
              )}
            >
              <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search connectors"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && query) {
                    event.stopPropagation()
                    setQuery("")
                  }
                }}
                placeholder="Search connectors, like “Linear”…"
                className="chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-full min-w-0 flex-1 bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <Button
                  size="icon-xs"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery("")
                    searchRef.current?.focus()
                  }}
                >
                  <XIcon />
                </Button>
              ) : null}
            </div>
          ) : null}
          {filterable ? (
            <SettingsSegmented
              aria-label="Show"
              value={filter}
              onValueChange={(v) => setFilter(v as ConnectorFilter)}
              options={[
                { value: "all", label: "All" },
                {
                  value: "connected",
                  label: (
                    <>
                      Connected{" "}
                      <span className="text-chatcn-fg-subtle tabular-nums">{counts.connected}</span>
                    </>
                  ),
                },
                { value: "available", label: "Available" },
              ]}
            />
          ) : null}
          {action}
        </div>
      ) : null}

      {shown.length === 0 ? (
        <div className="flex flex-col items-start gap-1 py-8">
          <p className="chatcn-text-14 text-chatcn-fg font-medium">
            {q
              ? `No connectors match “${query.trim()}”`
              : filter === "connected"
                ? "Nothing connected yet"
                : "No connectors"}
          </p>
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
            {q
              ? "Check the spelling, or search by what it does, like “issues” or “docs”."
              : filter === "connected"
                ? "Connect a tool and the assistant can read from it and act in it, with your permission."
                : "Connectors you can add will show up here."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <section key={group.title ?? "all"} aria-label={group.title} className="flex flex-col">
              {group.title ? (
                <h3 className="chatcn-text-12 text-chatcn-fg-subtle flex h-7 items-center font-medium">
                  {group.title}
                </h3>
              ) : null}
              <div className="divide-chatcn-border border-chatcn-border flex flex-col divide-y border-t">
                {group.items.map((connector) => (
                  <ConnectorRow
                    key={connector.id}
                    connector={connector}
                    open={expanded === connector.id}
                    onOpenChange={(open) => setExpanded(open ? connector.id : undefined)}
                    onConnect={onConnect ? () => onConnect(connector.id) : undefined}
                    onDisconnect={onDisconnect ? () => onDisconnect(connector.id) : undefined}
                    onReconnect={onReconnect ? () => onReconnect(connector.id) : undefined}
                    onPermissionChange={(tool, permission) =>
                      onPermissionChange?.(connector.id, tool, permission)
                    }
                    onPermissionChangeAll={
                      onPermissionChangeAll
                        ? (permission) => onPermissionChangeAll(connector.id, permission)
                        : undefined
                    }
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

export type {
  Connector,
  ConnectorRowProps,
  ConnectorStatus,
  ConnectorsProps,
  ConnectorTool,
  ToolPermission,
  ToolPermissionControlProps,
}
export { ConnectorMark, ConnectorRow, Connectors, ToolPermissionControl }
