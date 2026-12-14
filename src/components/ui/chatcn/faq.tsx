"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { Markdown } from "@/components/ui/chatcn/markdown"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { useChatcnImeSubmit } from "@/hooks/use-chatcn-ime-submit"
import {
  ArrowRightIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  LinkIcon,
  RotateCcwIcon,
  SquareIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface FaqLink {
  label: string
  href: string
  /** Opens in a new tab with an arrow. Defaults to true for absolute URLs. */
  external?: boolean
}

interface FaqItem {
  /** Stable id. Also the deep link: `#faq-<id>` opens it when `linkable` is set. */
  id: string
  question: string
  /** A string renders as paragraphs (split on blank lines); anything else renders as is. */
  answer: React.ReactNode
  /** Related pages, shown as small links under the answer. */
  links?: FaqLink[]
}

/**
 * - `submitted`: sent, nothing back yet. A status label shimmers after 300 ms.
 * - `streaming`: the answer is arriving.
 * - `done`, `stopped`, `error`: finished, stopped early, or failed.
 */
type FaqAskedStatus = "submitted" | "streaming" | "done" | "stopped" | "error"

interface FaqAsked {
  id: string
  question: string
  /** Markdown, the text so far while streaming. */
  answer?: string
  status: FaqAskedStatus
  /** What the agent is doing while nothing has arrived, such as "Reading the docs". */
  activity?: string
  /** Pages the answer came from. */
  links?: FaqLink[]
  /** Shown with Retry when `status` is `error`. Say how to fix it. */
  error?: React.ReactNode
}

interface FaqLabels {
  /** Accessible name of the ask input. */
  ask: string
  placeholder: string
  send: string
  stop: string
  thinking: string
  /** Under every asked answer, so nobody mistakes it for a reviewed one. */
  generated: string
  stopped: string
  retry: string
  askAgain: string
  /** Heading of the questions that already answer what is being typed. */
  answered: string
  copyLink: string
  copied: string
  /** When an asked answer fails without its own `error`. */
  error: string
  empty: string
}

const defaultLabels: FaqLabels = {
  ask: "Ask a question",
  placeholder: "Ask anything else…",
  send: "Ask",
  stop: "Stop answering",
  thinking: "Thinking",
  generated: "Answered from the docs by AI. Check anything important.",
  stopped: "Stopped",
  retry: "Retry",
  askAgain: "Ask again",
  answered: "Answered above",
  copyLink: "Copy link",
  copied: "Copied",
  error: "The answer could not load. Retry in a moment.",
  empty: "No questions yet.",
}

type FaqSize = "sm" | "md" | "lg"

interface FaqProps extends Omit<React.ComponentProps<"section">, "title" | "defaultValue"> {
  items: FaqItem[]
  title?: React.ReactNode
  description?: React.ReactNode
  /** `split` puts the heading beside the list once there is room. Default `split`. */
  layout?: "split" | "stacked"
  /** `lines` is hairline rows, `cards` gives each question its own panel. Default `lines`. */
  variant?: "lines" | "cards"
  /** `sm` for help panels, `md` for docs, `lg` for landing pages. Default `md`. */
  size?: FaqSize
  /** Numbers every row, asked ones included, and shows the next number on the ask row. */
  numbered?: boolean
  /** One answer open at a time, or any number. Default `single`. */
  type?: "single" | "multiple"
  /** Open ids, controlled. */
  value?: string[]
  defaultValue?: string[]
  onValueChange?: (value: string[]) => void
  /** Level of the title. Questions sit one level below. Default 2. */
  headingLevel?: 2 | 3 | 4
  /** `#faq-<id>` in the address opens that question, and open answers get Copy link. */
  linkable?: boolean
  /** Shows the ask row. Called with the trimmed question. */
  onAsk?: (question: string) => void
  /** Questions people asked, appended under the list as rows of their own. */
  asked?: FaqAsked[]
  onStop?: (id: string) => void
  onRetry?: (id: string) => void
  /** The ask input, controlled or not. */
  question?: string
  defaultQuestion?: string
  onQuestionChange?: (question: string) => void
  /** Offer questions that already answer what is being typed. Default true. */
  suggest?: boolean
  /** Disables the ask row. */
  disabled?: boolean
  labels?: Partial<FaqLabels>
}

/* -------------------------------------------------------------------------------------------------
 * Styles
 * -----------------------------------------------------------------------------------------------*/

const sizes: Record<
  FaqSize,
  {
    title: string
    description: string
    row: string
    question: string
    answer: string
    indent: string
    number: string
    meta: string
    /** Gap between the heading and the list; header offset in the split layout. */
    stack: string
    head: string
    panel: string
    hint: string
    /** Centers a 16 px icon and the ask input on the first line of a question. */
    icon: string
    input: string
  }
> = {
  sm: {
    title: "chatcn-text-15 font-medium",
    description: "chatcn-text-13",
    row: "gap-3 py-2.5",
    question: "chatcn-text-13 font-medium",
    answer: "chatcn-text-13",
    indent: "ps-8",
    number: "chatcn-text-12 w-5 pt-px",
    meta: "chatcn-text-12",
    stack: "gap-4",
    head: "@3xl/faq:pt-2",
    panel: "gap-2.5 pb-3",
    hint: "-mt-1 pb-2.5",
    icon: "mt-0.5",
    input: "h-5",
  },
  md: {
    title: "chatcn-text-20 font-medium",
    description: "chatcn-text-14",
    row: "gap-4 py-3.5",
    question: "chatcn-text-14 font-medium",
    answer: "chatcn-text-14",
    indent: "ps-10",
    number: "chatcn-text-12 w-6 pt-px",
    meta: "chatcn-text-12",
    stack: "gap-6",
    head: "@3xl/faq:pt-2.5",
    panel: "gap-3 pb-4",
    hint: "-mt-1.5 pb-3.5",
    icon: "mt-0.5",
    input: "h-5",
  },
  lg: {
    title: "chatcn-text-24 sm:chatcn-text-32 font-medium",
    description: "chatcn-text-15 sm:chatcn-text-16",
    row: "gap-5 py-5",
    question: "chatcn-text-16 sm:chatcn-text-18 font-medium",
    answer: "chatcn-text-15 sm:chatcn-text-16",
    indent: "ps-12",
    number: "chatcn-text-13 w-7 pt-0.5 sm:pt-1",
    meta: "chatcn-text-13",
    stack: "gap-8 sm:gap-10",
    head: "@3xl/faq:pt-3.5",
    panel: "gap-4 pb-6",
    hint: "-mt-2 pb-5",
    icon: "mt-1 sm:mt-1.5",
    input: "h-6 sm:h-7",
  },
}

// The ask row is a question row that takes input: same padding, same columns, so focusing it
// moves nothing.
const rowShell = {
  lines: "border-chatcn-border border-b",
  // A card wears the focus ring of whatever inside it has keyboard focus.
  cards:
    "bg-chatcn-card shadow-chatcn-border rounded-chatcn-xl px-4 forced-colors:border has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-chatcn-accent",
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const STOP_WORDS = new Set(
  "and are can does for how the what when where which who why with you your".split(" "),
)

/** Lowercased content words, with plural and verb endings trimmed. */
function words(text: string): Set<string> {
  const out = new Set<string>()
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOP_WORDS.has(raw)) continue
    out.add(raw.replace(/(ing|ed|s)$/, "") || raw)
  }
  return out
}

/** Questions that share most of the words being typed, best first. */
function matchQuestions(draft: string, questions: { id: string; question: string }[]) {
  const typed = words(draft)
  if (typed.size < 2 && draft.trim().length < 6) return []
  return questions
    .map((q) => {
      const own = words(q.question)
      let shared = 0
      for (const w of typed) if (own.has(w)) shared++
      return { ...q, score: shared / typed.size }
    })
    .filter((q) => q.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
}

/** `faq-` plus the id, safe for an element id and an address hash. */
const anchorId = (id: string) => `faq-${id.replace(/[^\w-]+/g, "-")}`

/* -------------------------------------------------------------------------------------------------
 * Faq
 * -----------------------------------------------------------------------------------------------*/

/**
 * Questions and answers, and a last row where anyone can ask their own. The ask row is a
 * question row that takes input: what you type sits exactly where a question sits, and once you
 * send it, it stays there as a new question with its answer streaming in beneath, while a fresh
 * ask row appears under it. Every asked question becomes part of the list.
 */
function Faq({
  items,
  title,
  description,
  layout = "split",
  variant = "lines",
  size = "md",
  numbered = false,
  type = "single",
  value: valueProp,
  defaultValue,
  onValueChange,
  headingLevel = 2,
  linkable = false,
  onAsk,
  asked = [],
  onStop,
  onRetry,
  question: questionProp,
  defaultQuestion = "",
  onQuestionChange,
  suggest = true,
  disabled = false,
  labels: labelsProp,
  className,
  ...props
}: FaqProps) {
  const labels = { ...defaultLabels, ...labelsProp }
  const s = sizes[size]
  const titleId = React.useId()
  const listRef = React.useRef<HTMLDivElement>(null)

  /* Open state, controlled or not. */
  const [ownValue, setOwnValue] = React.useState<string[]>(defaultValue ?? [])
  const value = valueProp ?? ownValue
  const valueRef = React.useRef(value)
  valueRef.current = value
  const setValue = React.useCallback(
    (next: string[]) => {
      if (valueProp === undefined) setOwnValue(next)
      onValueChange?.(next)
    },
    [valueProp, onValueChange],
  )
  const toggle = React.useCallback(
    (id: string, open: boolean) => {
      const current = valueRef.current
      if (open) setValue(type === "single" ? [id] : [...current, id])
      else setValue(current.filter((v) => v !== id))
    },
    [setValue, type],
  )

  /* A newly asked question opens, the way a new answer would appear in a chat. */
  const askedKey = asked.map((a) => a.id).join("\n")
  const seen = React.useRef<Set<string>>(null)
  seen.current ??= new Set(askedKey.split("\n"))
  React.useEffect(() => {
    for (const id of askedKey.split("\n")) {
      if (!id || seen.current?.has(id)) continue
      seen.current?.add(id)
      toggle(id, true)
    }
  }, [askedKey, toggle])

  /* Deep links. */
  const focusItem = React.useCallback(
    (id: string) => {
      toggle(id, true)
      requestAnimationFrame(() => {
        const row = document.getElementById(anchorId(id))
        row?.scrollIntoView({
          block: "nearest",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        })
        row?.querySelector<HTMLElement>("[data-slot=faq-trigger]")?.focus({ preventScroll: true })
      })
    },
    [toggle],
  )
  // Read on load and on hashchange only, so asking a question never jumps back to the link.
  const ids = React.useRef<string[]>([])
  ids.current = [...items, ...asked].map((i) => i.id)
  React.useEffect(() => {
    if (!linkable) return
    const open = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1))
      const id = ids.current.find((i) => anchorId(i) === hash)
      if (id) focusItem(id)
    }
    open()
    window.addEventListener("hashchange", open)
    return () => window.removeEventListener("hashchange", open)
  }, [linkable, focusItem])

  /* Arrow keys move between questions, as in an accordion. */
  const onListKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (target.dataset.slot !== "faq-trigger") return
    const all = [
      ...(listRef.current?.querySelectorAll<HTMLElement>("[data-slot=faq-trigger]") ?? []),
    ]
    const n = all.length
    const i = all.indexOf(target)
    const to = (
      { ArrowDown: i + 1, ArrowUp: i - 1 + n, Home: 0, End: n - 1 } as Record<string, number>
    )[event.key]
    if (to === undefined) return
    event.preventDefault()
    all[to % n]?.focus()
  }

  const Title = `h${headingLevel}` as "h2"
  const Question = `h${Math.min(headingLevel + 1, 6)}` as "h3"
  const running = asked.some((a) => a.status === "submitted" || a.status === "streaming")
  const runningId = asked.find((a) => a.status === "submitted" || a.status === "streaming")?.id
  const header = title || description
  // Set once a question is sent from this row, so only the row that follows it fades in and
  // takes the focus back, never one on first load.
  const [sent, setSent] = React.useState(false)

  const rowProps = { variant, size, numbered, Question, toggle }

  return (
    <section
      data-slot="faq"
      aria-labelledby={title ? titleId : undefined}
      className={cn("text-chatcn-fg @container/faq min-w-0", className)}
      {...props}
    >
      <div
        className={cn(
          "flex flex-col",
          s.stack,
          layout === "split" &&
            header &&
            "@3xl/faq:grid @3xl/faq:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @3xl/faq:gap-12 @5xl/faq:gap-20",
        )}
      >
        {header ? (
          <header
            className={cn(
              "flex min-w-0 flex-col gap-2",
              layout === "split" && [
                "@3xl/faq:sticky @3xl/faq:top-6 @3xl/faq:self-start",
                // The title's first line centers on the first question's, not on the row's top.
                s.head,
              ],
            )}
          >
            {title ? (
              <Title id={titleId} className={cn(s.title, "text-balance")}>
                {title}
              </Title>
            ) : null}
            {description ? (
              <div className={cn(s.description, "text-chatcn-fg-muted max-w-[44ch] text-pretty")}>
                {description}
              </div>
            ) : null}
          </header>
        ) : null}

        {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys between the questions inside */}
        <div
          ref={listRef}
          data-slot="faq-list"
          onKeyDown={onListKeyDown}
          className={cn("flex min-w-0 flex-col", variant === "cards" && "gap-2")}
        >
          {items.map((item, i) => (
            <FaqRow
              key={item.id}
              id={item.id}
              index={i}
              question={item.question}
              open={value.includes(item.id)}
              {...rowProps}
            >
              <ItemAnswer item={item} size={size} />
              <PanelFoot
                links={item.links}
                id={item.id}
                linkable={linkable}
                labels={labels}
                size={size}
              />
            </FaqRow>
          ))}

          {asked.map((entry, i) => (
            <FaqRow
              key={entry.id}
              id={entry.id}
              index={items.length + i}
              question={entry.question}
              open={value.includes(entry.id)}
              asked
              busy={entry.status === "submitted" || entry.status === "streaming"}
              {...rowProps}
            >
              <AskedAnswer entry={entry} size={size} labels={labels} onRetry={onRetry} />
              {entry.status === "done" || entry.status === "stopped" ? (
                <PanelFoot
                  links={entry.links}
                  id={entry.id}
                  linkable={linkable}
                  labels={labels}
                  size={size}
                  note={entry.status === "done" ? labels.generated : undefined}
                />
              ) : null}
            </FaqRow>
          ))}

          {onAsk ? (
            <AskRow
              key={asked.length}
              index={items.length + asked.length}
              variant={variant}
              size={size}
              numbered={numbered}
              labels={labels}
              disabled={disabled}
              running={running}
              onAsk={(q) => {
                setSent(true)
                onAsk(q)
              }}
              onStop={runningId && onStop ? () => onStop(runningId) : undefined}
              question={questionProp}
              defaultQuestion={defaultQuestion}
              onQuestionChange={onQuestionChange}
              suggestions={suggest ? [...items, ...asked.filter((a) => a.status === "done")] : []}
              onPick={focusItem}
              animateIn={sent}
            />
          ) : null}

          {items.length === 0 && asked.length === 0 && !onAsk ? (
            <p className={cn(s.answer, "text-chatcn-fg-subtle py-4")}>{labels.empty}</p>
          ) : null}
        </div>
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Rows
 * -----------------------------------------------------------------------------------------------*/

/** The row's number in Geist Mono, on the question's first line. */
function rowNumber(index: number, size: FaqSize) {
  return (
    <span
      aria-hidden="true"
      data-slot="faq-number"
      className={cn(sizes[size].number, "text-chatcn-fg-subtle shrink-0 font-mono tabular-nums")}
    >
      {String(index + 1).padStart(2, "0")}
    </span>
  )
}

function FaqRow({
  id,
  index,
  question,
  open,
  asked = false,
  busy = false,
  variant,
  size,
  numbered,
  Question,
  toggle,
  children,
}: {
  id: string
  index: number
  question: string
  open: boolean
  asked?: boolean
  busy?: boolean
  variant: "lines" | "cards"
  size: FaqSize
  numbered: boolean
  Question: "h3"
  toggle: (id: string, open: boolean) => void
  children: React.ReactNode
}) {
  const s = sizes[size]
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={(next) => toggle(id, next)}
      render={<div />}
      id={anchorId(id)}
      data-slot="faq-item"
      data-asked={asked ? "" : undefined}
      aria-busy={busy || undefined}
      className={cn(rowShell[variant], "scroll-mt-6")}
    >
      <Question className="flex">
        <Collapsible.Trigger
          data-slot="faq-trigger"
          className={cn(
            s.row,
            s.question,
            "flex min-w-0 flex-1 cursor-pointer items-start text-start outline-none",
            "rounded-chatcn-sm ease-chatcn-out hover:text-chatcn-fg/75 transition-colors duration-150",
            variant === "lines" && "chatcn-focus",
          )}
        >
          {numbered && rowNumber(index, size)}
          <span className="min-w-0 flex-1 text-pretty break-words">{question}</span>
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "text-chatcn-fg-subtle ease-chatcn-out size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
              s.icon,
              open && "rotate-180",
            )}
          />
        </Collapsible.Trigger>
      </Question>
      <Collapsible.Panel
        data-slot="faq-panel"
        hiddenUntilFound
        className={cn(
          "h-(--collapsible-panel-height) overflow-hidden",
          "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-[opacity]",
          "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-150",
          "data-[starting-style]:h-0 data-[starting-style]:opacity-0",
        )}
      >
        <div className={cn("flex flex-col", s.panel, numbered && sizes[size].indent, "pe-8")}>
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

function ItemAnswer({ item, size }: { item: FaqItem; size: FaqSize }) {
  const s = sizes[size]
  const body =
    typeof item.answer === "string"
      ? item.answer
          .split(/\n\s*\n/)
          .filter(Boolean)
          .map((paragraph) => (
            <p key={paragraph} className="text-pretty">
              {paragraph}
            </p>
          ))
      : item.answer
  return (
    <div
      data-slot="faq-answer"
      className={cn(
        s.answer,
        "text-chatcn-fg-muted flex max-w-[68ch] min-w-0 flex-col gap-3 break-words",
        "[&_a]:text-chatcn-fg [&_a]:underline [&_a]:underline-offset-2",
      )}
    >
      {body}
    </div>
  )
}

function AskedAnswer({
  entry,
  size,
  labels,
  onRetry,
}: {
  entry: FaqAsked
  size: FaqSize
  labels: FaqLabels
  onRetry?: (id: string) => void
}) {
  const s = sizes[size]
  const text = entry.answer ?? ""
  const waiting = entry.status === "submitted" || (entry.status === "streaming" && !text.trim())

  if (entry.status === "error") {
    return (
      <div role="alert" className={cn(s.answer, "text-chatcn-fg-muted flex items-start gap-2")}>
        <CircleAlertIcon
          aria-hidden="true"
          className={cn("text-chatcn-red size-4 shrink-0", s.icon)}
        />
        <div className="flex min-w-0 flex-col items-start gap-2">
          <span className="text-pretty">{entry.error ?? labels.error}</span>
          {onRetry ? (
            <InlineAction onClick={() => onRetry(entry.id)} icon={RotateCcwIcon}>
              {labels.retry}
            </InlineAction>
          ) : null}
        </div>
      </div>
    )
  }

  if (waiting) {
    return (
      <p className={cn(s.answer, "min-h-[1lh]")}>
        {/* Nothing for the first 300 ms, then the activity label fades in. */}
        <ShimmerText className="transition-opacity delay-300 duration-150 starting:opacity-0">
          {entry.activity ?? labels.thinking}
        </ShimmerText>
      </p>
    )
  }

  return (
    <div
      data-slot="faq-answer"
      className={cn(s.answer, "text-chatcn-fg-muted flex max-w-[68ch] min-w-0 flex-col gap-2")}
    >
      {/* The answer takes the row's type size and color, not the chat prose size. */}
      <Markdown
        streaming={entry.status === "streaming"}
        className="[&_strong]:text-chatcn-fg [line-height:inherit]! text-[length:inherit]! text-inherit! [&_p]:my-2"
      >
        {text}
      </Markdown>
      {entry.status === "stopped" ? (
        <div className={cn(sizes[size].meta, "text-chatcn-fg-subtle flex items-center gap-3")}>
          <span>{labels.stopped}</span>
          {onRetry ? (
            <InlineAction onClick={() => onRetry(entry.id)} icon={RotateCcwIcon}>
              {labels.askAgain}
            </InlineAction>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Links, Copy link and the generated note under an answer. Renders nothing when empty. */
function PanelFoot({
  links,
  id,
  linkable,
  labels,
  size,
  note,
}: {
  links?: FaqLink[]
  id: string
  linkable: boolean
  labels: FaqLabels
  size: FaqSize
  note?: string
}) {
  const hasLinks = !!links && links.length > 0
  if (!hasLinks && !linkable && !note) return null
  return (
    <div className="flex flex-col gap-2.5 pt-0.5">
      {hasLinks || linkable ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {links?.map((link) => {
            const external = link.external ?? /^\w+:\/\//.test(link.href)
            return (
              <a
                key={link.href}
                href={link.href}
                data-slot="faq-link"
                target={external ? "_blank" : undefined}
                rel={external ? "noopener noreferrer" : undefined}
                className={cn(
                  buttonVariants({ variant: "subtle", size: "xs" }),
                  "max-w-full min-w-0 gap-1 rounded-full px-2.5 forced-colors:border",
                )}
              >
                <span className="truncate">{link.label}</span>
                {external ? (
                  <ArrowUpRightIcon
                    aria-hidden="true"
                    className="text-chatcn-fg-subtle size-3! rtl:-scale-x-100"
                  />
                ) : null}
              </a>
            )
          })}
          {linkable ? <CopyLink id={id} labels={labels} /> : null}
        </div>
      ) : null}
      {note ? (
        <p
          data-slot="faq-note"
          className={cn(sizes[size].meta, "text-chatcn-fg-subtle text-pretty")}
        >
          {note}
        </p>
      ) : null}
    </div>
  )
}

function CopyLink({ id, labels }: { id: string; labels: FaqLabels }) {
  const [copied, setCopied] = React.useState(false)
  return (
    <InlineAction
      icon={copied ? CheckIcon : LinkIcon}
      onClick={() => {
        const url = new URL(window.location.href)
        url.hash = anchorId(id)
        navigator.clipboard?.writeText(url.toString()).then(
          () => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1600)
          },
          () => {},
        )
      }}
    >
      <span aria-live="polite">{copied ? labels.copied : labels.copyLink}</span>
    </InlineAction>
  )
}

/** A small text action under an answer, on the kit button. */
function InlineAction({
  icon: Icon,
  children,
  className,
  ...props
}: React.ComponentProps<"button"> & { icon: typeof LinkIcon }) {
  return (
    <Button size="xs" className={cn("-mx-2 px-2", className)} {...props}>
      <Icon aria-hidden="true" />
      {children}
    </Button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Ask row
 * -----------------------------------------------------------------------------------------------*/

function AskRow({
  index,
  variant,
  size,
  numbered,
  labels,
  disabled,
  running,
  onAsk,
  onStop,
  question: questionProp,
  defaultQuestion,
  onQuestionChange,
  suggestions,
  onPick,
  animateIn,
}: {
  index: number
  variant: "lines" | "cards"
  size: FaqSize
  numbered: boolean
  labels: FaqLabels
  disabled: boolean
  running: boolean
  onAsk: (question: string) => void
  onStop?: () => void
  question?: string
  defaultQuestion: string
  onQuestionChange?: (question: string) => void
  suggestions: { id: string; question: string }[]
  onPick: (id: string) => void
  animateIn: boolean
}) {
  const s = sizes[size]
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [ownDraft, setOwnDraft] = React.useState(defaultQuestion)
  const draft = questionProp ?? ownDraft
  const setDraft = (next: string) => {
    if (questionProp === undefined) setOwnDraft(next)
    onQuestionChange?.(next)
  }
  const empty = draft.trim().length === 0

  // A fresh row after a question was sent keeps the focus where the typing was.
  React.useEffect(() => {
    if (animateIn && document.activeElement === document.body) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [animateIn])

  const submit = () => {
    const text = draft.trim()
    if (!text || disabled || running) return
    onAsk(text)
    setDraft("")
  }
  const ime = useChatcnImeSubmit({
    onSubmit: submit,
    onStop,
    streaming: running,
    submitOn: "enter",
    disabled: disabled || running,
  })

  const matches = suggestions.length ? matchQuestions(draft, suggestions) : []

  const showStop = running && !!onStop
  return (
    <div
      data-slot="faq-ask"
      data-state={running ? "running" : empty ? "empty" : "typing"}
      className={cn(
        rowShell[variant],
        variant === "lines" && "focus-within:border-chatcn-fg-subtle",
        "ease-chatcn-out transition-opacity duration-150",
        animateIn && "starting:opacity-0",
        disabled && "opacity-60",
      )}
    >
      <form
        className={cn(s.row, "flex min-w-0 items-start")}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {numbered && rowNumber(index, size)}
        <input
          ref={inputRef}
          type="text"
          aria-label={labels.ask}
          enterKeyHint="send"
          autoComplete="off"
          value={draft}
          disabled={disabled}
          placeholder={labels.placeholder}
          onChange={(e) => setDraft(e.target.value)}
          {...ime}
          className={cn(
            s.question,
            "placeholder:text-chatcn-fg-subtle min-w-0 flex-1 bg-transparent p-0 outline-none",
            "placeholder:font-normal disabled:cursor-not-allowed",
            // The line box matches the question text, so the row keeps its height.
            s.input,
          )}
        />
        {/*
         * The chevron column: a quiet arrow while the row is empty, a filled one once there is a
         * question, and Stop in the same footprint while an answer comes in. The hit area is
         * 32 px around a 24 px mark, so the row keeps the height of a question row.
         */}
        <button
          type={showStop ? "button" : "submit"}
          aria-label={showStop ? labels.stop : labels.send}
          disabled={disabled || (!showStop && (empty || running))}
          onClick={showStop ? onStop : undefined}
          className={cn(
            "group/ask chatcn-focus chatcn-press -my-1.5 -me-1 grid size-8 shrink-0 place-items-center rounded-full outline-none",
            "disabled:cursor-not-allowed",
            size === "lg" && "sm:-my-1",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "grid size-6 place-items-center rounded-full forced-colors:border",
              empty && !showStop
                ? "text-chatcn-fg-subtle"
                : "bg-chatcn-primary text-chatcn-primary-fg group-hover/ask:bg-chatcn-primary-hover",
            )}
          >
            {showStop ? (
              <SquareIcon className="size-2.5 fill-current" />
            ) : (
              <ArrowRightIcon className={cn(empty ? "size-4" : "size-3.5", "rtl:-scale-x-100")} />
            )}
          </span>
        </button>
      </form>
      {matches.length > 0 && !running ? (
        <div
          data-slot="faq-suggestions"
          className={cn(
            "flex flex-col items-start gap-1 pe-8",
            s.hint,
            numbered && sizes[size].indent,
          )}
        >
          <span className={cn(s.meta, "text-chatcn-fg-subtle")}>{labels.answered}</span>
          {matches.map((m) => (
            <InlineAction
              key={m.id}
              icon={ArrowUpIcon}
              onClick={() => onPick(m.id)}
              className="max-w-full min-w-0 justify-start"
            >
              <span className="truncate">{m.question}</span>
            </InlineAction>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export type { FaqAsked, FaqAskedStatus, FaqItem, FaqLabels, FaqLink, FaqProps }
export { Faq }
