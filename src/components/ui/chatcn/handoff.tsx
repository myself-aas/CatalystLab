import type * as React from "react"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { HandoffIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

interface HandoffProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The agent handing over: "Research agent". */
  from: React.ReactNode
  /** The agent taking over: "Coding agent". */
  to: React.ReactNode
  /** Why, in a few words: "needs a code change". Follows a colon. */
  reason?: React.ReactNode
  /** What travelled with the handoff, set small at the end: "3 files, 2 findings". */
  context?: React.ReactNode
  /** `pending` while the next agent spins up. Defaults to `done`. */
  status?: "pending" | "done"
}

/**
 * The marker between two agents in a transcript. One line, a hairline that carries the eye to
 * the next agent's work, and the reason in plain words so nobody wonders why the voice changed.
 * Sits on a trace rail: 32 px row, 16 px glyph 8 px from the start edge.
 */
function Handoff({
  from,
  to,
  reason,
  context,
  status = "done",
  className,
  ...props
}: HandoffProps) {
  return (
    <div
      role="note"
      data-slot="handoff"
      data-handoff-status={status}
      className={cn(
        "chatcn-text-13 text-chatcn-fg-subtle flex min-h-8 min-w-0 items-center gap-2.5 px-2 py-1.5",
        className,
      )}
      {...props}
    >
      <HandoffIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
      <p className="min-w-0 text-pretty">
        {status === "pending" ? (
          <ShimmerText className="font-normal">
            Handing off to <span className="font-medium">{to}</span>
          </ShimmerText>
        ) : (
          <>
            <span className="text-chatcn-fg font-medium">{from}</span> handed off to{" "}
            <span className="text-chatcn-fg font-medium">{to}</span>
          </>
        )}
        {reason ? (
          <>
            <span>: </span>
            <span className="text-chatcn-fg-muted">{reason}</span>
          </>
        ) : null}
      </p>
      <span aria-hidden="true" className="bg-chatcn-border h-px min-w-6 flex-1" />
      {context ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
          {context}
        </span>
      ) : null}
    </div>
  )
}

export type { HandoffProps }
export { Handoff }
