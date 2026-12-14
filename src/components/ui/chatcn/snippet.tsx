"use client"

import * as React from "react"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface SnippetTab {
  /** Shown on the tab and used to remember the choice: "pnpm". */
  label: string
  code: string
}

interface SnippetProps extends Omit<React.ComponentProps<"div">, "children" | "prefix"> {
  /** One line. Or pass `tabs` for the same command in several package managers. */
  code?: string
  tabs?: SnippetTab[]
  /** The prompt glyph before the line. Default `$`; pass `null` for none. */
  prefix?: React.ReactNode
  /**
   * Where the chosen tab is remembered. Every snippet with the same key follows a choice made in
   * any of them, on this page and the next. `null` turns it off.
   */
  storageKey?: string | null
  copyLabel?: string
  onCopyCode?: (code: string) => void
}

const EVENT = "chatcn-snippet-tab"

function readStored(key: string | null) {
  if (!key || typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------------------------------
 * Snippet
 * -----------------------------------------------------------------------------------------------*/

/**
 * A command or one line of code to copy. With tabs it holds the same command for several
 * package managers; pick yours once and every snippet on the page, and the next page, follows.
 * Long lines scroll sideways inside the snippet with soft edges, never wrap, so what you copy is
 * exactly what you see.
 */
function Snippet({
  code,
  tabs,
  prefix = "$",
  storageKey = "chatcn-snippet-tab",
  copyLabel = "Copy command",
  onCopyCode,
  className,
  ...props
}: SnippetProps) {
  const first = tabs?.[0]?.label ?? ""
  const [tab, setTab] = React.useState(first)
  const groupId = React.useId()

  // Read the remembered tab after mount, and follow choices made in other snippets.
  React.useEffect(() => {
    if (!tabs?.length) return
    const sync = (label: string | null) => {
      if (label && tabs.some((t) => t.label === label)) setTab(label)
    }
    sync(readStored(storageKey))
    const onPick = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string; label: string }>).detail
      if (detail.key === storageKey) sync(detail.label)
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey) sync(e.newValue)
    }
    window.addEventListener(EVENT, onPick)
    window.addEventListener("storage", onStorage)
    return () => {
      window.removeEventListener(EVENT, onPick)
      window.removeEventListener("storage", onStorage)
    }
  }, [tabs, storageKey])

  const pick = (label: string) => {
    setTab(label)
    if (!storageKey) return
    try {
      window.localStorage.setItem(storageKey, label)
    } catch {
      // Storage blocked: the choice still holds for this snippet.
    }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { key: storageKey, label } }))
  }

  const current = tabs?.find((t) => t.label === tab) ?? tabs?.[0]
  const line = current?.code ?? code ?? ""

  const onTabKey = (e: React.KeyboardEvent) => {
    if (!tabs?.length) return
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl"
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const i = tabs.findIndex((t) => t.label === current?.label)
    const next = tabs[(i + step + tabs.length) % tabs.length]
    if (!next) return
    pick(next.label)
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next.label}"]`)?.focus()
  }

  return (
    <div
      data-slot="snippet"
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm w-full min-w-0 overflow-hidden",
        className,
      )}
      {...props}
    >
      {tabs?.length ? (
        <div
          role="tablist"
          aria-label="Package manager"
          onKeyDown={onTabKey}
          className="border-chatcn-border flex h-9 items-center gap-0.5 border-b px-1.5"
        >
          {tabs.map((t) => {
            const on = t.label === current?.label
            return (
              <button
                key={t.label}
                type="button"
                role="tab"
                id={`${groupId}-${t.label}`}
                data-tab={t.label}
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => pick(t.label)}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm chatcn-text-12 relative h-7 px-2 font-mono transition-colors duration-150",
                  on ? "text-chatcn-fg" : "text-chatcn-fg-subtle hover:text-chatcn-fg-muted",
                )}
              >
                {t.label}
                {on ? (
                  <span
                    aria-hidden="true"
                    className="bg-chatcn-fg absolute inset-x-2 -bottom-[5px] h-px"
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}
      <div
        {...(tabs?.length
          ? {
              role: "tabpanel" as const,
              "aria-labelledby": `${groupId}-${current?.label}`,
            }
          : {})}
        className="flex h-11 min-w-0 items-center gap-1 ps-3.5 pe-1.5"
      >
        {/* A long command scrolls sideways, so the keyboard has to reach it. */}
        <div
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be reachable by keyboard
          tabIndex={0}
          className="chatcn-scroll rounded-chatcn-sm focus-visible:outline-chatcn-accent relative min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto [mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid rtl:[mask-image:linear-gradient(to_left,#000_calc(100%-1.5rem),transparent)] [&::-webkit-scrollbar]:hidden"
        >
          <code className="chatcn-text-13 flex w-max items-center gap-2 pe-6 font-mono whitespace-pre">
            {prefix !== null ? (
              <span aria-hidden="true" className="text-chatcn-fg-subtle select-none">
                {prefix}
              </span>
            ) : null}
            <span className="text-chatcn-fg">{line}</span>
          </code>
        </div>
        <CopyButton value={line} label={copyLabel} onCopy={onCopyCode} />
      </div>
    </div>
  )
}

/** The same install in the four common package managers. */
function packageManagerTabs(pkg: string, { dev = false }: { dev?: boolean } = {}): SnippetTab[] {
  return [
    { label: "pnpm", code: `pnpm add ${dev ? "-D " : ""}${pkg}` },
    { label: "npm", code: `npm install ${dev ? "-D " : ""}${pkg}` },
    { label: "yarn", code: `yarn add ${dev ? "-D " : ""}${pkg}` },
    { label: "bun", code: `bun add ${dev ? "-d " : ""}${pkg}` },
  ]
}

export type { SnippetProps, SnippetTab }
export { packageManagerTabs, Snippet }
