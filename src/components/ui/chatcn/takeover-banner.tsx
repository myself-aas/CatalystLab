"use client"

import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import {
  CircleStopIcon,
  ComputerUseIcon,
  HandIcon,
  MousePointer2Icon,
  PauseIcon,
  PlayIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * Who drives the browser.
 * - `agent`: the agent is clicking and typing. The banner inverts so it is impossible to miss.
 * - `paused`: the agent stopped and waits. Nothing moves until someone resumes or takes over.
 * - `user`: you are in control. The agent watches nothing; screenshots are paused.
 */
type TakeoverMode = "agent" | "paused" | "user"

interface TakeoverBannerProps extends Omit<React.ComponentProps<"section">, "title"> {
  mode: TakeoverMode
  /** Who is driving in `agent` mode, for example "Claude" or "Research agent". Default "The agent". */
  agentName?: string
  /** Site or app being controlled, set in mono. */
  target?: React.ReactNode
  /** Replace the main line. */
  title?: React.ReactNode
  /** Replace the secondary line. */
  description?: React.ReactNode
  onTakeOver?: () => void
  onPause?: () => void
  onResume?: () => void
  onStop?: () => void
  /** Give control back to the agent from `user` mode. */
  onHandBack?: () => void
  /** `bar` spans its container. `floating` is a pill for the top of a live view. */
  variant?: "bar" | "floating"
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

/** Buttons drawn for the inverted surface: the ghost and solid variants, flipped. */
const invertedGhost = cn(
  buttonVariants({ variant: "ghost", size: "sm" }),
  "text-chatcn-bg/75 hover:bg-chatcn-bg/12 hover:text-chatcn-bg pointer-coarse:h-11",
)
const invertedSolid = cn(
  buttonVariants({ variant: "solid", size: "sm" }),
  "bg-chatcn-bg text-chatcn-fg hover:bg-chatcn-bg/88 pointer-coarse:h-11",
)

function defaults(mode: TakeoverMode, agentName: string) {
  switch (mode) {
    case "agent":
      return {
        icon: <ComputerUseIcon />,
        title: `${agentName} is controlling the browser`,
        description: "Take over at any time. Your input stops the agent.",
      }
    case "paused":
      return {
        icon: <PauseIcon />,
        title: `${agentName} is paused`,
        description: "Nothing happens until you resume or take over.",
      }
    case "user":
      return {
        icon: <MousePointer2Icon />,
        title: "You are in control",
        description: "Screenshots are paused while you drive. Hand back when you are done.",
      }
  }
}

/* -------------------------------------------------------------------------------------------------
 * TakeoverBanner
 * -----------------------------------------------------------------------------------------------*/

/**
 * "The agent is controlling the browser", with Take over, Pause and Stop, and the reverse
 * "You are in control" with Hand back. The agent state inverts the surface: in a monochrome UI,
 * ink on paper is the loudest signal available, and this is the one moment that deserves it.
 */
function TakeoverBanner({
  mode,
  agentName = "The agent",
  target,
  title,
  description,
  onTakeOver,
  onPause,
  onResume,
  onStop,
  onHandBack,
  variant = "bar",
  className,
  ...props
}: TakeoverBannerProps) {
  const copy = defaults(mode, agentName)
  const inverted = mode === "agent"
  // Skip the swap on first paint; play it only when control changes hands.
  const first = React.useRef(mode)
  const changed = React.useRef(false)
  if (mode !== first.current) changed.current = true

  return (
    <section
      aria-label="Browser control"
      data-slot="takeover-banner"
      data-takeover-mode={mode}
      data-variant={variant}
      className={cn(
        // Bar: the end inset matches the space above and below the buttons. Pill: concentric.
        "flex max-w-full min-w-0 items-center",
        // Bar: when the text would drop under 12 rem, the actions wrap to their own row instead.
        variant === "bar" ? "flex-wrap gap-x-3 gap-y-1 ps-4 pe-3.5" : "gap-3 ps-3 pe-1.5",
        "ease-chatcn-out transition-[background-color,color,box-shadow] duration-200 motion-reduce:transition-none",
        variant === "bar" ? "rounded-chatcn-lg min-h-12 py-1.5" : "min-h-10 rounded-full py-1",
        inverted
          ? "bg-chatcn-fg text-chatcn-bg shadow-chatcn-md"
          : "bg-chatcn-surface text-chatcn-fg shadow-chatcn-md",
        // Shadows vanish in forced colors; keep an edge.
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <span
        key={mode}
        aria-hidden="true"
        className={cn(
          "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
          inverted ? "text-chatcn-bg" : "text-chatcn-fg",
          changed.current && "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
        )}
      >
        {copy.icon}
      </span>

      <div
        className={cn(
          "flex min-w-0 flex-col justify-center gap-px py-1",
          variant === "bar" ? "flex-[1_1_12rem]" : "flex-1",
        )}
      >
        {/* A short title stays whole; a long one stops at 70%, so the target always keeps a slice. */}
        <div aria-live="polite" className="chatcn-text-14 flex min-w-0 items-baseline font-medium">
          <span className="max-w-[70%] shrink-0 truncate">{title ?? copy.title}</span>
          {target ? (
            <span
              className={cn(
                "chatcn-text-12 ms-2 min-w-0 truncate font-mono font-normal",
                inverted ? "text-chatcn-bg/65" : "text-chatcn-fg-subtle",
              )}
            >
              {target}
            </span>
          ) : null}
        </div>
        {variant === "bar" ? (
          <div
            className={cn(
              "chatcn-text-12 line-clamp-2 text-pretty",
              inverted ? "text-chatcn-bg/65" : "text-chatcn-fg-subtle",
            )}
          >
            {description ?? copy.description}
          </div>
        ) : null}
      </div>

      <div className="ms-auto flex shrink-0 items-center gap-1">
        {mode === "agent" ? (
          <>
            {onPause ? (
              <button type="button" className={invertedGhost} onClick={onPause}>
                <PauseIcon aria-hidden="true" />
                <span className="max-sm:sr-only">Pause</span>
              </button>
            ) : null}
            {onStop ? (
              <button type="button" className={invertedGhost} onClick={onStop}>
                <CircleStopIcon aria-hidden="true" />
                <span className="max-sm:sr-only">Stop</span>
              </button>
            ) : null}
            {onTakeOver ? (
              <button type="button" className={invertedSolid} onClick={onTakeOver}>
                <HandIcon aria-hidden="true" />
                Take over
              </button>
            ) : null}
          </>
        ) : mode === "paused" ? (
          <>
            {onStop ? (
              <button
                type="button"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
                onClick={onStop}
              >
                <CircleStopIcon aria-hidden="true" />
                <span className="max-sm:sr-only">Stop</span>
              </button>
            ) : null}
            {onTakeOver ? (
              <button
                type="button"
                className={buttonVariants({ variant: "outline", size: "sm" })}
                onClick={onTakeOver}
              >
                <HandIcon aria-hidden="true" />
                Take over
              </button>
            ) : null}
            {onResume ? (
              <button
                type="button"
                className={buttonVariants({ variant: "solid", size: "sm" })}
                onClick={onResume}
              >
                <PlayIcon aria-hidden="true" />
                Resume
              </button>
            ) : null}
          </>
        ) : onHandBack ? (
          <button
            type="button"
            className={buttonVariants({ variant: "solid", size: "sm" })}
            onClick={onHandBack}
          >
            <ComputerUseIcon aria-hidden="true" />
            Hand back
          </button>
        ) : null}
      </div>
    </section>
  )
}

export type { TakeoverBannerProps, TakeoverMode }
export { TakeoverBanner }
