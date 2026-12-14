"use client"

import * as React from "react"

/** What to meter: a microphone or WebRTC stream, or an `<audio>` or `<video>` element. */
type ChatcnAudioSource = MediaStream | HTMLMediaElement | null | undefined

interface UseChatcnAudioLevelOptions {
  /**
   * How often the returned `level` and `bands` state update, in Hz. Default 20, enough for React
   * bars. Set 0 to skip state entirely and read `getLevel` and `getBands` from an animation frame.
   */
  updateRate?: number
  /** Band count for the `bands` state. Default 0 (no band state). `getBands(n)` works regardless. */
  bands?: number
  /** Quietest level that still registers, in dBFS. Default -60. */
  floorDb?: number
  /** Level that reads as full scale, in dBFS. Default -12, about loud speech at arm's length. */
  ceilingDb?: number
  /** Rise rate of the envelope, per second. Higher is snappier. Default 30. */
  attack?: number
  /** Fall rate of the envelope, per second. Default 7, so syllables decay instead of blinking. */
  release?: number
  /** Lowest and highest frequency for bands, in Hz. Default 80 to 8000, the speech range. */
  frequencyRange?: [number, number]
  /**
   * Learn the room's noise floor and read it as silence, so fans, hum and hiss do not keep the
   * meter twitching between words. The floor follows quiet moments quickly and rises only slowly,
   * so speech is never mistaken for noise. Default true.
   */
  adaptiveFloor?: boolean
}

interface UseChatcnAudioLevelResult {
  /** Smoothed level from 0 to 1, updated `updateRate` times a second. */
  level: number
  /** `bands` band levels, lowest first. Empty unless the `bands` option is set. */
  bands: number[]
  /** The current smoothed level. Cheap; call it every frame. */
  getLevel: () => number
  /** `count` log-spaced band levels from 0 to 1, lowest first. */
  getBands: (count: number) => Float32Array
  /** True while a source is connected and the audio context is running. */
  active: boolean
  /** Set when the browser refused to meter the source, for example a cross-origin media URL. */
  error: Error | undefined
}

/* -------------------------------------------------------------------------------------------------
 * Element sources
 *
 * `createMediaElementSource` can be called once per element, ever, and it takes over the
 * element's output. Cache the node per element and route it back to the speakers.
 * -----------------------------------------------------------------------------------------------*/

const elementNodes = new WeakMap<
  HTMLMediaElement,
  { context: AudioContext; node: MediaElementAudioSourceNode }
>()

let sharedContext: AudioContext | null = null

/** How far above the learned noise floor a sound must be to move the meter, in dB. */
const NOISE_MARGIN_DB = 6
/** The floor never climbs closer than this to full scale, so loud speech keeps its range. */
const NOISE_HEADROOM_DB = 24
function getContext() {
  if (!sharedContext || sharedContext.state === "closed") {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    sharedContext = new Ctor()
  }
  return sharedContext
}

/**
 * Web Audio level meter for a `MediaStream` or a media element. Gives a perceptual level (dBFS
 * mapped onto 0 to 1 with a fast attack and a slower release, so it reads like speech, not like
 * a flickering number) and log-spaced frequency bands for visualizers.
 *
 * Pass `null` to disconnect. One shared `AudioContext` serves every meter on the page; it resumes
 * on the next user gesture if the browser started it suspended.
 */
function useChatcnAudioLevel(
  source: ChatcnAudioSource,
  options: UseChatcnAudioLevelOptions = {},
): UseChatcnAudioLevelResult {
  const {
    updateRate = 20,
    bands: bandCount = 0,
    floorDb = -60,
    ceilingDb = -12,
    attack = 30,
    release = 7,
    frequencyRange = [80, 8000],
    adaptiveFloor = true,
  } = options
  const [level, setLevel] = React.useState(0)
  const [bands, setBands] = React.useState<number[]>([])
  const [active, setActive] = React.useState(false)
  const [error, setError] = React.useState<Error>()

  const cfg = React.useRef({ floorDb, ceilingDb, attack, release, frequencyRange, adaptiveFloor })
  cfg.current = { floorDb, ceilingDb, attack, release, frequencyRange, adaptiveFloor }

  const s = React.useRef({
    analyser: null as AnalyserNode | null,
    time: null as Float32Array<ArrayBuffer> | null,
    freq: null as Uint8Array<ArrayBuffer> | null,
    envelope: 0,
    last: 0,
    sampleRate: 48000,
    /** The learned noise floor, in dBFS. */
    noise: Number.NEGATIVE_INFINITY,
  })

  // One computation per frame, however many readers call it.
  const getLevel = React.useCallback(() => {
    const st = s.current
    const analyser = st.analyser
    if (!analyser || !st.time) return 0
    const now = performance.now()
    if (now - st.last < 8) return st.envelope
    const dt = st.last ? Math.min(0.1, (now - st.last) / 1000) : 1 / 60
    st.last = now
    analyser.getFloatTimeDomainData(st.time)
    let sum = 0
    for (let i = 0; i < st.time.length; i++) {
      const v = st.time[i] ?? 0
      sum += v * v
    }
    const rms = Math.sqrt(sum / st.time.length)
    const db = 20 * Math.log10(rms || 1e-8)
    const { floorDb, ceilingDb: hi, attack: up, release: down, adaptiveFloor } = cfg.current
    let lo = floorDb
    if (adaptiveFloor) {
      // Minimum tracking: fall to quieter readings within a few frames, climb 3 dB a second at
      // most. The pauses between syllables keep pulling it back down while someone talks.
      const noise = Number.isFinite(st.noise) ? st.noise : floorDb
      const next = db < noise ? noise + (db - noise) * (1 - Math.exp(-12 * dt)) : noise + 3 * dt
      st.noise = Math.min(hi - NOISE_HEADROOM_DB, Math.max(floorDb, next))
      // Sit a little above the floor, so its own flutter stays at zero.
      lo = Math.max(floorDb, st.noise + NOISE_MARGIN_DB)
    }
    const target = Math.min(1, Math.max(0, (db - lo) / (hi - lo)))
    const rate = target > st.envelope ? up : down
    st.envelope += (target - st.envelope) * (1 - Math.exp(-rate * dt))
    return st.envelope
  }, [])

  const getBands = React.useCallback((count: number) => {
    const out = new Float32Array(Math.max(0, count))
    const st = s.current
    const analyser = st.analyser
    if (!analyser || !st.freq || count <= 0) return out
    analyser.getByteFrequencyData(st.freq)
    const [fLo, fHi] = cfg.current.frequencyRange
    const nyquist = st.sampleRate / 2
    const bins = st.freq.length
    const ratio = fHi / fLo
    for (let i = 0; i < count; i++) {
      const a = fLo * ratio ** (i / count)
      const b = fLo * ratio ** ((i + 1) / count)
      const from = Math.min(bins - 1, Math.floor((a / nyquist) * bins))
      const to = Math.min(bins, Math.max(from + 1, Math.ceil((b / nyquist) * bins)))
      let sum = 0
      for (let j = from; j < to; j++) sum += st.freq[j] ?? 0
      // Bytes already sit on a dB scale; a gentle curve lifts quiet bands so speech fills the meter.
      out[i] = Math.min(1, (sum / (to - from) / 255) ** 1.4 * 1.35)
    }
    return out
  }, [])

  React.useEffect(() => {
    if (!source || typeof window === "undefined") return
    let context: AudioContext
    let input: AudioNode
    let disconnectInput = () => {}
    try {
      if (source instanceof MediaStream) {
        if (source.getAudioTracks().length === 0) return
        context = getContext()
        const node = context.createMediaStreamSource(source)
        input = node
        disconnectInput = () => node.disconnect()
      } else {
        let cached = elementNodes.get(source)
        if (!cached) {
          const ctx = getContext()
          const node = ctx.createMediaElementSource(source)
          // The element now plays through Web Audio; keep it audible.
          node.connect(ctx.destination)
          cached = { context: ctx, node }
          elementNodes.set(source, cached)
        }
        context = cached.context
        input = cached.node
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)))
      return
    }

    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.72
    input.connect(analyser)
    const st = s.current
    st.analyser = analyser
    st.time = new Float32Array(analyser.fftSize)
    st.freq = new Uint8Array(analyser.frequencyBinCount)
    st.sampleRate = context.sampleRate
    st.envelope = 0
    st.last = 0
    st.noise = Number.NEGATIVE_INFINITY
    setError(undefined)

    const resume = () => {
      if (context.state === "suspended") void context.resume()
    }
    resume()
    const onState = () => setActive(context.state === "running")
    onState()
    context.addEventListener("statechange", onState)
    window.addEventListener("pointerdown", resume, { capture: true })
    window.addEventListener("keydown", resume, { capture: true })
    if (!(source instanceof MediaStream)) source.addEventListener("play", resume)

    return () => {
      context.removeEventListener("statechange", onState)
      window.removeEventListener("pointerdown", resume, { capture: true })
      window.removeEventListener("keydown", resume, { capture: true })
      if (!(source instanceof MediaStream)) source.removeEventListener("play", resume)
      try {
        input.disconnect(analyser)
      } catch {
        // Already disconnected.
      }
      disconnectInput()
      st.analyser = null
      st.time = null
      st.freq = null
      st.envelope = 0
      setActive(false)
      setLevel(0)
      setBands([])
    }
  }, [source])

  // State updates for React consumers, throttled to `updateRate`.
  React.useEffect(() => {
    if (!source || updateRate <= 0) return
    let raf = 0
    let last = 0
    const interval = 1000 / updateRate
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const value = getLevel()
      if (now - last < interval) return
      last = now
      setLevel(Math.round(value * 1000) / 1000)
      if (bandCount > 0) setBands(Array.from(getBands(bandCount)))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [source, updateRate, bandCount, getLevel, getBands])

  return { level, bands, getLevel, getBands, active, error }
}

export type { ChatcnAudioSource, UseChatcnAudioLevelOptions, UseChatcnAudioLevelResult }
export { useChatcnAudioLevel }
