"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import { Select } from "@base-ui/react/select"
import * as React from "react"
import {
  type AspectRatioOption,
  AspectRatioPicker,
} from "@/components/ui/chatcn/aspect-ratio-picker"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { popupMotion, popupSurface } from "@/components/ui/chatcn/popover"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  Dice5Icon,
  LockIcon,
  UnlockIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface GenerationSettingsValue {
  /** Model id from `models`. */
  model: string
  /** Images per run, 1 to 4. */
  count: number
  /** `"W:H"`: a preset such as `"16:9"`, or a custom size in px such as `"1536:1024"`. */
  aspectRatio: string
  /** Sampling steps. */
  steps: number
  /** Guidance scale (CFG): how closely the image follows the prompt. */
  guidance: number
  seed: number
  /** Reuse `seed` on every run. When false, each run draws a new seed. */
  seedLocked: boolean
  /** What to keep out of the image. */
  negativePrompt: string
}

interface GenerationModel {
  id: string
  label: string
  /** Short facts after the name in the list, for example "Fast, 4 steps". */
  description?: string
  disabled?: boolean
}

interface SliderRange {
  min: number
  max: number
  step: number
}

interface GenerationSettingsProps
  extends Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "title"> {
  models: GenerationModel[]
  value?: GenerationSettingsValue
  /** Any fields left out fall back to the defaults. */
  defaultValue?: Partial<GenerationSettingsValue>
  onValueChange?: (value: GenerationSettingsValue) => void
  /** Locks every control, for example while an image is generating. */
  disabled?: boolean
  /** Shows why the controls are locked. Implies `disabled`. */
  generating?: boolean
  /** Default 1 to 50, step 1. */
  stepsRange?: SliderRange
  /** Default 1 to 20, step 0.5. */
  guidanceRange?: SliderRange
  /** Default 400. */
  negativePromptMax?: number
  /** Presets for the aspect ratio picker. */
  aspectRatioOptions?: Array<string | AspectRatioOption>
  advancedOpen?: boolean
  defaultAdvancedOpen?: boolean
  onAdvancedOpenChange?: (open: boolean) => void
  /** Heading. Default "Image settings". `null` hides the header. */
  title?: React.ReactNode | null
  /** Shows Reset when the value differs from the defaults. Default true. */
  resettable?: boolean
  /** `card` sits on the canvas; `plain` sits inside a surface you already have. Default `card`. */
  variant?: "card" | "plain"
}

const SEED_MAX = 4294967295

const DEFAULTS: Omit<GenerationSettingsValue, "model"> = {
  count: 1,
  aspectRatio: "1:1",
  steps: 28,
  guidance: 7,
  seed: 1,
  seedLocked: false,
  negativePrompt: "",
}

const randomSeed = () => Math.floor(Math.random() * SEED_MAX)

function sameSettings(a: GenerationSettingsValue, b: GenerationSettingsValue) {
  return (Object.keys(a) as Array<keyof GenerationSettingsValue>).every((k) =>
    k === "seed" && !a.seedLocked && !b.seedLocked ? true : a[k] === b[k],
  )
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

/** One labelled row: label at the start, control at the end. */
function Row({
  label,
  htmlFor,
  id,
  children,
}: {
  label: string
  htmlFor?: string
  id?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-4">
      {htmlFor ? (
        <label id={id} htmlFor={htmlFor} className="chatcn-text-13 text-chatcn-fg-muted shrink-0">
          {label}
        </label>
      ) : (
        <span id={id} className="chatcn-text-13 text-chatcn-fg-muted shrink-0">
          {label}
        </span>
      )}
      <div className="flex min-w-0 justify-end">{children}</div>
    </div>
  )
}

function ModelSelect({
  id,
  labelId,
  models,
  value,
  onChange,
  disabled,
}: {
  id: string
  labelId: string
  models: GenerationModel[]
  value: string
  onChange: (id: string) => void
  disabled?: boolean
}) {
  const items = models.map((m) => ({ value: m.id, label: m.label }))
  return (
    <Select.Root
      items={items}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next)
      }}
      disabled={disabled}
    >
      <Select.Trigger
        id={id}
        aria-labelledby={labelId}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "w-48 max-w-full justify-between ps-2.5 pe-1.5 font-normal pointer-coarse:h-11",
          "data-[popup-open]:bg-chatcn-fill-hover",
        )}
      >
        <Select.Value className="text-chatcn-fg min-w-0 truncate" />
        <Select.Icon className="text-chatcn-fg-subtle flex">
          <ChevronsUpDownIcon className="size-3.5" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          side="bottom"
          align="end"
          sideOffset={6}
          alignItemWithTrigger={false}
          className="z-50 outline-none"
        >
          <Select.Popup
            className={cn(
              popupSurface,
              popupMotion,
              "chatcn-scroll min-w-(--anchor-width) overflow-auto p-1",
            )}
          >
            <Select.List className="outline-none">
              {models.map((m) => (
                <Select.Item
                  key={m.id}
                  value={m.id}
                  disabled={m.disabled}
                  label={m.label}
                  className={cn(
                    "rounded-chatcn-sm chatcn-text-13 grid min-h-8 cursor-default grid-cols-[1fr_1rem] items-center gap-x-3 gap-y-0.5 py-1.5 ps-2 pe-2 outline-none select-none",
                    "data-[highlighted]:bg-chatcn-fill-hover data-[disabled]:opacity-50 pointer-coarse:min-h-11",
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <Select.ItemText className="text-chatcn-fg truncate">{m.label}</Select.ItemText>
                    {m.description ? (
                      <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
                        {m.description}
                      </span>
                    ) : null}
                  </span>
                  <Select.ItemIndicator className="text-chatcn-accent col-start-2 row-start-1 flex">
                    <CheckIcon className="size-3.5" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}

/** 1 to 4 as a segmented radio group. */
function CountPicker({
  labelId,
  value,
  onChange,
  disabled,
}: {
  labelId: string
  value: number
  onChange: (n: number) => void
  disabled?: boolean
}) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])
  const counts = [1, 2, 3, 4]
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      aria-disabled={disabled || undefined}
      onKeyDown={(event) => {
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
        const delta: Record<string, number> = {
          ArrowRight: rtl ? -1 : 1,
          ArrowLeft: rtl ? 1 : -1,
          ArrowDown: 1,
          ArrowUp: -1,
        }
        let next: number | undefined
        if (event.key in delta) next = ((value - 1 + (delta[event.key] ?? 0) + 4) % 4) + 1
        else if (event.key === "Home") next = 1
        else if (event.key === "End") next = 4
        if (next === undefined || disabled) return
        event.preventDefault()
        onChange(next)
        refs.current[next - 1]?.focus()
      }}
      className="bg-chatcn-fill rounded-chatcn-md flex gap-0.5 p-0.5"
    >
      {counts.map((n) => {
        const checked = n === value
        return (
          // biome-ignore lint/a11y/useSemanticElements: a segmented radio with roving focus
          <button
            key={n}
            ref={(node) => {
              refs.current[n - 1] = node
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={n === 1 ? "1 image" : `${n} images`}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(n)}
            className={cn(
              "chatcn-focus chatcn-text-13 rounded-chatcn-sm h-7 w-8 font-medium tabular-nums pointer-coarse:h-11 pointer-coarse:w-11",
              "ease-chatcn-standard transition-[background-color,color,box-shadow] duration-150",
              "disabled:opacity-50",
              checked
                ? "bg-chatcn-card text-chatcn-fg shadow-chatcn-xs"
                : "text-chatcn-fg-muted [@media(hover:hover)]:enabled:hover:text-chatcn-fg",
            )}
          >
            {n}
          </button>
        )
      })}
    </div>
  )
}

/**
 * A native range input over a drawn track, the kit's slider: keyboard (arrows, Page Up and Down,
 * Home and End), touch and right to left stay native.
 */
function RangeField({
  label,
  value,
  range,
  format,
  onChange,
  disabled,
  hint,
}: {
  label: string
  value: number
  range: SliderRange
  format: (n: number) => string
  onChange: (n: number) => void
  disabled?: boolean
  hint?: string
}) {
  const id = React.useId()
  const pct = Math.min(100, Math.max(0, ((value - range.min) / (range.max - range.min || 1)) * 100))
  return (
    <div className={cn("flex flex-col gap-1", disabled && "opacity-50")}>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="chatcn-text-13 text-chatcn-fg-muted">
          {label}
        </label>
        <span aria-hidden="true" className="chatcn-text-13 text-chatcn-fg font-medium tabular-nums">
          {format(value)}
        </span>
      </div>
      <span className="group/slider relative flex h-6 items-center pointer-coarse:h-11">
        <span
          aria-hidden="true"
          className="bg-chatcn-fill-active absolute inset-x-0 h-1 rounded-full"
        />
        <span
          aria-hidden="true"
          className="bg-chatcn-accent absolute start-0 h-1 rounded-full"
          style={{ width: `${pct}%` }}
        />
        <span
          aria-hidden="true"
          className={cn(
            "bg-chatcn-surface absolute size-3.5 rounded-full",
            "shadow-[0_0_0_1px_var(--chatcn-border-strong),0_1px_3px_var(--chatcn-alpha-500)]",
            "group-has-[:focus-visible]/slider:outline-chatcn-accent group-has-[:focus-visible]/slider:outline-2 group-has-[:focus-visible]/slider:outline-offset-2",
          )}
          style={{ insetInlineStart: `calc(${pct}% - ${(pct / 100) * 14}px)` }}
        />
        <input
          id={id}
          type="range"
          min={range.min}
          max={range.max}
          step={range.step}
          value={value}
          disabled={disabled}
          aria-valuetext={format(value)}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
          className="absolute inset-0 m-0 w-full cursor-pointer appearance-none opacity-0 disabled:cursor-default"
        />
      </span>
      {hint ? (
        <span id={`${id}-hint`} className="sr-only">
          {hint}
        </span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * GenerationSettings
 * -----------------------------------------------------------------------------------------------*/

/**
 * The controls next to an image prompt: model, shape, how many, and the advanced knobs (steps,
 * guidance, seed, negative prompt) folded away until needed. One typed value object in and out.
 */
function GenerationSettings({
  models,
  value: valueProp,
  defaultValue,
  onValueChange,
  disabled: disabledProp = false,
  generating = false,
  stepsRange = { min: 1, max: 50, step: 1 },
  guidanceRange = { min: 1, max: 20, step: 0.5 },
  negativePromptMax = 400,
  aspectRatioOptions,
  advancedOpen,
  defaultAdvancedOpen = false,
  onAdvancedOpenChange,
  title = "Image settings",
  resettable = true,
  variant = "card",
  className,
  ...props
}: GenerationSettingsProps) {
  const id = React.useId()
  const disabled = disabledProp || generating

  // Defaults are read once, like any uncontrolled input. Reset returns here.
  const [initial] = React.useState<GenerationSettingsValue>(() => ({
    model: models[0]?.id ?? "",
    ...DEFAULTS,
    ...defaultValue,
  }))
  const [valueState, setValueState] = React.useState(initial)
  const value = valueProp ?? valueState
  const update = <K extends keyof GenerationSettingsValue>(
    key: K,
    next: GenerationSettingsValue[K],
  ) => {
    const merged = { ...value, [key]: next }
    if (valueProp === undefined) setValueState(merged)
    onValueChange?.(merged)
  }
  const replace = (next: GenerationSettingsValue) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  const [openState, setOpenState] = React.useState(defaultAdvancedOpen)
  const open = advancedOpen ?? openState
  const setOpen = (next: boolean) => {
    if (advancedOpen === undefined) setOpenState(next)
    onAdvancedOpenChange?.(next)
  }

  // Seed: typed as text so a half-typed number never fights the field.
  const [seedDraft, setSeedDraft] = React.useState(String(value.seed))
  const [seedSynced, setSeedSynced] = React.useState(value.seed)
  if (seedSynced !== value.seed) {
    setSeedSynced(value.seed)
    setSeedDraft(String(value.seed))
  }

  const negativeLength = value.negativePrompt.length
  const nearLimit = negativeLength >= negativePromptMax * 0.9
  const changed = resettable && !sameSettings(value, initial)
  const formatGuidance = (n: number) => (guidanceRange.step < 1 ? n.toFixed(1) : String(n))
  const summary = [
    `${value.steps} ${value.steps === 1 ? "step" : "steps"}`,
    `guidance ${formatGuidance(value.guidance)}`,
    value.seedLocked ? `seed ${value.seed}` : "random seed",
  ].join(" · ")

  return (
    <div
      data-slot="generation-settings"
      data-variant={variant}
      data-disabled={disabled ? "" : undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex w-full min-w-0 flex-col",
        variant === "card" && "bg-chatcn-card shadow-chatcn-sm rounded-chatcn-xl p-4",
        className,
      )}
      {...props}
    >
      {title !== null ? (
        <div className="mb-3 flex h-7 items-center justify-between gap-3">
          <h3 className="chatcn-text-14 text-chatcn-fg font-medium text-balance">{title}</h3>
          {changed ? (
            <Button
              size="xs"
              disabled={disabled}
              onClick={() => replace(initial)}
              className="-me-2 pointer-coarse:h-11"
            >
              Reset
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <Row label="Model" id={`${id}-model-label`}>
          <ModelSelect
            id={`${id}-model`}
            labelId={`${id}-model-label`}
            models={models}
            value={value.model}
            onChange={(m) => update("model", m)}
            disabled={disabled}
          />
        </Row>
        <Row label="Aspect ratio">
          <AspectRatioPicker
            layout="popover"
            align="end"
            value={value.aspectRatio}
            onValueChange={(r) => update("aspectRatio", r)}
            options={aspectRatioOptions}
            disabled={disabled}
          />
        </Row>
        <Row label="Images" id={`${id}-count-label`}>
          <CountPicker
            labelId={`${id}-count-label`}
            value={Math.min(4, Math.max(1, value.count))}
            onChange={(n) => update("count", n)}
            disabled={disabled}
          />
        </Row>
      </div>

      <Collapsible.Root
        open={open}
        onOpenChange={setOpen}
        render={<div />}
        className="border-chatcn-border mt-3 border-t pt-1"
      >
        <Collapsible.Trigger
          className={cn(
            "group/advanced chatcn-focus rounded-chatcn-sm -mx-1.5 flex h-9 w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 px-1.5 text-start select-none pointer-coarse:h-11",
            "ease-chatcn-standard transition-colors duration-150",
          )}
        >
          <span className="chatcn-text-13 text-chatcn-fg font-medium">Advanced</span>
          <span
            className={cn(
              "chatcn-text-12 text-chatcn-fg-subtle min-w-0 flex-1 truncate tabular-nums",
              "ease-chatcn-out transition-opacity duration-150",
              open && "opacity-0",
            )}
          >
            <bdi>{summary}</bdi>
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="text-chatcn-fg-subtle ease-chatcn-out size-3.5 shrink-0 transition-[rotate] duration-150 group-data-[panel-open]/advanced:rotate-180 motion-reduce:transition-none"
          />
        </Collapsible.Trigger>
        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-150",
            "data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          <div className="flex flex-col gap-4 pt-2 pb-1">
            <RangeField
              label="Steps"
              value={value.steps}
              range={stepsRange}
              format={String}
              onChange={(n) => update("steps", n)}
              disabled={disabled}
              hint="More steps add detail and take longer."
            />
            <RangeField
              label="Guidance"
              value={value.guidance}
              range={guidanceRange}
              format={formatGuidance}
              onChange={(n) => update("guidance", n)}
              disabled={disabled}
              hint="Higher values follow the prompt more literally."
            />

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-4">
                <label htmlFor={`${id}-seed`} className="chatcn-text-13 text-chatcn-fg-muted">
                  Seed
                </label>
                <span className="chatcn-text-12 text-chatcn-fg-subtle">
                  {value.seedLocked ? "Same seed every run" : "New seed every run"}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  id={`${id}-seed`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  spellCheck={false}
                  value={seedDraft}
                  disabled={disabled}
                  onChange={(event) => {
                    const digits = event.currentTarget.value.replace(/[^\d]/g, "").slice(0, 10)
                    setSeedDraft(digits)
                    const n = Number(digits)
                    if (digits && n <= SEED_MAX) {
                      setSeedSynced(n)
                      // Typing a seed means you want that seed: lock it.
                      const next = { ...value, seed: n, seedLocked: true }
                      replace(next)
                    }
                  }}
                  onBlur={() => setSeedDraft(String(value.seed))}
                  className={cn(
                    "bg-chatcn-card shadow-chatcn-xs rounded-chatcn-sm chatcn-text-13 h-7 min-w-0 flex-1 px-2 tabular-nums outline-none pointer-coarse:h-11",
                    "focus-visible:shadow-chatcn-input-focus ease-chatcn-standard transition-[box-shadow,color] duration-150",
                    "disabled:opacity-50",
                    value.seedLocked ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
                  )}
                />
                <Tooltip content="Randomize seed">
                  <Button
                    size="icon-sm"
                    aria-label="Randomize seed"
                    disabled={disabled}
                    onClick={() => update("seed", randomSeed())}
                    className="pointer-coarse:size-11"
                  >
                    <Dice5Icon />
                  </Button>
                </Tooltip>
                <Tooltip content={value.seedLocked ? "Unlock seed" : "Lock seed"}>
                  <Button
                    size="icon-sm"
                    aria-label="Lock seed"
                    aria-pressed={value.seedLocked}
                    disabled={disabled}
                    onClick={() => update("seedLocked", !value.seedLocked)}
                    className={cn(
                      "pointer-coarse:size-11",
                      value.seedLocked &&
                        "bg-chatcn-fill text-chatcn-accent hover:text-chatcn-accent",
                    )}
                  >
                    <span
                      key={value.seedLocked ? "locked" : "open"}
                      className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
                    >
                      {value.seedLocked ? <LockIcon /> : <UnlockIcon />}
                    </span>
                  </Button>
                </Tooltip>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-negative`} className="chatcn-text-13 text-chatcn-fg-muted">
                Negative prompt
              </label>
              <textarea
                id={`${id}-negative`}
                value={value.negativePrompt}
                maxLength={negativePromptMax}
                disabled={disabled}
                rows={2}
                placeholder="Leave out, for example “text, watermark, extra fingers”…"
                aria-describedby={`${id}-negative-count`}
                onChange={(event) => update("negativePrompt", event.currentTarget.value)}
                className={cn(
                  "bg-chatcn-card shadow-chatcn-xs rounded-chatcn-md chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle",
                  "chatcn-scroll [field-sizing:content] max-h-40 min-h-16 resize-none px-2.5 py-2 text-pretty outline-none",
                  "focus-visible:shadow-chatcn-input-focus ease-chatcn-standard transition-shadow duration-150",
                  "disabled:opacity-50",
                )}
              />
              <span
                id={`${id}-negative-count`}
                className={cn(
                  "chatcn-text-12 self-end tabular-nums",
                  nearLimit ? "text-chatcn-amber" : "text-chatcn-fg-subtle",
                )}
              >
                <span className="sr-only">Characters used: </span>
                {negativeLength} / {negativePromptMax}
              </span>
            </div>
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>

      {generating ? (
        <p
          role="status"
          className="chatcn-text-12 text-chatcn-fg-subtle border-chatcn-border mt-3 border-t pt-3"
        >
          Settings are locked until this image finishes.
        </p>
      ) : null}
    </div>
  )
}

export type { GenerationModel, GenerationSettingsProps, GenerationSettingsValue, SliderRange }
export { GenerationSettings }
