"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { TASK_STATUS_TEXT, type TaskStatus, TaskStatusGlyph } from "@/components/ui/chatcn/task"
import { useChatcnAutoResize } from "@/hooks/use-chatcn-auto-resize"
import { moveItem, useChatcnPlanReorder } from "@/hooks/use-chatcn-plan-reorder"
import {
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  GripVerticalIcon,
  ListChecksIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type PlanState = "drafting" | "awaiting-approval" | "approved" | "running" | "done" | "rejected"

interface PlanStep {
  id: string
  /** One line in the imperative: "Wrap RunsHeader in its own Suspense boundary". */
  title: string
  /** Optional second line: why, or where. */
  detail?: string
  /** What went wrong, shown under a failed step in place of `detail`. */
  error?: string
  /** Explicit step status. While running, steps without one are derived from the current step. */
  status?: TaskStatus
}

interface PlanProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** What the plan achieves. */
  title: React.ReactNode
  /** One or two sentences of context above the steps. */
  description?: React.ReactNode
  steps: PlanStep[]
  state: PlanState
  /** The step the agent is on while running. Defaults to the first step marked `in-progress`. */
  currentStepId?: string
  /** Approve plan. Receives the steps as the user left them. Shows the approval actions. */
  onApprove?: (steps: PlanStep[]) => void
  /** Reject plan, with the note the user typed for the agent. */
  onReject?: (reason?: string) => void
  /** Saving an edit. Without it, Edit plan is hidden. */
  onStepsChange?: (steps: PlanStep[]) => void
  /** Why the plan was rejected, shown in the rejected state. */
  rejectedReason?: React.ReactNode
  /** Edit mode, controlled. Use with `onEditingChange`. */
  editing?: boolean
  defaultEditing?: boolean
  onEditingChange?: (editing: boolean) => void
  /** Retry a failed step. Shows Retry on that step's row, in place. Receives the step id. */
  onRetryStep?: (stepId: string) => void
  /** Let the header fold the steps away, for a plan that has moved up the transcript. */
  collapsible?: boolean
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const STATE_TEXT: Record<PlanState, string> = {
  drafting: "Drafting",
  "awaiting-approval": "Awaiting approval",
  approved: "Approved",
  running: "Running",
  done: "Done",
  rejected: "Rejected",
}

let stepCounter = 0
const newStepId = () => `step-new-${Date.now().toString(36)}-${++stepCounter}`

/** Resolves every step's status from the plan state and the current step. */
function resolveStatuses(steps: PlanStep[], state: PlanState, currentStepId?: string) {
  if (state === "done") return steps.map((s) => s.status ?? "done")
  if (state !== "running") return steps.map((s) => s.status ?? "pending")
  let current = currentStepId ? steps.findIndex((s) => s.id === currentStepId) : -1
  if (current === -1) current = steps.findIndex((s) => s.status === "in-progress")
  return steps.map((s, i): TaskStatus => {
    if (s.status) return s.status
    if (current === -1) return "pending"
    if (i < current) return "done"
    if (i === current) return "in-progress"
    return "pending"
  })
}

/** Ignore keys that confirm an IME composition (Japanese, Chinese, Korean input). */
function isComposing(event: React.KeyboardEvent, composing: boolean) {
  // biome-ignore lint/suspicious/noExplicitAny: keyCode 229 is the only Safari IME signal
  return event.nativeEvent.isComposing || composing || (event.nativeEvent as any).keyCode === 229
}

/* -------------------------------------------------------------------------------------------------
 * Read-only step
 * -----------------------------------------------------------------------------------------------*/

function PlanStepRow({
  step,
  index,
  status,
  numbered,
  streaming,
  animate,
  onRetry,
}: {
  step: PlanStep
  index: number
  status: TaskStatus
  numbered: boolean
  streaming: boolean
  animate: boolean
  onRetry?: () => void
}) {
  const current = status === "in-progress"
  const settled = status === "done"
  const failed = status === "failed"
  const note = failed && step.error ? step.error : step.detail
  return (
    <li
      data-slot="plan-step"
      data-task-status={status}
      aria-current={current ? "step" : undefined}
      className={cn(
        "rounded-chatcn-sm flex min-w-0 gap-3 px-2.5 py-1.5",
        "ease-chatcn-standard transition-[background-color] duration-150 motion-reduce:transition-none",
        current && "bg-chatcn-fill",
        animate &&
          "ease-chatcn-out-soft transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0",
      )}
    >
      <span className="grid h-5 w-4 shrink-0 place-items-center">
        {numbered ? (
          <span
            key="number"
            aria-hidden="true"
            className="chatcn-text-12 text-chatcn-fg-subtle font-medium tabular-nums"
          >
            {index + 1}
          </span>
        ) : (
          <TaskStatusGlyph status={status} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "text-pretty",
            current ? "text-chatcn-fg font-medium" : "text-chatcn-fg",
            settled && "text-chatcn-fg-muted",
            status === "pending" && !numbered && "text-chatcn-fg-muted",
            status === "skipped" && "text-chatcn-fg-subtle decoration-chatcn-fg-faint line-through",
          )}
        >
          <span className="sr-only">
            Step {index + 1}
            {numbered ? "" : `, ${TASK_STATUS_TEXT[status].toLowerCase()}`}:{" "}
          </span>
          {step.title}
          {streaming && !note ? <StreamingCaret /> : null}
        </span>
        {note ? (
          <span
            className={cn(
              "chatcn-text-13 text-pretty [overflow-wrap:anywhere]",
              failed && step.error ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
            )}
          >
            {note}
            {streaming ? <StreamingCaret /> : null}
          </span>
        ) : null}
      </span>
      {failed && onRetry ? (
        // The retry sits on the row that failed; the -my keeps the row at its 32 px height.
        <Button
          size="xs"
          onClick={onRetry}
          className="relative -my-0.5 shrink-0 self-start pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']"
        >
          <RotateCcwIcon aria-hidden="true" />
          Retry
          <span className="sr-only"> step {index + 1}</span>
        </Button>
      ) : null}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Editable step
 * -----------------------------------------------------------------------------------------------*/

interface PlanEditRowProps {
  step: PlanStep
  index: number
  count: number
  autoFocus: boolean
  dragging: boolean
  itemProps: ReturnType<ReturnType<typeof useChatcnPlanReorder>["getItemProps"]>
  handleProps: ReturnType<ReturnType<typeof useChatcnPlanReorder>["getHandleProps"]>
  onChange: (title: string) => void
  onEnter: (caretAtEnd: boolean) => void
  onRemove: (focusPrevious: boolean) => void
  onMove: (delta: number) => void
  onCancel: () => void
  onSave: () => void
}

function PlanEditRow({
  step,
  index,
  count,
  autoFocus,
  dragging,
  itemProps,
  handleProps,
  onChange,
  onEnter,
  onRemove,
  onMove,
  onCancel,
  onSave,
}: PlanEditRowProps) {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  const composing = React.useRef(false)
  useChatcnAutoResize(ref, { value: step.title })

  React.useEffect(() => {
    if (!autoFocus) return
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [autoFocus])

  return (
    <li
      {...itemProps}
      data-slot="plan-step"
      data-editing=""
      data-dragging={dragging ? "" : undefined}
      className={cn(
        "group/plan-edit rounded-chatcn-sm bg-chatcn-card relative flex min-w-0 items-start gap-1 py-1 ps-0.5 pe-1",
        "hover:bg-chatcn-fill/60 focus-within:bg-chatcn-fill ease-chatcn-standard transition-[background-color] duration-150",
        dragging && "shadow-chatcn-md bg-chatcn-card hover:bg-chatcn-card z-10",
      )}
    >
      <button
        type="button"
        {...handleProps}
        className={cn(
          "chatcn-focus rounded-chatcn-xs text-chatcn-fg-subtle grid h-7 w-5 shrink-0 cursor-grab touch-none place-items-center",
          "hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150 active:cursor-grabbing",
          "pointer-coarse:h-11 pointer-coarse:w-8",
        )}
      >
        <GripVerticalIcon aria-hidden="true" className="size-4" />
      </button>
      <span
        aria-hidden="true"
        className="chatcn-text-12 text-chatcn-fg-subtle grid h-7 w-4 shrink-0 place-items-center font-medium tabular-nums"
      >
        {index + 1}
      </span>
      <textarea
        ref={ref}
        rows={1}
        value={step.title}
        aria-label={`Step ${index + 1} of ${count}`}
        placeholder="Describe the step…"
        onChange={(event) => onChange(event.target.value.replace(/\n/g, " "))}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          window.setTimeout(() => {
            composing.current = false
          }, 0)
        }}
        onKeyDown={(event) => {
          if (isComposing(event, composing.current)) return
          const el = event.currentTarget
          const mod = event.metaKey || event.ctrlKey
          if (event.key === "Enter" && mod) {
            event.preventDefault()
            onSave()
          } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault()
            onEnter(el.selectionStart === el.value.length)
          } else if (event.key === "Backspace" && el.value === "" && count > 1) {
            event.preventDefault()
            onRemove(true)
          } else if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            event.preventDefault()
            onMove(event.key === "ArrowUp" ? -1 : 1)
          }
        }}
        className={cn(
          "chatcn-text-14 text-chatcn-fg placeholder:text-chatcn-fg-subtle min-h-7 min-w-0 flex-1 resize-none bg-transparent px-1 py-1",
          "field-sizing-content overflow-hidden outline-none",
        )}
      />
      <button
        type="button"
        aria-label={`Remove step ${index + 1}`}
        onClick={() => onRemove(false)}
        disabled={count <= 1}
        className={cn(
          "chatcn-focus rounded-chatcn-xs text-chatcn-fg-subtle grid size-7 shrink-0 place-items-center",
          "hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
          "disabled:pointer-events-none disabled:opacity-0",
          // Quiet until the row is in use, always there on touch.
          "opacity-0 group-focus-within/plan-edit:opacity-100 group-hover/plan-edit:opacity-100 pointer-coarse:opacity-100",
          "pointer-coarse:size-11",
        )}
      >
        <XIcon aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  )
}

function PlanEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: PlanStep[]
  onSave: (steps: PlanStep[]) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = React.useState(() =>
    initial.length > 0 ? initial : [{ id: newStepId(), title: "" }],
  )
  const [focusId, setFocusId] = React.useState<string | null>(null)
  const ids = draft.map((s) => s.id)
  const reorder = useChatcnPlanReorder({
    ids,
    noun: "step",
    label: (id) => {
      const i = draft.findIndex((s) => s.id === id)
      return `${i + 1}${draft[i]?.title ? `, ${draft[i]?.title}` : ""}`
    },
    onMove: (from, to) => setDraft((d) => moveItem(d, from, to)),
  })

  const save = () => {
    const cleaned = draft
      .map((s) => ({ ...s, title: s.title.trim() }))
      .filter((s) => s.title.length > 0)
    onSave(cleaned)
  }

  const insertAfter = (index: number) => {
    const step = { id: newStepId(), title: "" }
    setDraft((d) => [...d.slice(0, index + 1), step, ...d.slice(index + 1)])
    setFocusId(step.id)
  }

  return (
    <div data-slot="plan-editor" className="flex flex-col">
      <ol aria-label="Plan steps" className="relative flex flex-col gap-0.5 px-1.5">
        {draft.map((step, index) => (
          <PlanEditRow
            key={step.id}
            step={step}
            index={index}
            count={draft.length}
            autoFocus={focusId === step.id}
            dragging={reorder.draggingId === step.id}
            itemProps={reorder.getItemProps(step.id)}
            handleProps={reorder.getHandleProps(step.id)}
            onChange={(title) =>
              setDraft((d) => d.map((s) => (s.id === step.id ? { ...s, title } : s)))
            }
            onEnter={() => insertAfter(index)}
            onRemove={(focusPrevious) => {
              const previous = draft[index - 1] ?? draft[index + 1]
              setDraft((d) => d.filter((s) => s.id !== step.id))
              if (focusPrevious && previous) setFocusId(previous.id)
            }}
            onMove={(delta) => reorder.moveBy(step.id, index + delta)}
            onCancel={onCancel}
            onSave={save}
          />
        ))}
      </ol>
      <div className="px-1.5 pt-0.5">
        <button
          type="button"
          onClick={() => insertAfter(draft.length - 1)}
          className={cn(
            "chatcn-focus rounded-chatcn-sm chatcn-text-13 text-chatcn-fg-subtle flex h-8 w-full items-center gap-2 px-1.5",
            "hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
            "pointer-coarse:h-11",
          )}
        >
          <span className="grid w-5 place-items-center">
            <PlusIcon aria-hidden="true" className="size-4" />
          </span>
          Add step
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {reorder.announcement}
      </span>
      <div className="border-chatcn-border/70 mt-2 flex items-center justify-end gap-1.5 border-t p-1.5 ps-4">
        <p className="chatcn-text-12 text-chatcn-fg-subtle me-auto hidden min-w-0 truncate @[34rem]/plan:block">
          Enter adds a step. Drag or use the arrow keys on a handle to reorder.
        </p>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="solid" onClick={save}>
          Save plan
        </Button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Approval footer
 * -----------------------------------------------------------------------------------------------*/

function PlanActions({
  canEdit,
  onApprove,
  onReject,
  onEdit,
}: {
  canEdit: boolean
  onApprove?: () => void
  onReject?: (reason?: string) => void
  onEdit: () => void
}) {
  const [rejecting, setRejecting] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (rejecting) inputRef.current?.focus({ preventScroll: true })
  }, [rejecting])

  if (rejecting) {
    return (
      <form
        className="border-chatcn-border/70 flex items-center gap-1.5 border-t p-1.5 ps-4"
        onSubmit={(event) => {
          event.preventDefault()
          onReject?.(reason.trim() || undefined)
        }}
      >
        <input
          ref={inputRef}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation()
              setRejecting(false)
            }
          }}
          placeholder="Tell the agent what to change…"
          aria-label="What should change"
          className="chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-7 min-w-0 flex-1 bg-transparent outline-none"
        />
        <Button size="sm" onClick={() => setRejecting(false)}>
          Back
        </Button>
        <Button type="submit" size="sm" variant="solid">
          Reject plan
        </Button>
      </form>
    )
  }

  return (
    <div className="border-chatcn-border/70 flex items-center justify-end gap-1.5 border-t p-1.5 ps-4">
      <p className="chatcn-text-12 text-chatcn-fg-subtle me-auto hidden min-w-0 truncate @[34rem]/plan:block">
        Nothing runs until you approve.
      </p>
      {onReject ? (
        <Button size="sm" onClick={() => setRejecting(true)}>
          Reject
        </Button>
      ) : null}
      {canEdit ? (
        <Button size="sm" variant="outline" onClick={onEdit}>
          <PencilIcon aria-hidden="true" />
          Edit plan
        </Button>
      ) : null}
      {onApprove ? (
        <Button size="sm" variant="solid" onClick={onApprove}>
          Approve plan
        </Button>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Plan
 * -----------------------------------------------------------------------------------------------*/

/**
 * The agent's proposed plan, from first streamed step to the last one done. Drafting streams steps
 * in, awaiting approval asks before anything runs, editing makes every step a line you can type
 * in, drag or move with the keyboard, and running highlights the step the agent is on.
 */
function Plan({
  title,
  description,
  steps,
  state,
  currentStepId,
  onApprove,
  onReject,
  onStepsChange,
  onRetryStep,
  rejectedReason,
  editing: editingProp,
  defaultEditing = false,
  onEditingChange,
  collapsible = false,
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  className,
  ...props
}: PlanProps) {
  const [editingState, setEditingState] = React.useState(defaultEditing)
  const canEdit = onStepsChange !== undefined && state === "awaiting-approval"
  const editing = canEdit && (editingProp ?? editingState)
  const setEditing = (next: boolean) => {
    if (editingProp === undefined) setEditingState(next)
    onEditingChange?.(next)
  }

  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = collapsible ? (openProp ?? openState) : true
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  // Steps present at mount appear at once; steps streamed in later rise in.
  const [initialIds] = React.useState(() => new Set(steps.map((s) => s.id)))
  const statuses = resolveStatuses(steps, state, currentStepId)
  const numbered = state === "drafting" || state === "awaiting-approval" || state === "rejected"
  const currentIndex = statuses.indexOf("in-progress")
  const doneCount = statuses.filter((s) => s === "done").length

  let stateLabel: React.ReactNode = editing ? "Editing" : STATE_TEXT[state]
  // One running signal at a time: the body's "Thinking" shimmer before the first step lands,
  // then the caret on the step that is streaming. The label itself holds still.
  if (state === "drafting") stateLabel = "Drafting"
  else if (state === "running" && currentIndex !== -1)
    stateLabel = `Step ${currentIndex + 1} of ${steps.length}`
  else if (state === "running" && statuses.includes("failed")) stateLabel = "Stopped on a failure"
  else if (state === "running") stateLabel = `${doneCount} of ${steps.length} done`
  else if (state === "done") stateLabel = `${doneCount} of ${steps.length} done`

  const header = (
    <>
      <ListChecksIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
      <span className="text-chatcn-fg min-w-0 flex-1 truncate font-medium">{title}</span>
      <span
        aria-live="polite"
        className={cn(
          "chatcn-text-12 shrink-0 tabular-nums",
          state === "awaiting-approval" ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
        )}
      >
        {stateLabel}
      </span>
      {collapsible ? (
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            "text-chatcn-fg-subtle ease-chatcn-out size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      ) : null}
    </>
  )

  const headerClass = "flex h-11 w-full min-w-0 items-center gap-3 px-4 text-start"

  return (
    // biome-ignore lint/a11y/useSemanticElements: keeps the div props and ref the API exposes
    <div
      role="region"
      aria-label={typeof title === "string" ? `Plan: ${title}` : "Plan"}
      data-slot="plan"
      data-plan-state={state}
      data-editing={editing ? "" : undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm @container/plan flex min-w-0 flex-col overflow-hidden",
        className,
      )}
      {...props}
    >
      <Collapsible.Root open={open} onOpenChange={setOpen} disabled={!collapsible} render={<div />}>
        {collapsible ? (
          <Collapsible.Trigger
            className={cn(
              headerClass,
              "hover:bg-chatcn-alpha-100 ease-chatcn-standard transition-colors duration-150 outline-none select-none",
              "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
            )}
          >
            {header}
          </Collapsible.Trigger>
        ) : (
          <div className={headerClass}>{header}</div>
        )}

        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-150",
            "data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted -mt-1 px-4 pb-2 text-pretty">
              {description}
            </p>
          ) : null}

          {editing ? (
            <PlanEditor
              initial={steps}
              onCancel={() => setEditing(false)}
              onSave={(next) => {
                onStepsChange?.(next)
                setEditing(false)
              }}
            />
          ) : (
            <>
              {steps.length === 0 ? (
                <p className="text-chatcn-fg-subtle chatcn-text-13 px-4 pb-3">
                  {state === "drafting" ? (
                    <ShimmerText>Thinking through the steps</ShimmerText>
                  ) : (
                    "This plan has no steps."
                  )}
                </p>
              ) : (
                <ol
                  aria-label="Plan steps"
                  className={cn(
                    "flex flex-col gap-0.5 px-1.5",
                    state === "awaiting-approval" || state === "rejected" || state === "approved"
                      ? "pb-2"
                      : "pb-1.5",
                  )}
                >
                  {steps.map((step, index) => (
                    <PlanStepRow
                      key={step.id}
                      step={step}
                      index={index}
                      status={statuses[index] ?? "pending"}
                      numbered={numbered}
                      streaming={state === "drafting" && index === steps.length - 1}
                      animate={!initialIds.has(step.id)}
                      onRetry={onRetryStep ? () => onRetryStep(step.id) : undefined}
                    />
                  ))}
                </ol>
              )}

              {state === "awaiting-approval" ? (
                <PlanActions
                  canEdit={canEdit}
                  onApprove={onApprove ? () => onApprove(steps) : undefined}
                  onReject={onReject}
                  onEdit={() => setEditing(true)}
                />
              ) : null}

              {state === "approved" ? (
                <p className="border-chatcn-border/70 chatcn-text-13 text-chatcn-fg-muted flex h-10 items-center gap-2 border-t px-4">
                  <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
                  Approved. The agent is starting.
                </p>
              ) : null}

              {state === "rejected" ? (
                <p className="border-chatcn-border/70 chatcn-text-13 text-chatcn-fg-muted flex min-h-10 items-center gap-2 border-t px-4 py-2">
                  <BanIcon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="min-w-0 text-pretty">
                    {rejectedReason ? <>Rejected: {rejectedReason}</> : "Rejected. Nothing ran."}
                  </span>
                </p>
              ) : null}
            </>
          )}
        </Collapsible.Panel>
      </Collapsible.Root>
    </div>
  )
}

export type { PlanProps, PlanState, PlanStep }
export { Plan }
