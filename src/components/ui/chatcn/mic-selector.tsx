"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { ChevronDownIcon, MicIcon, MicOffIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface MicDevice {
  deviceId: string
  label: string
}

type MicPermission = "prompt" | "granted" | "denied"

interface MicSelectorLabels {
  heading: string
  fallback: string
  allow: string
  allowHint: string
  denied: string
  none: string
  defaultDevice: string
  level: string
}

const defaultLabels: MicSelectorLabels = {
  heading: "Microphone",
  fallback: "Microphone",
  allow: "Allow microphone",
  allowHint: "Allow access to see your microphones and test them.",
  denied:
    "Microphone access is blocked. Allow it for this site in the browser's settings, then reload.",
  none: "No microphone found. Plug one in or check your system sound settings.",
  defaultDevice: "System default",
  level: "Input level",
}

interface MicSelectorProps {
  value?: string
  defaultValue?: string
  onValueChange?: (deviceId: string) => void
  /** Devices to list. Read from the browser when left out. */
  devices?: MicDevice[]
  /** Permission state. Read from the browser when left out. */
  permission?: MicPermission
  /** Fixed input levels from 0 to 1 per device, for previews. Turns the live meter off. */
  levels?: Record<string, number>
  /** Called after the reader allows or blocks access from the Allow button. */
  onPermissionChange?: (permission: MicPermission) => void
  size?: "sm" | "md"
  disabled?: boolean
  labels?: Partial<MicSelectorLabels>
  className?: string
}

/* -------------------------------------------------------------------------------------------------
 * Browser state
 * -----------------------------------------------------------------------------------------------*/

function useMicDevices(enabled: boolean, permission: MicPermission | undefined) {
  const [devices, setDevices] = React.useState<MicDevice[] | null>(null)
  React.useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !navigator.mediaDevices) return
    const read = () =>
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) =>
          setDevices(
            list
              .filter((d) => d.kind === "audioinput")
              .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` })),
          ),
        )
        .catch(() => setDevices([]))
    void read()
    navigator.mediaDevices.addEventListener("devicechange", read)
    return () => navigator.mediaDevices.removeEventListener("devicechange", read)
  }, [enabled, permission])
  return devices
}

function usePermission(controlled: MicPermission | undefined) {
  const [state, setState] = React.useState<MicPermission>(controlled ?? "prompt")
  React.useEffect(() => {
    if (controlled) {
      setState(controlled)
      return
    }
    let status: PermissionStatus | null = null
    const update = () => status && setState(status.state as MicPermission)
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((s) => {
        status = s
        update()
        s.addEventListener("change", update)
      })
      .catch(() => {})
    return () => status?.removeEventListener("change", update)
  }, [controlled])
  return [state, setState] as const
}

/** The live input level of one device, 0 to 1, while `on`. Releases the mic when off. */
function useInputLevel(deviceId: string | undefined, on: boolean) {
  const [level, setLevel] = React.useState(0)
  React.useEffect(() => {
    if (!on || !deviceId || typeof navigator === "undefined" || !navigator.mediaDevices) return
    let stream: MediaStream | null = null
    let ctx: AudioContext | null = null
    let raf = 0
    let alive = true
    navigator.mediaDevices
      .getUserMedia({ audio: deviceId === "default" ? true : { deviceId: { exact: deviceId } } })
      .then((s) => {
        if (!alive) {
          for (const t of s.getTracks()) t.stop()
          return
        }
        stream = s
        ctx = new AudioContext()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        ctx.createMediaStreamSource(s).connect(analyser)
        const data = new Float32Array(analyser.fftSize)
        let smooth = 0
        const tick = () => {
          analyser.getFloatTimeDomainData(data)
          let sum = 0
          for (const v of data) sum += v * v
          const rms = Math.sqrt(sum / data.length)
          // Speech sits around 0.02 to 0.2 RMS; map it onto the meter, quick to rise, slow to fall.
          const target = Math.min(1, rms * 6)
          smooth = target > smooth ? target : smooth * 0.9 + target * 0.1
          setLevel(smooth)
          raf = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch(() => {})
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      for (const t of stream?.getTracks() ?? []) t.stop()
      void ctx?.close()
      setLevel(0)
    }
  }, [deviceId, on])
  return level
}

/* -------------------------------------------------------------------------------------------------
 * Meter
 * -----------------------------------------------------------------------------------------------*/

/** Five bars that light with the level. Quiet in color: ink on a faint track. */
function LevelMeter({ level, label }: { level: number; label: string }) {
  const lit = Math.round(level * 5)
  return (
    // biome-ignore lint/a11y/useSemanticElements: five drawn bars; a native meter cannot take this shape
    <span
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
      className="flex h-3.5 shrink-0 items-end gap-[2px]"
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className={cn(
            "w-[3px] rounded-[1px] transition-colors duration-75",
            i < lit ? "bg-chatcn-fg" : "bg-chatcn-border-strong",
          )}
          style={{ height: `${40 + i * 15}%` }}
        />
      ))}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * MicSelector
 * -----------------------------------------------------------------------------------------------*/

/**
 * Pick the microphone, and see that it hears you. The trigger shows the device and its level; the
 * menu lists every input with a live meter on the one in use, so a muted headset or the wrong
 * webcam mic is obvious before the call starts. Before access is granted it asks, in words; if
 * access is blocked or there is no microphone at all, it says what to do. The microphone is only
 * open while the menu is.
 */
function MicSelector({
  value: valueProp,
  defaultValue,
  onValueChange,
  devices: devicesProp,
  permission: permissionProp,
  levels,
  onPermissionChange,
  size = "sm",
  disabled = false,
  labels: labelsProp,
  className,
}: MicSelectorProps) {
  const labels = { ...defaultLabels, ...labelsProp }
  const [open, setOpen] = React.useState(false)
  const [permission, setPermission] = usePermission(permissionProp)
  const read = useMicDevices(!devicesProp, permission)
  const devices = devicesProp ?? read ?? []
  const [inner, setInner] = React.useState(defaultValue)
  const value = valueProp ?? inner ?? devices[0]?.deviceId
  // Before access the browser only gives placeholder names, so show none until it is granted.
  const known = Boolean(devicesProp) || permission === "granted"
  const current = known ? devices.find((d) => d.deviceId === value) : undefined
  const liveLevel = useInputLevel(value, open && permission === "granted" && !levels)
  const levelOf = (id: string) => (levels ? (levels[id] ?? 0) : id === value ? liveLevel : 0)

  const pick = (id: string) => {
    if (valueProp === undefined) setInner(id)
    onValueChange?.(id)
  }

  const allow = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const t of s.getTracks()) t.stop()
      setPermission("granted")
      onPermissionChange?.("granted")
    } catch {
      setPermission("denied")
      onPermissionChange?.("denied")
    }
  }

  const blocked = permission === "denied"
  const empty = permission === "granted" && devices.length === 0

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        disabled={disabled}
        data-slot="mic-selector"
        aria-label={`${labels.heading}: ${current?.label ?? labels.fallback}`}
        render={
          <Button
            variant="outline"
            size={size}
            className={cn("max-w-64 gap-2", blocked && "text-chatcn-fg-muted", className)}
          />
        }
      >
        {blocked ? <MicOffIcon aria-hidden="true" /> : <MicIcon aria-hidden="true" />}
        <span className="min-w-0 truncate">{current?.label ?? labels.fallback}</span>
        {current && !blocked ? (
          <span aria-hidden="true">
            <LevelMeter level={levelOf(current.deviceId)} label={labels.level} />
          </span>
        ) : null}
        <ChevronDownIcon aria-hidden="true" className="text-chatcn-fg-subtle" />
      </MenuTrigger>
      <MenuContent align="start" className="w-[min(20rem,calc(100vw-2rem))]">
        <MenuGroup>
          <MenuLabel>{labels.heading}</MenuLabel>
          {blocked ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted flex items-start gap-2 px-2 py-1.5 text-pretty">
              <MicOffIcon aria-hidden="true" className="text-chatcn-red mt-0.5 size-4 shrink-0" />
              {labels.denied}
            </p>
          ) : permission === "prompt" && !devicesProp ? (
            <div className="flex flex-col items-start gap-2 px-2 py-1.5">
              <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{labels.allowHint}</p>
              <Button size="sm" variant="solid" onClick={() => void allow()}>
                <MicIcon />
                {labels.allow}
              </Button>
            </div>
          ) : empty ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted px-2 py-1.5 text-pretty">
              {labels.none}
            </p>
          ) : (
            <MenuRadioGroup value={value} onValueChange={(id) => pick(String(id))}>
              {devices.map((d) => (
                <MenuRadioItem key={d.deviceId} value={d.deviceId} className="gap-2.5">
                  <span className="min-w-0 flex-1 truncate">
                    {d.deviceId === "default" ? labels.defaultDevice : d.label}
                  </span>
                  {d.deviceId === value ? (
                    <LevelMeter level={levelOf(d.deviceId)} label={`${labels.level}, ${d.label}`} />
                  ) : null}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          )}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

export type { MicDevice, MicPermission, MicSelectorLabels, MicSelectorProps }
export { MicSelector }
