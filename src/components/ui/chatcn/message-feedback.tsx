"use client"

import { Popover } from "@base-ui/react/popover"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { ThumbsDownIcon, ThumbsUpIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

type FeedbackValue = "up" | "down"

interface MessageFeedbackProps extends Omit<React.ComponentProps<"div">, "defaultValue"> {
  /** Controlled rating. `null` means not rated. */
  value?: FeedbackValue | null
  defaultValue?: FeedbackValue | null
  onValueChange?: (value: FeedbackValue | null) => void
  /** Reasons offered after a thumbs down. Pass an empty array to skip the question. */
  reasons?: string[]
  /** `chips` asks inline under the toolbar, `popover` asks in a popover with a note field. */
  reasonMode?: "chips" | "popover"
  /** Called when the user picks reasons (and, in the popover, writes a note). */
  onReason?: (reasons: string[], note?: string) => void
  /** Confirmation shown after a rating. Defaults to "Thanks for the feedback". */
  thanks?: string
}

const DEFAULT_REASONS = [
  "Not factually correct",
  "Didn’t follow instructions",
  "Code doesn’t work",
  "Too long",
  "Something else",
]

/* -------------------------------------------------------------------------------------------------
 * Thumb
 * -----------------------------------------------------------------------------------------------*/

/** A thumb that swaps outline for filled with a 150 ms blur crossfade, only when clicked. */
const Thumb = React.forwardRef<
  HTMLButtonElement,
  { kind: FeedbackValue; active: boolean; animate: boolean } & React.ComponentProps<"button">
>(function Thumb({ kind, active, animate, className, ...props }, ref) {
  const Icon = kind === "up" ? ThumbsUpIcon : ThumbsDownIcon
  const label = kind === "up" ? "Good response" : "Bad response"
  return (
    <Tooltip content={label}>
      <Button
        ref={ref}
        size="icon-sm"
        aria-label={label}
        aria-pressed={active}
        data-slot="message-feedback-button"
        className={cn(
          "relative",
          active ? "text-chatcn-fg" : "text-chatcn-fg-subtle hover:text-chatcn-fg",
          "pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']",
          className,
        )}
        {...props}
      >
        <span
          key={active ? "on" : "off"}
          className={cn(
            "grid place-items-center",
            animate && "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
          )}
        >
          <Icon fill={active ? "currentColor" : "none"} />
        </span>
      </Button>
    </Tooltip>
  )
})

/* -------------------------------------------------------------------------------------------------
 * Reasons
 * -----------------------------------------------------------------------------------------------*/

function ReasonChip({
  pressed,
  className,
  ...props
}: React.ComponentProps<"button"> & { pressed?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cn(
        "chatcn-focus chatcn-press chatcn-text-12 inline-flex h-7 items-center rounded-full px-2.5 font-medium whitespace-nowrap select-none",
        "ease-chatcn-standard transition-[background-color,color,box-shadow,scale] duration-150",
        pressed
          ? "bg-chatcn-accent text-chatcn-accent-fg"
          : "bg-chatcn-card text-chatcn-fg-muted shadow-chatcn-xs hover:bg-chatcn-fill-hover hover:text-chatcn-fg",
        "pointer-coarse:h-9",
        className,
      )}
      {...props}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * MessageFeedback
 * -----------------------------------------------------------------------------------------------*/

/**
 * Thumbs up and down. Up says thanks. Down asks what went wrong, inline or in a popover, and
 * then says thanks. Place it inside `MessageActions`; its parts join the toolbar row.
 */
function MessageFeedback({
  value: valueProp,
  defaultValue = null,
  onValueChange,
  reasons = DEFAULT_REASONS,
  reasonMode = "chips",
  onReason,
  thanks = "Thanks for the feedback",
  className,
  ...props
}: MessageFeedbackProps) {
  const [valueState, setValueState] = React.useState<FeedbackValue | null>(defaultValue)
  const value = valueProp !== undefined ? valueProp : valueState
  const [asking, setAsking] = React.useState(false)
  const [picked, setPicked] = React.useState<string[]>([])
  const [note, setNote] = React.useState("")
  const [thanksPhase, setThanksPhase] = React.useState<"hidden" | "in" | "out">("hidden")
  // Animate the icon swap only for pointer clicks. Keyboard-triggered changes are instant.
  const [animate, setAnimate] = React.useState(false)
  const pointer = React.useRef(false)
  const titleId = React.useId()

  React.useEffect(() => {
    if (thanksPhase === "hidden") return
    const id = window.setTimeout(
      () => setThanksPhase(thanksPhase === "in" ? "out" : "hidden"),
      thanksPhase === "in" ? 2400 : 150,
    )
    return () => window.clearTimeout(id)
  }, [thanksPhase])

  const set = (next: FeedbackValue | null) => {
    setAnimate(pointer.current)
    pointer.current = false
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  const choose = (kind: FeedbackValue) => {
    const next = value === kind ? null : kind
    set(next)
    setPicked([])
    setNote("")
    if (next === "down" && reasons.length > 0) {
      setAsking(true)
      setThanksPhase("hidden")
    } else {
      setAsking(false)
      setThanksPhase(next ? "in" : "hidden")
    }
  }

  const submit = (list: string[], text?: string) => {
    onReason?.(list, text?.trim() || undefined)
    setAsking(false)
    setThanksPhase("in")
  }

  const markPointer = () => {
    pointer.current = true
  }

  const group = (
    // biome-ignore lint/a11y/useSemanticElements: a pair of toggles, not a form fieldset
    <div
      role="group"
      aria-label="Rate this response"
      data-slot="message-feedback"
      data-feedback={value ?? undefined}
      // `contents` lets the thumbs and the reason row join the toolbar's flex row.
      className={cn("contents", className)}
      {...props}
    >
      <Thumb
        kind="up"
        active={value === "up"}
        animate={animate}
        onPointerDown={markPointer}
        onClick={() => choose("up")}
      />
      {reasonMode === "popover" ? (
        <Popover.Trigger
          render={
            <Thumb
              kind="down"
              active={value === "down"}
              animate={animate}
              onPointerDown={markPointer}
              onClick={() => choose("down")}
            />
          }
        />
      ) : (
        <Thumb
          kind="down"
          active={value === "down"}
          animate={animate}
          onPointerDown={markPointer}
          onClick={() => choose("down")}
        />
      )}

      {/* After every other action in the row, so saying thanks never pushes a button aside. */}
      <span
        aria-live="polite"
        data-slot="message-feedback-thanks"
        className={cn(
          "chatcn-text-12 text-chatcn-fg-subtle order-last ms-1.5",
          "ease-chatcn-out transition-opacity duration-150 starting:opacity-0",
          thanksPhase === "out" && "opacity-0 duration-110",
          thanksPhase === "hidden" && "sr-only",
        )}
      >
        {thanksPhase === "hidden" ? "" : thanks}
      </span>

      {asking && reasonMode === "chips" ? (
        <div
          data-slot="message-feedback-reasons"
          className={cn(
            "order-last ms-1.5 mt-1.5 flex basis-full flex-wrap items-center gap-1.5",
            "motion-safe:animate-[chatcn-enter_180ms_var(--chatcn-ease-out)]",
          )}
        >
          <span className="chatcn-text-12 text-chatcn-fg-subtle me-0.5">What went wrong?</span>
          {reasons.map((reason) => (
            <ReasonChip key={reason} onClick={() => submit([reason])}>
              {reason}
            </ReasonChip>
          ))}
          <Button
            size="icon-xs"
            aria-label="Skip"
            onClick={() => setAsking(false)}
            className="text-chatcn-fg-subtle"
          >
            <XIcon />
          </Button>
        </div>
      ) : null}

      {reasonMode === "popover" ? (
        <Popover.Portal>
          <Popover.Positioner
            side="bottom"
            align="start"
            sideOffset={6}
            className="z-50 outline-none"
          >
            <Popover.Popup
              aria-labelledby={`${titleId}`}
              data-slot="message-feedback-popover"
              className={cn(
                "rounded-chatcn-xl bg-chatcn-surface shadow-chatcn-lg w-80 max-w-[calc(100vw-2rem)] origin-(--transform-origin) p-3 outline-none",
                "ease-chatcn-out transition-[opacity,scale] duration-180",
                "data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
                "data-[ending-style]:scale-98 data-[ending-style]:opacity-0 data-[ending-style]:duration-140",
                "data-[instant]:transition-none motion-reduce:transition-none",
              )}
            >
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  submit(picked, note)
                }}
              >
                <h2 id={titleId} className="chatcn-text-14 text-chatcn-fg font-medium">
                  What went wrong?
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {reasons.map((reason) => (
                    <ReasonChip
                      key={reason}
                      pressed={picked.includes(reason)}
                      onClick={() =>
                        setPicked((list) =>
                          list.includes(reason)
                            ? list.filter((r) => r !== reason)
                            : [...list, reason],
                        )
                      }
                    >
                      {reason}
                    </ReasonChip>
                  ))}
                </div>
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.shiftKey) return
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }}
                  rows={2}
                  aria-label="Details"
                  placeholder="What should the answer have said…"
                  className={cn(
                    "rounded-chatcn-md bg-chatcn-inset chatcn-text-13 text-chatcn-fg w-full resize-none px-2.5 py-2",
                    "placeholder:text-chatcn-fg-subtle shadow-chatcn-border outline-none",
                    "focus-visible:shadow-[0_0_0_1px_var(--chatcn-border-strong)]",
                  )}
                />
                <div className="flex items-center justify-end gap-1.5">
                  <Popover.Close render={<Button size="sm">Cancel</Button>} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="solid"
                    disabled={picked.length === 0 && note.trim() === ""}
                  >
                    Send feedback
                  </Button>
                </div>
              </form>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      ) : null}
    </div>
  )

  if (reasonMode !== "popover") return group
  return (
    // Opening is driven by `choose`; the popover only reports dismissals (outside press, Esc).
    <Popover.Root open={asking} onOpenChange={(open) => (open ? undefined : setAsking(false))}>
      {group}
    </Popover.Root>
  )
}

export type { FeedbackValue, MessageFeedbackProps }
export { MessageFeedback }
