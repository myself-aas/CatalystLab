"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import {
  SelectionToolbar,
  type SelectionToolbarAction,
} from "@/components/ui/chatcn/selection-toolbar"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import type { ChatcnCanvasSelection } from "@/hooks/use-chatcn-canvas-selection"
import type {
  CanvasBlock,
  CanvasSuggestion,
  CanvasVersion,
} from "@/hooks/use-chatcn-canvas-suggestions"
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, HistoryIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** A selection inside the canvas, mapped back to blocks and offsets. */
interface CanvasSelectionInfo {
  text: string
  /** Blocks the selection touches, in order. */
  blockIds: string[]
  start: { blockId: string; offset: number }
  end: { blockId: string; offset: number }
  range: Range
}

interface CanvasProps extends Omit<React.ComponentProps<"div">, "title" | "onChange"> {
  /** Document name in the header. */
  title?: React.ReactNode
  blocks: CanvasBlock[]
  /** Called with the parsed blocks after every edit. Omit it for a read-only canvas. */
  onBlocksChange?: (blocks: CanvasBlock[]) => void
  suggestions?: CanvasSuggestion[]
  onAccept?: (id: string) => void
  onReject?: (id: string) => void
  onAcceptAll?: () => void
  onRejectAll?: () => void
  /** Shows Stop while suggestions stream. */
  onStop?: () => void
  /** Status while suggestions stream. Defaults to "Suggesting edits". */
  writingLabel?: string
  versions?: CanvasVersion[]
  currentVersionId?: string
  onRestoreVersion?: (id: string) => void
  /** Ask about a selection. Turns on the Ask field in the selection toolbar. */
  onAsk?: (question: string, selection: CanvasSelectionInfo) => void
  /** Rewrite, Explain and Copy from the selection toolbar. */
  onSelectionAction?: (action: string, selection: CanvasSelectionInfo) => void
  selectionActions?: SelectionToolbarAction[]
  readOnly?: boolean
  placeholder?: string
  /** A line above the document, for example what the agent is doing. */
  notice?: React.ReactNode
  /** Extra header actions. */
  actions?: React.ReactNode
  /** Words per minute for the reading time. Defaults to 230. */
  wordsPerMinute?: number
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const BLOCK_TAG = { title: "h1", heading: "h2", paragraph: "p" } as const

const blockClass = cn(
  "[&>h1]:chatcn-text-32 [&>h1]:text-chatcn-fg [&>h1]:mb-6 [&>h1]:font-semibold [&>h1]:text-balance",
  "[&>h2]:chatcn-text-20 [&>h2]:text-chatcn-fg [&>h2]:mt-9 [&>h2]:mb-3 [&>h2]:font-semibold [&>h2]:text-balance",
  "[&>p]:chatcn-text-16 [&>p]:text-chatcn-fg [&>p]:mb-4 [&>p]:leading-[1.625rem] [&>p]:text-pretty",
  "[&>*:first-child]:mt-0",
)

let blockSeq = 0
const newBlockId = () => `b-${Date.now().toString(36)}-${(++blockSeq).toString(36)}`

/** Reads blocks back out of the editable DOM, repairing ids the browser cloned on Enter. */
function parseBlocks(root: HTMLElement): CanvasBlock[] {
  const out: CanvasBlock[] = []
  const seen = new Set<string>()
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ""
      if (text.trim()) out.push({ id: newBlockId(), type: "paragraph", text })
      continue
    }
    if (!(node instanceof HTMLElement)) continue
    const tag = node.tagName
    const type = tag === "H1" ? "title" : tag === "H2" || tag === "H3" ? "heading" : "paragraph"
    let id = node.dataset.blockId
    if (!id || seen.has(id)) {
      id = newBlockId()
      node.dataset.blockId = id
    }
    seen.add(id)
    out.push({ id, type, text: (node.textContent ?? "").replace(/ /g, " ") })
  }
  return out
}

function countWords(blocks: CanvasBlock[]) {
  let n = 0
  for (const b of blocks) n += b.text.split(/\s+/).filter(Boolean).length
  return n
}

/** Offset of a DOM boundary inside a block element, in characters of its text. */
function offsetIn(block: HTMLElement, node: Node, offset: number) {
  const r = document.createRange()
  r.selectNodeContents(block)
  r.setEnd(node, offset)
  return r.toString().length
}

function selectionInfo(root: HTMLElement, sel: ChatcnCanvasSelection): CanvasSelectionInfo | null {
  const { range } = sel
  const blockOf = (n: Node) =>
    (n instanceof HTMLElement ? n : n.parentElement)?.closest<HTMLElement>("[data-block-id]") ??
    null
  const startEl = blockOf(range.startContainer)
  const endEl = blockOf(range.endContainer)
  if (!startEl || !endEl || !root.contains(startEl)) return null
  const all = Array.from(root.querySelectorAll<HTMLElement>("[data-block-id]"))
  const a = all.indexOf(startEl)
  const b = all.indexOf(endEl)
  return {
    text: sel.text,
    blockIds: all.slice(a, b + 1).map((el) => el.dataset.blockId as string),
    start: {
      blockId: startEl.dataset.blockId as string,
      offset: offsetIn(startEl, range.startContainer, range.startOffset),
    },
    end: {
      blockId: endEl.dataset.blockId as string,
      offset: offsetIn(endEl, range.endContainer, range.endOffset),
    },
    range,
  }
}

function relativeTime(at: number, now: number) {
  const s = Math.round((now - at) / 1000)
  if (s < 45) return "Just now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(at)
}

/** Space between the text column and the margin actions. */
const MARGIN_GAP = 8
/** End margin the actions need (gap, leader, two buttons, a little air) before they dock. */
const MARGIN_ROOM = 104

/** What a suggestion does, for when it carries no reason. */
const editLabel = (s: CanvasSuggestion) =>
  s.reason ?? (s.to <= s.from ? "Insert text" : s.insert ? "Replace text" : "Delete text")

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

/* -------------------------------------------------------------------------------------------------
 * Review rendering
 * -----------------------------------------------------------------------------------------------*/

interface Recent {
  blockId: string
  from: number
  to: number
  fading: boolean
}

function ReviewBlock({
  block,
  suggestions,
  activeId,
  recent,
  onActivate,
  onKeyDown,
}: {
  block: CanvasBlock
  suggestions: CanvasSuggestion[]
  activeId?: string
  recent?: Recent
  onActivate: (id: string, pointer: boolean) => void
  onKeyDown: (event: React.KeyboardEvent, id: string) => void
}) {
  const Tag = BLOCK_TAG[block.type]
  const list = suggestions.filter((s) => s.blockId === block.id).sort((a, b) => a.from - b.from)
  const parts: React.ReactNode[] = []
  let at = 0
  const plain = (from: number, to: number) => {
    if (to <= from) return
    const text = block.text.slice(from, to)
    // The span an accepted edit just produced holds a fill for a moment, then fades.
    if (recent && recent.blockId === block.id && recent.from < to && recent.to > from) {
      const a = Math.max(from, recent.from)
      const b = Math.min(to, recent.to)
      parts.push(block.text.slice(from, a))
      parts.push(
        <span
          key={`recent-${a}`}
          className={cn(
            "rounded-chatcn-xs ease-chatcn-out-soft box-decoration-clone transition-[background-color] duration-300",
            recent.fading ? "bg-transparent" : "bg-chatcn-fill-active",
          )}
        >
          {block.text.slice(a, b)}
        </span>,
      )
      parts.push(block.text.slice(b, to))
      return
    }
    parts.push(text)
  }
  for (const s of list) {
    if (s.from < at) continue
    plain(at, s.from)
    const removed = block.text.slice(s.from, s.to)
    const active = s.id === activeId
    const streaming = s.status === "streaming"
    parts.push(
      // biome-ignore lint/a11y/useSemanticElements: an inline span inside prose; fieldset is a block
      <span
        key={s.id}
        data-suggestion-id={s.id}
        data-active={active || undefined}
        data-streaming={streaming || undefined}
        role="group"
        aria-roledescription="suggested edit"
        aria-label={
          removed && s.insert
            ? `Replace "${removed}" with "${s.insert}"`
            : removed
              ? `Delete "${removed}"`
              : `Insert "${s.insert}"`
        }
        aria-keyshortcuts={streaming ? undefined : "Enter Delete"}
        tabIndex={streaming ? -1 : active ? 0 : -1}
        onPointerEnter={() => !streaming && onActivate(s.id, true)}
        onFocus={() => !streaming && onActivate(s.id, false)}
        onKeyDown={(event) => onKeyDown(event, s.id)}
        className={cn(
          "chatcn-focus rounded-chatcn-xs box-decoration-clone outline-none",
          "ease-chatcn-standard transition-[background-color] duration-150",
          active && !streaming ? "bg-chatcn-fill-active" : "hover:bg-chatcn-fill-hover",
          "focus-visible:outline-2 focus-visible:outline-offset-1",
        )}
      >
        {removed ? (
          <del className="text-chatcn-fg-muted decoration-chatcn-fg-muted/70 decoration-1">
            {removed}
          </del>
        ) : null}
        {s.insert ? (
          <ins
            className={cn(
              "text-chatcn-fg decoration-chatcn-fg underline decoration-[1.5px] underline-offset-[0.2em]",
              removed && "ms-1",
            )}
          >
            {s.insert}
          </ins>
        ) : null}
        {streaming ? <StreamingCaret activity={s.insert} /> : null}
      </span>,
    )
    at = s.to
  }
  plain(at, block.text.length)
  return (
    <Tag data-block-id={block.id}>
      {parts.length > 0 && block.text.length + list.length > 0 ? parts : <br />}
    </Tag>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Canvas
 * -----------------------------------------------------------------------------------------------*/

/**
 * A document canvas for writing with an agent. Plain contentEditable blocks (title, headings,
 * paragraphs) with no editor dependency. Select text to Ask, Rewrite or Explain. Suggested edits
 * stream in place, insertions underlined and deletions dimmed and struck, each with Accept and
 * Reject, plus Accept all. Every reviewed batch lands in the version history.
 */
function Canvas({
  title,
  blocks,
  onBlocksChange,
  suggestions = [],
  onAccept,
  onReject,
  onAcceptAll,
  onRejectAll,
  onStop,
  writingLabel = "Suggesting edits",
  versions,
  currentVersionId,
  onRestoreVersion,
  onAsk,
  onSelectionAction,
  selectionActions,
  readOnly = false,
  placeholder = "Start writing…",
  notice,
  actions,
  wordsPerMinute = 230,
  className,
  ...props
}: CanvasProps) {
  const editorRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const scrollRef = React.useRef<HTMLElement>(null)
  const barRef = React.useRef<HTMLDivElement>(null)

  // External block changes (accepting an edit, restoring a version) remount the editable DOM.
  // The user's own typing never does, so the caret and native undo stay intact.
  // `rendered.blocks` stays frozen between revisions: React must never write text into the
  // editable DOM while the user is typing in it.
  const emitted = React.useRef<CanvasBlock[] | null>(null)
  const rendered = React.useRef({ blocks, key: 0, last: blocks })
  if (blocks !== rendered.current.last) {
    if (blocks === emitted.current) rendered.current.last = blocks
    else rendered.current = { blocks, key: rendered.current.key + 1, last: blocks }
  }
  const revision = rendered.current.key

  const [recent, setRecent] = React.useState<Recent>()
  const reviewing = suggestions.length > 0 || recent !== undefined
  // The editable DOM is unmounted while reviewing; it remounts from the latest text.
  if (reviewing) rendered.current.blocks = blocks
  const streaming = suggestions.some((s) => s.status === "streaming")
  const ready = suggestions.filter((s) => s.status !== "streaming")
  const ordered = React.useMemo(() => {
    const index = new Map(blocks.map((b, i) => [b.id, i]))
    return [...suggestions].sort(
      (a, b) => (index.get(a.blockId) ?? 0) - (index.get(b.blockId) ?? 0) || a.from - b.from,
    )
  }, [suggestions, blocks])
  const readyOrdered = ordered.filter((s) => s.status !== "streaming")
  const [activeIdState, setActiveId] = React.useState<string>()
  const activeId = readyOrdered.some((s) => s.id === activeIdState)
    ? activeIdState
    : readyOrdered[0]?.id
  const activeIndex = readyOrdered.findIndex((s) => s.id === activeId)
  const focusAfter = React.useRef(false)
  // Where Accept and Reject live: in the end margin beside the edit's line when the page has
  // room for them, otherwise docked as a row under the review header. Never over the text.
  const [room, setRoom] = React.useState(0)
  const margin = room >= MARGIN_ROOM
  const [barPos, setBarPos] = React.useState<{ x: number; y: number; glide: boolean }>()
  // Set when a pointer moves the active edit, so the margin actions glide to the new line.
  // Keyboard moves jump: nothing animates on a keystroke.
  const glideNext = React.useRef(false)
  const lastPlaced = React.useRef<string | undefined>(undefined)

  // The accepted span keeps a fill for 600 ms, then fades over 300 ms.
  React.useEffect(() => {
    if (!recent) return
    if (!recent.fading) {
      const id = window.setTimeout(() => setRecent((r) => (r ? { ...r, fading: true } : r)), 600)
      return () => window.clearTimeout(id)
    }
    const id = window.setTimeout(() => setRecent(undefined), 320)
    return () => window.clearTimeout(id)
  }, [recent])

  // Does the end margin (beside the text column, inside the scroll area) fit the actions?
  React.useLayoutEffect(() => {
    const section = scrollRef.current
    const content = contentRef.current
    if (!reviewing || !section || !content) return
    const measure = () => {
      const cs = getComputedStyle(content)
      const room =
        cs.direction === "rtl"
          ? content.offsetLeft + Number.parseFloat(cs.paddingLeft)
          : section.clientWidth -
            (content.offsetLeft + content.clientWidth - Number.parseFloat(cs.paddingRight))
      setRoom(Math.floor(room))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(section)
    return () => ro.disconnect()
  }, [reviewing])

  // Line the margin actions up with the first line of the active edit, just past the column.
  React.useLayoutEffect(() => {
    const content = contentRef.current
    const el = activeId
      ? content?.querySelector<HTMLElement>(`[data-suggestion-id="${activeId}"]`)
      : null
    const bar = barRef.current
    const moved = lastPlaced.current !== activeId
    const glide = moved ? glideNext.current && !reducedMotion() : undefined
    if (moved) glideNext.current = false
    if (!margin || !content || !el || !bar) {
      lastPlaced.current = undefined
      return setBarPos(undefined)
    }
    lastPlaced.current = activeId
    const measure = () => {
      const c = content.getBoundingClientRect()
      const cs = getComputedStyle(content)
      const first = el.getClientRects()[0] ?? el.getBoundingClientRect()
      const row = bar.firstElementChild as HTMLElement | null
      const y = Math.round(first.top - c.top + first.height / 2 - (row?.offsetHeight ?? 28) / 2)
      const x =
        cs.direction === "rtl"
          ? Number.parseFloat(cs.paddingLeft) - MARGIN_GAP - bar.offsetWidth
          : content.clientWidth - Number.parseFloat(cs.paddingRight) + MARGIN_GAP
      setBarPos((prev) => ({ x, y, glide: prev ? (glide ?? prev.glide) : false }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(content)
    return () => ro.disconnect()
  }, [activeId, suggestions, revision, margin])

  // After a keyboard accept or reject, focus follows to the next edit. Nothing animates.
  React.useEffect(() => {
    if (!focusAfter.current || !activeId) return
    focusAfter.current = false
    contentRef.current
      ?.querySelector<HTMLElement>(`[data-suggestion-id="${activeId}"]`)
      ?.focus({ preventScroll: true })
  }, [activeId])

  const resolve = (id: string, accept: boolean, keyboard: boolean) => {
    const s = suggestions.find((x) => x.id === id)
    if (!s) return
    const next = readyOrdered[activeIndex + 1] ?? readyOrdered[activeIndex - 1]
    if (next) setActiveId(next.id)
    glideNext.current = !keyboard
    focusAfter.current = keyboard
    // The last edit is gone: keep keyboard focus in the document instead of dropping it.
    if (!next && keyboard)
      window.setTimeout(() => scrollRef.current?.focus({ preventScroll: true }))
    if (accept) {
      if (!keyboard && !reducedMotion() && s.insert) {
        setRecent({ blockId: s.blockId, from: s.from, to: s.from + s.insert.length, fading: false })
      }
      onAccept?.(id)
    } else onReject?.(id)
  }

  const go = (step: number, keyboard = false) => {
    const next = readyOrdered[(activeIndex + step + readyOrdered.length) % readyOrdered.length]
    if (!next) return
    glideNext.current = !keyboard
    setActiveId(next.id)
    const el = contentRef.current?.querySelector<HTMLElement>(`[data-suggestion-id="${next.id}"]`)
    el?.scrollIntoView({
      block: "nearest",
      behavior: keyboard || reducedMotion() ? "auto" : "smooth",
    })
    if (keyboard) el?.focus({ preventScroll: true })
  }

  const onSuggestionKey = (event: React.KeyboardEvent, id: string) => {
    const s = suggestions.find((x) => x.id === id)
    if (!s || s.status === "streaming") return
    if (event.key === "Enter") {
      event.preventDefault()
      resolve(id, true, true)
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault()
      resolve(id, false, true)
    } else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault()
      go(1, true)
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault()
      go(-1, true)
    }
  }

  /* ---------------------------------------------------------------------------------------------
   * Editing
   * -------------------------------------------------------------------------------------------*/

  const emit = () => {
    const root = editorRef.current
    if (!root || !onBlocksChange) return
    const next = parseBlocks(root)
    emitted.current = next
    onBlocksChange(next)
  }

  const editable = !readOnly && !!onBlocksChange && !reviewing

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    // Enter at the end of a title or heading starts a paragraph instead of another heading.
    const sel = document.getSelection()
    if (!sel?.isCollapsed || !sel.anchorNode) return
    const block = (
      sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode.parentElement
    )?.closest<HTMLElement>("[data-block-id]")
    if (!block || block.tagName === "P") return
    if (offsetIn(block, sel.anchorNode, sel.anchorOffset) < (block.textContent ?? "").length) return
    event.preventDefault()
    const p = document.createElement("p")
    p.dataset.blockId = newBlockId()
    p.appendChild(document.createElement("br"))
    block.after(p)
    const r = document.createRange()
    r.setStart(p, 0)
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
    emit()
  }

  const onPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    // Plain text only: single line breaks become spaces, blank lines become paragraphs.
    event.preventDefault()
    const text = event.clipboardData.getData("text/plain").replace(/\r/g, "")
    text.split(/\n{2,}/).forEach((chunk, i) => {
      if (i > 0) document.execCommand("insertParagraph")
      document.execCommand("insertText", false, chunk.replace(/\n/g, " "))
    })
  }

  const onBeforeInput = (event: React.FormEvent<HTMLDivElement>) => {
    const type = (event.nativeEvent as InputEvent).inputType ?? ""
    // No bold, italic or other rich formatting: blocks hold plain text.
    if (type.startsWith("format") || type === "insertFromDrop") event.preventDefault()
  }

  const toInfo = (sel: ChatcnCanvasSelection) =>
    editorRef.current ? selectionInfo(editorRef.current, sel) : null

  const words = countWords(blocks)
  const minutes = Math.max(1, Math.round(words / wordsPerMinute))
  const empty = blocks.every((b) => !b.text.trim())
  const plainText = () => blocks.map((b) => b.text).join("\n\n")
  const current = versions?.find((v) => v.id === currentVersionId)
  // The clock is read when the menu opens and after mount, never during render (Next.js prerender).
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => setNow(Date.now()), [])

  const activeEdit = activeId ? suggestions.find((x) => x.id === activeId) : undefined
  // Docked, the row follows the edit in focus, or the one still streaming before any is ready.
  const focusEdit = activeEdit ?? ordered.find((s) => s.status === "streaming")
  const stepper =
    readyOrdered.length > 1 ? (
      // Docked at the row start, the chevron glyph lines up with the count above it.
      <span className={cn("flex shrink-0 items-center", !margin && "-ms-1")}>
        <Button size="icon-xs" aria-label="Previous edit" onClick={(e) => go(-1, e.detail === 0)}>
          <ChevronUpIcon />
        </Button>
        <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-10 text-center tabular-nums">
          {activeIndex + 1} of {readyOrdered.length}
        </span>
        <Button size="icon-xs" aria-label="Next edit" onClick={(e) => go(1, e.detail === 0)}>
          <ChevronDownIcon />
        </Button>
      </span>
    ) : null

  return (
    <div
      data-slot="canvas"
      data-canvas-mode={reviewing ? "review" : "edit"}
      className={cn(
        "bg-chatcn-card text-chatcn-fg rounded-chatcn-xl shadow-chatcn-sm @container flex min-h-0 min-w-0 flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <header className="border-chatcn-border flex h-12 shrink-0 items-center gap-2 border-b ps-4 pe-2">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          {title ? (
            <h2 className="chatcn-text-14 text-chatcn-fg truncate font-medium">{title}</h2>
          ) : null}
          {current ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 truncate @max-sm:hidden">
              {current.label}
            </span>
          ) : null}
        </div>
        {versions && versions.length > 0 ? (
          <Menu onOpenChange={(open) => open && setNow(Date.now())}>
            <MenuTrigger render={<Button size="sm" className="pointer-coarse:h-11" />}>
              <HistoryIcon />
              History
            </MenuTrigger>
            <MenuContent align="end" className="min-w-64">
              <MenuLabel>Versions</MenuLabel>
              <MenuRadioGroup
                value={currentVersionId}
                onValueChange={(value) => onRestoreVersion?.(value as string)}
              >
                {[...versions].reverse().map((v, i) => (
                  <MenuRadioItem key={v.id} value={v.id} disabled={!onRestoreVersion}>
                    <span className="min-w-0 flex-1 truncate">{v.label}</span>
                    <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
                      {i === 0 ? "Latest" : relativeTime(v.createdAt, now ?? v.createdAt)}
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        ) : null}
        <CopyButton value={plainText} label="Copy document" className="pointer-coarse:size-11" />
        {actions}
      </header>

      {suggestions.length > 0 ? (
        <div data-slot="canvas-review" className="border-chatcn-border shrink-0 border-b">
          <div className="flex h-11 items-center gap-2 ps-4 pe-3">
            <div className="flex min-w-0 flex-1 items-center gap-2" aria-live="polite">
              {streaming ? (
                <ShimmerText className="chatcn-text-13">{writingLabel}</ShimmerText>
              ) : (
                <span className="chatcn-text-13 text-chatcn-fg min-w-0 truncate font-medium tabular-nums">
                  {ready.length} suggested {ready.length === 1 ? "edit" : "edits"}
                </span>
              )}
              {margin ? stepper : null}
            </div>
            {streaming && onStop ? (
              <Button size="sm" onClick={onStop}>
                Stop
              </Button>
            ) : null}
            {ready.length > 0 ? (
              <>
                <Button size="sm" onClick={onRejectAll} disabled={!onRejectAll}>
                  Reject all
                </Button>
                {/* Docked, the edit's own Accept below is the one solid button. */}
                <Button
                  size="sm"
                  variant={margin ? "solid" : "subtle"}
                  onClick={onAcceptAll}
                  disabled={!onAcceptAll}
                >
                  Accept all
                </Button>
              </>
            ) : null}
          </div>
          {/* Docked actions for the edit in focus: no margin to sit in, so they stay out of the
              text and in reach, under the batch actions. Shown while the first edit still
              streams too, so the document never shifts when it lands. */}
          {!margin && focusEdit ? (
            <div
              data-slot="canvas-suggestion-actions"
              data-placement="header"
              className="flex h-10 items-center gap-2 ps-4 pe-3 pb-1 pointer-coarse:h-13"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {stepper}
                <span
                  title={editLabel(focusEdit)}
                  className="chatcn-text-13 text-chatcn-fg-muted min-w-0 truncate"
                >
                  {editLabel(focusEdit)}
                </span>
              </div>
              <Button
                size="icon-sm"
                aria-label="Reject"
                onClick={(e) => activeId && resolve(activeId, false, e.detail === 0)}
                disabled={!onReject || !activeId}
                className="pointer-coarse:size-11"
              >
                <XIcon />
              </Button>
              <Button
                size="sm"
                variant="solid"
                onClick={(e) => activeId && resolve(activeId, true, e.detail === 0)}
                disabled={!onAccept || !activeId}
                className="pointer-coarse:h-11"
              >
                <CheckIcon />
                Accept
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <section
        ref={scrollRef}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll areas must be reachable by keyboard
        tabIndex={0}
        aria-label={typeof title === "string" ? `${title}, document` : "Document"}
        className="chatcn-focus chatcn-scroll relative min-h-0 flex-1 overflow-y-auto outline-none focus-visible:-outline-offset-2"
      >
        {notice ? (
          <div className="mx-auto w-full max-w-[68ch] px-6 pt-6 sm:px-10">{notice}</div>
        ) : null}
        <div
          ref={contentRef}
          className={cn(
            "relative mx-auto w-full max-w-[68ch] px-6 pb-10 sm:px-10",
            // The notice line already gives the document its top margin.
            notice ? "pt-8" : "pt-10",
          )}
        >
          {reviewing ? (
            <div className={cn(blockClass, "outline-none")}>
              {blocks.map((block) => (
                <ReviewBlock
                  key={block.id}
                  block={block}
                  suggestions={suggestions}
                  activeId={activeId}
                  recent={recent}
                  onActivate={(id, pointer) => {
                    if (id !== activeId) glideNext.current = pointer
                    setActiveId(id)
                  }}
                  onKeyDown={onSuggestionKey}
                />
              ))}
            </div>
          ) : (
            <div className="relative">
              {empty ? (
                <p
                  aria-hidden="true"
                  className="chatcn-text-16 text-chatcn-fg-subtle pointer-events-none absolute inset-x-0 top-0 leading-[1.625rem]"
                >
                  {placeholder}
                </p>
              ) : null}
              {/* biome-ignore lint/a11y/useSemanticElements: a contentEditable block editor, not a textarea */}
              <div
                key={revision}
                ref={editorRef}
                role="textbox"
                tabIndex={0}
                aria-multiline="true"
                aria-label={typeof title === "string" ? title : "Document"}
                aria-readonly={!editable || undefined}
                contentEditable={editable}
                suppressContentEditableWarning
                spellCheck
                onInput={emit}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onBeforeInput={onBeforeInput}
                onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
                className={cn(blockClass, "caret-chatcn-fg min-h-40 outline-none")}
              >
                {rendered.current.blocks.map((block) => {
                  const Tag = BLOCK_TAG[block.type]
                  return (
                    <Tag key={block.id} data-block-id={block.id}>
                      {block.text || <br />}
                    </Tag>
                  )
                })}
              </div>
            </div>
          )}

          {/* Accept and Reject in the end margin, on the edit's first line, with a short
              leader back to the column. Placed right after the content so Tab from the edit
              reaches them next. */}
          {reviewing && margin && activeId ? (
            <div
              ref={barRef}
              data-slot="canvas-suggestion-actions"
              data-placement="margin"
              // Physical left on purpose: x is measured from the left edge in both directions.
              style={{
                left: 0,
                top: 0,
                transform: `translate(${barPos?.x ?? 0}px, ${barPos?.y ?? 0}px)`,
              }}
              className={cn(
                "absolute z-10 flex w-max flex-col gap-1",
                "ease-chatcn-out transition-opacity duration-150",
                barPos?.glide &&
                  "ease-chatcn-in-out transition-[transform,opacity] duration-200 motion-reduce:transition-opacity",
                barPos ? "opacity-100" : "invisible opacity-0",
              )}
            >
              <div className="flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="bg-chatcn-border-strong me-0.5 h-px w-4 shrink-0 forced-colors:bg-[CanvasText]"
                />
                <Button
                  size="icon-sm"
                  aria-label="Reject"
                  title="Reject (Delete)"
                  onClick={(e) => resolve(activeId, false, e.detail === 0)}
                  disabled={!onReject}
                  className="pointer-coarse:size-11"
                >
                  <XIcon />
                </Button>
                <Button
                  size="icon-sm"
                  variant="solid"
                  aria-label="Accept"
                  title="Accept (Enter)"
                  onClick={(e) => resolve(activeId, true, e.detail === 0)}
                  disabled={!onAccept}
                  className="pointer-coarse:size-11"
                >
                  <CheckIcon />
                </Button>
              </div>
              {activeEdit?.reason ? (
                <span
                  title={activeEdit.reason}
                  // Up to the edge of the page, less a little air: the leader indent plus 12 px.
                  style={{ maxWidth: room - MARGIN_GAP - 12 }}
                  className="chatcn-text-12 text-chatcn-fg-subtle line-clamp-2 ps-5.5 text-pretty"
                >
                  {activeEdit.reason}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      <footer className="border-chatcn-border chatcn-text-12 text-chatcn-fg-subtle flex h-9 shrink-0 items-center gap-1.5 border-t px-4 tabular-nums">
        <span>
          {words.toLocaleString("en-US")} {words === 1 ? "word" : "words"}
        </span>
        <span aria-hidden="true">·</span>
        <span>{minutes} min read</span>
        {suggestions.length > 0 && !streaming ? (
          <span className="ms-auto hidden items-center gap-1.5 sm:flex">
            <Kbd>Enter</Kbd> accept <Kbd>Delete</Kbd> reject <Kbd>↓</Kbd> next
          </span>
        ) : null}
      </footer>

      {editable ? (
        <SelectionToolbar
          target={editorRef}
          actions={selectionActions}
          onAsk={
            onAsk
              ? (q, sel) => {
                  const info = toInfo(sel)
                  if (info) onAsk(q, info)
                }
              : undefined
          }
          onAction={(action, sel) => {
            const info = toInfo(sel)
            if (info) onSelectionAction?.(action, info)
          }}
        />
      ) : null}
    </div>
  )
}

export type { CanvasBlock, CanvasProps, CanvasSelectionInfo, CanvasSuggestion, CanvasVersion }
export { Canvas }
