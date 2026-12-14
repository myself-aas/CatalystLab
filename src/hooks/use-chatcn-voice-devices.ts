"use client"

import * as React from "react"

/* -------------------------------------------------------------------------------------------------
 * Devices
 * -----------------------------------------------------------------------------------------------*/

/** An input or output device, in the shape `VoiceControls` takes. */
interface ChatcnAudioDevice {
  id: string
  label: string
  /** The system default, which the browser lists as `default`. */
  isDefault?: boolean
}

interface UseChatcnVoiceDevicesResult {
  microphones: ChatcnAudioDevice[]
  speakers: ChatcnAudioDevice[]
  /** Labels stay empty until the page has microphone permission. False until then. */
  labelled: boolean
  /** False where the browser cannot pick an output device (`setSinkId` is missing). */
  canPickSpeaker: boolean
  /** Enumerate again. Runs on mount and whenever a device is plugged in or removed. */
  refresh: () => Promise<void>
}

function toDevices(list: MediaDeviceInfo[], kind: MediaDeviceKind): ChatcnAudioDevice[] {
  const devices = list.filter((d) => d.kind === kind)
  return devices.map((d, i) => ({
    id: d.deviceId,
    // Without permission the label is empty. Number them so the menu is still usable.
    label:
      d.label.replace(/^Default - /, "") ||
      `${kind === "audioinput" ? "Microphone" : "Speaker"} ${i + 1}`,
    isDefault: d.deviceId === "default" || undefined,
  }))
}

/**
 * Lists microphones and speakers and follows plug and unplug events. Labels appear once the page
 * has microphone permission, so call it after `useChatcnMicrophone` has started at least once for
 * readable names.
 */
function useChatcnVoiceDevices(): UseChatcnVoiceDevicesResult {
  const [microphones, setMicrophones] = React.useState<ChatcnAudioDevice[]>([])
  const [speakers, setSpeakers] = React.useState<ChatcnAudioDevice[]>([])
  const [labelled, setLabelled] = React.useState(false)
  const [canPickSpeaker, setCanPickSpeaker] = React.useState(false)

  const refresh = React.useCallback(async () => {
    const md = typeof navigator === "undefined" ? undefined : navigator.mediaDevices
    if (!md?.enumerateDevices) return
    const list = await md.enumerateDevices()
    setMicrophones(toDevices(list, "audioinput"))
    setSpeakers(toDevices(list, "audiooutput"))
    setLabelled(list.some((d) => d.label !== ""))
  }, [])

  React.useEffect(() => {
    setCanPickSpeaker(
      typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype,
    )
    const md = navigator.mediaDevices
    if (!md) return
    void refresh()
    md.addEventListener("devicechange", refresh)
    return () => md.removeEventListener("devicechange", refresh)
  }, [refresh])

  return { microphones, speakers, labelled, canPickSpeaker, refresh }
}

/* -------------------------------------------------------------------------------------------------
 * Microphone
 * -----------------------------------------------------------------------------------------------*/

type ChatcnMicrophoneStatus = "idle" | "requesting" | "active" | "error"

type ChatcnMicrophoneError =
  /** The user or the browser blocked the microphone. */
  | "not-allowed"
  /** No microphone, or another app holds it. */
  | "not-found"
  /** The page is not on HTTPS or localhost, or the browser has no media devices. */
  | "unsupported"
  | "unknown"

/** What to tell the user for each error. Each one says how to fix it. */
const microphoneErrorMessages: Record<ChatcnMicrophoneError, string> = {
  "not-allowed":
    "Allow microphone access from the site settings next to the address bar, then try again.",
  "not-found": "Connect a microphone or close other apps using it, then try again.",
  unsupported: "This page cannot use a microphone. Open it over HTTPS in a current browser.",
  unknown: "The microphone stopped unexpectedly. Try again.",
}

interface UseChatcnMicrophoneOptions {
  /** Device to open. Changing it while active reopens the stream on the new device. */
  deviceId?: string
  /** Browser echo cancellation, noise suppression and gain control. Default true. */
  processing?: boolean
}

interface UseChatcnMicrophoneResult {
  status: ChatcnMicrophoneStatus
  error: ChatcnMicrophoneError | undefined
  /** The live stream while active. Feed it to `useChatcnAudioLevel`. */
  stream: MediaStream | null
  start: () => Promise<MediaStream | null>
  stop: () => void
  /** Mutes the tracks without closing the stream, so unmuting is instant and silent. */
  setMuted: (muted: boolean) => void
}

/**
 * Opens and closes the microphone with permission and error states. Stops every track on stop and
 * on unmount, so the browser's recording indicator goes away when it should.
 */
function useChatcnMicrophone(options: UseChatcnMicrophoneOptions = {}): UseChatcnMicrophoneResult {
  const { deviceId, processing = true } = options
  const [status, setStatus] = React.useState<ChatcnMicrophoneStatus>("idle")
  const [error, setError] = React.useState<ChatcnMicrophoneError>()
  const [stream, setStream] = React.useState<MediaStream | null>(null)
  const streamRef = React.useRef<MediaStream | null>(null)
  const request = React.useRef(0)

  const release = React.useCallback(() => {
    for (const track of streamRef.current?.getTracks() ?? []) track.stop()
    streamRef.current = null
    setStream(null)
  }, [])

  const start = React.useCallback(async () => {
    const md = typeof navigator === "undefined" ? undefined : navigator.mediaDevices
    if (!md?.getUserMedia) {
      setError("unsupported")
      setStatus("error")
      return null
    }
    const id = ++request.current
    setError(undefined)
    setStatus("requesting")
    try {
      const next = await md.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: processing,
          noiseSuppression: processing,
          autoGainControl: processing,
        },
      })
      // A newer start or a stop happened while the permission prompt was up.
      if (id !== request.current) {
        for (const track of next.getTracks()) track.stop()
        return null
      }
      release()
      streamRef.current = next
      setStream(next)
      setStatus("active")
      return next
    } catch (err) {
      if (id !== request.current) return null
      const name = err instanceof DOMException ? err.name : ""
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "not-allowed"
          : name === "NotFoundError" ||
              name === "NotReadableError" ||
              name === "OverconstrainedError"
            ? "not-found"
            : "unknown",
      )
      setStatus("error")
      return null
    }
  }, [deviceId, processing, release])

  const stop = React.useCallback(() => {
    request.current++
    release()
    setStatus("idle")
  }, [release])

  const setMuted = React.useCallback((muted: boolean) => {
    for (const track of streamRef.current?.getAudioTracks() ?? []) track.enabled = !muted
  }, [])

  // Switch devices in place while active.
  const startRef = React.useRef(start)
  startRef.current = start
  const activeRef = React.useRef(false)
  activeRef.current = status === "active"
  React.useEffect(() => {
    void deviceId
    if (activeRef.current) void startRef.current()
  }, [deviceId])

  React.useEffect(() => () => release(), [release])

  return { status, error, stream, start, stop, setMuted }
}

export type {
  ChatcnAudioDevice,
  ChatcnMicrophoneError,
  ChatcnMicrophoneStatus,
  UseChatcnMicrophoneOptions,
  UseChatcnMicrophoneResult,
  UseChatcnVoiceDevicesResult,
}
export { microphoneErrorMessages, useChatcnMicrophone, useChatcnVoiceDevices }
