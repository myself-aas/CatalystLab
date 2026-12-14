"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { ArrowUpRightIcon, CheckIcon, ChevronDownIcon, CopyIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface ChatProvider {
  id: string
  /** The product's name, shown as text. */
  name: string
  /** Builds the link that starts a chat with `query`. */
  href: (query: string) => string
  /** Your own mark for this provider. chatcn ships no third party logos. */
  icon?: React.ReactNode
}

/** Assistants that accept a prompt in the address. Add your own or reorder freely. */
const chatProviders: ChatProvider[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    href: (q) => `https://chatgpt.com/?q=${encodeURIComponent(q)}`,
  },
  { id: "claude", name: "Claude", href: (q) => `https://claude.ai/new?q=${encodeURIComponent(q)}` },
  {
    id: "perplexity",
    name: "Perplexity",
    href: (q) => `https://www.perplexity.ai/search?q=${encodeURIComponent(q)}`,
  },
  { id: "t3", name: "T3 Chat", href: (q) => `https://t3.chat/new?q=${encodeURIComponent(q)}` },
  { id: "v0", name: "v0", href: (q) => `https://v0.app/?q=${encodeURIComponent(q)}` },
]

interface OpenInChatLabels {
  trigger: string
  heading: string
  copy: string
  copied: string
  newTab: string
}

const defaultLabels: OpenInChatLabels = {
  trigger: "Open in chat",
  heading: "Continue this in",
  copy: "Copy prompt",
  copied: "Copied",
  newTab: "opens in a new tab",
}

interface OpenInChatProps {
  /** The prompt handed over. For a page, something like "Read <url> and answer: …". */
  query: string
  providers?: ChatProvider[]
  /** The trigger's look. */
  variant?: "outline" | "ghost" | "subtle"
  size?: "sm" | "md"
  align?: "start" | "center" | "end"
  onOpen?: (provider: ChatProvider) => void
  onCopy?: (query: string) => void
  disabled?: boolean
  labels?: Partial<OpenInChatLabels>
  className?: string
}

/* -------------------------------------------------------------------------------------------------
 * OpenInChat
 * -----------------------------------------------------------------------------------------------*/

/**
 * Hand the current prompt, page or answer to another assistant. The menu lists assistants by
 * name (bring your own marks through `icon`; chatcn draws no third party logos), each opening a
 * new tab with the prompt already in place, and a Copy prompt for anything not on the list. The
 * prompt it will send is shown at the top of the menu, so nobody wonders what leaves the page.
 */
function OpenInChat({
  query,
  providers = chatProviders,
  variant = "outline",
  size = "sm",
  align = "end",
  onOpen,
  onCopy,
  disabled = false,
  labels: labelsProp,
  className,
}: OpenInChatProps) {
  const labels = { ...defaultLabels, ...labelsProp }
  const [copied, setCopied] = React.useState(false)
  const timer = React.useRef(0)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(query)
    } catch {
      // Clipboard blocked: nothing to show beyond the unchanged label.
      return
    }
    onCopy?.(query)
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        data-slot="open-in-chat"
        render={<Button variant={variant} size={size} className={cn("gap-1.5", className)} />}
      >
        {labels.trigger}
        <ChevronDownIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
      </MenuTrigger>
      <MenuContent align={align} className="w-[min(18rem,calc(100vw-2rem))]">
        <MenuGroup>
          <MenuLabel>{labels.heading}</MenuLabel>
          <div className="px-2 pb-1.5">
            <p className="chatcn-text-12 text-chatcn-fg-subtle line-clamp-2 [overflow-wrap:anywhere]">
              {query}
            </p>
          </div>
          {providers.map((p) => (
            <MenuItem
              key={p.id}
              onClick={() => {
                onOpen?.(p)
                window.open(p.href(query), "_blank", "noopener,noreferrer")
              }}
              aria-label={`${p.name}, ${labels.newTab}`}
            >
              {p.icon ? (
                <span
                  aria-hidden="true"
                  className="grid size-4 shrink-0 place-items-center [&_svg]:size-4"
                >
                  {p.icon}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <ArrowUpRightIcon
                aria-hidden="true"
                className="text-chatcn-fg-subtle size-3.5 shrink-0 rtl:-scale-x-100"
              />
            </MenuItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuItem closeOnClick={false} onClick={copy}>
          {copied ? (
            <CheckIcon aria-hidden="true" className="text-chatcn-green size-4" />
          ) : (
            <CopyIcon aria-hidden="true" className="size-4" />
          )}
          <span aria-live="polite">{copied ? labels.copied : labels.copy}</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

export type { ChatProvider, OpenInChatLabels, OpenInChatProps }
export { chatProviders, OpenInChat }
