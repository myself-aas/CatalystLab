"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ProportionBar } from "@/components/ui/chatcn/chart"
import { RotateCcwIcon, SendIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type CalculatorFormat = "number" | "currency" | "percent" | "integer"

interface CalculatorInput {
  name: string
  label: string
  min: number
  max: number
  step?: number
  defaultValue?: number
  /** `percent` shows the raw number with a % sign: 4.5 reads 4.5%. */
  format?: CalculatorFormat
  unit?: string
  hint?: string
}

interface CalculatorOutput {
  name: string
  label: string
  /**
   * Arithmetic over input names and earlier outputs: `principal * (1 + rate / 100) ^ years`.
   * Supports + - * / % ^, parentheses and min, max, round, floor, ceil, abs, sqrt, pow, log, exp.
   */
  formula?: string
  format?: CalculatorFormat
  unit?: string
  /** The headline result. The first output is primary when none is marked. */
  primary?: boolean
  hint?: string
  /** Computed for later formulas and the breakdown, but not listed (avoids showing a part twice). */
  hidden?: boolean
}

interface CalculatorBreakdown {
  label: string
  formula: string
}

type CalculatorValues = Record<string, number>

interface CalculatorWidgetProps extends Omit<React.ComponentProps<"div">, "title" | "onSubmit"> {
  title?: React.ReactNode
  description?: React.ReactNode
  inputs?: CalculatorInput[]
  outputs?: CalculatorOutput[]
  /** Parts of a whole, drawn as a proportion bar under the results. */
  breakdown?: CalculatorBreakdown[]
  /** Compute results in code instead of formulas. Wins over `formula` for the keys it returns. */
  compute?: (values: CalculatorValues) => CalculatorValues
  values?: CalculatorValues
  defaultValues?: CalculatorValues
  onValuesChange?: (values: CalculatorValues) => void
  /** Adds a button that sends the current numbers back to the agent. */
  onSubmit?: (values: CalculatorValues, results: CalculatorValues) => void
  submitLabel?: string
  currency?: string
  locale?: string
  streaming?: boolean
  loading?: boolean
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Formula evaluation: a small recursive descent parser. No eval, no globals.
 * -----------------------------------------------------------------------------------------------*/

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  round: (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d,
  floor: Math.floor,
  ceil: Math.ceil,
  abs: Math.abs,
  sqrt: Math.sqrt,
  pow: Math.pow,
  log: Math.log,
  exp: Math.exp,
}

type Token = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string }

function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i] as string
    if (/\s/.test(c)) {
      i++
    } else if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i))
      if (!m) throw new Error(`Unexpected "${c}"`)
      out.push({ t: "num", v: Number(m[0]) })
      i += m[0].length
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i)) as RegExpExecArray
      out.push({ t: "id", v: m[0] })
      i += m[0].length
    } else if ("+-*/%^(),".includes(c)) {
      out.push({ t: "op", v: c })
      i++
    } else {
      throw new Error(`Unexpected "${c}"`)
    }
  }
  return out
}

/** Evaluates an arithmetic formula against named values. Throws on syntax errors or unknown names. */
function evaluateFormula(formula: string, scope: Record<string, number>): number {
  const tokens = tokenize(formula)
  let pos = 0
  const peek = () => tokens[pos]
  const take = (v?: string) => {
    const tok = tokens[pos]
    if (!tok || (v !== undefined && tok.v !== v)) throw new Error(`Expected "${v ?? "value"}"`)
    pos++
    return tok
  }
  const expr = (): number => {
    let left = term()
    while (peek()?.t === "op" && (peek()?.v === "+" || peek()?.v === "-")) {
      const op = take().v
      const right = term()
      left = op === "+" ? left + right : left - right
    }
    return left
  }
  const term = (): number => {
    let left = unary()
    while (peek()?.t === "op" && ["*", "/", "%"].includes(peek()?.v as string)) {
      const op = take().v
      const right = unary()
      left = op === "*" ? left * right : op === "/" ? left / right : left % right
    }
    return left
  }
  const unary = (): number => {
    if (peek()?.t === "op" && peek()?.v === "-") {
      take()
      return -unary()
    }
    if (peek()?.t === "op" && peek()?.v === "+") {
      take()
      return unary()
    }
    return power()
  }
  const power = (): number => {
    const base = atom()
    if (peek()?.t === "op" && peek()?.v === "^") {
      take()
      return base ** unary()
    }
    return base
  }
  const atom = (): number => {
    const tok = take()
    if (tok.t === "num") return tok.v
    if (tok.t === "id") {
      if (peek()?.t === "op" && peek()?.v === "(") {
        const fn = FUNCTIONS[tok.v]
        if (!fn) throw new Error(`Unknown function "${tok.v}"`)
        take("(")
        const args: number[] = []
        if (peek()?.v !== ")") {
          args.push(expr())
          while (peek()?.v === ",") {
            take(",")
            args.push(expr())
          }
        }
        take(")")
        return fn(...args)
      }
      if (tok.v === "PI") return Math.PI
      if (!(tok.v in scope)) throw new Error(`Unknown name "${tok.v}"`)
      return scope[tok.v] as number
    }
    if (tok.v === "(") {
      const v = expr()
      take(")")
      return v
    }
    throw new Error(`Unexpected "${tok.v}"`)
  }
  const value = expr()
  if (pos < tokens.length) throw new Error(`Unexpected "${tokens[pos]?.v}"`)
  return value
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function formatNumber(
  value: number,
  format: CalculatorFormat = "number",
  {
    currency = "USD",
    locale = "en-US",
    unit,
  }: { currency?: string; locale?: string; unit?: string } = {},
) {
  if (!Number.isFinite(value)) return "-"
  let text: string
  if (format === "currency") {
    text = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2,
    }).format(value)
  } else if (format === "percent") {
    text = `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)}%`
  } else if (format === "integer") {
    text = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
  } else {
    text = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)
  }
  return unit ? `${text}${NBSP}${unit}` : text
}

function clamp(v: number, input: CalculatorInput) {
  const step = input.step ?? 1
  const snapped = Math.round((v - input.min) / step) * step + input.min
  return Math.min(input.max, Math.max(input.min, Number(snapped.toFixed(10))))
}

/* -------------------------------------------------------------------------------------------------
 * Slider: a native range input over a drawn track, so keyboard, touch and RTL stay native.
 * -----------------------------------------------------------------------------------------------*/

function CalculatorSlider({
  input,
  value,
  id,
  onChange,
  valueText,
  disabled,
}: {
  input: CalculatorInput
  value: number
  id: string
  onChange: (v: number) => void
  valueText: string
  disabled?: boolean
}) {
  const pct = ((value - input.min) / (input.max - input.min || 1)) * 100
  return (
    <span className="group/slider relative flex h-6 items-center pointer-coarse:h-11">
      <span aria-hidden="true" className="bg-chatcn-gray-300 absolute inset-x-0 h-1 rounded-full" />
      <span
        aria-hidden="true"
        className="bg-chatcn-accent absolute start-0 h-1 rounded-full"
        style={{ width: `${pct}%` }}
      />
      <span
        aria-hidden="true"
        className={cn(
          "bg-chatcn-card shadow-chatcn-sm absolute size-4 rounded-full",
          "ease-chatcn-out transition-[scale,box-shadow] duration-150",
          "group-has-[:focus-visible]/slider:outline-chatcn-accent group-has-[:active]/slider:scale-110 group-has-[:focus-visible]/slider:outline-2 group-has-[:focus-visible]/slider:outline-offset-2",
          "dark:shadow-chatcn-border dark:bg-chatcn-fg",
        )}
        style={{ insetInlineStart: `calc(${pct}% - ${(pct / 100) * 16}px)` }}
      />
      <input
        id={id}
        type="range"
        min={input.min}
        max={input.max}
        step={input.step ?? 1}
        value={value}
        disabled={disabled}
        aria-valuetext={valueText}
        onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 m-0 w-full cursor-pointer appearance-none opacity-0 disabled:cursor-default"
      />
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CalculatorWidget
 * -----------------------------------------------------------------------------------------------*/

function useResults(
  inputs: CalculatorInput[],
  outputs: CalculatorOutput[],
  breakdown: CalculatorBreakdown[],
  values: CalculatorValues,
  compute?: CalculatorWidgetProps["compute"],
) {
  return React.useMemo(() => {
    const scope: Record<string, number> = {}
    for (const input of inputs)
      scope[input.name] = values[input.name] ?? input.defaultValue ?? input.min
    const computed = compute ? compute({ ...scope }) : {}
    const results: CalculatorValues = {}
    const errors: Record<string, string> = {}
    // Outputs may reference each other in any order (a total listed before its parts), so
    // evaluate in passes until nothing new resolves.
    let pending = outputs
    for (let pass = 0; pass <= outputs.length && pending.length > 0; pass++) {
      const next: CalculatorOutput[] = []
      for (const out of pending) {
        if (out.name in computed) {
          results[out.name] = computed[out.name] as number
        } else if (out.formula) {
          try {
            results[out.name] = evaluateFormula(out.formula, scope)
            delete errors[out.name]
          } catch (err) {
            errors[out.name] = err instanceof Error ? err.message : "Invalid formula"
            next.push(out)
          }
        }
        if (out.name in results) scope[out.name] = results[out.name] as number
      }
      if (next.length === pending.length) break
      pending = next
    }
    const parts = breakdown.flatMap((b) => {
      try {
        return [{ label: b.label, value: evaluateFormula(b.formula, scope) }]
      } catch {
        return []
      }
    })
    return { results, errors, parts }
  }, [inputs, outputs, breakdown, values, compute])
}

/**
 * A small interactive tool inside an answer: sliders and number fields on one side, live results
 * on the other. Formulas come from the spec and run through a tiny arithmetic parser.
 */
function CalculatorWidget({
  title,
  description,
  inputs: inputsProp,
  outputs: outputsProp,
  breakdown: breakdownProp,
  compute,
  values: valuesProp,
  defaultValues,
  onValuesChange,
  onSubmit,
  submitLabel = "Use these numbers",
  currency,
  locale,
  streaming = false,
  loading = false,
  variant = "card",
  className,
  ...props
}: CalculatorWidgetProps) {
  const inputs = React.useMemo(
    () =>
      (inputsProp ?? []).filter(
        (i) =>
          i && typeof i.name === "string" && typeof i.min === "number" && typeof i.max === "number",
      ),
    [inputsProp],
  )
  const outputs = React.useMemo(
    () => (outputsProp ?? []).filter((o) => o && typeof o.name === "string" && o.label),
    [outputsProp],
  )
  const breakdown = React.useMemo(
    () => (breakdownProp ?? []).filter((b) => b?.label && typeof b.formula === "string"),
    [breakdownProp],
  )
  const [state, setState] = React.useState<CalculatorValues>(() => ({ ...defaultValues }))
  const values = valuesProp ?? state
  const inputValue = (input: CalculatorInput) =>
    values[input.name] ?? input.defaultValue ?? input.min
  const set = (name: string, v: number) => {
    const next = { ...values, [name]: v }
    if (valuesProp === undefined) setState(next)
    onValuesChange?.(next)
  }
  const { results, errors, parts } = useResults(inputs, outputs, breakdown, values, compute)
  const primary = outputs.find((o) => o.primary) ?? outputs[0]
  const rest = outputs.filter((o) => o !== primary && !o.hidden)
  const id = React.useId()
  const pending = loading || (streaming && inputs.length === 0)
  const fmt = (v: number, f?: CalculatorFormat, unit?: string) =>
    formatNumber(v, f, { currency, locale, unit })
  const changed = inputs.some(
    (i) =>
      values[i.name] !== undefined &&
      values[i.name] !== (defaultValues?.[i.name] ?? i.defaultValue),
  )

  // Announce the headline once the user stops adjusting, not on every slider step.
  const [announced, setAnnounced] = React.useState("")
  const primaryText =
    primary && primary.name in results
      ? fmt(results[primary.name] as number, primary.format, primary.unit)
      : ""
  React.useEffect(() => {
    if (!primary || !primaryText) return
    const t = window.setTimeout(() => setAnnounced(`${primary.label}: ${primaryText}`), 700)
    return () => window.clearTimeout(t)
  }, [primary, primaryText])

  const isCard = variant === "card"

  return (
    <div
      data-slot="calculator-widget"
      aria-busy={pending || streaming || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col",
        isCard && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm",
        className,
      )}
      {...props}
    >
      {title || description ? (
        <div className={cn("flex items-start gap-3", isCard ? "px-4 pt-4" : "")}>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {title ? <h3 className="font-medium text-balance">{title}</h3> : null}
            {description ? (
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{description}</p>
            ) : null}
          </div>
          {changed ? (
            <Button
              size="xs"
              onClick={() => {
                const next = { ...defaultValues }
                if (valuesProp === undefined) setState(next)
                onValuesChange?.(next)
              }}
              className="-me-1 shrink-0 pointer-coarse:h-11"
            >
              <RotateCcwIcon />
              Reset
            </Button>
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          "grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]",
          isCard ? "p-4" : "py-4",
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {pending
            ? [0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" className="flex flex-col gap-2.5">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-28" />
                  <span className="bg-chatcn-fill h-1 w-full rounded-full" />
                </div>
              ))
            : inputs.map((input) => {
                const value = inputValue(input)
                const text = fmt(value, input.format, input.unit)
                return (
                  <div
                    key={input.name}
                    data-slot="calculator-input"
                    className="flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor={`${id}-${input.name}`}
                        className="chatcn-text-13 text-chatcn-fg-muted font-medium"
                      >
                        {input.label}
                      </label>
                      <NumberField
                        input={input}
                        value={value}
                        onCommit={(v) => set(input.name, clamp(v, input))}
                        label={input.label}
                        currency={currency}
                        locale={locale}
                      />
                    </div>
                    <CalculatorSlider
                      id={`${id}-${input.name}`}
                      input={input}
                      value={value}
                      valueText={text}
                      onChange={(v) => set(input.name, v)}
                    />
                    <div
                      className="chatcn-text-12 text-chatcn-fg-subtle flex justify-between tabular-nums"
                      aria-hidden="true"
                    >
                      <span>{fmt(input.min, input.format, input.unit)}</span>
                      {input.hint ? <span className="truncate px-2">{input.hint}</span> : null}
                      <span>{fmt(input.max, input.format, input.unit)}</span>
                    </div>
                  </div>
                )
              })}
        </div>

        <div
          className="bg-chatcn-inset rounded-chatcn-md flex min-w-0 flex-col gap-4 p-4"
          data-slot="calculator-results"
        >
          {primary ? (
            <div className="flex flex-col gap-0.5">
              <span className="chatcn-text-13 text-chatcn-fg-subtle">{primary.label}</span>
              {primary.name in results ? (
                <span className="chatcn-text-32 text-chatcn-fg font-semibold tracking-tight tabular-nums">
                  {primaryText}
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="bg-chatcn-fill rounded-chatcn-xs my-2 block h-7 w-36"
                />
              )}
              {errors[primary.name] ? (
                <span className="chatcn-text-12 text-chatcn-red">
                  Formula error: {errors[primary.name]}
                </span>
              ) : primary.hint ? (
                <span className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">
                  {primary.hint}
                </span>
              ) : null}
            </div>
          ) : (
            <span aria-hidden="true" className="bg-chatcn-fill rounded-chatcn-xs block h-16 w-40" />
          )}

          {rest.length > 0 ? (
            <dl className="border-chatcn-border flex flex-col gap-1.5 border-t pt-3">
              {rest.map((o) => (
                <div
                  key={o.name}
                  className="chatcn-text-13 flex items-baseline justify-between gap-3"
                >
                  <dt className="text-chatcn-fg-subtle">{o.label}</dt>
                  <dd className="text-chatcn-fg font-medium tabular-nums">
                    {o.name in results ? (
                      fmt(results[o.name] as number, o.format, o.unit)
                    ) : errors[o.name] ? (
                      <span className="text-chatcn-red font-normal">Formula error</span>
                    ) : (
                      <span className="text-chatcn-fg-subtle">-</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {parts.length > 1 ? (
            <ProportionBar
              items={parts}
              size={8}
              format={(v) => fmt(v, primary?.format === "currency" ? "currency" : "number")}
              className="mt-auto [&_ul]:grid-cols-1"
            />
          ) : null}
        </div>
      </div>

      {onSubmit ? (
        <div
          className={cn(
            "flex justify-end",
            isCard ? "border-chatcn-border border-t px-4 py-3" : "",
          )}
        >
          <Button
            size="sm"
            variant="outline"
            disabled={streaming || pending}
            onClick={() =>
              onSubmit(
                { ...Object.fromEntries(inputs.map((i) => [i.name, inputValue(i)])) },
                results,
              )
            }
            className="pointer-coarse:h-11"
          >
            <SendIcon />
            {submitLabel}
          </Button>
        </div>
      ) : null}

      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {announced}
      </span>
    </div>
  )
}

/** Exact entry next to the slider. Commits on blur or Enter and snaps to the step and range. */
function NumberField({
  input,
  value,
  onCommit,
  label,
  currency = "USD",
  locale = "en-US",
}: {
  input: CalculatorInput
  value: number
  onCommit: (v: number) => void
  label: string
  currency?: string
  locale?: string
}) {
  const [draft, setDraft] = React.useState<string | null>(null)
  const prefix =
    input.format === "currency"
      ? (new Intl.NumberFormat(locale, { style: "currency", currency })
          .formatToParts(0)
          .find((p) => p.type === "currency")?.value ?? "")
      : ""
  const suffix = input.format === "percent" ? "%" : input.unit ? input.unit : ""
  const commit = () => {
    if (draft === null) return
    const n = Number(draft.replace(/[^0-9.-]/g, ""))
    if (draft.trim() !== "" && Number.isFinite(n)) onCommit(n)
    setDraft(null)
  }
  return (
    <span
      className={cn(
        // One width for every field, with or without a prefix or suffix, so the column lines up.
        "rounded-chatcn-sm bg-chatcn-card shadow-chatcn-xs inline-flex h-7 w-24 shrink-0 items-center gap-0.5 px-2 pointer-coarse:h-11",
        "focus-within:shadow-chatcn-input-focus ease-chatcn-standard transition-shadow duration-150",
      )}
    >
      {prefix ? <span className="chatcn-text-13 text-chatcn-fg-subtle">{prefix}</span> : null}
      <input
        aria-label={label}
        inputMode="decimal"
        value={draft ?? new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(value)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) commit()
          if (e.key === "Escape") setDraft(null)
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault()
            onCommit(clamp(value + (e.key === "ArrowUp" ? 1 : -1) * (input.step ?? 1), input))
          }
        }}
        className="chatcn-text-13 text-chatcn-fg min-w-0 flex-1 bg-transparent text-end font-medium tabular-nums outline-none"
      />
      {suffix ? <span className="chatcn-text-13 text-chatcn-fg-subtle">{suffix}</span> : null}
    </span>
  )
}

export type {
  CalculatorBreakdown,
  CalculatorFormat,
  CalculatorInput,
  CalculatorOutput,
  CalculatorValues,
  CalculatorWidgetProps,
}
export { CalculatorWidget, evaluateFormula }
