"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { ArrowUpIcon, CheckIcon, PencilIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface QuickReplyOption {
  value: string
  label: string
  /** Second line, shown in the list layout. */
  description?: string
  disabled?: boolean
}

interface QuickReplyAnswer {
  values: string[]
  /** Free text from the Other option. */
  other?: string
}

interface QuickRepliesProps
  extends Omit<React.ComponentProps<"div">, "onSubmit" | "defaultValue" | "children"> {
  options?: QuickReplyOption[]
  /** `single` sends on the first pick. `multi` collects picks and sends with the Send button. */
  mode?: "single" | "multi"
  /** Add an Other option that opens a text field. */
  allowOther?: boolean
  otherLabel?: string
  otherPlaceholder?: string
  sendLabel?: string
  /** Fewest picks before Send is enabled in multi mode. Default 1. */
  min?: number
  /** Most picks in multi mode. */
  max?: number
  /** Called once with the answer. The replies then lock and show what was chosen. */
  onSubmit?: (answer: QuickReplyAnswer) => void
  /** Controlled answer. Set it to show replies that were answered earlier in the thread. */
  answer?: QuickReplyAnswer | null
  defaultAnswer?: QuickReplyAnswer | null
  disabled?: boolean
  /** `chips` wrap inline. `list` stacks full-width rows with descriptions. */
  layout?: "chips" | "list"
  /** Show 1 to 9 in a Kbd and accept those keys while focus is inside. Default true. */
  shortcuts?: boolean
  /** The question, for screen readers. Defaults to "Replies". */
  label?: string
  /** Options are still streaming: placeholders hold the space. */
  loading?: boolean
  /** Placeholders while loading. Default 3. */
  expectedCount?: number
  /** Translate or reword any text the replies show or announce. */
  labels?: Partial<QuickRepliesLabels>
}

/** Every word the replies show or announce. Pass any of them through `labels` to translate. */
interface QuickRepliesLabels {
  loading: string
  answered: (label: string, answers: string) => string
  closeOther: (otherLabel: string) => string
  pickUpTo: (max: number) => string
  pickAtLeast: (min: number) => string
  pickAny: string
}

const DEFAULT_LABELS: QuickRepliesLabels = {
  loading: "Loading replies",
  answered: (label, answers) => `${label}, answered: ${answers}`,
  closeOther: (otherLabel) => `Close ${otherLabel.toLowerCase()}`,
  pickUpTo: (max) => `Pick up to ${max}`,
  pickAtLeast: (min) => `Pick at least ${min}`,
  pickAny: "Pick any",
}

/* -------------------------------------------------------------------------------------------------
 * QuickReplies
 * -----------------------------------------------------------------------------------------------*/

const OTHER = "__chatcn_other__"

/**
 * Choices the model offers inline. Single select sends on the first pick, multi select collects
 * picks for one Send, and Other opens a field for anything the options missed. Arrow keys move,
 * Enter picks, and 1 to 9 pick by number while focus is inside. Once answered, the replies lock
 * and keep only what was chosen, so the thread reads as a record.
 */
function QuickReplies({
  options,
  mode = "single",
  allowOther = false,
  otherLabel = "Other",
  otherPlaceholder = "Type your answer…",
  sendLabel = "Send",
  min = 1,
  max,
  onSubmit,
  answer: answerProp,
  defaultAnswer = null,
  disabled = false,
  layout = "chips",
  shortcuts = true,
  label = "Replies",
  loading = false,
  expectedCount = 3,
  labels: labelsProp,
  className,
  ...props
}: QuickRepliesProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const [answerState, setAnswerState] = React.useState<QuickReplyAnswer | null>(defaultAnswer)
  const answer = answerProp !== undefined ? answerProp : answerState
  const [picked, setPicked] = React.useState<string[]>([])
  const [otherOpen, setOtherOpen] = React.useState(false)
  const [otherText, setOtherText] = React.useState("")
  const [active, setActive] = React.useState(0)
  const itemRefs = React.useRef<(HTMLButtonElement | null)[]>([])
  const inputRef = React.useRef<HTMLInputElement>(null)
  const otherButtonRef = React.useRef<HTMLButtonElement>(null)
  // Chips rise in once, the first time they appear. Never again on re-render.
  const [entered] = React.useState(() => answer === null && !loading)

  const list = (options ?? []).filter((o) => o?.value && o.label)
  const items = allowOther
    ? [...list, { value: OTHER, label: otherLabel } as QuickReplyOption]
    : list
  const multi = mode === "multi"
  const isList = layout === "list"
  const locked = disabled || answer !== null
  const full = max !== undefined && picked.length >= max
  const otherValue = otherText.trim()
  const canSend = picked.length >= min || (otherOpen && otherValue.length > 0)

  const submit = (next: QuickReplyAnswer) => {
    if (locked) return
    setAnswerState(next)
    setOtherOpen(false)
    onSubmit?.(next)
  }

  const activate = (index: number) => {
    const option = items[index]
    if (!option || option.disabled || locked) return
    setActive(index)
    if (option.value === OTHER) {
      setOtherOpen(true)
      requestAnimationFrame(() => inputRef.current?.focus())
      return
    }
    if (!multi) {
      submit({ values: [option.value] })
      return
    }
    setPicked((current) =>
      current.includes(option.value)
        ? current.filter((v) => v !== option.value)
        : full
          ? current
          : [...current, option.value],
    )
  }

  const send = () => {
    if (!canSend) return
    submit({
      values: picked,
      ...(otherOpen && otherValue ? { other: otherValue } : {}),
    })
  }

  /** Moves focus from an index in a direction, skipping disabled options and wrapping. */
  const move = (from: number, dir: 1 | -1) => {
    const n = items.length
    for (let step = 1; step <= n; step++) {
      const i = (((from + dir * step) % n) + n) % n
      const el = itemRefs.current[i]
      if (!items[i]?.disabled && el && !el.disabled) {
        setActive(i)
        el.focus()
        return
      }
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (locked || (event.target as HTMLElement).tagName === "INPUT") return
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const next = isList ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight"
    const prev = isList ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft"
    if (event.key === next || (!isList && event.key === "ArrowDown")) {
      event.preventDefault()
      move(active, 1)
    } else if (event.key === prev || (!isList && event.key === "ArrowUp")) {
      event.preventDefault()
      move(active, -1)
    } else if (event.key === "Home") {
      event.preventDefault()
      move(-1, 1)
    } else if (event.key === "End") {
      event.preventDefault()
      move(items.length, -1)
    } else if (
      shortcuts &&
      /^[1-9]$/.test(event.key) &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      const i = Number(event.key) - 1
      if (i < items.length) {
        event.preventDefault()
        itemRefs.current[i]?.focus()
        activate(i)
      }
    } else if (multi && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      send()
    }
  }

  /* Loading ------------------------------------------------------------------------------------ */

  if (loading) {
    return (
      <div
        data-slot="quick-replies"
        data-replies-state="loading"
        aria-busy="true"
        className={cn(isList ? "flex flex-col gap-1.5" : "flex flex-wrap gap-2", className)}
        {...props}
      >
        <span className="sr-only">{labels.loading}</span>
        {Array.from({ length: expectedCount }, (_, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={cn(
              "bg-chatcn-fill block",
              isList ? "rounded-chatcn-md h-11 w-full" : "h-8 rounded-full",
            )}
            style={isList ? undefined : { width: `${[96, 128, 84, 112][i % 4]}px` }}
          />
        ))}
      </div>
    )
  }

  /* Answered ----------------------------------------------------------------------------------- */

  if (answer) {
    const chosen = list.filter((o) => answer.values.includes(o.value))
    const words = [...chosen.map((o) => o.label), ...(answer.other ? [answer.other] : [])]
    return (
      // biome-ignore lint/a11y/useSemanticElements: a read-only record of the answer, not a form
      <div
        data-slot="quick-replies"
        data-replies-state="answered"
        role="group"
        aria-label={labels.answered(label, words.join(", "))}
        className={cn("flex flex-wrap items-center gap-2", className)}
        {...props}
      >
        {chosen.map((o) => (
          <span
            key={o.value}
            className="chatcn-text-13 bg-chatcn-fill text-chatcn-fg inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 font-medium"
          >
            <CheckIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3.5 shrink-0" />
            <span className="truncate">{o.label}</span>
          </span>
        ))}
        {answer.other ? (
          <span className="chatcn-text-13 bg-chatcn-fill text-chatcn-fg inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3">
            <PencilIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3.5 shrink-0" />
            <span className="truncate">{answer.other}</span>
          </span>
        ) : null}
      </div>
    )
  }

  /* Choosing ----------------------------------------------------------------------------------- */

  const otherField = otherOpen ? (
    <div
      className={cn(
        "bg-chatcn-card shadow-chatcn-xs flex h-9 min-w-0 items-center gap-1 ps-3 pe-1 pointer-coarse:h-11",
        "rounded-full has-[:focus-visible]:shadow-[0_0_0_1.5px_var(--chatcn-accent)]",
        isList ? "w-full" : "w-full sm:w-80",
      )}
    >
      <input
        ref={inputRef}
        value={otherText}
        onChange={(e) => setOtherText(e.target.value)}
        placeholder={otherPlaceholder}
        aria-label={otherLabel}
        enterKeyHint="send"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault()
            setOtherOpen(false)
            setOtherText("")
            requestAnimationFrame(() => otherButtonRef.current?.focus())
          }
          // Never send while an IME is composing.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (multi) send()
            else if (otherValue) submit({ values: [], other: otherValue })
          }
        }}
        className="chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle min-w-0 flex-1 bg-transparent outline-none"
      />
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={labels.closeOther(otherLabel)}
        onClick={() => {
          setOtherOpen(false)
          setOtherText("")
          requestAnimationFrame(() => otherButtonRef.current?.focus())
        }}
        className="rounded-full"
      >
        <XIcon />
      </Button>
      {multi ? null : (
        <Button
          size="icon-sm"
          variant="solid"
          aria-label={sendLabel}
          disabled={!otherValue}
          onClick={() => submit({ values: [], other: otherValue })}
          className="rounded-full"
        >
          <ArrowUpIcon />
        </Button>
      )}
    </div>
  ) : null

  return (
    <div
      data-slot="quick-replies"
      data-replies-state="choosing"
      data-layout={layout}
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    >
      <div
        role="toolbar"
        aria-label={label}
        aria-orientation={isList ? "vertical" : "horizontal"}
        aria-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
        className={cn(isList ? "flex flex-col gap-1.5" : "flex flex-wrap items-center gap-2")}
      >
        {items.map((option, i) => {
          const isOther = option.value === OTHER
          if (isOther && otherOpen && !isList)
            return <React.Fragment key={OTHER}>{otherField}</React.Fragment>
          const selected = isOther ? otherOpen : picked.includes(option.value)
          const blocked = disabled || option.disabled || (multi && full && !selected && !isOther)
          return (
            <button
              key={option.value}
              ref={(el) => {
                itemRefs.current[i] = el
                if (isOther) otherButtonRef.current = el
              }}
              type="button"
              tabIndex={i === active ? 0 : -1}
              disabled={blocked}
              aria-pressed={multi && !isOther ? selected : undefined}
              aria-expanded={isOther ? otherOpen : undefined}
              aria-keyshortcuts={shortcuts && i < 9 ? String(i + 1) : undefined}
              onFocus={() => setActive(i)}
              onClick={() => activate(i)}
              data-selected={selected || undefined}
              style={entered && i < 6 ? { animationDelay: `${i * 35}ms` } : undefined}
              className={cn(
                "group/reply chatcn-focus chatcn-text-13 text-chatcn-fg-muted relative select-none",
                "bg-chatcn-card shadow-chatcn-xs hover:bg-chatcn-fill-hover hover:text-chatcn-fg",
                "ease-chatcn-standard transition-[background-color,color,box-shadow,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
                "data-[selected]:text-chatcn-fg data-[selected]:shadow-[0_0_0_1.5px_var(--chatcn-accent)]",
                "disabled:pointer-events-none disabled:opacity-50",
                entered &&
                  i < 6 &&
                  "motion-safe:animate-[chatcn-rise_200ms_var(--chatcn-ease-out-soft)_backwards]",
                isList
                  ? "rounded-chatcn-md flex min-h-11 w-full items-center gap-3 px-3 py-2 text-start"
                  : "inline-flex h-8 max-w-full items-center gap-2 rounded-full ps-1.5 pe-3 font-medium pointer-coarse:h-11",
                !shortcuts && !isList && "ps-3",
              )}
            >
              {shortcuts && i < 9 ? (
                <Kbd
                  aria-hidden="true"
                  className={cn(
                    "group-data-[selected]/reply:text-chatcn-fg shrink-0",
                    !isList && "rounded-full pointer-coarse:hidden",
                  )}
                >
                  {i + 1}
                </Kbd>
              ) : null}
              <span className={cn("flex min-w-0 flex-col", isList && "flex-1 gap-0.5")}>
                <span
                  className={cn(
                    "truncate",
                    isList && "text-chatcn-fg font-medium whitespace-normal",
                  )}
                >
                  {option.label}
                  {isOther && !isList ? "…" : null}
                </span>
                {isList && option.description ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">
                    {option.description}
                  </span>
                ) : null}
              </span>
              {multi && !isOther ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-3.5 shrink-0 place-items-center",
                    !isList && !selected && "hidden",
                    isList && "ms-auto",
                  )}
                >
                  <CheckIcon
                    className={cn(
                      "ease-chatcn-out size-3.5 transition-[opacity,scale] duration-150 motion-reduce:transition-none",
                      selected ? "scale-100 opacity-100" : "scale-75 opacity-0",
                    )}
                  />
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {isList ? otherField : null}
      {multi ? (
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="solid"
            disabled={disabled || !canSend}
            onClick={send}
            className="pointer-coarse:h-11"
          >
            {sendLabel}
            {picked.length + (otherOpen && otherValue ? 1 : 0) > 0 ? (
              <span className="tabular-nums opacity-70">
                {picked.length + (otherOpen && otherValue ? 1 : 0)}
              </span>
            ) : null}
          </Button>
          <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
            {max !== undefined
              ? labels.pickUpTo(max)
              : min > 1
                ? labels.pickAtLeast(min)
                : labels.pickAny}
          </span>
        </div>
      ) : null}
    </div>
  )
}

export type { QuickRepliesLabels, QuickRepliesProps, QuickReplyAnswer, QuickReplyOption }
export { QuickReplies }
