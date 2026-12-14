"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { getSourceDomain, SourceTile } from "@/components/ui/chatcn/sources"
import {
  CircleAlertIcon,
  ImagesIcon,
  LayoutListIcon,
  ListIcon,
  RotateCcwIcon,
  SearchXIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type SearchResultsVariant = "list" | "compact" | "images"

interface SearchResultImage {
  src: string
  alt: string
  width?: number
  height?: number
}

interface SearchResult {
  /** Stable id. Defaults to the URL. */
  id?: string
  url: string
  title: string
  snippet?: string
  /** Site name shown above the title, for example "Nielsen Norman Group". Defaults to the domain. */
  site?: string
  /** Defaults to the URL host without `www.`. */
  domain?: string
  favicon?: string
  /** Publication date. ISO strings, Dates and epoch ms are formatted; other strings show as is. */
  date?: string | number | Date
  /** Thumbnail in the list view, the picture in the image grid. */
  image?: SearchResultImage
}

interface SearchResultsProps extends Omit<React.ComponentProps<"section">, "children" | "results"> {
  results: SearchResult[]
  /** The query, shown in the header and highlighted in snippets. */
  query?: string
  /** Total matches reported by the search API. Defaults to the number of results. */
  total?: number
  /** Search time in ms, shown next to the count. */
  durationMs?: number
  variant?: SearchResultsVariant
  /** Shows the view switcher. Called with the view the user picks. */
  onVariantChange?: (variant: SearchResultsVariant) => void
  /** Views offered by the switcher. Defaults to all three. */
  variants?: SearchResultsVariant[]
  /** Skeleton rows in the shape of the current view. Use it only while the layout is known. */
  loading?: boolean
  /** Shows the error state with this message. Say how to fix it. */
  error?: React.ReactNode
  onRetry?: () => void
  /** Called before the link opens. Call `event.preventDefault()` to handle it yourself. */
  onResultClick?: (result: SearchResult, index: number, event: React.MouseEvent) => void
  /** Bold the query words inside snippets. On by default. */
  highlight?: boolean
  /** Hide the query and count header. */
  hideHeader?: boolean
  /** Shown when there are no results. */
  empty?: React.ReactNode
  /** Locale for dates and counts. Defaults to `en-US` so server and client render the same. */
  locale?: string
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

const STOP = new Set(["the", "and", "for", "with", "how", "what", "are", "does", "from", "into"])

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Wraps the query's words inside `text` in a medium weight, the way search engines bold them. */
function highlightTerms(text: string, query: string | undefined): React.ReactNode {
  if (!query) return text
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP.has(w))
  if (words.length === 0) return text
  // Whole words only, with their endings: "line" bolds "lines", never the "line" in "deadline".
  const re = new RegExp(
    `((?<![\\p{L}\\p{N}])(?:${words.map(escapeRegExp).join("|")})[\\p{L}\\p{N}]*)`,
    "giu",
  )
  const parts = text.split(re)
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="text-chatcn-fg font-medium">
        {part}
      </strong>
    ) : (
      part
    ),
  )
}

function formatDate(date: SearchResult["date"], locale: string) {
  if (date === undefined) return undefined
  let value: Date | undefined
  if (date instanceof Date) value = date
  else if (typeof date === "number") value = new Date(date)
  else if (/^\d{4}-\d{2}(-\d{2})?/.test(date)) value = new Date(date)
  if (!value || Number.isNaN(value.getTime())) return typeof date === "string" ? date : undefined
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(value)
}

/** `nngroup.com › articles › line-length`: the readable part of a URL, no protocol or query. */
function breadcrumb(url: string) {
  try {
    const u = new URL(url)
    const path = u.pathname
      .split("/")
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => decodeURIComponent(s).replace(/\.(html?|php|aspx?)$/, ""))
    return path.join(" › ")
  } catch {
    return ""
  }
}

function formatSeconds(ms: number) {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)}${NBSP}s`
}

const linkReset = "chatcn-focus outline-none"

/* -------------------------------------------------------------------------------------------------
 * Header
 * -----------------------------------------------------------------------------------------------*/

const VIEW_META: Record<SearchResultsVariant, { label: string; icon: React.ReactNode }> = {
  list: { label: "List", icon: <LayoutListIcon /> },
  compact: { label: "Compact", icon: <ListIcon /> },
  images: { label: "Images", icon: <ImagesIcon /> },
}

function SearchResultsHeader({
  query,
  count,
  durationMs,
  loading,
  variant,
  variants,
  onVariantChange,
  locale,
}: {
  query?: string
  count?: number
  durationMs?: number
  loading?: boolean
  variant: SearchResultsVariant
  variants: SearchResultsVariant[]
  onVariantChange?: (variant: SearchResultsVariant) => void
  locale: string
}) {
  const nf = new Intl.NumberFormat(locale)
  return (
    <header data-slot="search-results-header" className="flex min-h-8 items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        {query ? (
          <h3 className="chatcn-text-14 text-chatcn-fg-muted min-w-0 truncate">
            Results for <span className="text-chatcn-fg font-medium">{query}</span>
          </h3>
        ) : null}
        <p
          aria-live="polite"
          className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums"
          data-slot="search-results-count"
        >
          {loading
            ? "Searching"
            : count === undefined
              ? null
              : `${nf.format(count)} ${count === 1 ? "result" : "results"}${
                  durationMs !== undefined ? ` in ${formatSeconds(durationMs)}` : ""
                }`}
        </p>
      </div>
      {onVariantChange && variants.length > 1 ? (
        <div
          role="radiogroup"
          aria-label="Result view"
          className="bg-chatcn-fill rounded-chatcn-md flex shrink-0 items-center gap-0.5 p-0.5"
          onKeyDown={(event) => {
            // Arrow keys move the choice like a native radio group. Nothing animates.
            const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
            const steps: Record<string, number> = {
              ArrowDown: 1,
              ArrowUp: -1,
              ArrowRight: rtl ? -1 : 1,
              ArrowLeft: rtl ? 1 : -1,
            }
            const step = steps[event.key]
            if (!step) return
            event.preventDefault()
            const i = variants.indexOf(variant)
            const next = variants[(i + step + variants.length) % variants.length]
            if (!next) return
            onVariantChange(next)
            const el = event.currentTarget.querySelector<HTMLElement>(`[data-view="${next}"]`)
            el?.focus()
          }}
        >
          {variants.map((v) => {
            const checked = v === variant
            return (
              // biome-ignore lint/a11y/useSemanticElements: a segmented control of icon buttons
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={VIEW_META[v].label}
                title={VIEW_META[v].label}
                tabIndex={checked ? 0 : -1}
                data-view={v}
                onClick={() => onVariantChange(v)}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm grid size-7 place-items-center [&_svg]:size-4",
                  "ease-chatcn-standard transition-[background-color,color,box-shadow] duration-150",
                  "pointer-coarse:size-11",
                  checked
                    ? "bg-chatcn-card text-chatcn-fg shadow-chatcn-xs"
                    : "text-chatcn-fg-subtle hover:text-chatcn-fg",
                )}
              >
                {VIEW_META[v].icon}
              </button>
            )
          })}
        </div>
      ) : null}
    </header>
  )
}

/* -------------------------------------------------------------------------------------------------
 * List view
 * -----------------------------------------------------------------------------------------------*/

function ResultListItem({
  result,
  index,
  query,
  highlight,
  locale,
  onResultClick,
}: {
  result: SearchResult
  index: number
  query?: string
  highlight: boolean
  locale: string
  onResultClick?: SearchResultsProps["onResultClick"]
}) {
  const domain = result.domain ?? getSourceDomain(result.url)
  const crumbs = breadcrumb(result.url)
  const date = formatDate(result.date, locale)
  return (
    <li data-slot="search-result" className="min-w-0">
      <article className="group/result relative flex min-w-0 gap-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <SourceTile source={{ ...result, domain }} className="size-4" />
            <span className="chatcn-text-12 text-chatcn-fg-muted shrink-0 font-medium">
              {result.site ?? domain}
            </span>
            {crumbs ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate" dir="ltr">
                {result.site ? domain : null}
                {result.site ? " › " : null}
                {crumbs}
              </span>
            ) : null}
          </div>
          <h4 className="chatcn-text-15 text-chatcn-fg font-medium text-pretty">
            <a
              href={result.url}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => onResultClick?.(result, index, event)}
              className={cn(
                linkReset,
                "rounded-chatcn-xs decoration-chatcn-border-strong underline-offset-[0.22em]",
                "ease-chatcn-standard transition-[text-decoration-color] duration-150",
                "hover:decoration-chatcn-fg hover:underline",
                // The whole row is the hit area; the title stays the accessible link.
                "after:absolute after:inset-0 after:content-['']",
              )}
            >
              {result.title}
            </a>
          </h4>
          {result.snippet || date ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted line-clamp-2 text-pretty">
              {date ? (
                <time className="text-chatcn-fg-subtle tabular-nums">
                  {date}
                  {result.snippet ? `${NBSP}· ` : null}
                </time>
              ) : null}
              {result.snippet
                ? highlight
                  ? highlightTerms(result.snippet, query)
                  : result.snippet
                : null}
            </p>
          ) : null}
        </div>
        {result.image ? (
          <img
            src={result.image.src}
            alt={result.image.alt}
            width={result.image.width}
            height={result.image.height}
            loading="lazy"
            className="rounded-chatcn-md bg-chatcn-fill outline-chatcn-alpha-200 mt-6 size-16 shrink-0 object-cover outline outline-1 -outline-offset-1"
          />
        ) : null}
      </article>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Compact view
 * -----------------------------------------------------------------------------------------------*/

function ResultCompactItem({
  result,
  index,
  locale,
  onResultClick,
}: {
  result: SearchResult
  index: number
  locale: string
  onResultClick?: SearchResultsProps["onResultClick"]
}) {
  const domain = result.domain ?? getSourceDomain(result.url)
  const date = formatDate(result.date, locale)
  return (
    <li data-slot="search-result" className="min-w-0">
      <a
        href={result.url}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => onResultClick?.(result, index, event)}
        className={cn(
          linkReset,
          "rounded-chatcn-md -mx-2 flex h-9 min-w-0 items-center gap-2.5 px-2",
          "hover:bg-chatcn-fill-hover ease-chatcn-standard transition-colors duration-150",
          "pointer-coarse:h-11",
        )}
      >
        <SourceTile source={{ ...result, domain }} className="size-4" />
        <span className="chatcn-text-14 text-chatcn-fg min-w-0 flex-1 truncate">
          {result.title}
        </span>
        <span className="chatcn-text-12 text-chatcn-fg-subtle hidden max-w-[40%] shrink-0 truncate sm:block">
          {domain}
        </span>
        {date ? (
          <time className="chatcn-text-12 text-chatcn-fg-subtle w-24 shrink-0 text-end tabular-nums">
            {date}
          </time>
        ) : null}
      </a>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Image grid
 * -----------------------------------------------------------------------------------------------*/

function ResultImageItem({
  result,
  index,
  onResultClick,
}: {
  result: SearchResult
  index: number
  onResultClick?: SearchResultsProps["onResultClick"]
}) {
  const [loaded, setLoaded] = React.useState(false)
  const [broken, setBroken] = React.useState(false)
  const domain = result.domain ?? getSourceDomain(result.url)
  const ref = React.useRef<HTMLImageElement>(null)
  // A cached image can finish, or fail, before React attaches onLoad and onError. A failed one
  // would otherwise stay invisible over the fill with no fallback icon.
  React.useEffect(() => {
    const img = ref.current
    if (!img?.complete) return
    if (img.naturalWidth > 0) setLoaded(true)
    else if (img.currentSrc || img.src) setBroken(true)
  }, [])
  return (
    <li data-slot="search-result" className="min-w-0">
      <a
        href={result.url}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => onResultClick?.(result, index, event)}
        className={cn(linkReset, "group/image rounded-chatcn-lg flex flex-col gap-2")}
      >
        <span className="rounded-chatcn-lg bg-chatcn-fill relative block aspect-[4/3] overflow-hidden">
          {result.image && !broken ? (
            <img
              ref={ref}
              src={result.image.src}
              alt={result.image.alt}
              width={result.image.width}
              height={result.image.height}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={() => setBroken(true)}
              className={cn(
                "size-full object-cover",
                "ease-chatcn-out-soft transition-opacity duration-200",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
          ) : (
            <span className="text-chatcn-fg-subtle absolute inset-0 grid place-items-center [&_svg]:size-5">
              <ImagesIcon aria-hidden="true" />
            </span>
          )}
          {/* Hairline so light photos do not bleed into the page. */}
          <span
            aria-hidden="true"
            className={cn(
              "rounded-chatcn-lg pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]",
              "ease-chatcn-standard group-hover/image:bg-chatcn-alpha-100 transition-[background-color] duration-150",
            )}
          />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 px-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <SourceTile source={{ ...result, domain }} className="size-4" />
            <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
              {result.site ?? domain}
            </span>
          </span>
          <span className="chatcn-text-13 text-chatcn-fg line-clamp-1 font-medium">
            {result.title}
          </span>
        </span>
      </a>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Loading, empty and error
 * -----------------------------------------------------------------------------------------------*/

/** Static blocks in the exact shape of the view. No shimmer: shimmer belongs to status labels. */
function SearchResultsSkeleton({
  variant,
  count,
}: {
  variant: SearchResultsVariant
  count: number
}) {
  const bar = "bg-chatcn-fill rounded-chatcn-xs block"
  const rows = Array.from({ length: count }, (_, i) => i)
  if (variant === "images") {
    return (
      <ul aria-hidden="true" className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
        {rows.map((i) => (
          <li key={i} className="flex flex-col gap-2">
            <span className="bg-chatcn-fill rounded-chatcn-lg block aspect-[4/3]" />
            <span className={cn(bar, "h-3 w-1/2")} />
            <span className={cn(bar, "h-3.5 w-4/5")} />
          </li>
        ))}
      </ul>
    )
  }
  if (variant === "compact") {
    return (
      <ul aria-hidden="true" className="flex flex-col">
        {rows.map((i) => (
          <li key={i} className="flex h-9 items-center gap-2.5 pointer-coarse:h-11">
            <span className={cn(bar, "size-4")} />
            <span className={cn(bar, "h-3.5", i % 2 ? "w-2/5" : "w-3/5")} />
            <span className={cn(bar, "ms-auto h-3 w-20")} />
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul aria-hidden="true" className="divide-chatcn-border flex flex-col divide-y">
      {rows.map((i) => (
        // Line boxes match the real row (12/16 site, 15/24 title, two 13/20 snippet lines), so
        // results land without moving anything below them.
        <li key={i} className="flex flex-col gap-1 py-3">
          <span className="flex h-4 items-center gap-2">
            <span className={cn(bar, "size-4")} />
            <span className={cn(bar, "h-3 w-28")} />
          </span>
          <span className="flex h-6 items-center">
            <span className={cn(bar, "h-4", i % 2 ? "w-1/2" : "w-2/3")} />
          </span>
          <span className="flex flex-col">
            <span className="flex h-5 items-center">
              <span className={cn(bar, "h-3 w-full")} />
            </span>
            <span className="flex h-5 items-center">
              <span className={cn(bar, "h-3 w-4/5")} />
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function SearchResultsMessage({
  icon,
  title,
  children,
  action,
}: {
  icon: React.ReactNode
  title: React.ReactNode
  children?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div
      data-slot="search-results-message"
      className="flex flex-col items-start gap-1 py-6"
      role="status"
    >
      <span className="text-chatcn-fg-subtle mb-2 [&_svg]:size-5">{icon}</span>
      <p className="chatcn-text-14 text-chatcn-fg font-medium">{title}</p>
      {children ? (
        <p className="chatcn-text-13 text-chatcn-fg-muted max-w-prose text-pretty">{children}</p>
      ) : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SearchResults
 * -----------------------------------------------------------------------------------------------*/

/**
 * Web results from a search tool. Three views over the same data: a full list (site, title,
 * snippet with the query bolded, date), a compact one-line list, and an image grid. Skeletons
 * mirror the chosen view, so nothing jumps when results land.
 */
function SearchResults({
  results,
  query,
  total,
  durationMs,
  variant = "list",
  onVariantChange,
  variants = ["list", "compact", "images"],
  loading = false,
  error,
  onRetry,
  onResultClick,
  highlight = true,
  hideHeader = false,
  empty,
  locale = "en-US",
  className,
  ...props
}: SearchResultsProps) {
  const imageResults = variant === "images" ? results.filter((r) => r.image) : results
  const count = total ?? imageResults.length

  let body: React.ReactNode
  if (error) {
    body = (
      <SearchResultsMessage
        icon={<CircleAlertIcon className="text-chatcn-red" aria-hidden="true" />}
        title="Search failed"
        action={
          onRetry ? (
            <Button size="sm" variant="outline" onClick={onRetry}>
              <RotateCcwIcon />
              Retry search
            </Button>
          ) : null
        }
      >
        {error}
      </SearchResultsMessage>
    )
  } else if (loading) {
    body = <SearchResultsSkeleton variant={variant} count={variant === "images" ? 6 : 4} />
  } else if (imageResults.length === 0) {
    body = (
      <SearchResultsMessage
        icon={<SearchXIcon aria-hidden="true" />}
        title={query ? `No results for ${query}` : "No results"}
      >
        {empty ?? "Try fewer or broader words, or remove quotes and site filters."}
      </SearchResultsMessage>
    )
  } else if (variant === "images") {
    body = (
      <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
        {imageResults.map((result, i) => (
          <ResultImageItem
            key={result.id ?? result.url}
            result={result}
            index={i}
            onResultClick={onResultClick}
          />
        ))}
      </ul>
    )
  } else if (variant === "compact") {
    body = (
      <ul className="flex flex-col">
        {results.map((result, i) => (
          <ResultCompactItem
            key={result.id ?? result.url}
            result={result}
            index={i}
            locale={locale}
            onResultClick={onResultClick}
          />
        ))}
      </ul>
    )
  } else {
    body = (
      <ul className="divide-chatcn-border flex flex-col divide-y">
        {results.map((result, i) => (
          <ResultListItem
            key={result.id ?? result.url}
            result={result}
            index={i}
            query={query}
            highlight={highlight}
            locale={locale}
            onResultClick={onResultClick}
          />
        ))}
      </ul>
    )
  }

  return (
    <section
      data-slot="search-results"
      data-variant={variant}
      aria-busy={loading || undefined}
      aria-label={query ? `Search results for ${query}` : "Search results"}
      className={cn("chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-2", className)}
      {...props}
    >
      {hideHeader ? null : (
        <SearchResultsHeader
          query={query}
          count={error ? undefined : count}
          durationMs={durationMs}
          loading={loading}
          variant={variant}
          variants={variants}
          onVariantChange={onVariantChange}
          locale={locale}
        />
      )}
      {body}
    </section>
  )
}

export type { SearchResult, SearchResultImage, SearchResultsProps, SearchResultsVariant }
export { SearchResults, SearchResultsSkeleton }
