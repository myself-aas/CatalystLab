"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { BanIcon, CheckIcon, ChevronDownIcon, CircleAlertIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type FormFieldType =
  | "text"
  | "email"
  | "url"
  | "tel"
  | "number"
  | "date"
  | "textarea"
  | "select"
  | "radio"
  | "checkbox"

type FormValue = string | number | boolean | undefined
type FormValues = Record<string, FormValue>

interface FormFieldOption {
  value: string
  label: string
  description?: string
}

interface FormField {
  name: string
  label: string
  type?: FormFieldType
  required?: boolean
  placeholder?: string
  /** Help under the control. */
  hint?: string
  options?: FormFieldOption[]
  min?: number
  max?: number
  step?: number
  minLength?: number
  maxLength?: number
  /** A regular expression the whole value must match. */
  pattern?: string
  /** Message when `pattern` fails. Say how to fix it. */
  patternMessage?: string
  defaultValue?: FormValue
  /** `half` pairs two fields on one row from the small breakpoint up. */
  width?: "full" | "half"
  autoComplete?: string
}

type FormWidgetStatus = "idle" | "submitting" | "submitted" | "error" | "cancelled"

interface FormWidgetProps extends Omit<React.ComponentProps<"div">, "title" | "onSubmit"> {
  title?: React.ReactNode
  /** Why the agent is asking. One or two lines. */
  description?: React.ReactNode
  fields?: FormField[]
  /** Specific verb: "Send details", "Request quote". */
  submitLabel?: string
  cancelLabel?: string
  /** Called with valid values. Throw or reject to show an error and keep the form editable. */
  onSubmit?: (values: FormValues) => void | Promise<void>
  onCancel?: () => void
  /** Controlled status, for forms restored from history. */
  status?: FormWidgetStatus
  /** Values to show when `status` is `submitted`, or to prefill. */
  values?: FormValues
  error?: React.ReactNode
  /** Fields still streaming in: reserves rows and holds the submit button. */
  streaming?: boolean
  expectedFields?: number
  disabled?: boolean
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Validation
 * -----------------------------------------------------------------------------------------------*/

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function lowerFirst(text: string) {
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text
}

/** Returns a message that says how to fix the value, or null when it is valid. */
function validateField(field: FormField, value: FormValue): string | null {
  const type = field.type ?? "text"
  const label = lowerFirst(field.label)
  const empty = value === undefined || value === "" || (type === "checkbox" && value !== true)
  if (empty) {
    if (!field.required) return null
    if (type === "checkbox") return "Check this box to continue."
    if (type === "select" || type === "radio") return `Choose ${label}.`
    return `Enter ${label}.`
  }
  const text = String(value)
  if (type === "email" && !EMAIL.test(text)) return "Enter an email address like ada@example.com."
  if (type === "url") {
    try {
      new URL(text)
    } catch {
      return "Enter a full address that starts with https://."
    }
  }
  if (type === "number") {
    const n = Number(text)
    if (!Number.isFinite(n)) return "Enter a number."
    if (field.min !== undefined && field.max !== undefined && (n < field.min || n > field.max))
      return `Enter a number from ${field.min} to ${field.max}.`
    if (field.min !== undefined && n < field.min) return `Enter ${field.min} or more.`
    if (field.max !== undefined && n > field.max) return `Enter ${field.max} or less.`
  }
  if (field.minLength !== undefined && text.length < field.minLength)
    return `Use at least ${field.minLength} characters.`
  if (field.maxLength !== undefined && text.length > field.maxLength)
    return `Use ${field.maxLength} characters or fewer.`
  if (field.pattern) {
    let ok = true
    try {
      ok = new RegExp(`^(?:${field.pattern})$`).test(text)
    } catch {
      ok = true
    }
    if (!ok) return field.patternMessage ?? `Check the format of ${label}.`
  }
  return null
}

function displayValue(field: FormField, value: FormValue) {
  if (value === undefined || value === "") return "Not given"
  if (field.type === "checkbox") return value ? "Yes" : "No"
  const option = field.options?.find((o) => o.value === String(value))
  return option ? option.label : String(value)
}

/* -------------------------------------------------------------------------------------------------
 * Controls
 * -----------------------------------------------------------------------------------------------*/

const control = cn(
  "rounded-chatcn-md bg-chatcn-card chatcn-text-14 text-chatcn-fg shadow-chatcn-xs w-full min-w-0 px-3 outline-none",
  "placeholder:text-chatcn-fg-subtle ease-chatcn-standard transition-shadow duration-150",
  "focus-visible:shadow-chatcn-input-focus disabled:opacity-50",
  "aria-invalid:shadow-[0_0_0_1px_var(--chatcn-red)] aria-invalid:focus-visible:shadow-[0_0_0_1px_var(--chatcn-red),0_0_0_4px_var(--chatcn-alpha-300)]",
)

/** Enter commits an IME composition; it must never submit the form at the same time. */
function guardComposition(event: React.KeyboardEvent) {
  if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
    event.preventDefault()
  }
}

function FieldControl({
  field,
  id,
  value,
  invalid,
  describedBy,
  disabled,
  onChange,
  onBlur,
}: {
  field: FormField
  id: string
  value: FormValue
  invalid: boolean
  describedBy?: string
  disabled?: boolean
  onChange: (value: FormValue) => void
  onBlur: () => void
}) {
  const type = field.type ?? "text"
  const common = {
    id,
    name: field.name,
    disabled,
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
    "aria-required": field.required || undefined,
    onBlur,
  }

  if (type === "textarea") {
    return (
      <textarea
        {...common}
        value={String(value ?? "")}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        className={cn(control, "field-sizing-content min-h-20 resize-none py-2 leading-5")}
      />
    )
  }

  if (type === "select") {
    return (
      <span className="relative block">
        <select
          {...common}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            control,
            "h-9 appearance-none pe-9 pointer-coarse:h-11",
            value ? "" : "text-chatcn-fg-subtle",
          )}
        >
          <option value="" disabled>
            {field.placeholder ?? "Choose one…"}
          </option>
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon
          aria-hidden="true"
          className="text-chatcn-fg-subtle pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2"
        />
      </span>
    )
  }

  if (type === "radio") {
    return (
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={field.required || undefined}
        className="flex flex-col gap-1"
      >
        {field.options?.map((o) => {
          const checked = String(value ?? "") === o.value
          return (
            <label
              key={o.value}
              className={cn(
                "rounded-chatcn-md -mx-2.5 flex cursor-pointer items-start gap-2.5 px-2.5 py-2",
                "ease-chatcn-standard hover:bg-chatcn-fill-hover transition-colors duration-150",
                "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2",
                disabled && "pointer-events-none opacity-50",
              )}
            >
              <input
                type="radio"
                name={field.name}
                value={o.value}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(o.value)}
                onBlur={onBlur}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                  "ease-chatcn-out transition-[box-shadow] duration-150",
                  checked && "shadow-[inset_0_0_0_5px_var(--chatcn-fg)]",
                )}
              />
              <span className="flex min-w-0 flex-col">
                <span className="chatcn-text-14 text-chatcn-fg">{o.label}</span>
                {o.description ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle">{o.description}</span>
                ) : null}
              </span>
            </label>
          )
        })}
      </div>
    )
  }

  if (type === "checkbox") {
    const checked = value === true
    return (
      <label
        className={cn(
          "group/check flex cursor-pointer items-start gap-2.5",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        <input
          {...common}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
            "ease-chatcn-out transition-[background-color,box-shadow] duration-150 [&_svg]:size-3",
            "peer-focus-visible:outline-chatcn-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2",
            checked && "bg-chatcn-accent text-chatcn-accent-fg shadow-none",
            invalid && !checked && "shadow-[inset_0_0_0_1px_var(--chatcn-red)]",
          )}
        >
          <CheckIcon
            strokeWidth={2}
            className={cn(
              "ease-chatcn-out transition-[opacity,scale] duration-150",
              checked ? "scale-100 opacity-100" : "scale-50 opacity-0",
            )}
          />
        </span>
        <span className="chatcn-text-14 text-chatcn-fg">{field.label}</span>
      </label>
    )
  }

  return (
    <input
      {...common}
      type={type}
      value={value === undefined ? "" : String(value)}
      placeholder={field.placeholder}
      min={field.min}
      max={field.max}
      step={field.step}
      maxLength={field.maxLength}
      autoComplete={field.autoComplete}
      inputMode={type === "number" ? "decimal" : undefined}
      onKeyDown={guardComposition}
      onChange={(e) => onChange(e.target.value)}
      className={cn(control, "h-9 pointer-coarse:h-11", type === "number" && "tabular-nums")}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * FormWidget
 * -----------------------------------------------------------------------------------------------*/

function initialValues(fields: FormField[], values?: FormValues): FormValues {
  const out: FormValues = {}
  for (const f of fields) out[f.name] = values?.[f.name] ?? f.defaultValue
  return out
}

/**
 * A form the agent asks the user to fill in. Validates on blur and on submit with messages that
 * say how to fix the value, hands valid values to `onSubmit`, then collapses into a read-only
 * summary of what was sent.
 */
function FormWidget({
  title,
  description,
  fields: fieldsProp,
  submitLabel = "Send to agent",
  cancelLabel = "Not now",
  onSubmit,
  onCancel,
  status: statusProp,
  values: valuesProp,
  error: errorProp,
  streaming = false,
  expectedFields,
  disabled = false,
  variant = "card",
  className,
  ...props
}: FormWidgetProps) {
  const fields = React.useMemo(
    () => (fieldsProp ?? []).filter((f) => f && typeof f.name === "string" && f.label),
    [fieldsProp],
  )
  const formId = React.useId()
  const [values, setValues] = React.useState<FormValues>(() => initialValues(fields, valuesProp))
  const [touched, setTouched] = React.useState<Record<string, boolean>>({})
  const [attempted, setAttempted] = React.useState(false)
  const [statusState, setStatusState] = React.useState<FormWidgetStatus>("idle")
  const [submitError, setSubmitError] = React.useState<React.ReactNode>(null)
  const status = statusProp ?? statusState
  const formRef = React.useRef<HTMLFormElement>(null)

  // Fields that stream in later pick up their defaults without wiping what the user typed.
  React.useEffect(() => {
    setValues((prev) => {
      let changed = false
      const next = { ...prev }
      for (const f of fields) {
        if (!(f.name in next)) {
          next[f.name] = valuesProp?.[f.name] ?? f.defaultValue
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [fields, valuesProp])

  const errors = React.useMemo(() => {
    const out: Record<string, string> = {}
    for (const f of fields) {
      const message = validateField(f, values[f.name])
      if (message) out[f.name] = message
    }
    return out
  }, [fields, values])

  const locked =
    disabled || status === "submitting" || status === "submitted" || status === "cancelled"
  const reserved = Math.max(
    0,
    (expectedFields ?? (streaming && fields.length === 0 ? 3 : 0)) - fields.length,
  )

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (locked || streaming) return
    setAttempted(true)
    const firstInvalid = fields.find((f) => errors[f.name])
    if (firstInvalid) {
      const el = formRef.current?.querySelector<HTMLElement>(
        `[name="${CSS.escape(firstInvalid.name)}"]`,
      )
      el?.focus()
      return
    }
    const clean: FormValues = {}
    for (const f of fields) {
      const v = values[f.name]
      clean[f.name] = f.type === "number" && v !== undefined && v !== "" ? Number(v) : v
    }
    setSubmitError(null)
    setStatusState("submitting")
    try {
      await onSubmit?.(clean)
      setStatusState("submitted")
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "The agent did not receive the form. Try again.",
      )
      setStatusState("error")
    }
  }

  const shownError = errorProp ?? submitError
  const isCard = variant === "card"

  if (status === "submitted" || status === "cancelled") {
    const shown = statusProp ? initialValues(fields, valuesProp ?? values) : values
    return (
      <div
        data-slot="form-widget"
        data-form-state={status}
        className={cn(
          "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-3",
          isCard && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm p-4",
          className,
        )}
        {...props}
      >
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
              status === "submitted" ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
            )}
          >
            <span className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]">
              {status === "submitted" ? <CheckIcon /> : <BanIcon />}
            </span>
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{title ?? "Form"}</span>
          <span role="status" className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">
            {status === "submitted" ? "Sent to the agent" : "Dismissed"}
          </span>
        </div>
        {status === "submitted" ? (
          <dl className="chatcn-text-13 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1.5 ps-6">
            {fields.map((f) => (
              <React.Fragment key={f.name}>
                <dt className="text-chatcn-fg-subtle">{f.label}</dt>
                <dd
                  className={cn(
                    "min-w-0 break-words",
                    shown[f.name] === undefined || shown[f.name] === ""
                      ? "text-chatcn-fg-subtle"
                      : "text-chatcn-fg",
                  )}
                >
                  {displayValue(f, shown[f.name])}
                </dd>
              </React.Fragment>
            ))}
          </dl>
        ) : (
          <p className="chatcn-text-13 text-chatcn-fg-subtle ps-6">
            The agent was told you skipped this form.
          </p>
        )}
      </div>
    )
  }

  return (
    <div
      data-slot="form-widget"
      data-form-state={status}
      aria-busy={streaming || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col",
        isCard && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm",
        className,
      )}
      {...props}
    >
      <form
        ref={formRef}
        noValidate
        aria-labelledby={title ? `${formId}-title` : undefined}
        aria-describedby={description ? `${formId}-desc` : undefined}
        onSubmit={submit}
        className="flex flex-col"
      >
        {title || description ? (
          <div className={cn("flex flex-col gap-0.5", isCard ? "px-4 pt-4" : "")}>
            {title ? (
              <h3 id={`${formId}-title`} className="font-medium text-balance">
                {title}
              </h3>
            ) : null}
            {description ? (
              <p id={`${formId}-desc`} className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                {description}
              </p>
            ) : null}
          </div>
        ) : null}

        <div
          className={cn("grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2", isCard ? "p-4" : "py-4")}
        >
          {fields.map((f) => {
            const id = `${formId}-${f.name}`
            const showError = Boolean(errors[f.name]) && (touched[f.name] || attempted)
            const describedBy =
              [f.hint ? `${id}-hint` : null, showError ? `${id}-error` : null]
                .filter(Boolean)
                .join(" ") || undefined
            const isCheckbox = f.type === "checkbox"
            return (
              <div
                key={f.name}
                data-slot="form-widget-field"
                className={cn(
                  "flex min-w-0 flex-col gap-1.5",
                  f.width === "half" ? "sm:col-span-1" : "sm:col-span-2",
                )}
              >
                {isCheckbox ? null : (
                  <label
                    id={`${id}-label`}
                    htmlFor={f.type === "radio" ? undefined : id}
                    className="chatcn-text-13 text-chatcn-fg-muted font-medium"
                  >
                    {f.label}
                    {f.required ? null : (
                      <span className="text-chatcn-fg-subtle font-normal"> (optional)</span>
                    )}
                  </label>
                )}
                <FieldControl
                  field={f}
                  id={id}
                  value={values[f.name]}
                  invalid={showError}
                  describedBy={describedBy}
                  disabled={locked}
                  onChange={(v) => setValues((prev) => ({ ...prev, [f.name]: v }))}
                  onBlur={() => setTouched((prev) => ({ ...prev, [f.name]: true }))}
                />
                {f.hint && !showError ? (
                  <p
                    id={`${id}-hint`}
                    // A checkbox's hint lines up with its label, not with the box.
                    className={cn(
                      "chatcn-text-12 text-chatcn-fg-subtle text-pretty",
                      isCheckbox && "ps-6.5",
                    )}
                  >
                    {f.hint}
                  </p>
                ) : null}
                {showError ? (
                  <p
                    id={`${id}-error`}
                    className={cn(
                      "chatcn-text-12 text-chatcn-red flex items-start gap-1.5",
                      isCheckbox && "ps-6.5",
                    )}
                  >
                    <CircleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                    {errors[f.name]}
                  </p>
                ) : null}
              </div>
            )
          })}
          {Array.from({ length: reserved }, (_, i) => (
            <div key={i} aria-hidden="true" className="flex flex-col gap-2 sm:col-span-2">
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-24" />
              <span className="bg-chatcn-fill rounded-chatcn-md h-9 w-full" />
            </div>
          ))}
        </div>

        {shownError ? (
          <p
            role="alert"
            className={cn(
              "chatcn-text-13 text-chatcn-red -mt-1 flex items-start gap-1.5 pb-3",
              isCard ? "px-4" : "",
            )}
          >
            <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {shownError}
          </p>
        ) : null}

        <div
          className={cn(
            "flex items-center justify-end gap-2",
            isCard ? "border-chatcn-border border-t px-4 py-3" : "pt-1",
          )}
        >
          {onCancel ? (
            <Button
              size="sm"
              disabled={locked}
              onClick={() => {
                setStatusState("cancelled")
                onCancel()
              }}
              className="pointer-coarse:h-11"
            >
              {cancelLabel}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="sm"
            variant="solid"
            disabled={locked || streaming || fields.length === 0}
            className="relative pointer-coarse:h-11"
          >
            {/* The label keeps its width while the spinner sits on top of it. */}
            <span className={status === "submitting" ? "invisible" : undefined}>{submitLabel}</span>
            {status === "submitting" ? (
              <span className="absolute inset-0 grid place-items-center">
                <Spinner label="Sending" />
              </span>
            ) : null}
          </Button>
        </div>
      </form>
    </div>
  )
}

export type {
  FormField,
  FormFieldOption,
  FormFieldType,
  FormValue,
  FormValues,
  FormWidgetProps,
  FormWidgetStatus,
}
export { FormWidget, validateField }
