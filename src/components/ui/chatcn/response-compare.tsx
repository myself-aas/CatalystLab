"use client"

import { Tabs } from "@base-ui/react/tabs"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { GenerationStats } from "@/components/ui/chatcn/generation-stats"
import { Markdown } from "@/components/ui/chatcn/markdown"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { ThinkingIndicator } from "@/components/ui/chatcn/thinking-indicator"
import {
  CheckIcon,
  CircleXIcon,
  EyeOffIcon,
  LinkIcon,
  RotateCcwIcon,
  ThumbsDownIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type CompareResponseStatus = "pending" | "streaming" | "done" | "error"

interface CompareResponse {
  id: string
  /** Model id, set in mono. Hidden as "Model A" in blind mode until the vote. */
  model: string
  /** Markdown so far. */
  text: string
  /** Defaults to `done`. `pending` waits for the first token. */
  status?: CompareResponseStatus
  /** For `error`: what happened and how to fix it. */
  errorText?: React.ReactNode
  ttftMs?: number
  /** Time to the last token. */
  durationMs?: number
  outputTokens?: number
  tokensPerSecond?: number
}

type ResponseCompareVote = { type: "winner"; id: string } | { type: "tie" } | { type: "bad" }

interface ResponseCompareProps extends Omit<React.ComponentProps<"div">, "children" | "title"> {
  /** The prompt every model answered. */
  prompt?: React.ReactNode
  /** Two to four responses, shown in this order as A, B, C and D. */
  responses: CompareResponse[]
  /** Hide model names until the vote, like an arena. */
  blind?: boolean
  /** Reveal names in blind mode without a vote. */
  revealed?: boolean
  vote?: ResponseCompareVote | null
  defaultVote?: ResponseCompareVote | null
  onVote?: (vote: ResponseCompareVote) => void
  /** Hide the vote bar, for a plain side-by-side view. */
  voting?: boolean
  /** Scroll every column together. On by default. */
  syncScroll?: boolean
  defaultSyncScroll?: boolean
  onSyncScrollChange?: (sync: boolean) => void
  /** Height of each response body. Default 360 px. */
  bodyHeight?: number | string
  /** Below this width the columns stack into tabs. Default 640 px. */
  stackBelow?: number
  /** Render a response body yourself, for example with `StreamingText`. Defaults to `Markdown`. */
  renderBody?: (response: CompareResponse) => React.ReactNode
  /** Shows Retry on a failed response. */
  onRetry?: (id: string) => void
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const LETTERS = ["A", "B", "C", "D"]

const statusOf = (r: CompareResponse): CompareResponseStatus => r.status ?? "done"
const isLive = (r: CompareResponse) => {
  const s = statusOf(r)
  return s === "pending" || s === "streaming"
}

function useControllable<T>(value: T | undefined, defaultValue: T, onChange?: (next: T) => void) {
  const [state, setState] = React.useState(defaultValue)
  const current = value === undefined ? state : value
  const set = (next: T) => {
    if (value === undefined) setState(next)
    onChange?.(next)
  }
  return [current, set] as const
}

/** True when the element is narrower than `px`. Measured before paint, so there is no flash. */
function useNarrow(ref: React.RefObject<HTMLElement | null>, px: number) {
  const [narrow, setNarrow] = React.useState(false)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setNarrow(el.getBoundingClientRect().width < px)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, px])
  return narrow
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

/** A neutral letter mark. Ink when this response won the vote. */
function Letter({ letter, winner }: { letter: string; winner?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "rounded-chatcn-xs chatcn-text-12 grid size-5 shrink-0 place-items-center font-mono font-medium",
        "ease-chatcn-out transition-[background-color,color] duration-150",
        winner ? "bg-chatcn-accent text-chatcn-accent-fg" : "bg-chatcn-fill text-chatcn-fg-muted",
      )}
    >
      {letter}
    </span>
  )
}

function ModelName({
  response,
  letter,
  hidden,
}: {
  response: CompareResponse
  letter: string
  hidden: boolean
}) {
  return (
    <span className="relative flex min-w-0 items-center">
      <span
        key={hidden ? "hidden" : "shown"}
        data-slot="response-compare-name"
        className={cn(
          "min-w-0 truncate",
          hidden
            ? "chatcn-text-13 text-chatcn-fg font-medium"
            : "chatcn-text-13 text-chatcn-fg font-mono",
          !hidden && "motion-safe:animate-[chatcn-swap_220ms_var(--chatcn-ease-out)]",
        )}
      >
        {hidden ? `Model ${letter}` : response.model}
      </span>
    </span>
  )
}

function ColumnStatus({ response, winner }: { response: CompareResponse; winner: boolean }) {
  const status = statusOf(response)
  if (status === "pending" || status === "streaming") {
    return (
      <span className="text-chatcn-blue grid size-4 shrink-0 place-items-center">
        <Spinner label={status === "pending" ? "Waiting" : "Streaming"} />
      </span>
    )
  }
  if (status === "error") {
    return (
      <span className="chatcn-text-12 text-chatcn-red inline-flex shrink-0 items-center gap-1">
        <CircleXIcon aria-hidden="true" className="size-3.5" />
        Failed
      </span>
    )
  }
  if (winner) {
    return (
      <span
        data-slot="response-compare-winner"
        className="chatcn-text-12 text-chatcn-fg inline-flex shrink-0 items-center gap-1 font-medium motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        <CheckIcon aria-hidden="true" className="size-3.5" strokeWidth={2} />
        Preferred
      </span>
    )
  }
  return null
}

function ColumnBody({
  response,
  renderBody,
  onRetry,
}: {
  response: CompareResponse
  renderBody?: ResponseCompareProps["renderBody"]
  onRetry?: ResponseCompareProps["onRetry"]
}) {
  const status = statusOf(response)
  if (status === "error") {
    return (
      <div className="flex flex-col items-start gap-2">
        {response.text ? (
          <Markdown className="chatcn-text-14" announce={false}>
            {response.text}
          </Markdown>
        ) : null}
        <p className="chatcn-text-13 text-chatcn-red text-pretty">
          {response.errorText ?? "The model stopped before answering. Retry this response."}
        </p>
        {onRetry ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() => onRetry(response.id)}
            className="pointer-coarse:h-11"
          >
            <RotateCcwIcon />
            Retry response
          </Button>
        ) : null}
      </div>
    )
  }
  if (status === "pending" && !response.text) return <ThinkingIndicator />
  if (renderBody) return <>{renderBody(response)}</>
  return (
    <Markdown streaming={status === "streaming"} className="chatcn-text-14">
      {response.text}
    </Markdown>
  )
}

function ColumnStats({ response }: { response: CompareResponse }) {
  const live = isLive(response)
  // Before the first token there is nothing to measure; the footer keeps its height regardless.
  if (statusOf(response) === "pending" && !response.text) {
    return <span className="chatcn-text-12 text-chatcn-fg-subtle">Waiting for the first token</span>
  }
  return (
    <GenerationStats
      live={live}
      fields={["ttft", "duration", "speed", "tokens"]}
      ttftMs={response.ttftMs}
      durationMs={response.durationMs}
      tokensPerSecond={response.tokensPerSecond}
      outputTokens={response.outputTokens}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * Vote bar
 * -----------------------------------------------------------------------------------------------*/

function VoteBar({
  responses,
  vote,
  onVote,
  disabled,
  hidden,
}: {
  responses: CompareResponse[]
  vote: ResponseCompareVote | null
  onVote: (vote: ResponseCompareVote) => void
  disabled: boolean
  hidden: boolean
}) {
  const pair = responses.length === 2
  const options: { key: string; label: string; vote: ResponseCompareVote }[] = responses.map(
    (r, i) => ({
      key: r.id,
      label: `${LETTERS[i]} is ${pair ? "better" : "best"}`,
      vote: { type: "winner", id: r.id },
    }),
  )
  // Tie sits between the two sides, like a scale; with more columns it follows them.
  const tie = { key: "tie", label: "Tie", vote: { type: "tie" } as ResponseCompareVote }
  if (pair) options.splice(1, 0, tie)
  else options.push(tie)
  options.push({
    key: "bad",
    label: pair ? "Both are bad" : "All are bad",
    vote: { type: "bad" },
  })

  const isPressed = (v: ResponseCompareVote) =>
    vote !== null &&
    vote.type === v.type &&
    (v.type !== "winner" || (vote.type === "winner" && vote.id === v.id))

  const winnerIndex = vote?.type === "winner" ? responses.findIndex((r) => r.id === vote.id) : -1
  const summary =
    vote === null
      ? disabled
        ? "Voting opens when every response finishes"
        : hidden
          ? "Names are revealed after you vote"
          : "Which response is better?"
      : vote.type === "winner"
        ? `You preferred ${hidden ? `Model ${LETTERS[winnerIndex]}` : (responses[winnerIndex]?.model ?? "")}`
        : vote.type === "tie"
          ? "Marked as a tie"
          : `Marked ${pair ? "both" : "all"} as bad`

  return (
    <div
      data-slot="response-compare-vote"
      className="border-chatcn-border/70 flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-3 py-2.5"
    >
      <p
        aria-live="polite"
        className={cn(
          "chatcn-text-13 min-w-0 flex-1 truncate ps-1",
          vote ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
        )}
      >
        {summary}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a set of toggle buttons, not form controls */}
      <div role="group" aria-label="Vote" className="flex flex-wrap items-center gap-1.5">
        {options.map((option) => {
          const pressed = isPressed(option.vote)
          return (
            <Button
              key={option.key}
              size="sm"
              variant={pressed ? "subtle" : "outline"}
              aria-pressed={pressed}
              disabled={disabled}
              onClick={() => onVote(option.vote)}
              className={cn(
                "pointer-coarse:h-11",
                pressed && "bg-chatcn-fill-active hover:bg-chatcn-fill-active",
              )}
            >
              {option.vote.type === "bad" ? <ThumbsDownIcon /> : null}
              {option.label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ResponseCompare
 * -----------------------------------------------------------------------------------------------*/

/**
 * Two to four model responses to the same prompt, side by side: an arena or an A/B test. Each
 * column streams on its own with its own caret and stats. Blind mode hides model names until the
 * vote. Scrolling can move every column together, and narrow screens stack the columns into tabs.
 */
function ResponseCompare({
  prompt,
  responses: responsesProp,
  blind = false,
  revealed = false,
  vote: voteProp,
  defaultVote = null,
  onVote,
  voting = true,
  syncScroll: syncProp,
  defaultSyncScroll = true,
  onSyncScrollChange,
  bodyHeight = 360,
  stackBelow = 640,
  renderBody,
  onRetry,
  className,
  ...props
}: ResponseCompareProps) {
  const responses = responsesProp.slice(0, 4)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const narrow = useNarrow(rootRef, stackBelow)
  const [vote, setVote] = useControllable<ResponseCompareVote | null>(
    voteProp,
    defaultVote,
    (next) => {
      if (next) onVote?.(next)
    },
  )
  const [sync, setSync] = useControllable(syncProp, defaultSyncScroll, onSyncScrollChange)
  const [tab, setTab] = React.useState(responses[0]?.id ?? "")
  const activeTab = responses.some((r) => r.id === tab) ? tab : (responses[0]?.id ?? "")

  const anyLive = responses.some(isLive)
  const namesHidden = blind && !revealed && vote === null
  const winnerId = vote?.type === "winner" ? vote.id : undefined

  /* Synced scrolling: the column under the pointer or focus leads; the others follow by ratio,
   * so columns of different lengths stay at the same place in their answers. */
  const bodies = React.useRef<(HTMLElement | null)[]>([])
  const leader = React.useRef<number | null>(null)
  const onScroll = (index: number) => {
    if (!sync || narrow) return
    if (leader.current !== null && leader.current !== index) return
    const source = bodies.current[index]
    if (!source) return
    const max = source.scrollHeight - source.clientHeight
    const ratio = max > 0 ? source.scrollTop / max : 0
    bodies.current.forEach((el, i) => {
      if (!el || i === index) return
      el.scrollTop = ratio * (el.scrollHeight - el.clientHeight)
    })
  }
  const lead = (index: number) => () => {
    leader.current = index
  }

  const body = (response: CompareResponse, index: number) => (
    <section
      ref={(el) => {
        bodies.current[index] = el
      }}
      data-slot="response-compare-body"
      // A scroll region must be reachable by keyboard to scroll it without a pointer.
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region
      tabIndex={0}
      aria-label={`Response ${LETTERS[index]}`}
      aria-busy={isLive(response) || undefined}
      onScroll={() => onScroll(index)}
      onPointerEnter={lead(index)}
      onFocus={lead(index)}
      onTouchStart={lead(index)}
      dir="auto"
      style={{ height: bodyHeight }}
      className={cn(
        "chatcn-scroll min-h-0 overflow-y-auto overscroll-contain px-4 py-3 outline-none",
        "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
      )}
    >
      <ColumnBody response={response} renderBody={renderBody} onRetry={onRetry} />
    </section>
  )

  return (
    <div
      ref={rootRef}
      data-slot="response-compare"
      data-layout={narrow ? "tabs" : "columns"}
      data-blind={blind ? "" : undefined}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg flex min-w-0 flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {/* Prompt and controls */}
      <div className="border-chatcn-border/70 flex items-start gap-3 border-b py-2.5 ps-4 pe-2.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
          {prompt ? (
            <>
              <span className="sr-only">Prompt: </span>
              <p
                dir="auto"
                className="chatcn-text-14 text-chatcn-fg line-clamp-2 text-start text-pretty"
              >
                {prompt}
              </p>
            </>
          ) : (
            <p className="chatcn-text-14 font-medium">Compare responses</p>
          )}
          {blind ? (
            <p className="chatcn-text-12 text-chatcn-fg-subtle inline-flex items-center gap-1.5">
              <EyeOffIcon aria-hidden="true" className="size-3.5" />
              {namesHidden ? "Blind test: model names are hidden" : "Blind test: names revealed"}
            </p>
          ) : null}
        </div>
        {!narrow && responses.length > 1 ? (
          <Button
            size="xs"
            aria-pressed={sync}
            onClick={() => setSync(!sync)}
            className={cn(
              "mt-0.5 pointer-coarse:h-11",
              sync && "bg-chatcn-fill-active text-chatcn-fg hover:bg-chatcn-fill-active",
            )}
          >
            <LinkIcon />
            Sync scroll
          </Button>
        ) : null}
      </div>

      {narrow ? (
        <Tabs.Root value={activeTab} onValueChange={(v) => setTab(String(v))}>
          <Tabs.List
            aria-label="Responses"
            className="border-chatcn-border/70 flex [scrollbar-width:none] items-center gap-0.5 overflow-x-auto border-b px-2 py-1.5"
          >
            {responses.map((r, i) => (
              <Tabs.Tab
                key={r.id}
                value={r.id}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm chatcn-text-13 text-chatcn-fg-subtle flex h-8 shrink-0 items-center gap-1.5 ps-1.5 pe-2.5 pointer-coarse:h-11",
                  "ease-chatcn-standard transition-colors duration-150",
                  "hover:text-chatcn-fg data-[active]:bg-chatcn-fill-active data-[active]:text-chatcn-fg",
                )}
              >
                <Letter letter={LETTERS[i] as string} winner={winnerId === r.id} />
                <span className="max-w-[10rem] truncate">
                  {namesHidden ? `Model ${LETTERS[i]}` : r.model}
                </span>
                {isLive(r) ? <Spinner className="text-chatcn-blue size-3" /> : null}
                {winnerId === r.id ? (
                  <CheckIcon aria-label="Preferred" strokeWidth={2} className="size-3.5" />
                ) : null}
                {statusOf(r) === "error" ? (
                  <CircleXIcon aria-label="Failed" className="text-chatcn-red size-3.5" />
                ) : null}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {responses.map((r, i) => (
            <Tabs.Panel key={r.id} value={r.id} className="outline-none">
              {body(r, i)}
              <div className="border-chatcn-border/70 border-t px-4 py-2">
                <ColumnStats response={r} />
              </div>
            </Tabs.Panel>
          ))}
        </Tabs.Root>
      ) : (
        <div
          className="grid min-w-0"
          style={{ gridTemplateColumns: `repeat(${responses.length}, minmax(0, 1fr))` }}
        >
          {responses.map((r, i) => (
            <section
              key={r.id}
              data-slot="response-compare-column"
              data-status={statusOf(r)}
              data-winner={winnerId === r.id ? "" : undefined}
              aria-label={namesHidden ? `Model ${LETTERS[i]}` : r.model}
              className="border-chatcn-border/70 flex min-w-0 flex-col [&:not(:first-child)]:border-s"
            >
              <div className="flex h-10 items-center gap-2 ps-4 pe-3">
                <Letter letter={LETTERS[i] as string} winner={winnerId === r.id} />
                <ModelName response={r} letter={LETTERS[i] as string} hidden={namesHidden} />
                <span className="flex-1" />
                <ColumnStatus response={r} winner={winnerId === r.id} />
              </div>
              {body(r, i)}
              <div className="border-chatcn-border/70 flex min-h-9 items-center border-t px-4 py-2">
                <ColumnStats response={r} />
              </div>
            </section>
          ))}
        </div>
      )}

      {voting ? (
        <VoteBar
          responses={responses}
          vote={vote}
          onVote={setVote}
          disabled={anyLive}
          hidden={namesHidden}
        />
      ) : null}
    </div>
  )
}

export type { CompareResponse, CompareResponseStatus, ResponseCompareProps, ResponseCompareVote }
export { ResponseCompare }
