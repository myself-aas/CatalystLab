"use client"

import * as React from "react"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

export type ReadAloudStatus = "idle" | "loading" | "playing" | "paused" | "error"

/** When a sentence is spoken in the audio, in seconds. Index-aligned with `splitSentences`. */
export interface ReadAloudTiming {
  start: number
  end: number
}

/** What `onSynthesize` may return: a URL, or a URL with sentence timings. */
export interface ReadAloudSynthesis {
  url: string
  timings?: ReadAloudTiming[]
}

export interface ReadAloudSentence {
  text: string
  /** Character offsets in the source text. */
  start: number
  end: number
}

export interface UseChatcnReadAloudOptions {
  /** The message text. Spoken by the speech engine and split into sentences for highlighting. */
  text: string
  /** A ready audio URL. Wins over `onSynthesize` and speech. */
  src?: string
  /** Sentence timings for `src`, for highlighting the sentence being read. */
  timings?: ReadAloudTiming[]
  /** Generate speech on demand. Called once; the result is reused for replays. */
  onSynthesize?: (
    text: string,
    options: { signal: AbortSignal },
  ) => Promise<string | ReadAloudSynthesis>
  /** Use the browser's Web Speech API when there is no audio. Default true. */
  speech?: boolean
  /** BCP 47 language for speech, for example `en-GB`. */
  lang?: string
  /** Preferred speech voice name, if installed. */
  voice?: string
  rate?: number
  defaultRate?: number
  onRateChange?: (rate: number) => void
  /** The sentence being read changed. `-1` when nothing is being read. */
  onSentenceChange?: (index: number) => void
  onEnd?: () => void
  onError?: (error: Error) => void
}

export interface UseChatcnReadAloudResult {
  status: ReadAloudStatus
  /** 0 to 1. */
  progress: number
  /** Seconds read so far. */
  elapsed: number
  /** Length in seconds when known (audio only). */
  duration?: number
  rate: number
  setRate: (rate: number) => void
  /** Index into `sentences` of the one being read, or -1. */
  sentence: number
  sentences: ReadAloudSentence[]
  /** False when there is no audio and the browser has no speech engine. */
  supported: boolean
  engine: "audio" | "speech" | null
  error?: string
  play: () => void
  pause: () => void
  toggle: () => void
  /** Stop and go back to idle. */
  stop: () => void
  retry: () => void
}

/* -------------------------------------------------------------------------------------------------
 * Sentences
 * -----------------------------------------------------------------------------------------------*/

/** Splits text into sentences with character offsets. Uses `Intl.Segmenter` where available. */
export function splitSentences(text: string, locale?: string): ReadAloudSentence[] {
  const out: ReadAloudSentence[] = []
  const push = (start: number, end: number) => {
    const raw = text.slice(start, end)
    const lead = raw.length - raw.trimStart().length
    const trimmed = raw.trim()
    if (trimmed)
      out.push({ text: trimmed, start: start + lead, end: start + lead + trimmed.length })
  }
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        l?: string,
        o?: { granularity: "sentence" },
      ) => { segment: (t: string) => Iterable<{ segment: string; index: number }> }
    }
  ).Segmenter
  if (Segmenter) {
    for (const s of new Segmenter(locale, { granularity: "sentence" }).segment(text))
      push(s.index, s.index + s.segment.length)
    return out
  }
  const re = /[^.!?。！？]+(?:[.!?。！？]+["')\]]*|$)\s*/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0].length === 0) break
    push(m.index, m.index + m[0].length)
  }
  return out
}

/* -------------------------------------------------------------------------------------------------
 * Hook
 * -----------------------------------------------------------------------------------------------*/

function speechAvailable() {
  return typeof window !== "undefined" && "speechSynthesis" in window
}

/**
 * Read a message aloud. Plays `src`, or the URL from `onSynthesize`, through an `Audio` element;
 * with neither, speaks through the Web Speech API one sentence at a time (reliable pause and
 * speed changes, and the sentence index comes for free). Pause and stop are instant.
 */
export function useChatcnReadAloud({
  text,
  src,
  timings: timingsProp,
  onSynthesize,
  speech = true,
  lang,
  voice,
  rate: rateProp,
  defaultRate = 1,
  onRateChange,
  onSentenceChange,
  onEnd,
  onError,
}: UseChatcnReadAloudOptions): UseChatcnReadAloudResult {
  const [status, setStatus] = React.useState<ReadAloudStatus>("idle")
  const [progress, setProgress] = React.useState(0)
  const [elapsed, setElapsed] = React.useState(0)
  const [duration, setDuration] = React.useState<number>()
  const [error, setError] = React.useState<string>()
  const [innerRate, setInnerRate] = React.useState(defaultRate)
  const [sentence, setSentence] = React.useState(-1)
  const [canSpeak, setCanSpeak] = React.useState(false)
  const rate = rateProp ?? innerRate

  const sentences = React.useMemo(() => splitSentences(text, lang), [text, lang])
  const engine: "audio" | "speech" | null =
    src || onSynthesize ? "audio" : speech && canSpeak ? "speech" : null

  React.useEffect(() => setCanSpeak(speechAvailable()), [])

  // Refs keep callbacks stable and let event handlers read the latest values.
  const latest = React.useRef({ onSentenceChange, onEnd, onError, rate, text, voice, lang })
  latest.current = { onSentenceChange, onEnd, onError, rate, text, voice, lang }
  const audio = React.useRef<HTMLAudioElement | null>(null)
  const resolved = React.useRef<{ url: string; timings?: ReadAloudTiming[] } | null>(null)
  const abort = React.useRef<AbortController | null>(null)
  const speechPos = React.useRef({ index: 0, char: 0 })
  const speechToken = React.useRef(0)
  const clock = React.useRef({ base: 0, since: 0 })
  const startTimer = React.useRef(0)

  const sentenceRef = React.useRef(-1)
  const report = React.useCallback((index: number) => {
    if (sentenceRef.current === index) return
    sentenceRef.current = index
    setSentence(index)
    latest.current.onSentenceChange?.(index)
  }, [])

  const fail = React.useCallback((message: string) => {
    setStatus("error")
    setError(message)
    latest.current.onError?.(new Error(message))
  }, [])

  /* ------------------------------ audio ------------------------------ */

  const timingsRef = React.useRef(timingsProp)
  timingsRef.current = resolved.current?.timings ?? timingsProp

  const ensureAudio = React.useCallback(
    (url: string) => {
      if (audio.current && audio.current.src === new URL(url, location.href).href)
        return audio.current
      audio.current?.pause()
      const el = new Audio(url)
      el.preload = "auto"
      el.playbackRate = latest.current.rate
      el.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(el.duration)) setDuration(el.duration)
      })
      el.addEventListener("playing", () => setStatus("playing"))
      el.addEventListener("ended", () => {
        setStatus("idle")
        setProgress(0)
        setElapsed(0)
        report(-1)
        latest.current.onEnd?.()
      })
      el.addEventListener("error", () =>
        fail("The audio could not load. Check your connection, then retry."),
      )
      audio.current = el
      return el
    },
    [fail, report],
  )

  // Follow the playhead every frame while audio plays.
  React.useEffect(() => {
    if (engine !== "audio" || status !== "playing") return
    let raf = 0
    const tick = () => {
      const el = audio.current
      if (el) {
        const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
        setElapsed(el.currentTime)
        setProgress(d ? el.currentTime / d : 0)
        const t = timingsRef.current
        if (t) report(t.findIndex((s) => el.currentTime >= s.start && el.currentTime < s.end))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [engine, status, report])

  const playAudio = React.useCallback(async () => {
    setError(undefined)
    let source = src ? { url: src, timings: timingsProp } : resolved.current
    if (!source && onSynthesize) {
      setStatus("loading")
      abort.current?.abort()
      const controller = new AbortController()
      abort.current = controller
      try {
        const result = await onSynthesize(latest.current.text, { signal: controller.signal })
        if (controller.signal.aborted) return
        source = typeof result === "string" ? { url: result } : result
        resolved.current = source
      } catch (err) {
        if (controller.signal.aborted) return
        fail(
          err instanceof Error && err.message
            ? err.message
            : "Speech could not be generated. Try again in a moment.",
        )
        return
      }
    }
    if (!source) return
    const el = ensureAudio(source.url)
    if (el.readyState < 3) setStatus("loading")
    try {
      await el.play()
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return
      fail("Playback was blocked. Press play again to start it.")
    }
  }, [src, timingsProp, onSynthesize, ensureAudio, fail])

  /* ------------------------------ speech ------------------------------ */

  const speakFrom = React.useCallback(
    (index: number, char: number) => {
      const synth = window.speechSynthesis
      const token = ++speechToken.current
      synth.cancel()
      const s = sentences[index]
      if (!s) {
        setStatus("idle")
        setProgress(0)
        setElapsed(0)
        report(-1)
        latest.current.onEnd?.()
        return
      }
      speechPos.current = { index, char }
      const utter = new SpeechSynthesisUtterance(s.text.slice(char))
      utter.rate = latest.current.rate
      if (latest.current.lang) utter.lang = latest.current.lang
      const wanted = latest.current.voice
      if (wanted) {
        const match = synth.getVoices().find((v) => v.name === wanted)
        if (match) utter.voice = match
      }
      const total = latest.current.text.length || 1
      utter.onstart = () => {
        if (token !== speechToken.current) return
        window.clearTimeout(startTimer.current)
        clock.current.since = performance.now()
        setStatus("playing")
        report(index)
        setProgress(s.start / total)
      }
      utter.onboundary = (event) => {
        if (token !== speechToken.current) return
        const at = char + event.charIndex
        speechPos.current = { index, char: at }
        setProgress((s.start + at) / total)
      }
      utter.onend = () => {
        if (token !== speechToken.current) return
        speakFrom(index + 1, 0)
      }
      utter.onerror = (event) => {
        if (token !== speechToken.current) return
        if (event.error === "interrupted" || event.error === "canceled") return
        fail("Speech stopped unexpectedly. Check your system voices, then retry.")
      }
      synth.speak(utter)
      // Some engines never start without installed voices: fail loudly instead of hanging.
      window.clearTimeout(startTimer.current)
      startTimer.current = window.setTimeout(() => {
        if (token === speechToken.current && !synth.speaking)
          fail("Speech did not start. Check that a system voice is installed, then retry.")
      }, 5000)
    },
    [sentences, fail, report],
  )

  // Elapsed time for speech: a clock that only runs while speaking.
  React.useEffect(() => {
    if (engine !== "speech" || status !== "playing") return
    const id = window.setInterval(() => {
      const c = clock.current
      setElapsed(c.base + (performance.now() - c.since) / 1000)
    }, 250)
    return () => window.clearInterval(id)
  }, [engine, status])

  /* ------------------------------ controls ------------------------------ */

  const play = React.useCallback(() => {
    if (engine === "audio") return void playAudio()
    if (engine !== "speech") return
    setError(undefined)
    if (status === "idle" || status === "error") {
      clock.current = { base: 0, since: performance.now() }
      setElapsed(0)
      setStatus("loading")
      speakFrom(0, 0)
      return
    }
    clock.current.since = performance.now()
    setStatus("loading")
    speakFrom(speechPos.current.index, speechPos.current.char)
  }, [engine, status, playAudio, speakFrom])

  const pause = React.useCallback(() => {
    if (engine === "audio") {
      audio.current?.pause()
      setStatus("paused")
      return
    }
    if (engine === "speech") {
      // Cancel rather than speechSynthesis.pause(): resuming is unreliable across browsers.
      speechToken.current++
      window.clearTimeout(startTimer.current)
      window.speechSynthesis.cancel()
      const c = clock.current
      if (status === "playing") c.base += (performance.now() - c.since) / 1000
      setStatus("paused")
    }
  }, [engine, status])

  const stop = React.useCallback(() => {
    abort.current?.abort()
    speechToken.current++
    window.clearTimeout(startTimer.current)
    if (speechAvailable()) window.speechSynthesis.cancel()
    if (audio.current) {
      audio.current.pause()
      audio.current.currentTime = 0
    }
    speechPos.current = { index: 0, char: 0 }
    setStatus("idle")
    setProgress(0)
    setElapsed(0)
    setError(undefined)
    report(-1)
  }, [report])

  const toggle = React.useCallback(() => {
    // While audio is still being prepared there is nothing to pause: cancel instead.
    if (status === "loading") stop()
    else if (status === "playing") pause()
    else play()
  }, [status, pause, play, stop])

  const setRate = React.useCallback(
    (next: number) => {
      if (rateProp === undefined) setInnerRate(next)
      onRateChange?.(next)
      latest.current.rate = next
      if (audio.current) audio.current.playbackRate = next
      // Speech cannot change speed mid-utterance: restart the current sentence where it was.
      if (engine === "speech" && status === "playing")
        speakFrom(speechPos.current.index, speechPos.current.char)
    },
    [rateProp, onRateChange, engine, status, speakFrom],
  )

  const retry = React.useCallback(() => {
    if (engine === "audio" && !src) resolved.current = null
    if (audio.current?.error) audio.current = null
    play()
  }, [engine, src, play])

  // A new text or source starts over.
  React.useEffect(() => {
    void text
    void src
    resolved.current = null
    setStatus("idle")
    setProgress(0)
    setElapsed(0)
    return () => {
      abort.current?.abort()
      speechToken.current++
      window.clearTimeout(startTimer.current)
      if (speechAvailable()) window.speechSynthesis.cancel()
      audio.current?.pause()
      audio.current = null
    }
  }, [text, src])

  return {
    status,
    progress,
    elapsed,
    duration,
    rate,
    setRate,
    sentence,
    sentences,
    supported: engine !== null,
    engine,
    error,
    play,
    pause,
    toggle,
    stop,
    retry,
  }
}
