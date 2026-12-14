"use client"

import * as React from "react"

export type CanvasBlockType = "title" | "heading" | "paragraph"

export interface CanvasBlock {
  id: string
  type: CanvasBlockType
  text: string
}

/** A suggested edit: replace `text.slice(from, to)` of one block with `insert`. */
export interface CanvasSuggestion {
  id: string
  blockId: string
  /** Start offset in the block text. */
  from: number
  /** End offset. Equal to `from` for a pure insertion. */
  to: number
  /** Replacement text. Empty for a pure deletion. Grows while `status` is `streaming`. */
  insert: string
  status?: "streaming" | "ready"
  /** A few words on why, shown next to Accept and Reject. */
  reason?: string
}

export interface CanvasVersion {
  id: string
  label: string
  createdAt: number
  blocks: CanvasBlock[]
}

/** Applies one suggestion to the blocks. */
export function applyCanvasSuggestion(blocks: CanvasBlock[], s: CanvasSuggestion): CanvasBlock[] {
  return blocks.map((b) =>
    b.id === s.blockId
      ? { ...b, text: b.text.slice(0, s.from) + s.insert + b.text.slice(s.to) }
      : b,
  )
}

/** Moves the other suggestions in the same block after an accepted one changed its length. */
function shift(list: CanvasSuggestion[], accepted: CanvasSuggestion): CanvasSuggestion[] {
  const delta = accepted.insert.length - (accepted.to - accepted.from)
  const out: CanvasSuggestion[] = []
  for (const s of list) {
    if (s.id === accepted.id) continue
    if (s.blockId !== accepted.blockId) out.push(s)
    else if (s.from >= accepted.to) out.push({ ...s, from: s.from + delta, to: s.to + delta })
    else if (s.to <= accepted.from) out.push(s)
    // Overlapping edits no longer apply to the new text: drop them.
  }
  return out
}

let seq = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`

export interface UseChatcnCanvasSuggestionsOptions {
  /** Label for the first entry in the version history. Defaults to "First draft". */
  firstVersionLabel?: string
}

/**
 * Document state for `Canvas`: the blocks, suggested edits that can stream in, accept and
 * reject (one or all), and a small version history that records each reviewed batch.
 */
export function useChatcnCanvasSuggestions(
  initialBlocks: CanvasBlock[],
  { firstVersionLabel = "First draft" }: UseChatcnCanvasSuggestionsOptions = {},
) {
  const [blocks, setBlocks] = React.useState(initialBlocks)
  const [suggestions, setSuggestions] = React.useState<CanvasSuggestion[]>([])
  // The first version's time is stamped after mount: a render must not read the clock (Next.js
  // prerender). Until then it carries the time of the first render on the client, set below.
  const [versions, setVersions] = React.useState<CanvasVersion[]>(() => [
    { id: "v1", label: firstVersionLabel, createdAt: 0, blocks: initialBlocks },
  ])
  React.useEffect(() => {
    const stamped = Date.now()
    setVersions((list) =>
      list.map((v) => (v.id === "v1" && v.createdAt === 0 ? { ...v, createdAt: stamped } : v)),
    )
  }, [])
  const [currentVersionId, setCurrentVersionId] = React.useState("v1")
  const batch = React.useRef({ accepted: 0 })
  const blocksRef = React.useRef(blocks)
  blocksRef.current = blocks
  const suggestionsRef = React.useRef(suggestions)
  suggestionsRef.current = suggestions

  const saveVersion = React.useCallback((label: string, snapshot = blocksRef.current) => {
    setVersions((list) => {
      const id = `v${list.length + 1}`
      setCurrentVersionId(id)
      return [...list, { id, label, createdAt: Date.now(), blocks: snapshot }]
    })
  }, [])

  // A reviewed batch with at least one accepted edit becomes a version.
  const settle = React.useCallback(
    (nextSuggestions: CanvasSuggestion[], nextBlocks: CanvasBlock[]) => {
      if (nextSuggestions.length > 0) return
      const n = batch.current.accepted
      batch.current.accepted = 0
      if (n > 0) saveVersion(`Accepted ${n} ${n === 1 ? "edit" : "edits"}`, nextBlocks)
    },
    [saveVersion],
  )

  const suggest = React.useCallback((s: Omit<CanvasSuggestion, "id"> & { id?: string }) => {
    const id = s.id ?? uid("s")
    setSuggestions((list) => [...list, { status: "ready", ...s, id }])
    return id
  }, [])

  /** Appends streamed text to a suggestion's insertion. */
  const append = React.useCallback((id: string, chunk: string) => {
    setSuggestions((list) =>
      list.map((s) => (s.id === id ? { ...s, insert: s.insert + chunk } : s)),
    )
  }, [])

  const finish = React.useCallback((id: string) => {
    setSuggestions((list) => list.map((s) => (s.id === id ? { ...s, status: "ready" } : s)))
  }, [])

  const accept = React.useCallback(
    (id: string) => {
      const s = suggestionsRef.current.find((x) => x.id === id)
      if (!s) return
      const nextBlocks = applyCanvasSuggestion(blocksRef.current, s)
      const nextSuggestions = shift(suggestionsRef.current, s)
      batch.current.accepted += 1
      setBlocks(nextBlocks)
      setSuggestions(nextSuggestions)
      settle(nextSuggestions, nextBlocks)
    },
    [settle],
  )

  const reject = React.useCallback(
    (id: string) => {
      const nextSuggestions = suggestionsRef.current.filter((x) => x.id !== id)
      setSuggestions(nextSuggestions)
      settle(nextSuggestions, blocksRef.current)
    },
    [settle],
  )

  const acceptAll = React.useCallback(() => {
    let nextBlocks = blocksRef.current
    let rest = suggestionsRef.current.filter((s) => s.status !== "streaming")
    const streaming = suggestionsRef.current.filter((s) => s.status === "streaming")
    // Apply from the end of each block backwards so earlier offsets stay valid.
    const ordered = [...rest].sort((a, b) =>
      a.blockId === b.blockId ? b.from - a.from : a.blockId < b.blockId ? -1 : 1,
    )
    for (const s of ordered) {
      if (!rest.some((r) => r.id === s.id)) continue
      nextBlocks = applyCanvasSuggestion(nextBlocks, s)
      rest = rest.filter(
        (r) => r.id !== s.id && !(r.blockId === s.blockId && r.to > s.from && r.from < s.to),
      )
      batch.current.accepted += 1
    }
    setBlocks(nextBlocks)
    setSuggestions(streaming)
    settle(streaming, nextBlocks)
  }, [settle])

  const rejectAll = React.useCallback(() => {
    const streaming = suggestionsRef.current.filter((s) => s.status === "streaming")
    setSuggestions(streaming)
    settle(streaming, blocksRef.current)
  }, [settle])

  const restoreVersion = React.useCallback(
    (id: string) => {
      const v = versions.find((x) => x.id === id)
      if (!v) return
      setBlocks(v.blocks)
      setSuggestions([])
      batch.current.accepted = 0
      setCurrentVersionId(id)
    },
    [versions],
  )

  return {
    blocks,
    setBlocks,
    suggestions,
    setSuggestions,
    suggest,
    append,
    finish,
    accept,
    reject,
    acceptAll,
    rejectAll,
    versions,
    currentVersionId,
    restoreVersion,
    saveVersion,
  }
}
