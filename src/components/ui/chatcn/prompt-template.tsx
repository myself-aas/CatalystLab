"use client"

import { Select } from "@base-ui/react/select"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { popupMotion, popupSurface } from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { CheckIcon, ChevronDownIcon, PlayIcon } from "@/lib/chatcn-icons"
import {
  fillTemplate,
  humanizeVariable,
  parseTemplate,
  templateVariables,
} from "@/lib/chatcn-prompt-template"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type PromptVariableOption = string | { value: string; label: string }

/** Optional details for one `{{name}}`. Everything is inferred when left out. */
interface PromptVariable {
  /** Defaults to the name in sentence case: `customer_name` is "Customer name". */
  label?: string
  description?: string
  placeholder?: string
  /** `select` when `options` are given, `multiline` when the default spans lines, else `text`. */
  type?: "text" | "multiline" | "select"
  options?: PromptVariableOption[]
  /** Defaults to true unless the template gives a default (`{{tone:friendly}}`). */
  required?: boolean
}

interface PromptTemplateProps
  extends Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "title" | "children"> {
  /** The template, with `{{name}}` and `{{name:default}}` placeholders. */
  template: string
  variables?: Record<string, PromptVariable>
  values?: Record<string, string>
  defaultValues?: Record<string, string>
  onValuesChange?: (values: Record<string, string>) => void
  /** Called with the filled prompt once every required variable has a value. Cmd/Ctrl+Enter runs. */
  onRun?: (prompt: string, values: Record<string, string>) => void
  /** Shows a spinner on Run and locks the form. */
  running?: boolean
  /** Default "Prompt template". */
  title?: React.ReactNode
  description?: React.ReactNode
  /** `split` puts the preview beside the form when there is room. Default `split`. */
  layout?: "split" | "stacked"
  /** Default "Run". */
  runLabel?: string
  /** Mark empty required variables now instead of after the first Run. */
  showErrors?: boolean
  disabled?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

/** "Incident ID" reads "incident ID" mid-sentence; acronyms keep their capitals. */
function lowerFirst(text: string) {
  return /^[A-Z]{2}/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)
}

function optionValue(option: PromptVariableOption) {
  return typeof option === "string" ? option : option.value
}

function optionLabel(option: PromptVariableOption) {
  return typeof option === "string" ? option : option.label
}

function useModKey() {
  const [mac, setMac] = React.useState(true)
  React.useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
  }, [])
  return mac ? "⌘" : "Ctrl"
}

const control = cn(
  "rounded-chatcn-md bg-chatcn-card chatcn-text-14 text-chatcn-fg shadow-chatcn-xs w-full min-w-0 px-3 outline-none",
  "placeholder:text-chatcn-fg-subtle ease-chatcn-standard transition-shadow duration-150",
  "focus-visible:shadow-chatcn-input-focus disabled:cursor-not-allowed disabled:opacity-50",
  "aria-invalid:shadow-[0_0_0_1px_var(--chatcn-red)] aria-invalid:focus-visible:shadow-[0_0_0_1px_var(--chatcn-red),0_0_0_4px_var(--chatcn-red-bg)]",
  "forced-colors:outline-1 forced-colors:outline-solid",
)

const selectItem = cn(
  "rounded-chatcn-md chatcn-text-14 text-chatcn-fg flex min-h-8 cursor-default items-center gap-2 px-2 py-1.5 outline-none select-none",
  "data-[highlighted]:bg-chatcn-fill-hover data-[disabled]:opacity-50",
  "pointer-coarse:min-h-11",
)

/* -------------------------------------------------------------------------------------------------
 * Field
 * -----------------------------------------------------------------------------------------------*/

interface FieldProps {
  id: string
  name: string
  spec: PromptVariable
  defaultValue?: string
  value: string
  error: boolean
  disabled: boolean
  onChange: (value: string) => void
}

function VariableField({
  id,
  name,
  spec,
  defaultValue,
  value,
  error,
  disabled,
  onChange,
}: FieldProps) {
  const label = spec.label ?? humanizeVariable(name)
  const required = spec.required ?? defaultValue === undefined
  const type =
    spec.type ??
    (spec.options?.length ? "select" : defaultValue?.includes("\n") ? "multiline" : "text")
  const describedBy = [spec.description ? `${id}-description` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ")
  const placeholder =
    spec.placeholder ?? (defaultValue ? `${defaultValue.split("\n")[0]}` : undefined)

  return (
    <div
      data-slot="prompt-template-field"
      data-variable={name}
      className="flex min-w-0 flex-col gap-1.5"
    >
      <div className="flex min-w-0 items-baseline gap-2">
        <label
          htmlFor={id}
          id={`${id}-label`}
          className="chatcn-text-13 text-chatcn-fg min-w-0 truncate font-medium"
        >
          {label}
        </label>
        <code className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate font-mono">
          {name}
        </code>
        <span className="chatcn-text-12 text-chatcn-fg-subtle ms-auto shrink-0">
          {required ? null : defaultValue ? "Has default" : "Optional"}
        </span>
      </div>
      {spec.description ? (
        <p
          id={`${id}-description`}
          className="chatcn-text-12 text-chatcn-fg-subtle -mt-0.5 text-pretty"
        >
          {spec.description}
        </p>
      ) : null}

      {type === "select" ? (
        <Select.Root
          value={value || defaultValue || ""}
          onValueChange={(next) => onChange(typeof next === "string" ? next : "")}
          disabled={disabled}
          items={(spec.options ?? []).map((o) => ({
            value: optionValue(o),
            label: optionLabel(o),
          }))}
        >
          <Select.Trigger
            id={id}
            aria-labelledby={`${id}-label`}
            aria-describedby={describedBy || undefined}
            aria-invalid={error || undefined}
            className={cn(
              control,
              "flex h-9 cursor-default items-center justify-between gap-2 text-start pointer-coarse:h-11",
              "data-[placeholder]:text-chatcn-fg-subtle",
            )}
          >
            <Select.Value placeholder="Choose one…" className="min-w-0 truncate" />
            <Select.Icon className="text-chatcn-fg-subtle shrink-0">
              <ChevronDownIcon aria-hidden="true" className="size-4" />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Positioner
              sideOffset={6}
              alignItemWithTrigger={false}
              className="z-50 outline-none"
            >
              <Select.Popup
                className={cn(
                  popupSurface,
                  popupMotion,
                  "chatcn-scroll max-h-72 min-w-(--anchor-width) overflow-y-auto p-1",
                )}
              >
                <Select.List>
                  {(spec.options ?? []).map((option) => (
                    <Select.Item
                      key={optionValue(option)}
                      value={optionValue(option)}
                      className={selectItem}
                    >
                      <Select.ItemText className="min-w-0 flex-1 truncate">
                        {optionLabel(option)}
                      </Select.ItemText>
                      <Select.ItemIndicator className="text-chatcn-fg grid size-4 shrink-0 place-items-center">
                        <CheckIcon aria-hidden="true" className="size-4" />
                      </Select.ItemIndicator>
                    </Select.Item>
                  ))}
                </Select.List>
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
      ) : type === "multiline" ? (
        <textarea
          id={id}
          value={value}
          rows={3}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={error || undefined}
          aria-required={required || undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            control,
            "chatcn-scroll block [field-sizing:content] max-h-56 min-h-20 resize-none py-2 leading-5",
          )}
        />
      ) : (
        <input
          id={id}
          type="text"
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={error || undefined}
          aria-required={required || undefined}
          aria-describedby={describedBy || undefined}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
          className={cn(control, "h-9 pointer-coarse:h-11")}
        />
      )}

      {error ? (
        <p id={`${id}-error`} className="chatcn-text-12 text-chatcn-red">
          Fill in {lowerFirst(label)} to run.
        </p>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Preview
 * -----------------------------------------------------------------------------------------------*/

function Preview({
  template,
  values,
  required,
  attempted,
  onFocusField,
}: {
  template: string
  values: Record<string, string>
  required: Set<string>
  attempted: boolean
  onFocusField: (name: string) => void
}) {
  return (
    <div
      data-slot="prompt-template-preview"
      className="chatcn-text-14 text-chatcn-fg-muted leading-6 break-words whitespace-pre-wrap"
    >
      {parseTemplate(template).map((segment) => {
        if (segment.type === "text")
          return <React.Fragment key={segment.start}>{segment.text}</React.Fragment>
        const value = values[segment.name]
        if (value) {
          return (
            <mark
              key={segment.start}
              data-fill="value"
              className="bg-chatcn-blue-bg text-chatcn-fg rounded-[3px] [box-decoration-break:clone] shadow-[0_0_0_2px_var(--chatcn-blue-bg)]"
            >
              {value}
            </mark>
          )
        }
        if (segment.defaultValue) {
          return (
            <mark
              key={segment.start}
              data-fill="default"
              title={`Default for ${segment.name}`}
              className="text-chatcn-fg decoration-chatcn-blue bg-transparent underline decoration-dotted decoration-1 underline-offset-4"
            >
              {segment.defaultValue}
            </mark>
          )
        }
        const isError = attempted && required.has(segment.name)
        return (
          <button
            key={segment.start}
            type="button"
            data-fill="missing"
            onClick={() => onFocusField(segment.name)}
            aria-label={`${segment.name} is missing. Fill it in`}
            className={cn(
              "chatcn-focus chatcn-text-13 rounded-[3px] px-1 font-mono whitespace-nowrap",
              "ease-chatcn-standard shadow-[inset_0_0_0_1px_var(--tw-ring-color)] transition-colors duration-150",
              isError
                ? "bg-chatcn-red-bg text-chatcn-red [--tw-ring-color:var(--chatcn-red-border)]"
                : "bg-chatcn-amber-bg text-chatcn-amber [--tw-ring-color:var(--chatcn-amber-border)]",
            )}
          >
            {`{{${segment.name}}}`}
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * PromptTemplate
 * -----------------------------------------------------------------------------------------------*/

/**
 * Fill a prompt template. Each `{{name}}` becomes a field (text, multiline, or a select when
 * options are given) and a live preview shows filled values tinted, defaults underlined and
 * missing ones marked; clicking a missing one jumps to its field. Run checks required variables
 * first and focuses the first one that is empty.
 */
function PromptTemplate({
  template,
  variables: specs = {},
  values: valuesProp,
  defaultValues = {},
  onValuesChange,
  onRun,
  running = false,
  title = "Prompt template",
  description,
  layout = "split",
  runLabel = "Run",
  showErrors = false,
  disabled = false,
  className,
  id: idProp,
  ...props
}: PromptTemplateProps) {
  const autoId = React.useId()
  const id = idProp ?? autoId
  const [valuesState, setValuesState] = React.useState(defaultValues)
  const values = valuesProp ?? valuesState
  const [attemptedState, setAttempted] = React.useState(false)
  const attempted = attemptedState || showErrors
  const mod = useModKey()

  const vars = React.useMemo(() => templateVariables(template), [template])
  const required = React.useMemo(
    () =>
      new Set(
        vars
          .filter((v) => specs[v.name]?.required ?? v.defaultValue === undefined)
          .map((v) => v.name),
      ),
    [vars, specs],
  )
  const missing = vars.filter((v) => required.has(v.name) && !values[v.name]?.trim())
  const filled = vars.filter((v) => values[v.name]?.trim()).length
  const result = fillTemplate(template, values)
  const locked = disabled || running

  const setValue = (name: string, value: string) => {
    const next = { ...values, [name]: value }
    if (valuesProp === undefined) setValuesState(next)
    onValuesChange?.(next)
  }

  const fieldId = (name: string) => `${id}-var-${name}`
  const focusField = (name: string) => {
    document.getElementById(fieldId(name))?.focus()
  }

  const run = () => {
    if (locked || !onRun) return
    if (missing.length > 0) {
      setAttempted(true)
      const first = missing[0]
      if (first) focusField(first.name)
      return
    }
    setAttempted(false)
    onRun(result, values)
  }

  const statusText =
    vars.length === 0
      ? "No variables"
      : attempted && missing.length > 0
        ? `Fill in ${missing.length === 1 ? `${lowerFirst(specs[missing[0]?.name ?? ""]?.label ?? humanizeVariable(missing[0]?.name ?? ""))}` : `${missing.length} required variables`} to run.`
        : `${filled} of ${vars.length} filled`

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Cmd/Ctrl+Enter bubbles up from the fields inside
    <div
      data-slot="prompt-template"
      data-layout={layout}
      data-running={running ? "" : undefined}
      onKeyDown={(event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key === "Enter" &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault()
          run()
        }
      }}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg @container flex min-w-0 flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div className="border-chatcn-border/70 flex min-h-11 shrink-0 flex-col justify-center gap-0.5 border-b px-4 py-2.5">
        <h3 className="chatcn-text-14 truncate font-medium">{title}</h3>
        {description ? (
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{description}</p>
        ) : null}
      </div>

      <div
        className={cn(
          "grid min-h-0 grid-cols-1",
          layout === "split" && "@2xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]",
        )}
      >
        <form
          aria-label="Variables"
          onSubmit={(event) => {
            event.preventDefault()
            run()
          }}
          className="flex min-w-0 flex-col gap-4 p-4"
        >
          {vars.length === 0 ? (
            <div className="flex flex-col gap-1 py-4">
              <p className="chatcn-text-14 font-medium">Nothing to fill in</p>
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                Add a placeholder like <code className="font-mono">{"{{customer_name}}"}</code> to
                the template and it shows up here as a field.
              </p>
            </div>
          ) : (
            vars.map((v) => (
              <VariableField
                key={v.name}
                id={fieldId(v.name)}
                name={v.name}
                spec={specs[v.name] ?? {}}
                defaultValue={v.defaultValue}
                value={values[v.name] ?? ""}
                error={attempted && required.has(v.name) && !values[v.name]?.trim()}
                disabled={locked}
                onChange={(value) => setValue(v.name, value)}
              />
            ))
          )}
          {/* Enter in a text field runs, like any form. */}
          <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
        </form>

        <section
          aria-label="Preview"
          className={cn(
            "bg-chatcn-bg-subtle border-chatcn-border/70 flex min-w-0 flex-col gap-2 border-t p-4",
            layout === "split" && "@2xl:border-s @2xl:border-t-0",
          )}
        >
          <div className="flex h-5 items-center justify-between gap-2">
            <h4 className="chatcn-text-12 text-chatcn-fg-subtle font-medium">Preview</h4>
            <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
              <span dir="ltr">{result.length.toLocaleString()} characters</span>
            </span>
          </div>
          <div className="chatcn-scroll -mx-1 max-h-[28rem] overflow-y-auto px-1">
            <Preview
              template={template}
              values={values}
              required={required}
              attempted={attempted}
              onFocusField={focusField}
            />
          </div>
        </section>
      </div>

      <div className="border-chatcn-border/70 flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t py-2 ps-4 pe-2">
        <p
          aria-live="polite"
          className={cn(
            "chatcn-text-13 min-w-0 flex-1 tabular-nums",
            attempted && missing.length > 0 ? "text-chatcn-red" : "text-chatcn-fg-subtle",
          )}
        >
          <span dir="ltr">{running ? "Running" : statusText}</span>
        </p>
        <span className="flex shrink-0 items-center gap-1">
          <CopyButton
            value={() => result}
            label="Copy prompt"
            size="sm"
            disabled={template === ""}
            className="pointer-coarse:h-11"
          >
            Copy
          </CopyButton>
          {onRun ? (
            <Button
              size="sm"
              variant="solid"
              disabled={locked}
              onClick={run}
              aria-keyshortcuts="Meta+Enter Control+Enter"
              className="min-w-[4.5rem] pe-1.5 pointer-coarse:h-11"
            >
              {running ? <Spinner /> : <PlayIcon />}
              {runLabel}
              <Kbd
                dir="ltr"
                className="bg-chatcn-primary-fg/15 text-chatcn-primary-fg/70 h-4 min-w-4 shadow-none"
              >
                {mod === "Ctrl" ? "Ctrl ↵" : "⌘↵"}
              </Kbd>
            </Button>
          ) : null}
        </span>
      </div>
    </div>
  )
}

export type { PromptTemplateProps, PromptVariable, PromptVariableOption }
export { PromptTemplate }
