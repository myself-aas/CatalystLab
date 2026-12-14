"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Waveform } from "@/components/ui/chatcn/waveform"
import { type ChatcnLevel, useChatcnPrefersReducedMotion } from "@/hooks/use-chatcn-voice-canvas"
import { useFrameScript } from "@/lib/chatcn-frames"
import { KEY_GLYPHS, type KeyBox, phoneRows } from "@/lib/chatcn-keyboard"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type PhoneKeyboardMode = "suggest" | "rewrite" | "voice"
type PhoneSuggestions = [string, string, string]

type KeyboardScriptEvent =
  /** Types `text` at `wpm` words a minute (default 70), each key varied by 25%. */
  | { type: "type"; text: string; wpm?: number }
  | { type: "suggest"; words: PhoneSuggestions }
  /** Taps a suggestion: it replaces the word being typed and adds a space. */
  | { type: "pick"; index: 0 | 1 | 2 }
  /** Opens the rewrite row if needed, taps `tone`, and the preview of `result` rises. */
  | { type: "rewrite"; tone: string; result: string }
  /** Taps Replace: the text becomes the preview and the strip goes back to suggestions. */
  | { type: "replace" }
  | { type: "voice"; on: boolean }
  | { type: "wait"; ms: number }

interface PhoneKeyboardProps extends Omit<React.ComponentProps<"div">, "children" | "onChange"> {
  /** The text being typed into. Drives auto shift, and is what keys and Replace change. */
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** What the strip above the keys shows. Default `suggest`. */
  mode?: PhoneKeyboardMode
  /** The three words in the strip; the middle one is the best guess. */
  suggestions?: PhoneSuggestions
  onSuggestion?: (word: string, index: number) => void
  /** The rewrite row. Default Shorter, Friendlier, Fix grammar, More formal. */
  tones?: string[]
  /** The tone picked in the rewrite row. */
  tone?: string | null
  onTone?: (tone: string) => void
  /**
   * A rewrite of `value`. Set, the keyboard grows to hold it above the strip, the changed words
   * underlined, and pushes the field above it up.
   */
  preview?: string | null
  /** Replace was tapped. `onValueChange` gets the preview first. */
  onReplace?: () => void
  /** Dismiss was tapped or Escape pressed on the preview: the rewrite is dropped. */
  onDismiss?: () => void
  /**
   * Undo was tapped in the strip, offered for `undoFor` ms after a replace. `onValueChange`
   * gets the original text first.
   */
  onUndo?: (original: string) => void
  /** How long the strip offers Undo after a replace, in ms. Default 4000. */
  undoFor?: number
  /** Input level from 0 to 1 for the dictation waveform, or a getter. */
  level?: ChatcnLevel
  /**
   * A scripted tap: a key code (`KeyA`, `Space`), `tone:<name>`, `suggestion:<index>` or
   * `replace`. From `useKeyboardScript`.
   */
  pressed?: string | null
  /** Keys take taps and arrow keys, and physical key presses light the matching key. */
  interactive?: boolean
  /** Leaves 34 px under the keys for the home indicator. Default true. */
  safe?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Text helpers
 * -----------------------------------------------------------------------------------------------*/

/** Shift turns on by itself at the start and at the start of a sentence. */
function autoShift(value: string) {
  return value === "" || /(^|[.!?]) $/.test(value) || value.endsWith("\n")
}

const norm = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "")

/**
 * The words of `next` that are not in `prev`, by a longest common subsequence over words
 * (case and punctuation ignored), so a rewrite underlines what it changed and nothing else.
 */
function changedWords(prev: string, next: string) {
  const a = prev.split(/\s+/).filter(Boolean).map(norm)
  const b = next.split(/\s+/).filter(Boolean)
  const bn = b.map(norm)
  const t = a.map(() => new Array<number>(b.length + 1).fill(0))
  t.push(new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = t[i] as number[]
      row[j] =
        a[i] === bn[j]
          ? (t[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(t[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const changed = b.map(() => true)
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === bn[j]) {
      changed[j] = false
      i++
      j++
    } else if ((t[i + 1]?.[j] ?? 0) >= (t[i]?.[j + 1] ?? 0)) i++
    else j++
  }
  return b.map((word, k) => ({ word, changed: changed[k] === true }))
}

interface RewriteSession {
  preview: string
  tone: string | null
  original: string
}

/** A word with its trailing punctuation outside the underline. */
function Changed({ word }: { word: string }) {
  const [, core, tail] = /^(.*?[\p{L}\p{N}])([^\p{L}\p{N}]*)$/u.exec(word) ?? [word, word, ""]
  return (
    <>
      <span
        data-changed=""
        className="decoration-chatcn-primary underline decoration-1 underline-offset-[4px]"
      >
        {core}
      </span>
      {tail}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Glyphs (24 grid, 1.5 stroke, like the kit's icons)
 * -----------------------------------------------------------------------------------------------*/

/** The 16 grid glyphs from the keyboard library draw at 21 px, so 1.15 there is 1.5 here. */
function Glyph({ children, box = 24 }: { children: React.ReactNode; box?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={box === 24 ? 1.5 : 1.15}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0", box === 24 ? "size-6" : "size-[21px]")}
    >
      {children}
    </svg>
  )
}

const SHIFT = "M12 4.25 4.75 11.5H8.5v7.25h7V11.5h3.75z"
const DELETE = "M8.6 5.75H19a1.75 1.75 0 0 1 1.75 1.75v9A1.75 1.75 0 0 1 19 18.25H8.6L3.25 12z"

function KeyFace({ k, upper }: { k: KeyBox; upper: boolean }) {
  const l = k.legend
  if (l.kind === "letter") return <>{upper ? l.text : l.text.toLowerCase()}</>
  if (k.code === "ShiftLeft") {
    return (
      <Glyph>
        <path d={SHIFT} fill={upper ? "currentColor" : "none"} />
      </Glyph>
    )
  }
  if (k.code === "Backspace") {
    return (
      <Glyph>
        <path d={DELETE} />
        <path d="M11.5 9.5l5 5M16.5 9.5l-5 5" />
      </Glyph>
    )
  }
  if (l.kind === "mod") {
    return (
      <Glyph box={16}>
        <g dangerouslySetInnerHTML={{ __html: KEY_GLYPHS[l.glyph] }} />
      </Glyph>
    )
  }
  return l.kind === "word" ? l.text : null
}

/* -------------------------------------------------------------------------------------------------
 * Callout: the balloon a letter pops into, one path from the bulb down over the key
 * -----------------------------------------------------------------------------------------------*/

/** How far the bulb's top sits above the key's top, and its corner. */
const RISE = 56
const BULB_R = 8
const KEY_R = 6

/**
 * The balloon over key `k`: a bulb 1.5 keys wide whose sides narrow through an S curve into a stem
 * that is exactly the key, so bulb, neck and key are one shape with one fill and one shadow. At
 * the tray's edge the bulb grows inward only, as on a phone.
 */
function calloutGeometry(k: KeyBox, width: number) {
  const o = k.width / 4
  let left = o
  let right = o
  if (k.x - o < 2) {
    left = 0
    right = o * 2
  } else if (k.x + k.width + o > width - 2) {
    left = o * 2
    right = 0
  }
  const bw = k.width + left + right
  const H = RISE + k.height
  const yb = RISE - 14
  const yn = RISE + 6
  const c = 10
  const sr = left + k.width
  const f = (v: number) => Math.round(v * 100) / 100
  const d = [
    `M0 ${BULB_R}A${BULB_R} ${BULB_R} 0 0 1 ${BULB_R} 0`,
    `H${f(bw - BULB_R)}A${BULB_R} ${BULB_R} 0 0 1 ${f(bw)} ${BULB_R}`,
    `V${yb}C${f(bw)} ${yb + c} ${f(sr)} ${yn - c} ${f(sr)} ${yn}`,
    `V${f(H - KEY_R)}A${KEY_R} ${KEY_R} 0 0 1 ${f(sr - KEY_R)} ${f(H)}`,
    `H${f(left + KEY_R)}A${KEY_R} ${KEY_R} 0 0 1 ${f(left)} ${f(H - KEY_R)}`,
    `V${yn}C${f(left)} ${yn - c} 0 ${yb + c} 0 ${yb}Z`,
  ].join("")
  return { d, x: k.x - left, y: k.y - RISE, w: bw, h: H, mid: yb / 2 + 1 }
}

function Callout({ k, width, upper }: { k: KeyBox; width: number; upper: boolean }) {
  const g = calloutGeometry(k, width)
  const text = k.legend.kind === "letter" ? k.legend.text : ""
  return (
    <span
      data-slot="phone-keyboard-callout"
      aria-hidden="true"
      className="pointer-events-none absolute z-20 forced-colors:hidden"
      style={{ left: g.x, top: g.y, width: g.w, height: g.h }}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${g.w} ${g.h}`}
        width={g.w}
        height={g.h}
        className="absolute inset-0 overflow-visible [filter:drop-shadow(0_1px_0_var(--pk-shadow))_drop-shadow(0_0_0.5px_var(--pk-edge))_drop-shadow(0_3px_6px_var(--pk-drop))]"
      >
        <path d={g.d} fill="var(--pk-key)" />
      </svg>
      <span
        className="absolute inset-x-0 grid place-items-center text-[32px] leading-none font-normal"
        style={{ top: g.mid - 16, height: 32 }}
      >
        {upper ? text : text.toLowerCase()}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * PhoneKeyboard
 * -----------------------------------------------------------------------------------------------*/

const TONES = ["Shorter", "Friendlier", "Fix grammar", "More formal"]
const STRIP = 44
const KEYS_TOP = 6
const KEYS_BOTTOM = 5
const HOME = 34

/** Colours of the tray, the two key faces and their shadows, from the theme in both modes. */
const PALETTE = cn(
  "[--pk-tray:color-mix(in_oklab,var(--chatcn-gray-500)_72%,var(--chatcn-gray-600))]",
  "[--pk-key:var(--chatcn-bg)]",
  "[--pk-card:var(--chatcn-bg)]",
  "[--pk-fn:color-mix(in_oklab,var(--chatcn-gray-600)_58%,var(--chatcn-gray-700))]",
  "[--pk-shadow:color-mix(in_oklab,var(--chatcn-fg)_28%,transparent)]",
  "[--pk-edge:color-mix(in_oklab,var(--chatcn-fg)_22%,transparent)]",
  "[--pk-drop:color-mix(in_oklab,var(--chatcn-fg)_14%,transparent)]",
  "[--pk-rule:color-mix(in_oklab,var(--chatcn-fg)_16%,transparent)]",
  "dark:[--pk-tray:color-mix(in_oklab,var(--chatcn-gray-200)_55%,var(--chatcn-gray-300))]",
  "dark:[--pk-key:color-mix(in_oklab,var(--chatcn-gray-600)_45%,var(--chatcn-gray-700))]",
  "dark:[--pk-card:color-mix(in_oklab,var(--chatcn-gray-400)_60%,var(--chatcn-gray-500))]",
  "dark:[--pk-fn:color-mix(in_oklab,var(--chatcn-gray-500)_70%,var(--chatcn-gray-600))]",
  "dark:[--pk-shadow:color-mix(in_oklab,var(--chatcn-bg)_75%,transparent)]",
  "dark:[--pk-edge:color-mix(in_oklab,var(--chatcn-bg)_50%,transparent)]",
  "dark:[--pk-drop:color-mix(in_oklab,var(--chatcn-bg)_45%,transparent)]",
  "dark:[--pk-rule:color-mix(in_oklab,var(--chatcn-fg)_14%,transparent)]",
)

/** Physical codes that light a key with another name. */
const ALIAS: Record<string, string> = { ShiftRight: "ShiftLeft", NumpadEnter: "Enter" }

/**
 * The on screen phone keyboard with a strip above the keys for word suggestions, rewrite tones
 * with a preview, and dictation. Letter keys pop into a balloon while pressed; shift turns on at
 * the start of a sentence. Script it with `useKeyboardScript`, or set `interactive` to type.
 */
function PhoneKeyboard({
  value: valueProp,
  defaultValue = "",
  onValueChange,
  mode = "suggest",
  suggestions,
  onSuggestion,
  tones = TONES,
  tone,
  onTone,
  preview = null,
  onReplace,
  onDismiss,
  onUndo,
  undoFor = 4000,
  level,
  pressed: pressedProp = null,
  interactive = false,
  safe = true,
  className,
  style,
  ref,
  ...props
}: PhoneKeyboardProps) {
  const [valueState, setValueState] = React.useState(defaultValue)
  const value = valueProp ?? valueState
  const setValue = (next: string) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  // Lays out at the real width; 393 until measured (the width it is designed at).
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const setRoot = React.useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<HTMLDivElement | null>).current = node
    },
    [ref],
  )
  const [width, setWidth] = React.useState(393)
  React.useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(([e]) => {
      const w = e?.contentRect.width
      if (w) setWidth((p) => (Math.abs(p - w) < 0.01 ? p : w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const layout = React.useMemo(() => phoneRows(width), [width])
  const keys = React.useMemo(() => layout.rows.flat(), [layout])

  // Presses from a person (pointer, arrow keys, the physical keyboard) and from a script.
  const [held, setHeld] = React.useState<string | null>(null)
  const [lit, setLit] = React.useState<string[]>([])
  const pressed = held ?? pressedProp ?? lit.at(-1) ?? null
  const [shiftLock, setShiftLock] = React.useState(false)
  const upper = autoShift(value) || shiftLock || pressed === "ShiftLeft"
  const reduced = useChatcnPrefersReducedMotion()

  React.useEffect(() => {
    if (!interactive) return
    const down = (e: KeyboardEvent) => {
      const code = ALIAS[e.code] ?? e.code
      setLit((l) => (l.includes(code) ? l : [...l, code]))
    }
    const up = (e: KeyboardEvent) => {
      const code = ALIAS[e.code] ?? e.code
      setLit((l) => l.filter((c) => c !== code))
    }
    const clear = () => setLit([])
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    window.addEventListener("blur", clear)
    document.addEventListener("visibilitychange", clear)
    return () => {
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
      window.removeEventListener("blur", clear)
      document.removeEventListener("visibilitychange", clear)
    }
  }, [interactive])

  const type = (k: KeyBox) => {
    const l = k.legend
    if (l.kind === "letter") {
      setValue(value + (upper ? l.text : l.text.toLowerCase()))
      setShiftLock(false)
    } else if (k.code === "ShiftLeft") setShiftLock((s) => !s)
    else if (k.code === "Backspace") setValue(value.slice(0, -1))
    else if (k.code === "Space") setValue(`${value} `)
    else if (k.code === "Enter") setValue(`${value}\n`)
  }

  // One tab stop for the keys; arrows move between them, Enter and Space tap.
  const [focus, setFocus] = React.useState(0)
  const keyRefs = React.useRef<(HTMLButtonElement | null)[]>([])
  const onKeysKeyDown = (e: React.KeyboardEvent) => {
    const k = keys[focus]
    if (!k) return
    let next = -1
    if (e.key === "ArrowRight") next = Math.min(keys.length - 1, focus + 1)
    else if (e.key === "ArrowLeft") next = Math.max(0, focus - 1)
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const row = layout.rows.findIndex((r) => r.includes(k))
      const target = layout.rows[row + (e.key === "ArrowUp" ? -1 : 1)]
      if (target) {
        const cx = k.x + k.width / 2
        const near = target.reduce((a, b) =>
          Math.abs(b.x + b.width / 2 - cx) < Math.abs(a.x + a.width / 2 - cx) ? b : a,
        )
        next = keys.indexOf(near)
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      setHeld(k.code)
      type(k)
      window.setTimeout(() => setHeld((h) => (h === k.code ? null : h)), 90)
      return
    } else return
    e.preventDefault()
    setFocus(next)
    keyRefs.current[next]?.focus()
  }

  const calloutKey =
    !reduced && pressed ? keys.find((k) => k.code === pressed && k.legend.kind === "letter") : null

  // The text before the rewrite, and the rewrite itself, kept while the card leaves.
  const original = React.useRef(value)
  const session = React.useRef<RewriteSession | null>(null)
  if (preview) session.current = { preview, tone: tone ?? null, original: original.current }
  else original.current = value
  const shown = session.current
  const words = React.useMemo(
    () => (shown ? changedWords(shown.original, shown.preview) : []),
    [shown?.original, shown?.preview],
  )

  // A replace (the preview closing on its own text) offers Undo in the strip for a while.
  const [undo, setUndo] = React.useState<RewriteSession | null>(null)
  const lastUndo = React.useRef<RewriteSession | null>(null)
  if (undo) lastUndo.current = undo
  const open = React.useRef<RewriteSession | null>(null)
  React.useEffect(() => {
    if (preview) {
      open.current = session.current
      return
    }
    const s = open.current
    open.current = null
    if (s && value === s.preview) setUndo(s)
  }, [preview, value])
  React.useEffect(() => {
    if (!undo) return
    if (value !== undo.preview || preview) {
      setUndo(null)
      return
    }
    const id = window.setTimeout(() => setUndo(null), undoFor)
    return () => window.clearTimeout(id)
  }, [undo, value, preview, undoFor])
  const undoRow = mode === "suggest" && undo !== null

  const replace = () => {
    if (!preview) return
    setValue(preview)
    onReplace?.()
  }

  const layer = (on: boolean) =>
    cn(
      "absolute inset-0 flex items-center",
      // The old row clears before the new one lands, so two rows never read on top of each other.
      on
        ? "opacity-100 [transition:opacity_160ms_var(--chatcn-ease-out)_70ms,filter_160ms_var(--chatcn-ease-out)_70ms]"
        : "pointer-events-none opacity-0 blur-[2px] [transition:opacity_90ms_var(--chatcn-ease-out),filter_90ms_var(--chatcn-ease-out)] motion-reduce:blur-none",
    )
  const tapped = (id: string) => pressedProp === id
  const opened = Boolean(preview)

  const keysHeight = KEYS_TOP + layout.height + KEYS_BOTTOM + (safe ? HOME : 0)

  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of keys and controls, not a form fieldset
    <div
      ref={setRoot}
      data-slot="phone-keyboard"
      data-mode={mode}
      data-shift={upper ? "on" : "off"}
      role="group"
      aria-label="Keyboard"
      className={cn(
        PALETTE,
        "text-chatcn-fg relative w-full bg-(--pk-tray) font-sans select-none [-webkit-tap-highlight-color:transparent]",
        className,
      )}
      style={style}
      {...props}
    >
      {/*
        Rewrite preview. It is part of the keyboard: its row grows from 0fr to 1fr, so the tray
        rises and pushes the field above it up in the same movement; nothing ever sits behind it.
      */}
      <div
        data-slot="phone-keyboard-preview"
        data-state={opened ? "open" : "closed"}
        inert={!opened}
        className={cn(
          opened
            ? "[transition:grid-template-rows_280ms_var(--chatcn-ease-drawer)]"
            : "[transition:grid-template-rows_210ms_var(--chatcn-ease-drawer)]",
          "motion-reduce:transition-none",
        )}
        style={{ display: "grid", gridTemplateRows: opened ? "1fr" : "0fr" }}
      >
        <div className="flex flex-col" style={{ minHeight: 0, overflow: "hidden" }}>
          <section
            aria-label="Rewrite preview"
            onKeyDown={(e) => {
              if (e.key === "Escape" && preview) {
                e.stopPropagation()
                onDismiss?.()
              }
            }}
            className={cn(
              "rounded-chatcn-xl mx-2 mt-2 mb-1 bg-(--pk-card) p-3 ps-4 shadow-[0_1px_0_var(--pk-shadow)] forced-colors:border forced-colors:border-[CanvasText]",
              opened
                ? "opacity-100 [transition:opacity_200ms_var(--chatcn-ease-out)]"
                : "opacity-0 [transition:opacity_120ms_var(--chatcn-ease-out)]",
            )}
          >
            <p className="chatcn-text-12 text-chatcn-fg-subtle dark:text-chatcn-fg-muted font-medium">
              {shown?.tone ?? "Rewrite"}
            </p>
            <p dir="auto" className="text-chatcn-fg mt-1 text-[16px] leading-6 text-pretty">
              {words.map((w, i) => (
                <React.Fragment key={`${i}-${w.word}`}>
                  {i ? " " : null}
                  {w.changed ? <Changed word={w.word} /> : w.word}
                </React.Fragment>
              ))}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button size="md" onClick={() => onDismiss?.()}>
                Dismiss
              </Button>
              <Button
                size="md"
                variant="solid"
                data-pressed={tapped("replace") || undefined}
                onClick={replace}
                className="data-pressed:scale-(--chatcn-press-scale)"
              >
                Replace
              </Button>
            </div>
          </section>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {preview ? `Rewrite ready: ${preview}` : undo ? "Text replaced. Undo is in the strip." : ""}
      </p>

      {/* The strip: one 44 px box; modes crossfade inside it, so nothing below moves. */}
      <div data-slot="phone-keyboard-strip" className="relative" style={{ height: STRIP }}>
        <div
          data-slot="phone-keyboard-suggestions"
          inert={mode !== "suggest" || undoRow}
          className={layer(mode === "suggest" && !undoRow)}
        >
          {(suggestions ?? ["", "", ""]).map((word, i) => (
            <React.Fragment key={i}>
              {i ? <span aria-hidden="true" className="h-6 w-px shrink-0 bg-(--pk-rule)" /> : null}
              <button
                type="button"
                tabIndex={word ? undefined : -1}
                disabled={!word}
                data-pressed={tapped(`suggestion:${i}`) || undefined}
                onClick={() => {
                  onSuggestion?.(word, i)
                  if (valueProp === undefined || onValueChange) {
                    setValue(value.replace(/\S*$/, `${word.replace(/^“|”$/g, "")} `))
                  }
                }}
                className={cn(
                  "chatcn-focus rounded-chatcn-md relative mx-1 flex h-9 min-w-0 flex-1 items-center justify-center px-2 text-[16px] focus-visible:outline-offset-0",
                  // The full 44 px strip height takes the tap.
                  "after:absolute after:inset-x-0 after:-inset-y-1",
                  "active:bg-(--pk-fn) data-pressed:bg-(--pk-fn)",
                  i === 1 ? "font-semibold" : "font-normal",
                )}
              >
                <span className="truncate">{word}</span>
              </button>
            </React.Fragment>
          ))}
        </div>

        <div
          data-slot="phone-keyboard-undo"
          inert={!undoRow}
          className={cn(layer(undoRow), "justify-between gap-3 ps-4 pe-2")}
        >
          <span className="chatcn-text-15 text-chatcn-fg-muted truncate">
            {lastUndo.current?.tone
              ? `${lastUndo.current.tone} rewrite applied`
              : "Rewrite applied"}
          </span>
          <button
            type="button"
            onClick={() => {
              const u = undo
              if (!u) return
              setUndo(null)
              setValue(u.original)
              onUndo?.(u.original)
            }}
            className={cn(
              "chatcn-focus chatcn-text-14 text-chatcn-fg relative flex h-8 shrink-0 items-center rounded-full bg-(--pk-key) px-3.5 font-medium shadow-[0_1px_0_var(--pk-shadow)] after:absolute after:inset-x-0 after:-inset-y-1.5 forced-colors:border forced-colors:border-[ButtonText]",
              "ease-chatcn-standard transition-[scale] duration-150 active:scale-(--chatcn-press-scale)",
            )}
          >
            Undo
          </button>
        </div>

        <div
          data-slot="phone-keyboard-tones"
          inert={mode !== "rewrite"}
          className={cn(layer(mode === "rewrite"), "overflow-hidden")}
        >
          <div className="flex size-full [scrollbar-width:none] items-center gap-1.5 overflow-x-auto [mask-image:linear-gradient(to_right,transparent,black_4px,black_calc(100%-24px),transparent)] ps-2 pe-7 rtl:[mask-image:linear-gradient(to_left,transparent,black_4px,black_calc(100%-24px),transparent)]">
            {tones.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tone === t}
                data-pressed={tapped(`tone:${t}`) || undefined}
                onClick={() => onTone?.(t)}
                className={cn(
                  "chatcn-focus chatcn-text-14 relative flex h-8 shrink-0 items-center rounded-full px-3.5 font-medium whitespace-nowrap after:absolute after:inset-x-0 after:-inset-y-1.5",
                  "ease-chatcn-standard transition-[background-color,color,scale] duration-150",
                  "active:scale-(--chatcn-press-scale) data-pressed:scale-(--chatcn-press-scale)",
                  "forced-colors:border forced-colors:border-[ButtonText] forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:[forced-color-adjust:none]",
                  tone === t
                    ? "bg-chatcn-primary text-chatcn-primary-fg"
                    : "text-chatcn-fg bg-(--pk-key) shadow-[0_1px_0_var(--pk-shadow)]",
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div
          data-slot="phone-keyboard-voice"
          inert={mode !== "voice"}
          aria-hidden={mode !== "voice"}
          className={cn(layer(mode === "voice"), "justify-center gap-3")}
        >
          <Waveform
            level={level}
            active={mode === "voice"}
            className="h-6 w-[132px]"
            label="Dictation level"
          />
          <span
            className="chatcn-text-15 text-chatcn-fg-muted"
            role={mode === "voice" ? "status" : undefined}
          >
            Listening
          </span>
        </div>
      </div>

      {/* Keys. A physical object: never mirrored. Arrow keys move the one tab stop. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the group role is set with the handler when interactive */}
      <div
        data-slot="phone-keyboard-keys"
        dir="ltr"
        aria-hidden={interactive ? undefined : true}
        {...(interactive ? { role: "group", "aria-label": "Keys" } : null)}
        onKeyDown={interactive ? onKeysKeyDown : undefined}
        className="relative"
        style={{ height: keysHeight }}
      >
        <div className="absolute inset-x-0" style={{ top: KEYS_TOP, height: layout.height }}>
          {keys.map((k, i) => {
            const letter = k.legend.kind === "letter"
            const fn = !letter && k.code !== "Space"
            const shiftOn = k.code === "ShiftLeft" && upper
            const down = pressed === k.code
            const popped = calloutKey === k
            const label =
              k.legend.kind === "letter"
                ? upper
                  ? k.legend.text
                  : k.legend.text.toLowerCase()
                : k.code === "Space" && mode === "voice"
                  ? "Tap to stop"
                  : k.legend.kind === "word" || k.legend.kind === "mod"
                    ? k.legend.text
                    : k.code
            const Tag = interactive ? "button" : "span"
            return (
              <Tag
                key={k.code}
                ref={
                  interactive
                    ? (el: HTMLButtonElement | null) => {
                        keyRefs.current[i] = el
                      }
                    : undefined
                }
                {...(interactive
                  ? {
                      type: "button" as const,
                      tabIndex: i === focus ? 0 : -1,
                      "aria-label": k.code === "ShiftLeft" ? "shift" : label,
                      "aria-pressed": k.code === "ShiftLeft" ? upper : undefined,
                      onFocus: () => setFocus(i),
                      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
                        e.currentTarget.setPointerCapture?.(e.pointerId)
                        setHeld(k.code)
                      },
                      onPointerUp: () => {
                        if (held === k.code) type(k)
                        setHeld(null)
                      },
                      onPointerCancel: () => setHeld(null),
                      onLostPointerCapture: () => setHeld((h) => (h === k.code ? null : h)),
                    }
                  : null)}
                data-key={k.code}
                data-pressed={down || undefined}
                data-callout={popped || undefined}
                className={cn(
                  "chatcn-focus absolute grid touch-manipulation place-items-center rounded-[6px] leading-none shadow-[0_1px_0_var(--pk-shadow)] focus-visible:z-10 forced-colors:border forced-colors:border-[CanvasText]",
                  letter ? "text-[22px] font-normal" : "text-[16px] font-normal",
                  (fn && !shiftOn) !== down ? "bg-(--pk-fn)" : "bg-(--pk-key)",
                  popped && "bg-transparent text-transparent shadow-none",
                )}
                style={{ left: k.x, top: k.y, width: k.width, height: k.height }}
              >
                {k.code === "Space" && mode === "voice" ? (
                  "Tap to stop"
                ) : (
                  <span className={cn(letter && "-translate-y-px")}>
                    <KeyFace k={k} upper={upper} />
                  </span>
                )}
              </Tag>
            )
          })}
          {calloutKey ? <Callout k={calloutKey} width={width} upper={upper} /> : null}
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * useKeyboardScript
 * -----------------------------------------------------------------------------------------------*/

interface KeyboardScriptState {
  value: string
  pressed: string | null
  mode: PhoneKeyboardMode
  preview: string | null
  tone: string | null
  suggestions: PhoneSuggestions | null
}

const START: KeyboardScriptState = {
  value: "",
  pressed: null,
  mode: "suggest",
  preview: null,
  tone: null,
  suggestions: null,
}

/** A small seeded generator, so a script types with the same rhythm every run. */
function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** How long a key is held down, in ms. */
const HOLD = 90

/**
 * Turns events into timed steps. Text lands when a key comes up, as on a phone; shift follows
 * the text, so the first letter of a sentence comes out capitalised.
 */
function compile(events: readonly KeyboardScriptEvent[]) {
  const steps: { wait: number; set: Partial<KeyboardScriptState> }[] = []
  const s = { ...START }
  let wait = 0
  const push = (set: Partial<KeyboardScriptState>, after = 0) => {
    steps.push({ wait: wait + after, set })
    Object.assign(s, set)
    wait = 0
  }
  const rand = seeded(events.length * 7919 + 17)
  for (const e of events) {
    if (e.type === "wait") wait += e.ms
    else if (e.type === "suggest") push({ suggestions: e.words })
    else if (e.type === "voice") push({ mode: e.on ? "voice" : "suggest" })
    else if (e.type === "pick") {
      const word = (s.suggestions?.[e.index] ?? "").replace(/^“|”$/g, "")
      push({ pressed: `suggestion:${e.index}` })
      push({ pressed: null, value: s.value.replace(/\S*$/, `${word} `) }, 110)
    } else if (e.type === "rewrite") {
      if (s.mode !== "rewrite") push({ mode: "rewrite", preview: null }, 0)
      push({ pressed: `tone:${e.tone}` }, s.mode === "rewrite" && steps.length ? 400 : 0)
      push({ pressed: null, tone: e.tone }, 110)
      // Under the 300 ms a pending state waits before it shows anything.
      push({ preview: e.result }, 280)
    } else if (e.type === "replace") {
      push({ pressed: "replace" })
      push(
        { pressed: null, value: s.preview ?? s.value, preview: null, tone: null, mode: "suggest" },
        120,
      )
    } else {
      const base = 60000 / ((e.wpm ?? 70) * 5)
      for (const ch of e.text) {
        const gap = base * (0.75 + rand() * 0.5) * (ch === " " ? 1.2 : 1)
        const c = /[a-z]/i.test(ch) ? `Key${ch.toUpperCase()}` : ch === " " ? "Space" : null
        const out = /[a-z]/i.test(ch) && autoShift(s.value) ? ch.toUpperCase() : ch
        const hold = Math.min(HOLD, gap - 40)
        if (c) {
          push({ pressed: c })
          push({ pressed: null, value: s.value + out }, hold)
          wait = gap - hold
        } else {
          push({ value: s.value + out }, gap)
        }
      }
    }
  }
  // A closing wait holds the last frame before a loop starts again.
  if (wait > 0) steps.push({ wait, set: {} })
  return steps
}

/**
 * Plays a keyboard story: typed text with keys that pop, suggestions, rewrites and dictation.
 * Pass `value`, `pressed`, `mode`, `preview`, `tone` and `suggestions` to `PhoneKeyboard` and
 * show `value` in your field. Pauses off screen (give `ref` to the element that holds it) and in
 * a hidden tab.
 */
function useKeyboardScript(
  events: readonly KeyboardScriptEvent[],
  options: { loop?: boolean; paused?: boolean; loopGap?: number } = {},
) {
  const steps = React.useMemo(() => compile(events), [events])
  const script = useFrameScript<KeyboardScriptState>(steps, START, options)
  const s = script.state
  return {
    value: s.value,
    pressed: s.pressed,
    mode: s.mode,
    preview: s.preview,
    tone: s.tone,
    suggestions: s.suggestions,
    step: script.step,
    restart: script.restart,
    ref: script.ref,
  }
}

export type {
  KeyboardScriptEvent,
  KeyboardScriptState,
  PhoneKeyboardMode,
  PhoneKeyboardProps,
  PhoneSuggestions,
}
export { autoShift, changedWords, PhoneKeyboard, useKeyboardScript }
