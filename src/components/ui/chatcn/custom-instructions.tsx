"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  CharacterCounter,
  countCharacters,
  getCounterState,
} from "@/components/ui/chatcn/character-counter"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { useChatcnAutoResize } from "@/hooks/use-chatcn-auto-resize"
import { useChatcnImeSubmit } from "@/hooks/use-chatcn-ime-submit"
import { CheckIcon, PlusIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * InstructionsField
 * -----------------------------------------------------------------------------------------------*/

interface InstructionsFieldProps
  extends Omit<React.ComponentProps<"textarea">, "value" | "defaultValue" | "onChange"> {
  label: React.ReactNode
  description?: React.ReactNode
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Character limit. Default 1500. */
  limit?: number
  /** One-tap lines that append to the text, like "Use metric units". */
  suggestions?: string[]
  /** Cmd/Ctrl+Enter inside the field. Never fires while an IME is composing. */
  onSubmit?: () => void
}

/**
 * A labelled text area with a live character count. Quiet under 90% of the limit, ink past it,
 * red with the overage beyond it. Suggestions append a line and check themselves off.
 */
function InstructionsField({
  label,
  description,
  value: valueProp,
  defaultValue = "",
  onValueChange,
  limit = 1500,
  suggestions = [],
  onSubmit,
  placeholder,
  disabled,
  className,
  id: idProp,
  ...props
}: InstructionsFieldProps) {
  const [valueState, setValueState] = React.useState(defaultValue)
  const value = valueProp ?? valueState
  const setValue = (next: string) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }
  const ref = React.useRef<HTMLTextAreaElement>(null)
  useChatcnAutoResize(ref, { value })
  const ime = useChatcnImeSubmit({ onSubmit: () => onSubmit?.(), submitOn: "mod-enter" })
  const autoId = React.useId()
  const id = idProp ?? autoId
  const count = countCharacters(value)
  const state = getCounterState(count, limit)

  const has = (line: string) =>
    value
      .split("\n")
      .some(
        (l) =>
          l.trim().replace(/[.]$/, "").toLowerCase() === line.replace(/[.]$/, "").toLowerCase(),
      )

  const append = (line: string) => {
    if (has(line)) return
    const trimmed = value.replace(/\s+$/, "")
    setValue(trimmed ? `${trimmed}\n${line}` : line)
    window.requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.scrollTop = el.scrollHeight
    })
  }

  return (
    <div
      data-slot="instructions-field"
      data-counter-state={state}
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <label htmlFor={id} className="chatcn-text-14 text-chatcn-fg font-medium">
            {label}
          </label>
          {description ? (
            <p id={`${id}-description`} className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
              {description}
            </p>
          ) : null}
        </div>
        <CharacterCounter count={count} limit={limit} className="pb-0.5" />
      </div>
      <textarea
        ref={ref}
        id={id}
        value={value}
        rows={3}
        disabled={disabled}
        placeholder={placeholder}
        aria-describedby={description ? `${id}-description` : undefined}
        aria-invalid={state === "over" || undefined}
        onChange={(event) => setValue(event.target.value)}
        {...ime}
        className={cn(
          "rounded-chatcn-lg bg-chatcn-card chatcn-text-14 text-chatcn-fg [field-sizing:content] w-full resize-none px-3.5 py-3 leading-[1.6] outline-none",
          "placeholder:text-chatcn-fg-subtle shadow-chatcn-xs chatcn-scroll max-h-80 min-h-28 overflow-y-auto",
          "focus:shadow-[0_0_0_1px_var(--chatcn-gray-900),0_0_0_4px_var(--chatcn-alpha-300)]",
          "aria-[invalid]:shadow-[0_0_0_1px_var(--chatcn-red)]",
          "disabled:opacity-50",
        )}
        {...props}
      />
      {state === "over" ? (
        <p className="chatcn-text-12 text-chatcn-red">
          Shorten this by {(count - limit).toLocaleString()} characters to save.
        </p>
      ) : null}
      {suggestions.length > 0 ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would add a legend we don't show
        <div role="group" aria-label="Add a line" className="flex flex-wrap gap-1.5">
          {suggestions.map((line) => {
            const added = has(line)
            return (
              <button
                key={line}
                type="button"
                disabled={disabled}
                aria-pressed={added}
                onClick={() => append(line)}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm chatcn-text-12 inline-flex h-7 items-center gap-1.5 ps-2 pe-2.5 font-medium select-none",
                  "text-chatcn-fg-muted hover:text-chatcn-fg hover:bg-chatcn-fill-hover shadow-[inset_0_0_0_1px_var(--chatcn-border)]",
                  "ease-chatcn-standard transition-[background-color,color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
                  "aria-pressed:text-chatcn-fg aria-pressed:bg-chatcn-fill aria-pressed:pointer-events-none aria-pressed:shadow-none",
                  "disabled:opacity-50 pointer-coarse:h-11",
                )}
              >
                <span className="relative grid size-3.5 place-items-center [&_svg]:size-3.5">
                  <PlusIcon
                    aria-hidden="true"
                    className={cn(
                      "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                      added ? "scale-75 opacity-0 blur-[2px]" : "scale-100 opacity-100",
                    )}
                  />
                  <CheckIcon
                    aria-hidden="true"
                    className={cn(
                      "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                      added ? "scale-100 opacity-100" : "scale-75 opacity-0 blur-[2px]",
                    )}
                  />
                </span>
                {line}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * PersonalityPicker
 * -----------------------------------------------------------------------------------------------*/

interface Personality {
  id: string
  label: string
  /** One line on how it answers. */
  description: string
  /** A short sample reply, shown under the list for the selected style. */
  sample?: string
}

const personalities: Personality[] = [
  {
    id: "default",
    label: "Default",
    description: "Balanced and direct. Explains when it helps.",
    sample:
      "The build fails because `next.config.ts` imports a server-only module. Move it into the route handler.",
  },
  {
    id: "concise",
    label: "Concise",
    description: "Short answers. No preamble, no recap.",
    sample: "`next.config.ts` imports a server-only module. Move it to the route handler.",
  },
  {
    id: "explanatory",
    label: "Explanatory",
    description: "Walks through the reasoning and teaches as it goes.",
    sample:
      "Next.js evaluates `next.config.ts` at build time, before any server exists, so a server-only import has nothing to run on. Moving it into the route handler defers it to request time.",
  },
  {
    id: "candid",
    label: "Candid",
    description: "Plain-spoken. Pushes back when something is off.",
    sample:
      "This fails because the config imports server code, and it shouldn't. Move it to the route handler, and drop the dynamic import while you're there: it hides the real error.",
  },
]

interface PersonalityPickerProps
  extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  options?: Personality[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Show a sample reply for the selected style. Default true. */
  showSample?: boolean
  disabled?: boolean
  label?: string
}

/**
 * Response styles as a radio group: name and one line each, plus a sample of how the selected
 * one answers, so the choice is about output, not adjectives. Arrow keys move and select.
 */
function PersonalityPicker({
  options = personalities,
  value: valueProp,
  defaultValue,
  onValueChange,
  showSample = true,
  disabled,
  label = "Response style",
  className,
  ...props
}: PersonalityPickerProps) {
  const [valueState, setValueState] = React.useState(defaultValue ?? options[0]?.id ?? "")
  const value = valueProp ?? valueState
  const name = React.useId()
  const selected = options.find((o) => o.id === value)

  return (
    <div data-slot="personality-picker" className={cn("flex flex-col gap-3", className)} {...props}>
      <div
        role="radiogroup"
        aria-label={label}
        aria-disabled={disabled || undefined}
        className="grid grid-cols-1 gap-1 sm:grid-cols-2"
      >
        {options.map((option) => {
          const checked = option.id === value
          return (
            <label
              key={option.id}
              data-checked={checked ? "" : undefined}
              className={cn(
                "rounded-chatcn-md relative flex cursor-pointer gap-2.5 px-3 py-2.5 select-none",
                "hover:bg-chatcn-fill-hover transition-colors duration-150",
                "data-[checked]:bg-chatcn-fill data-[checked]:transition-none",
                "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2",
                "has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50",
                "forced-colors:data-[checked]:outline-1 forced-colors:data-[checked]:outline-solid",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.id}
                checked={checked}
                disabled={disabled}
                onChange={() => {
                  if (valueProp === undefined) setValueState(option.id)
                  onValueChange?.(option.id)
                }}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 size-4 shrink-0 rounded-full",
                  "ease-chatcn-out transition-[box-shadow] duration-150",
                  checked
                    ? "shadow-[inset_0_0_0_5px_var(--chatcn-fg)]"
                    : "shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                )}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="chatcn-text-14 text-chatcn-fg font-medium">{option.label}</span>
                <span className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
                  {option.description}
                </span>
              </span>
            </label>
          )
        })}
      </div>
      {showSample && selected?.sample ? (
        <figure
          data-slot="personality-sample"
          className="border-chatcn-border-strong flex flex-col gap-1 border-s-2 ps-3"
        >
          <figcaption className="chatcn-text-12 text-chatcn-fg-subtle">
            How {selected.label.toLowerCase()} answers “Why does my build fail?”
          </figcaption>
          <p
            key={selected.id}
            className="chatcn-text-14 text-chatcn-fg-muted text-pretty transition-opacity duration-150 starting:opacity-0"
          >
            <SampleText text={selected.sample} />
          </p>
        </figure>
      ) : null}
    </div>
  )
}

/** Renders `code` spans in samples so they read like real answers. */
function SampleText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("`") && part.endsWith("`") ? (
          <code
            key={i}
            className="bg-chatcn-fill rounded-chatcn-xs chatcn-text-13 text-chatcn-fg px-1 py-px font-mono"
          >
            {part.slice(1, -1)}
          </code>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CustomInstructions
 * -----------------------------------------------------------------------------------------------*/

interface CustomInstructionsValue {
  /** What the assistant should know about you. */
  about: string
  /** How it should respond. */
  style: string
  /** A `Personality` id. */
  personality: string
}

type SaveStatus = "idle" | "saving" | "saved" | "error"

interface CustomInstructionsProps extends Omit<React.ComponentProps<"div">, "onSubmit"> {
  /** The saved instructions. The editor keeps its own draft until Save. */
  value?: Partial<CustomInstructionsValue>
  /** Save the draft. Return a promise to show Saving and Saved; throw to show the error. */
  onSave?: (value: CustomInstructionsValue) => void | Promise<void>
  personalities?: Personality[]
  /** Character limit for each field. Default 1500. */
  limit?: number
  /** Lines offered under "How should it respond". */
  suggestions?: string[]
  disabled?: boolean
}

/**
 * The personalization editor: a response style, what the assistant should know about you, and
 * how it should respond. Keeps a draft, shows Unsaved changes, saves with Cmd/Ctrl+Enter and
 * refuses to save past the limit with a message that says by how much.
 */
function CustomInstructions({
  value,
  onSave,
  personalities: options = personalities,
  limit = 1500,
  suggestions = [
    "Use metric units",
    "Answer in British English",
    "Show code before explaining it",
    "Cite sources for factual claims",
  ],
  disabled,
  className,
  ...props
}: CustomInstructionsProps) {
  const fallback = options[0]?.id ?? "default"
  const about = value?.about ?? ""
  const style = value?.style ?? ""
  const personality = value?.personality ?? fallback
  // Keyed on content, so a parent passing a fresh object each render does not reset the draft.
  const saved = React.useMemo<CustomInstructionsValue>(
    () => ({ about, style, personality }),
    [about, style, personality],
  )
  const [draft, setDraft] = React.useState<CustomInstructionsValue>(saved)
  const [status, setStatus] = React.useState<SaveStatus>("idle")
  const [baseline, setBaseline] = React.useState(saved)
  const savedTimer = React.useRef(0)

  // A new saved value from outside (another tab, a reset) replaces the draft only when clean.
  const prevSaved = React.useRef(saved)
  React.useEffect(() => {
    if (prevSaved.current === saved) return
    const wasDirty = !same(draft, prevSaved.current)
    prevSaved.current = saved
    setBaseline(saved)
    if (!wasDirty) setDraft(saved)
  }, [saved, draft])
  React.useEffect(() => () => window.clearTimeout(savedTimer.current), [])

  const dirty = !same(draft, baseline)
  const over = countCharacters(draft.about) > limit || countCharacters(draft.style) > limit
  const canSave = dirty && !over && !disabled && status !== "saving"

  const save = async () => {
    if (!canSave) return
    const next = { ...draft, about: draft.about.trim(), style: draft.style.trim() }
    setStatus("saving")
    try {
      await onSave?.(next)
      setBaseline(next)
      setDraft(next)
      setStatus("saved")
      window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(() => setStatus("idle"), 2000)
    } catch {
      setStatus("error")
    }
  }

  const update = (patch: Partial<CustomInstructionsValue>) => {
    setDraft((d) => ({ ...d, ...patch }))
    if (status === "saved" || status === "error") setStatus("idle")
  }

  const statusText =
    status === "saving"
      ? "Saving"
      : status === "saved"
        ? "Saved. New chats use these instructions."
        : status === "error"
          ? "Couldn't save. Check your connection and try again."
          : over
            ? "Shorten the highlighted field to save."
            : dirty
              ? "Unsaved changes"
              : "Applies to new chats."

  return (
    <div
      data-slot="custom-instructions"
      data-save-status={status}
      className={cn("flex flex-col gap-8", className)}
      {...props}
    >
      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="chatcn-text-14 text-chatcn-fg font-medium">Response style</h3>
          <p className="chatcn-text-13 text-chatcn-fg-muted">
            Sets the tone. Your instructions below still win when they disagree.
          </p>
        </div>
        <PersonalityPicker
          options={options}
          value={draft.personality}
          onValueChange={(personality) => update({ personality })}
          disabled={disabled}
        />
      </section>

      <InstructionsField
        label="What should the assistant know about you?"
        description="Your role, your stack, what you're working on."
        placeholder="Frontend lead at a payments startup. We use Next.js 16, TypeScript, Drizzle and Postgres, deployed on Vercel…"
        value={draft.about}
        onValueChange={(about) => update({ about })}
        limit={limit}
        disabled={disabled}
        onSubmit={save}
      />

      <InstructionsField
        label="How should it respond?"
        description="Format, length, tone and anything it should always or never do."
        placeholder="Lead with the answer. Prefer pnpm. Keep explanations under five sentences unless I ask for more…"
        value={draft.style}
        onValueChange={(style) => update({ style })}
        limit={limit}
        suggestions={suggestions}
        disabled={disabled}
        onSubmit={save}
      />

      <div
        data-slot="custom-instructions-footer"
        className="border-chatcn-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-4"
      >
        <p
          aria-live="polite"
          className={cn(
            "chatcn-text-13 flex min-w-0 items-center gap-1.5",
            status === "error" || over
              ? "text-chatcn-red"
              : dirty
                ? "text-chatcn-fg"
                : "text-chatcn-fg-subtle",
          )}
        >
          {status === "saved" ? (
            <CheckIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
            />
          ) : dirty && status === "idle" && !over ? (
            <span aria-hidden="true" className="bg-chatcn-fg size-1.5 shrink-0 rounded-full" />
          ) : null}
          <span className="min-w-0">{statusText}</span>
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            disabled={!dirty || status === "saving"}
            onClick={() => {
              setDraft(baseline)
              setStatus("idle")
            }}
          >
            Discard
          </Button>
          <Button size="sm" variant="solid" disabled={!canSave} onClick={save} className="min-w-16">
            {status === "saving" ? <Spinner /> : null}
            Save
          </Button>
        </div>
      </div>
    </div>
  )
}

function same(a: CustomInstructionsValue, b: CustomInstructionsValue) {
  return a.about === b.about && a.style === b.style && a.personality === b.personality
}

export type {
  CustomInstructionsProps,
  CustomInstructionsValue,
  InstructionsFieldProps,
  Personality,
  PersonalityPickerProps,
}
export { CustomInstructions, InstructionsField, PersonalityPicker, personalities }
