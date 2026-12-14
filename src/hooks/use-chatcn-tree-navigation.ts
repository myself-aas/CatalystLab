"use client"

import * as React from "react"

/**
 * Keyboard model for a WAI-ARIA tree, separate from how the tree looks.
 *
 * Works on a flat list of the visible rows (what `flattenChatcnTree` returns), so the same logic
 * drives a plain list and a virtualized one. Covers the APG tree pattern: roving tabindex,
 * Up and Down, Right to open or step in, Left to close or step out, Home and End, `*` to open
 * every sibling, Enter and Space, and typeahead on the row labels.
 */

/** One visible row of a flattened tree. */
export interface ChatcnTreeRow<T = unknown> {
  id: string
  parentId: string | null
  /** 1-based, as `aria-level` wants it. */
  level: number
  /** 1-based position among siblings, for `aria-posinset`. */
  posinset: number
  /** Number of siblings, for `aria-setsize`. */
  setsize: number
  /** Has children (a folder). */
  isGroup: boolean
  expanded: boolean
  /** Text typeahead matches against. */
  label: string
  /** Ids of every ancestor, root first. Used for indentation guides. */
  ancestors: string[]
  disabled?: boolean
  node: T
}

/** Flattens a nested tree into the rows that are visible with the current expansion. */
export function flattenChatcnTree<T>(
  nodes: readonly T[],
  options: {
    getId: (node: T, parentId: string | null) => string
    getChildren: (node: T) => readonly T[] | undefined
    getLabel: (node: T) => string
    isExpanded: (id: string) => boolean
    isDisabled?: (node: T) => boolean
  },
): ChatcnTreeRow<T>[] {
  const rows: ChatcnTreeRow<T>[] = []
  const walk = (list: readonly T[], parentId: string | null, ancestors: string[]) => {
    list.forEach((node, index) => {
      const id = options.getId(node, parentId)
      const children = options.getChildren(node)
      const isGroup = children !== undefined
      const expanded = isGroup && options.isExpanded(id)
      rows.push({
        id,
        parentId,
        level: ancestors.length + 1,
        posinset: index + 1,
        setsize: list.length,
        isGroup,
        expanded,
        label: options.getLabel(node),
        ancestors,
        disabled: options.isDisabled?.(node),
        node,
      })
      if (expanded && children) walk(children, id, [...ancestors, id])
    })
  }
  walk(nodes, null, [])
  return rows
}

export interface UseChatcnTreeNavigationOptions<T> {
  rows: readonly ChatcnTreeRow<T>[]
  /** The row that holds the roving tab stop. */
  focusedId: string | null
  /** Move the tab stop and DOM focus to a row. */
  onFocusChange: (id: string) => void
  /** Open or close a group. */
  onExpandedChange: (id: string, expanded: boolean) => void
  /** Space, or Enter on a leaf. */
  onSelect?: (id: string) => void
  /** Enter on a leaf. */
  onActivate?: (id: string) => void
}

const TYPEAHEAD_RESET_MS = 500

/** Returns a keydown handler for the tree container and the tab index for each row. */
export function useChatcnTreeNavigation<T>({
  rows,
  focusedId,
  onFocusChange,
  onExpandedChange,
  onSelect,
  onActivate,
}: UseChatcnTreeNavigationOptions<T>) {
  const typeahead = React.useRef({ text: "", at: 0 })

  // The tab stop falls back to the first row when the focused one is gone.
  const tabStop = rows.some((row) => row.id === focusedId) ? focusedId : (rows[0]?.id ?? null)

  const getTabIndex = React.useCallback((id: string) => (id === tabStop ? 0 : -1), [tabStop])

  const onKeyDown = React.useCallback(
    (event: React.KeyboardEvent) => {
      if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
      const index = rows.findIndex((row) => row.id === tabStop)
      const row = rows[index]
      if (!row) return

      const move = (to: number) => {
        const next = rows[Math.max(0, Math.min(rows.length - 1, to))]
        if (next) onFocusChange(next.id)
      }

      switch (event.key) {
        case "ArrowDown":
          move(index + 1)
          break
        case "ArrowUp":
          move(index - 1)
          break
        case "Home":
          move(0)
          break
        case "End":
          move(rows.length - 1)
          break
        case "ArrowRight":
          if (!row.isGroup) return
          if (!row.expanded) onExpandedChange(row.id, true)
          else if (rows[index + 1]?.parentId === row.id) move(index + 1)
          break
        case "ArrowLeft":
          if (row.isGroup && row.expanded) onExpandedChange(row.id, false)
          else if (row.parentId) onFocusChange(row.parentId)
          break
        case "Enter":
          if (row.disabled) break
          if (row.isGroup) onExpandedChange(row.id, !row.expanded)
          else {
            onSelect?.(row.id)
            onActivate?.(row.id)
          }
          break
        case " ":
          if (row.disabled) break
          onSelect?.(row.id)
          break
        case "*":
          for (const sibling of rows) {
            if (sibling.parentId === row.parentId && sibling.isGroup && !sibling.expanded) {
              onExpandedChange(sibling.id, true)
            }
          }
          break
        default: {
          // Typeahead: printable characters build a prefix for half a second.
          if (event.key.length !== 1 || event.key === " ") return
          const now = Date.now()
          const t = typeahead.current
          t.text = now - t.at > TYPEAHEAD_RESET_MS ? event.key : t.text + event.key
          t.at = now
          const query = t.text.toLowerCase()
          // A repeated single letter cycles through matches, like a file manager.
          const repeat = query.length > 1 && query.split("").every((c) => c === query[0])
          const needle = repeat ? (query[0] ?? "") : query
          const start = repeat || query.length === 1 ? index + 1 : index
          for (let i = 0; i < rows.length; i++) {
            const candidate = rows[(start + i) % rows.length]
            if (candidate?.label.toLowerCase().startsWith(needle)) {
              onFocusChange(candidate.id)
              break
            }
          }
        }
      }
      event.preventDefault()
    },
    [rows, tabStop, onFocusChange, onExpandedChange, onSelect, onActivate],
  )

  return { onKeyDown, getTabIndex, tabStop }
}
