"use client"

import * as React from "react"

/** A rectangle in fractions of the image: `{ x: 0.25, y: 0.1, width: 0.5, height: 0.4 }`. */
export interface ChatcnMaskRect {
  x: number
  y: number
  width: number
  height: number
}

/** One brush stroke. Points and size are fractions of the image width and height. */
export interface ChatcnMaskStroke {
  points: Array<[number, number]>
  /** Brush diameter as a fraction of the image width. */
  size: number
}

export type ChatcnMaskMode = "rect" | "brush"

/** What the user marked for editing. `null` when nothing is marked. */
export type ChatcnMaskSelection =
  | { kind: "rect"; rect: ChatcnMaskRect }
  | { kind: "brush"; strokes: ChatcnMaskStroke[] }
  | null

interface Snapshot {
  rect: ChatcnMaskRect | null
  strokes: ChatcnMaskStroke[]
}

export interface UseChatcnMediaMaskOptions {
  mode?: ChatcnMaskMode
  defaultMode?: ChatcnMaskMode
  onModeChange?: (mode: ChatcnMaskMode) => void
  /** A selection to start from, for example when reopening an edit. */
  defaultSelection?: ChatcnMaskSelection
  onSelectionChange?: (selection: ChatcnMaskSelection) => void
}

export interface UseChatcnMediaMask {
  mode: ChatcnMaskMode
  setMode: (mode: ChatcnMaskMode) => void
  rect: ChatcnMaskRect | null
  strokes: ChatcnMaskStroke[]
  /** The stroke being drawn right now, not yet in history. */
  liveStroke: ChatcnMaskStroke | null
  selection: ChatcnMaskSelection
  /** Replace the rectangle. `commit: false` updates live while dragging without a history entry. */
  setRect: (rect: ChatcnMaskRect | null, options?: { commit?: boolean }) => void
  /** Save the live rectangle as one history entry, after a drag ends. */
  commitRect: () => void
  beginStroke: (point: [number, number], size: number) => void
  extendStroke: (point: [number, number]) => void
  endStroke: () => void
  undo: () => void
  redo: () => void
  clear: () => void
  canUndo: boolean
  canRedo: boolean
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/** Keeps a rectangle inside the image with a minimum size of 2% on each side. */
export function clampChatcnMaskRect(rect: ChatcnMaskRect): ChatcnMaskRect {
  const width = Math.min(1, Math.max(0.02, rect.width))
  const height = Math.min(1, Math.max(0.02, rect.height))
  return {
    x: Math.min(1 - width, clamp01(rect.x)),
    y: Math.min(1 - height, clamp01(rect.y)),
    width,
    height,
  }
}

function fromSelection(selection: ChatcnMaskSelection | undefined): Snapshot {
  if (selection?.kind === "rect") return { rect: selection.rect, strokes: [] }
  if (selection?.kind === "brush") return { rect: null, strokes: selection.strokes }
  return { rect: null, strokes: [] }
}

/**
 * State for marking a region of an image: a rectangle or brush strokes, with undo and redo.
 * Everything is stored in fractions of the image, so it survives resizes and maps onto the
 * image's real pixels when you build the mask with `chatcnMaskToDataUrl`.
 *
 * The two tools keep separate marks: switching tools never throws away the other one, and the
 * active tool decides which mark `selection` reports.
 */
export function useChatcnMediaMask({
  mode: modeProp,
  defaultMode = "rect",
  onModeChange,
  defaultSelection,
  onSelectionChange,
}: UseChatcnMediaMaskOptions = {}): UseChatcnMediaMask {
  const [modeState, setModeState] = React.useState<ChatcnMaskMode>(
    defaultSelection?.kind ?? defaultMode,
  )
  const mode = modeProp ?? modeState
  const [history, setHistory] = React.useState<{ stack: Snapshot[]; index: number }>(() => ({
    stack: [fromSelection(defaultSelection)],
    index: 0,
  }))
  const committed = history.stack[history.index] ?? { rect: null, strokes: [] }
  const [liveRect, setLiveRect] = React.useState<ChatcnMaskRect | null | undefined>(undefined)
  const [liveStroke, setLiveStroke] = React.useState<ChatcnMaskStroke | null>(null)

  const rect = liveRect === undefined ? committed.rect : liveRect
  const strokes = committed.strokes

  const push = React.useCallback((next: Snapshot) => {
    setHistory((h) => ({ stack: [...h.stack.slice(0, h.index + 1), next], index: h.index + 1 }))
  }, [])

  const selection: ChatcnMaskSelection = React.useMemo(() => {
    if (mode === "rect") return rect ? { kind: "rect", rect } : null
    return strokes.length > 0 ? { kind: "brush", strokes } : null
  }, [mode, rect, strokes])

  const onChange = React.useRef(onSelectionChange)
  onChange.current = onSelectionChange
  const first = React.useRef(true)
  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    onChange.current?.(selection)
  }, [selection])

  const setMode = React.useCallback(
    (next: ChatcnMaskMode) => {
      if (modeProp === undefined) setModeState(next)
      onModeChange?.(next)
    },
    [modeProp, onModeChange],
  )

  const setRect = React.useCallback(
    (next: ChatcnMaskRect | null, options?: { commit?: boolean }) => {
      const value = next ? clampChatcnMaskRect(next) : null
      if (options?.commit === false) {
        setLiveRect(value)
        return
      }
      setLiveRect(undefined)
      push({ rect: value, strokes: committed.strokes })
    },
    [committed.strokes, push],
  )

  const commitRect = React.useCallback(() => {
    if (liveRect === undefined) return
    setLiveRect(undefined)
    push({ rect: liveRect, strokes: committed.strokes })
  }, [liveRect, committed.strokes, push])

  const beginStroke = React.useCallback((point: [number, number], size: number) => {
    setLiveStroke({ points: [point], size })
  }, [])

  const extendStroke = React.useCallback((point: [number, number]) => {
    setLiveStroke((s) => {
      if (!s) return s
      const last = s.points[s.points.length - 1]
      // Skip points closer than 0.3% of the image: they add weight, not shape.
      if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.003) return s
      return { ...s, points: [...s.points, point] }
    })
  }, [])

  const endStroke = React.useCallback(() => {
    // Read the stroke from render state, not inside an updater: updaters must stay pure.
    if (liveStroke) push({ rect: committed.rect, strokes: [...committed.strokes, liveStroke] })
    setLiveStroke(null)
  }, [liveStroke, committed, push])

  const undo = React.useCallback(() => {
    setLiveRect(undefined)
    setHistory((h) => ({ ...h, index: Math.max(0, h.index - 1) }))
  }, [])
  const redo = React.useCallback(() => {
    setLiveRect(undefined)
    setHistory((h) => ({ ...h, index: Math.min(h.stack.length - 1, h.index + 1) }))
  }, [])

  const clear = React.useCallback(() => {
    setLiveRect(undefined)
    if (mode === "rect") {
      if (committed.rect) push({ rect: null, strokes: committed.strokes })
    } else if (committed.strokes.length > 0) push({ rect: committed.rect, strokes: [] })
  }, [mode, committed, push])

  return {
    mode,
    setMode,
    rect,
    strokes,
    liveStroke,
    selection,
    setRect,
    commitRect,
    beginStroke,
    extendStroke,
    endStroke,
    undo,
    redo,
    clear,
    canUndo: history.index > 0,
    canRedo: history.index < history.stack.length - 1,
  }
}

export interface ChatcnMaskImageOptions {
  /** Output size in px. Use the source image's real size. */
  width: number
  height: number
  /**
   * `alpha` (default): opaque everywhere except the marked region, which is transparent. This is
   * what OpenAI-style edit endpoints expect. `luminance`: white region on black, for inpainting
   * models that read a black and white mask.
   */
  format?: "alpha" | "luminance"
}

/** Draws a selection as a PNG mask at the image's real size. Browser only. */
export function chatcnMaskToDataUrl(
  selection: ChatcnMaskSelection,
  { width, height, format = "alpha" }: ChatcnMaskImageOptions,
): string {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return ""
  const luminance = format === "luminance"
  ctx.fillStyle = luminance ? "black" : "white"
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = luminance ? "source-over" : "destination-out"
  ctx.fillStyle = "white"
  ctx.strokeStyle = "white"
  if (selection?.kind === "rect") {
    const { x, y, width: w, height: h } = selection.rect
    ctx.fillRect(x * width, y * height, w * width, h * height)
  } else if (selection?.kind === "brush") {
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    for (const stroke of selection.strokes) {
      ctx.lineWidth = stroke.size * width
      ctx.beginPath()
      stroke.points.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(px * width, py * height)
        else ctx.lineTo(px * width, py * height)
      })
      // A single tap is a dot.
      if (stroke.points.length === 1) {
        const [px, py] = stroke.points[0] ?? [0, 0]
        ctx.lineTo(px * width + 0.01, py * height)
      }
      ctx.stroke()
    }
  }
  return canvas.toDataURL("image/png")
}
