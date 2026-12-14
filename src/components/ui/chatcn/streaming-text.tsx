"use client"

import type * as React from "react"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { useChatcnAnnounce } from "@/hooks/use-chatcn-announce"
import { useChatcnCadence } from "@/hooks/use-chatcn-cadence"
import { cn } from "@/lib/utils"

interface StreamingTextProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The text so far. Append to it as tokens arrive. */
  text: string
  /** True while more text may arrive. */
  streaming?: boolean
  /**
   * Smooth streaming: releases bursty chunks at a steady pace with bounded lag. Off by default;
   * `true` uses 90 characters per second as the floor, or pass your own pace.
   */
  cadence?: boolean | { charsPerSecond?: number; maxLagMs?: number }
  /** Show the square caret while streaming. On by default. */
  caret?: boolean
  /** Announce the finished text to screen readers once. On by default. */
  announce?: boolean
  /** Shown while streaming before the first token, for example a thinking label. */
  placeholder?: React.ReactNode
}

/**
 * Plain text that streams in. Tokens append with no per-character effects; the optional cadence
 * buffer smooths network bursts. Whitespace and line breaks are kept as written.
 */
function StreamingText({
  text,
  streaming = false,
  cadence = false,
  caret = true,
  announce = true,
  placeholder,
  className,
  ...props
}: StreamingTextProps) {
  const options = typeof cadence === "object" ? cadence : {}
  const shown = useChatcnCadence(text, { streaming, enabled: cadence !== false, ...options })
  const live = shown.revealing
  const message = useChatcnAnnounce(live, () => text, { enabled: announce })

  return (
    <div
      data-slot="streaming-text"
      data-streaming={live ? "" : undefined}
      aria-busy={live || undefined}
      className={cn(
        "chatcn-text-15 text-chatcn-fg [overflow-wrap:anywhere] break-words whitespace-pre-wrap",
        className,
      )}
      {...props}
    >
      {shown.text.length === 0 && live && placeholder ? (
        placeholder
      ) : (
        <>
          {shown.text}
          {live && caret ? <StreamingCaret activity={shown.text} /> : null}
        </>
      )}
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {message}
      </span>
    </div>
  )
}

export type { StreamingTextProps }
export { StreamingText }
