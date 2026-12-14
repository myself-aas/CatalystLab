import type * as React from "react"
import { cn } from "@/lib/utils"

interface SystemNoticeProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** What happened, in a few words: "Switched to a faster model". */
  children: React.ReactNode
  /** A 14 px icon before the text. */
  icon?: React.ReactNode
  /** An optional action after the text, such as a "View summary" or "Undo" button. */
  action?: React.ReactNode
  /** When it happened, shown after the text. */
  time?: React.ReactNode
}

/**
 * A divider-style event in the thread: model switched, context compacted, memory updated, agent
 * joined. Small, centered, muted, between two hairlines. It is part of the transcript, not chrome.
 */
function SystemNotice({ children, icon, action, time, className, ...props }: SystemNoticeProps) {
  return (
    <div
      data-slot="system-notice"
      className={cn(
        "chatcn-text-12 text-chatcn-fg-subtle flex w-full min-w-0 items-center gap-3",
        "before:bg-chatcn-border after:bg-chatcn-border before:h-px before:min-w-6 before:flex-1 after:h-px after:min-w-6 after:flex-1",
        className,
      )}
      {...props}
    >
      <span className="flex max-w-[85%] min-w-0 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-balance [&_svg]:size-3.5 [&_svg]:shrink-0">
        {icon ? (
          <span aria-hidden="true" className="grid place-items-center">
            {icon}
          </span>
        ) : null}
        <span>{children}</span>
        {time ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{time}</span>
          </>
        ) : null}
        {action}
      </span>
    </div>
  )
}

/** A text-sized action for a notice, such as "View summary". */
function SystemNoticeAction({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="system-notice-action"
      className={cn(
        "chatcn-focus rounded-chatcn-xs text-chatcn-fg-muted hover:text-chatcn-fg relative font-medium",
        "decoration-chatcn-border-strong underline decoration-1 underline-offset-[0.22em] transition-colors duration-150",
        "pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']",
        className,
      )}
      {...props}
    />
  )
}

export type { SystemNoticeProps }
export { SystemNotice, SystemNoticeAction }
