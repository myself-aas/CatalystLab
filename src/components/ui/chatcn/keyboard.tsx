"use client"

import * as React from "react"
import {
  charToCodes,
  KEY_GLYPHS,
  type KeyBox,
  type KeyboardModifiers,
  type KeyGlyph,
  keyboardKeys,
  legendStrength,
} from "@/lib/chatcn-keyboard"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface KeyboardProps extends Omit<React.ComponentProps<"div">, "children" | "onKeyPress"> {
  /** Rendered width in px. Default 640. Capped at the container width. */
  width?: number
  /** Dark caps with white legends, or pale caps with ink legends. Default `dark`. */
  variant?: "dark" | "light"
  /** Straight down, or leaned back so the caps show their side walls. Default `flat`. */
  view?: "flat" | "angled"
  /** The bottom row. Default `mac`. */
  modifiers?: KeyboardModifiers
  /** Default `full`. */
  fnRow?: "full" | "half" | "none"
  /** Keys drawn pressed, by `KeyboardEvent.code`. */
  pressed?: readonly string[]
  /** Keys ringed in the accent, to teach a shortcut. */
  highlight?: readonly string[]
  /** Mirror the real keyboard while the page has focus. Never prevents default. Default false. */
  listen?: boolean
  /** Legend glow from 0 to 1. Default 0. */
  backlight?: number
  /** Pointer press on a key. The keyboard is a picture: keys are not focusable. */
  onKeyPress?: (code: string) => void
  /** Accessible name. Default "Keyboard"; with `highlight` it names the keys. */
  label?: string
}

interface TypeAlongOptions {
  /** Characters a second. Default 11. */
  cps?: number
  /** ms before the first key. Default 400. */
  startDelay?: number
  /** Start again 1.8 s after the end. */
  loop?: boolean
  paused?: boolean
}

interface TypeAlong {
  typed: string
  pressed: string[]
  done: boolean
  restart: () => void
  /** Give to the element that holds the keyboard: typing waits while it is off screen. */
  ref: (node: Element | null) => void
}

/* -------------------------------------------------------------------------------------------------
 * Small hooks
 * -----------------------------------------------------------------------------------------------*/

const REDUCED = "(prefers-reduced-motion: reduce)"

function useReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => {
      const q = window.matchMedia?.(REDUCED)
      q?.addEventListener("change", onChange)
      return () => q?.removeEventListener("change", onChange)
    },
    () => window.matchMedia?.(REDUCED).matches ?? false,
    () => false,
  )
}

function usePageVisible() {
  return React.useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange)
      return () => document.removeEventListener("visibilitychange", onChange)
    },
    () => document.visibilityState !== "hidden",
    () => true,
  )
}

/* -------------------------------------------------------------------------------------------------
 * Legends
 * -----------------------------------------------------------------------------------------------*/

const KEY_FONT =
  'var(--chatcn-kbd-font, ui-rounded, "SF Pro Rounded", var(--font-sans, ui-sans-serif), system-ui, sans-serif)'

/* Half the cap height of the legend face, in em (Geist and the rounded faces sit near 0.71). */
const CAP_HALF = 0.355

/**
 * Where each glyph's ink sits in its 16 box, stroke included: x0, y0, x1, y1. Glyphs are placed
 * by their ink, so a caret and a globe line up on the same edge and centre on the same point.
 */
const INK: Record<KeyGlyph, readonly [number, number, number, number]> = {
  "brightness-down": [1.9, 1.9, 14.1, 14.1],
  "brightness-up": [0.3, 0.3, 15.7, 15.7],
  overview: [0.3, 4.3, 15.7, 11.7],
  search: [2.7, 2.7, 13.7, 13.7],
  mic: [3.3, 1.3, 12.7, 14.7],
  moon: [1.7, 4.2, 11.5, 14.15],
  rewind: [3, 4, 13, 12],
  "play-pause": [2.5, 4, 14, 12],
  forward: [3, 4, 13, 12],
  mute: [2, 4, 14.7, 12],
  "volume-down": [2, 4, 12.1, 12],
  "volume-up": [2, 3.5, 14.7, 12.5],
  globe: [1.8, 1.8, 14.2, 14.2],
  control: [3.3, 4.3, 12.7, 9.7],
  option: [1.3, 4.3, 14.7, 12.7],
  command: [2.3, 2.3, 13.7, 13.7],
  meta: [2.3, 2.3, 13.7, 13.7],
}

const r2 = (v: number) => Math.round(v * 100) / 100

/**
 * A glyph from the keyboard library, scaled to a `size` box and moved so its ink lands where
 * `place` says: `ax` and `ay` are the ink point (0 start, 0.5 centre, 1 end) put at `x`, `y`.
 */
function Glyph({
  name,
  size,
  x,
  y,
  ax,
  ay,
}: {
  name: KeyGlyph
  size: number
  x: number
  y: number
  ax: number
  ay: number
}) {
  const s = size / 16
  const [x0, y0, x1, y1] = INK[name]
  const tx = x - (x0 + (x1 - x0) * ax) * s
  const ty = y - (y0 + (y1 - y0) * ay) * s
  return (
    <g
      transform={`translate(${r2(tx)} ${r2(ty)}) scale(${r2(s * 1000) / 1000})`}
      fill="none"
      stroke="currentColor"
      // Never thinner than 0.8 px on screen, so small glyphs keep the weight of the words.
      strokeWidth={r2(Math.max(1.4, 0.8 / s))}
      strokeLinecap="round"
      strokeLinejoin="round"
      // Static markup from the keyboard library, never user input.
      dangerouslySetInnerHTML={{ __html: KEY_GLYPHS[name] }}
    />
  )
}

interface LegendSize {
  unit: number
  /** Words, the modifier words and the function labels are drawn. */
  words: boolean
  labels: boolean
}

/** One key's legend, drawn in px on the cap's own box, every size in key units. */
function Legend({ k, size }: { k: KeyBox; size: LegendSize }) {
  const { unit: u } = size
  const w = k.width
  const h = k.height
  const l = k.legend
  const cx = w / 2
  const side = (align: "start" | "end") => (align === "start" ? 0.12 * u : w - 0.12 * u)
  const word = (text: string, align: "start" | "end") =>
    size.words ? (
      <text
        data-legend="word"
        x={r2(side(align))}
        y={r2(h - 0.14 * u)}
        fontSize={r2(0.17 * u)}
        textAnchor={align}
      >
        {text}
      </text>
    ) : null
  let body: React.ReactNode = null
  switch (l.kind) {
    case "letter":
      body = (
        // Centred on the cap height, not the em box, which sits capitals low.
        <text
          x={r2(cx)}
          y={r2(h / 2 + 0.36 * u * CAP_HALF)}
          fontSize={r2(0.36 * u)}
          textAnchor="middle"
        >
          {l.text}
        </text>
      )
      break
    case "pair":
      body = (
        <>
          <text x={r2(cx)} y={r2(h * 0.4)} fontSize={r2(0.26 * u)} textAnchor="middle">
            {l.shift}
          </text>
          <text x={r2(cx)} y={r2(h * 0.8)} fontSize={r2(0.26 * u)} textAnchor="middle">
            {l.base}
          </text>
        </>
      )
      break
    case "word":
      body = word(l.text, l.align)
      break
    case "mod":
      body = (
        <>
          <Glyph
            name={l.glyph}
            size={0.2 * u}
            x={side(l.align)}
            y={0.12 * u}
            ax={l.align === "start" ? 0 : 1}
            ay={0}
          />
          {word(l.text, l.align)}
        </>
      )
      break
    case "fn":
      body = (
        <>
          <Glyph
            name={l.glyph}
            size={0.26 * u}
            x={cx}
            y={size.labels && h >= 0.5 * u ? h * 0.38 : h / 2}
            ax={0.5}
            ay={0.5}
          />
          {size.labels && h >= 0.5 * u ? (
            <text
              data-legend="fn"
              x={r2(cx)}
              y={r2(h * 0.86)}
              fontSize={r2(0.13 * u)}
              textAnchor="middle"
            >
              {l.text}
            </text>
          ) : null}
        </>
      )
      break
    case "arrow": {
      // A triangle 0.18 units across, nudged a twelfth of its height toward its base, which is
      // where the eye puts a triangle's centre.
      const s = 0.18 * u
      const t = s * 0.866
      const o = t / 12
      const pts: [number, number][] = [
        [0, -t / 2 + o],
        [s / 2, t / 2 + o],
        [-s / 2, t / 2 + o],
      ]
      const turn = {
        up: ([px, py]: [number, number]) => [px, py],
        down: ([px, py]: [number, number]) => [px, -py],
        left: ([px, py]: [number, number]) => [py, px],
        right: ([px, py]: [number, number]) => [-py, px],
      }[l.dir]
      body = (
        <polygon
          points={pts
            .map(turn)
            .map(([px, py]) => `${r2(cx + (px ?? 0))},${r2(h / 2 + (py ?? 0))}`)
            .join(" ")}
        />
      )
      break
    }
    case "power":
      body = (
        <circle
          cx={r2(cx)}
          cy={r2(h / 2)}
          r={r2(0.21 * u)}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.25}
          strokeWidth={r2(Math.max(0.02 * u, 0.75))}
        />
      )
      break
    default:
      body = null
  }
  // Marks snap to whole px so the homing bar stays one sharp line.
  const bar = Math.max(1, Math.round(0.025 * u))
  return (
    <>
      {body}
      {k.mark === "dot" ? (
        <circle
          cx={r2(0.14 * u)}
          cy={r2(0.16 * u)}
          r={r2(Math.max(0.035 * u, 0.75))}
          fillOpacity={0.35}
        />
      ) : null}
      {k.mark === "bar" ? (
        <rect
          x={Math.round(cx - 0.1 * u)}
          y={Math.round(h - 0.1 * u) - bar}
          width={Math.round(0.2 * u)}
          height={bar}
          rx={bar / 2}
          fillOpacity={0.4}
        />
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Key
 * -----------------------------------------------------------------------------------------------*/

interface KeyProps {
  k: KeyBox
  /** The accent ring's width and its gap from the cap, kept inside the key gap. */
  ring: number
  size: LegendSize
  radius: number
  drop: number
  strength: number
  down: boolean
  lit: boolean
}

/**
 * A cap over its skirt. The skirt sits `drop` px lower and never moves; pressing slides the cap
 * down over it, so the drop shortens to nothing with a transform alone.
 */
const Key = React.memo(function Key({
  k,
  ring,
  size,
  radius,
  drop,
  strength,
  down,
  lit,
}: KeyProps) {
  const pressStyle = { "--kb-drop": `${drop}px`, borderRadius: radius } as React.CSSProperties
  return (
    <span
      data-slot="keyboard-key"
      data-key={k.code}
      data-pressed={down || undefined}
      data-highlight={lit || undefined}
      className="group/key absolute"
      style={{ left: k.x, top: k.y, width: k.width, height: k.height }}
    >
      <span
        data-slot="keyboard-key-skirt"
        className="absolute inset-0 translate-y-(--kb-drop) bg-(--kb-skirt) shadow-(--kb-ambient) forced-colors:hidden"
        style={pressStyle}
      />
      <span
        data-slot="keyboard-key-cap"
        className={cn(
          "absolute inset-0 overflow-hidden bg-(--kb-cap) shadow-(--kb-cap-edges) forced-colors:border forced-colors:border-[CanvasText]",
          "[transition:translate_160ms_var(--chatcn-ease-out)] group-data-pressed/key:translate-y-(--kb-drop) group-data-pressed/key:[transition-duration:100ms] motion-reduce:group-data-pressed/key:translate-y-0",
        )}
        style={
          lit
            ? { ...pressStyle, outline: `${ring}px solid var(--kb-accent)`, outlineOffset: ring }
            : pressStyle
        }
      >
        {/* The lit top: a hair of light along the upper edge that fades within the first third. */}
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(180deg,var(--kb-cap-sheen),transparent_34%)] forced-colors:hidden"
        />
        {/* Pressed caps catch a touch more light; this is all reduced motion keeps. */}
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-(--kb-cap-press) opacity-0 [transition:opacity_160ms_var(--chatcn-ease-out)] group-data-pressed/key:opacity-100 group-data-pressed/key:[transition-duration:100ms] forced-colors:hidden"
        />
        <svg
          aria-hidden="true"
          width={k.width}
          height={k.height}
          viewBox={`0 0 ${r2(k.width)} ${r2(k.height)}`}
          className={cn(
            "absolute inset-0 overflow-visible text-(--kb-legend) [filter:var(--kb-glow)] [transition:opacity_160ms_var(--chatcn-ease-out)] group-data-pressed/key:[transition-duration:100ms] forced-colors:text-[CanvasText]",
            "group-data-highlight/key:text-(--kb-accent)",
          )}
          style={{
            fill: "currentColor",
            opacity: lit ? 1 : down ? Math.min(1, strength * 1.15) : strength,
          }}
        >
          <Legend k={k} size={size} />
        </svg>
      </span>
    </span>
  )
})

/* -------------------------------------------------------------------------------------------------
 * Names
 * -----------------------------------------------------------------------------------------------*/

const ARROW_NAMES = { left: "Left arrow", right: "Right arrow", up: "Up arrow", down: "Down arrow" }

function keyName(k: KeyBox) {
  const l = k.legend
  if (k.code === "Space") return "Space"
  if (k.code === "Escape") return "Escape"
  switch (l.kind) {
    case "letter":
    case "fn":
      return l.text
    case "pair":
      return l.base
    case "word":
    case "mod":
      return l.text.charAt(0).toUpperCase() + l.text.slice(1)
    case "arrow":
      return ARROW_NAMES[l.dir]
    case "power":
      return "Power"
    default:
      return k.code
  }
}

function listOf(names: string[]) {
  if (typeof Intl !== "undefined" && "ListFormat" in Intl) {
    return new Intl.ListFormat("en", { type: "conjunction" }).format(names)
  }
  return names.join(" and ")
}

/* -------------------------------------------------------------------------------------------------
 * Materials
 * -----------------------------------------------------------------------------------------------*/

/**
 * The plate, the well, the cap face with its lit top and dark lower edge, the skirt under it and
 * the legend, for both variants on a light and a dark page. Dark caps stay dark in dark mode.
 */
const MATERIALS = cn(
  // Dark caps on a silver plate.
  "[--chatcn-kbd-plate:color-mix(in_oklab,var(--chatcn-gray-400)_55%,var(--chatcn-gray-500))]",
  "[--chatcn-kbd-well:color-mix(in_oklab,black_90%,white)]",
  "[--chatcn-kbd-cap:color-mix(in_oklab,black_83%,white)]",
  "[--chatcn-kbd-legend:color-mix(in_oklab,white_94%,black)]",
  "[--kb-skirt:color-mix(in_oklab,black_94%,white)]",
  "[--kb-cap-sheen:color-mix(in_oklab,white_7%,transparent)]",
  "[--kb-cap-press:color-mix(in_oklab,white_4%,transparent)]",
  "[--kb-cap-edges:inset_0_1px_0_color-mix(in_oklab,white_9%,transparent),inset_0_-1px_0_color-mix(in_oklab,black_50%,transparent)]",
  "[--kb-ambient:0_0_0_0.5px_color-mix(in_oklab,black_60%,transparent)]",
  "[--kb-plate-edges:inset_0_0_0_1px_color-mix(in_oklab,var(--chatcn-fg)_7%,transparent),inset_0_1px_0_color-mix(in_oklab,white_70%,transparent)]",
  "[--kb-well-edges:inset_0_1px_2px_color-mix(in_oklab,black_70%,transparent),0_1px_0_color-mix(in_oklab,white_65%,transparent),0_-1px_0_color-mix(in_oklab,black_14%,transparent)]",
  // Space grey on a dark page.
  "dark:[--chatcn-kbd-plate:color-mix(in_oklab,var(--chatcn-gray-300)_80%,var(--chatcn-gray-400))]",
  "dark:[--chatcn-kbd-well:color-mix(in_oklab,black_92%,white)]",
  "dark:[--kb-plate-edges:inset_0_0_0_1px_color-mix(in_oklab,white_6%,transparent),inset_0_1px_0_color-mix(in_oklab,white_9%,transparent)]",
  "dark:[--kb-well-edges:inset_0_1px_2px_color-mix(in_oklab,black_70%,transparent),0_1px_0_color-mix(in_oklab,white_8%,transparent),0_-1px_0_color-mix(in_oklab,black_30%,transparent)]",
  // Pale caps.
  "data-[variant=light]:[--chatcn-kbd-plate:color-mix(in_oklab,var(--chatcn-gray-500)_60%,var(--chatcn-gray-600))]",
  "data-[variant=light]:[--chatcn-kbd-well:color-mix(in_oklab,var(--chatcn-gray-600)_70%,var(--chatcn-gray-700))]",
  "data-[variant=light]:[--chatcn-kbd-cap:color-mix(in_oklab,white_97%,black)]",
  "data-[variant=light]:[--chatcn-kbd-legend:color-mix(in_oklab,black_86%,white)]",
  "data-[variant=light]:[--kb-skirt:color-mix(in_oklab,black_15%,white)]",
  "data-[variant=light]:[--kb-cap-sheen:color-mix(in_oklab,white_80%,transparent)]",
  "data-[variant=light]:[--kb-cap-press:color-mix(in_oklab,black_4%,transparent)]",
  "data-[variant=light]:[--kb-cap-edges:inset_0_1px_0_white,inset_0_-1px_0_color-mix(in_oklab,black_9%,transparent)]",
  "data-[variant=light]:[--kb-ambient:0_1px_2px_color-mix(in_oklab,black_16%,transparent),0_0_0_0.5px_color-mix(in_oklab,black_12%,transparent)]",
  "data-[variant=light]:[--kb-well-edges:inset_0_1px_2px_color-mix(in_oklab,black_22%,transparent),0_1px_0_color-mix(in_oklab,white_70%,transparent)]",
  "dark:data-[variant=light]:[--chatcn-kbd-plate:color-mix(in_oklab,white_62%,black)]",
  "dark:data-[variant=light]:[--chatcn-kbd-well:color-mix(in_oklab,white_48%,black)]",
  "dark:data-[variant=light]:[--chatcn-kbd-cap:color-mix(in_oklab,white_90%,black)]",
  "dark:data-[variant=light]:[--kb-skirt:color-mix(in_oklab,white_70%,black)]",
  "dark:data-[variant=light]:[--kb-cap-sheen:color-mix(in_oklab,white_40%,transparent)]",
  "dark:data-[variant=light]:[--kb-cap-edges:inset_0_1px_0_color-mix(in_oklab,white_70%,transparent),inset_0_-1px_0_color-mix(in_oklab,black_12%,transparent)]",
  "dark:data-[variant=light]:[--kb-ambient:0_1px_2px_color-mix(in_oklab,black_30%,transparent)]",
  "dark:data-[variant=light]:[--kb-plate-edges:inset_0_1px_0_color-mix(in_oklab,white_30%,transparent)]",
  "dark:data-[variant=light]:[--kb-well-edges:inset_0_1px_2px_color-mix(in_oklab,black_35%,transparent),0_1px_0_color-mix(in_oklab,white_20%,transparent)]",
  // The accent, lifted on dark caps and deepened on pale ones so the ring always reads.
  "[--kb-accent:var(--chatcn-accent)]",
  // design-lint-ignore-next-line derived from the accent token, kept readable on the caps
  "supports-[color:oklch(from_red_l_c_h)]:[--kb-accent:oklch(from_var(--chatcn-accent)_max(l,0.8)_c_h)]",
  // design-lint-ignore-next-line derived from the accent token, kept readable on the caps
  "supports-[color:oklch(from_red_l_c_h)]:data-[variant=light]:[--kb-accent:oklch(from_var(--chatcn-accent)_min(l,0.5)_c_h)]",
  "[--kb-cap:var(--chatcn-kbd-cap)] [--kb-legend:var(--chatcn-kbd-legend)]",
)

/* -------------------------------------------------------------------------------------------------
 * Keyboard
 * -----------------------------------------------------------------------------------------------*/

/** Physical codes this board draws under another name. */
const ALIAS: Record<KeyboardModifiers, Record<string, string>> = {
  mac: {
    ControlRight: "ControlLeft",
    NumpadEnter: "Enter",
    OSLeft: "MetaLeft",
    OSRight: "MetaRight",
  },
  pc: { MetaRight: "MetaLeft", OSLeft: "MetaLeft", OSRight: "MetaLeft", NumpadEnter: "Enter" },
}
const MODIFIER = /^(Shift|Control|Alt|Meta|OS)|^Fn$|^CapsLock$/

/**
 * The plate around the well and the radii, picked per width from the kit's radii so the corners
 * stay concentric: cap, cap plus the well's inset, well plus the plate's rim.
 */
function frameFor(width: number) {
  if (width < 480) return { cap: 4, well: 4, plate: 8 }
  if (width < 800) return { cap: 4, well: 4, plate: 16 }
  return { cap: 6, well: 6, plate: 12 }
}

const ANGLE = 38
const PERSPECTIVE = 1400

/**
 * A laptop keyboard drawn from above with every legend: letters, shifted pairs, words aligned to
 * their side, modifier and function glyphs. Keys press from `pressed`, from a pointer, or from the
 * real keyboard with `listen`; `highlight` rings a shortcut. Pair it with `useTypeAlong` to type
 * along with a line of text.
 */
function Keyboard({
  width: widthProp = 640,
  variant = "dark",
  view = "flat",
  modifiers = "mac",
  fnRow = "full",
  pressed,
  highlight,
  listen = false,
  backlight = 0,
  onKeyPress,
  label,
  className,
  style,
  ref,
  ...props
}: KeyboardProps) {
  // Lays out at the width it is given, or the container's when that is narrower.
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const setRoot = React.useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<HTMLDivElement | null>).current = node
    },
    [ref],
  )
  const [measured, setMeasured] = React.useState<number | null>(null)
  const [dpr, setDpr] = React.useState(1)
  React.useLayoutEffect(() => {
    const el = rootRef.current
    setDpr(Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1))))
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(([e]) => {
      const w = e?.contentRect.width
      if (w) setMeasured((p) => (p !== null && Math.abs(p - w) < 0.01 ? p : w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const W = Math.floor(Math.min(widthProp, measured ?? widthProp))
  const frame = frameFor(W)
  const inner = W - 2 * (frame.plate + frame.well)

  const layout = React.useMemo(() => {
    const raw = keyboardKeys(inner, { fnRow: fnRow === "half" ? "half" : "full", modifiers })
    const skip = fnRow === "none" ? raw.unit : 0
    // Edges snap to device pixels, so every cap and gap edge is a sharp line.
    const snap = (v: number) => Math.round(v * dpr) / dpr
    const keys = raw.keys
      .filter((k) => !(skip && k.y < 1))
      .map((k) => {
        const x = snap(k.x)
        const y = snap(k.y - skip)
        return {
          ...k,
          x,
          y,
          width: snap(k.x + k.width) - x,
          height: snap(k.y - skip + k.height) - y,
        }
      })
    return { keys, unit: raw.unit, height: snap(raw.height - skip) }
  }, [inner, fnRow, modifiers, dpr])

  const u = layout.unit
  const capPx = Math.min(...layout.keys.filter((k) => k.code === "KeyA").map((k) => k.width))
  const strength = legendStrength(capPx)
  const size = React.useMemo<LegendSize>(
    // Words below about 5.5 px and labels below 5 px are mush, so they go before the letters do.
    () => ({
      unit: u,
      words: capPx >= 14 && 0.17 * u >= 5.5,
      labels: capPx >= 14 && 0.13 * u >= 5,
    }),
    [u, capPx],
  )
  // A 2 px ring 2 px out where the key gap has room for both, half that on a small board.
  const first = layout.keys[0]
  const second = layout.keys[1]
  const gap = first && second ? second.x - first.x - first.width : 0
  const ring = gap >= 5 ? 2 : 1
  const drop = view === "angled" ? 3 : Math.max(1, Math.min(3, Math.round(u * 0.045)))

  // Presses from the real keyboard and from a pointer, merged with the `pressed` prop.
  const [live, setLive] = React.useState<readonly string[]>([])
  const [held, setHeld] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!listen) return
    const alias = ALIAS[modifiers]
    const name = (code: string) => alias[code] ?? code
    const timers = new Set<number>()
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return
      const code = name(e.code)
      setLive((l) => (l.includes(code) ? l : [...l, code]))
      // Caps lock reports its lock state, not the key; show it as a tap.
      if (code === "CapsLock") {
        const id = window.setTimeout(() => {
          timers.delete(id)
          setLive((l) => l.filter((c) => c !== code))
        }, 140)
        timers.add(id)
      }
    }
    const up = (e: KeyboardEvent) => {
      const code = name(e.code)
      if (code === "CapsLock") return
      // While Command is held the system swallows other keys' key up, so they go with it.
      setLive((l) =>
        /^Meta/.test(code)
          ? l.filter((c) => c !== code && MODIFIER.test(c))
          : l.filter((c) => c !== code),
      )
    }
    const clear = () => setLive([])
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    window.addEventListener("blur", clear)
    document.addEventListener("visibilitychange", clear)
    return () => {
      for (const id of timers) window.clearTimeout(id)
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
      window.removeEventListener("blur", clear)
      document.removeEventListener("visibilitychange", clear)
      setLive([])
    }
  }, [listen, modifiers])

  const down = React.useMemo(() => {
    const set = new Set<string>(pressed)
    for (const c of live) set.add(c)
    if (held) set.add(held)
    return set
  }, [pressed, live, held])
  const lit = React.useMemo(() => new Set(highlight), [highlight])

  const name = React.useMemo(() => {
    if (label) return label
    const names = (highlight ?? [])
      .map((code) => layout.keys.find((k) => k.code === code))
      .filter((k): k is KeyBox => Boolean(k))
      .map(keyName)
    return names.length ? `Keyboard, ${listOf(names)} highlighted` : "Keyboard"
  }, [label, highlight, layout.keys])

  const keyAt = (e: React.PointerEvent) =>
    (e.target as Element).closest<HTMLElement>("[data-key]")?.dataset.key ?? null

  const bl = Math.min(1, Math.max(0, backlight))
  const boardH = layout.height + 2 * frame.well
  const plateH = boardH + 2 * frame.plate
  // Leaned back from the bottom edge: the box keeps the height the eye sees.
  const rad = (ANGLE * Math.PI) / 180
  const seenH =
    view === "angled"
      ? Math.ceil((plateH * Math.cos(rad) * PERSPECTIVE) / (PERSPECTIVE + plateH * Math.sin(rad)))
      : plateH

  return (
    <div
      ref={setRoot}
      data-slot="keyboard"
      data-variant={variant}
      data-view={view}
      data-modifiers={modifiers}
      role="img"
      aria-label={name}
      className={cn(
        MATERIALS,
        "relative w-full select-none [-webkit-tap-highlight-color:transparent]",
        className,
      )}
      style={{ maxWidth: widthProp, height: seenH, ...style }}
      onPointerDown={(e) => {
        const code = keyAt(e)
        if (!code) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        setHeld(code)
        onKeyPress?.(code)
      }}
      onPointerUp={() => setHeld(null)}
      onPointerCancel={() => setHeld(null)}
      onLostPointerCapture={() => setHeld(null)}
      {...props}
    >
      <div
        data-slot="keyboard-plate"
        aria-hidden="true"
        dir="ltr"
        className="absolute inset-x-0 bottom-0 bg-(--chatcn-kbd-plate) shadow-(--kb-plate-edges) forced-colors:border forced-colors:border-[CanvasText]"
        style={{
          boxSizing: "border-box",
          width: W,
          height: plateH,
          padding: frame.plate,
          borderRadius: frame.plate + frame.well + frame.cap,
          ...(view === "angled"
            ? {
                transform: `perspective(${PERSPECTIVE}px) rotateX(${ANGLE}deg)`,
                transformOrigin: "50% 100%",
              }
            : null),
        }}
      >
        <div
          data-slot="keyboard-well"
          className="relative bg-(--chatcn-kbd-well) shadow-(--kb-well-edges)"
          style={{
            boxSizing: "border-box",
            height: boardH,
            padding: frame.well,
            borderRadius: frame.well + frame.cap,
          }}
        >
          {bl > 0 ? (
            // Light from under the caps, seen in the gaps.
            <div
              data-slot="keyboard-backlight"
              className="pointer-events-none absolute inset-0 bg-[color-mix(in_oklab,white_100%,transparent)] forced-colors:hidden"
              style={{ borderRadius: frame.well + frame.cap, opacity: r2(bl * 0.08) }}
            />
          ) : null}
          <div
            data-slot="keyboard-keys"
            className="relative"
            style={
              {
                height: layout.height,
                fontFamily: KEY_FONT,
                fontWeight: 500,
                textRendering: "geometricPrecision",
                ...(bl > 0
                  ? {
                      "--kb-legend": `color-mix(in oklab, var(--chatcn-kbd-legend) ${100 - Math.round(bl * 40)}%, white)`,
                      "--kb-glow": `drop-shadow(0 0 ${r2(0.06 * u)}px color-mix(in oklab, white ${Math.round(bl * 55)}%, transparent))`,
                    }
                  : null),
              } as React.CSSProperties
            }
          >
            {layout.keys.map((k) => (
              <Key
                key={k.code}
                k={k}
                ring={ring}
                size={size}
                radius={frame.cap}
                drop={drop}
                strength={bl > 0 ? Math.min(1, strength + (1 - strength) * bl) : strength}
                down={down.has(k.code)}
                lit={lit.has(k.code)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * useTypeAlong
 * -----------------------------------------------------------------------------------------------*/

/** A small seeded generator, so a line types with the same rhythm every run. */
function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** How long a key is down, and how far shift leads and trails the letter it changes. */
const HOLD = 70
const SHIFT_LEAD = 90
const SHIFT_TRAIL = 60
const LOOP_GAP = 1800

interface Frame {
  t: number
  typed: number
  pressed: string[]
}

/**
 * The line as a timeline. Each character lands as its key goes down. A shifted character holds
 * shift from a little before to a little after, and a run of capitals keeps it held. The gaps
 * follow `cps`, varied by 35% either way, with a breath after commas and full stops, a longer
 * one after a new line, and now and then a pause between words.
 */
function plan(text: string, cps: number, startDelay: number) {
  const chars = [...text]
  const rand = seeded(chars.length)
  const base = 1000 / cps
  const at: number[] = []
  const spans: { code: string; from: number; to: number }[] = []
  let t = startDelay
  chars.forEach((ch, i) => {
    const codes = charToCodes(ch)
    const shift = codes.length === 2 ? codes[0] : null
    // Reaching for shift costs a moment.
    if (shift && i > 0 && charToCodes(chars[i - 1] as string)[0] !== shift) t += SHIFT_LEAD
    at.push(t)
    const key = codes.at(-1)
    if (key) spans.push({ code: key, from: t, to: t + HOLD })
    if (shift) {
      const last = spans.findLast((s) => s.code === shift)
      if (last && last.to >= t - SHIFT_LEAD) last.to = t + HOLD + SHIFT_TRAIL
      else spans.push({ code: shift, from: t - SHIFT_LEAD, to: t + HOLD + SHIFT_TRAIL })
    }
    let gap = base * (1 + (rand() * 2 - 1) * 0.35)
    if (ch === "," || ch === ".") gap += 220
    else if (ch === "\n") gap += 380
    else if (ch === " " && rand() < 0.16) gap += 120 + rand() * 160
    t += gap
  })
  const times = [...new Set([0, ...at, ...spans.flatMap((s) => [s.from, s.to])])].sort(
    (a, b) => a - b,
  )
  const frames: Frame[] = times.map((time) => ({
    t: time,
    typed: at.filter((a) => a <= time).length,
    pressed: spans.filter((s) => s.from <= time && time < s.to).map((s) => s.code),
  }))
  const end = Math.max(t, ...spans.map((s) => s.to))
  return { chars, frames, end }
}

function useOnScreen(node: Element | null) {
  const [on, setOn] = React.useState(true)
  React.useEffect(() => {
    if (!node || typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver(([entry]) => setOn(entry?.isIntersecting ?? true))
    io.observe(node)
    return () => io.disconnect()
  }, [node])
  return on
}

/**
 * Types `text` with a person's rhythm and reports the keys down at each moment, for `Keyboard`'s
 * `pressed`. Deadlines run on `performance.now()`. It waits while `paused`, off screen (pass
 * `ref` to the element that holds it) and in a hidden tab, and keeps its place. Under reduced
 * motion the text is complete at once and no key is down.
 */
function useTypeAlong(text: string, options: TypeAlongOptions = {}): TypeAlong {
  const { cps = 11, startDelay = 400, loop = false, paused = false } = options
  const reduced = useReducedMotion()
  const visible = usePageVisible()
  const [node, setNode] = React.useState<Element | null>(null)
  const onScreen = useOnScreen(node)
  const active = !paused && visible && onScreen && !reduced
  const p = React.useMemo(() => plan(text, cps, startDelay), [text, cps, startDelay])
  const [run, setRun] = React.useState(0)
  const [state, setState] = React.useState<{ typed: number; pressed: string[] }>({
    typed: 0,
    pressed: [],
  })
  const elapsed = React.useRef(0)

  // A new line starts from the top.
  React.useEffect(() => {
    elapsed.current = 0
    setState({ typed: 0, pressed: [] })
  }, [p])

  React.useEffect(() => {
    if (!active) {
      // Nothing stays held down while it waits.
      setState((s) => (s.pressed.length ? { ...s, pressed: [] } : s))
      return
    }
    const begin = performance.now() - elapsed.current
    let id = 0
    let index = 0
    const tick = () => {
      const now = performance.now() - begin
      elapsed.current = now
      while (index < p.frames.length - 1 && (p.frames[index + 1] as Frame).t <= now) index++
      const f = p.frames[index] as Frame
      setState((s) =>
        s.typed === f.typed && s.pressed.join() === f.pressed.join()
          ? s
          : { typed: f.typed, pressed: f.pressed },
      )
      if (now >= p.end) {
        if (!loop) return
        id = window.setTimeout(
          () => {
            elapsed.current = 0
            setState({ typed: 0, pressed: [] })
            setRun((r) => r + 1)
          },
          Math.max(0, p.end + LOOP_GAP - now),
        )
        return
      }
      const next = p.frames[index + 1]?.t ?? p.end
      id = window.setTimeout(tick, Math.max(0, next - now))
    }
    tick()
    return () => window.clearTimeout(id)
  }, [active, p, loop, run])

  const restart = React.useCallback(() => {
    elapsed.current = 0
    setState({ typed: 0, pressed: [] })
    setRun((r) => r + 1)
  }, [])

  if (reduced) return { typed: text, pressed: [], done: true, restart, ref: setNode }
  return {
    typed: p.chars.slice(0, state.typed).join(""),
    pressed: state.pressed,
    done: state.typed >= p.chars.length && state.pressed.length === 0,
    restart,
    ref: setNode,
  }
}

export type { KeyboardProps, TypeAlong, TypeAlongOptions }
export { Keyboard, useTypeAlong }
