"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/chatcn/dialog"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { ToolCall, ToolCallCode, ToolCallSection } from "@/components/ui/chatcn/tool-call"
import {
  asRecord,
  isToolRunning,
  pickNumber,
  pickString,
  plural,
  type ToolBaseProps,
  ToolDetail,
  type ToolRendererMap,
  type ToolRendererProps,
  toolBasePropsFromPart,
} from "@/components/ui/chatcn/tool-fallback"
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  CameraIcon,
  CircleXIcon,
  ComputerUseIcon,
  GlobeIcon,
  HourglassIcon,
  KeyboardIcon,
  LockIcon,
  Maximize2Icon,
  MousePointer2Icon,
  RotateCcwIcon,
  TypeIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type BrowserActionKind =
  | "navigate"
  | "back"
  | "click"
  | "hover"
  | "type"
  | "select"
  | "key"
  | "scroll"
  | "wait"
  | "screenshot"

type BrowserStepStatus = "pending" | "running" | "done" | "error"

/** One browser action. Only `kind` is required; the label is written from the rest. */
interface BrowserStep {
  kind: BrowserActionKind
  /** What the action works on, as a person would say it: "Sign in", "Email", "#invoices". */
  target?: string
  /** `navigate`: the address. */
  url?: string
  /** `type`: the text. `select`: the option. */
  text?: string
  /** `type`: hide the text (passwords, tokens). Shown as dots. */
  secret?: boolean
  /** `key`: the key or chord, `Enter` or `Meta+K`. */
  key?: string
  /** `scroll`: the direction. Defaults to down. */
  direction?: "up" | "down"
  /** Where on the page it happened, 0 to 1 from the top left. Moves the cursor marker. */
  x?: number
  y?: number
  /** Defaults from the tool state: earlier steps done, the last one running. */
  status?: BrowserStepStatus
  /** Replace the generated label. */
  label?: React.ReactNode
}

interface ToolBrowserProps extends ToolBaseProps {
  steps?: BrowserStep[]
  /** The page the browser is on. Defaults to the last `navigate` step. */
  url?: string
  /** Title of that page, shown in the screenshot frame. */
  pageTitle?: string
  /**
   * The latest screenshot: an image URL (or data URL), or any element sized to fill its box,
   * such as an `<img>` or a live `<canvas>`.
   */
  screenshot?: string | React.ReactNode
  /** Alt text for a string screenshot. Defaults to "Screenshot of <url>". */
  screenshotAlt?: string
  /** Cursor marker position, 0 to 1. Defaults to the current step's `x` and `y`. */
  cursor?: { x: number; y: number }
  /** Width over height of the screenshot. Defaults to 16 / 10. */
  aspectRatio?: number
  /** Show the page loading bar. Defaults to true while a `navigate` step runs. */
  loading?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

/** `https://app.palletapp.dev/settings?tab=billing` to `palletapp.dev/settings`. */
function shortUrl(url: string) {
  try {
    const u = new URL(url.includes("://") ? url : `https://${url}`)
    return `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}`
  } catch {
    return url
  }
}

function isSecure(url: string) {
  return !/^http:\/\//i.test(url)
}

const ICONS: Record<BrowserActionKind, React.ReactNode> = {
  navigate: <GlobeIcon />,
  back: <ArrowLeftIcon />,
  click: <MousePointer2Icon />,
  hover: <MousePointer2Icon />,
  type: <TypeIcon />,
  select: <MousePointer2Icon />,
  key: <KeyboardIcon />,
  scroll: <ArrowDownIcon />,
  wait: <HourglassIcon />,
  screenshot: <CameraIcon />,
}

/** Verb in the present for the running step, past once done: "Clicking" then "Click". */
const VERBS: Record<BrowserActionKind, [string, string]> = {
  navigate: ["Opening", "Open"],
  back: ["Going back", "Go back"],
  click: ["Clicking", "Click"],
  hover: ["Hovering", "Hover"],
  type: ["Typing", "Type"],
  select: ["Selecting", "Select"],
  key: ["Pressing", "Press"],
  scroll: ["Scrolling", "Scroll"],
  wait: ["Waiting", "Wait"],
  screenshot: ["Capturing", "Capture"],
}

/** The quiet part after the verb: the address, the target or the text typed. */
function stepDetail(step: BrowserStep): React.ReactNode {
  switch (step.kind) {
    case "navigate":
      return step.url ? shortUrl(step.url) : step.target
    case "type": {
      const text = step.text ?? ""
      const shown = step.secret ? "•".repeat(Math.min(12, Math.max(8, text.length))) : text
      return (
        <>
          {shown ? <span className="text-chatcn-fg">“{shown}”</span> : null}
          {step.target ? <span> into {step.target}</span> : null}
        </>
      )
    }
    case "select":
      return (
        <>
          {step.text ? <span className="text-chatcn-fg">{step.text}</span> : null}
          {step.target ? <span> in {step.target}</span> : null}
        </>
      )
    case "key":
      return step.key ? (
        <span className="inline-flex gap-0.5">
          {step.key.split("+").map((k) => (
            <Kbd key={k} className="h-4.5 min-w-4.5">
              {k}
            </Kbd>
          ))}
        </span>
      ) : undefined
    case "scroll":
      return `${step.direction === "up" ? "up" : "down"}${step.target ? ` to ${step.target}` : ""}`
    case "wait":
      return step.target ?? "for the page"
    case "screenshot":
      return step.target ?? "the page"
    default:
      return step.target
  }
}

/** Resolves every step's status from the tool lifecycle when the steps do not carry one. */
function resolveStatuses(
  steps: BrowserStep[],
  state: ToolBrowserProps["state"],
  running: boolean,
): BrowserStepStatus[] {
  const last = steps.length - 1
  return steps.map((step, i) => {
    if (step.status) return step.status
    if (state === "output-available") return "done"
    if (state === "output-error") return i === last ? "error" : "done"
    // The plan is still streaming in: nothing has run yet.
    if (state === "input-streaming") return "pending"
    if (running) return i === last ? "running" : "done"
    // Waiting on approval, denied or cancelled: nothing ran.
    return "pending"
  })
}

/** The step the browser is on: the running one, else the last one that finished. */
function currentIndex(statuses: BrowserStepStatus[]) {
  const running = statuses.indexOf("running")
  if (running !== -1) return running
  for (let i = statuses.length - 1; i >= 0; i--) {
    if (statuses[i] === "done" || statuses[i] === "error") return i
  }
  return -1
}

function hasPoint(step: BrowserStep | undefined): step is BrowserStep & { x: number; y: number } {
  return typeof step?.x === "number" && typeof step?.y === "number"
}

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

/* -------------------------------------------------------------------------------------------------
 * Steps
 * -----------------------------------------------------------------------------------------------*/

function BrowserStepRow({ step, status }: { step: BrowserStep; status: BrowserStepStatus }) {
  const running = status === "running"
  const [present, past] = VERBS[step.kind] ?? ["Running", step.kind]
  const icon =
    step.kind === "scroll" && step.direction === "up" ? <ArrowUpIcon /> : ICONS[step.kind]
  const detail = stepDetail(step)

  return (
    <li
      data-slot="tool-browser-step"
      data-step-status={status}
      className={cn(
        "flex h-7 min-w-0 items-center gap-2.5 pointer-coarse:h-8",
        "ease-chatcn-out transition-colors duration-150",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-4 shrink-0 place-items-center [&_svg]:size-3.5",
          status === "error"
            ? "text-chatcn-red"
            : running
              ? "text-chatcn-fg"
              : "text-chatcn-fg-subtle",
        )}
      >
        {status === "error" ? <CircleXIcon /> : icon}
      </span>
      <span className="chatcn-text-13 flex min-w-0 items-baseline gap-1.5">
        {step.label ? (
          <span
            className={cn(
              "min-w-0 truncate",
              status === "pending" ? "text-chatcn-fg-muted" : "text-chatcn-fg",
            )}
          >
            {step.label}
          </span>
        ) : (
          <>
            {running ? (
              <ShimmerText className="shrink-0">{present}</ShimmerText>
            ) : (
              // Steps still to come step back by gray, not opacity, so their text stays readable.
              <span
                className={cn(
                  "shrink-0 font-medium",
                  status === "pending" ? "text-chatcn-fg-muted" : "text-chatcn-fg",
                )}
              >
                {past}
              </span>
            )}
            {detail !== undefined && detail !== "" ? (
              <span
                className={cn(
                  "min-w-0 truncate",
                  status === "pending" ? "text-chatcn-fg-subtle" : "text-chatcn-fg-muted",
                  step.kind === "navigate" && "chatcn-text-12 font-mono",
                )}
              >
                {detail}
              </span>
            ) : null}
          </>
        )}
      </span>
      <span className="sr-only">
        {status === "running"
          ? "In progress"
          : status === "error"
            ? "Failed"
            : status === "pending"
              ? "Not run"
              : "Done"}
      </span>
      {running ? <Spinner className="text-chatcn-fg-subtle ms-0.5 size-3" /> : null}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Screen
 * -----------------------------------------------------------------------------------------------*/

/** Cursor marker with a click ring. Moves with transform only, 450 ms in-out, like ComputerView. */
function BrowserCursor({
  point,
  clickKey,
}: {
  point: { x: number; y: number }
  /** Changes on every click, which plays the ring once. */
  clickKey?: string
}) {
  const ring = React.useRef<HTMLSpanElement>(null)
  React.useEffect(() => {
    const el = ring.current
    if (!clickKey || !el || typeof el.animate !== "function" || reducedMotion()) return
    // Plays as the cursor arrives, so the ring marks the moment of the click.
    const animation = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0.6 },
        { transform: "translate(-50%, -50%) scale(1.6)", opacity: 0 },
      ],
      { duration: 520, delay: 360, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "both" },
    )
    return () => animation.cancel()
  }, [clickKey])

  return (
    <div
      aria-hidden="true"
      data-slot="tool-browser-cursor"
      // Screenshots are pictures, never mirrored in RTL, so the marker uses physical coordinates.
      className="ease-chatcn-in-out pointer-events-none absolute top-0 left-0 z-10 transition-transform duration-450 motion-reduce:transition-none"
      style={{ transform: `translate(calc(${point.x} * 100cqw), calc(${point.y} * 100cqh))` }}
    >
      <span
        ref={ring}
        className="border-chatcn-fg absolute top-0 left-0 size-7 rounded-full border-2 opacity-0"
      />
      <MousePointer2Icon
        strokeWidth={1.5}
        className="fill-chatcn-fg text-chatcn-bg absolute -top-[2px] -left-[2px] size-4 drop-shadow-[0_1px_1px_var(--chatcn-alpha-500)]"
      />
    </div>
  )
}

interface BrowserScreenProps {
  url?: string
  pageTitle?: string
  screenshot?: React.ReactNode
  screenshotAlt?: string
  point?: { x: number; y: number }
  clickKey?: string
  loading: boolean
  /** Still waiting for the first picture. */
  waiting: boolean
  aspectRatio: number
  size?: "thumbnail" | "full"
}

/** The browser frame: address bar, loading bar, the screenshot and the cursor marker. */
function BrowserScreen({
  url,
  pageTitle,
  screenshot,
  screenshotAlt,
  point,
  clickKey,
  loading,
  waiting,
  aspectRatio,
  size = "thumbnail",
}: BrowserScreenProps) {
  const full = size === "full"
  return (
    <div data-slot="tool-browser-screen" className="flex min-w-0 flex-col">
      <div
        className={cn(
          "border-chatcn-border bg-chatcn-bg-subtle text-chatcn-fg-subtle relative flex shrink-0 items-center gap-1.5 border-b",
          full ? "chatcn-text-13 h-9 px-3" : "chatcn-text-12 h-6 px-2",
        )}
      >
        {url ? (
          isSecure(url) ? (
            <LockIcon aria-hidden="true" className={full ? "size-3.5" : "size-3"} />
          ) : (
            <GlobeIcon aria-hidden="true" className={full ? "size-3.5" : "size-3"} />
          )
        ) : null}
        <span className="min-w-0 truncate font-mono" dir="ltr">
          {url ? shortUrl(url) : "about:blank"}
        </span>
        {full && pageTitle ? (
          <span className="text-chatcn-fg-subtle ms-auto min-w-0 truncate ps-3">{pageTitle}</span>
        ) : null}
        {loading ? (
          <span
            aria-hidden="true"
            className="absolute inset-x-0 -bottom-px h-px overflow-hidden"
            data-slot="tool-browser-loading"
          >
            <span className="bg-chatcn-accent block h-full w-2/5 animate-[chatcn-indeterminate_1.4s_var(--chatcn-ease-in-out)_infinite] motion-reduce:animate-none motion-reduce:opacity-50" />
          </span>
        ) : null}
      </div>
      <div
        className="bg-chatcn-bg [container-type:size] relative w-full overflow-hidden"
        style={{ aspectRatio }}
      >
        {screenshot ?? (
          <div className="bg-chatcn-bg-subtle text-chatcn-fg-subtle absolute inset-0 grid place-items-center">
            {waiting ? (
              <span className="chatcn-text-12 flex items-center gap-1.5">
                <Spinner className="size-3" />
                Opening the browser
              </span>
            ) : (
              <span className="chatcn-text-12">No screenshot</span>
            )}
          </div>
        )}
        {screenshot && screenshotAlt ? <span className="sr-only">{screenshotAlt}</span> : null}
        {screenshot && point ? <BrowserCursor point={point} clickKey={clickKey} /> : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ToolBrowser
 * -----------------------------------------------------------------------------------------------*/

/**
 * A browser session from an agent: "Browsing palletapp.dev/settings" in the header, the steps it took
 * (open, click, type, scroll) with the running one live, and a screenshot thumbnail with the
 * cursor where it last acted. Select the thumbnail to see the screenshot full size.
 */
function ToolBrowser({
  name = "browser",
  steps = [],
  url: urlProp,
  pageTitle,
  screenshot: screenshotProp,
  screenshotAlt,
  cursor,
  aspectRatio = 16 / 10,
  loading: loadingProp,
  ...props
}: ToolBrowserProps) {
  const { state, decision, errorText, onRetry } = props
  const running = isToolRunning(state, decision)
  const statuses = resolveStatuses(steps, state, running)
  const current = currentIndex(statuses)
  const step = steps[current]
  const [zoomed, setZoomed] = React.useState(false)

  const lastNavigate = [...steps].reverse().find((s) => s.kind === "navigate" && s.url)
  const url = urlProp ?? lastNavigate?.url
  // The cursor rests at the last point the agent acted on, so it does not jump between steps.
  const pointStep = cursor
    ? undefined
    : [...steps.slice(0, current + 1)].reverse().find((s) => hasPoint(s))
  const point = cursor ?? (hasPoint(pointStep) ? { x: pointStep.x, y: pointStep.y } : undefined)
  const clickIndex = step?.kind === "click" && hasPoint(step) ? current : -1
  const clickKey = clickIndex >= 0 ? `${clickIndex}-${step?.target ?? ""}` : undefined
  const loading =
    loadingProp ?? (running && step?.kind === "navigate" && statuses[current] === "running")

  const screenshot =
    typeof screenshotProp === "string" ? (
      <img
        src={screenshotProp}
        alt={screenshotAlt ?? (url ? `Screenshot of ${shortUrl(url)}` : "Screenshot")}
        className="absolute inset-0 size-full object-cover object-top"
        draggable={false}
      />
    ) : (
      screenshotProp
    )
  const alt =
    typeof screenshotProp === "string"
      ? undefined
      : (screenshotAlt ?? (url ? `Screenshot of ${shortUrl(url)}` : undefined))

  const hasScreen = screenshot !== undefined && screenshot !== null
  const showScreen = hasScreen || (running && state !== "input-streaming" && steps.length > 0)
  const done = state === "output-available"
  const screenProps: BrowserScreenProps = {
    url,
    pageTitle,
    screenshot,
    screenshotAlt: alt,
    point,
    clickKey,
    loading,
    waiting: running,
    aspectRatio,
  }

  const body =
    steps.length > 0 || hasScreen ? (
      <div data-slot="tool-browser" className="@container/tool-browser flex min-w-0 flex-col gap-3">
        <div
          className={cn(
            "grid min-w-0 gap-3",
            showScreen && "@lg/tool-browser:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]",
          )}
        >
          {steps.length > 0 ? (
            <ol
              aria-label="Browser steps"
              className="order-2 flex min-w-0 flex-col @lg/tool-browser:order-1"
            >
              {steps.map((s, i) => (
                <BrowserStepRow
                  // Steps are append only, so the index is a stable key.
                  key={i}
                  step={s}
                  status={statuses[i] ?? "pending"}
                />
              ))}
            </ol>
          ) : null}
          {showScreen ? (
            // The screen is a picture of a page, so it sits beside the button, not inside it:
            // the button's name stays "Open screenshot of ..." and nothing on the page becomes
            // part of it.
            <div className="relative order-1 w-full max-w-sm min-w-0 @lg/tool-browser:order-2 @lg/tool-browser:max-w-none @lg/tool-browser:self-start">
              <div className="rounded-chatcn-md shadow-chatcn-border bg-chatcn-bg overflow-hidden">
                <BrowserScreen {...screenProps} />
              </div>
              <button
                type="button"
                onClick={() => setZoomed(true)}
                disabled={!hasScreen}
                aria-label={url ? `Open screenshot of ${shortUrl(url)}` : "Open screenshot"}
                className={cn(
                  "group/screen chatcn-focus rounded-chatcn-md absolute inset-0 z-20 block",
                  hasScreen && "cursor-zoom-in",
                )}
              >
                {hasScreen ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "bg-chatcn-surface text-chatcn-fg-muted shadow-chatcn-sm rounded-chatcn-sm absolute end-1.5 bottom-1.5 grid size-6 place-items-center [&_svg]:size-3.5",
                      "ease-chatcn-out opacity-0 transition-opacity duration-150 group-hover/screen:opacity-100 group-focus-visible/screen:opacity-100 pointer-coarse:opacity-100",
                    )}
                  >
                    <Maximize2Icon />
                  </span>
                ) : null}
              </button>
            </div>
          ) : null}
        </div>

        {state === "output-error" ? (
          <ToolCallSection
            label="Error"
            action={
              onRetry ? (
                <Button size="xs" onClick={onRetry}>
                  <RotateCcwIcon />
                  Retry
                </Button>
              ) : null
            }
          >
            <ToolCallCode className="text-chatcn-fg">
              {errorText ?? "The browser stopped without a message."}
            </ToolCallCode>
          </ToolCallSection>
        ) : null}

        {decision ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle">
            {decision.approved
              ? decision.scope === "always"
                ? "Always allowed for the browser"
                : "Allowed once"
              : decision.reason
                ? `Denied: ${decision.reason}`
                : "Denied"}
          </p>
        ) : null}

        {hasScreen ? (
          <Dialog open={zoomed} onOpenChange={setZoomed}>
            <DialogContent size="xl" className="overflow-hidden p-0" showClose={false}>
              <DialogTitle className="sr-only">
                {url ? `Screenshot of ${shortUrl(url)}` : "Screenshot"}
              </DialogTitle>
              <BrowserScreen {...screenProps} size="full" />
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    ) : undefined

  const doneCount = statuses.filter((s) => s === "done").length
  const meta =
    steps.length > 1
      ? running && state !== "input-streaming"
        ? `${Math.min(doneCount + 1, steps.length)} of ${steps.length}`
        : plural(steps.length, "step")
      : undefined

  return (
    <ToolCall
      name={name}
      icon={<ComputerUseIcon />}
      title={running ? "Browsing" : done ? "Browsed" : "Browse"}
      detail={<ToolDetail meta={meta}>{url ? shortUrl(url) : undefined}</ToolDetail>}
      approvalTarget="the browser"
      defaultOpen={props.defaultOpen ?? (running || state === "output-error")}
      {...props}
    >
      {body}
    </ToolCall>
  )
}

/* -------------------------------------------------------------------------------------------------
 * From a message part
 * -----------------------------------------------------------------------------------------------*/

const KINDS = new Set<BrowserActionKind>([
  "navigate",
  "back",
  "click",
  "hover",
  "type",
  "select",
  "key",
  "scroll",
  "wait",
  "screenshot",
])

/** Maps common action names (Playwright, browser-use, Stagehand) onto the step kinds. */
const ALIASES: Record<string, BrowserActionKind> = {
  goto: "navigate",
  open: "navigate",
  open_url: "navigate",
  go_to_url: "navigate",
  visit: "navigate",
  go_back: "back",
  navigate_back: "back",
  left_click: "click",
  click_element: "click",
  tap: "click",
  fill: "type",
  input_text: "type",
  type_text: "type",
  select_option: "select",
  press: "key",
  press_key: "key",
  send_keys: "key",
  scroll_down: "scroll",
  scroll_up: "scroll",
  wait_for: "wait",
  take_screenshot: "screenshot",
}

function toKind(value: unknown): BrowserActionKind | undefined {
  if (typeof value !== "string") return undefined
  const v = value.toLowerCase().replace(/^browser_/, "")
  if (KINDS.has(v as BrowserActionKind)) return v as BrowserActionKind
  return ALIASES[v]
}

/** Reads a step from loose JSON: `{ action: "click", element: "Sign in", x, y }`. */
function toStep(value: unknown, fallbackKind?: BrowserActionKind): BrowserStep | undefined {
  const r = asRecord(value)
  const rawKind = r.kind ?? r.action ?? r.type
  const kind = toKind(rawKind) ?? fallbackKind
  if (!kind) return undefined
  const coordinate = Array.isArray(r.coordinate) ? r.coordinate : undefined
  const x = pickNumber(r, "x") ?? (typeof coordinate?.[0] === "number" ? coordinate[0] : undefined)
  const y = pickNumber(r, "y") ?? (typeof coordinate?.[1] === "number" ? coordinate[1] : undefined)
  const status = pickString(r, "status")
  const direction = pickString(r, "direction")
  return {
    kind,
    target: pickString(r, "target", "element", "selector", "label", "description"),
    url: pickString(r, "url", "href"),
    text: pickString(r, "text", "value", "option"),
    secret: r.secret === true || r.sensitive === true,
    key: pickString(r, "key", "keys"),
    direction:
      direction === "up" || rawKind === "scroll_up"
        ? "up"
        : direction === "down"
          ? "down"
          : undefined,
    // Only fractions place the cursor; pixel coordinates need the screen size, which parts lack.
    x: x !== undefined && x >= 0 && x <= 1 ? x : undefined,
    y: y !== undefined && y >= 0 && y <= 1 ? y : undefined,
    status:
      status === "pending" || status === "running" || status === "done" || status === "error"
        ? status
        : undefined,
  }
}

function toSteps(value: unknown, fallbackKind?: BrowserActionKind): BrowserStep[] {
  const record = asRecord(value)
  const list = Array.isArray(value)
    ? value
    : Array.isArray(record.steps)
      ? record.steps
      : Array.isArray(record.actions)
        ? record.actions
        : undefined
  if (list) return list.map((s) => toStep(s)).filter((s): s is BrowserStep => s !== undefined)
  const single = toStep(value, fallbackKind)
  return single ? [single] : []
}

/**
 * Reads a browser tool part. Input: a list of `steps` (or `actions`), or one action such as
 * `{ action: "click", element: "Sign in" }`. Output: `url`, `title`, `screenshot` (a URL or a
 * data URL), `cursor`, and `steps` with live statuses. Stream progress as a `preliminary` output.
 */
function ToolBrowserPart(props: ToolRendererProps) {
  const { part } = props
  const toolKind = toKind(part.type.replace(/^tool-/, "")) ?? toKind(part.toolName)
  const output = asRecord(part.output)
  const outputSteps = toSteps(output.steps ?? output.actions)
  const steps = outputSteps.length ? outputSteps : toSteps(part.input, toolKind)
  const cursor = asRecord(output.cursor)
  const cx = pickNumber(cursor, "x")
  const cy = pickNumber(cursor, "y")
  return (
    <ToolBrowser
      {...toolBasePropsFromPart(props)}
      steps={steps}
      url={pickString(output, "url") ?? pickString(part.input, "url")}
      pageTitle={pickString(output, "title", "pageTitle")}
      screenshot={pickString(output, "screenshot", "screenshotUrl", "image")}
      cursor={cx !== undefined && cy !== undefined ? { x: cx, y: cy } : undefined}
    />
  )
}

/** Tool names this renderer handles. Spread into your renderer map. */
const toolBrowserRenderers: ToolRendererMap = {
  browser: ToolBrowserPart,
  browser_action: ToolBrowserPart,
  browser_use: ToolBrowserPart,
  use_browser: ToolBrowserPart,
  browser_navigate: ToolBrowserPart,
  browser_click: ToolBrowserPart,
  browser_type: ToolBrowserPart,
  browser_scroll: ToolBrowserPart,
  browser_press_key: ToolBrowserPart,
  browser_take_screenshot: ToolBrowserPart,
}

export type { BrowserActionKind, BrowserStep, BrowserStepStatus, ToolBrowserProps }
export { ToolBrowser, ToolBrowserPart, toolBrowserRenderers }
