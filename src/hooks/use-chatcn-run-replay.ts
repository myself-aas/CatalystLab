"use client"

import * as React from "react"

/**
 * Playhead for a recorded or live agent session: a list of frames (screenshots, steps) and the
 * one on screen.
 *
 * - Live: the playhead follows the newest frame as frames arrive. Seeking back stops following;
 *   `goLive()`, or playing up to the newest frame, follows again.
 * - Replay: `play()` steps through frames, holding each for its duration, and stops on the last.
 *   Playing from the last frame starts over.
 * - Controlled (`index` plus `onIndexChange`) or uncontrolled (`defaultIndex`).
 */

export interface UseChatcnRunReplayOptions {
  /** Number of frames so far. */
  count: number
  /** The session is still running and new frames may arrive. */
  live?: boolean
  /** How long playback holds each frame, in ms. A number, or one per frame. Default 1400. */
  durationMs?: number | ((index: number) => number)
  index?: number
  defaultIndex?: number
  onIndexChange?: (index: number) => void
}

export interface ChatcnRunReplay {
  index: number
  playing: boolean
  /** Live and showing the newest frame. */
  following: boolean
  atStart: boolean
  atEnd: boolean
  play: () => void
  pause: () => void
  toggle: () => void
  seek: (index: number) => void
  next: () => void
  prev: () => void
  /** Jump to the newest frame and follow again. */
  goLive: () => void
}

const clamp = (value: number, count: number) => Math.max(0, Math.min(count - 1, value))

export function useChatcnRunReplay({
  count,
  live = false,
  durationMs = 1400,
  index: indexProp,
  defaultIndex,
  onIndexChange,
}: UseChatcnRunReplayOptions): ChatcnRunReplay {
  const last = Math.max(0, count - 1)
  const [indexState, setIndexState] = React.useState(defaultIndex ?? (live ? last : 0))
  const [following, setFollowing] = React.useState(live)
  const [playing, setPlaying] = React.useState(false)
  const raw = indexProp ?? indexState
  const index = count === 0 ? 0 : clamp(raw, count)

  const onChange = React.useRef(onIndexChange)
  onChange.current = onIndexChange
  const set = React.useCallback(
    (next: number) => {
      if (indexProp === undefined) setIndexState(next)
      onChange.current?.(next)
    },
    [indexProp],
  )

  // Following: new frames move the playhead with them.
  React.useEffect(() => {
    if (live && following && count > 0 && index !== last) set(last)
  }, [live, following, count, index, last, set])

  // A session that ends stops following, so the replay opens on the last frame it showed. One that
  // comes back (a reconnect after an error) follows the newest frame again.
  React.useEffect(() => {
    setFollowing(live)
  }, [live])

  const durationFor = React.useRef(durationMs)
  durationFor.current = durationMs

  React.useEffect(() => {
    if (!playing) return
    if (index >= last) {
      setPlaying(false)
      if (live) setFollowing(true)
      return
    }
    const d = durationFor.current
    const wait = typeof d === "function" ? d(index) : d
    const id = window.setTimeout(() => set(index + 1), wait)
    return () => window.clearTimeout(id)
  }, [playing, index, last, live, set])

  const seek = React.useCallback(
    (next: number) => {
      const target = clamp(next, count)
      set(target)
      if (live) setFollowing(target === last)
    },
    [count, last, live, set],
  )

  const play = React.useCallback(() => {
    if (count < 2) return
    if (index >= last) {
      set(0)
      if (live) setFollowing(false)
    }
    setPlaying(true)
  }, [count, index, last, live, set])

  const pause = React.useCallback(() => setPlaying(false), [])
  // Stable callbacks, so memoized thumbnails and controls do not re-render on every frame.
  const toggle = React.useCallback(() => (playing ? pause() : play()), [playing, pause, play])
  const seekStop = React.useCallback(
    (next: number) => {
      setPlaying(false)
      seek(next)
    },
    [seek],
  )
  const next = React.useCallback(() => seekStop(index + 1), [seekStop, index])
  const prev = React.useCallback(() => seekStop(index - 1), [seekStop, index])
  const goLive = React.useCallback(() => {
    setPlaying(false)
    setFollowing(true)
    set(last)
  }, [set, last])

  return {
    index,
    playing,
    following: live && following,
    atStart: index === 0,
    atEnd: index >= last,
    play,
    pause,
    toggle,
    seek: seekStop,
    next,
    prev,
    goLive,
  }
}
