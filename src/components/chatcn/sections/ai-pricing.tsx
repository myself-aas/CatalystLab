"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  type ComparisonAttribute,
  type ComparisonOption,
  ComparisonTable,
} from "@/components/ui/chatcn/comparison-table"
import { UsageMeterItem } from "@/components/ui/chatcn/usage-meter"
import { CheckIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Data
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

type AiPricingBilling = "monthly" | "yearly"

interface AiPricingPlan {
  id: string
  name: string
  description: string
  /** Price per month. `yearly` is the monthly price when billed yearly. `null` for "Talk to us". */
  price: { monthly: number; yearly: number } | null
  /** What the price is per: "month", "seat / month". */
  per?: string
  /** Credits included every month. */
  credits: number
  /** Price of 1,000 extra credits. Omit when the plan stops at its limit. */
  overagePer1k?: number
  /** Model ids this plan can use. Omit for all models. */
  models?: string[]
  features: string[]
  cta: string
  recommended?: boolean
}

interface AiPricingModel {
  id: string
  name: string
  description: string
  /** Credits one agent run costs on this model. */
  creditsPerRun: number
  /** Extra rows for the comparison table, keyed like `attributes`. */
  values?: Record<string, string | number | boolean>
  recommended?: boolean
}

interface AiPricingSelection {
  plan: AiPricingPlan
  billing: AiPricingBilling
  runs: number
  model: AiPricingModel
}

const defaultPlans: AiPricingPlan[] = [
  {
    id: "hobby",
    name: "Hobby",
    description: "For side projects and trying it on a real repo.",
    price: { monthly: 0, yearly: 0 },
    credits: 300,
    models: ["fast"],
    features: ["Fast model", "1 project", "7 day run history", "Community support"],
    cta: "Start for free",
  },
  {
    id: "pro",
    name: "Pro",
    description: "For people who hand real work to agents every day.",
    price: { monthly: 24, yearly: 19 },
    credits: 6000,
    overagePer1k: 4,
    features: [
      "All models, including Deep",
      "Unlimited projects",
      "Bring your own API keys",
      "90 day run history",
      "Email support",
    ],
    cta: "Upgrade to Pro",
    recommended: true,
  },
  {
    id: "team",
    name: "Team",
    description: "For teams sharing agents, credits and approval rules.",
    price: { monthly: 40, yearly: 32 },
    per: "seat / month",
    credits: 25000,
    overagePer1k: 3,
    features: [
      "Everything in Pro",
      "Credits pooled across the team",
      "Approval policies per repo",
      "SSO and audit log",
      "Priority support",
    ],
    cta: "Start a team trial",
  },
]

const defaultModels: AiPricingModel[] = [
  {
    id: "fast",
    name: "Fast",
    description: "Triage, small edits",
    creditsPerRun: 1,
    values: { context: "128K tokens", time: 4, parallel: false, plans: "All plans" },
  },
  {
    id: "balanced",
    name: "Balanced",
    description: "Most coding work",
    creditsPerRun: 4,
    values: { context: "200K tokens", time: 12, parallel: true, plans: "Pro and Team" },
    recommended: true,
  },
  {
    id: "deep",
    name: "Deep",
    description: "Migrations, hard bugs",
    creditsPerRun: 12,
    values: { context: "1M tokens", time: 45, parallel: true, plans: "Pro and Team" },
  },
]

const defaultAttributes: ComparisonAttribute[] = [
  { key: "credits", label: "Credits per run", type: "number", better: "lower" },
  { key: "context", label: "Context window", type: "text" },
  { key: "time", label: "Typical run", type: "number", unit: "s", better: "lower" },
  { key: "parallel", label: "Parallel tool calls", type: "boolean" },
  { key: "plans", label: "Available on", type: "text" },
]

/* -------------------------------------------------------------------------------------------------
 * Pieces
 * -----------------------------------------------------------------------------------------------*/

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
  stackOnNarrow = false,
}: {
  label: string
  value: T
  onChange: (value: T) => void
  options: { value: T; label: React.ReactNode }[]
  className?: string
  /** Below `sm`, fill the row in equal columns and set each label over its detail. */
  stackOnNarrow?: boolean
}) {
  return (
    <fieldset
      className={cn(
        "rounded-chatcn-lg bg-chatcn-fill inline-flex shrink-0 gap-0.5 p-0.5",
        stackOnNarrow && "max-sm:grid max-sm:w-full max-sm:auto-cols-fr max-sm:grid-flow-col",
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "chatcn-focus rounded-chatcn-md chatcn-text-13 inline-flex h-8 items-center gap-1.5 px-3 font-medium whitespace-nowrap pointer-coarse:h-11",
              stackOnNarrow &&
                "max-sm:h-auto max-sm:min-h-11 max-sm:flex-col max-sm:justify-center max-sm:gap-0 max-sm:px-2 max-sm:py-1.5",
              "transition-[background-color,color,box-shadow] duration-150",
              on
                ? "bg-chatcn-card text-chatcn-fg shadow-chatcn-xs"
                : "text-chatcn-fg-muted hover:text-chatcn-fg",
            )}
          >
            {o.label}
          </button>
        )
      })}
    </fieldset>
  )
}

function RunsSlider({
  value,
  onChange,
  min,
  max,
  step,
  id,
}: {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step: number
  id: string
}) {
  const fill = `${((value - min) / (max - min)) * 100}%`
  return (
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-valuetext={`${value.toLocaleString("en-US")} runs a month`}
      style={{ "--fill": fill } as React.CSSProperties}
      className={cn(
        "chatcn-focus rounded-chatcn-sm h-6 w-full min-w-0 cursor-pointer appearance-none bg-transparent pointer-coarse:h-11",
        // WebKit and Blink: the filled part is a hard-stop gradient on the track.
        "[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full",
        "[&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--chatcn-fg)_var(--fill),var(--chatcn-fill-active)_var(--fill))]",
        "rtl:[&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_left,var(--chatcn-fg)_var(--fill),var(--chatcn-fill-active)_var(--fill))]",
        "[&::-webkit-slider-thumb]:bg-chatcn-card [&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full",
        "[&::-webkit-slider-thumb]:shadow-[0_0_0_1px_var(--chatcn-border-strong),0_1px_3px_oklch(0_0_0/0.18)]",
        "[&::-webkit-slider-thumb]:transition-[scale] [&::-webkit-slider-thumb]:duration-100 active:[&::-webkit-slider-thumb]:scale-110",
        // Firefox
        "[&::-moz-range-track]:bg-chatcn-fill-active [&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full",
        "[&::-moz-range-progress]:bg-chatcn-fg [&::-moz-range-progress]:h-1.5 [&::-moz-range-progress]:rounded-full",
        "[&::-moz-range-thumb]:bg-chatcn-card [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0",
        "[&::-moz-range-thumb]:shadow-[0_0_0_1px_var(--chatcn-border-strong),0_1px_3px_oklch(0_0_0/0.18)]",
        "forced-colors:appearance-auto",
      )}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * AiPricing
 * -----------------------------------------------------------------------------------------------*/

interface AiPricingProps extends Omit<React.ComponentProps<"section">, "title" | "onSelect"> {
  title?: React.ReactNode
  description?: React.ReactNode
  plans?: AiPricingPlan[]
  models?: AiPricingModel[]
  /** Rows of the model comparison. `credits` is filled from `creditsPerRun`. */
  attributes?: ComparisonAttribute[]
  /** ISO currency code. Default USD. */
  currency?: string
  locale?: string
  defaultBilling?: AiPricingBilling
  /** Starting point of the estimate, in agent runs a month. */
  defaultRuns?: number
  /** Range of the estimate slider. */
  runsRange?: { min: number; max: number; step: number }
  defaultModel?: string
  /** Called with the plan and the estimate when someone picks a plan. Wire your checkout here. */
  onSelectPlan?: (selection: AiPricingSelection) => void
  /** Small print under the section. */
  footer?: React.ReactNode
}

/**
 * Pricing for an agent product: plan columns with a live usage estimate in each, a monthly or
 * yearly switch, and the model comparison that explains what a run costs. Moving the estimate
 * fills every plan's meter, so people see where they land before they pay.
 */
function AiPricing({
  title = "Pricing that follows the work.",
  description = "Every plan includes credits. A run costs what its model costs, so you can see the bill before it arrives.",
  plans = defaultPlans,
  models = defaultModels,
  attributes = defaultAttributes,
  currency = "USD",
  locale = "en-US",
  defaultBilling = "yearly",
  defaultRuns = 1200,
  runsRange = { min: 50, max: 5000, step: 50 },
  defaultModel,
  onSelectPlan,
  footer = "Prices in US dollars, before tax. Credits reset on the 1st of each month and do not roll over. Cancel any time from settings.",
  className,
  ...props
}: AiPricingProps) {
  const [billing, setBilling] = React.useState<AiPricingBilling>(defaultBilling)
  const [runs, setRuns] = React.useState(defaultRuns)
  const [modelId, setModelId] = React.useState(
    defaultModel ?? models.find((m) => m.recommended)?.id ?? models[0]?.id ?? "",
  )
  const sliderId = React.useId()
  const headingId = React.useId()

  const model = models.find((m) => m.id === modelId) ?? models[0]
  const usage = model ? runs * model.creditsPerRun : 0
  const money = React.useMemo(
    () => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }),
    [locale, currency],
  )
  const num = (n: number) => n.toLocaleString(locale)
  const canUse = (plan: AiPricingPlan) =>
    !plan.models || (model ? plan.models.includes(model.id) : false)
  // The cheapest plan that runs the chosen model without going over its credits.
  const fit = plans
    .filter((p) => p.price && canUse(p) && usage <= p.credits)
    .sort((a, b) => (a.price?.monthly ?? 0) - (b.price?.monthly ?? 0))[0]

  const options: ComparisonOption[] = models.map((m) => ({
    id: m.id,
    name: m.name,
    description: m.description,
    recommended: m.recommended,
    values: { credits: m.creditsPerRun, ...m.values },
  }))

  return (
    <section
      aria-labelledby={headingId}
      data-slot="ai-pricing"
      className={cn("bg-chatcn-bg text-chatcn-fg w-full", className)}
      {...props}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 py-20 md:px-8 lg:py-28">
        <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
          <div className="flex max-w-[36rem] flex-col gap-4">
            <h2
              id={headingId}
              className="chatcn-text-32 sm:chatcn-text-40 font-semibold text-balance"
            >
              {title}
            </h2>
            <p className="chatcn-text-16 sm:chatcn-text-18 text-chatcn-fg-muted text-pretty">
              {description}
            </p>
          </div>
          <Segmented
            label="Billing period"
            value={billing}
            onChange={setBilling}
            className="self-start lg:self-end"
            options={[
              { value: "monthly", label: "Monthly" },
              {
                value: "yearly",
                label: (
                  <>
                    Yearly
                    <span className="text-chatcn-fg-subtle font-normal">Save 20%</span>
                  </>
                ),
              },
            ]}
          />
        </header>

        <div className="flex flex-col gap-3">
          <div className="rounded-chatcn-xl shadow-chatcn-border flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:gap-8">
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <label htmlFor={sliderId} className="chatcn-text-14 text-chatcn-fg font-medium">
                  Estimate your month
                </label>
                <span className="chatcn-text-14 text-chatcn-fg whitespace-nowrap tabular-nums">
                  {num(runs)} runs
                  <span className="text-chatcn-fg-subtle">
                    {" "}
                    · {num(usage)}
                    {NBSP}credits
                  </span>
                </span>
              </div>
              <RunsSlider
                id={sliderId}
                value={runs}
                onChange={setRuns}
                min={runsRange.min}
                max={runsRange.max}
                step={runsRange.step}
              />
            </div>
            <div className="flex flex-col gap-2 lg:items-end">
              <span className="chatcn-text-12 text-chatcn-fg-subtle lg:hidden">Model</span>
              <Segmented
                label="Model"
                stackOnNarrow
                value={modelId}
                onChange={setModelId}
                options={models.map((m) => ({
                  value: m.id,
                  label: (
                    <>
                      {m.name}
                      <span className="text-chatcn-fg-subtle font-normal tabular-nums">
                        {m.creditsPerRun}
                        {NBSP}cr
                      </span>
                    </>
                  ),
                }))}
              />
            </div>
          </div>
        </div>

        <ul className="rounded-chatcn-2xl shadow-chatcn-border grid grid-cols-[minmax(0,1fr)] lg:grid-cols-3">
          {plans.map((plan, i) => {
            const price = plan.price ? plan.price[billing] : null
            const usable = canUse(plan)
            const over = usage > plan.credits
            const extra =
              over && plan.overagePer1k
                ? Math.ceil((usage - plan.credits) / 1000) * plan.overagePer1k
                : 0
            return (
              <li
                key={plan.id}
                data-recommended={plan.recommended || undefined}
                className={cn(
                  "flex min-w-0 flex-col gap-6 p-6 sm:p-7",
                  i > 0 && "border-chatcn-border max-lg:border-t lg:border-s",
                  // Raised only beside its neighbours. Stacked on a phone it stays a row of the
                  // list, so no card sits inside the card and every edge keeps its hairline.
                  plan.recommended &&
                    "bg-chatcn-card lg:shadow-chatcn-md lg:rounded-chatcn-xl relative lg:-my-2 lg:border-transparent lg:py-9",
                  plans[i - 1]?.recommended && "lg:border-transparent",
                )}
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex min-h-6 items-center justify-between gap-3">
                    <h3 className="chatcn-text-16 font-semibold">{plan.name}</h3>
                    {fit?.id === plan.id ? (
                      <span className="chatcn-text-12 text-chatcn-fg inline-flex items-center gap-1 font-medium">
                        <CheckIcon aria-hidden="true" className="size-3.5" strokeWidth={2} />
                        Fits your estimate
                      </span>
                    ) : plan.recommended ? (
                      <span className="chatcn-text-12 text-chatcn-fg-muted">Most popular</span>
                    ) : null}
                  </div>
                  <p className="chatcn-text-14 text-chatcn-fg-muted min-h-[2lh] text-pretty">
                    {plan.description}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <p className="flex items-baseline gap-1.5">
                    <span className="chatcn-text-40 font-semibold tabular-nums">
                      {price === null ? "Custom" : money.format(price)}
                    </span>
                    {price !== null && price > 0 ? (
                      <span className="chatcn-text-14 text-chatcn-fg-subtle">
                        per {plan.per ?? "month"}
                      </span>
                    ) : null}
                  </p>
                  <p className="chatcn-text-13 text-chatcn-fg-subtle tabular-nums">
                    {price === 0
                      ? "Free forever"
                      : price === null
                        ? "Billed by contract"
                        : billing === "yearly"
                          ? `${money.format(price * 12)} billed yearly`
                          : "Billed monthly"}
                  </p>
                </div>

                <Button
                  variant={plan.recommended ? "solid" : "outline"}
                  size="lg"
                  className="w-full pointer-coarse:h-11"
                  onClick={() => model && onSelectPlan?.({ plan, billing, runs, model })}
                >
                  {plan.cta}
                </Button>

                <div className="border-chatcn-border flex min-h-[5.75rem] flex-col justify-center border-y py-4">
                  {usable ? (
                    <UsageMeterItem
                      label="Your estimate"
                      used={usage}
                      limit={plan.credits}
                      unit="credits"
                      format={num}
                      resetLabel={over ? undefined : `${num(plan.credits)} included`}
                      overage={
                        over && plan.overagePer1k
                          ? `${num(usage - plan.credits)} over, about ${money.format(extra)} extra`
                          : undefined
                      }
                    />
                  ) : (
                    <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                      {model?.name} is not on {plan.name}. It runs on{" "}
                      {plans
                        .filter((p) => canUse(p))
                        .map((p) => p.name)
                        .join(" and ")}
                      .
                    </p>
                  )}
                </div>

                <ul className="flex flex-col gap-2.5">
                  {plan.features.map((f) => (
                    <li
                      key={f}
                      className="chatcn-text-14 text-chatcn-fg-muted flex items-start gap-2.5"
                    >
                      <CheckIcon
                        aria-hidden="true"
                        className="text-chatcn-fg mt-[3px] size-3.5 shrink-0"
                        strokeWidth={2}
                      />
                      {f}
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>

        <div className="flex flex-col gap-4 pt-6">
          <div className="flex max-w-[40rem] flex-col gap-2">
            <h3 className="chatcn-text-20 font-semibold">What a run costs</h3>
            <p className="chatcn-text-15 text-chatcn-fg-muted text-pretty">
              One run is one task handed to the agent, from the first read to the final answer. Pick
              the model per task; credits are only spent when a run finishes.
            </p>
          </div>
          <ComparisonTable
            title="Models"
            options={options}
            attributes={attributes}
            currency={currency}
            locale={locale}
            footer={`${models.find((m) => m.recommended)?.name ?? "Balanced"} is the default for new projects. Change it per run from the model picker.`}
          />
        </div>

        {footer ? (
          <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-[60ch] text-pretty">{footer}</p>
        ) : null}
      </div>
    </section>
  )
}

export type { AiPricingBilling, AiPricingModel, AiPricingPlan, AiPricingProps, AiPricingSelection }
export { AiPricing, defaultModels as aiPricingModels, defaultPlans as aiPricingPlans }
