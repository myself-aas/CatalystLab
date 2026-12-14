"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  type DictationError,
  type DictationStatus,
  dictationErrorMessages,
} from "@/hooks/use-chatcn-dictation"
import { MicIcon, MicOffIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Level bars
 * -----------------------------------------------------------------------------------------------*/

const WEIGHTS = [0.55, 1, 0.8, 0.45]

/**
 * Four bars driven by one input level. Each bar gets its own weight and a little deterministic
 * jitter so speech reads as speech, not as a single bouncing value. Under reduced motion the bars
 * hold still at half height: the state still shows, the movement goes.
 */
function LevelBars({ level }: { level: number }) {
  const l = Math.min(1, Math.max(0, level))
  return (
    <span
      aria-hidden="true"
      data-slot="dictation-level"
      className="flex h-3.5 items-center gap-[2px]"
    >
      {WEIGHTS.map((weight, i) => {
        const jitter = 0.8 + 0.4 * Math.abs(Math.sin(l * 997 + i * 13.37))
        const scale = Math.max(0.2, Math.min(1, l * weight * jitter * 1.6))
        return (
          <span
            key={i}
            style={{ "--bar": scale } as React.CSSProperties}
            className={cn(
              "h-full w-[2px] rounded-full bg-current",
              "scale-y-(--bar) transition-[scale] duration-100 ease-linear",
              "motion-reduce:scale-y-50 motion-reduce:transition-none",
            )}
          />
        )
      })}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * DictationButton
 * -----------------------------------------------------------------------------------------------*/

interface DictationButtonProps
  extends Omit<React.ComponentProps<"button">, "children" | "onError"> {
  status: DictationStatus
  /** Input level from 0 to 1 while listening. From `useChatcnDictation` or your own meter. */
  level?: number
  error?: DictationError
  /** Override the hint shown for an error. Say how to fix it. */
  errorMessage?: React.ReactNode
  onStart?: () => void
  /** Stop listening (and cancel a pending permission prompt). */
  onStop?: () => void
  size?: "sm" | "md"
}

const LABELS: Record<DictationStatus, string> = {
  idle: "Dictate",
  requesting: "Cancel dictation",
  listening: "Stop dictation",
  transcribing: "Transcribing",
  error: "Dictate again",
}

const ANNOUNCE: Partial<Record<DictationStatus, string>> = {
  requesting: "Waiting for microphone permission",
  listening: "Listening",
  transcribing: "Transcribing",
}

const ERROR_TITLES: Record<DictationError, string> = {
  "not-allowed": "Microphone blocked",
  "audio-capture": "No microphone",
  "no-speech": "Nothing heard",
  network: "Speech service unavailable",
  unsupported: "Dictation unavailable",
  unknown: "Dictation stopped",
}

/**
 * Microphone button for the composer. Idle shows the mic; listening inverts the button and shows
 * live level bars; transcribing shows the spinner; an error opens a hint beside the button that
 * says how to fix it. All states share one footprint and crossfade with a 2 px blur.
 */
function DictationButton({
  status,
  level = 0,
  error,
  errorMessage,
  onStart,
  onStop,
  size = "md",
  className,
  onClick,
  ...props
}: DictationButtonProps) {
  const ref = React.useRef<HTMLButtonElement>(null)
  const [hintOpen, setHintOpen] = React.useState(false)

  React.useEffect(() => {
    setHintOpen(status === "error")
  }, [status])

  const listening = status === "listening"
  const busy = status === "transcribing"

  const glyph =
    status === "listening" ? (
      <LevelBars level={level} />
    ) : status === "transcribing" ? (
      <Spinner className="size-4" />
    ) : status === "error" ? (
      <MicOffIcon className="text-chatcn-red" />
    ) : (
      <MicIcon className={cn(status === "requesting" && "opacity-50")} />
    )

  const errorCode = error ?? "unknown"

  return (
    <>
      <Button
        ref={ref}
        variant="ghost"
        size={size === "sm" ? "icon-sm" : "icon-md"}
        aria-label={LABELS[status]}
        aria-pressed={listening}
        aria-busy={status === "requesting" || busy || undefined}
        aria-disabled={busy || undefined}
        data-slot="dictation-button"
        data-dictation-state={status}
        onClick={(event) => {
          onClick?.(event)
          if (event.defaultPrevented || busy) return
          if (status === "listening" || status === "requesting") onStop?.()
          else onStart?.()
        }}
        className={cn(
          "relative pointer-coarse:size-11",
          listening &&
            "bg-chatcn-accent text-chatcn-accent-fg hover:bg-chatcn-accent/90 hover:text-chatcn-accent-fg",
          busy && "cursor-progress",
          className,
        )}
        {...props}
      >
        <span
          key={status}
          className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
        >
          {glyph}
        </span>
      </Button>
      <span aria-live="polite" className="sr-only">
        {ANNOUNCE[status] ?? ""}
      </span>

      <Popover open={hintOpen} onOpenChange={setHintOpen}>
        <PopoverContent
          anchor={ref}
          side="top"
          align="end"
          sideOffset={8}
          initialFocus={false}
          finalFocus={false}
          role="alert"
          data-slot="dictation-error"
          className="flex w-72 flex-col gap-1 p-3"
        >
          <PopoverTitle className="flex items-center gap-1.5">
            <MicOffIcon aria-hidden="true" className="text-chatcn-red size-4" />
            {ERROR_TITLES[errorCode]}
          </PopoverTitle>
          <PopoverDescription>
            {errorMessage ?? dictationErrorMessages[errorCode]}
          </PopoverDescription>
          <div className="mt-2 flex justify-end gap-1.5">
            <PopoverClose render={<Button size="sm" variant="ghost" />}>Dismiss</PopoverClose>
            {errorCode !== "unsupported" ? (
              <Button
                size="sm"
                variant="solid"
                onClick={() => {
                  setHintOpen(false)
                  onStart?.()
                }}
              >
                Try again
              </Button>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </>
  )
}

export type { DictationButtonProps }
export { DictationButton, LevelBars }
