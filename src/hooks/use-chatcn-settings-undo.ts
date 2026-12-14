"use client"

import * as React from "react"

interface UndoOptions<T> {
  /** Runs when the undo window closes without an undo: this is where the delete really happens. */
  onCommit: (item: T) => void
  /** Undo window in ms. Default 5000. */
  timeout?: number
}

interface UndoQueue<T> {
  /** The item waiting to be committed, if any. */
  pending: T | undefined
  /** Starts an undo window for `item`. A previous pending item commits at once. */
  push: (item: T) => void
  /** Cancels the pending item. Returns it so the caller can put focus back. */
  undo: () => T | undefined
  /** Commits the pending item now, for example when its toast is closed. */
  commit: () => void
  /** Pause the timer while the pointer or focus is on the undo toast. */
  pause: () => void
  resume: () => void
}

/**
 * A timed undo for destructive actions: hide first, commit after the window closes. The server
 * never needs a restore endpoint, and anything still pending commits on unmount, so nothing is lost
 * when the panel closes.
 */
function useChatcnSettingsUndo<T>({ onCommit, timeout = 5000 }: UndoOptions<T>): UndoQueue<T> {
  const [pending, setPending] = React.useState<T>()
  const pendingRef = React.useRef<T | undefined>(undefined)
  const timer = React.useRef(0)
  const startedAt = React.useRef(0)
  const left = React.useRef(timeout)
  const onCommitRef = React.useRef(onCommit)
  onCommitRef.current = onCommit

  const clear = () => window.clearTimeout(timer.current)

  const commit = React.useCallback(() => {
    clear()
    const item = pendingRef.current
    pendingRef.current = undefined
    setPending(undefined)
    if (item !== undefined) onCommitRef.current(item)
  }, [])

  const arm = React.useCallback(
    (ms: number) => {
      clear()
      startedAt.current = Date.now()
      left.current = ms
      timer.current = window.setTimeout(commit, ms)
    },
    [commit],
  )

  const push = React.useCallback(
    (item: T) => {
      if (pendingRef.current !== undefined) commit()
      pendingRef.current = item
      setPending(item)
      arm(timeout)
    },
    [arm, commit, timeout],
  )

  const undo = React.useCallback(() => {
    clear()
    const item = pendingRef.current
    pendingRef.current = undefined
    setPending(undefined)
    return item
  }, [])

  const pause = React.useCallback(() => {
    if (pendingRef.current === undefined) return
    clear()
    left.current = Math.max(1000, left.current - (Date.now() - startedAt.current))
  }, [])

  const resume = React.useCallback(() => {
    if (pendingRef.current !== undefined) arm(left.current)
  }, [arm])

  // Closing the panel mid-window still deletes: the user already asked for it.
  React.useEffect(
    () => () => {
      clear()
      const item = pendingRef.current
      pendingRef.current = undefined
      if (item !== undefined) onCommitRef.current(item)
    },
    [],
  )

  return { pending, push, undo, commit, pause, resume }
}

export type { UndoOptions, UndoQueue }
export { useChatcnSettingsUndo }
