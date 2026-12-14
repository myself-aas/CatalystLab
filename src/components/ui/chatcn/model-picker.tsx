"use client"

import * as React from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  CheckIcon,
  ChevronDownIcon,
  EyeIcon,
  LockIcon,
  ReasoningIcon,
  SearchIcon,
  SearchXIcon,
  ToolIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ModelCapability = "vision" | "tools" | "reasoning"

interface ModelOption {
  id: string
  /** Display name, for example `Claude Sonnet 5.5`. */
  name: string
  /** Provider id. Models are grouped by it. */
  provider: string
  /** One line: what the model is good at, or its context size. */
  description?: string
  capabilities?: ModelCapability[]
  /** Adds a quiet New tag. */
  isNew?: boolean
  disabled?: boolean
  /** Why it is unavailable, for example "Upgrade to use". Replaces the description. */
  disabledReason?: string
}

interface ModelProvider {
  id: string
  name: string
}

interface ModelPickerProps {
  models: ModelOption[]
  /** Provider names and group order. Defaults to provider ids in order of appearance. */
  providers?: ModelProvider[]
  value?: string
  defaultValue?: string
  onValueChange?: (id: string) => void
  /**
   * Provider marks are yours to supply: chatcn bundles no third-party logos. Return a 16 px
   * node; it shows in the trigger and the group labels.
   */
  renderProviderMark?: (providerId: string) => React.ReactNode
  loading?: boolean
  disabled?: boolean
  /** `sm` is a 28 px trigger for dense toolbars. */
  size?: "sm" | "md"
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
  searchPlaceholder?: string
  /** Capability legend under the list. Default true. */
  showLegend?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
}

const CAPABILITIES: Record<
  ModelCapability,
  { label: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  vision: { label: "Vision", Icon: EyeIcon },
  tools: { label: "Tools", Icon: ToolIcon },
  reasoning: { label: "Reasoning", Icon: ReasoningIcon },
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function matches(model: ModelOption, providerName: string, query: string) {
  if (!query) return true
  const haystack = [
    model.name,
    providerName,
    model.description ?? "",
    ...(model.capabilities ?? []).map((c) => CAPABILITIES[c].label),
  ]
    .join(" ")
    .toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

/* -------------------------------------------------------------------------------------------------
 * ModelPicker
 * -----------------------------------------------------------------------------------------------*/

/**
 * Model menu for the composer footer. The trigger shows the current model; the popover groups
 * models by provider with capability glyphs, a New tag and a check on the current one. Typing
 * filters by name, provider, description or capability ("vision"). Arrow keys move, Enter picks.
 */
/**
 * Which edges of a scroll box hide content, so only those edges fade. A callback ref, because the
 * list mounts with the popover; re-measured on scroll, resize and whenever `content` changes.
 */
function useScrollFade(content: unknown) {
  const node = React.useRef<HTMLElement | null>(null)
  const observer = React.useRef<ResizeObserver | null>(null)
  const [edges, setEdges] = React.useState({ top: false, bottom: false })
  const update = React.useCallback(() => {
    const el = node.current
    if (!el) return
    const top = el.scrollTop > 1
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 1
    setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
  }, [])
  const ref = React.useCallback(
    (el: HTMLElement | null) => {
      observer.current?.disconnect()
      node.current = el
      if (el && typeof ResizeObserver !== "undefined") {
        observer.current = new ResizeObserver(update)
        observer.current.observe(el)
      }
      update()
    },
    [update],
  )
  React.useLayoutEffect(update, [update, content])
  return { ...edges, update, ref }
}

function ModelPicker({
  models,
  providers,
  value: valueProp,
  defaultValue,
  onValueChange,
  renderProviderMark,
  loading = false,
  disabled = false,
  size = "md",
  side = "bottom",
  align = "start",
  searchPlaceholder = "Search models…",
  showLegend = true,
  open: openProp,
  onOpenChange,
  className,
}: ModelPickerProps) {
  const id = React.useId()
  const [openState, setOpenState] = React.useState(false)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  const [valueState, setValueState] = React.useState(defaultValue ?? models[0]?.id)
  const value = valueProp ?? valueState
  const selected = models.find((m) => m.id === value)

  const [query, setQuery] = React.useState("")
  const [active, setActive] = React.useState<string>()
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)

  const providerList = React.useMemo(() => {
    const list: ModelProvider[] = [...(providers ?? [])]
    for (const m of models) {
      if (!list.some((p) => p.id === m.provider)) list.push({ id: m.provider, name: m.provider })
    }
    return list
  }, [models, providers])

  const groups = React.useMemo(
    () =>
      providerList
        .map((provider) => ({
          provider,
          models: models.filter(
            (m) => m.provider === provider.id && matches(m, provider.name, query.trim()),
          ),
        }))
        .filter((g) => g.models.length > 0),
    [providerList, models, query],
  )
  const flat = React.useMemo(() => groups.flatMap((g) => g.models), [groups])
  const fade = useScrollFade(groups)
  const { ref: fadeRef } = fade
  const setListRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      listRef.current = el
      fadeRef(el)
    },
    [fadeRef],
  )
  const enabled = React.useMemo(() => flat.filter((m) => !m.disabled), [flat])

  // Keep the active option valid as the filter changes.
  React.useEffect(() => {
    if (!open) return
    if (active && enabled.some((m) => m.id === active)) return
    setActive(enabled.find((m) => m.id === value)?.id ?? enabled[0]?.id)
  }, [open, enabled, active, value])

  // Keep it in view. `nearest` never scrolls when it already shows.
  React.useEffect(() => {
    if (!open || !active) return
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-model-id="${CSS.escape(active)}"]`,
    )
    el?.scrollIntoView({ block: "nearest" })
  }, [open, active])

  const choose = (model: ModelOption) => {
    if (model.disabled) return
    if (valueProp === undefined) setValueState(model.id)
    onValueChange?.(model.id)
    setOpen(false)
  }

  const move = (delta: number) => {
    if (enabled.length === 0) return
    const index = enabled.findIndex((m) => m.id === active)
    const next = (index + delta + enabled.length) % enabled.length
    setActive(enabled[next]?.id)
  }

  const optionId = (modelId: string) => `${id}-option-${modelId}`
  const listId = `${id}-list`

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery("")
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        data-slot="model-picker-trigger"
        aria-label={
          selected ? `Model: ${selected.name}` : loading ? "Loading models" : "Choose a model"
        }
        aria-busy={loading || undefined}
        className={cn(
          "chatcn-focus group/model-trigger inline-flex min-w-0 shrink items-center gap-1.5 font-medium whitespace-nowrap select-none",
          "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg",
          "ease-chatcn-standard transition-[background-color,color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
          "disabled:pointer-events-none disabled:opacity-50",
          size === "sm"
            ? "rounded-chatcn-sm chatcn-text-13 h-7 ps-2 pe-1.5"
            : "rounded-chatcn-md chatcn-text-13 h-8 ps-2.5 pe-2",
          "pointer-coarse:h-11",
          className,
        )}
      >
        {selected && renderProviderMark ? (
          <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center">
            {renderProviderMark(selected.provider)}
          </span>
        ) : null}
        {loading && !selected ? <Spinner className="text-chatcn-fg-subtle" /> : null}
        <span className="truncate">
          {selected?.name ?? (loading ? "Loading models" : "Choose a model")}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className="text-chatcn-fg-subtle group-hover/model-trigger:text-chatcn-fg size-3.5 shrink-0"
        />
      </PopoverTrigger>

      <PopoverContent
        aria-label="Models"
        side={side}
        align={align}
        // Touch opens on the list so the keyboard does not cover it; everything else searches.
        initialFocus={(type) => (type === "touch" ? true : inputRef.current)}
        data-slot="model-picker-content"
        className="flex w-88 max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-0"
      >
        <div className="border-chatcn-border flex h-10 shrink-0 items-center gap-2 border-b px-3">
          <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === "ArrowDown") {
                event.preventDefault()
                move(1)
              } else if (event.key === "ArrowUp") {
                event.preventDefault()
                move(-1)
              } else if (event.key === "Enter") {
                event.preventDefault()
                const model = enabled.find((m) => m.id === active)
                if (model) choose(model)
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active ? optionId(active) : undefined}
            aria-label="Search models"
            placeholder={searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
            className="chatcn-text-14 text-chatcn-fg placeholder:text-chatcn-fg-subtle pointer-coarse:chatcn-text-16 h-full min-w-0 flex-1 bg-transparent outline-none"
          />
        </div>

        <div
          ref={setListRef}
          id={listId}
          role="listbox"
          aria-label="Models"
          onScroll={fade.update}
          data-fade-top={fade.top ? "" : undefined}
          data-fade-bottom={fade.bottom ? "" : undefined}
          className={cn(
            "chatcn-scroll max-h-80 min-h-0 flex-1 scroll-py-1 overflow-y-auto overscroll-contain p-1",
            // The row cut by an edge fades out instead of ending mid-glyph.
            "data-[fade-bottom]:[--chatcn-fade-bottom:24px] data-[fade-top]:[--chatcn-fade-top:24px]",
            "[mask-image:linear-gradient(to_bottom,transparent,#000_var(--chatcn-fade-top,0px),#000_calc(100%-var(--chatcn-fade-bottom,0px)),transparent)]",
          )}
        >
          {loading ? (
            <div className="chatcn-text-13 text-chatcn-fg-subtle flex h-24 items-center justify-center gap-2">
              <Spinner />
              Loading models
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center gap-1 px-6 py-8 text-center">
              <SearchXIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-1 size-5" />
              <p className="chatcn-text-13 text-chatcn-fg font-medium">
                No models match “{query.trim()}”
              </p>
              <p className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">
                Try a provider or a capability, like vision.
              </p>
            </div>
          ) : (
            groups.map(({ provider, models: groupModels }) => {
              const labelId = `${id}-group-${provider.id}`
              return (
                // biome-ignore lint/a11y/useSemanticElements: option groups inside a listbox
                <div
                  key={provider.id}
                  role="group"
                  aria-labelledby={labelId}
                  className="not-first:mt-1"
                >
                  <div
                    id={labelId}
                    className="chatcn-text-12 text-chatcn-fg-subtle flex h-7 items-center gap-1.5 px-2 font-medium select-none"
                  >
                    {renderProviderMark ? (
                      <span aria-hidden="true" className="grid size-3.5 place-items-center">
                        {renderProviderMark(provider.id)}
                      </span>
                    ) : null}
                    {provider.name}
                  </div>
                  {groupModels.map((model) => {
                    const isSelected = model.id === value
                    const isActive = model.id === active
                    return (
                      // biome-ignore lint/a11y/useKeyWithClickEvents: keys are handled on the combobox input
                      <div
                        key={model.id}
                        id={optionId(model.id)}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={model.disabled || undefined}
                        data-model-id={model.id}
                        data-active={isActive ? "" : undefined}
                        tabIndex={-1}
                        onPointerMove={() => {
                          if (!model.disabled && !isActive) setActive(model.id)
                        }}
                        onClick={() => choose(model)}
                        className={cn(
                          "group/model-option rounded-chatcn-md flex cursor-default items-center gap-3 px-2 py-1.5 select-none",
                          "data-[active]:bg-chatcn-fill-hover pointer-coarse:min-h-11",
                          model.disabled && "opacity-55",
                        )}
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="chatcn-text-14 text-chatcn-fg truncate">
                              {model.name}
                            </span>
                            {model.isNew ? (
                              <span className="chatcn-text-12 text-chatcn-fg-muted bg-chatcn-fill rounded-chatcn-xs shrink-0 px-1.5 leading-[18px] font-medium">
                                New
                              </span>
                            ) : null}
                          </span>
                          {model.disabledReason || model.description ? (
                            <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1">
                              {model.disabled ? (
                                <LockIcon aria-hidden="true" className="size-3 shrink-0" />
                              ) : null}
                              <span className="truncate">
                                {model.disabled
                                  ? (model.disabledReason ?? model.description)
                                  : model.description}
                              </span>
                            </span>
                          ) : null}
                        </span>
                        {/* Fixed slots, so each capability lines up in its own column. */}
                        {/* Quiet until the row is active: names read first, the footer holds the key. */}
                        <span className="text-chatcn-fg-faint group-data-[active]/model-option:text-chatcn-fg-subtle flex shrink-0 items-center gap-1.5">
                          {(Object.keys(CAPABILITIES) as ModelCapability[]).map((c) => {
                            const { Icon, label } = CAPABILITIES[c]
                            const has = model.capabilities?.includes(c)
                            return (
                              <span
                                key={c}
                                title={has ? label : undefined}
                                className="grid size-3.5 place-items-center"
                              >
                                {has ? (
                                  <>
                                    <Icon aria-hidden="true" className="size-3.5" />
                                    <span className="sr-only">{label}</span>
                                  </>
                                ) : null}
                              </span>
                            )
                          })}
                        </span>
                        <span
                          aria-hidden="true"
                          className="grid size-4 shrink-0 place-items-center"
                        >
                          {isSelected ? <CheckIcon className="text-chatcn-fg size-4" /> : null}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )
            })
          )}
        </div>

        {showLegend ? (
          <div
            aria-hidden="true"
            className="border-chatcn-border chatcn-text-12 text-chatcn-fg-subtle flex h-9 shrink-0 items-center gap-3 border-t px-3"
          >
            {(Object.keys(CAPABILITIES) as ModelCapability[]).map((c) => {
              const { Icon, label } = CAPABILITIES[c]
              return (
                <span key={c} className="flex items-center gap-1.5">
                  <Icon className="size-3.5" />
                  {label}
                </span>
              )
            })}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

export type { ModelCapability, ModelOption, ModelPickerProps, ModelProvider }
export { ModelPicker }
