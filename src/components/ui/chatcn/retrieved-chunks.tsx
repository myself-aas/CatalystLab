"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { formatTokenCount } from "@/components/ui/chatcn/cost-display"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import {
  CheckIcon,
  CircleXIcon,
  FileTextIcon,
  RotateCcwIcon,
  SearchXIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface RetrievedChunk {
  id: string
  /** The passage text as it was given to the model. */
  text: string
  /** Source document: a file name, path or title. A path keeps its basename when truncated. */
  source: string
  /** Opens the source document. */
  href?: string
  /** Page or section: "p. 4", "Refunds › Partial refunds". */
  location?: string
  /** Similarity from 0 to 1. */
  score: number
  tokens?: number
  /** The answer used or cited this chunk. */
  used?: boolean
  /** Position in the retriever's output, 1-based. Defaults to the array order. */
  rank?: number
}

type RetrievedChunksSort = "rank" | "score"

interface RetrievedChunksProps extends Omit<React.ComponentProps<"div">, "children" | "title"> {
  chunks: RetrievedChunk[]
  /** The search query. Its terms are highlighted in each chunk. */
  query?: string
  /** Terms to highlight instead of the ones found in `query`. */
  terms?: string[]
  /** Similarity cutoff. Chunks below it gray out, and in score order a line marks the cut. */
  threshold?: number
  sort?: RetrievedChunksSort
  defaultSort?: RetrievedChunksSort
  onSortChange?: (sort: RetrievedChunksSort) => void
  /** Retrieval in progress: skeleton chunks in the final layout. */
  loading?: boolean
  /** Retrieval failed. Say what happened and how to fix it. */
  error?: React.ReactNode
  onRetry?: () => void
  /** Header label. Default "Retrieved chunks". */
  title?: React.ReactNode
  /** Lines shown before a chunk collapses behind Show more. Default 3. */
  lineClamp?: number
  /** Makes each source a button, for example to open the document beside the chat. */
  onChunkSelect?: (chunk: RetrievedChunk) => void
  /** Shown when nothing was retrieved. */
  emptyState?: React.ReactNode
  /** Height of the scroll area. */
  maxHeight?: number | string
}

/* -------------------------------------------------------------------------------------------------
 * Highlighting
 * -----------------------------------------------------------------------------------------------*/

const STOPWORDS = new Set(
  "a an and are as at be by can do does for from has have how i if in is it of on or our that the this to was we what when where which who why will with you your".split(
    " ",
  ),
)

/** Content words from a query, longest first so overlapping terms prefer the longer match. */
function queryTerms(query: string) {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
  return [...new Set(words)].sort((a, b) => b.length - a.length)
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Splits text into plain and matched runs. Terms match at the start of a word and run to its end,
 * so "refund" also lights up "refunds" and "refunded".
 */
function highlight(text: string, terms: string[]) {
  if (terms.length === 0) return [{ text, match: false }]
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${terms.map(escapeRegExp).join("|")})[\\p{L}\\p{N}]*`,
    "giu",
  )
  const out: { text: string; match: boolean }[] = []
  let last = 0
  for (const m of text.matchAll(pattern)) {
    const at = m.index ?? 0
    if (at > last) out.push({ text: text.slice(last, at), match: false })
    out.push({ text: m[0], match: true })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last), match: false })
  return out
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

/** Source path with the directory dimmed and the basename kept whole. */
function SourceLabel({ source }: { source: string }) {
  const cut = source.lastIndexOf("/")
  const dir = cut >= 0 ? source.slice(0, cut + 1) : ""
  const base = cut >= 0 ? source.slice(cut + 1) : source
  return (
    <span dir="ltr" className="flex min-w-0 items-baseline">
      {dir ? <span className="text-chatcn-fg-subtle min-w-0 truncate">{dir}</span> : null}
      <span className="max-w-full shrink-0 truncate font-medium">{base}</span>
    </span>
  )
}

/** Similarity as a figure and a 40 px bar with the cutoff ticked on it. */
function ScoreBar({
  score,
  threshold,
  below,
}: {
  score: number
  threshold?: number
  below: boolean
}) {
  const pct = Math.min(1, Math.max(0, score)) * 100
  return (
    <span data-slot="retrieved-chunks-score" className="inline-flex shrink-0 items-center gap-2">
      <span aria-hidden="true" className="bg-chatcn-fill-active relative h-1 w-10 rounded-full">
        <span
          className={cn(
            "absolute inset-y-0 start-0 rounded-full",
            below ? "bg-chatcn-fg-faint" : "bg-chatcn-fg",
          )}
          style={{ width: `${pct}%` }}
        />
        {threshold !== undefined ? (
          <span
            className="bg-chatcn-fg-muted absolute -top-[3px] h-2.5 w-px -translate-x-1/2 shadow-[0_0_0_1px_var(--chatcn-card)] rtl:translate-x-1/2"
            style={{ insetInlineStart: `${Math.min(1, Math.max(0, threshold)) * 100}%` }}
          />
        ) : null}
      </span>
      <span
        className={cn(
          "chatcn-text-12 w-8 text-end tabular-nums",
          below ? "text-chatcn-fg-subtle" : "text-chatcn-fg font-medium",
        )}
      >
        {score.toFixed(2)}
      </span>
    </span>
  )
}

function ChunkText({
  text,
  terms,
  below,
  lineClamp,
}: {
  text: string
  terms: string[]
  below: boolean
  lineClamp: number
}) {
  const ref = React.useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = React.useState(false)
  const [overflows, setOverflows] = React.useState(false)
  const id = React.useId()
  const parts = React.useMemo(() => highlight(text, terms), [text, terms])

  // Measure against the clamp, not a character count, so the toggle shows exactly when needed.
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || open) return
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [open, text])

  return (
    <div className="flex flex-col items-start gap-1">
      <p
        ref={ref}
        id={id}
        dir="auto"
        className={cn(
          "chatcn-text-13 leading-[1.55] text-pretty [overflow-wrap:anywhere] whitespace-pre-line",
          below ? "text-chatcn-fg-subtle" : "text-chatcn-fg-muted",
        )}
        style={
          open
            ? undefined
            : {
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: lineClamp,
                overflow: "hidden",
              }
        }
      >
        {parts.map((part, i) =>
          part.match ? (
            <mark
              key={i}
              data-slot="retrieved-chunks-match"
              // Matched words step up to ink over a soft underline: the reason the chunk matched
              // reads at a glance, without boxes breaking the sentence apart.
              className={cn(
                "bg-transparent underline decoration-2 underline-offset-[3px] [text-decoration-skip-ink:none]",
                below
                  ? "text-chatcn-fg-muted decoration-chatcn-border"
                  : "text-chatcn-fg decoration-chatcn-border-strong",
              )}
            >
              {part.text}
            </mark>
          ) : (
            <React.Fragment key={i}>{part.text}</React.Fragment>
          ),
        )}
      </p>
      {overflows || open ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "chatcn-focus rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-subtle -mx-1 h-6 px-1 font-medium",
            "hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150 pointer-coarse:h-11",
          )}
        >
          {open ? "Show less" : "Show more"}
        </button>
      ) : null}
    </div>
  )
}

function ChunkSkeleton({ index }: { index: number }) {
  return (
    <li
      aria-hidden="true"
      className="border-chatcn-border/70 flex flex-col gap-2.5 border-b py-3.5 ps-4 pe-4 last:border-b-0"
    >
      <div className="flex items-center gap-2.5">
        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-3" />
        <span
          className="bg-chatcn-fill rounded-chatcn-xs block h-3"
          style={{ width: `${32 - index * 4}%` }}
        />
        <span className="flex-1" />
        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-20" />
      </div>
      <div className="flex flex-col gap-1.5 ps-[1.375rem]">
        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-full" />
        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-[92%]" />
        <span
          className="bg-chatcn-fill rounded-chatcn-xs block h-3"
          style={{ width: `${58 + index * 9}%` }}
        />
      </div>
    </li>
  )
}

function SortToggle({
  sort,
  onChange,
}: {
  sort: RetrievedChunksSort
  onChange: (sort: RetrievedChunksSort) => void
}) {
  const item = (value: RetrievedChunksSort, label: string) => (
    <button
      type="button"
      aria-pressed={sort === value}
      onClick={() => onChange(value)}
      className={cn(
        "chatcn-focus rounded-chatcn-xs chatcn-text-12 h-6 px-2 font-medium pointer-coarse:h-11",
        "ease-chatcn-standard transition-[background-color,color,box-shadow] duration-150",
        sort === value
          ? "bg-chatcn-card text-chatcn-fg shadow-chatcn-xs"
          : "text-chatcn-fg-subtle hover:text-chatcn-fg",
      )}
    >
      {label}
    </button>
  )
  return (
    // biome-ignore lint/a11y/useSemanticElements: a pair of toggle buttons, not a form fieldset
    <div
      role="group"
      aria-label="Sort chunks"
      className="bg-chatcn-fill rounded-chatcn-sm flex shrink-0 items-center p-0.5"
    >
      {item("rank", "Rank")}
      {item("score", "Score")}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * RetrievedChunks
 * -----------------------------------------------------------------------------------------------*/

/**
 * What the retriever handed the model, for debugging RAG: each passage with its source and page,
 * similarity as a bar and a figure, the query terms it matched, its token count and whether the
 * answer used it. A cutoff grays out weak matches and, in score order, draws the line between them.
 */
function RetrievedChunks({
  chunks,
  query,
  terms: termsProp,
  threshold,
  sort: sortProp,
  defaultSort = "score",
  onSortChange,
  loading = false,
  error,
  onRetry,
  title = "Retrieved chunks",
  lineClamp = 3,
  onChunkSelect,
  emptyState,
  maxHeight,
  className,
  ...props
}: RetrievedChunksProps) {
  const [sortState, setSortState] = React.useState(defaultSort)
  const sort = sortProp ?? sortState
  const setSort = (next: RetrievedChunksSort) => {
    if (sortProp === undefined) setSortState(next)
    onSortChange?.(next)
  }

  const terms = React.useMemo(
    () =>
      termsProp
        ? [...new Set(termsProp.map((t) => t.toLowerCase()).filter(Boolean))].sort(
            (a, b) => b.length - a.length,
          )
        : query
          ? queryTerms(query)
          : [],
    [termsProp, query],
  )

  const ranked = React.useMemo(() => {
    const list = chunks.map((chunk, i) => ({ chunk, rank: chunk.rank ?? i + 1 }))
    if (sort === "score") list.sort((a, b) => b.chunk.score - a.chunk.score || a.rank - b.rank)
    else list.sort((a, b) => a.rank - b.rank)
    return list
  }, [chunks, sort])

  const isBelow = (chunk: RetrievedChunk) => threshold !== undefined && chunk.score < threshold
  const belowCount = chunks.filter(isBelow).length
  const tokenTotal = chunks.reduce((sum, c) => sum + (c.tokens ?? 0), 0)
  const usedCount = chunks.filter((c) => c.used).length
  // In score order everything under the cutoff is contiguous, so one line can mark it.
  const cutAt =
    sort === "score" && threshold !== undefined && belowCount > 0
      ? ranked.findIndex(({ chunk }) => isBelow(chunk))
      : -1

  const state = loading ? "loading" : error ? "error" : chunks.length === 0 ? "empty" : "done"

  return (
    <div
      data-slot="retrieved-chunks"
      data-chunks-state={state}
      aria-busy={loading || undefined}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg @container flex min-w-0 flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div
        data-slot="retrieved-chunks-header"
        className="border-chatcn-border/70 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 ps-4 pe-2"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="chatcn-text-14 font-medium">{title}</h3>
          {query ? (
            <p dir="auto" className="chatcn-text-12 text-chatcn-fg-subtle truncate text-start">
              <span className="sr-only">Query: </span>
              {`“${query}”`}
            </p>
          ) : null}
        </div>
        {loading ? (
          <ShimmerText className="chatcn-text-13 pe-2">Retrieving</ShimmerText>
        ) : chunks.length > 0 ? (
          <>
            <p dir="auto" className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
              {`${chunks.length} ${chunks.length === 1 ? "chunk" : "chunks"}`}
              {tokenTotal > 0 ? `, ${formatTokenCount(tokenTotal)} tokens` : ""}
              {`, ${usedCount} used`}
            </p>
            <SortToggle sort={sort} onChange={setSort} />
          </>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-2 px-6 py-9 text-center">
          <CircleXIcon aria-hidden="true" className="text-chatcn-red size-5" />
          <div className="chatcn-text-13 text-chatcn-fg max-w-sm text-pretty">{error}</div>
          {onRetry ? (
            <Button
              size="sm"
              variant="outline"
              onClick={onRetry}
              className="mt-1 pointer-coarse:h-11"
            >
              <RotateCcwIcon />
              Retry search
            </Button>
          ) : null}
        </div>
      ) : loading ? (
        <ul aria-label="Loading chunks" className="flex flex-col">
          {[0, 1, 2].map((i) => (
            <ChunkSkeleton key={i} index={i} />
          ))}
        </ul>
      ) : chunks.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 px-6 py-10 text-center">
          {emptyState ?? (
            <>
              <SearchXIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-1 size-6" />
              <p className="chatcn-text-14 text-chatcn-fg font-medium">No passages matched</p>
              <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-sm text-pretty">
                Lower the similarity cutoff or rephrase the query, and check that the documents
                finished indexing.
              </p>
            </>
          )}
        </div>
      ) : (
        <div style={{ maxHeight }} className="chatcn-scroll min-h-0 overflow-auto">
          <ol aria-label="Chunks" className="flex flex-col">
            {ranked.map(({ chunk, rank }, i) => {
              const below = isBelow(chunk)
              return (
                <React.Fragment key={chunk.id}>
                  {i === cutAt ? (
                    <li
                      data-slot="retrieved-chunks-cutoff"
                      className="chatcn-text-12 text-chatcn-fg-subtle flex items-center gap-2.5 px-4 pt-3 pb-1 tabular-nums"
                    >
                      <span className="shrink-0">{`Cutoff ${threshold?.toFixed(2)}`}</span>
                      <hr
                        aria-label={`Similarity cutoff ${threshold?.toFixed(2)}`}
                        className="border-chatcn-border-strong m-0 h-0 flex-1 border-0 border-t border-dashed"
                      />
                      <span className="shrink-0">{`${belowCount} below`}</span>
                    </li>
                  ) : null}
                  <li
                    data-slot="retrieved-chunk"
                    data-below-threshold={below ? "" : undefined}
                    data-used={chunk.used ? "" : undefined}
                    className={cn(
                      "flex flex-col gap-1.5 py-3 ps-4 pe-4",
                      "border-chatcn-border/70 border-b last:border-b-0",
                      i === cutAt - 1 && "border-b-0",
                    )}
                  >
                    <div className="chatcn-text-13 flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "chatcn-text-12 w-3 shrink-0 text-end tabular-nums",
                          below ? "text-chatcn-fg-faint" : "text-chatcn-fg-subtle",
                        )}
                      >
                        <span className="sr-only">Rank </span>
                        {rank}
                      </span>
                      <div
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-1.5",
                          below ? "text-chatcn-fg-muted" : "text-chatcn-fg",
                        )}
                      >
                        <FileTextIcon
                          aria-hidden="true"
                          className="text-chatcn-fg-subtle size-3.5 shrink-0"
                        />
                        {chunk.href || onChunkSelect ? (
                          (() => {
                            const linkClass = cn(
                              "chatcn-focus rounded-chatcn-xs -mx-0.5 flex min-w-0 px-0.5",
                              "hover:decoration-chatcn-border-strong underline-offset-2 hover:underline",
                            )
                            return chunk.href ? (
                              <a
                                href={chunk.href}
                                className={linkClass}
                                onClick={
                                  onChunkSelect
                                    ? (event) => {
                                        event.preventDefault()
                                        onChunkSelect(chunk)
                                      }
                                    : undefined
                                }
                              >
                                <SourceLabel source={chunk.source} />
                              </a>
                            ) : (
                              <button
                                type="button"
                                className={cn(linkClass, "text-start")}
                                onClick={() => onChunkSelect?.(chunk)}
                              >
                                <SourceLabel source={chunk.source} />
                              </button>
                            )
                          })()
                        ) : (
                          <SourceLabel source={chunk.source} />
                        )}
                        {chunk.location ? (
                          <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 shrink-[2] truncate">
                            {chunk.location}
                          </span>
                        ) : null}
                      </div>
                      <div className="chatcn-text-12 flex shrink-0 items-center gap-3">
                        {chunk.used ? (
                          <span
                            data-slot="retrieved-chunks-used"
                            className="text-chatcn-fg inline-flex items-center gap-1 font-medium"
                          >
                            <CheckIcon aria-hidden="true" className="size-3" strokeWidth={2} />
                            Used
                          </span>
                        ) : (
                          <span className="sr-only">Not used</span>
                        )}
                        {chunk.tokens !== undefined ? (
                          <span
                            dir="ltr"
                            className="text-chatcn-fg-subtle tabular-nums @max-[24rem]:hidden"
                          >
                            {`${formatTokenCount(chunk.tokens)} tok`}
                          </span>
                        ) : null}
                        <span className="sr-only">Similarity </span>
                        <ScoreBar score={chunk.score} threshold={threshold} below={below} />
                      </div>
                    </div>
                    <div className="ps-[1.375rem]">
                      <ChunkText
                        text={chunk.text}
                        terms={terms}
                        below={below}
                        lineClamp={lineClamp}
                      />
                    </div>
                    {below && sort === "rank" ? (
                      <span className="chatcn-text-12 text-chatcn-fg-subtle ps-[1.375rem]">
                        Below the cutoff
                      </span>
                    ) : null}
                  </li>
                </React.Fragment>
              )
            })}
          </ol>
        </div>
      )}
    </div>
  )
}

export type { RetrievedChunk, RetrievedChunksProps, RetrievedChunksSort }
export { highlight as highlightChunkTerms, queryTerms, RetrievedChunks }
