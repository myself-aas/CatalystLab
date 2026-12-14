/*
 * Keyboard data and layout for chatcn's keyboards: the US ANSI layout of a compact laptop
 * keyboard, 14.5 key units wide, with a legend for every key and the glyphs its function and
 * modifier keys carry. Pure data and math, no React and no DOM, so a flat keyboard, a laptop deck
 * or a test can share one source of truth.
 *
 * Keys are named by their `KeyboardEvent.code`, so real key events map onto the board with no
 * table. Sizes are in key units (one pitch, a key plus its gap) until `keyboardKeys` lays them
 * out at a width.
 */

export type KeyGlyph =
  | "brightness-down"
  | "brightness-up"
  | "overview"
  | "search"
  | "mic"
  | "moon"
  | "rewind"
  | "play-pause"
  | "forward"
  | "mute"
  | "volume-down"
  | "volume-up"
  | "globe"
  | "control"
  | "option"
  | "command"
  | "meta"

export type KeyLegend =
  | { kind: "letter"; text: string }
  | { kind: "pair"; base: string; shift: string }
  | { kind: "word"; text: string; align: "start" | "end" }
  | { kind: "mod"; glyph: KeyGlyph; text: string; align: "start" | "end" }
  | { kind: "fn"; glyph: KeyGlyph; text: string }
  | { kind: "arrow"; dir: "left" | "right" | "up" | "down" }
  | { kind: "power" }
  | { kind: "none" }

export interface KeyDef {
  /** The `KeyboardEvent.code` this key sends. */
  code: string
  /** Width in key units. */
  w: number
  legend: KeyLegend
  /**
   * Half height keys. A `top` half shares its slot with the `bottom` half that follows it;
   * `low` is a bottom half on its own (the left and right arrows).
   */
  half?: "top" | "bottom" | "low"
  /** A small dot (caps lock) or the homing bar (F and J). */
  mark?: "dot" | "bar"
}

export interface KeyBox extends KeyDef {
  x: number
  y: number
  width: number
  height: number
}

export type KeyboardModifiers = "mac" | "pc"

/* -------------------------------------------------------------------------------------------------
 * Glyphs: one 16 by 16 grid, one 1.4 stroke with round caps and joins, set by the renderer on the
 * group. Filled shapes carry their own fill and no stroke.
 * -----------------------------------------------------------------------------------------------*/

const FILL = 'fill="currentColor" stroke="none"'
const n = (v: number) => String(Math.round(v * 100) / 100)

/** Eight rays around 8,8 from radius `r0` to `r1`. */
function rays(r0: number, r1: number) {
  let d = ""
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    const c = Math.cos(a)
    const s = Math.sin(a)
    d += `M${n(8 + c * r0)} ${n(8 + s * r0)}L${n(8 + c * r1)} ${n(8 + s * r1)}`
  }
  return `<path d="${d}"/>`
}

const SPEAKER = `<path ${FILL} d="M2 6.5h2.5L8 4v8L4.5 9.5H2z"/>`

export const KEY_GLYPHS: Record<KeyGlyph, string> = {
  "brightness-down": `<circle cx="8" cy="8" r="2.2"/>${rays(4.2, 5.4)}`,
  "brightness-up": `<circle cx="8" cy="8" r="2.8"/>${rays(4.8, 7)}`,
  overview:
    '<rect x="1" y="5" width="9" height="6" rx="1"/><rect x="11" y="5" width="4" height="2.6" rx="0.6"/><rect x="11" y="8.4" width="4" height="2.6" rx="0.6"/>',
  search: '<circle cx="7" cy="7" r="3.6"/><path d="M9.8 9.8L13 13"/>',
  mic: '<rect x="6" y="2" width="4" height="7" rx="2"/><path d="M4 8a4 4 0 0 0 8 0M8 12v2"/>',
  moon: `<path ${FILL} d="M11.5 10.5A5 5 0 1 1 6 4.2a4 4 0 0 0 5.5 6.3z"/>`,
  rewind: `<path ${FILL} d="M8 4v8L3 8zM13 4v8L8 8z"/>`,
  "play-pause": `<path ${FILL} d="M2.5 4v8L8 8zM9.5 4h1.6v8H9.5zM12.4 4H14v8h-1.6z"/>`,
  forward: `<path ${FILL} d="M8 4v8l5-4zM3 4v8l5-4z"/>`,
  mute: `${SPEAKER}<path d="M10.5 6L14 10M14 6l-3.5 4"/>`,
  "volume-down": `${SPEAKER}<path d="M10.5 6a2.6 2.6 0 0 1 0 4"/>`,
  "volume-up": `${SPEAKER}<path d="M10.5 6a2.6 2.6 0 0 1 0 4M12.2 4.2a5 5 0 0 1 0 7.6"/>`,
  globe:
    '<circle cx="8" cy="8" r="5.5"/><ellipse cx="8" cy="8" rx="2.4" ry="5.5"/><path d="M2.5 8h11"/>',
  control: '<path d="M4 9l4-4 4 4"/>',
  option: '<path d="M2 5h4l5 7h3M10 5h4"/>',
  command:
    '<path d="M6 6h4v4H6zM6 6H4.5A1.5 1.5 0 1 1 6 4.5zM10 6V4.5A1.5 1.5 0 1 1 11.5 6zM10 10h1.5A1.5 1.5 0 1 1 10 11.5zM6 10v1.5A1.5 1.5 0 1 1 4.5 10z"/>',
  meta: '<path d="M8 3l5 5-5 5-5-5z"/>',
}

/* -------------------------------------------------------------------------------------------------
 * Layout
 * -----------------------------------------------------------------------------------------------*/

const letter = (c: string): KeyDef => ({
  code: `Key${c}`,
  w: 1,
  legend: { kind: "letter", text: c },
})
const pair = (code: string, base: string, shift: string): KeyDef => ({
  code,
  w: 1,
  legend: { kind: "pair", base, shift },
})
const word = (code: string, w: number, text: string, align: "start" | "end"): KeyDef => ({
  code,
  w,
  legend: { kind: "word", text, align },
})
const mod = (
  code: string,
  w: number,
  glyph: KeyGlyph,
  text: string,
  align: "start" | "end",
): KeyDef => ({ code, w, legend: { kind: "mod", glyph, text, align } })

const FN_GLYPHS: KeyGlyph[] = [
  "brightness-down",
  "brightness-up",
  "overview",
  "search",
  "mic",
  "moon",
  "rewind",
  "play-pause",
  "forward",
  "mute",
  "volume-down",
  "volume-up",
]

const DIGIT_SHIFTS = "!@#$%^&*()"

const ROWS: KeyDef[][] = [
  [
    word("Escape", 1.5, "esc", "start"),
    ...FN_GLYPHS.map(
      (glyph, i): KeyDef => ({
        code: `F${i + 1}`,
        w: 1,
        legend: { kind: "fn", glyph, text: `F${i + 1}` },
      }),
    ),
    { code: "Power", w: 1, legend: { kind: "power" } },
  ],
  [
    pair("Backquote", "`", "~"),
    ...[..."1234567890"].map((d, i) => pair(`Digit${d}`, d, DIGIT_SHIFTS[i] as string)),
    pair("Minus", "-", "_"),
    pair("Equal", "=", "+"),
    word("Backspace", 1.5, "delete", "end"),
  ],
  [
    word("Tab", 1.5, "tab", "start"),
    ...[..."QWERTYUIOP"].map(letter),
    pair("BracketLeft", "[", "{"),
    pair("BracketRight", "]", "}"),
    pair("Backslash", "\\", "|"),
  ],
  [
    { ...word("CapsLock", 1.75, "caps lock", "start"), mark: "dot" },
    ...[..."ASDFGHJKL"].map((c) =>
      c === "F" || c === "J" ? { ...letter(c), mark: "bar" as const } : letter(c),
    ),
    pair("Semicolon", ";", ":"),
    pair("Quote", "'", '"'),
    word("Enter", 1.75, "return", "end"),
  ],
  [
    word("ShiftLeft", 2.25, "shift", "start"),
    ...[..."ZXCVBNM"].map(letter),
    pair("Comma", ",", "<"),
    pair("Period", ".", ">"),
    pair("Slash", "/", "?"),
    word("ShiftRight", 2.25, "shift", "end"),
  ],
]

const ARROWS: KeyDef[] = [
  { code: "ArrowLeft", w: 1, legend: { kind: "arrow", dir: "left" }, half: "low" },
  { code: "ArrowUp", w: 1, legend: { kind: "arrow", dir: "up" }, half: "top" },
  { code: "ArrowDown", w: 1, legend: { kind: "arrow", dir: "down" }, half: "bottom" },
  { code: "ArrowRight", w: 1, legend: { kind: "arrow", dir: "right" }, half: "low" },
]

const SPACE: KeyDef = { code: "Space", w: 5, legend: { kind: "none" } }

const BOTTOM: Record<KeyboardModifiers, KeyDef[]> = {
  mac: [
    mod("Fn", 1, "globe", "fn", "start"),
    mod("ControlLeft", 1, "control", "control", "end"),
    mod("AltLeft", 1, "option", "option", "end"),
    mod("MetaLeft", 1.25, "command", "command", "end"),
    SPACE,
    mod("MetaRight", 1.25, "command", "command", "start"),
    mod("AltRight", 1, "option", "option", "start"),
    ...ARROWS,
  ],
  pc: [
    word("Fn", 1, "fn", "start"),
    word("ControlLeft", 1, "ctrl", "start"),
    mod("MetaLeft", 1, "meta", "meta", "end"),
    word("AltLeft", 1.25, "alt", "end"),
    SPACE,
    word("AltRight", 1.25, "alt", "start"),
    word("ControlRight", 1, "ctrl", "end"),
    ...ARROWS,
  ],
}

/**
 * The rows of the board, top to bottom, `h` being the row height in key units. Every row spans
 * 14.5 units (a `top` half key shares its slot with the next key, so it does not count).
 */
export function keyboardRows(
  modifiers: KeyboardModifiers = "mac",
): { h: number; keys: KeyDef[] }[] {
  return [...ROWS, BOTTOM[modifiers]].map((keys) => ({ h: 1, keys: keys.map((k) => ({ ...k })) }))
}

/**
 * Key boxes for a board `width` wide, starting at 0,0. The pitch is one key plus its gap, about
 * 12% of the pitch like a real laptop keyboard. `fnRow: "half"` draws the function row at 0.55 of
 * a row. Returns the boxes, the total height and the pitch (`unit`).
 */
export function keyboardKeys(
  width: number,
  options: { gap?: number; fnRow?: "full" | "half"; modifiers?: KeyboardModifiers } = {},
): { keys: KeyBox[]; height: number; unit: number } {
  const gap = options.gap ?? width * 0.0085
  const unit = (width + gap) / 14.5
  const rows = keyboardRows(options.modifiers)
  if (options.fnRow === "half" && rows[0]) rows[0].h = 0.55
  const keys: KeyBox[] = []
  let y = 0
  for (const row of rows) {
    const h = row.h * unit - gap
    const half = (h - gap / 2) / 2
    let x = 0
    for (const key of row.keys) {
      const w = key.w * unit - gap
      if (key.half === "top") keys.push({ ...key, x, y, width: w, height: half })
      else if (key.half) keys.push({ ...key, x, y: y + half + gap / 2, width: w, height: half })
      else keys.push({ ...key, x, y, width: w, height: h })
      if (key.half !== "top") x += key.w * unit
    }
    y += row.h * unit
  }
  return { keys, height: y - gap, unit }
}

/* -------------------------------------------------------------------------------------------------
 * Typing
 * -----------------------------------------------------------------------------------------------*/

/** Left hand keys: a shifted character on one of these is held with the right shift. */
const LEFT_HAND = new Set([
  "Backquote",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  ..."QWERTASDFGZXCVB".split("").map((c) => `Key${c}`),
])

const CHARS = (() => {
  const map = new Map<string, { code: string; shift: boolean }>()
  for (const row of ROWS) {
    for (const key of row) {
      const l = key.legend
      if (l.kind === "letter") {
        map.set(l.text.toLowerCase(), { code: key.code, shift: false })
        map.set(l.text, { code: key.code, shift: true })
      } else if (l.kind === "pair") {
        map.set(l.base, { code: key.code, shift: false })
        map.set(l.shift, { code: key.code, shift: true })
      }
    }
  }
  map.set(" ", { code: "Space", shift: false })
  map.set("\n", { code: "Enter", shift: false })
  map.set("\t", { code: "Tab", shift: false })
  return map
})()

/**
 * The keys one character takes on a US board: `"a"` is `["KeyA"]`, `"A"` is
 * `["ShiftRight", "KeyA"]` (the shift on the other hand), `"\n"` is `["Enter"]`. A character that
 * is not on the board returns `[]`.
 */
export function charToCodes(char: string): string[] {
  const hit = CHARS.get(char)
  if (!hit) return []
  if (!hit.shift) return [hit.code]
  return [LEFT_HAND.has(hit.code) ? "ShiftRight" : "ShiftLeft", hit.code]
}

/* -------------------------------------------------------------------------------------------------
 * Legends at size
 * -----------------------------------------------------------------------------------------------*/

/**
 * How strongly legends are drawn for a cap `capPx` CSS px across on its shortest screen axis:
 * soft marks when small, full letters when large, so a small keyboard stays calm. 0.22 to 0.85.
 */
export function legendStrength(capPx: number): number {
  const t = Math.min(1, Math.max(0, (capPx - 9) / (26 - 9)))
  return 0.22 + 0.63 * t * t * (3 - 2 * t)
}

/* -------------------------------------------------------------------------------------------------
 * Phone
 * -----------------------------------------------------------------------------------------------*/

export interface PhoneRowsOptions {
  /** Space at each side of the tray. Default 3. */
  pad?: number
  /** Space between keys in a row. Default 6. */
  gap?: number
  /** Default 42. */
  keyHeight?: number
  /** Space between rows. Default 11. */
  rowGap?: number
}

/**
 * The letter layer of an on screen phone keyboard, laid out `width` px wide (designed at 393):
 * QWERTY over three rows, the middle row inset half a key each side, shift and delete at the ends
 * of the third row with its letters centred, and a bottom row of 123, globe, space and return
 * stretched to fill. Every row ends `pad` from both edges. One unit `u` is one letter key:
 * `(width - 2 * pad - 9 * gap) / 10`.
 *
 * Codes are `KeyboardEvent.code` where one exists (`KeyA`, `ShiftLeft`, `Backspace`, `Space`,
 * `Enter`); the globe key is `Fn`, as on a laptop, and the 123 key is `Numbers`.
 */
export function phoneRows(
  width = 393,
  options: PhoneRowsOptions = {},
): { rows: KeyBox[][]; unit: number; height: number } {
  const { pad = 3, gap = 6, keyHeight = 42, rowGap = 11 } = options
  const unit = (width - pad * 2 - gap * 9) / 10
  const inner = width - pad * 2
  const box = (key: KeyDef, x: number, row: number, w = key.w * unit): KeyBox => ({
    ...key,
    x,
    y: row * (keyHeight + rowGap),
    width: w,
    height: keyHeight,
  })
  /** Keys of `unit` width side by side from `x`. */
  const run = (keys: KeyDef[], x: number, row: number) =>
    keys.map((k, i) => box(k, x + i * (unit + gap), row))
  const letters = (s: string) => [...s].map(letter)
  const runWidth = (count: number) => count * unit + (count - 1) * gap

  const shift = word("ShiftLeft", 1.35, "shift", "start")
  const del = word("Backspace", 1.35, "delete", "end")
  const third = letters("ZXCVBNM")

  // The bottom row keeps its proportions and stretches so the four keys fill the tray.
  const bottom: KeyDef[] = [
    word("Numbers", 1.35, "123", "start"),
    mod("Fn", 1, "globe", "globe", "start"),
    word("Space", 5, "space", "start"),
    word("Enter", 2.2, "return", "end"),
  ]
  const stretch = (inner - gap * (bottom.length - 1)) / bottom.reduce((s, k) => s + k.w, 0)
  let x = pad
  const last = bottom.map((k) => {
    const b = box(k, x, 3, k.w * stretch)
    x += b.width + gap
    return b
  })

  const rows = [
    run(letters("QWERTYUIOP"), pad, 0),
    run(letters("ASDFGHJKL"), pad + (unit + gap) / 2, 1),
    [
      box(shift, pad, 2),
      ...run(third, pad + (inner - runWidth(third.length)) / 2, 2),
      box(del, width - pad - del.w * unit, 2),
    ],
    last,
  ]
  return { rows, unit, height: 4 * keyHeight + 3 * rowGap }
}
