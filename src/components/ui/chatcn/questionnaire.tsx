"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { ArrowLeftIcon, CheckIcon, CircleHelpIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface QuestionnaireOption {
  id: string
  label: string
  description?: string
}

interface QuestionnaireQuestion {
  id: string
  type: "single" | "multi" | "text"
  title: string
  description?: string
  options?: QuestionnaireOption[]
  /** Adds an Other choice with its own text field. */
  allowOther?: boolean
  /** Placeholder for text answers and Other. End it with an ellipsis. */
  placeholder?: string
  /** Hides Skip for this question. */
  required?: boolean
}

interface QuestionnaireAnswer {
  /** Option ids, for single and multi. */
  choices?: string[]
  /** Text typed into Other. */
  other?: string
  /** Text answer, for `text`. */
  text?: string
  skipped?: boolean
}

type QuestionnaireAnswers = Record<string, QuestionnaireAnswer>

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const OTHER = "__other"

function isAnswered(q: QuestionnaireQuestion, a: QuestionnaireAnswer | undefined) {
  if (!a || a.skipped) return false
  if (q.type === "text") return (a.text ?? "").trim().length > 0
  const choices = a.choices ?? []
  if (choices.length === 0) return false
  if (choices.includes(OTHER) && choices.length === 1) return (a.other ?? "").trim().length > 0
  return true
}

/** The answer as one readable line, for the summary and for the agent. */
function describeAnswer(q: QuestionnaireQuestion, a: QuestionnaireAnswer | undefined) {
  if (!a || a.skipped || !isAnswered(q, a)) return undefined
  if (q.type === "text") return a.text?.trim()
  return (a.choices ?? [])
    .map((id) =>
      id === OTHER ? (a.other ?? "").trim() : q.options?.find((o) => o.id === id)?.label,
    )
    .filter(Boolean)
    .join(", ")
}

/** Roving tab stop: the first picked choice, or the first choice. */
function tabIndexFor(q: QuestionnaireQuestion, a: QuestionnaireAnswer | undefined) {
  const first = a?.choices?.[0]
  if (!first) return 0
  if (first === OTHER) return q.options?.length ?? 0
  return Math.max(0, q.options?.findIndex((o) => o.id === first) ?? 0)
}

/* -------------------------------------------------------------------------------------------------
 * Option row
 * -----------------------------------------------------------------------------------------------*/

function OptionRow({
  index,
  label,
  description,
  multi,
  checked,
  tabbable,
  onToggle,
  children,
}: {
  index: number
  tabbable: boolean
  label: string
  description?: string
  multi: boolean
  checked: boolean
  onToggle: () => void
  children?: React.ReactNode
}) {
  return (
    <div
      data-slot="questionnaire-option"
      data-checked={checked ? "" : undefined}
      className={cn(
        "rounded-chatcn-md group/option relative flex flex-col",
        "ease-chatcn-standard transition-colors duration-150",
        checked ? "bg-chatcn-fill" : "hover:bg-chatcn-fill-hover",
      )}
    >
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is checkbox or radio, both support aria-checked */}
      <button
        type="button"
        role={multi ? "checkbox" : "radio"}
        aria-checked={checked}
        data-option-index={index}
        tabIndex={tabbable ? 0 : -1}
        onClick={onToggle}
        className={cn(
          // Even padding on fine pointers; a 44 px floor on touch.
          "rounded-chatcn-md flex w-full items-start gap-3 px-2.5 py-2.5 text-start outline-none pointer-coarse:min-h-11",
          "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
        )}
      >
        <Kbd
          aria-hidden="true"
          className={cn(
            "mt-px shrink-0",
            checked && "bg-chatcn-accent text-chatcn-accent-fg shadow-none",
          )}
        >
          {index + 1}
        </Kbd>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="chatcn-text-14 text-chatcn-fg">{label}</span>
          {description ? (
            <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{description}</span>
          ) : null}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-3",
            "ease-chatcn-out transition-[background-color,box-shadow] duration-150",
            multi ? "rounded-[4px]" : "rounded-full",
            checked
              ? multi
                ? "bg-chatcn-accent text-chatcn-accent-fg"
                : "shadow-[inset_0_0_0_5px_var(--chatcn-accent)]"
              : "shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
          )}
        >
          {multi ? (
            <CheckIcon
              strokeWidth={2}
              className={cn(
                "ease-chatcn-out transition-[opacity,scale] duration-150",
                checked ? "scale-100 opacity-100" : "scale-50 opacity-0",
              )}
            />
          ) : null}
        </span>
      </button>
      {children}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Questionnaire
 * -----------------------------------------------------------------------------------------------*/

interface QuestionnaireProps
  extends Omit<React.ComponentProps<"section">, "title" | "onSubmit" | "defaultValue"> {
  questions: QuestionnaireQuestion[]
  /** Heading above the questions, for example "A few questions before I plan". */
  title?: React.ReactNode
  value?: QuestionnaireAnswers
  defaultValue?: QuestionnaireAnswers
  onValueChange?: (answers: QuestionnaireAnswers) => void
  /** Called from the summary with every answer. */
  onSubmit?: (answers: QuestionnaireAnswers) => void
  /** Shows Skip all in the header. The agent goes ahead with its own assumptions. */
  onDismiss?: () => void
  /** Show the answered state: a compact read-only summary. */
  submitted?: boolean
  /** Label of the final button. Default "Send answers". */
  submitLabel?: string
}

/**
 * Clarifying questions from the agent, one at a time: single choice, multiple choice and free
 * text, with Other, Skip, Back and Next, a 1 of 3 stepper and a summary before sending.
 *
 * Keyboard: arrows move between choices, number keys pick, Enter goes on. Keyboard steps swap
 * instantly; pointer steps slide 8 px with a 180 ms crossfade so the direction reads.
 */
function Questionnaire({
  questions,
  title = "A few questions before I start",
  value: valueProp,
  defaultValue = {},
  onValueChange,
  onSubmit,
  onDismiss,
  submitted = false,
  submitLabel = "Send answers",
  className,
  ...props
}: QuestionnaireProps) {
  const [valueState, setValueState] = React.useState<QuestionnaireAnswers>(defaultValue)
  const answers = valueProp ?? valueState
  const [step, setStep] = React.useState(0)
  const [motion, setMotion] = React.useState<{ dir: 1 | -1; animate: boolean }>({
    dir: 1,
    animate: false,
  })
  const rootRef = React.useRef<HTMLElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const headingId = React.useId()
  const total = questions.length
  const reviewing = step >= total
  const question = questions[step]
  const answer = question ? answers[question.id] : undefined

  const setAnswer = (id: string, next: QuestionnaireAnswer) => {
    const out = { ...answers, [id]: next }
    if (valueProp === undefined) setValueState(out)
    onValueChange?.(out)
  }

  const go = (to: number, keyboard: boolean) => {
    const target = Math.max(0, Math.min(total, to))
    if (target === step) return
    setMotion({ dir: target > step ? 1 : -1, animate: !keyboard })
    setStep(target)
  }

  // After a step change, keep keyboard users where they were: on the first choice or the field.
  const focusedInside = React.useRef(false)
  React.useEffect(() => {
    if (!focusedInside.current) return
    const body = bodyRef.current
    if (!body) return
    const target =
      body.querySelector<HTMLElement>("[aria-checked=true]") ??
      body.querySelector<HTMLElement>("[data-option-index='0'], textarea, [data-autofocus]")
    target?.focus({ preventScroll: true })
  }, [step])

  const toggle = (q: QuestionnaireQuestion, id: string) => {
    const current = answers[q.id]?.choices ?? []
    let choices: string[]
    if (q.type === "multi") {
      choices = current.includes(id) ? current.filter((c) => c !== id) : [...current, id]
    } else {
      choices = current.includes(id) ? current : [id]
    }
    setAnswer(q.id, { ...answers[q.id], choices, skipped: false })
    if (id === OTHER && choices.includes(OTHER)) {
      // Give the Other field focus once it renders.
      requestAnimationFrame(() =>
        bodyRef.current
          ?.querySelector<HTMLInputElement>("[data-slot=questionnaire-other]")
          ?.focus({ preventScroll: true }),
      )
    }
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!question || reviewing || question.type === "text") return
    const target = event.target as HTMLElement
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
    const options = Array.from(
      bodyRef.current?.querySelectorAll<HTMLButtonElement>("[data-option-index]") ?? [],
    )
    const i = options.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const next =
        i === -1
          ? 0
          : event.key === "ArrowDown"
            ? (i + 1) % options.length
            : (i - 1 + options.length) % options.length
      options[next]?.focus()
      return
    }
    const n = Number.parseInt(event.key, 10)
    if (!Number.isNaN(n) && n >= 1 && n <= options.length) {
      event.preventDefault()
      options[n - 1]?.focus()
      options[n - 1]?.click()
      return
    }
    if (event.key === "Enter" && !event.metaKey) {
      const onOption = target.dataset.optionIndex !== undefined
      if (onOption) {
        event.preventDefault()
        // Enter on an unpicked single choice picks it; on a picked one, or in multi, it goes on.
        const picked = target.getAttribute("aria-checked") === "true"
        if (question.type === "single" && !picked) target.click()
        else if (isAnswered(question, answer)) go(step + 1, true)
        else target.click()
      } else if (isAnswered(question, answer) && target.tagName !== "BUTTON") {
        event.preventDefault()
        go(step + 1, true)
      }
    }
  }

  /* --- Submitted: compact read-only summary ----------------------------------------------- */

  if (submitted) {
    const answered = questions.filter((q) => isAnswered(q, answers[q.id])).length
    return (
      <section
        aria-labelledby={headingId}
        data-slot="questionnaire"
        data-state-submitted=""
        className={cn("flex flex-col gap-2", className)}
        {...props}
      >
        <p id={headingId} className="chatcn-text-13 text-chatcn-fg-subtle flex items-center gap-2">
          <CheckIcon aria-hidden="true" className="text-chatcn-fg size-3.5" />
          Answered {answered} of {total} {total === 1 ? "question" : "questions"}
        </p>
        <dl className="border-chatcn-border ms-1.5 flex flex-col gap-1.5 border-s ps-4">
          {questions.map((q) => (
            <div key={q.id} className="chatcn-text-13 flex min-w-0 flex-col">
              <dt className="text-chatcn-fg-subtle">{q.title}</dt>
              <dd className="text-chatcn-fg">
                {describeAnswer(q, answers[q.id]) ?? (
                  <span className="text-chatcn-fg-subtle">Skipped</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    )
  }

  const stepClass = motion.animate
    ? cn(
        "ease-chatcn-out transition-[opacity,translate] duration-180",
        "starting:opacity-0 motion-reduce:starting:translate-x-0",
        motion.dir === 1
          ? "starting:translate-x-2 rtl:starting:-translate-x-2"
          : "starting:-translate-x-2 rtl:starting:translate-x-2",
      )
    : undefined

  return (
    <section
      ref={rootRef}
      aria-labelledby={headingId}
      data-slot="questionnaire"
      onFocus={() => {
        focusedInside.current = true
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          focusedInside.current = false
      }}
      onKeyDown={onKeyDown}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col overflow-hidden",
        "chatcn-text-14 text-chatcn-fg forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <header className="flex min-h-11 items-center gap-3 ps-3.5 pe-2 pt-1">
        <CircleHelpIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
        <h3 id={headingId} className="chatcn-text-13 text-chatcn-fg-muted min-w-0 flex-1">
          <span className="block truncate">{title}</span>
        </h3>
        <nav aria-label="Questions" className="flex items-center gap-2">
          <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums" aria-live="polite">
            {reviewing ? "Review" : `${step + 1} of ${total}`}
          </span>
          <ol className="flex items-center gap-1">
            {questions.map((q, i) => {
              const done = isAnswered(q, answers[q.id]) || answers[q.id]?.skipped
              const current = i === step
              return (
                <li key={q.id}>
                  <button
                    type="button"
                    aria-label={`Question ${i + 1}${done ? ", answered" : ""}`}
                    aria-current={current ? "step" : undefined}
                    onClick={(event) => go(i, event.detail === 0)}
                    className="chatcn-focus rounded-chatcn-xs group/seg grid h-6 w-5 place-items-center"
                  >
                    <span
                      className={cn(
                        "block h-0.5 w-full rounded-full",
                        "ease-chatcn-standard transition-colors duration-150",
                        current
                          ? "bg-chatcn-accent"
                          : done
                            ? "bg-chatcn-fg-subtle"
                            : "bg-chatcn-alpha-500 group-hover/seg:bg-chatcn-fg-faint",
                      )}
                    />
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
        {onDismiss ? (
          <Button size="xs" onClick={onDismiss} className="ms-1">
            Skip all
          </Button>
        ) : null}
      </header>

      <div ref={bodyRef} className="px-2 pb-2">
        {reviewing ? (
          <div key="review" className={cn("flex flex-col gap-3 px-1.5 pt-2", stepClass)}>
            <p className="chatcn-text-15 text-chatcn-fg font-medium text-balance">
              Check your answers
            </p>
            <dl className="flex flex-col">
              {questions.map((q, i) => {
                const text = describeAnswer(q, answers[q.id])
                return (
                  <div
                    key={q.id}
                    className="border-chatcn-border/70 flex min-w-0 items-start gap-3 border-t py-2.5 first:border-t-0"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <dt className="chatcn-text-13 text-chatcn-fg-subtle">{q.title}</dt>
                      <dd
                        className={cn(
                          "chatcn-text-14",
                          text ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
                        )}
                      >
                        {text ?? "Skipped"}
                      </dd>
                    </div>
                    <Button
                      size="xs"
                      onClick={(event) => go(i, event.detail === 0)}
                      aria-label={`Edit answer to ${q.title}`}
                    >
                      Edit
                    </Button>
                  </div>
                )
              })}
            </dl>
          </div>
        ) : question ? (
          <div key={question.id} className={cn("flex flex-col gap-3 pt-2", stepClass)}>
            <div className="flex flex-col gap-1 px-1.5">
              <p
                id={`${headingId}-q`}
                className="chatcn-text-15 text-chatcn-fg font-medium text-balance"
              >
                {question.title}
              </p>
              {question.description ? (
                <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
                  {question.description}
                </p>
              ) : null}
            </div>

            {question.type === "text" ? (
              <div className="px-1.5">
                <textarea
                  aria-labelledby={`${headingId}-q`}
                  value={answer?.text ?? ""}
                  rows={3}
                  placeholder={question.placeholder ?? "Type your answer…"}
                  onChange={(event) =>
                    setAnswer(question.id, { text: event.target.value, skipped: false })
                  }
                  onKeyDown={(event) => {
                    // Enter goes on, Shift+Enter is a newline, and IME composition never sends.
                    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
                      return
                    event.preventDefault()
                    if (isAnswered(question, answer) || !question.required) go(step + 1, true)
                  }}
                  className={cn(
                    "rounded-chatcn-md bg-chatcn-inset chatcn-text-14 text-chatcn-fg w-full resize-none px-3 py-2.5",
                    "placeholder:text-chatcn-fg-subtle shadow-[inset_0_0_0_1px_var(--chatcn-alpha-300)] outline-none",
                    "focus-visible:shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                    "field-sizing-content max-h-48 min-h-20",
                  )}
                />
              </div>
            ) : (
              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is group or radiogroup, both take a label
              <div
                role={question.type === "multi" ? "group" : "radiogroup"}
                aria-labelledby={`${headingId}-q`}
                className="flex flex-col gap-0.5"
              >
                {(question.options ?? []).map((option, i) => (
                  <OptionRow
                    key={option.id}
                    index={i}
                    tabbable={i === tabIndexFor(question, answer)}
                    label={option.label}
                    description={option.description}
                    multi={question.type === "multi"}
                    checked={answer?.choices?.includes(option.id) ?? false}
                    onToggle={() => toggle(question, option.id)}
                  />
                ))}
                {question.allowOther ? (
                  <OptionRow
                    index={question.options?.length ?? 0}
                    tabbable={(question.options?.length ?? 0) === tabIndexFor(question, answer)}
                    label="Other"
                    multi={question.type === "multi"}
                    checked={answer?.choices?.includes(OTHER) ?? false}
                    onToggle={() => toggle(question, OTHER)}
                  >
                    {answer?.choices?.includes(OTHER) ? (
                      <div className="ps-11.5 pe-2.5 pb-2.5">
                        <input
                          data-slot="questionnaire-other"
                          value={answer?.other ?? ""}
                          aria-label="Other answer"
                          placeholder={question.placeholder ?? "Describe it in a few words…"}
                          onChange={(event) =>
                            setAnswer(question.id, { ...answer, other: event.target.value })
                          }
                          onKeyDown={(event) => {
                            if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                            event.preventDefault()
                            if (isAnswered(question, answer)) go(step + 1, true)
                          }}
                          className={cn(
                            "rounded-chatcn-sm bg-chatcn-card chatcn-text-14 text-chatcn-fg h-8 w-full px-2.5",
                            "placeholder:text-chatcn-fg-subtle shadow-[inset_0_0_0_1px_var(--chatcn-alpha-400)] outline-none",
                            "focus-visible:shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                          )}
                        />
                      </div>
                    ) : null}
                  </OptionRow>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <footer className="border-chatcn-border/70 flex items-center gap-1.5 border-t py-2 ps-2 pe-2">
        {step > 0 ? (
          <Button size="sm" onClick={(event) => go(step - 1, event.detail === 0)}>
            <ArrowLeftIcon className="rtl:-scale-x-100" />
            Back
          </Button>
        ) : null}
        <span className="chatcn-text-12 text-chatcn-fg-subtle ms-1.5 hidden items-center gap-1 sm:flex pointer-coarse:hidden">
          {!reviewing && question?.type !== "text" ? (
            <>
              <Kbd>1</Kbd>
              <span>to</span>
              <Kbd>{(question?.options?.length ?? 0) + (question?.allowOther ? 1 : 0)}</Kbd>
              <span>to pick</span>
            </>
          ) : null}
        </span>
        <span className="flex-1" />
        {reviewing ? (
          <Button size="sm" variant="solid" onClick={() => onSubmit?.(answers)}>
            {submitLabel}
          </Button>
        ) : question ? (
          <>
            {!question.required ? (
              <Button
                size="sm"
                onClick={(event) => {
                  setAnswer(question.id, { skipped: true })
                  go(step + 1, event.detail === 0)
                }}
              >
                Skip
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="solid"
              disabled={!isAnswered(question, answer)}
              onClick={(event) => go(step + 1, event.detail === 0)}
            >
              {step === total - 1 ? "Review" : "Next"}
              <Kbd className="bg-chatcn-bg/15 text-chatcn-bg/80 -me-1 shadow-none pointer-coarse:hidden">
                ↵
              </Kbd>
            </Button>
          </>
        ) : null}
      </footer>
    </section>
  )
}

export type {
  QuestionnaireAnswer,
  QuestionnaireAnswers,
  QuestionnaireOption,
  QuestionnaireProps,
  QuestionnaireQuestion,
}
export { describeAnswer, Questionnaire }
