"use client"

import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import * as React from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/chatcn/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/chatcn/dialog"
import { popupMotion, popupSurface } from "@/components/ui/chatcn/popover"
import { CheckIcon, ChevronDownIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Shared
 *
 * First-run UI is rare, so it may move a little more than everyday chrome, but it stays calm: no
 * confetti, no spotlight that dims the app, nothing that pulses. Anything driven by the keyboard
 * (arrow keys, Enter on a button) changes instantly.
 * -----------------------------------------------------------------------------------------------*/

/** A keyboard Enter or Space on a button arrives as a click with `detail === 0`. */
function fromKeyboard(event: React.MouseEvent | React.KeyboardEvent | undefined) {
  if (!event) return false
  if ("key" in event) return true
  return event.detail === 0
}

function useControllable<T>(prop: T | undefined, initial: T, onChange?: (value: T) => void) {
  const [state, setState] = React.useState(initial)
  const value = prop ?? state
  const set = React.useCallback(
    (next: T) => {
      if (prop === undefined) setState(next)
      onChange?.(next)
    },
    [prop, onChange],
  )
  return [value, set] as const
}

/** Quiet progress: one short segment per step, filled up to the current one. */
function StepSegments({
  count,
  index,
  className,
}: {
  count: number
  index: number
  className?: string
}) {
  return (
    <div
      aria-hidden="true"
      data-slot="onboarding-segments"
      className={cn("flex items-center gap-1", className)}
    >
      {Array.from({ length: count }, (_, i) => (
        <span
          key={`segment-${i + 1}`}
          className={cn(
            "ease-chatcn-standard h-1 w-4 rounded-full transition-[background-color] duration-150",
            i <= index ? "bg-chatcn-accent" : "bg-chatcn-fill-active",
          )}
        />
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Onboarding: the first-run step flow
 * -----------------------------------------------------------------------------------------------*/

interface OnboardingStep {
  id: string
  /** Heading. Also read out when the step changes. */
  title: string
  description: React.ReactNode
  /** A small live vignette of the capability. Built from real UI, never stock art. */
  media?: React.ReactNode
  /** Label of the forward button on this step, a specific verb: "Show me projects". */
  action?: string
}

interface OnboardingProps {
  steps: OnboardingStep[]
  /** `dialog` (default) is modal; `inline` is a card for an empty state. */
  variant?: "dialog" | "inline"
  /** Dialog only. Controlled with `onOpenChange`, or uncontrolled from `defaultOpen` (true). */
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Zero-based step. Controlled with `onStepChange`, or uncontrolled. */
  step?: number
  defaultStep?: number
  onStepChange?: (step: number) => void
  /** The forward button on the last step. */
  onComplete?: () => void
  /** Skip tour, or Escape in the dialog. */
  onSkip?: () => void
  /** Accessible name of the dialog or region. Default "Welcome". */
  label?: string
  /** Forward label on the last step when it has no `action`. Default "Start a chat". */
  completeLabel?: string
  /** Forward label when a step has no `action`. Default "Next". */
  nextLabel?: string
  backLabel?: string
  skipLabel?: string
  /** Portal container for the dialog. */
  container?: React.ComponentProps<typeof DialogContent>["container"]
  className?: string
}

type StepMotion = { from: number; dir: 1 | -1; instant: boolean } | null

const LEAVE_MS = 160

/**
 * A short first-run flow: a vignette, a heading, one or two lines and a forward button that names
 * what comes next. Skippable from every step. Pointer navigation crossfades the content with 8 px
 * of travel in the direction of travel (220 ms in, 160 ms out); arrow keys change steps instantly.
 */
function Onboarding({
  steps,
  variant = "dialog",
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  step: stepProp,
  defaultStep = 0,
  onStepChange,
  onComplete,
  onSkip,
  label = "Welcome",
  completeLabel = "Start a chat",
  nextLabel = "Next",
  backLabel = "Back",
  skipLabel = "Skip tour",
  container,
  className,
}: OnboardingProps) {
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange)
  const [rawIndex, setIndex] = useControllable(stepProp, defaultStep, onStepChange)
  const count = steps.length
  const index = Math.min(Math.max(rawIndex, 0), Math.max(count - 1, 0))
  const current = steps[index]
  const last = index === count - 1
  const bodyRef = React.useRef<HTMLDivElement>(null)

  // The step that is leaving, kept for its exit while the new one enters on top of it.
  const [motion, setMotion] = React.useState<StepMotion>(null)
  React.useEffect(() => {
    if (!motion || motion.instant) return
    const id = window.setTimeout(() => setMotion(null), LEAVE_MS)
    return () => window.clearTimeout(id)
  }, [motion])

  const [announcement, setAnnouncement] = React.useState("")

  const go = (next: number, instant: boolean) => {
    if (next < 0 || next >= count || next === index) return
    setMotion({ from: index, dir: next > index ? 1 : -1, instant })
    setIndex(next)
    const s = steps[next]
    if (s) setAnnouncement(`Step ${next + 1} of ${count}: ${s.title}`)
  }

  const finish = () => {
    onComplete?.()
    if (variant === "dialog") setOpen(false)
  }
  const skip = () => {
    onSkip?.()
    if (variant === "dialog") setOpen(false)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (target.closest("input,textarea,[contenteditable=true]")) return
    // The flow itself holds focus when it opens; Enter there means the forward button.
    if (event.key === "Enter" && target === event.currentTarget) {
      event.preventDefault()
      if (last) finish()
      else go(index + 1, true)
      return
    }
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const forward = rtl ? "ArrowLeft" : "ArrowRight"
    const backward = rtl ? "ArrowRight" : "ArrowLeft"
    if (event.key === forward) {
      event.preventDefault()
      go(index + 1, true)
    } else if (event.key === backward) {
      event.preventDefault()
      go(index - 1, true)
    }
  }

  if (!current) return null

  const leaving = motion && !motion.instant ? steps[motion.from] : undefined
  const instant = motion?.instant ?? false
  const forwardLabel = current.action ?? (last ? completeLabel : nextLabel)

  const renderStep = (s: OnboardingStep, role: "current" | "leaving") => (
    <div
      key={s.id}
      data-slot="onboarding-step"
      data-step-role={role}
      aria-hidden={role === "leaving" || undefined}
      inert={role === "leaving" || undefined}
      style={
        {
          "--chatcn-step-from": `${(motion?.dir ?? 1) * 8}px`,
          "--chatcn-step-to": `${(motion?.dir ?? 1) * -4}px`,
        } as React.CSSProperties
      }
      className={cn(
        "col-start-1 row-start-1 flex min-w-0 flex-col",
        "ease-chatcn-out transition-[opacity,translate] duration-220",
        motion &&
          !instant &&
          role === "current" &&
          "starting:translate-x-(--chatcn-step-from) starting:opacity-0 rtl:starting:-translate-x-(--chatcn-step-from)",
        role === "leaving" &&
          "pointer-events-none translate-x-(--chatcn-step-to) opacity-0 duration-160 rtl:-translate-x-(--chatcn-step-to)",
        instant && "transition-none",
        "motion-reduce:translate-none!",
      )}
    >
      {s.media ? (
        <div
          data-slot="onboarding-media"
          className="bg-chatcn-inset rounded-chatcn-md relative flex h-44 items-center justify-center overflow-hidden"
        >
          {s.media}
        </div>
      ) : null}
      <div className={cn("flex flex-col gap-1.5 px-3", s.media ? "pt-5" : "pt-3")}>
        <h2 className="chatcn-text-18 text-chatcn-fg font-semibold tracking-[-0.01em] text-balance">
          {s.title}
        </h2>
        <div className="chatcn-text-14 text-chatcn-fg-muted text-pretty">{s.description}</div>
      </div>
    </div>
  )

  const body = (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys step through the flow from anywhere inside it
    <div
      ref={bodyRef}
      // Focus starts here, not on a button, so no focus ring greets a pointer user on open.
      tabIndex={-1}
      data-slot="onboarding-body"
      className="flex flex-col p-2 outline-none"
      onKeyDown={onKeyDown}
    >
      <div className="grid">
        {leaving && leaving.id !== current.id ? renderStep(leaving, "leaving") : null}
        {renderStep(current, "current")}
      </div>
      <div className="flex items-center gap-3 px-3 pt-3 pb-1">
        <StepSegments count={count} index={index} />
        <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
          {index + 1} of {count}
        </span>
      </div>
      <div data-slot="onboarding-footer" className="flex items-center gap-2 px-3 pt-3 pb-3">
        <Button
          variant="ghost"
          size="md"
          onClick={skip}
          className="text-chatcn-fg-subtle -ms-3 pointer-coarse:h-11"
        >
          {skipLabel}
        </Button>
        <div className="ms-auto flex items-center gap-2">
          {index > 0 ? (
            <Button
              variant="ghost"
              size="md"
              onClick={(event) => go(index - 1, fromKeyboard(event))}
              className="pointer-coarse:h-11"
            >
              {backLabel}
            </Button>
          ) : null}
          <Button
            variant="solid"
            size="md"
            data-slot="onboarding-forward"
            onClick={(event) => (last ? finish() : go(index + 1, fromKeyboard(event)))}
            className="pointer-coarse:h-11"
          >
            {forwardLabel}
          </Button>
        </div>
      </div>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )

  if (variant === "inline") {
    return (
      <section
        aria-label={label}
        data-slot="onboarding"
        data-variant="inline"
        className={cn(
          "bg-chatcn-card shadow-chatcn-sm rounded-chatcn-xl w-full max-w-[28rem]",
          className,
        )}
      >
        {body}
      </section>
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) skip()
        else setOpen(true)
      }}
    >
      <DialogContent
        size="sm"
        showClose={false}
        container={container}
        initialFocus={bodyRef}
        data-slot="onboarding"
        data-variant="dialog"
        className={cn("w-[min(26rem,calc(100vw-2rem))]", className)}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {body}
      </DialogContent>
    </Dialog>
  )
}

/* -------------------------------------------------------------------------------------------------
 * OnboardingChecklist: first-run tasks with progress
 * -----------------------------------------------------------------------------------------------*/

interface OnboardingTask {
  id: string
  title: string
  description?: React.ReactNode
  done?: boolean
  /** A button at the end of the row, for example "Create" or "Connect". Hidden once done. */
  action?: { label: string; onClick: () => void }
}

interface OnboardingChecklistProps extends Omit<React.ComponentProps<"section">, "title"> {
  tasks: OnboardingTask[]
  /** Heading. Default "Get set up". */
  title?: string
  /** Shows a dismiss button. Called when the reader hides the checklist. */
  onDismiss?: () => void
  /** Expanded state. Controlled with `onOpenChange`, or uncontrolled from `defaultOpen` (true). */
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Heading once every task is done. Default "You are all set". */
  doneTitle?: string
}

/** The check that settles in when a task is done: crossfade with a 2 px blur, 150 ms. */
function TaskCheck({ done }: { done: boolean }) {
  const layer =
    "absolute inset-0 grid place-items-center ease-chatcn-out transition-[opacity,scale,filter] duration-150 motion-reduce:scale-100! motion-reduce:blur-none!"
  return (
    <span aria-hidden="true" className="relative mt-px size-5 shrink-0">
      <span className={cn(layer, done ? "scale-80 opacity-0 blur-[2px]" : "opacity-100")}>
        <span className="size-4.5 rounded-full shadow-[inset_0_0_0_1.5px_var(--chatcn-border-strong)]" />
      </span>
      <span className={cn(layer, done ? "opacity-100" : "scale-80 opacity-0 blur-[2px]")}>
        <span className="bg-chatcn-accent text-chatcn-accent-fg grid size-4.5 place-items-center rounded-full">
          <CheckIcon className="size-3" strokeWidth={2} />
        </span>
      </span>
    </span>
  )
}

/**
 * A short list of first-run tasks with a progress bar. Rows check themselves off as the app
 * reports progress. Collapses to its header, and can be dismissed for good.
 */
function OnboardingChecklist({
  tasks,
  title = "Get set up",
  onDismiss,
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  doneTitle = "You are all set",
  className,
  ...props
}: OnboardingChecklistProps) {
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange)
  const done = tasks.filter((t) => t.done).length
  const total = tasks.length
  const complete = total > 0 && done === total
  const listId = React.useId()
  const headingId = React.useId()

  return (
    <section
      aria-labelledby={headingId}
      data-slot="onboarding-checklist"
      data-complete={complete ? "" : undefined}
      className={cn(
        "bg-chatcn-card shadow-chatcn-sm rounded-chatcn-xl w-full max-w-[24rem] p-1",
        className,
      )}
      {...props}
    >
      <div className="flex items-center gap-1 ps-3 pe-1 pt-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="chatcn-focus rounded-chatcn-sm -ms-1 flex min-w-0 flex-1 items-center gap-1.5 py-1 ps-1 text-start outline-none pointer-coarse:min-h-11"
        >
          <h2 id={headingId} className="chatcn-text-14 text-chatcn-fg min-w-0 truncate font-medium">
            {complete ? doneTitle : title}
          </h2>
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "text-chatcn-fg-subtle ease-chatcn-out size-4 shrink-0 transition-[rotate] duration-200 motion-reduce:transition-none",
              !open && "-rotate-90 rtl:rotate-90",
            )}
          />
        </button>
        <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
          {done} of {total} done
        </span>
        {onDismiss ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Dismiss checklist"
            onClick={onDismiss}
            className="pointer-coarse:size-11"
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
      <div className="px-3 pt-2 pb-2">
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="bg-chatcn-fill-active h-0.5 overflow-hidden rounded-full"
        >
          <div
            className="bg-chatcn-accent ease-chatcn-out h-full origin-left rounded-full transition-[scale] duration-280 motion-reduce:transition-none rtl:origin-right"
            style={{ scale: `${total ? done / total : 0} 1` }}
          />
        </div>
      </div>
      <div
        id={listId}
        className={cn(
          "ease-chatcn-out grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
        inert={!open || undefined}
      >
        <ul className="min-h-0 overflow-hidden">
          {tasks.map((task) => (
            <li
              key={task.id}
              data-slot="onboarding-task"
              data-done={task.done ? "" : undefined}
              className="rounded-chatcn-lg flex items-start gap-3 px-3 py-2.5"
            >
              <TaskCheck done={Boolean(task.done)} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span
                  className={cn(
                    "chatcn-text-14 ease-chatcn-standard transition-[color] duration-150",
                    task.done ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
                  )}
                >
                  {task.title}
                  <span className="sr-only">{task.done ? ", done" : ", to do"}</span>
                </span>
                {task.description && !task.done ? (
                  <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                    {task.description}
                  </span>
                ) : null}
              </div>
              {task.action && !task.done ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={task.action.onClick}
                  className="-my-0.5 shrink-0 pointer-coarse:h-11"
                >
                  {task.action.label}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * OnboardingTour: coach marks anchored to real controls
 * -----------------------------------------------------------------------------------------------*/

type TourTarget = string | Element | React.RefObject<Element | null> | (() => Element | null)

interface OnboardingTourStep {
  id: string
  /** A CSS selector, an element, a ref or a function returning the element to point at. */
  target: TourTarget
  title: string
  description: React.ReactNode
  /** Side of the target to open on. Flips when there is no room. Default `bottom`. */
  side?: "top" | "bottom" | "left" | "right"
  align?: "start" | "center" | "end"
}

interface OnboardingTourProps {
  steps: OnboardingTourStep[]
  /** Controlled with `onOpenChange`, or uncontrolled from `defaultOpen` (true). */
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  step?: number
  defaultStep?: number
  onStepChange?: (step: number) => void
  /** The forward button on the last step. */
  onComplete?: () => void
  /** Skip, or Escape. */
  onSkip?: () => void
  /** Forward label on the last step. Default "Done". */
  doneLabel?: string
  nextLabel?: string
  backLabel?: string
  skipLabel?: string
  /** Portal container for the coach mark and the ring. */
  container?: HTMLElement | null
  className?: string
}

function resolveTarget(target: TourTarget): Element | null {
  if (typeof document === "undefined") return null
  if (typeof target === "string") return document.querySelector(target)
  if (typeof target === "function") return target()
  if (target instanceof Element) return target
  return target.current
}

/** The calm ring around the current target. It follows the target and never pulses. */
function TourRing({ target, container }: { target: Element; container?: HTMLElement | null }) {
  const [rect, setRect] = React.useState<{
    x: number
    y: number
    w: number
    h: number
    r: number
  }>()

  React.useLayoutEffect(() => {
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = target.getBoundingClientRect()
        const radius = Number.parseFloat(getComputedStyle(target).borderTopLeftRadius) || 6
        setRect({
          x: box.left - 4,
          y: box.top - 4,
          w: box.width + 8,
          h: box.height + 8,
          r: radius + 4,
        })
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    window.addEventListener("scroll", measure, true)
    window.addEventListener("resize", measure)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener("scroll", measure, true)
      window.removeEventListener("resize", measure)
    }
  }, [target])

  if (!rect) return null
  return createPortal(
    <div
      aria-hidden="true"
      data-slot="onboarding-tour-ring"
      className={cn(
        "pointer-events-none fixed top-0 left-0 z-40",
        "shadow-[0_0_0_1px_var(--chatcn-accent),0_0_0_4px_var(--chatcn-alpha-200)]",
        "ease-chatcn-out transition-opacity duration-150 starting:opacity-0",
        "forced-colors:outline-2 forced-colors:outline-solid",
      )}
      style={{
        translate: `${rect.x}px ${rect.y}px`,
        width: rect.w,
        height: rect.h,
        borderRadius: rect.r,
      }}
    />,
    container ?? document.body,
  )
}

/**
 * A capability tour: one coach mark at a time, pointing at the real control it explains, with a
 * hairline ring around that control. Nothing dims, so the app stays readable and usable. The
 * coach mark grows from the target's side when moved with the pointer; arrow keys and Enter move
 * between steps instantly. Escape skips; clicking elsewhere leaves the tour open.
 */
function OnboardingTour({
  steps,
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  step: stepProp,
  defaultStep = 0,
  onStepChange,
  onComplete,
  onSkip,
  doneLabel = "Done",
  nextLabel = "Next",
  backLabel = "Back",
  skipLabel = "Skip",
  container,
  className,
}: OnboardingTourProps) {
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange)
  const [rawIndex, setIndex] = useControllable(stepProp, defaultStep, onStepChange)
  const count = steps.length
  const index = Math.min(Math.max(rawIndex, 0), Math.max(count - 1, 0))
  const current = steps[index]
  const last = index === count - 1
  const [instant, setInstant] = React.useState(false)
  const [target, setTarget] = React.useState<Element | null>(null)
  const popupRef = React.useRef<HTMLDivElement>(null)
  const titleId = React.useId()

  // A tour already open when the page loads points at what is on screen; it never scrolls the
  // page on its own. Steps the user moves to, and a tour opened later, are brought into view.
  const shown = React.useRef({ open, index })

  // Resolve the target after layout, and again if it was not mounted yet.
  React.useLayoutEffect(() => {
    if (!open || !current) {
      shown.current = { open, index }
      setTarget(null)
      return
    }
    const moved = shown.current.open !== open || shown.current.index !== index
    shown.current = { open, index }
    let tries = 0
    let frame = 0
    const find = () => {
      const el = resolveTarget(current.target)
      if (el) {
        setTarget(el)
        if (moved) el.scrollIntoView?.({ block: "nearest", inline: "nearest" })
      } else if (tries++ < 30) frame = requestAnimationFrame(find)
    }
    find()
    return () => cancelAnimationFrame(frame)
  }, [open, current, index])

  // Each step moves focus to its coach mark (not a button, so no ring flashes); Enter goes on.
  React.useEffect(() => {
    if (!open || !target) return
    const id = requestAnimationFrame(() => popupRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(id)
  }, [open, target])

  const go = (next: number, keyboard: boolean) => {
    if (next < 0 || next >= count) return
    setInstant(keyboard)
    setIndex(next)
  }
  const close = (completed: boolean) => {
    if (completed) onComplete?.()
    else onSkip?.()
    setOpen(false)
  }

  if (!open || !current || !target) return null

  return (
    <>
      <TourRing key={`ring-${current.id}`} target={target} container={container} />
      <PopoverPrimitive.Root
        // A new root per step, so each coach mark enters from its own target.
        key={current.id}
        open
        onOpenChange={(next, details) => {
          // Clicking elsewhere keeps the tour; Escape skips it.
          if (!next && details.reason === "escape-key") close(false)
        }}
      >
        <PopoverPrimitive.Portal container={container}>
          <PopoverPrimitive.Positioner
            anchor={target}
            side={current.side ?? "bottom"}
            align={current.align ?? "center"}
            sideOffset={12}
            collisionPadding={12}
            className="z-50 outline-none"
          >
            <PopoverPrimitive.Popup
              ref={popupRef}
              tabIndex={-1}
              data-slot="onboarding-tour"
              aria-labelledby={titleId}
              initialFocus={popupRef}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.target === event.currentTarget) {
                  event.preventDefault()
                  if (last) close(true)
                  else go(index + 1, true)
                  return
                }
                const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
                if (event.key === (rtl ? "ArrowLeft" : "ArrowRight")) {
                  event.preventDefault()
                  if (!last) go(index + 1, true)
                } else if (event.key === (rtl ? "ArrowRight" : "ArrowLeft")) {
                  event.preventDefault()
                  go(index - 1, true)
                }
              }}
              className={cn(
                popupSurface,
                popupMotion,
                // The root remounts per step, so @starting-style plays the enter from the target side.
                "starting:scale-96 starting:opacity-0",
                "data-[side=bottom]:starting:-translate-y-1 data-[side=top]:starting:translate-y-1",
                "data-[side=left]:starting:translate-x-1 data-[side=right]:starting:-translate-x-1",
                instant && "transition-none",
                "flex w-[min(18rem,calc(100vw-2rem))] flex-col gap-1 p-4",
                className,
              )}
            >
              <PopoverPrimitive.Title
                id={titleId}
                className="chatcn-text-14 text-chatcn-fg pe-6 font-medium text-balance"
              >
                {current.title}
              </PopoverPrimitive.Title>
              <PopoverPrimitive.Description
                render={<div />}
                className="chatcn-text-13 text-chatcn-fg-muted text-pretty"
              >
                {current.description}
              </PopoverPrimitive.Description>
              <div className="mt-3 flex items-center gap-2">
                <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
                  <span className="sr-only">Step </span>
                  {index + 1} of {count}
                </span>
                <div className="ms-auto flex items-center gap-1">
                  {last ? null : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => close(false)}
                      className="text-chatcn-fg-subtle pointer-coarse:h-11"
                    >
                      {skipLabel}
                    </Button>
                  )}
                  {index > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(event) => go(index - 1, fromKeyboard(event))}
                      className="pointer-coarse:h-11"
                    >
                      {backLabel}
                    </Button>
                  ) : null}
                  <Button
                    variant="solid"
                    size="sm"
                    data-slot="onboarding-tour-forward"
                    onClick={(event) => (last ? close(true) : go(index + 1, fromKeyboard(event)))}
                    className="pointer-coarse:h-11"
                  >
                    {last ? doneLabel : nextLabel}
                  </Button>
                </div>
              </div>
            </PopoverPrimitive.Popup>
          </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </>
  )
}

export type {
  OnboardingChecklistProps,
  OnboardingProps,
  OnboardingStep,
  OnboardingTask,
  OnboardingTourProps,
  OnboardingTourStep,
  TourTarget,
}
export { Onboarding, OnboardingChecklist, OnboardingTour }
