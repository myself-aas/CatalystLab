"use client"

import * as React from "react"
import type { TranscriptSegment } from "@/components/ui/chatcn/transcript"
import { type ChatcnLevel, readLevel } from "@/hooks/use-chatcn-voice-canvas"
import { createChatcnSpeechLevel } from "@/hooks/use-chatcn-voice-simulator"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** Every state a voice session moves through. The orb's states plus the connection's own. */
type ChatcnVoiceSessionState =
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

/** One step of a scripted conversation. Give `user`, `assistant`, or both. */
interface ChatcnVoiceScriptTurn {
  /** What the user says. Spoken word by word with interim text, then settled. */
  user?: string
  /** What the agent says in reply. */
  assistant?: string
  /** The user cuts in after this many words of `assistant`. The next turn's `user` is the barge-in. */
  interruptAfter?: number
  /** Silence before this turn, in ms. Default 600. */
  pause?: number
}

interface UseChatcnVoiceMockOptions {
  script: ChatcnVoiceScriptTurn[]
  /** Reply to typed messages once the script runs out of assistant turns. */
  fallbackReply?: string | ((text: string) => string)
  /** Start connecting on mount. Default false. */
  autoStart?: boolean
  /** Connection time in ms. Default 1400. */
  connectMs?: number
  /** Time to first word after the user stops, in ms. Default 900. */
  thinkingMs?: number
  /** Words per second while the user speaks. Default 2.8. */
  userRate?: number
  /** Words per second while the agent speaks. Default 3.1. */
  assistantRate?: number
  /** A real input level, for example a microphone meter. Replaces the simulated user voice. */
  inputLevel?: ChatcnLevel
}

interface UseChatcnVoiceMockResult {
  state: ChatcnVoiceSessionState
  segments: TranscriptSegment[]
  /** Epoch ms when the call connected. Undefined before. */
  startedAt: number | undefined
  /** Epoch ms when the call ended. */
  endedAt: number | undefined
  /** The user's level: simulated while they speak, or the real `inputLevel`. */
  getInputLevel: () => number
  /** The agent's level while it speaks. */
  getOutputLevel: () => number
  muted: boolean
  setMuted: (muted: boolean) => void
  /** Connect and play the script from the top. */
  start: () => void
  /** Hang up. The transcript stays. */
  end: () => void
  /** Send a typed message. Interrupts the agent if it is speaking, then replies. */
  sendText: (text: string) => void
  /** Barge in by voice: cut the agent off where it is. */
  interrupt: () => void
  /** Drop the connection, to show the error state. */
  fail: () => void
  /** Reconnect after an error, keeping the transcript. */
  reconnect: () => void
}

/* -------------------------------------------------------------------------------------------------
 * Engine
 * -----------------------------------------------------------------------------------------------*/

const CANCELLED = Symbol("cancelled")

function words(text: string) {
  return text.split(/(?<=\s)/)
}

/**
 * A scripted voice engine for demos, tests and design work. It drives the same props a realtime
 * provider would: session state, transcript segments with interim text, input and output levels,
 * barge-in, typed messages mid-call, mute, drop and reconnect. Spread it into `VoiceSession`.
 *
 * Swap it for a provider adapter later; the components never know the difference.
 */
function useChatcnVoiceMock(options: UseChatcnVoiceMockOptions): UseChatcnVoiceMockResult {
  const opts = React.useRef(options)
  opts.current = options

  const [state, setState] = React.useState<ChatcnVoiceSessionState>("idle")
  const [segments, setSegments] = React.useState<TranscriptSegment[]>([])
  const [startedAt, setStartedAt] = React.useState<number>()
  const [endedAt, setEndedAt] = React.useState<number>()
  const [muted, setMutedState] = React.useState(false)

  const [user] = React.useState(() => createChatcnSpeechLevel({ seed: 3 }))
  const [agent] = React.useState(() => createChatcnSpeechLevel({ seed: 7, loudness: 0.85 }))

  const e = React.useRef({
    token: { cancelled: false },
    segments: [] as TranscriptSegment[],
    cursor: 0,
    startedAt: 0,
    muted: false,
    speakingId: undefined as string | undefined,
    speakingRest: "",
    nextId: 0,
  })

  const publish = React.useCallback(() => setSegments([...e.current.segments]), [])
  const patch = React.useCallback(
    (id: string, change: Partial<TranscriptSegment>) => {
      e.current.segments = e.current.segments.map((s) => (s.id === id ? { ...s, ...change } : s))
      publish()
    },
    [publish],
  )
  const add = React.useCallback(
    (segment: Omit<TranscriptSegment, "id" | "at">) => {
      const id = `seg-${e.current.nextId++}`
      const at = e.current.startedAt ? Date.now() - e.current.startedAt : 0
      e.current.segments = [...e.current.segments, { id, at, ...segment }]
      publish()
      return id
    },
    [publish],
  )

  const cancel = React.useCallback(() => {
    e.current.token.cancelled = true
    e.current.token = { cancelled: false }
    user.setSpeaking(false)
    agent.setSpeaking(false)
    return e.current.token
  }, [user, agent])

  /** Waits, then throws if this run was cancelled in the meantime. */
  const stepper = (token: { cancelled: boolean }) => async (ms: number) => {
    await new Promise((resolve) => window.setTimeout(resolve, ms))
    if (token.cancelled) throw CANCELLED
  }

  const userSays = React.useCallback(
    async (text: string, step: (ms: number) => Promise<void>) => {
      // Muted: wait until the user unmutes.
      while (e.current.muted) await step(200)
      setState("listening")
      await step(350)
      user.setSpeaking(true)
      const id = add({ role: "user", text: "", interim: "" })
      const parts = words(text)
      const rate = opts.current.userRate ?? 2.8
      let settled = ""
      let pending = ""
      for (let i = 0; i < parts.length; i++) {
        await step(1000 / rate)
        pending += parts[i]
        // The recognizer settles a few words at a time, the way real interim results behave.
        if ((i + 1) % 4 === 0) {
          settled += pending
          pending = ""
        }
        patch(id, { text: settled, interim: pending })
      }
      user.setSpeaking(false)
      await step(250)
      patch(id, { text: text.trim(), interim: undefined })
    },
    [add, patch, user],
  )

  const agentSays = React.useCallback(
    async (text: string, step: (ms: number) => Promise<void>, interruptAfter?: number) => {
      setState("thinking")
      await step(opts.current.thinkingMs ?? 900)
      setState("speaking")
      agent.setSpeaking(true)
      const id = add({ role: "assistant", text: "", live: true })
      const parts = words(text)
      const rate = opts.current.assistantRate ?? 3.1
      let spoken = ""
      e.current.speakingId = id
      for (let i = 0; i < parts.length; i++) {
        spoken += parts[i]
        e.current.speakingRest = parts.slice(i + 1).join("")
        patch(id, { text: spoken })
        if (interruptAfter !== undefined && i + 1 >= interruptAfter) {
          // Barge-in: the user starts talking over the reply.
          agent.setSpeaking(false)
          e.current.speakingId = undefined
          patch(id, {
            text: spoken.trimEnd(),
            live: false,
            interrupted: true,
            unspoken: e.current.speakingRest.trim() || undefined,
          })
          setState("interrupted")
          await step(650)
          return
        }
        await step(1000 / rate)
      }
      agent.setSpeaking(false)
      e.current.speakingId = undefined
      patch(id, { text: text.trim(), live: false })
    },
    [add, patch, agent],
  )

  /** Plays the script from the cursor, then waits in listening. */
  const play = React.useCallback(
    async (token: { cancelled: boolean }) => {
      const step = stepper(token)
      try {
        const script = opts.current.script
        while (e.current.cursor < script.length) {
          const turn = script[e.current.cursor] as ChatcnVoiceScriptTurn
          e.current.cursor++
          await step(turn.pause ?? 600)
          if (turn.user) await userSays(turn.user, step)
          if (turn.assistant) await agentSays(turn.assistant, step, turn.interruptAfter)
        }
        setState(e.current.muted ? "muted" : "listening")
      } catch (err) {
        if (err !== CANCELLED) throw err
      }
    },
    [userSays, agentSays],
  )

  const connect = React.useCallback(
    async (token: { cancelled: boolean }, as: "connecting" | "reconnecting") => {
      const step = stepper(token)
      setState(as)
      try {
        await step(opts.current.connectMs ?? 1400)
      } catch {
        return false
      }
      if (as === "connecting") {
        const now = Date.now()
        e.current.startedAt = now
        setStartedAt(now)
      }
      return true
    },
    [],
  )

  const start = React.useCallback(() => {
    const token = cancel()
    e.current.segments = []
    e.current.cursor = 0
    publish()
    setEndedAt(undefined)
    setStartedAt(undefined)
    void connect(token, "connecting").then((ok) => {
      if (ok) void play(token)
    })
  }, [cancel, connect, play, publish])

  /** Cuts the agent off where it is, keeping what it said. */
  const cutOff = React.useCallback(() => {
    const id = e.current.speakingId
    if (!id) return false
    const seg = e.current.segments.find((s) => s.id === id)
    patch(id, {
      text: seg?.text.trimEnd() ?? "",
      live: false,
      interrupted: true,
      unspoken: e.current.speakingRest.trim() || undefined,
    })
    e.current.speakingId = undefined
    return true
  }, [patch])

  const interrupt = React.useCallback(() => {
    const token = cancel()
    if (!cutOff()) return
    setState("interrupted")
    window.setTimeout(() => {
      if (!token.cancelled) setState(e.current.muted ? "muted" : "listening")
    }, 650)
  }, [cancel, cutOff])

  const sendText = React.useCallback(
    (text: string) => {
      const trimmed = text.trim()
      if (!trimmed) return
      const token = cancel()
      cutOff()
      add({ role: "user", text: trimmed, channel: "text" })
      const step = stepper(token)
      // Reply with the next scripted assistant turn, or the fallback once the script runs out.
      const script = opts.current.script
      let reply: string | undefined
      while (e.current.cursor < script.length && reply === undefined) {
        reply = script[e.current.cursor]?.assistant
        e.current.cursor++
      }
      if (reply === undefined) {
        const fb = opts.current.fallbackReply
        reply =
          typeof fb === "function" ? fb(trimmed) : (fb ?? "Got it. I'll take that into account.")
      }
      const answer = reply
      void (async () => {
        try {
          await agentSays(answer, step)
          setState(e.current.muted ? "muted" : "listening")
        } catch (err) {
          if (err !== CANCELLED) throw err
        }
      })()
    },
    [add, agentSays, cancel, cutOff],
  )

  const end = React.useCallback(() => {
    cancel()
    cutOff()
    setState("ended")
    setEndedAt(Date.now())
  }, [cancel, cutOff])

  const fail = React.useCallback(() => {
    cancel()
    cutOff()
    setState("error")
  }, [cancel, cutOff])

  const reconnect = React.useCallback(() => {
    const token = cancel()
    void connect(token, "reconnecting").then((ok) => {
      if (ok) void play(token)
    })
  }, [cancel, connect, play])

  const setMuted = React.useCallback((next: boolean) => {
    e.current.muted = next
    setMutedState(next)
    setState((s) =>
      next && s === "listening" ? "muted" : !next && s === "muted" ? "listening" : s,
    )
  }, [])

  const getInputLevel = React.useCallback(() => {
    if (e.current.muted) return 0
    const real = opts.current.inputLevel
    return real !== undefined ? readLevel(real) : user.getLevel()
  }, [user])
  const getOutputLevel = agent.getLevel

  React.useEffect(() => {
    if (opts.current.autoStart) start()
    return () => {
      e.current.token.cancelled = true
    }
  }, [start])

  return {
    state,
    segments,
    startedAt,
    endedAt,
    getInputLevel,
    getOutputLevel,
    muted,
    setMuted,
    start,
    end,
    sendText,
    interrupt,
    fail,
    reconnect,
  }
}

export type {
  ChatcnVoiceScriptTurn,
  ChatcnVoiceSessionState,
  UseChatcnVoiceMockOptions,
  UseChatcnVoiceMockResult,
}
export { useChatcnVoiceMock }
