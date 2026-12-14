"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { AnsiOutput } from "@/components/ui/chatcn/ansi-output"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { formatChatcnDuration, useChatcnElapsed } from "@/hooks/use-chatcn-elapsed"
import {
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleMinusIcon,
  CircleStopIcon,
  CircleXIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GlobeIcon,
  RotateCcwIcon,
  Undo2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type DeployStatusState = "queued" | "building" | "ready" | "failed" | "canceled"

type DeployStepState = "queued" | "running" | "done" | "failed" | "canceled" | "skipped"

interface DeployStep {
  id: string
  /** "Install dependencies", "Build", "Run tests", "Deploy". */
  name: string
  status: DeployStepState
  /** Final run time in ms, shown once the step ends. */
  durationMs?: number
  /** Epoch ms when the step started. Drives its live elapsed counter. */
  startedAt?: number
  /** Raw log, ANSI escape codes included. The running step tails it live. */
  log?: string
}

interface DeployPrevious {
  /** Commit sha of the deploy to go back to. Shown as seven characters. */
  commit: string
  /** Optional label, for example "Yesterday 17:42". */
  label?: string
}

type DeployEnvironment = "preview" | "production"

interface DeployStatusProps extends Omit<React.ComponentProps<"div">, "title"> {
  status: DeployStatusState
  /** Preview or production. Production deploys offer a rollback once ready. */
  environment?: DeployEnvironment
  /** Commit sha. Shown as seven characters, copied in full. */
  commit?: string
  /** Subject line of the commit, shown after the sha. */
  commitMessage?: string
  branch?: string
  steps?: DeployStep[]
  /** Deployment URL. Shown with copy and open once the deploy is ready. */
  url?: string
  /** Epoch ms when the deploy started. Drives the total elapsed counter. */
  startedAt?: number
  /** Total run time in ms. Defaults to the sum of the step durations. */
  durationMs?: number
  /** What went wrong and how to fix it. Shown when `status` is `failed`. */
  errorText?: React.ReactNode
  /** The deploy a rollback returns to. Rollback shows for ready production deploys and failures. */
  previousDeploy?: DeployPrevious
  /** Shows Cancel deploy while queued or building. */
  onCancel?: () => void
  /** Shows Redeploy after a failure or cancel. */
  onRetry?: () => void
  /** Called after the user confirms the rollback in place. */
  onRollback?: (previous: DeployPrevious) => void
  /** The rollback is running: the button shows a spinner. */
  rollingBack?: boolean
  /** Replaces the header label, for example "Promoting to production". */
  title?: React.ReactNode
  /** Height cap of the live log tail. Number means px. Default 168. */
  logMaxHeight?: number | string
  /** `card` draws its own surface; `plain` sits inside one you already have. */
  variant?: "card" | "plain"
  /** Extra controls at the start of the footer. */
  actions?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const ENV_NAME: Record<DeployEnvironment, string> = { preview: "Preview", production: "Production" }

/** `https://host/path/` reads as `host/path`: the protocol is noise in a status line. */
function displayUrl(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "")
}

function currentStep(steps: DeployStep[] | undefined) {
  return steps?.find((s) => s.status === "running")
}

function failedStep(steps: DeployStep[] | undefined) {
  return steps?.find((s) => s.status === "failed")
}

function summedDuration(steps: DeployStep[] | undefined) {
  if (!steps?.length) return undefined
  let total = 0
  let any = false
  for (const step of steps) {
    if (step.durationMs !== undefined) {
      total += step.durationMs
      any = true
    }
  }
  return any ? total : undefined
}

function headerLabel(status: DeployStatusState, env: DeployEnvironment, steps?: DeployStep[]) {
  const name = ENV_NAME[env]
  switch (status) {
    case "queued":
      return `${name} deploy queued`
    case "building":
      return `Building ${name.toLowerCase()}`
    case "ready":
      return env === "production" ? "Deployed to production" : "Preview ready"
    case "failed": {
      const step = failedStep(steps)
      return step ? `${step.name} failed` : "Deploy failed"
    }
    case "canceled":
      return "Deploy canceled"
  }
}

/* -------------------------------------------------------------------------------------------------
 * Glyphs: one vocabulary for the deploy and its steps. The hue backs up the shape and the label.
 * -----------------------------------------------------------------------------------------------*/

type GlyphKind = "queued" | "running" | "done" | "failed" | "canceled" | "skipped"

const GLYPH_TONE: Record<GlyphKind, string> = {
  queued: "text-chatcn-fg-subtle",
  running: "text-chatcn-blue",
  done: "text-chatcn-green",
  failed: "text-chatcn-red",
  canceled: "text-chatcn-fg-subtle",
  skipped: "text-chatcn-fg-faint",
}

function glyphFor(kind: GlyphKind) {
  switch (kind) {
    case "queued":
      return <CircleDashedIcon />
    case "running":
      return <Spinner className="size-4" />
    case "done":
      return <CircleCheckIcon />
    case "failed":
      return <CircleXIcon />
    case "canceled":
      return <CircleStopIcon />
    case "skipped":
      return <CircleMinusIcon />
  }
}

const KIND_OF: Record<DeployStatusState, GlyphKind> = {
  queued: "queued",
  building: "running",
  ready: "done",
  failed: "failed",
  canceled: "canceled",
}

/** Status glyph. Swaps with the kit's blur crossfade so queued to ready reads as one object. */
function DeployGlyph({ kind, className }: { kind: GlyphKind; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="deploy-status-glyph"
      className={cn(
        "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
        GLYPH_TONE[kind],
        className,
      )}
    >
      <span
        key={kind}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyphFor(kind)}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Step row
 * -----------------------------------------------------------------------------------------------*/

const STEP_WORD: Record<DeployStepState, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  failed: "Failed",
  canceled: "Canceled",
  skipped: "Skipped",
}

function StepTime({ step }: { step: DeployStep }) {
  const running = step.status === "running"
  const { ms } = useChatcnElapsed({
    running,
    startedAt: step.startedAt,
    durationMs: step.durationMs,
  })
  let text: string
  if (running)
    text = ms !== undefined && ms >= 1000 ? formatChatcnDuration(ms, { precise: false }) : "Running"
  else if ((step.status === "done" || step.status === "failed") && ms !== undefined)
    text = formatChatcnDuration(ms)
  else text = step.status === "queued" ? "" : STEP_WORD[step.status]
  return (
    <span
      dir="ltr"
      className={cn(
        "chatcn-text-12 shrink-0 tabular-nums",
        step.status === "failed" ? "text-chatcn-red" : "text-chatcn-fg-subtle",
      )}
    >
      {text}
      {/* The state in words when the time stands in for it, so the row's name is what it shows
          plus the state: "Build 32 s, failed". */}
      {text === STEP_WORD[step.status] ? null : (
        <span className="sr-only">{`, ${STEP_WORD[step.status].toLowerCase()}`}</span>
      )}
    </span>
  )
}

function DeployStepRow({
  step,
  logMaxHeight,
}: {
  step: DeployStep
  logMaxHeight: number | string
}) {
  const running = step.status === "running"
  const hasLog = running || (step.log !== undefined && step.log.length > 0)
  // The running step tails its log and a failed step opens on its own. A toggle by the user
  // holds until the step changes state, then the step decides again.
  const [userOpen, setUserOpen] = React.useState<boolean>()
  const [seen, setSeen] = React.useState(step.status)
  if (seen !== step.status) {
    setSeen(step.status)
    setUserOpen(undefined)
  }
  const open = hasLog && (userOpen ?? (running || step.status === "failed"))
  const quiet = step.status === "queued" || step.status === "skipped" || step.status === "canceled"

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={(next) => setUserOpen(next)}
      render={<li />}
      data-slot="deploy-status-step"
      data-step-state={step.status}
      className="group/step flex flex-col"
    >
      <Collapsible.Trigger
        disabled={!hasLog}
        className={cn(
          "rounded-chatcn-md flex h-8 w-full min-w-0 items-center gap-2.5 px-2 text-start outline-none select-none pointer-coarse:h-11",
          "ease-chatcn-standard transition-colors duration-150",
          "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
          hasLog ? "hover:bg-chatcn-fill-hover cursor-default" : "cursor-default",
        )}
      >
        <DeployGlyph kind={step.status} />
        <span
          className={cn(
            "chatcn-text-13 min-w-0 flex-1 truncate",
            quiet ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
            running && "font-medium",
          )}
        >
          {step.name}
        </span>
        <StepTime step={step} />
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            "text-chatcn-fg-subtle ease-chatcn-out size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
            "group-data-[open]/step:rotate-180",
            !hasLog && "invisible",
          )}
        />
      </Collapsible.Trigger>
      <Collapsible.Panel
        className={cn(
          "h-(--collapsible-panel-height) overflow-hidden",
          "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
          "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
        )}
      >
        <div className="ps-8 pe-2 pt-0.5 pb-2">
          <AnsiOutput
            text={step.log ?? ""}
            streaming={running}
            hideHeader
            maxHeight={logMaxHeight}
            // The live tail reserves its full height, so lines arriving never push the card.
            style={running ? { minHeight: logMaxHeight } : undefined}
            aria-label={`${step.name} log`}
            // Inside the card the log is a well, not a second card: fill only, no ring.
            className="rounded-chatcn-md shadow-none"
          />
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Rollback: a confirming second step in place of a dialog
 * -----------------------------------------------------------------------------------------------*/

function RollbackControl({
  previous,
  onRollback,
  rollingBack,
  environment,
  onConfirmingChange,
}: {
  previous: DeployPrevious
  onRollback: (previous: DeployPrevious) => void
  rollingBack?: boolean
  environment: DeployEnvironment
  onConfirmingChange: (confirming: boolean) => void
}) {
  const [confirming, setConfirming] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  const short = previous.commit.slice(0, 7)
  const focusAfter = React.useRef<"cancel" | "trigger" | null>(null)

  const set = (next: boolean, focus: "cancel" | "trigger" | null) => {
    focusAfter.current = focus
    setConfirming(next)
    onConfirmingChange(next)
  }

  React.useEffect(() => {
    if (focusAfter.current === "cancel") cancelRef.current?.focus({ preventScroll: true })
    else if (focusAfter.current === "trigger") triggerRef.current?.focus({ preventScroll: true })
    focusAfter.current = null
  }, [confirming])

  if (rollingBack) {
    return (
      // A status, not a dead button: it stays readable while the rollback runs.
      <span
        role="status"
        className="chatcn-text-13 text-chatcn-fg-muted inline-flex h-8 items-center gap-2 px-2.5 font-medium tabular-nums pointer-coarse:h-11"
      >
        <Spinner className="text-chatcn-fg" />
        Rolling back to <span className="font-mono">{short}</span>
      </span>
    )
  }

  if (!confirming) {
    return (
      <Button
        ref={triggerRef}
        size="sm"
        className="pointer-coarse:h-11"
        onClick={() => set(true, "cancel")}
      >
        <Undo2Icon />
        Roll back to <span className="font-mono tabular-nums">{short}</span>
      </Button>
    )
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to a toolbar row
    <div
      role="group"
      aria-label="Confirm rollback"
      data-slot="deploy-status-rollback-confirm"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          set(false, "trigger")
        }
      }}
      className="flex min-w-0 flex-1 items-center gap-1.5"
    >
      <span className="chatcn-text-13 text-chatcn-fg-muted min-w-0 flex-1 truncate ps-1.5">
        {ENV_NAME[environment]} will serve <span className="text-chatcn-fg font-mono">{short}</span>
        {previous.label ? ` from ${previous.label}` : null} again.
      </span>
      <Button
        ref={cancelRef}
        size="sm"
        className="pointer-coarse:h-11"
        onClick={() => set(false, "trigger")}
      >
        Cancel
      </Button>
      <Button
        size="sm"
        variant="solid"
        className="pointer-coarse:h-11"
        onClick={() => {
          set(false, null)
          onRollback(previous)
        }}
      >
        Confirm rollback
      </Button>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * DeployStatus
 * -----------------------------------------------------------------------------------------------*/

/**
 * A deployment the agent started: the overall status and time, each step with its duration, a
 * live log tail for the running step, the URL once ready, and Cancel, Redeploy or Roll back.
 */
function DeployStatus({
  status,
  environment = "preview",
  commit,
  commitMessage,
  branch,
  steps,
  url,
  startedAt,
  durationMs,
  errorText,
  previousDeploy,
  onCancel,
  onRetry,
  onRollback,
  rollingBack,
  title,
  logMaxHeight = 168,
  variant = "card",
  actions,
  className,
  ...props
}: DeployStatusProps) {
  const building = status === "building"
  const total = useChatcnElapsed({
    running: building,
    startedAt,
    durationMs: durationMs ?? summedDuration(steps),
  })
  const [confirming, setConfirming] = React.useState(false)
  const label = headerLabel(status, environment, steps)
  const short = commit?.slice(0, 7)

  const totalText =
    status === "queued" || status === "canceled"
      ? null
      : total.ms === undefined
        ? null
        : building
          ? formatChatcnDuration(total.ms, { precise: false })
          : formatChatcnDuration(total.ms)

  const canRollback =
    Boolean(onRollback && previousDeploy) &&
    ((status === "ready" && environment === "production") || status === "failed")
  const canCancel = Boolean(onCancel) && (status === "queued" || building)
  const canRetry = Boolean(onRetry) && (status === "failed" || status === "canceled")
  const hasFooter = canRollback || canCancel || canRetry || Boolean(actions)

  const announcement =
    status === "ready"
      ? `${label}${url ? ` at ${displayUrl(url)}` : ""}`
      : status === "failed" || status === "canceled"
        ? label
        : ""

  return (
    <div
      data-slot="deploy-status"
      data-deploy-status-state={status}
      data-environment={environment}
      data-variant={variant}
      aria-busy={building || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col",
        variant === "card" &&
          "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {/* Header: status, then what is being deployed. */}
      <div className="flex flex-col pb-2">
        <div className="flex h-10 min-w-0 items-center gap-2.5 ps-3.5 pe-3.5 pointer-coarse:h-11">
          <DeployGlyph kind={KIND_OF[status]} />
          <span className="min-w-0 flex-1 truncate font-medium">
            {title ??
              (building ? (
                <ShimmerText>{label}</ShimmerText>
              ) : (
                <span className={status === "failed" ? "text-chatcn-red" : undefined}>{label}</span>
              ))}
          </span>
          {totalText ? (
            <span dir="ltr" className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
              {totalText}
            </span>
          ) : null}
        </div>
        {branch || short || commitMessage ? (
          <div className="chatcn-text-12 text-chatcn-fg-subtle -mt-1.5 flex min-w-0 items-center gap-x-3 ps-[2.625rem] pe-3.5 [&_svg]:size-3.5">
            <span className="shrink-0">{ENV_NAME[environment]}</span>
            {branch ? (
              <span className="flex max-w-[45%] min-w-0 shrink-0 items-center gap-1">
                <GitBranchIcon aria-hidden="true" className="shrink-0" />
                <span className="text-chatcn-fg-muted truncate font-mono">{branch}</span>
              </span>
            ) : null}
            {short ? (
              <span className="flex min-w-0 flex-1 items-center gap-1">
                <GitCommitHorizontalIcon aria-hidden="true" className="shrink-0" />
                <span className="text-chatcn-fg-muted shrink-0 font-mono tabular-nums">
                  {short}
                </span>
                {commitMessage ? <span className="ms-1 truncate">{commitMessage}</span> : null}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {steps && steps.length > 0 ? (
        <ol aria-label="Deploy steps" className="flex flex-col px-1.5 pb-1.5">
          {steps.map((step) => (
            <DeployStepRow key={step.id} step={step} logMaxHeight={logMaxHeight} />
          ))}
        </ol>
      ) : null}

      {status === "ready" && url ? (
        <div
          data-slot="deploy-status-url"
          className="bg-chatcn-inset rounded-chatcn-md mx-3.5 mb-3.5 flex h-9 min-w-0 items-center gap-2 ps-3 pe-1"
        >
          <GlobeIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3.5 shrink-0" />
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            dir="ltr"
            className="chatcn-focus chatcn-text-13 text-chatcn-fg rounded-chatcn-xs min-w-0 flex-1 truncate font-mono underline-offset-2 hover:underline"
          >
            {displayUrl(url)}
          </a>
          <Tooltip content="Copy URL">
            <CopyButton
              size="icon-sm"
              value={url}
              label="Copy URL"
              className="pointer-coarse:size-11"
            />
          </Tooltip>
          <Tooltip content={environment === "production" ? "Open site" : "Open preview"}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              aria-label={environment === "production" ? "Open site" : "Open preview"}
              className={cn(buttonVariants({ size: "icon-sm" }), "pointer-coarse:size-11")}
            >
              <ExternalLinkIcon className="rtl:-scale-x-100" />
            </a>
          </Tooltip>
        </div>
      ) : null}

      {status === "failed" && errorText ? (
        <div
          data-slot="deploy-status-error"
          className={cn(
            "rounded-chatcn-md bg-chatcn-red-bg mx-3.5 mb-3.5 px-3 py-2",
            "chatcn-text-13 text-chatcn-fg text-pretty",
          )}
        >
          {errorText}
        </div>
      ) : null}

      {hasFooter ? (
        <div className="border-chatcn-border flex min-h-10 items-center gap-1.5 border-t px-2 py-1.5">
          {confirming ? null : actions}
          {canRollback && previousDeploy && onRollback ? (
            <RollbackControl
              previous={previousDeploy}
              onRollback={onRollback}
              rollingBack={rollingBack}
              environment={environment}
              onConfirmingChange={setConfirming}
            />
          ) : null}
          {confirming ? null : (
            <>
              <span className="flex-1" />
              {canCancel ? (
                <Button size="sm" className="pointer-coarse:h-11" onClick={onCancel}>
                  <CircleStopIcon />
                  Cancel deploy
                </Button>
              ) : null}
              {canRetry ? (
                <Button size="sm" variant="solid" className="pointer-coarse:h-11" onClick={onRetry}>
                  <RotateCcwIcon />
                  Redeploy
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* Announce the outcome once, never each step or tick. */}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * DeployStatusInline: one line for a chat message
 * -----------------------------------------------------------------------------------------------*/

interface DeployStatusInlineProps
  extends Omit<React.ComponentProps<"div">, "title">,
    Pick<
      DeployStatusProps,
      "status" | "environment" | "steps" | "url" | "startedAt" | "durationMs" | "branch" | "onRetry"
    > {
  /** Replaces the label. */
  title?: React.ReactNode
  /** Makes the line a button, for example to open the full pipeline. */
  onOpenDetails?: () => void
}

function DeployStatusInline({
  status,
  environment = "preview",
  steps,
  url,
  startedAt,
  durationMs,
  branch,
  onRetry,
  title,
  onOpenDetails,
  className,
  ...props
}: DeployStatusInlineProps) {
  const building = status === "building"
  const { ms } = useChatcnElapsed({
    running: building,
    startedAt,
    durationMs: durationMs ?? summedDuration(steps),
  })
  const name = ENV_NAME[environment]
  const failed = failedStep(steps)
  const running = currentStep(steps)

  const label =
    status === "building"
      ? `Building${ms !== undefined && ms >= 1000 ? ` ${formatChatcnDuration(ms, { precise: false })}` : ""}`
      : status === "ready"
        ? `${name} ready`
        : status === "failed"
          ? failed
            ? `${failed.name} failed`
            : "Deploy failed"
          : status === "queued"
            ? `${name} deploy queued`
            : "Deploy canceled"

  const detail =
    status === "ready" && url ? (
      <span dir="ltr" className="truncate font-mono">
        {displayUrl(url)}
      </span>
    ) : status === "building" && running ? (
      <span className="truncate">{running.name}</span>
    ) : branch ? (
      <span className="truncate font-mono">{branch}</span>
    ) : null

  const text = (
    <>
      <DeployGlyph kind={KIND_OF[status]} />
      <span
        className={cn(
          "chatcn-text-13 shrink-0 font-medium tabular-nums [unicode-bidi:plaintext]",
          status === "failed" && "text-chatcn-red",
        )}
      >
        {title ?? label}
      </span>
      {detail ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center">
          {detail}
        </span>
      ) : null}
    </>
  )

  return (
    <div
      data-slot="deploy-status-inline"
      data-deploy-status-state={status}
      data-environment={environment}
      className={cn(
        "bg-chatcn-card shadow-chatcn-border rounded-chatcn-md inline-flex h-8 max-w-full min-w-0 items-center gap-2 ps-2.5 pe-1",
        "forced-colors:outline-1 forced-colors:outline-solid",
        !(status === "ready" && url) && !(status === "failed" && onRetry) && "pe-2.5",
        className,
      )}
      {...props}
    >
      {onOpenDetails ? (
        <button
          type="button"
          onClick={onOpenDetails}
          className="chatcn-focus rounded-chatcn-xs -ms-1 flex min-w-0 items-center gap-2 ps-1 text-start outline-none"
        >
          {text}
        </button>
      ) : (
        text
      )}
      {status === "ready" && url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={environment === "production" ? "Open site" : "Open preview"}
          className={cn(buttonVariants({ size: "icon-xs" }), "pointer-coarse:size-11")}
        >
          <ExternalLinkIcon className="rtl:-scale-x-100" />
        </a>
      ) : null}
      {status === "failed" && onRetry ? (
        <Button
          size="icon-xs"
          aria-label="Redeploy"
          onClick={onRetry}
          className="pointer-coarse:size-11"
        >
          <RotateCcwIcon />
        </Button>
      ) : null}
      <span aria-live="polite" className="sr-only">
        {status === "ready" || status === "failed" || status === "canceled" ? label : ""}
      </span>
    </div>
  )
}

export type {
  DeployEnvironment,
  DeployPrevious,
  DeployStatusInlineProps,
  DeployStatusProps,
  DeployStatusState,
  DeployStep,
  DeployStepState,
}
export { DeployStatus, DeployStatusInline }
