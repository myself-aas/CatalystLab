import type * as React from "react"

/* -------------------------------------------------------------------------------------------------
 * Shared data and logic for the rich composer: mention and command shapes, fuzzy matching with the
 * matched characters, grouping, caret placement and the serialized prompt value. No React state
 * and no editor imports, so the menus also work with a plain textarea.
 * -----------------------------------------------------------------------------------------------*/

type MentionKind = "file" | "folder" | "symbol" | "person" | "agent" | "connector" | "url"

interface MentionItem {
  id: string
  kind: MentionKind
  /** What the row and the chip show: a file name, a person, an agent. */
  label: string
  /** Secondary text in the row: a folder path, a handle, a short description. Also searched. */
  detail?: string
  /** What the mention becomes in plain text, for example the full path. Defaults to `label`. */
  value?: string
  /** Extra search terms. */
  keywords?: string[]
  /** Group heading. Defaults to the kind ("Files", "Agents"). */
  group?: string
  /** Overrides the kind icon, for example a connector logo. Decorative. */
  icon?: React.ReactNode
  disabled?: boolean
  /** Why it can't be picked, shown in place of the detail: "Connect Linear to mention issues". */
  disabledReason?: string
}

interface SlashCommand {
  /** Without the slash: `review`, `test`, `compact`. */
  name: string
  description: string
  /** Group heading, for example "Session", "Code", "Skills". */
  category?: string
  /** Ghost text shown after the command is inserted: `<pr-number> [--strict]`. */
  argumentHint?: string
  /** Shortcut keys shown as `Kbd`, for example `["⌘", "K"]`. Decorative. */
  shortcut?: string[]
  /** `skill` rows read as reusable instructions rather than built-in commands. */
  kind?: "command" | "skill"
  /** Expands into this text instead of a chip. `{{name}}` becomes a variable to fill. */
  template?: string
  /** Runs right away (for example `/clear`) instead of being inserted. */
  immediate?: boolean
  keywords?: string[]
  icon?: React.ReactNode
  disabled?: boolean
  disabledReason?: string
}

const KIND_GROUP: Record<MentionKind, string> = {
  file: "Files",
  folder: "Folders",
  symbol: "Symbols",
  agent: "Agents",
  person: "People",
  connector: "Connectors",
  url: "Links",
}

const KIND_NAME: Record<MentionKind | "command" | "variable", string> = {
  file: "File",
  folder: "Folder",
  symbol: "Symbol",
  agent: "Agent",
  person: "Person",
  connector: "Connector",
  url: "Link",
  command: "Command",
  variable: "Variable",
}

/* -------------------------------------------------------------------------------------------------
 * Fuzzy matching
 *
 * Case-insensitive subsequence match. Contiguous runs and word starts (after / . - _ space, or a
 * camelCase hump) score higher, gaps and long targets lower. Returns the matched indices so the
 * row can emphasize exactly the characters that matched.
 * -----------------------------------------------------------------------------------------------*/

interface FuzzyMatch {
  score: number
  indices: number[]
}

function isBoundary(text: string, i: number) {
  if (i === 0) return true
  const prev = text[i - 1] ?? ""
  const char = text[i] ?? ""
  if (/[\s/\\._\-:#@]/.test(prev)) return true
  return char !== char.toLowerCase() && prev === prev.toLowerCase()
}

function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  if (!query) return { score: 0, indices: [] }
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  if (q.length > t.length) return null

  // A contiguous hit beats any scattered one; prefer it when it exists.
  const at = t.indexOf(q)
  if (at !== -1) {
    const indices = Array.from({ length: q.length }, (_, k) => at + k)
    const score =
      100 + q.length * 12 + (at === 0 ? 40 : isBoundary(text, at) ? 24 : 0) - at - t.length * 0.2
    return { score, indices }
  }

  // Word starts first ("rt" picks the t of ".ts" in "runs.ts"), plain leftmost as the fallback
  // when jumping ahead would leave later characters without a match.
  return scan(q, t, text, true) ?? scan(q, t, text, false)
}

function scan(q: string, t: string, text: string, preferBoundary: boolean): FuzzyMatch | null {
  const indices: number[] = []
  let score = 0
  let from = 0
  for (let k = 0; k < q.length; k++) {
    const char = q[k] as string
    const prev = indices[indices.length - 1]
    let pick = -1
    for (let i = from; i < t.length; i++) {
      if (t[i] !== char) continue
      if (pick === -1) pick = i
      // Stay contiguous when the previous character matched right before this one.
      if (!preferBoundary || i === (prev ?? -2) + 1) break
      if (isBoundary(text, i)) {
        pick = i
        break
      }
    }
    if (pick === -1) return null
    score += 10
    if (prev !== undefined && pick === prev + 1) score += 14
    if (isBoundary(text, pick)) score += 12
    if (prev !== undefined) score -= Math.min(pick - prev - 1, 12)
    indices.push(pick)
    from = pick + 1
  }
  return { score: score - t.length * 0.2, indices }
}

/** Splits text into matched and unmatched runs for rendering. */
function highlightSegments(text: string, indices: number[]) {
  const set = new Set(indices)
  const segments: { text: string; match: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const match = set.has(i)
    const last = segments[segments.length - 1]
    if (last && last.match === match) last.text += text[i]
    else segments.push({ text: text[i] as string, match })
  }
  return segments
}

/* -------------------------------------------------------------------------------------------------
 * Ranking and grouping
 * -----------------------------------------------------------------------------------------------*/

interface RankedItem<T> {
  item: T
  score: number
  /** Matched indices in `label` (mentions) or `name` (commands). */
  labelIndices: number[]
  /** Matched indices in `detail` when the label itself did not match. */
  detailIndices: number[]
}

interface RankedGroup<T> {
  key: string
  label: string
  items: RankedItem<T>[]
}

function isContiguous(indices: number[]) {
  return (
    indices.length > 0 &&
    (indices[indices.length - 1] as number) - (indices[0] as number) === indices.length - 1
  )
}

function rankFields(query: string, primary: string, secondary: (string | undefined)[]) {
  const main = fuzzyMatch(query, primary)
  // A scattered label hit must earn about 10 points per character ("rnts" in runs.ts does,
  // "no" in pagination.ts does not).
  let best: { score: number; field: number; indices: number[] } | null =
    main && main.score >= query.length * 10
      ? { score: main.score + 30, field: -1, indices: main.indices }
      : null
  secondary.forEach((value, field) => {
    if (!value) return
    const m = fuzzyMatch(query, value)
    // Secondary text is long and noisy: only contiguous hits count.
    if (!m || !isContiguous(m.indices)) return
    if (!best || m.score * 0.7 > best.score)
      best = { score: m.score * 0.7, field, indices: m.indices }
  })
  return best as { score: number; field: number; indices: number[] } | null
}

interface RankOptions {
  /** Ids (mentions) or names (commands) used recently, most recent first. Shown first while the query is empty. */
  recent?: string[]
  /** Most rows to show. Default 50. */
  limit?: number
  /** Heading for the recent group. Default "Recent". */
  recentLabel?: string
  /** Order of the groups while the query is empty. Default: first appearance. */
  groupOrder?: string[]
}

function groupRanked<T>(
  ranked: (RankedItem<T> & { group: string; key: string })[],
  query: string,
  options: RankOptions,
): RankedGroup<T>[] {
  const { recent = [], limit = 50, recentLabel = "Recent", groupOrder } = options
  const groups = new Map<string, RankedGroup<T>>()
  const add = (key: string, label: string, entry: RankedItem<T>) => {
    let group = groups.get(key)
    if (!group) {
      group = { key, label, items: [] }
      groups.set(key, group)
    }
    group.items.push(entry)
  }

  if (!query) {
    const recentSet = new Set(recent)
    const recents = recent
      .map((id) => ranked.find((r) => r.key === id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
    for (const r of recents) add("__recent", recentLabel, r)
    const rest = ranked.filter((r) => !recentSet.has(r.key))
    const order = groupOrder ?? []
    const sorted = [...rest].sort((a, b) => {
      const ia = order.indexOf(a.group)
      const ib = order.indexOf(b.group)
      return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib)
    })
    for (const r of sorted) add(r.group, r.group, r)
  } else {
    // Groups ordered by their best hit, rows by score.
    const sorted = [...ranked].sort((a, b) => b.score - a.score)
    for (const r of sorted) add(r.group, r.group, r)
  }

  let left = limit
  const out: RankedGroup<T>[] = []
  for (const group of groups.values()) {
    if (left <= 0) break
    const items = group.items.slice(0, left)
    left -= items.length
    out.push({ ...group, items })
  }
  return out
}

/** Filters, ranks and groups mention items for a query. */
function rankMentions(
  items: MentionItem[],
  query: string,
  options: RankOptions = {},
): RankedGroup<MentionItem>[] {
  const ranked: (RankedItem<MentionItem> & { group: string; key: string })[] = []
  for (const item of items) {
    const group = item.group ?? KIND_GROUP[item.kind]
    if (!query) {
      ranked.push({ item, score: 0, labelIndices: [], detailIndices: [], group, key: item.id })
      continue
    }
    const best = rankFields(query, item.label, [item.detail, item.value, ...(item.keywords ?? [])])
    if (!best) continue
    ranked.push({
      item,
      score: best.score - (item.disabled ? 20 : 0),
      labelIndices: best.field === -1 ? best.indices : [],
      detailIndices: best.field === 0 ? best.indices : [],
      group,
      key: item.id,
    })
  }
  return groupRanked(ranked, query, {
    groupOrder: Object.values(KIND_GROUP),
    ...options,
  })
}

/** Filters, ranks and groups slash commands for a query. */
function rankCommands(
  commands: SlashCommand[],
  query: string,
  options: RankOptions = {},
): RankedGroup<SlashCommand>[] {
  const ranked: (RankedItem<SlashCommand> & { group: string; key: string })[] = []
  for (const item of commands) {
    const group = item.category ?? (item.kind === "skill" ? "Skills" : "Commands")
    if (!query) {
      ranked.push({ item, score: 0, labelIndices: [], detailIndices: [], group, key: item.name })
      continue
    }
    const best = rankFields(query, item.name, [item.description, ...(item.keywords ?? [])])
    if (!best) continue
    // Description hits are useful but noisy; only keep strong ones.
    if (best.field !== -1 && best.score < 60) continue
    ranked.push({
      item,
      score: best.score,
      labelIndices: best.field === -1 ? best.indices : [],
      detailIndices: best.field === 0 ? best.indices : [],
      group,
      key: item.name,
    })
  }
  return groupRanked(ranked, query, options)
}

/* -------------------------------------------------------------------------------------------------
 * Caret placement
 * -----------------------------------------------------------------------------------------------*/

interface CaretRect {
  top: number
  bottom: number
  left: number
  right: number
}

/** Returns the caret rect in viewport coordinates, or null when it is not on screen. */
type CaretAnchor = () => CaretRect | null

type MenuSide = "top" | "bottom"

interface MenuPlacement {
  side: MenuSide
  style: React.CSSProperties
}

/**
 * Places a menu next to the caret with fixed positioning. The side is picked once by the caller
 * (pass `lockedSide` to keep it while the list shrinks), the start edge follows the caret and stays
 * inside the viewport.
 */
function placeMenu(
  rect: CaretRect,
  {
    width,
    maxHeight,
    side = "auto",
    lockedSide,
    gap = 6,
    margin = 8,
    dir = "ltr",
  }: {
    width: number
    maxHeight: number
    side?: MenuSide | "auto"
    lockedSide?: MenuSide
    gap?: number
    margin?: number
    dir?: "ltr" | "rtl"
  },
): MenuPlacement {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const below = vh - rect.bottom - gap - margin
  const above = rect.top - gap - margin
  const chosen: MenuSide =
    lockedSide ??
    (side !== "auto"
      ? side === "bottom" && below < 160 && above > below
        ? "top"
        : side === "top" && above < 160 && below > above
          ? "bottom"
          : side
      : below >= Math.min(maxHeight, 240) || below >= above
        ? "bottom"
        : "top")
  const w = Math.min(width, vw - margin * 2)
  const style: React.CSSProperties = {
    position: "fixed",
    width: w,
    maxHeight: Math.max(120, Math.min(maxHeight, chosen === "bottom" ? below : above)),
  }
  // Line the popup up a little before the trigger character, inside the viewport.
  if (dir === "rtl") {
    style.right = Math.min(Math.max(margin, vw - rect.right - 8), vw - w - margin)
  } else {
    style.left = Math.min(Math.max(margin, rect.left - 8), vw - w - margin)
  }
  if (chosen === "bottom") style.top = rect.bottom + gap
  else style.bottom = vh - rect.top + gap
  return { side: chosen, style }
}

/* -------------------------------------------------------------------------------------------------
 * Trigger detection, shared by the rich input and the textarea hook
 * -----------------------------------------------------------------------------------------------*/

type TriggerChar = "@" | "/"

interface TriggerMatch {
  trigger: TriggerChar
  query: string
  /** Offset of the trigger character in the text it was found in. */
  offset: number
}

/** Object replacement character: what chips read as in text before the caret. */
const CHIP_CHAR = String.fromCharCode(0xfffc)

const AT_TRIGGER = new RegExp(`(^|[\\s${CHIP_CHAR}])@([^\\s${CHIP_CHAR}@]{0,80})$`)
const SLASH_TRIGGER = new RegExp(`(^|[\\s${CHIP_CHAR}])/([\\w:.-]{0,60})$`)

/**
 * Finds an open `@` or `/` trigger right before the caret. `@` takes paths (`@src/ser`), `/`
 * takes command names. Both must start a line or follow whitespace or a chip, so `src/server`
 * and email addresses never open a menu.
 */
function findTrigger(
  textBeforeCaret: string,
  triggers: TriggerChar[] = ["@", "/"],
): TriggerMatch | null {
  const tail = textBeforeCaret.slice(-120)
  const at = AT_TRIGGER.exec(tail)
  if (at && triggers.includes("@")) {
    return {
      trigger: "@",
      query: at[2] ?? "",
      offset: textBeforeCaret.length - (at[2]?.length ?? 0) - 1,
    }
  }
  const slash = SLASH_TRIGGER.exec(tail)
  if (slash && triggers.includes("/")) {
    return {
      trigger: "/",
      query: slash[2] ?? "",
      offset: textBeforeCaret.length - (slash[2]?.length ?? 0) - 1,
    }
  }
  return null
}

/* -------------------------------------------------------------------------------------------------
 * Serialized prompt
 * -----------------------------------------------------------------------------------------------*/

interface RichPromptMention {
  id: string
  kind: MentionKind
  label: string
  /** Plain text form, for example the path. */
  value: string
}

interface RichPromptCommand {
  name: string
  /** Text after the command up to the next chip or line end, trimmed. */
  args: string
}

type RichPromptSegment =
  | { type: "text"; text: string }
  | { type: "mention"; mention: RichPromptMention }
  | { type: "command"; name: string }
  | { type: "variable"; name: string }
  | { type: "break" }

/** Minimal JSON shape of the editor document, compatible with TipTap `JSONContent`. */
interface RichPromptJSON {
  type?: string
  attrs?: Record<string, unknown>
  content?: RichPromptJSON[]
  text?: string
  [key: string]: unknown
}

interface RichPromptValue {
  /** Model-ready text: mentions as `@value`, commands as `/name`, unfilled variables as `{{name}}`. */
  text: string
  /** Each mentioned entity once, in order of first appearance. */
  mentions: RichPromptMention[]
  commands: RichPromptCommand[]
  /** Variables still waiting for a value. */
  variables: string[]
  /** Ordered pieces, for rendering the sent message with chips. */
  segments: RichPromptSegment[]
  /** The editor document, for drafts. Pass it back as `defaultValue`. */
  json: RichPromptJSON
}

function mentionText(m: RichPromptMention) {
  return `@${m.value}`
}

/** Builds the serialized value from an editor JSON document. */
function serializePrompt(json: RichPromptJSON): RichPromptValue {
  const segments: RichPromptSegment[] = []
  const mentions: RichPromptMention[] = []
  const seen = new Set<string>()
  const commands: RichPromptCommand[] = []
  const variables: string[] = []
  const lines: string[] = []
  let open: RichPromptCommand | null = null

  const paragraphs = json.content ?? []
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) segments.push({ type: "break" })
    let line = ""
    for (const node of paragraph.content ?? []) {
      const attrs = (node.attrs ?? {}) as Record<string, string>
      if (node.type === "text") {
        const text = node.text ?? ""
        line += text
        if (open) open.args += text
        const last = segments[segments.length - 1]
        if (last?.type === "text") last.text += text
        else segments.push({ type: "text", text })
        continue
      }
      if (open) {
        open.args = open.args.trim()
        open = null
      }
      if (node.type === "mention") {
        const mention: RichPromptMention = {
          id: attrs.id ?? "",
          kind: (attrs.kind as MentionKind) ?? "file",
          label: attrs.label ?? "",
          value: attrs.value || attrs.label || "",
        }
        line += mentionText(mention)
        segments.push({ type: "mention", mention })
        if (!seen.has(mention.id)) {
          seen.add(mention.id)
          mentions.push(mention)
        }
      } else if (node.type === "command") {
        const name = attrs.name ?? ""
        line += `/${name}`
        segments.push({ type: "command", name })
        open = { name, args: "" }
        commands.push(open)
      } else if (node.type === "variable") {
        const name = attrs.name ?? ""
        line += `{{${name}}}`
        segments.push({ type: "variable", name })
        variables.push(name)
      } else if (node.type === "hardBreak") {
        line += "\n"
      }
    }
    if (open) {
      open.args = open.args.trim()
      open = null
    }
    lines.push(line)
  })

  return { text: lines.join("\n").trim(), mentions, commands, variables, segments, json }
}

/**
 * Turns plain text into editor content. `{{name}}` becomes a variable chip, new lines become
 * paragraphs. Use it for `defaultValue` and for templates.
 */
function parsePrompt(text: string): RichPromptJSON {
  return {
    type: "doc",
    content: text.split("\n").map((line) => ({
      type: "paragraph",
      content: parseInline(line),
    })),
  }
}

function parseInline(line: string): RichPromptJSON[] {
  const out: RichPromptJSON[] = []
  const re = /\{\{\s*([^{}]+?)\s*\}\}/g
  let last = 0
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) out.push({ type: "text", text: line.slice(last, m.index) })
    out.push({ type: "variable", attrs: { name: m[1] } })
    last = m.index + m[0].length
  }
  if (last < line.length) out.push({ type: "text", text: line.slice(last) })
  return out
}

export type {
  CaretAnchor,
  CaretRect,
  FuzzyMatch,
  MentionItem,
  MentionKind,
  MenuPlacement,
  MenuSide,
  RankedGroup,
  RankedItem,
  RankOptions,
  RichPromptCommand,
  RichPromptJSON,
  RichPromptMention,
  RichPromptSegment,
  RichPromptValue,
  SlashCommand,
  TriggerChar,
  TriggerMatch,
}
export {
  CHIP_CHAR,
  findTrigger,
  fuzzyMatch,
  highlightSegments,
  KIND_GROUP,
  KIND_NAME,
  parseInline,
  parsePrompt,
  placeMenu,
  rankCommands,
  rankMentions,
  serializePrompt,
}
