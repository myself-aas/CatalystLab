"use client"

import * as React from "react"
import {
  AudioVisualizer,
  type AudioVisualizerState,
  type AudioVisualizerVariant,
} from "@/components/ui/chatcn/audio-visualizer"
import { Button } from "@/components/ui/chatcn/button"
import {
  PromptInput,
  PromptInputButton,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ui/chatcn/prompt-input"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Transcript, type TranscriptSegment } from "@/components/ui/chatcn/transcript"
import { VoiceControls, type VoiceControlsProps } from "@/components/ui/chatcn/voice-controls"
import { VoiceOrb, type VoiceOrbState } from "@/components/ui/chatcn/voice-orb"
import type { ChatcnLevel } from "@/hooks/use-chatcn-voice-canvas"
import { AudioLinesIcon, KeyboardIcon, MicIcon, RotateCcwIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** The orb's states plus the connection's own: reconnecting and ended. */
type VoiceSessionState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "muted"
  | "reconnecting"
  | "error"
  | "ended"

type VoiceSessionMode = "voice" | "text"

/** Control props passed through to `VoiceControls`: devices, mic errors, extra buttons. */
type VoiceSessionControls = Omit<
  VoiceControlsProps,
  "muted" | "onMutedChange" | "captions" | "onCaptionsChange" | "onEnd" | "status" | "inputLevel"
>

interface VoiceSessionProps extends Omit<React.ComponentProps<"div">, "title"> {
  state: VoiceSessionState
  /** One transcript for both modes: spoken turns and typed messages, in order. */
  segments: TranscriptSegment[]
  /** The user's level. A getter animates at 60 fps without re-rendering. */
  inputLevel?: ChatcnLevel
  /** The agent's level. */
  outputLevel?: ChatcnLevel
  /** The presence: the orb, or one of the visualizer variants. Default `orb`. */
  visual?: "orb" | AudioVisualizerVariant
  mode?: VoiceSessionMode
  defaultMode?: VoiceSessionMode
  onModeChange?: (mode: VoiceSessionMode) => void
  /** Typed messages from text mode. Sending while the agent speaks should interrupt it. */
  onSendText?: (text: string) => void
  muted?: boolean
  onMutedChange?: (muted: boolean) => void
  /** Show the transcript in voice mode. Text mode always shows it. Default true. */
  captions?: boolean
  defaultCaptions?: boolean
  onCaptionsChange?: (captions: boolean) => void
  /** Start a call from idle or ended. */
  onStart?: () => void
  onEnd?: () => void
  onReconnect?: () => void
  /** Tap the orb while the agent speaks to cut it off. */
  onInterrupt?: () => void
  /** Epoch ms when the call connected, for the elapsed time. */
  startedAt?: number
  /** Epoch ms when the call ended, to freeze the elapsed time. */
  endedAt?: number
  /** The agent's name, shown in the header and on its turns. Default "Assistant". */
  title?: string
  userLabel?: string
  /** What went wrong, shown in the error state. Say how to fix it. */
  errorMessage?: React.ReactNode
  controls?: VoiceSessionControls
  placeholder?: string
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const LABELS: Record<VoiceSessionState, string> = {
  idle: "Ready",
  connecting: "Connecting",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  interrupted: "Go ahead",
  muted: "Muted",
  reconnecting: "Reconnecting",
  error: "Connection lost",
  ended: "Call ended",
}

function orbState(state: VoiceSessionState): VoiceOrbState {
  if (state === "reconnecting") return "connecting"
  if (state === "ended") return "idle"
  return state
}

function visualizerState(state: VoiceSessionState): AudioVisualizerState {
  if (state === "connecting" || state === "reconnecting") return "connecting"
  if (state === "listening" || state === "thinking" || state === "speaking") return state
  return "idle"
}

const NBSP = " "

function formatElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  const ss = String(s % 60).padStart(2, "0")
  if (m < 60) return `${m}:${ss}`
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${ss}`
}

/** Ticks once a second while the call runs; frozen at `endedAt`. */
function useElapsed(startedAt: number | undefined, endedAt: number | undefined) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (startedAt === undefined || endedAt !== undefined) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [startedAt, endedAt])
  if (startedAt === undefined) return undefined
  return (endedAt ?? now ?? startedAt) - startedAt
}

function useControllable<T>(value: T | undefined, initial: T, onChange?: (next: T) => void) {
  const [inner, setInner] = React.useState(initial)
  const current = value ?? inner
  const set = React.useCallback(
    (next: T) => {
      if (value === undefined) setInner(next)
      onChange?.(next)
    },
    [value, onChange],
  )
  return [current, set] as const
}

/* -------------------------------------------------------------------------------------------------
 * Mode switch: a two-segment radio group. Instant, because it is a mode switch used often.
 * -----------------------------------------------------------------------------------------------*/

function ModeSwitch({
  mode,
  onChange,
  disabled,
}: {
  mode: VoiceSessionMode
  onChange: (mode: VoiceSessionMode) => void
  disabled?: boolean
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const options = [
    { value: "voice" as const, label: "Voice", Icon: AudioLinesIcon },
    { value: "text" as const, label: "Text", Icon: KeyboardIcon },
  ]
  return (
    <div
      role="radiogroup"
      aria-label="Conversation mode"
      data-slot="voice-session-mode"
      className="bg-chatcn-inset rounded-chatcn-md inline-grid h-8 shrink-0 grid-cols-2 p-0.5 shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]"
    >
      {options.map(({ value, label, Icon }, i) => {
        const checked = mode === value
        return (
          // biome-ignore lint/a11y/useSemanticElements: styled segments with roving focus
          <button
            key={value}
            ref={(node) => {
              refs.current[i] = node
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(value)}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return
              event.preventDefault()
              const next = options[(i + 1) % 2]
              if (!next) return
              onChange(next.value)
              refs.current[(i + 1) % 2]?.focus()
            }}
            className={cn(
              "chatcn-focus rounded-chatcn-sm flex items-center justify-center gap-1.5 ps-2 pe-2.5 font-medium whitespace-nowrap select-none",
              "chatcn-text-13 ease-chatcn-standard transition-colors duration-150 [&_svg]:size-3.5",
              "disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11",
              checked
                ? "bg-chatcn-surface text-chatcn-fg shadow-chatcn-xs"
                : "text-chatcn-fg-subtle hover:text-chatcn-fg-muted",
            )}
          >
            <Icon aria-hidden="true" />
            {label}
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * VoiceSession
 * -----------------------------------------------------------------------------------------------*/

/**
 * One surface for voice and text. The orb (or a visualizer) carries the call state, a shared
 * transcript holds spoken turns and typed messages side by side, and the user can switch to text
 * and back mid-conversation without losing the thread. Barge-in shows on the orb (it flattens)
 * and in the transcript (the reply is cut where the user spoke). Connection states, reconnecting,
 * errors and a finished call each have their own form.
 */
function VoiceSession({
  state,
  segments,
  inputLevel,
  outputLevel,
  visual = "orb",
  mode: modeProp,
  defaultMode = "voice",
  onModeChange,
  onSendText,
  muted = false,
  onMutedChange,
  captions: captionsProp,
  defaultCaptions = true,
  onCaptionsChange,
  onStart,
  onEnd,
  onReconnect,
  onInterrupt,
  startedAt,
  endedAt,
  title = "Assistant",
  userLabel,
  errorMessage,
  controls,
  placeholder = "Type a message…",
  className,
  ...props
}: VoiceSessionProps) {
  const [mode, setMode] = useControllable(modeProp, defaultMode, onModeChange)
  const [captions, setCaptions] = useControllable(captionsProp, defaultCaptions, onCaptionsChange)
  const [draft, setDraft] = React.useState("")
  const elapsed = useElapsed(startedAt, endedAt)

  const inCall = !["idle", "ended", "error"].includes(state)
  const textMode = mode === "text"
  const showTranscript = textMode || captions
  const label = LABELS[state]
  const live = state === "listening" || state === "speaking" || state === "muted"
  const canInterrupt = state === "speaking" && onInterrupt !== undefined

  // Screen readers hear state changes, never the ticking timer.
  const [announced, setAnnounced] = React.useState("")
  React.useEffect(() => setAnnounced(LABELS[state]), [state])

  // Moving to text focuses the composer; moving back to voice leaves focus where it was.
  const textareaWrap = React.useRef<HTMLDivElement>(null)
  const switchMode = (next: VoiceSessionMode) => {
    setMode(next)
    if (next === "text") {
      requestAnimationFrame(() =>
        textareaWrap.current?.querySelector("textarea")?.focus({ preventScroll: true }),
      )
    }
  }

  const statusLine =
    elapsed !== undefined && state !== "idle" && state !== "connecting"
      ? `${label} · ${formatElapsed(elapsed)}`
      : label

  const presenceLevel = state === "speaking" ? outputLevel : inputLevel

  const presence =
    visual === "orb" ? (
      <VoiceOrb
        size={224}
        state={orbState(state)}
        inputLevel={inputLevel}
        outputLevel={outputLevel}
        label={`${title}: ${label.toLowerCase()}`}
      />
    ) : (
      <AudioVisualizer
        variant={visual}
        state={visualizerState(state)}
        level={presenceLevel}
        className="h-28 w-64"
      />
    )

  return (
    <div
      data-slot="voice-session"
      data-mode={mode}
      data-session-state={state}
      className={cn(
        "bg-chatcn-card text-chatcn-fg flex h-full min-h-0 flex-col overflow-hidden",
        className,
      )}
      {...props}
    >
      <span aria-live="polite" className="sr-only">
        {announced}
      </span>

      {/* Header: who, what state, how long, and the mode. */}
      <header className="relative flex h-14 shrink-0 items-center gap-3 ps-4 pe-3">
        {/* In text mode a small orb keeps the call state in view. The title slides over to make
            room with a transform, so nothing reflows. */}
        <div
          aria-hidden="true"
          className={cn(
            "absolute start-4 top-1/2 grid size-7 -translate-y-1/2 place-items-center",
            "ease-chatcn-out transition-[opacity,scale] duration-200 motion-reduce:transition-none",
            textMode ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0",
          )}
        >
          {textMode ? (
            <VoiceOrb
              size={28}
              state={orbState(state)}
              inputLevel={inputLevel}
              outputLevel={outputLevel}
              label=""
            />
          ) : null}
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            "ease-chatcn-out transition-[translate] duration-200 motion-reduce:transition-none",
            textMode ? "translate-x-10 rtl:-translate-x-10" : "translate-x-0",
          )}
        >
          <span className={cn("chatcn-text-14 truncate font-medium", textMode && "pe-10")}>
            {title}
          </span>
          <span
            data-slot="voice-session-status"
            className={cn(
              "chatcn-text-12 truncate tabular-nums",
              textMode && "pe-10",
              state === "error" ? "text-chatcn-red" : "text-chatcn-fg-subtle",
            )}
          >
            {statusLine}
          </span>
        </div>
        <ModeSwitch mode={mode} onChange={switchMode} />
      </header>

      {/* Stage. Collapses in text mode; fills the panel when captions are off. */}
      <div
        data-slot="voice-session-stage"
        className={cn(
          "ease-chatcn-out grid shrink-0 transition-[grid-template-rows,opacity] duration-280 motion-reduce:transition-none",
          textMode ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
          !textMode && !showTranscript && "flex-1",
        )}
        inert={textMode || undefined}
      >
        <div className="flex min-h-0 flex-col items-center justify-center overflow-hidden">
          <div className="flex flex-col items-center gap-3 pt-2 pb-5">
            <button
              type="button"
              disabled={!canInterrupt}
              onClick={onInterrupt}
              aria-label={canInterrupt ? `Interrupt ${title}` : undefined}
              tabIndex={canInterrupt ? 0 : -1}
              className={cn(
                "chatcn-focus grid place-items-center rounded-full outline-offset-4",
                canInterrupt ? "cursor-pointer" : "cursor-default",
              )}
            >
              <span
                className={cn(
                  "grid place-items-center",
                  "ease-chatcn-out transition-[scale] duration-280 motion-reduce:transition-none",
                  // Drawn at 224 px and scaled, so the orb grows and shrinks crisply. The
                  // negative margin takes back the space the scale frees.
                  showTranscript ? "-my-10 scale-[0.64]" : "scale-100",
                )}
              >
                {presence}
              </span>
            </button>
            <div className="flex min-h-10 flex-col items-center gap-1 text-center">
              <span
                className={cn(
                  "chatcn-text-14 font-medium",
                  state === "error" ? "text-chatcn-fg" : "text-chatcn-fg-muted",
                )}
              >
                {state === "thinking" ? (
                  <ShimmerText>Thinking</ShimmerText>
                ) : state === "ended" && elapsed !== undefined ? (
                  `Call ended · ${formatElapsed(elapsed).replace(" ", NBSP)}`
                ) : state === "connecting" || state === "reconnecting" ? (
                  `${label}…`
                ) : (
                  label
                )}
              </span>
              <span className="chatcn-text-12 text-chatcn-fg-subtle max-w-72 text-pretty">
                {state === "error"
                  ? (errorMessage ?? "Check your network, then reconnect. The transcript is kept.")
                  : canInterrupt
                    ? "Tap the orb or start talking to interrupt"
                    : state === "muted"
                      ? "Unmute to talk, or switch to text"
                      : state === "idle"
                        ? "Talk or type. Switch any time."
                        : " "}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* The shared transcript. */}
      {showTranscript ? (
        <Transcript
          segments={segments}
          userLabel={userLabel}
          assistantLabel={title}
          className={cn(
            "border-chatcn-border min-h-0 flex-1",
            !textMode && "border-t",
            "ease-chatcn-out-soft transition-opacity duration-150 starting:opacity-0",
          )}
        />
      ) : null}

      {/* Footer: controls in voice mode, the composer in text mode. */}
      <footer className="border-chatcn-border shrink-0 border-t px-3 py-3">
        {textMode ? (
          <div ref={textareaWrap}>
            <PromptInput
              variant="minimal"
              value={draft}
              onValueChange={setDraft}
              disabled={!inCall && state !== "idle"}
              onSubmit={({ text }) => {
                onSendText?.(text)
                setDraft("")
              }}
            >
              <PromptInputTextarea placeholder={placeholder} aria-label="Message" />
              <PromptInputButton tooltip="Switch to voice" onClick={() => switchMode("voice")}>
                <AudioLinesIcon />
              </PromptInputButton>
              <PromptInputSubmit />
            </PromptInput>
          </div>
        ) : state === "idle" || state === "ended" ? (
          <div className="flex justify-center">
            <Button
              variant="solid"
              size="lg"
              className="rounded-full ps-3.5 pe-4"
              onClick={onStart}
            >
              <MicIcon />
              {state === "ended" ? "Start a new call" : "Start talking"}
            </Button>
          </div>
        ) : state === "error" ? (
          <div className="flex justify-center gap-2">
            <Button size="lg" variant="outline" className="rounded-full" onClick={onEnd}>
              Close
            </Button>
            <Button
              size="lg"
              variant="solid"
              className="rounded-full ps-3.5 pe-4"
              onClick={onReconnect}
            >
              <RotateCcwIcon />
              Reconnect
            </Button>
          </div>
        ) : (
          <div className="flex justify-center">
            <VoiceControls
              {...controls}
              muted={muted}
              onMutedChange={onMutedChange}
              captions={captions}
              onCaptionsChange={setCaptions}
              inputLevel={live && !muted ? inputLevel : undefined}
              status={state === "connecting" || state === "reconnecting" ? "connecting" : "active"}
              onEnd={onEnd}
            />
          </div>
        )}
      </footer>
    </div>
  )
}

export type { VoiceSessionControls, VoiceSessionMode, VoiceSessionProps, VoiceSessionState }
export { VoiceSession }
