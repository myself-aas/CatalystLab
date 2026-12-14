"use client"

import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import {
  Conversation,
  ConversationContent,
  useConversation,
} from "@/components/ui/chatcn/conversation"
import { Markdown } from "@/components/ui/chatcn/markdown"
import { Message, MessageContent } from "@/components/ui/chatcn/message"
import { Reasoning, reasoningPropsFromPart } from "@/components/ui/chatcn/reasoning"
import { SendButton } from "@/components/ui/chatcn/send-button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { toolBashRenderers } from "@/components/ui/chatcn/tool-bash"
import { renderToolPart, type ToolRendererMap } from "@/components/ui/chatcn/tool-fallback"
import { toolMcpRenderers } from "@/components/ui/chatcn/tool-mcp"
import { useChatcnStream } from "@/hooks/use-chatcn-stream"
import { BellIcon, CheckIcon, RotateCcwIcon } from "@/lib/chatcn-icons"
import { type ChatcnScript, script } from "@/lib/chatcn-stream"
import {
  type ChatcnMessage,
  type ChatcnReasoningPart,
  type ChatcnTextPart,
  type ChatcnToolPart,
  isToolPart,
} from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Run definition
 * -----------------------------------------------------------------------------------------------*/

const S = " "

/** One step in the run rail. It is done when every listed tool call has its output. */
interface AiProductHeroStep {
  id: string
  label: string
  /** Tool call ids from the script that make up this step. */
  toolCallIds: string[]
}

/** A metric that recovers when the run finishes, drawn as a sparkline in the rail. */
interface AiProductHeroMetric {
  label: string
  /** Values before the fix, oldest first. */
  before: number[]
  /** Values once the last step is done. Same length as `before`. */
  after: number[]
  /** A dashed reference line, such as an alert threshold. */
  threshold?: number
  format: (value: number) => string
}

/** Everything the demo window plays. Swap it to show your own product's agent. */
interface AiProductHeroRun {
  /** Short id shown in mono before the title: "INC-2041". */
  id?: string
  title: string
  /** Label above the trigger (the first user message): "PagerDuty alert". */
  triggerLabel?: string
  /** Wall clock shown on the trigger: "09:42". */
  triggerTime?: string
  script: ChatcnScript
  steps: AiProductHeroStep[]
  metric?: AiProductHeroMetric
  /** Facts under the metric: [["Service", "checkout-api"], ...]. */
  facts?: [string, string][]
  /** Composer placeholder. */
  placeholder?: string
}

const ROLLBACK_OUTPUT = `deployment.apps/checkout-api rolled back
Waiting for deployment "checkout-api" rollout to finish: 2 of 6 updated replicas are available...
Waiting for deployment "checkout-api" rollout to finish: 4 of 6 updated replicas are available...
deployment "checkout-api" successfully rolled out
`

/** The default run: an on-call agent finds a bad deploy, asks to roll it back and verifies. */
const incidentRun: AiProductHeroRun = {
  id: "INC-2041",
  title: "Checkout returns 502 for 4% of requests",
  triggerLabel: "PagerDuty alert",
  triggerTime: "09:42",
  placeholder: "Ask about this incident…",
  script: script()
    .user(
      `checkout-api 5xx rate is 4.1% for 6 minutes (threshold 1%). p95 latency 2.8${S}s on POST /api/checkout.`,
    )
    .wait(700)
    .assistant()
    .reasoning(
      "**Triage**\n\nThe spike starts around 09:36. Check what shipped just before that, then read the checkout-api errors to see whether they point at the same change.",
      { chunkSize: 10, chunkMs: 40 },
    )
    .wait(150)
    .toolCall({ name: "mcp__GitHub__list_deployments", toolCallId: "deploys" })
    .streamInput({ repo: "ferro-bikes/checkout", environment: "production", since: "09:00" })
    .output(
      // design-lint-ignore-next-line pull request numbers, not colors
      "v2.14.0  09:35  #4821 Move tax rounding into PriceService  @mira\nv2.13.2  yesterday 17:10  #4807 Bump stripe-node to 17.4  @jon",
      { delayMs: 600 },
    )
    .toolCall({ name: "mcp__Datadog__search_logs", toolCallId: "logs" })
    .streamInput({ service: "checkout-api", status: "error", from: "09:30" })
    .output(
      "1,284 errors since 09:36, all the same:\n\nTypeError: Cannot read properties of undefined (reading 'currency')\n    at PriceService.round (src/pricing/price-service.ts:88:31)\n    at POST /api/checkout (src/routes/checkout.ts:42:18)",
      { delayMs: 700 },
    )
    .wait(250)
    .text(
      // design-lint-ignore-next-line pull request numbers, not colors
      "The errors begin one minute after **v2.14.0** shipped, and every one is the same `TypeError` in `PriceService.round`, which #4821 added. Gift card lines have no `currency`, so rounding throws. Rolling back to v2.13.2 is the fastest fix; a patch can follow.",
      { chunkSize: 10, chunkMs: 32 },
    )
    .wait(200)
    .toolCall({ name: "run_command", toolCallId: "rollback" })
    .streamInput({
      command: "kubectl rollout undo deployment/checkout-api --to-revision=41 -n prod",
    })
    .awaitApproval({
      approvalId: "rollback-approval",
      requestReason: `Rolls checkout-api back to v2.13.2 (revision 41). Takes about 90${S}s with no downtime.`,
      auto: { after: 4500, value: { approved: true } },
    })
    .output({ stdout: ROLLBACK_OUTPUT, exitCode: 0 }, { delayMs: 1800 })
    .wait(200)
    .toolCall({ name: "mcp__Datadog__query_metrics", toolCallId: "verify" })
    .streamInput({ query: "sum:checkout.5xx{env:prod}.as_rate()", from: "now-10m" })
    .output(`5xx rate 0.02% (was 4.1%)\np95 latency 310${S}ms (was 2.8${S}s)`, { delayMs: 900 })
    .wait(250)
    .text(
      // design-lint-ignore-next-line pull request numbers, not colors
      `Recovered. The 5xx rate is back to 0.02% and p95 latency to 310${S}ms. I opened **#4830** to fix the rounding for gift card lines, with a test, and posted the timeline in #inc-2041.`,
      { chunkSize: 10, chunkMs: 32 },
    )
    .wait(6000)
    .build(),
  steps: [
    { id: "triage", label: "Check recent deploys", toolCallIds: ["deploys"] },
    { id: "cause", label: "Find the failing change", toolCallIds: ["logs"] },
    { id: "rollback", label: "Roll back to v2.13.2", toolCallIds: ["rollback"] },
    { id: "verify", label: "Verify recovery", toolCallIds: ["verify"] },
  ],
  metric: {
    label: "5xx rate",
    before: [
      0.3, 0.2, 0.3, 0.25, 0.3, 0.2, 0.3, 0.28, 0.22, 0.3, 0.25, 0.3, 0.27, 1.8, 3.2, 3.9, 4.1, 4,
      4.2, 4.1, 3.9, 4.1, 4, 4.1,
    ],
    after: [
      0.3, 0.2, 0.3, 0.25, 0.3, 0.2, 0.3, 0.28, 0.22, 0.3, 0.25, 0.3, 0.27, 1.8, 3.2, 3.9, 4.1, 4,
      4.2, 2.1, 0.6, 0.1, 0.03, 0.02,
    ],
    threshold: 1,
    format: (v) => `${v < 0.1 ? v.toFixed(2) : v.toFixed(1)}%`,
  },
  facts: [
    ["Service", "checkout-api"],
    ["Environment", "prod, 6 replicas"],
    ["Owner", "Payments"],
  ],
}

/* -------------------------------------------------------------------------------------------------
 * Run state
 * -----------------------------------------------------------------------------------------------*/

type StepStatus = "pending" | "active" | "waiting" | "done"

const isDone = (t: ChatcnToolPart) =>
  t.state === "output-available" || t.state === "output-error" || t.state === "output-denied"

function stepStatuses(steps: AiProductHeroStep[], tools: ChatcnToolPart[], running: boolean) {
  const byId = new Map(tools.map((t) => [t.toolCallId, t]))
  const out: StepStatus[] = []
  for (const [i, step] of steps.entries()) {
    const parts = step.toolCallIds.flatMap((id) => byId.get(id) ?? [])
    if (parts.length === step.toolCallIds.length && parts.every(isDone)) out.push("done")
    else if (parts.some((p) => p.state === "approval-requested")) out.push("waiting")
    else if (parts.length > 0) out.push("active")
    // The agent is thinking toward this step: the previous one is done and nothing has started.
    else if (running && (i === 0 || out[i - 1] === "done")) out.push("active")
    else out.push("pending")
  }
  return out
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}

/**
 * Answering the approval removes its footer, the thread shrinks and the browser clamps the scroll
 * upward. Follow the run again once that settles so the result stays in view.
 */
function FollowAfterApproval({ awaiting }: { awaiting: boolean }) {
  const conversation = useConversation()
  const scrollToBottom = React.useRef(conversation?.scrollToBottom)
  scrollToBottom.current = conversation?.scrollToBottom
  const was = React.useRef(awaiting)
  React.useEffect(() => {
    const before = was.current
    was.current = awaiting
    if (!before || awaiting) return
    const id = window.setTimeout(() => scrollToBottom.current?.({ behavior: "smooth" }), 120)
    return () => window.clearTimeout(id)
  }, [awaiting])
  return null
}

/* -------------------------------------------------------------------------------------------------
 * Rail pieces
 * -----------------------------------------------------------------------------------------------*/

function StepGlyph({ status }: { status: StepStatus }) {
  if (status === "done") {
    return (
      <span className="bg-chatcn-fg text-chatcn-bg grid size-4 place-items-center rounded-full">
        <CheckIcon aria-hidden="true" className="size-2.5" strokeWidth={2.5} />
      </span>
    )
  }
  if (status === "active") return <Spinner className="text-chatcn-fg size-4" />
  return (
    <span
      className={cn(
        "block size-4 rounded-full",
        status === "waiting"
          ? "shadow-[inset_0_0_0_1.5px_var(--chatcn-fg)]"
          : "shadow-[inset_0_0_0_1.5px_var(--chatcn-border-strong)]",
      )}
    />
  )
}

const STATUS_TEXT: Record<StepStatus, string> = {
  pending: "Not started",
  active: "In progress",
  waiting: "Needs approval",
  done: "Done",
}

function Steps({ steps, statuses }: { steps: AiProductHeroStep[]; statuses: StepStatus[] }) {
  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => {
        const status = statuses[i] ?? "pending"
        return (
          <li key={step.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < steps.length - 1 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute start-2 top-5 bottom-1 w-px -translate-x-1/2 rtl:translate-x-1/2",
                  "ease-chatcn-out transition-colors duration-280",
                  status === "done" ? "bg-chatcn-fg" : "bg-chatcn-border",
                )}
              />
            ) : null}
            <span className="relative mt-px flex shrink-0">
              <StepGlyph status={status} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span
                className={cn(
                  "chatcn-text-13 transition-colors duration-150",
                  status === "pending" ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
                )}
              >
                {step.label}
              </span>
              <span className="chatcn-text-12 text-chatcn-fg-subtle">{STATUS_TEXT[status]}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function linePath(values: number[], max: number, w: number, h: number) {
  const step = w / Math.max(1, values.length - 1)
  return values
    .map(
      (v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(1)} ${(h - (v / max) * h).toFixed(1)}`,
    )
    .join(" ")
}

function Sparkline({ metric, recovered }: { metric: AiProductHeroMetric; recovered: boolean }) {
  const W = 240
  const H = 56
  const max = Math.max(...metric.before, ...metric.after, metric.threshold ?? 0) * 1.1
  const now = recovered ? metric.after : metric.before
  const last = now[now.length - 1] ?? 0
  const thresholdY = metric.threshold !== undefined ? H - (metric.threshold / max) * H : undefined
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="chatcn-text-12 text-chatcn-fg-subtle">{metric.label}</span>
        <span
          key={String(recovered)}
          className="chatcn-text-13 text-chatcn-fg font-medium tabular-nums motion-safe:animate-[chatcn-swap_220ms_var(--chatcn-ease-out)]"
        >
          {metric.format(last)}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${metric.label}: ${metric.format(last)}`}
        className="h-14 w-full overflow-visible"
      >
        {thresholdY !== undefined ? (
          <line
            x1={0}
            x2={W}
            y1={thresholdY}
            y2={thresholdY}
            className="stroke-chatcn-border-strong"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {[metric.before, metric.after].map((values, i) => (
          <path
            key={i === 0 ? "before" : "after"}
            d={linePath(values, max, W, H)}
            fill="none"
            className={cn(
              "stroke-chatcn-fg ease-chatcn-out transition-opacity duration-280",
              (i === 1) === recovered ? "opacity-100" : "opacity-0",
            )}
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {metric.threshold !== undefined ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle">
          Dashed line: alert at {metric.format(metric.threshold)}
        </span>
      ) : null}
    </figure>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AiProductHeroDemo
 * -----------------------------------------------------------------------------------------------*/

interface AiProductHeroDemoProps extends React.ComponentProps<"div"> {
  run?: AiProductHeroRun
  /** Extra tool renderers for the tools your script calls. */
  renderers?: ToolRendererMap
}

const defaultRenderers: ToolRendererMap = { ...toolBashRenderers, ...toolMcpRenderers }

function Trigger({ message, run }: { message: ChatcnMessage; run: AiProductHeroRun }) {
  const text = message.parts
    .map((p) => (p.type === "text" ? (p as ChatcnTextPart).text : ""))
    .join("")
  return (
    <div
      data-slot="ai-product-hero-trigger"
      className="rounded-chatcn-lg bg-chatcn-inset flex items-start gap-3 px-3.5 py-3"
    >
      <BellIcon aria-hidden="true" className="text-chatcn-fg-muted mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="chatcn-text-13 text-chatcn-fg font-medium">
          {run.triggerLabel ?? "Trigger"}
        </span>
        <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{text}</p>
      </div>
      {run.triggerTime ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
          {run.triggerTime}
        </span>
      ) : null}
    </div>
  )
}

/**
 * The live window: a scripted agent run built from the kit's own Conversation, Reasoning, MCP and
 * bash tool renderers with a real approval, plus a rail that tracks the run. It plays while it is
 * on screen and pauses when scrolled away.
 */
function AiProductHeroDemo({
  run = incidentRun,
  renderers = defaultRenderers,
  className,
  ...props
}: AiProductHeroDemoProps) {
  const { messages, state, time, resolve, reset, play, pause } = useChatcnStream(run.script, {
    loop: true,
    autoplay: false,
  })
  const [stopped, setStopped] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  const stoppedRef = React.useRef(stopped)
  stoppedRef.current = stopped

  // Play only while visible: nothing streams off screen, and the run starts where people look.
  React.useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver === "undefined") {
      play()
      return
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (stoppedRef.current) return
        if (entry?.isIntersecting) play()
        else pause()
      },
      { threshold: 0.25 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [play, pause])

  const busy = !stopped && (state === "playing" || state === "awaiting")
  const awaiting = state === "awaiting"
  const tools = messages.flatMap((m) => m.parts).filter(isToolPart)
  const statuses = stepStatuses(run.steps, tools, busy)
  const resolved = statuses.length > 0 && statuses.every((s) => s === "done")
  const current = statuses.findIndex((s) => s !== "done")
  const headline = stopped
    ? "Stopped"
    : resolved
      ? "Resolved"
      : awaiting
        ? "Needs approval"
        : busy
          ? "Investigating"
          : "Ready"

  const restart = () => {
    setStopped(false)
    reset()
    play()
  }

  return (
    <div
      ref={root}
      data-slot="ai-product-hero-demo"
      className={cn(
        "rounded-chatcn-xl bg-chatcn-card shadow-chatcn-lg flex flex-col overflow-hidden",
        className,
      )}
      {...props}
    >
      <div className="border-chatcn-border flex h-12 shrink-0 items-center gap-3 border-b ps-4 pe-2">
        {run.id ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 font-mono max-sm:hidden">
            {run.id}
          </span>
        ) : null}
        <span className="chatcn-text-14 min-w-0 truncate font-medium">{run.title}</span>
        <span className="ms-auto flex shrink-0 items-center gap-3">
          <span
            className="chatcn-text-12 text-chatcn-fg-muted flex items-center gap-1.5"
            aria-live="polite"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full transition-colors duration-150",
                resolved
                  ? "bg-chatcn-fg"
                  : awaiting
                    ? "bg-chatcn-fg-muted"
                    : "bg-chatcn-border-strong",
              )}
            />
            {headline}
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle w-10 text-end font-mono tabular-nums max-sm:hidden">
            {clock(time)}
          </span>
          <button
            type="button"
            aria-label="Replay run"
            onClick={restart}
            className="chatcn-focus chatcn-press rounded-chatcn-sm text-chatcn-fg-subtle hover:bg-chatcn-fill-hover hover:text-chatcn-fg grid size-8 place-items-center transition-[color,background-color,scale] duration-150 pointer-coarse:size-11 [&_svg]:size-3.5"
          >
            <RotateCcwIcon />
          </button>
        </span>
      </div>

      {/* Small screens: the rail folds into a segmented progress line. */}
      <div className="border-chatcn-border flex items-center gap-3 border-b px-4 py-2.5 lg:hidden">
        <div aria-hidden="true" className="flex flex-1 gap-1">
          {statuses.map((s, i) => (
            <span
              key={run.steps[i]?.id}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-280",
                s === "done"
                  ? "bg-chatcn-fg"
                  : s === "pending"
                    ? "bg-chatcn-fill-active"
                    : "bg-chatcn-fg-subtle",
              )}
            />
          ))}
        </div>
        <span className="chatcn-text-12 text-chatcn-fg-muted shrink-0">
          {resolved ? "All steps done" : (run.steps[Math.max(0, current)]?.label ?? "")}
        </span>
      </div>

      <div className="grid h-[34rem] min-h-0 grid-cols-[minmax(0,1fr)] lg:h-[36rem] lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex min-h-0 flex-col">
          <Conversation className="min-h-0 flex-1" anchor={false}>
            <FollowAfterApproval awaiting={awaiting} />
            <ConversationContent
              label={`${run.title}, agent run`}
              className="max-w-[44rem] gap-4 px-4 pt-5 pb-5 sm:px-6"
              viewportClassName="chatcn-scroll"
            >
              {messages.map((message, mi) =>
                message.role === "user" ? (
                  mi === 0 ? (
                    <Trigger key={message.id} message={message} run={run} />
                  ) : (
                    <Message key={message.id} from="user" animate={false}>
                      <MessageContent className="chatcn-text-14">
                        {message.parts
                          .map((p) => (p.type === "text" ? (p as ChatcnTextPart).text : ""))
                          .join("")}
                      </MessageContent>
                    </Message>
                  )
                ) : (
                  <Message
                    key={message.id}
                    from="assistant"
                    state={busy ? "streaming" : stopped ? "stopped" : "done"}
                    announce={false}
                    animate={false}
                  >
                    <MessageContent className="flex max-w-none flex-col gap-3">
                      {message.parts.map((part, i) => {
                        if (isToolPart(part)) {
                          return renderToolPart(part, renderers, {
                            stopped,
                            onApprove: (id, scope) => resolve(id, { approved: true, scope }),
                            onDeny: (id, reason) => resolve(id, { approved: false, reason }),
                          })
                        }
                        if (part.type === "reasoning") {
                          const r = part as ChatcnReasoningPart
                          return (
                            <Reasoning
                              key={i}
                              {...reasoningPropsFromPart(r)}
                              state={r.state === "streaming" && !stopped ? "streaming" : "done"}
                              className="-mx-2"
                            />
                          )
                        }
                        if (part.type === "text") {
                          const t = part as ChatcnTextPart
                          return (
                            <Markdown
                              key={i}
                              streaming={t.state === "streaming" && !stopped}
                              className="chatcn-text-14"
                            >
                              {t.text}
                            </Markdown>
                          )
                        }
                        return null
                      })}
                    </MessageContent>
                  </Message>
                ),
              )}
            </ConversationContent>
          </Conversation>

          <div className="shrink-0 px-3 pb-3 sm:px-4 sm:pb-4">
            <div className="rounded-chatcn-xl bg-chatcn-bg shadow-chatcn-border mx-auto flex max-w-[44rem] items-center gap-2 p-2 ps-3.5">
              <span className="chatcn-text-14 text-chatcn-fg-subtle flex-1 truncate py-1 select-none">
                {awaiting ? "Waiting for your approval…" : (run.placeholder ?? "Ask anything…")}
              </span>
              <SendButton
                type="button"
                status={busy ? "streaming" : "idle"}
                labels={{ send: "Replay run", stop: "Stop run" }}
                onStop={() => {
                  pause()
                  setStopped(true)
                }}
                onClick={() => {
                  if (!busy) restart()
                }}
              />
            </div>
          </div>
        </div>

        <aside
          aria-label="Run progress"
          className="border-chatcn-border bg-chatcn-bg-subtle hidden min-h-0 flex-col gap-6 overflow-y-auto border-s p-5 lg:flex"
        >
          <section className="flex flex-col gap-3">
            <h3 className="chatcn-text-12 text-chatcn-fg-subtle">Run</h3>
            <Steps steps={run.steps} statuses={statuses} />
          </section>
          {run.metric ? (
            <section className="border-chatcn-border flex flex-col gap-3 border-t pt-5">
              <Sparkline metric={run.metric} recovered={resolved} />
            </section>
          ) : null}
          {run.facts?.length ? (
            <dl className="border-chatcn-border chatcn-text-12 mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t pt-5">
              {run.facts.map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt className="text-chatcn-fg-subtle">{k}</dt>
                  <dd className="text-chatcn-fg truncate text-end">{v}</dd>
                </React.Fragment>
              ))}
            </dl>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AiProductHero
 * -----------------------------------------------------------------------------------------------*/

interface AiProductHeroProps extends Omit<React.ComponentProps<"section">, "title"> {
  title?: React.ReactNode
  description?: React.ReactNode
  /** The main call to action. Pass your own link or button. */
  primaryAction?: React.ReactNode
  /** A quieter second action, rendered as a text link by default. */
  secondaryAction?: React.ReactNode
  /** Small print under the actions: integrations, trial terms. */
  note?: React.ReactNode
  /** The run the demo window plays. Ignored when `demo` is passed. */
  run?: AiProductHeroRun
  /** Replace the demo window entirely. */
  demo?: React.ReactNode
}

/**
 * A landing hero for an agent product: an editorial headline row, then a live agent run that
 * plays the product's real job. Left aligned, one primary action, no badges.
 */
function AiProductHero({
  title = "Incidents, handled before you open the laptop.",
  description = "Backstop reads your alerts, logs and deploys, finds the change that broke production and asks before it rolls anything back.",
  primaryAction = (
    <a
      href="#start"
      className={cn(buttonVariants({ variant: "solid", size: "lg" }), "pointer-coarse:h-11")}
    >
      Connect your stack
    </a>
  ),
  secondaryAction = (
    <a
      href="#how"
      className="chatcn-focus rounded-chatcn-xs chatcn-text-14 text-chatcn-fg-muted hover:text-chatcn-fg underline decoration-[var(--chatcn-border-strong)] underline-offset-4 transition-colors duration-150"
    >
      Read a real postmortem
    </a>
  ),
  note = "Works with PagerDuty, Datadog, Sentry, GitHub and Kubernetes. Read-only until you approve.",
  run,
  demo,
  className,
  ...props
}: AiProductHeroProps) {
  return (
    <section
      data-slot="ai-product-hero"
      className={cn("bg-chatcn-bg text-chatcn-fg w-full", className)}
      {...props}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-12 px-5 pt-16 pb-20 md:px-8 lg:gap-16 lg:pt-24 lg:pb-28">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
          <h1 className="chatcn-text-40 sm:chatcn-text-56 font-semibold text-balance">{title}</h1>
          <div className="flex flex-col gap-6 lg:pb-1.5">
            <p className="chatcn-text-16 sm:chatcn-text-18 text-chatcn-fg-muted max-w-[40ch] text-pretty">
              {description}
            </p>
            {primaryAction || secondaryAction ? (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                {primaryAction}
                {secondaryAction}
              </div>
            ) : null}
            {note ? (
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{note}</p>
            ) : null}
          </div>
        </div>
        {demo ?? <AiProductHeroDemo run={run} />}
      </div>
    </section>
  )
}

export type {
  AiProductHeroDemoProps,
  AiProductHeroMetric,
  AiProductHeroProps,
  AiProductHeroRun,
  AiProductHeroStep,
}
export { AiProductHero, AiProductHeroDemo, incidentRun }
