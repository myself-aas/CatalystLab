"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from "@/components/ui/chatcn/popover"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  approach,
  type ChatcnLevel,
  readLevel,
  useChatcnPrefersReducedMotion,
} from "@/hooks/use-chatcn-voice-canvas"
import {
  type ChatcnAudioDevice,
  type ChatcnMicrophoneError,
  microphoneErrorMessages,
} from "@/hooks/use-chatcn-voice-devices"
import {
  CaptionsIcon,
  ChevronDownIcon,
  MicIcon,
  MicOffIcon,
  PhoneOffIcon,
  Volume2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Size context
 * -----------------------------------------------------------------------------------------------*/

type VoiceControlsSize = "md" | "lg"

const SizeContext = React.createContext<VoiceControlsSize>("md")

/** Box, icon and label sizes. md is 36 px, lg 44 px; both grow to 44 px on coarse pointers. */
const box: Record<VoiceControlsSize, string> = {
  md: "h-9 min-w-9 [&_svg]:size-4 pointer-coarse:h-11 pointer-coarse:min-w-11",
  lg: "h-11 min-w-11 [&_svg]:size-5",
}

const control = cn(
  "chatcn-focus relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full select-none",
  "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg",
  "ease-chatcn-standard transition-[background-color,color,box-shadow,scale] duration-150",
  "active:scale-(--chatcn-press-scale-icon) active:duration-100",
  "disabled:pointer-events-none disabled:opacity-50",
  "[&_svg]:pointer-events-none [&_svg]:shrink-0",
)

/** A pressed toggle is a filled pill with a hairline, so state never depends on color alone. */
const pressedStyle =
  "bg-chatcn-fill text-chatcn-fg shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)] hover:bg-chatcn-fill-hover"

/* -------------------------------------------------------------------------------------------------
 * VoiceControlButton
 * -----------------------------------------------------------------------------------------------*/

interface VoiceControlButtonProps extends Omit<React.ComponentProps<"button">, "children"> {
  /** Accessible name, also the tooltip unless `tooltip` is set. */
  label: string
  /** Makes it a toggle with `aria-pressed`. Leave undefined for a plain action. */
  pressed?: boolean
  /** Tooltip content. Defaults to `label`. Pass `false` for none. */
  tooltip?: React.ReactNode | false
  children: React.ReactNode
}

/**
 * A round control that matches the bar: 36 px (44 px in `lg` and on touch), ghost at rest, a
 * filled pill with a hairline when pressed. Use it for extra controls in the `VoiceControls` slot.
 */
function VoiceControlButton({
  label,
  pressed,
  tooltip,
  className,
  children,
  ...props
}: VoiceControlButtonProps) {
  const size = React.useContext(SizeContext)
  const button = (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      data-slot="voice-control-button"
      data-pressed={pressed ? "" : undefined}
      className={cn(control, box[size], pressed && pressedStyle, className)}
      {...props}
    >
      {children}
    </button>
  )
  if (tooltip === false) return button
  return <Tooltip content={tooltip ?? label}>{button}</Tooltip>
}

/* -------------------------------------------------------------------------------------------------
 * Live level bars
 * -----------------------------------------------------------------------------------------------*/

const WEIGHTS = [0.6, 1, 0.72]
/** Heights at rest: short and uneven, so silence reads as a meter, never as an ellipsis. */
const REST = [0.4, 0.62, 0.46]

/**
 * Three bars driven by the input level. They are written straight to the DOM each frame, so a
 * getter never re-renders the bar. Under reduced motion they hold still at half height: the mic
 * still reads as live, the movement goes.
 */
function MicLevel({ level, silent }: { level: ChatcnLevel | undefined; silent?: boolean }) {
  const bars = React.useRef<(HTMLSpanElement | null)[]>([])
  const levelRef = React.useRef(level)
  levelRef.current = level
  const reduced = useChatcnPrefersReducedMotion()

  React.useEffect(() => {
    // Muted or failed: the bars rest, so the button keeps its width and reads as no signal.
    if (silent || reduced) {
      bars.current.forEach((el, i) => {
        if (el) el.style.scale = `1 ${silent ? REST[i] : 0.5}`
      })
      return
    }
    let raf = 0
    let last = 0
    let env = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60
      last = now
      const value = readLevel(levelRef.current)
      env = approach(env, value, value > env ? 26 : 8, dt)
      bars.current.forEach((el, i) => {
        if (!el) return
        const weight = WEIGHTS[i] ?? 1
        // A little per-bar drift, so speech reads as speech and not one bouncing value.
        const jitter = 0.86 + 0.14 * Math.sin(now / 95 + i * 2.1)
        el.style.scale = `1 ${Math.max(REST[i] ?? 0.4, Math.min(1, env * weight * jitter * 1.7)).toFixed(3)}`
      })
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [reduced, silent])

  return (
    <span
      aria-hidden="true"
      data-slot="voice-controls-level"
      className="flex h-3 items-center gap-[2px]"
    >
      {WEIGHTS.map((_, i) => (
        <span
          key={i}
          ref={(el) => {
            bars.current[i] = el
          }}
          style={{ scale: `1 ${REST[i]}` }}
          className="h-full w-[2px] origin-center rounded-full bg-current"
        />
      ))}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Device menu
 * -----------------------------------------------------------------------------------------------*/

function DeviceMenuItems({
  label,
  devices,
  value,
  onValueChange,
}: {
  label: string
  devices: ChatcnAudioDevice[]
  value?: string
  onValueChange?: (id: string) => void
}) {
  return (
    <MenuRadioGroup
      value={value ?? devices.find((d) => d.isDefault)?.id ?? devices[0]?.id}
      onValueChange={(next) => onValueChange?.(String(next))}
    >
      <MenuLabel>{label}</MenuLabel>
      {devices.map((device) => (
        <MenuRadioItem key={device.id} value={device.id} closeOnClick>
          <span className="min-w-0 flex-1 truncate">{device.label}</span>
          {device.isDefault ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">Default</span>
          ) : null}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

/* -------------------------------------------------------------------------------------------------
 * VoiceControls
 * -----------------------------------------------------------------------------------------------*/

interface VoiceControlsProps extends Omit<React.ComponentProps<"div">, "children"> {
  muted?: boolean
  onMutedChange?: (muted: boolean) => void
  /** Captions state. The toggle renders only when `onCaptionsChange` is set. */
  captions?: boolean
  onCaptionsChange?: (on: boolean) => void
  /** Input devices. The device menu beside the mic renders only when there are some. */
  microphones?: ChatcnAudioDevice[]
  microphone?: string
  onMicrophoneChange?: (id: string) => void
  /** Output devices. The speaker menu renders only when there are some. */
  speakers?: ChatcnAudioDevice[]
  speaker?: string
  onSpeakerChange?: (id: string) => void
  /** Live input level for the bars in the mic button. A getter animates without re-rendering. */
  inputLevel?: ChatcnLevel
  /** The microphone failed. The mic shows its error and a hint that says how to fix it. */
  micError?: ChatcnMicrophoneError
  /** Shows Try again in the mic hint. */
  onRetryMicrophone?: () => void
  /** `connecting` makes End read Cancel. `ended` hides End and disables the rest. */
  status?: "connecting" | "active" | "ended"
  onEnd?: () => void
  /** Label for the end button. Default End, or Cancel while connecting. */
  endLabel?: string
  disabled?: boolean
  /** md is 36 px controls; lg is 44 px, for full-screen voice. Default md. */
  size?: VoiceControlsSize
  /** Extra controls, rendered before End. Use `VoiceControlButton` to match. */
  children?: React.ReactNode
}

const ERROR_TITLES: Record<ChatcnMicrophoneError, string> = {
  "not-allowed": "Microphone blocked",
  "not-found": "No microphone",
  unsupported: "Microphone unavailable",
  unknown: "Microphone stopped",
}

/**
 * The call bar: mute with a live level and a device menu, speaker, captions, your own controls,
 * and End. A group with plain Tab order: every control is a primary action users reach for by
 * name, and the menus own the arrow keys.
 */
function VoiceControls({
  muted = false,
  onMutedChange,
  captions = false,
  onCaptionsChange,
  microphones,
  microphone,
  onMicrophoneChange,
  speakers,
  speaker,
  onSpeakerChange,
  inputLevel,
  micError,
  onRetryMicrophone,
  status = "active",
  onEnd,
  endLabel,
  disabled = false,
  size = "md",
  className,
  children,
  ...props
}: VoiceControlsProps) {
  const micRef = React.useRef<HTMLButtonElement>(null)
  const [hintOpen, setHintOpen] = React.useState(false)
  React.useEffect(() => {
    setHintOpen(micError !== undefined)
  }, [micError])

  const ended = status === "ended"
  const off = disabled || ended
  const hasMics = (microphones?.length ?? 0) > 0
  const hasSpeakers = (speakers?.length ?? 0) > 0
  const lg = size === "lg"
  const errored = micError !== undefined

  const micGlyph = errored ? (
    <MicOffIcon className="text-chatcn-red" />
  ) : muted ? (
    <MicOffIcon />
  ) : (
    <MicIcon />
  )

  return (
    <SizeContext.Provider value={size}>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be an inline pill row */}
      <div
        role="group"
        aria-label="Call controls"
        aria-disabled={off || undefined}
        data-slot="voice-controls"
        data-voice-status={status}
        data-size={size}
        className={cn(
          "bg-chatcn-card shadow-chatcn-sm inline-flex max-w-full items-center rounded-full",
          lg ? "gap-1.5 p-1.5" : "gap-1 p-1",
          className,
        )}
        {...props}
      >
        {/* Mute, with the device menu as the second half of a split button. */}
        <div data-slot="voice-controls-mic" className="flex items-center">
          <Tooltip content={errored ? ERROR_TITLES[micError] : muted ? "Unmute" : "Mute"}>
            <button
              ref={micRef}
              type="button"
              aria-label="Mute microphone"
              aria-pressed={muted}
              disabled={off}
              data-slot="voice-controls-mute"
              data-muted={muted ? "" : undefined}
              onClick={() => {
                if (errored) {
                  setHintOpen(true)
                  return
                }
                onMutedChange?.(!muted)
              }}
              className={cn(
                control,
                box[size],
                hasMics ? "rounded-s-full rounded-e-none" : "",
                lg ? "ps-3.5 pe-3" : "ps-3 pe-2.5",
                muted &&
                  !errored &&
                  "bg-chatcn-fg text-chatcn-bg hover:bg-chatcn-gray-900 hover:text-chatcn-bg",
              )}
            >
              <span
                key={errored ? "error" : muted ? "muted" : "live"}
                className="flex items-center gap-1.5 motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
              >
                {micGlyph}
                <MicLevel level={inputLevel} silent={muted || errored} />
              </span>
            </button>
          </Tooltip>
          {hasMics ? (
            <Menu>
              <MenuTrigger
                disabled={off}
                aria-label="Choose microphone"
                data-slot="voice-controls-mic-menu"
                className={cn(
                  control,
                  box[size],
                  "data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg min-w-0 rounded-s-none rounded-e-full px-1.5",
                  // Muted inverts both halves, so the split button reads as one control.
                  muted &&
                    !errored &&
                    "bg-chatcn-fg text-chatcn-bg hover:bg-chatcn-gray-900 hover:text-chatcn-bg data-[popup-open]:bg-chatcn-gray-900 data-[popup-open]:text-chatcn-bg",
                  lg ? "w-7" : "w-6",
                  "[&_svg]:size-3.5!",
                )}
              >
                <ChevronDownIcon aria-hidden="true" />
              </MenuTrigger>
              <MenuContent side="top" align="start" className="w-64">
                <DeviceMenuItems
                  label="Microphone"
                  devices={microphones ?? []}
                  value={microphone}
                  onValueChange={onMicrophoneChange}
                />
              </MenuContent>
            </Menu>
          ) : null}
        </div>

        {hasSpeakers ? (
          <Menu>
            <MenuTrigger
              disabled={off}
              aria-label="Choose speaker"
              data-slot="voice-controls-speaker"
              className={cn(
                control,
                box[size],
                "data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg",
              )}
            >
              <Volume2Icon aria-hidden="true" />
            </MenuTrigger>
            <MenuContent side="top" align="center" className="w-64">
              <DeviceMenuItems
                label="Speaker"
                devices={speakers ?? []}
                value={speaker}
                onValueChange={onSpeakerChange}
              />
            </MenuContent>
          </Menu>
        ) : null}

        {onCaptionsChange ? (
          <VoiceControlButton
            label="Captions"
            tooltip={captions ? "Hide captions" : "Show captions"}
            pressed={captions}
            disabled={off}
            onClick={() => onCaptionsChange(!captions)}
          >
            <CaptionsIcon aria-hidden="true" />
          </VoiceControlButton>
        ) : null}

        {children}

        {!ended && onEnd ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onEnd}
            data-slot="voice-controls-end"
            className={cn(
              control,
              box[size],
              "bg-chatcn-fg text-chatcn-bg hover:bg-chatcn-gray-900 hover:text-chatcn-bg font-medium",
              "active:scale-(--chatcn-press-scale)",
              lg ? "chatcn-text-15 ms-1 ps-4 pe-5" : "chatcn-text-14 ms-0.5 ps-3 pe-3.5",
            )}
          >
            <PhoneOffIcon aria-hidden="true" />
            {endLabel ?? (status === "connecting" ? "Cancel" : "End")}
          </button>
        ) : null}

        <Popover open={hintOpen && errored} onOpenChange={setHintOpen}>
          <PopoverContent
            anchor={micRef}
            side="top"
            align="start"
            sideOffset={10}
            initialFocus={false}
            finalFocus={false}
            role="alert"
            data-slot="voice-controls-mic-error"
            className="flex w-72 flex-col gap-1 p-3"
          >
            {micError ? (
              <>
                <PopoverTitle className="flex items-center gap-1.5">
                  <MicOffIcon aria-hidden="true" className="text-chatcn-red size-4" />
                  {ERROR_TITLES[micError]}
                </PopoverTitle>
                <PopoverDescription>{microphoneErrorMessages[micError]}</PopoverDescription>
                <div className="mt-2 flex justify-end gap-1.5">
                  <PopoverClose render={<Button size="sm" variant="ghost" />}>Dismiss</PopoverClose>
                  {onRetryMicrophone && micError !== "unsupported" ? (
                    <Button
                      size="sm"
                      variant="solid"
                      onClick={() => {
                        setHintOpen(false)
                        onRetryMicrophone()
                      }}
                    >
                      Try again
                    </Button>
                  ) : null}
                </div>
              </>
            ) : null}
          </PopoverContent>
        </Popover>
      </div>
    </SizeContext.Provider>
  )
}

export type { VoiceControlButtonProps, VoiceControlsProps, VoiceControlsSize }
export { VoiceControlButton, VoiceControls }
