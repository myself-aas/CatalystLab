"use client"

import * as React from "react"
import type { DiffFile, HunkDecision } from "@/lib/chatcn-diff"

/** Decisions per file path, then per hunk id. Hunks with no entry are pending. */
type ReviewDecisions = Record<string, Record<string, HunkDecision>>

interface ReviewProgress {
  total: number
  accepted: number
  rejected: number
  pending: number
  /** Every hunk has a decision. */
  done: boolean
}

interface UseChatcnDiffReviewOptions {
  defaultDecisions?: ReviewDecisions
  onChange?: (decisions: ReviewDecisions) => void
}

interface ChatcnDiffReview {
  decisions: ReviewDecisions
  /** Sets or clears (`undefined`) one hunk's decision. */
  decide: (path: string, hunkId: string, decision: HunkDecision | undefined) => void
  /** Applies a decision to every hunk of one file. */
  decideFile: (path: string, decision: HunkDecision | undefined) => void
  /** Applies a decision to every hunk of every file, as one undo step. */
  decideAll: (decision: HunkDecision | undefined) => void
  /** Reverts the last change, including a whole Accept all. */
  undo: () => void
  canUndo: boolean
  reset: () => void
  /** Counts for one file, or for the whole change set. */
  progress: (path?: string) => ReviewProgress
}

const HISTORY = 50

function fileDecisions(file: DiffFile, decision: HunkDecision | undefined) {
  const out: Record<string, HunkDecision> = {}
  if (decision) for (const hunk of file.hunks) out[hunk.id] = decision
  return out
}

/**
 * Review state for a multi-file change: per-hunk accept and reject, bulk actions, and undo.
 * Pass `decisions[path]` to a `DiffViewer` and wire its `onDecisionChange` to `decide`.
 */
function useChatcnDiffReview(
  files: DiffFile[],
  options: UseChatcnDiffReviewOptions = {},
): ChatcnDiffReview {
  const [state, setState] = React.useState<{
    decisions: ReviewDecisions
    history: ReviewDecisions[]
  }>(() => ({ decisions: options.defaultDecisions ?? {}, history: [] }))
  const { decisions } = state

  const filesRef = React.useRef(files)
  filesRef.current = files

  // Pure updaters only: StrictMode may run them twice. `onChange` fires from an effect.
  const commit = React.useCallback((next: (prev: ReviewDecisions) => ReviewDecisions) => {
    setState((prev) => {
      const value = next(prev.decisions)
      if (value === prev.decisions) return prev
      return { decisions: value, history: [...prev.history.slice(-(HISTORY - 1)), prev.decisions] }
    })
  }, [])

  const onChange = React.useRef(options.onChange)
  onChange.current = options.onChange
  const first = React.useRef(true)
  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    onChange.current?.(decisions)
  }, [decisions])

  const decide = React.useCallback(
    (path: string, hunkId: string, decision: HunkDecision | undefined) =>
      commit((prev) => {
        if (prev[path]?.[hunkId] === decision) return prev
        const file = { ...prev[path] }
        if (decision) file[hunkId] = decision
        else delete file[hunkId]
        return { ...prev, [path]: file }
      }),
    [commit],
  )

  const decideFile = React.useCallback(
    (path: string, decision: HunkDecision | undefined) =>
      commit((prev) => {
        const file = filesRef.current.find((f) => f.path === path)
        if (!file) return prev
        return { ...prev, [path]: fileDecisions(file, decision) }
      }),
    [commit],
  )

  const decideAll = React.useCallback(
    (decision: HunkDecision | undefined) =>
      commit(() =>
        Object.fromEntries(filesRef.current.map((f) => [f.path, fileDecisions(f, decision)])),
      ),
    [commit],
  )

  const undo = React.useCallback(() => {
    setState((prev) => {
      const previous = prev.history[prev.history.length - 1]
      if (!previous) return prev
      return { decisions: previous, history: prev.history.slice(0, -1) }
    })
  }, [])

  const reset = React.useCallback(() => setState({ decisions: {}, history: [] }), [])

  const progress = React.useCallback(
    (path?: string): ReviewProgress => {
      const scope = path === undefined ? files : files.filter((f) => f.path === path)
      let total = 0
      let accepted = 0
      let rejected = 0
      for (const file of scope) {
        for (const hunk of file.hunks) {
          total++
          const d = decisions[file.path]?.[hunk.id]
          if (d === "accepted") accepted++
          else if (d === "rejected") rejected++
        }
      }
      const pending = total - accepted - rejected
      return { total, accepted, rejected, pending, done: total > 0 && pending === 0 }
    },
    [files, decisions],
  )

  return {
    decisions,
    decide,
    decideFile,
    decideAll,
    undo,
    canUndo: state.history.length > 0,
    reset,
    progress,
  }
}

export type { ChatcnDiffReview, ReviewDecisions, ReviewProgress, UseChatcnDiffReviewOptions }
export { useChatcnDiffReview }
