"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CheckIcon, MinusIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ComparisonValue = string | number | boolean | null | undefined

interface ComparisonAttribute {
  key: string
  label: string
  /** How values render. `rating` reads as n / 5. Defaults to inferring from the values. */
  type?: "text" | "number" | "currency" | "boolean" | "rating"
  /** Marks the best value in the row. Numbers only. */
  better?: "higher" | "lower"
  unit?: string
  /** A short explanation under the label. */
  hint?: string
}

interface ComparisonOption {
  id: string
  name: string
  /** One line under the name: a plan, a vendor, a model id. */
  description?: string
  values?: Record<string, ComparisonValue>
  /** The option the agent recommends. Gets a quiet column fill and a label. */
  recommended?: boolean
}

interface ComparisonTableProps extends Omit<React.ComponentProps<"div">, "title" | "onSelect"> {
  title?: React.ReactNode
  description?: React.ReactNode
  options?: ComparisonOption[]
  attributes?: ComparisonAttribute[]
  currency?: string
  locale?: string
  /** Mark the best value in rows that set `better`. On by default. */
  markBest?: boolean
  /** Adds a choose button per option. The picked option shows as chosen. */
  onSelect?: (option: ComparisonOption) => void
  selectLabel?: (option: ComparisonOption) => string
  /** The chosen option id, once the user picked one. */
  selectedId?: string
  /** Expected option count while streaming, so columns are reserved. */
  expectedOptions?: number
  loading?: boolean
  streaming?: boolean
  footer?: React.ReactNode
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function inferType(attr: ComparisonAttribute, options: ComparisonOption[]) {
  if (attr.type) return attr.type
  const sample = options.map((o) => o.values?.[attr.key]).find((v) => v !== undefined && v !== null)
  if (typeof sample === "boolean") return "boolean"
  if (typeof sample === "number") return "number"
  return "text"
}

function bestIds(attr: ComparisonAttribute, options: ComparisonOption[]) {
  if (!attr.better) return new Set<string>()
  const nums = options
    .map((o) => ({ id: o.id, v: o.values?.[attr.key] }))
    .filter((x): x is { id: string; v: number } => typeof x.v === "number")
  if (nums.length < 2) return new Set<string>()
  const target =
    attr.better === "higher" ? Math.max(...nums.map((n) => n.v)) : Math.min(...nums.map((n) => n.v))
  const winners = nums.filter((n) => n.v === target)
  // A tie across every option is no signal.
  return winners.length === nums.length ? new Set<string>() : new Set(winners.map((w) => w.id))
}

function Cell({
  value,
  type,
  unit,
  currency,
  locale,
  pending,
}: {
  pending: boolean
  value: ComparisonValue
  type: NonNullable<ComparisonAttribute["type"]>
  unit?: string
  currency: string
  locale: string
}) {
  if (value === undefined && pending) {
    return (
      <span
        aria-hidden="true"
        className="bg-chatcn-fill rounded-chatcn-xs inline-block h-3 w-12 align-middle"
      />
    )
  }
  if (value === undefined || value === null || value === "")
    return <span className="text-chatcn-fg-subtle">-</span>
  if (type === "boolean" || typeof value === "boolean") {
    return value ? (
      <span className="text-chatcn-fg inline-flex items-center">
        <CheckIcon aria-hidden="true" className="size-4" />
        <span className="sr-only">Yes</span>
      </span>
    ) : (
      <span className="text-chatcn-fg-faint inline-flex items-center">
        <MinusIcon aria-hidden="true" className="size-4" />
        <span className="sr-only">No</span>
      </span>
    )
  }
  if (typeof value === "number") {
    const text =
      type === "currency"
        ? new Intl.NumberFormat(locale, {
            style: "currency",
            currency,
            minimumFractionDigits: 0,
            maximumFractionDigits: 2,
          }).format(value)
        : type === "rating"
          ? `${value.toFixed(1)}${NBSP}/${NBSP}5`
          : new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)
    return (
      <span className="tabular-nums">
        {text}
        {unit ? `${NBSP}${unit}` : null}
      </span>
    )
  }
  return <span className="text-pretty">{value}</span>
}

/* -------------------------------------------------------------------------------------------------
 * ComparisonTable
 * -----------------------------------------------------------------------------------------------*/

/**
 * Options side by side, one column each, attributes as rows. The best value in a row gets a check
 * and a heavier weight, and the recommended option a quiet column fill. On narrow screens the
 * attribute column stays put while options scroll.
 */
function ComparisonTable({
  title,
  description,
  options: optionsProp,
  attributes: attributesProp,
  currency = "USD",
  locale = "en-US",
  markBest = true,
  onSelect,
  selectLabel = (o) => `Choose ${o.name}`,
  selectedId,
  expectedOptions,
  loading = false,
  streaming = false,
  footer,
  variant = "card",
  className,
  ...props
}: ComparisonTableProps) {
  const options = React.useMemo(
    () => (optionsProp ?? []).filter((o) => o && typeof o.name === "string"),
    [optionsProp],
  )
  const attributes = React.useMemo(
    () => (attributesProp ?? []).filter((a) => a && typeof a.key === "string" && a.label),
    [attributesProp],
  )
  const pending = loading || (options.length === 0 && streaming)
  const placeholders = Math.max(0, (expectedOptions ?? (pending ? 3 : 0)) - options.length)
  const rows = attributes.length > 0 ? attributes : pending ? null : []
  const best = React.useMemo(
    () =>
      Object.fromEntries(
        attributes.map((a) => [a.key, markBest ? bestIds(a, options) : new Set<string>()]),
      ),
    [attributes, options, markBest],
  )
  const recommended = options.find((o) => o.recommended)
  // On a phone the options scroll under the pinned attribute column: the far edge fades while more
  // options hide behind it, and the table joins the tab order only when it actually scrolls.
  const scrollerRef = React.useRef<HTMLElement>(null)
  const [overflow, setOverflow] = React.useState({ scrolls: false, more: false, rtl: false })
  React.useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const measure = () => {
      const x = Math.abs(el.scrollLeft)
      const next = {
        scrolls: el.scrollWidth > el.clientWidth + 1,
        more: x + el.clientWidth < el.scrollWidth - 1,
        rtl: getComputedStyle(el).direction === "rtl",
      }
      setOverflow((prev) =>
        prev.scrolls === next.scrolls && prev.more === next.more && prev.rtl === next.rtl
          ? prev
          : next,
      )
    }
    measure()
    el.addEventListener("scroll", measure, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      el.removeEventListener("scroll", measure)
      ro.disconnect()
    }
  }, [options.length, placeholders])
  const fade = overflow.more
    ? `linear-gradient(to ${overflow.rtl ? "left" : "right"}, black calc(100% - 2rem), transparent)`
    : undefined
  const colClass = (o?: ComparisonOption) =>
    cn(
      "min-w-36 px-3 align-top",
      // The last column mirrors the attribute column's inset so the frame reads even on both sides.
      variant === "card" && "last:pe-4",
      o?.recommended && "bg-chatcn-alpha-100",
      o && selectedId === o.id && "bg-chatcn-alpha-200",
    )

  return (
    <div
      data-slot="comparison-table"
      aria-busy={pending || streaming || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col",
        variant === "card" && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden",
        className,
      )}
      {...props}
    >
      {title || description ? (
        <div
          className={cn("flex flex-col gap-0.5", variant === "card" ? "px-4 pt-4 pb-3" : "pb-3")}
        >
          {title ? <h3 className="font-medium text-balance">{title}</h3> : null}
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{description}</p>
          ) : null}
        </div>
      ) : null}

      <section
        ref={scrollerRef}
        data-overflow={overflow.more ? "end" : undefined}
        className="chatcn-scroll relative min-w-0 overflow-x-auto overscroll-x-contain"
        style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
        tabIndex={overflow.scrolls ? 0 : undefined}
        aria-label={typeof title === "string" ? title : "Comparison"}
      >
        <table className="chatcn-text-13 w-full border-separate border-spacing-0">
          {typeof title === "string" ? <caption className="sr-only">{title}</caption> : null}
          <thead>
            <tr>
              <th
                scope="col"
                className={cn(
                  "bg-chatcn-card sticky start-0 z-[1] w-40 min-w-32 text-start align-bottom font-normal",
                  variant === "card" ? "ps-4 pe-3" : "pe-3",
                )}
              >
                <span className="sr-only">Attribute</span>
              </th>
              {options.map((o) => (
                <th
                  key={o.id}
                  scope="col"
                  className={cn(
                    colClass(o),
                    "pt-3 pb-3 text-start font-normal",
                    o.recommended && "rounded-t-chatcn-md",
                  )}
                >
                  <span className="flex flex-col gap-0.5">
                    {o.recommended ? (
                      <span className="chatcn-text-12 text-chatcn-fg-muted font-medium">
                        Recommended
                      </span>
                    ) : recommended ? (
                      // Keeps names on one line across columns when one option carries the label.
                      <span aria-hidden="true" className="chatcn-text-12 invisible">
                        -
                      </span>
                    ) : null}
                    <span className="chatcn-text-14 text-chatcn-fg font-medium">{o.name}</span>
                    {o.description ? (
                      <span className="chatcn-text-12 text-chatcn-fg-subtle font-normal">
                        {o.description}
                      </span>
                    ) : null}
                  </span>
                </th>
              ))}
              {Array.from({ length: placeholders }, (_, i) => (
                <th key={`p${i}`} className={cn(colClass(), "pt-3 pb-3")}>
                  <span className={cn("flex flex-col gap-1.5", recommended && "pt-[18px]")}>
                    <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-20" />
                    <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-14" />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows === null
              ? [0, 1, 2, 3].map((r) => (
                  <tr key={r}>
                    <td
                      className={cn(
                        "border-chatcn-border border-t py-3",
                        variant === "card" ? "ps-4 pe-3" : "pe-3",
                      )}
                    >
                      <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-20" />
                    </td>
                    {Array.from({ length: options.length + placeholders }, (_, i) => (
                      <td
                        key={i}
                        className={cn(colClass(options[i]), "border-chatcn-border border-t py-3")}
                      >
                        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-14" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((attr) => {
                  const type = inferType(attr, options)
                  const winners = best[attr.key] ?? new Set<string>()
                  return (
                    <tr key={attr.key}>
                      <th
                        scope="row"
                        className={cn(
                          "bg-chatcn-card border-chatcn-border sticky start-0 z-[1] border-t py-2.5 text-start align-top font-normal",
                          variant === "card" ? "ps-4 pe-3" : "pe-3",
                        )}
                      >
                        <span className="text-chatcn-fg-muted block">{attr.label}</span>
                        {attr.hint ? (
                          <span className="chatcn-text-12 text-chatcn-fg-subtle block">
                            {attr.hint}
                          </span>
                        ) : null}
                      </th>
                      {options.map((o) => {
                        const isBest = winners.has(o.id)
                        return (
                          <td
                            key={o.id}
                            className={cn(
                              colClass(o),
                              "border-chatcn-border border-t py-2.5",
                              isBest ? "text-chatcn-fg font-medium" : "text-chatcn-fg",
                            )}
                          >
                            <span className="inline-flex min-h-5 items-center gap-1.5">
                              <Cell
                                value={o.values?.[attr.key]}
                                type={type}
                                unit={attr.unit}
                                currency={currency}
                                locale={locale}
                                pending={streaming || loading}
                              />
                              {isBest ? (
                                <span className="chatcn-text-12 text-chatcn-fg-subtle inline-flex items-center gap-0.5 font-normal">
                                  <CheckIcon
                                    aria-hidden="true"
                                    className="size-3"
                                    strokeWidth={2}
                                  />
                                  {attr.better === "lower" ? "Lowest" : "Highest"}
                                </span>
                              ) : null}
                            </span>
                          </td>
                        )
                      })}
                      {Array.from({ length: placeholders }, (_, i) => (
                        <td
                          key={`p${i}`}
                          aria-hidden="true"
                          className={cn(colClass(), "border-chatcn-border border-t py-2.5")}
                        >
                          <span className="flex min-h-5 items-center">
                            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-14" />
                          </span>
                        </td>
                      ))}
                    </tr>
                  )
                })}
            {onSelect && options.length > 0 ? (
              <tr>
                <td
                  className={cn(
                    "bg-chatcn-card border-chatcn-border sticky start-0 z-[1] border-t",
                    variant === "card" ? "ps-4 pe-3" : "pe-3",
                  )}
                />
                {options.map((o) => {
                  const chosen = selectedId === o.id
                  return (
                    <td
                      key={o.id}
                      className={cn(
                        colClass(o),
                        "border-chatcn-border border-t py-3",
                        o.recommended && "rounded-b-chatcn-md",
                      )}
                    >
                      <Button
                        size="sm"
                        variant={chosen || (!selectedId && o.recommended) ? "solid" : "outline"}
                        disabled={selectedId !== undefined && !chosen}
                        aria-pressed={chosen}
                        onClick={() => onSelect(o)}
                        className="w-full pointer-coarse:h-11"
                      >
                        {chosen ? (
                          <>
                            <CheckIcon />
                            Chosen
                          </>
                        ) : (
                          selectLabel(o)
                        )}
                      </Button>
                    </td>
                  )
                })}
                {Array.from({ length: placeholders }, (_, i) => (
                  <td
                    key={`p${i}`}
                    aria-hidden="true"
                    className={cn(colClass(), "border-chatcn-border border-t")}
                  />
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      {footer || recommended ? (
        <p
          className={cn(
            "chatcn-text-12 text-chatcn-fg-subtle text-pretty",
            variant === "card" ? "border-chatcn-border border-t px-4 py-3" : "pt-3",
          )}
        >
          {footer ?? `Recommended: ${recommended?.name}.`}
        </p>
      ) : null}
    </div>
  )
}

export type { ComparisonAttribute, ComparisonOption, ComparisonTableProps, ComparisonValue }
export { ComparisonTable }
