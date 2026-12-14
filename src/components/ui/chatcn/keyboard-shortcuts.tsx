"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/chatcn/dialog"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { hotkeyKeys, useApplePlatform, useChatcnHotkeys } from "@/hooks/use-chatcn-hotkeys"
import { fuzzyMatch } from "@/hooks/use-chatcn-shell-fuzzy"
import { SearchIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types and defaults
 * -----------------------------------------------------------------------------------------------*/

interface Shortcut {
  id: string
  /** What it does, as a specific verb phrase: "Copy last response". */
  label: string
  /** Hotkey strings. Several entries are alternatives, rendered with "or". */
  keys: string | string[]
  /** Area heading: "General", "Chat", "Composer". */
  group: string
  /** When the shortcut applies, shown after the label: "in an empty composer". */
  when?: string
}

/** The shortcuts most chat apps share. Pass your own list to `shortcuts` to change or extend it. */
const defaultShortcuts: Shortcut[] = [
  { id: "palette", label: "Search chats and commands", keys: "mod+k", group: "General" },
  { id: "new-chat", label: "New chat", keys: "mod+shift+o", group: "General" },
  { id: "sidebar", label: "Toggle sidebar", keys: "mod+b", group: "General" },
  { id: "panel", label: "Toggle side panel", keys: "mod+shift+b", group: "General" },
  { id: "settings", label: "Open settings", keys: "mod+comma", group: "General" },
  { id: "shortcuts", label: "Show keyboard shortcuts", keys: "mod+/", group: "General" },
  { id: "copy-response", label: "Copy last response", keys: "mod+shift+c", group: "Chat" },
  { id: "copy-code", label: "Copy last code block", keys: "mod+shift+;", group: "Chat" },
  { id: "regenerate", label: "Retry last response", keys: "mod+shift+r", group: "Chat" },
  { id: "stop", label: "Stop generating", keys: "escape", group: "Chat", when: "while streaming" },
  { id: "reasoning", label: "Expand reasoning", keys: "ctrl+o", group: "Chat" },
  { id: "focus", label: "Focus composer", keys: ["shift+escape", "/"], group: "Composer" },
  { id: "send", label: "Send message", keys: "enter", group: "Composer" },
  { id: "newline", label: "New line", keys: "shift+enter", group: "Composer" },
  {
    id: "edit-last",
    label: "Edit last message",
    keys: "arrowup",
    group: "Composer",
    when: "in an empty composer",
  },
  { id: "attach", label: "Attach files", keys: "mod+u", group: "Composer" },
  { id: "prev-chat", label: "Previous chat", keys: "alt+arrowup", group: "Navigation" },
  { id: "next-chat", label: "Next chat", keys: "alt+arrowdown", group: "Navigation" },
  { id: "rename", label: "Rename chat", keys: "f2", group: "Navigation", when: "in the chat list" },
  {
    id: "delete",
    label: "Delete chat",
    keys: "delete",
    group: "Navigation",
    when: "in the chat list",
  },
]

/* -------------------------------------------------------------------------------------------------
 * ShortcutKeys
 * -----------------------------------------------------------------------------------------------*/

interface ShortcutKeysProps extends React.ComponentProps<"span"> {
  /** One hotkey string, or several alternatives. */
  keys: string | string[]
  /** Force Mac or PC labels. Detected by default. */
  apple?: boolean
}

/**
 * Renders hotkey strings as `Kbd` keys, `⌘ K` on a Mac and `Ctrl K` elsewhere, with "or" between
 * alternatives. Spoken as one phrase: "Command K".
 */
function ShortcutKeys({ keys, apple: appleProp, className, ...props }: ShortcutKeysProps) {
  const detected = useApplePlatform()
  const apple = appleProp ?? detected
  const list = Array.isArray(keys) ? keys : [keys]
  return (
    <span
      data-slot="shortcut-keys"
      className={cn("inline-flex shrink-0 items-center gap-1.5", className)}
      {...props}
    >
      {list.map((combo, i) => (
        <React.Fragment key={combo}>
          {i > 0 ? <span className="chatcn-text-12 text-chatcn-fg-subtle">or</span> : null}
          <span className="inline-flex items-center gap-0.5">
            {hotkeyKeys(combo, apple).map((key, k) => (
              <Kbd key={k}>{key}</Kbd>
            ))}
          </span>
        </React.Fragment>
      ))}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Motion: the dialog fades and scales in from a pointer, and is instant from the keyboard,
 * including the Cmd+/ that opens it.
 * -----------------------------------------------------------------------------------------------*/

let lastModality: "keyboard" | "pointer" = "keyboard"
let tracking = false
function trackModality() {
  if (tracking || typeof document === "undefined") return
  tracking = true
  document.addEventListener("keydown", () => (lastModality = "keyboard"), true)
  document.addEventListener("pointerdown", () => (lastModality = "pointer"), true)
}

/* -------------------------------------------------------------------------------------------------
 * KeyboardShortcuts
 * -----------------------------------------------------------------------------------------------*/

interface KeyboardShortcutsProps {
  shortcuts?: Shortcut[]
  /** Group order. Groups not listed follow in order of appearance. */
  groups?: string[]
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Opens the dialog from anywhere. Default `mod+/`. Pass `null` to bind nothing. */
  hotkey?: string | null
  /** Show the filter field. Default true. */
  filter?: boolean
  title?: React.ReactNode
  description?: React.ReactNode
  /** Force Mac or PC key labels, for screenshots and docs. */
  apple?: boolean
  container?: React.ComponentProps<typeof DialogContent>["container"]
  className?: string
}

/**
 * Every shortcut in one dialog, grouped by area, in two columns on wide screens, with a filter
 * that matches labels and areas. Key labels follow the platform: `⌘` on a Mac, `Ctrl` elsewhere.
 */
function KeyboardShortcuts({
  shortcuts = defaultShortcuts,
  groups: groupOrder = [],
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  hotkey = "mod+/",
  filter = true,
  title = "Keyboard shortcuts",
  description,
  apple,
  container,
  className,
}: KeyboardShortcutsProps) {
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const [query, setQuery] = React.useState("")
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(trackModality, [])
  const [instant, setInstant] = React.useState(true)
  const [prevOpen, setPrevOpen] = React.useState(open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    setInstant(lastModality === "keyboard")
  }

  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
    if (next) setQuery("")
  }
  const openRef = React.useRef(open)
  openRef.current = open
  useChatcnHotkeys(
    hotkey
      ? {
          [hotkey]: () => {
            lastModality = "keyboard"
            setOpen(!openRef.current)
          },
        }
      : {},
  )

  const grouped = React.useMemo(() => {
    const q = query.trim()
    const matches = q
      ? shortcuts.filter(
          (s) => fuzzyMatch(q, s.label) || fuzzyMatch(q, `${s.group} ${s.when ?? ""}`),
        )
      : shortcuts
    const order = [...groupOrder]
    for (const s of shortcuts) if (!order.includes(s.group)) order.push(s.group)
    return order
      .map((group) => ({ group, items: matches.filter((s) => s.group === group) }))
      .filter((g) => g.items.length > 0)
  }, [shortcuts, groupOrder, query])

  return (
    <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
      <DialogContent
        size="lg"
        container={container}
        initialFocus={filter ? inputRef : undefined}
        data-slot="keyboard-shortcuts"
        className={cn(instant && "transition-none", "h-[min(40rem,calc(100dvh-2rem))]", className)}
        backdropClassName={instant ? "transition-none" : undefined}
      >
        <DialogHeader className="pb-4">
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {filter ? (
          <div className="px-5 pb-3">
            <label className="rounded-chatcn-md bg-chatcn-fill flex h-9 items-center gap-2 px-3 pointer-coarse:h-11">
              <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search shortcuts…"
                aria-label="Search shortcuts"
                autoComplete="off"
                spellCheck={false}
                className={cn(
                  "chatcn-text-14 text-chatcn-fg placeholder:text-chatcn-fg-subtle min-w-0 flex-1 bg-transparent outline-none",
                  "pointer-coarse:chatcn-text-16 [&::-webkit-search-cancel-button]:hidden",
                )}
              />
            </label>
          </div>
        ) : null}
        <div className="border-chatcn-border chatcn-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain border-t px-5 pt-5 pb-6">
          {grouped.length ? (
            <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
              {grouped.map(({ group, items }) => (
                <section key={group} aria-label={group} className="flex min-w-0 flex-col">
                  <h3 className="chatcn-text-13 text-chatcn-fg mb-1.5 font-medium">{group}</h3>
                  <dl className="flex flex-col">
                    {items.map((s) => (
                      <div
                        key={s.id}
                        data-slot="keyboard-shortcut"
                        className="flex min-h-9 items-center justify-between gap-4 py-1 pointer-coarse:min-h-11"
                      >
                        <dt className="chatcn-text-14 text-chatcn-fg-muted min-w-0 text-pretty">
                          {s.label}
                          {s.when ? <span className="text-chatcn-fg-subtle"> {s.when}</span> : null}
                        </dt>
                        <dd>
                          <ShortcutKeys keys={s.keys} apple={apple} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 py-12 text-center">
              <p className="chatcn-text-14 text-chatcn-fg">No shortcuts match “{query.trim()}”</p>
              <p className="chatcn-text-13 text-chatcn-fg-subtle">
                Try a verb such as copy, new or stop.
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export type { KeyboardShortcutsProps, Shortcut, ShortcutKeysProps }
export { defaultShortcuts, KeyboardShortcuts, ShortcutKeys }
