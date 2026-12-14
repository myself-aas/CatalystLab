"use client"

import * as React from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  AudioLinesIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  LockIcon,
  PlayIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface VoiceOption {
  id: string
  name: string
  /** One short line, for example "Warm, measured". */
  description?: string
  /** Small descriptors after the name, for example an accent or "New". Two at most read best. */
  tags?: string[]
  /** A short sample. Played by the picker itself when you pass no `onPreview`. */
  previewUrl?: string
  disabled?: boolean
  /** Shown instead of the description when disabled, for example "Available on Pro". */
  disabledReason?: string
}

type VoicePreviewState = "loading" | "playing"

interface VoicePickerProps {
  voices: VoiceOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (id: string) => void
  /** `inline` is a list for settings and onboarding; `popover` a compact trigger. Default inline. */
  variant?: "inline" | "popover"
  /** Voice whose sample is loading or playing. Controlled preview; omit to let the picker play. */
  previewing?: string
  previewState?: VoicePreviewState
  /** Progress of the playing sample, 0 to 1. Drives the ring on the stop button. */
  previewProgress?: number
  onPreview?: (id: string) => void
  onStopPreview?: () => void
  /** A preview that failed, with an optional message. Say how to fix it. */
  previewError?: { id: string; message?: string }
  /** Voices are still loading. */
  loading?: boolean
  disabled?: boolean
  /** Accessible name of the group. Default "Voice". */
  label?: string
  /** Shown when `voices` is empty. */
  emptyMessage?: React.ReactNode
  className?: string
  /** Popover open state, controlled or uncontrolled. */
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Popover placement. */
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
}

/* -------------------------------------------------------------------------------------------------
 * Internal playback for `previewUrl`
 * -----------------------------------------------------------------------------------------------*/

function useInternalPreview(enabled: boolean) {
  const [id, setId] = React.useState<string>()
  const [state, setState] = React.useState<VoicePreviewState>()
  const [progress, setProgress] = React.useState(0)
  const [error, setError] = React.useState<{ id: string; message?: string }>()
  const audio = React.useRef<HTMLAudioElement | null>(null)

  const stop = React.useCallback(() => {
    const a = audio.current
    if (a) {
      a.pause()
      a.removeAttribute("src")
      a.load()
    }
    audio.current = null
    setId(undefined)
    setState(undefined)
    setProgress(0)
  }, [])

  const play = React.useCallback(
    (voice: VoiceOption) => {
      if (!enabled || !voice.previewUrl) return
      stop()
      const a = new Audio(voice.previewUrl)
      audio.current = a
      setError(undefined)
      setId(voice.id)
      setState("loading")
      a.addEventListener("playing", () => setState("playing"))
      a.addEventListener("timeupdate", () => {
        if (a.duration > 0) setProgress(a.currentTime / a.duration)
      })
      a.addEventListener("ended", () => {
        if (audio.current === a) stop()
      })
      a.addEventListener("error", () => {
        if (audio.current !== a) return
        stop()
        setError({ id: voice.id })
      })
      a.play().catch(() => {
        if (audio.current !== a) return
        stop()
        setError({ id: voice.id })
      })
    },
    [enabled, stop],
  )

  React.useEffect(() => stop, [stop])
  return { id, state, progress, error, play, stop }
}

/* -------------------------------------------------------------------------------------------------
 * Preview button
 * -----------------------------------------------------------------------------------------------*/

/**
 * Play becomes stop in the same footprint. While a sample plays, a hairline ring fills around it
 * with the sample's progress, so the length is visible without a scrubber.
 */
function PreviewButton({
  voice,
  state,
  progress,
  disabled,
  onPreview,
  onStop,
}: {
  voice: VoiceOption
  state?: VoicePreviewState
  progress: number
  disabled?: boolean
  onPreview: () => void
  onStop: () => void
}) {
  const active = state !== undefined
  const key = state ?? "idle"
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={active ? `Stop preview of ${voice.name}` : `Preview ${voice.name}`}
      data-slot="voice-picker-preview"
      data-preview-state={key}
      onClick={(event) => {
        event.stopPropagation()
        if (active) onStop()
        else onPreview()
      }}
      className={cn(
        "chatcn-focus text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg relative grid size-8 shrink-0 place-items-center rounded-full",
        "ease-chatcn-standard transition-[background-color,color,scale] duration-150 active:scale-(--chatcn-press-scale-icon) active:duration-100",
        "disabled:pointer-events-none disabled:opacity-50 pointer-coarse:size-11",
        active && "text-chatcn-fg",
      )}
    >
      {state === "playing" ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 32 32"
          className="absolute inset-0 size-full -rotate-90"
        >
          <circle
            cx="16"
            cy="16"
            r="15"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.15"
            strokeWidth="1.5"
          />
          <circle
            cx="16"
            cy="16"
            r="15"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="100"
            strokeDashoffset={100 - Math.min(1, Math.max(0, progress)) * 100}
            className="transition-[stroke-dashoffset] duration-200 ease-linear motion-reduce:transition-none"
          />
        </svg>
      ) : null}
      <span
        key={key}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {state === "loading" ? (
          <Spinner className="size-4" />
        ) : state === "playing" ? (
          <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-current" />
        ) : (
          <PlayIcon aria-hidden="true" className="size-4 translate-x-px rtl:-scale-x-100" />
        )}
      </span>
    </button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * The list
 * -----------------------------------------------------------------------------------------------*/

function VoiceList({
  voices,
  value,
  onSelect,
  preview,
  disabled,
  label,
  dense,
  emptyMessage,
  loading,
  canPreview,
}: {
  voices: VoiceOption[]
  /** Every voice has a preview (controlled playback). Otherwise only voices with a `previewUrl`. */
  canPreview: boolean
  value?: string
  onSelect: (id: string, via: "pointer" | "keyboard") => void
  preview: {
    id?: string
    state?: VoicePreviewState
    progress: number
    error?: { id: string; message?: string }
    play: (voice: VoiceOption) => void
    stop: () => void
  }
  disabled?: boolean
  label: string
  dense?: boolean
  emptyMessage?: React.ReactNode
  loading?: boolean
}) {
  const refs = React.useRef(new Map<string, HTMLDivElement>())
  const uid = React.useId()
  const enabled = voices.filter((v) => !v.disabled)
  const focusId = enabled.some((v) => v.id === value) ? value : enabled[0]?.id

  if (loading) {
    return (
      <div
        role="status"
        className="chatcn-text-13 text-chatcn-fg-subtle flex h-24 items-center justify-center gap-2"
      >
        <Spinner />
        Loading voices
      </div>
    )
  }

  if (voices.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 px-6 py-8 text-center">
        <AudioLinesIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-1 size-5" />
        <p className="chatcn-text-13 text-chatcn-fg font-medium">No voices available</p>
        <p className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">
          {emptyMessage ??
            "Voices load from your speech provider. Check its settings, then reload."}
        </p>
      </div>
    )
  }

  const move = (from: string, delta: number) => {
    const index = enabled.findIndex((v) => v.id === from)
    const next = enabled[(index + delta + enabled.length) % enabled.length]
    if (!next) return
    onSelect(next.id, "keyboard")
    refs.current.get(next.id)?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="voice-picker-list"
      className={cn("flex flex-col", dense ? "gap-0.5" : "gap-1")}
    >
      {voices.map((voice) => {
        const checked = voice.id === value
        const off = disabled || voice.disabled
        const isPreviewing = preview.id === voice.id
        const failed = preview.error?.id === voice.id
        const detail = voice.disabled
          ? (voice.disabledReason ?? voice.description)
          : voice.description
        const descId = `${uid}-${voice.id.replace(/[^a-zA-Z0-9_-]/g, "")}-desc`
        return (
          <div
            key={voice.id}
            data-slot="voice-picker-option"
            data-checked={checked ? "" : undefined}
            className={cn(
              "group/voice rounded-chatcn-md flex items-center gap-1 pe-1.5",
              "ease-chatcn-standard transition-colors duration-150",
              checked ? "bg-chatcn-fill" : !off && "hover:bg-chatcn-fill-hover",
            )}
          >
            {/* biome-ignore lint/a11y/useSemanticElements: styled radio with roving focus and a sibling preview button */}
            <div
              ref={(el) => {
                if (el) refs.current.set(voice.id, el)
                else refs.current.delete(voice.id)
              }}
              role="radio"
              aria-checked={checked}
              aria-disabled={off || undefined}
              aria-describedby={detail || failed ? descId : undefined}
              tabIndex={off ? -1 : voice.id === focusId ? 0 : -1}
              onClick={() => {
                if (!off) onSelect(voice.id, "pointer")
              }}
              onKeyDown={(event) => {
                if (off) return
                const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
                if (event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight")) {
                  event.preventDefault()
                  move(voice.id, 1)
                } else if (
                  event.key === "ArrowUp" ||
                  event.key === (rtl ? "ArrowRight" : "ArrowLeft")
                ) {
                  event.preventDefault()
                  move(voice.id, -1)
                } else if (event.key === " " || event.key === "Enter") {
                  event.preventDefault()
                  onSelect(voice.id, "keyboard")
                }
              }}
              className={cn(
                "chatcn-focus rounded-chatcn-md flex min-w-0 flex-1 cursor-default items-center gap-3 outline-none select-none",
                dense ? "py-1.5 ps-2" : "py-2.5 ps-3",
                "focus-visible:outline-offset-0 pointer-coarse:min-h-11",
                off && "opacity-55",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-4 shrink-0 place-items-center rounded-full",
                  "ease-chatcn-out transition-[background-color,box-shadow] duration-150",
                  checked
                    ? "bg-chatcn-accent"
                    : "shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                )}
              >
                <span
                  className={cn(
                    "bg-chatcn-bg size-1.5 rounded-full",
                    "ease-chatcn-out transition-[opacity,scale] duration-150",
                    checked ? "scale-100 opacity-100" : "scale-50 opacity-0",
                  )}
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="chatcn-text-14 text-chatcn-fg truncate font-medium">
                    {voice.name}
                  </span>
                  {voice.tags?.map((tag) => (
                    <span
                      key={tag}
                      className="chatcn-text-12 text-chatcn-fg-muted bg-chatcn-fill rounded-chatcn-xs group-data-[checked]/voice:bg-chatcn-fill-active shrink-0 px-1.5 leading-[18px]"
                    >
                      {tag}
                    </span>
                  ))}
                </span>
                {failed ? (
                  <span
                    id={descId}
                    className="chatcn-text-12 text-chatcn-fg-muted flex min-w-0 items-center gap-1"
                  >
                    <CircleAlertIcon
                      aria-hidden="true"
                      className="text-chatcn-red size-3 shrink-0"
                    />
                    <span className="truncate">
                      {preview.error?.message ?? "The sample did not load. Try again."}
                    </span>
                  </span>
                ) : detail ? (
                  <span
                    id={descId}
                    className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1"
                  >
                    {voice.disabled ? (
                      <LockIcon aria-hidden="true" className="size-3 shrink-0" />
                    ) : null}
                    <span className="truncate">{detail}</span>
                  </span>
                ) : null}
              </span>
            </div>
            {canPreview || voice.previewUrl ? (
              <PreviewButton
                voice={voice}
                state={isPreviewing ? preview.state : undefined}
                progress={isPreviewing ? preview.progress : 0}
                disabled={off}
                onPreview={() => preview.play(voice)}
                onStop={preview.stop}
              />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * VoicePicker
 * -----------------------------------------------------------------------------------------------*/

/**
 * Choose a voice, hearing it first. Each voice has a preview button beside it, never inside the
 * radio, so selecting and listening stay separate actions. Inline as a list for settings and
 * onboarding, or behind a compact trigger in a popover. Arrow keys move and select; the preview
 * button is its own Tab stop.
 */
function VoicePicker({
  voices,
  value: valueProp,
  defaultValue,
  onValueChange,
  variant = "inline",
  previewing,
  previewState = "playing",
  previewProgress = 0,
  onPreview,
  onStopPreview,
  previewError,
  loading = false,
  disabled = false,
  label = "Voice",
  emptyMessage,
  className,
  side = "bottom",
  align = "start",
  open: openProp,
  defaultOpen = false,
  onOpenChange,
}: VoicePickerProps) {
  const [valueState, setValueState] = React.useState(defaultValue ?? voices[0]?.id)
  const value = valueProp ?? valueState
  const selected = voices.find((v) => v.id === value)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  const controlled = onPreview !== undefined
  const internal = useInternalPreview(!controlled)
  const preview = controlled
    ? {
        id: previewing,
        state: previewing ? previewState : undefined,
        progress: previewProgress,
        error: previewError,
        play: (voice: VoiceOption) => onPreview?.(voice.id),
        stop: () => onStopPreview?.(),
      }
    : {
        id: internal.id,
        state: internal.state,
        progress: internal.progress,
        error: previewError ?? internal.error,
        play: internal.play,
        stop: internal.stop,
      }

  const select = (id: string, via: "pointer" | "keyboard") => {
    if (valueProp === undefined) setValueState(id)
    onValueChange?.(id)
    // In the popover, a click or Enter picks and closes; arrows only move the choice.
    if (variant === "popover" && via === "pointer") setOpen(false)
  }

  const list = (
    <VoiceList
      voices={voices}
      value={value}
      onSelect={select}
      preview={preview}
      disabled={disabled}
      label={label}
      dense={variant === "popover"}
      emptyMessage={emptyMessage}
      loading={loading}
      canPreview={controlled}
    />
  )

  if (variant === "inline") {
    return (
      <div data-slot="voice-picker" data-variant="inline" className={cn("w-full", className)}>
        {list}
      </div>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next && preview.id) preview.stop()
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        data-slot="voice-picker"
        data-variant="popover"
        aria-label={selected ? `${label}: ${selected.name}` : `Choose a ${label.toLowerCase()}`}
        className={cn(
          "chatcn-focus group/voice-trigger rounded-chatcn-md chatcn-text-13 inline-flex h-8 min-w-0 shrink items-center gap-1.5 ps-2.5 pe-2 font-medium whitespace-nowrap select-none",
          "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg",
          "ease-chatcn-standard transition-[background-color,color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
          "disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11",
          className,
        )}
      >
        <AudioLinesIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{selected?.name ?? `Choose a ${label.toLowerCase()}`}</span>
        <ChevronDownIcon
          aria-hidden="true"
          className="text-chatcn-fg-subtle group-hover/voice-trigger:text-chatcn-fg size-3.5 shrink-0"
        />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Voices"
        side={side}
        align={align}
        // Focus lands on the chosen voice, not the first preview button.
        initialFocus={() =>
          contentRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]') ?? true
        }
        ref={contentRef}
        data-slot="voice-picker-content"
        className="chatcn-scroll max-h-96 w-80 overflow-y-auto overscroll-contain p-1"
      >
        {list}
      </PopoverContent>
    </Popover>
  )
}

export type { VoiceOption, VoicePickerProps, VoicePreviewState }
export { VoicePicker }
