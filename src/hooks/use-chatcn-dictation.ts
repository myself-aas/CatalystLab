"use client"

import * as React from "react"

type DictationStatus = "idle" | "requesting" | "listening" | "transcribing" | "error"

type DictationError =
  /** The user or the browser blocked the microphone. */
  | "not-allowed"
  /** No microphone, or it is in use by another app. */
  | "audio-capture"
  /** Listening ended without any speech. */
  | "no-speech"
  /** The speech service could not be reached. */
  | "network"
  /** The browser has no speech recognition. */
  | "unsupported"
  | "unknown"

interface UseChatcnDictationOptions {
  /** BCP 47 language tag. Defaults to the document language, then the browser's. */
  lang?: string
  /** Called with the final transcript when dictation ends with speech. */
  onTranscript?: (text: string) => void
  /** Measure the input level with Web Audio for live level bars. Default true. */
  meter?: boolean
}

interface UseChatcnDictationResult {
  status: DictationStatus
  error: DictationError | undefined
  /** False when the browser has no Web Speech API. `start()` then reports `unsupported`. */
  supported: boolean
  /** Final text so far in this session. */
  transcript: string
  /** Words the recognizer has heard but not settled on yet. */
  interimTranscript: string
  /** Input level from 0 to 1, about 20 updates a second while listening. 0 without a meter. */
  level: number
  start: () => void
  /** Stop listening and deliver the transcript. */
  stop: () => void
  /** Stop listening and drop what was heard. */
  cancel: () => void
  toggle: () => void
}

/* -------------------------------------------------------------------------------------------------
 * Minimal Web Speech API types. Not in every TypeScript DOM lib, and prefixed in Safari.
 * -----------------------------------------------------------------------------------------------*/

interface SpeechRecognitionAlternativeLike {
  transcript: string
}
interface SpeechRecognitionResultLike {
  isFinal: boolean
  0: SpeechRecognitionAlternativeLike
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: ArrayLike<SpeechRecognitionResultLike>
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getRecognition(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

function toError(code: string): DictationError {
  if (code === "not-allowed" || code === "service-not-allowed") return "not-allowed"
  if (code === "audio-capture") return "audio-capture"
  if (code === "no-speech") return "no-speech"
  if (code === "network") return "network"
  return "unknown"
}

/** What to tell the user for each error. Each one says how to fix it. */
const dictationErrorMessages: Record<DictationError, string> = {
  "not-allowed":
    "Allow microphone access from the site settings next to the address bar, then try again.",
  "audio-capture": "Connect a microphone or close other apps using it, then try again.",
  "no-speech": "Check your input device, then speak once the bars start moving.",
  network: "The speech service could not be reached. Check your connection and try again.",
  unsupported:
    "This browser has no speech recognition. Try Chrome, Edge or Safari, or type instead.",
  unknown: "Something interrupted the microphone. Try again.",
}

/**
 * Speech to text through the browser's Web Speech API, with an optional Web Audio level meter for
 * live bars. Degrades to `supported: false` where the API is missing, so the button can hide or
 * explain itself instead of failing silently.
 *
 * Status flow: idle, requesting (permission prompt), listening, transcribing (final results
 * arriving after stop), then idle, or error at any point.
 */
function useChatcnDictation(options: UseChatcnDictationOptions = {}): UseChatcnDictationResult {
  const optionsRef = React.useRef(options)
  optionsRef.current = options

  const [supported, setSupported] = React.useState(false)
  const [status, setStatus] = React.useState<DictationStatus>("idle")
  const [error, setError] = React.useState<DictationError>()
  const [transcript, setTranscript] = React.useState("")
  const [interimTranscript, setInterim] = React.useState("")
  const [level, setLevel] = React.useState(0)

  const recognition = React.useRef<SpeechRecognitionLike | null>(null)
  const finalText = React.useRef("")
  const cancelled = React.useRef(false)
  const audio = React.useRef<{ stream: MediaStream; context: AudioContext; raf: number } | null>(
    null,
  )

  React.useEffect(() => setSupported(getRecognition() !== undefined), [])

  const stopMeter = React.useCallback(() => {
    const a = audio.current
    if (!a) return
    cancelAnimationFrame(a.raf)
    for (const track of a.stream.getTracks()) track.stop()
    void a.context.close()
    audio.current = null
    setLevel(0)
  }, [])

  const startMeter = React.useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(analyser)
    const data = new Uint8Array(analyser.fftSize)
    let last = 0
    const tick = (now: number) => {
      if (!audio.current) return
      audio.current.raf = requestAnimationFrame(tick)
      // 20 updates a second is enough for bars; React does not need 60.
      if (now - last < 50) return
      last = now
      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (const v of data) sum += ((v - 128) / 128) ** 2
      const rms = Math.sqrt(sum / data.length)
      setLevel(Math.min(1, rms * 4))
    }
    audio.current = { stream, context, raf: requestAnimationFrame(tick) }
  }, [])

  const fail = React.useCallback(
    (code: DictationError) => {
      setError(code)
      setStatus("error")
      stopMeter()
    },
    [stopMeter],
  )

  const start = React.useCallback(async () => {
    const Recognition = getRecognition()
    if (!Recognition) {
      fail("unsupported")
      return
    }
    setError(undefined)
    setTranscript("")
    setInterim("")
    finalText.current = ""
    cancelled.current = false
    setStatus("requesting")

    if (
      optionsRef.current.meter !== false &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    ) {
      try {
        await startMeter()
      } catch (err) {
        const name = err instanceof DOMException ? err.name : ""
        fail(
          name === "NotAllowedError" || name === "SecurityError" ? "not-allowed" : "audio-capture",
        )
        return
      }
      // Cancelled while the permission prompt was up.
      if (cancelled.current) {
        stopMeter()
        return
      }
    }

    const r = new Recognition()
    r.lang =
      optionsRef.current.lang ?? (document.documentElement.lang || navigator.language || "en-US")
    r.continuous = true
    r.interimResults = true
    r.onstart = () => setStatus("listening")
    r.onresult = (event) => {
      let interim = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (!result) continue
        if (result.isFinal) finalText.current += result[0].transcript
        else interim += result[0].transcript
      }
      setTranscript(finalText.current)
      setInterim(interim)
    }
    r.onerror = (event) => {
      if (event.error === "aborted") return
      fail(toError(event.error))
    }
    r.onend = () => {
      recognition.current = null
      stopMeter()
      setInterim("")
      setStatus((s) => (s === "error" ? s : "idle"))
      const text = finalText.current.trim()
      if (!cancelled.current && text) optionsRef.current.onTranscript?.(text)
    }
    recognition.current = r
    try {
      r.start()
    } catch {
      fail("unknown")
    }
  }, [fail, startMeter, stopMeter])

  const stop = React.useCallback(() => {
    const r = recognition.current
    if (!r) return
    // Final results can arrive after stop(); show that instead of going idle at once.
    setStatus("transcribing")
    stopMeter()
    r.stop()
  }, [stopMeter])

  const cancel = React.useCallback(() => {
    cancelled.current = true
    recognition.current?.abort()
    recognition.current = null
    stopMeter()
    setInterim("")
    setStatus("idle")
  }, [stopMeter])

  const toggle = React.useCallback(() => {
    if (status === "listening") stop()
    else if (status === "requesting") cancel()
    else if (status !== "transcribing") void start()
  }, [status, start, stop, cancel])

  React.useEffect(
    () => () => {
      recognition.current?.abort()
      stopMeter()
    },
    [stopMeter],
  )

  return {
    status,
    error,
    supported,
    transcript,
    interimTranscript,
    level,
    start: () => void start(),
    stop,
    cancel,
    toggle,
  }
}

export type { DictationError, DictationStatus, UseChatcnDictationOptions, UseChatcnDictationResult }
export { dictationErrorMessages, useChatcnDictation }
