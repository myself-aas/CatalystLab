"use client"

import * as React from "react"

/* -------------------------------------------------------------------------------------------------
 * Matching
 *
 * Two matchers share one result shape, a score and the ranges to emphasize:
 * - `fuzzyMatch` for short labels (command palette, thread titles): the query letters in order,
 *   rewarded for word starts and runs, so "nwc" finds "New chat" and "rspg" finds "Runs page".
 * - `findTerms` for full text (chat search): every word of the query as a substring, so the
 *   snippet shows exactly what matched.
 * -----------------------------------------------------------------------------------------------*/

/** Half-open `[start, end)` character ranges into the searched text. */
type MatchRange = readonly [start: number, end: number]

interface FuzzyResult {
  /** Higher is better. Comparable between items for the same query only. */
  score: number
  ranges: MatchRange[]
}

const WORD_BREAK = /[\s\-_/.:,()[\]]/

/** Lowercase and strip accents so "resume" finds "Résumé", only when lengths (and ranges) hold. */
function fold(text: string) {
  const lower = text.toLowerCase()
  const stripped = lower.normalize("NFD").replace(/\p{M}/gu, "")
  return stripped.length === lower.length ? stripped : lower
}

function mergeRanges(ranges: MatchRange[]): MatchRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const [s, e] of sorted) {
    const last = out[out.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}

/**
 * Subsequence match for labels. Returns null when the query letters do not all appear in order.
 * Contiguous substrings and word-start hits rank first.
 */
function fuzzyMatch(query: string, text: string): FuzzyResult | null {
  const q = fold(query.trim())
  if (!q) return { score: 0, ranges: [] }
  const t = fold(text)

  // A direct substring is the strongest signal; prefer one that starts a word.
  let best = -1
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + 1)) {
    if (best === -1) best = i
    if (i === 0 || WORD_BREAK.test(t[i - 1] ?? "")) {
      best = i
      break
    }
  }
  if (best !== -1) {
    const atStart = best === 0 || WORD_BREAK.test(t[best - 1] ?? "")
    return {
      score: 1000 + (atStart ? 200 : 0) - best - (t.length - q.length) * 0.5,
      ranges: [[best, best + q.length]],
    }
  }

  // Multi-word queries: every word as a substring, in any order ("page runs").
  const words = q.split(/\s+/).filter(Boolean)
  if (words.length > 1) {
    const ranges: MatchRange[] = []
    for (const word of words) {
      const at = t.indexOf(word)
      if (at === -1) {
        ranges.length = 0
        break
      }
      ranges.push([at, at + word.length])
    }
    if (ranges.length)
      return { score: 600 - (t.length - q.length) * 0.5, ranges: mergeRanges(ranges) }
  }

  // Subsequence, greedy but preferring word starts.
  const needle = q.replace(/\s+/g, "")
  const ranges: [number, number][] = []
  let score = 0
  let ti = 0
  let prev = -2
  for (const ch of needle) {
    // Continuing a run beats jumping ahead; otherwise look for this letter at a word start
    // before settling for the next occurrence.
    let found = prev === ti - 1 && t[ti] === ch ? ti : -1
    for (let j = ti; found !== ti && j < t.length; j++) {
      if (t[j] !== ch) continue
      if (found === -1) found = j
      if (j === 0 || WORD_BREAK.test(t[j - 1] ?? "")) {
        found = j
        break
      }
    }
    if (found === -1) return null
    const wordStart = found === 0 || WORD_BREAK.test(t[found - 1] ?? "")
    score += wordStart ? 12 : 1
    if (found === prev + 1) {
      score += 6
      const last = ranges[ranges.length - 1]
      if (last) last[1] = found + 1
    } else {
      score -= Math.min(found - ti, 8) * 0.5
      ranges.push([found, found + 1])
    }
    prev = found
    ti = found + 1
  }
  // Letters scattered through the middle of words read as noise ("rate" in "Compare Bun and
  // Node for the"). Allow one stray letter; acronyms like "nwc" for "New chat" still match.
  const strays = ranges.filter(
    ([start, end]) => end - start === 1 && start > 0 && !WORD_BREAK.test(t[start - 1] ?? ""),
  ).length
  if (strays > 1) return null
  return { score: score - t.length * 0.05, ranges }
}

/**
 * Every whitespace-separated term of the query as a case-insensitive substring of the text.
 * Returns null unless all terms are present. Used for full-text search across messages.
 */
function findTerms(query: string, text: string): FuzzyResult | null {
  const terms = fold(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return null
  const t = fold(text)
  const ranges: MatchRange[] = []
  let score = 0
  for (const term of terms) {
    let hits = 0
    for (let i = t.indexOf(term); i !== -1; i = t.indexOf(term, i + term.length)) {
      ranges.push([i, i + term.length])
      hits++
      if (i === 0 || WORD_BREAK.test(t[i - 1] ?? "")) score += 2
    }
    if (!hits) return null
    score += Math.min(hits, 5)
  }
  return { score, ranges: mergeRanges(ranges) }
}

/* -------------------------------------------------------------------------------------------------
 * Snippets
 * -----------------------------------------------------------------------------------------------*/

interface Snippet {
  text: string
  ranges: MatchRange[]
  /** Text was cut before or after the window. */
  before: boolean
  after: boolean
}

/**
 * A window of `radius` characters around the first match, snapped to word boundaries, with the
 * ranges shifted into it. Whitespace runs collapse so a snippet is one clean line.
 */
function snippetAround(text: string, ranges: MatchRange[], radius = 64): Snippet {
  const flat = text.replace(/\s+/g, " ")
  // Collapsing whitespace shifts offsets; recompute ranges against the flat text.
  const map: number[] = []
  let j = 0
  for (let i = 0; i < text.length; i++) {
    const ws = /\s/.test(text[i] ?? "")
    if (ws && i > 0 && /\s/.test(text[i - 1] ?? "")) {
      map.push(j - 1)
      continue
    }
    map.push(j)
    j++
  }
  const shifted = ranges.map(([s, e]) => [map[s] ?? 0, (map[e - 1] ?? 0) + 1] as const)
  const first = shifted[0]
  if (!first) {
    const cut = flat.length > radius * 2
    return {
      text: cut ? flat.slice(0, radius * 2).trimEnd() : flat,
      ranges: [],
      before: false,
      after: cut,
    }
  }
  let start = Math.max(0, first[0] - Math.round(radius * 0.6))
  let end = Math.min(flat.length, first[1] + radius + Math.round(radius * 0.4))
  if (start > 0) {
    const space = flat.indexOf(" ", start)
    if (space !== -1 && space < first[0]) start = space + 1
  }
  if (end < flat.length) {
    const space = flat.lastIndexOf(" ", end)
    if (space > first[1]) end = space
  }
  return {
    text: flat.slice(start, end),
    ranges: shifted
      .filter(([s, e]) => e > start && s < end)
      .map(([s, e]) => [Math.max(0, s - start), Math.min(end, e) - start] as const),
    before: start > 0,
    after: end < flat.length,
  }
}

/** Splits text into plain and matched segments, for rendering `<mark>` around the matches. */
function splitByRanges(text: string, ranges: readonly MatchRange[]) {
  const out: { text: string; match: boolean }[] = []
  let at = 0
  for (const [s, e] of ranges) {
    if (s > at) out.push({ text: text.slice(at, s), match: false })
    if (e > s) out.push({ text: text.slice(s, e), match: true })
    at = Math.max(at, e)
  }
  if (at < text.length) out.push({ text: text.slice(at), match: false })
  return out
}

/* -------------------------------------------------------------------------------------------------
 * useChatcnShellFuzzy
 * -----------------------------------------------------------------------------------------------*/

interface FuzzyItem<T> {
  item: T
  score: number
  /** Ranges in the label, for emphasis. */
  ranges: MatchRange[]
}

/**
 * Filters and ranks `items` by a fuzzy match on `getLabel` (plus `getKeywords`, which match but
 * are never highlighted). With an empty query, every item comes back in its original order.
 */
function useChatcnShellFuzzy<T>(
  items: readonly T[],
  query: string,
  getLabel: (item: T) => string,
  getKeywords?: (item: T) => string | undefined,
): FuzzyItem<T>[] {
  const labelRef = React.useRef(getLabel)
  labelRef.current = getLabel
  const keywordsRef = React.useRef(getKeywords)
  keywordsRef.current = getKeywords
  return React.useMemo(() => {
    const q = query.trim()
    if (!q) return items.map((item) => ({ item, score: 0, ranges: [] }))
    const out: (FuzzyItem<T> & { index: number })[] = []
    items.forEach((item, index) => {
      const label = labelRef.current(item)
      const hit = fuzzyMatch(q, label)
      const keywords = keywordsRef.current?.(item)
      const extra = !hit && keywords ? fuzzyMatch(q, keywords) : null
      if (hit) out.push({ item, score: hit.score, ranges: hit.ranges, index })
      else if (extra) out.push({ item, score: extra.score * 0.6, ranges: [], index })
    })
    return out
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(({ index: _index, ...rest }) => rest)
  }, [items, query])
}

/** Debounces a fast-changing value, for queries that hit a server. */
function useChatcnShellDebounced<T>(value: T, delayMs = 150) {
  const [debounced, setDebounced] = React.useState(value)
  React.useEffect(() => {
    if (delayMs <= 0) {
      setDebounced(value)
      return
    }
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

export type { FuzzyItem, FuzzyResult, MatchRange, Snippet }
export {
  findTerms,
  fuzzyMatch,
  snippetAround,
  splitByRanges,
  useChatcnShellDebounced,
  useChatcnShellFuzzy,
}
