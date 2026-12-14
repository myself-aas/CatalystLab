"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { SourceTile } from "@/components/ui/chatcn/sources"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { useDelayedPresence } from "@/components/ui/chatcn/thinking-indicator"
import { FrameLite, type FrameLiteProps } from "@/lib/chatcn-frames"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookIcon,
  ChevronDownIcon,
  SearchIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface SearchPageResult {
  id: string
  /** The site, such as `example.com`. Drawn with a letter tile and matched against `highlight`. */
  domain: string
  /** Breadcrumb after the domain: `["docs", "billing"]` reads "example.com › docs › billing". */
  path?: string[]
  title: string
  snippet: string
  sponsored?: boolean
  /** Makes the title a link. Without it the title is plain text, as in a demo. */
  href?: string
}

interface SearchPageAnswer {
  /** The answer. `[1]`, `[2]` after a word mark citations; a blank line starts a paragraph. */
  text: string
  /** Citation number to result id. */
  cite: Record<number, string>
}

interface SearchPageProps
  extends FrameLiteProps,
    Omit<React.ComponentProps<"div">, "children" | "onChange" | "results"> {
  query: string
  /** Text with `[n]` citations, or your own node (shown as is, without citations). */
  answer?: SearchPageAnswer | React.ReactNode
  results: SearchPageResult[]
  /** The answer is still arriving: it shows word by word, 28 ms a word, with the caret. */
  streaming?: boolean
  /** Your domain. Matching results and sources get a ring, and "Cited" when the answer cites them. */
  highlight?: string
  /** A right rail at viewport widths of 1100 and up, such as a fact panel. */
  aside?: React.ReactNode
  /** Long answers start collapsed past 182 px with a fade and "Show more". */
  defaultExpanded?: boolean
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  /** The citation that is lit: its pill, its result and its source card. */
  active?: number | null
  defaultActive?: number | null
  onActiveChange?: (active: number | null) => void
  /** The engine's text wordmark. Default "Peruse". */
  brand?: string
  /** `browser` (default) draws a 44 px bar with back, forward and the address. */
  chrome?: "browser" | "none"
  /** Shown in the address pill. Defaults to the brand's search URL for `query`. */
  address?: string
  /** Default All, News, Images, Videos, Shopping. */
  tabs?: string[]
  /** The selected tab. Default the first. */
  tab?: string
  onTabChange?: (tab: string) => void
  /** Makes the query field editable. */
  onQueryChange?: (query: string) => void
  onSearch?: (query: string) => void
  /** The answer's label. Default "Overview". */
  answerLabel?: string
  /** Shown in the empty field. Default "Search or ask a question…". */
  placeholder?: string
  /** Shown when there is no answer and no result. `null` shows nothing, as before a search. */
  empty?: React.ReactNode
  /** Fades the answer, results and rail out, such as before a demo loop restarts. */
  clearing?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

/** One word and the citations that follow it. They never wrap apart. */
interface AnswerUnit {
  word: string
  cites: number[]
  space: string
}

/** Splits answer text into paragraphs of words, each with the `[n]` citations that follow it. */
function parseCitations(text: string): AnswerUnit[][] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const units: AnswerUnit[] = []
      for (const token of p.split(/(\[\d+\]|\s+)/)) {
        if (!token) continue
        const last = units[units.length - 1]
        const cite = /^\[(\d+)\]$/.exec(token)
        if (cite) {
          if (last && !last.cites.length) last.space = ""
          if (last && !last.space) last.cites.push(Number(cite[1]))
          else units.push({ word: "", cites: [Number(cite[1])], space: "" })
        } else if (/^\s+$/.test(token)) {
          if (last) last.space = " "
        } else {
          units.push({ word: token, cites: [], space: "" })
        }
      }
      return units
    })
}

function unitSteps(u: AnswerUnit) {
  return (u.word ? 1 : 0) + (u.cites.length ? 1 : 0)
}

/** `www.Example.com/path` to `example.com`. */
function bareDomain(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.$/, "")
}

/** True when `domain` is `highlight` or one of its subdomains, ignoring case and `www.`. */
function matchesDomain(domain: string, highlight: string | undefined) {
  if (!highlight) return false
  const d = bareDomain(domain)
  const h = bareDomain(highlight)
  return Boolean(h) && (d === h || d.endsWith(`.${h}`))
}

function isAnswerData(value: unknown): value is SearchPageAnswer {
  return (
    typeof value === "object" &&
    value !== null &&
    !React.isValidElement(value) &&
    typeof (value as SearchPageAnswer).text === "string"
  )
}

function useReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
      mq.addEventListener("change", onChange)
      return () => mq.removeEventListener("change", onChange)
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  )
}

const WORD_MS = 28
/** Seven 26 px lines. Paragraphs are one line apart, so the cut always falls between lines. */
const CLAMP = 182
const TABS = ["All", "News", "Images", "Videos", "Shopping"]

/* -------------------------------------------------------------------------------------------------
 * Context
 * -----------------------------------------------------------------------------------------------*/

interface SearchPageContextValue {
  active: number | null
  setActive: (n: number | null) => void
  /** Citation numbers by result id. */
  citedBy: Map<string, number[]>
  /** Result by citation number. */
  byCite: Map<number, SearchPageResult>
  highlight?: string
  resultId: (id: string) => string
  titleId: (id: string) => string
  reveal: (id: string) => void
}

const SearchPageContext = React.createContext<SearchPageContextValue | null>(null)

function useSearchPage() {
  const ctx = React.useContext(SearchPageContext)
  if (!ctx) throw new Error("Search page parts must be used inside SearchPage")
  return ctx
}

/* -------------------------------------------------------------------------------------------------
 * Browser chrome
 * -----------------------------------------------------------------------------------------------*/

function SearchChrome({ address }: { address: string }) {
  return (
    <div
      data-slot="search-page-chrome"
      aria-hidden="true"
      className="border-chatcn-border bg-chatcn-bg-subtle text-chatcn-fg-subtle relative flex h-11 shrink-0 items-center border-b px-2.5"
    >
      <span className="grid size-7 place-items-center [&_svg]:size-4 rtl:[&_svg]:-scale-x-100">
        <ArrowLeftIcon />
      </span>
      <span className="text-chatcn-fg-faint grid size-7 place-items-center [&_svg]:size-4 rtl:[&_svg]:-scale-x-100">
        <ArrowRightIcon />
      </span>
      <span
        dir="ltr"
        className="bg-chatcn-fill-hover chatcn-text-13 text-chatcn-fg-muted absolute inset-x-0 mx-auto flex h-7 w-60 max-w-[calc(100%-160px)] items-center justify-center rounded-full px-3"
      >
        <span className="truncate">{address}</span>
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Citation pill
 * -----------------------------------------------------------------------------------------------*/

function CitationPill({ n, hidden }: { n: number; hidden?: boolean }) {
  const ctx = useSearchPage()
  const result = ctx.byCite.get(n)
  const on = ctx.active === n
  const yours = result ? matchesDomain(result.domain, ctx.highlight) : false
  return (
    <button
      type="button"
      data-slot="search-page-citation"
      data-active={on ? "" : undefined}
      data-highlight={yours ? "" : undefined}
      aria-label={`Source ${n}`}
      aria-describedby={result ? ctx.titleId(result.id) : undefined}
      tabIndex={hidden ? -1 : undefined}
      onPointerEnter={(e) => e.pointerType === "mouse" && ctx.setActive(n)}
      onPointerLeave={(e) => e.pointerType === "mouse" && ctx.setActive(null)}
      onFocus={() => ctx.setActive(n)}
      onBlur={() => ctx.setActive(null)}
      onClick={() => {
        ctx.setActive(n)
        if (result) ctx.reveal(result.id)
      }}
      // A tap that opens a collapsed answer may lose its click; the lift still reveals.
      onPointerUp={(e) => e.pointerType !== "mouse" && result && ctx.reveal(result.id)}
      className={cn(
        "chatcn-focus relative ms-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-[5px] align-baseline focus-visible:outline-offset-1",
        "text-[11px] leading-none font-medium tabular-nums select-none",
        "ease-chatcn-standard transition-[background-color,color] duration-150",
        // A 26 px hit area (44 on touch) without changing the line box.
        "after:absolute after:-inset-1 after:content-[''] pointer-coarse:after:-inset-3",
        "[&+&]:ms-0.5",
        on
          ? "bg-chatcn-primary text-chatcn-primary-fg"
          : yours
            ? "text-chatcn-primary bg-[color-mix(in_oklab,var(--chatcn-primary)_14%,transparent)]"
            : "bg-chatcn-fill-active text-chatcn-fg-muted",
        "forced-colors:border forced-colors:border-[ButtonText]",
      )}
    >
      {n}
    </button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Answer
 * -----------------------------------------------------------------------------------------------*/

function AnswerText({ answer, streaming }: { answer: SearchPageAnswer; streaming: boolean }) {
  const paragraphs = React.useMemo(() => parseCitations(answer.text), [answer.text])
  const total = React.useMemo(
    () => paragraphs.reduce((sum, p) => sum + p.reduce((s, u) => s + unitSteps(u), 0), 0),
    [paragraphs],
  )
  // Words show one at a time while the answer arrives, and catch up at the same pace once it has.
  const [shown, setShown] = React.useState(streaming ? 0 : total)
  const playing = React.useRef(streaming)
  const prevText = React.useRef(answer.text)
  if (prevText.current !== answer.text) {
    if (!answer.text.startsWith(prevText.current)) {
      playing.current = streaming
      if (shown !== (streaming ? 0 : total)) setShown(streaming ? 0 : total)
    }
    prevText.current = answer.text
  }
  if (streaming) playing.current = true
  const revealing = playing.current && shown < total
  React.useEffect(() => {
    if (!revealing) return
    const id = window.setTimeout(() => setShown((s) => Math.min(total, s + 1)), WORD_MS)
    return () => window.clearTimeout(id)
  }, [revealing, shown, total])
  const visible = playing.current ? shown : total
  const done = !streaming && visible >= total
  const thinking = useDelayedPresence(streaming && visible === 0)

  // Every word is laid out from the start and the ones still to come are hidden, so the text
  // appends in place: no line rewraps and nothing below it moves. The caret has no width.
  const last = done ? -2 : visible - 1
  const caret = (
    <span className="relative" key="caret">
      <StreamingCaret
        status={visible < total ? "streaming" : "waiting"}
        className="absolute start-0.5 bottom-[0.2em] ms-0"
      />
    </span>
  )
  const hide = (node: React.ReactNode, on: boolean) =>
    on ? (
      node
    ) : (
      <span aria-hidden="true" className="invisible">
        {node}
      </span>
    )
  let step = 0

  return (
    <>
      <span className="sr-only" role="status">
        {done && playing.current ? "Overview ready" : ""}
      </span>
      <div data-slot="search-page-answer-text" className="relative flex flex-col gap-[26px]">
        {paragraphs.map((units, pi) => (
          <p key={pi} className="text-[16px] leading-[26px] tracking-[-0.01em]">
            {pi === 0 && last === -1 ? caret : null}
            {units.map((u, ui) => {
              const w = u.word ? step++ : -3
              const c = u.cites.length ? step++ : -3
              const word = (
                <>
                  {hide(u.word, w < visible)}
                  {w === last ? caret : null}
                </>
              )
              const pills = u.cites.length ? (
                <>
                  {hide(
                    u.cites.map((n) => <CitationPill key={n} n={n} hidden={c >= visible} />),
                    c < visible,
                  )}
                  {c === last ? caret : null}
                </>
              ) : null
              return (
                <React.Fragment key={ui}>
                  {pills ? (
                    <span style={{ whiteSpace: "nowrap" }}>
                      {word}
                      {pills}
                    </span>
                  ) : (
                    word
                  )}
                  {u.space}
                </React.Fragment>
              )
            })}
          </p>
        ))}
        {thinking ? (
          <span role="status" className="chatcn-text-14 absolute start-0 top-[3px]">
            <ShimmerText>Thinking</ShimmerText>
          </span>
        ) : null}
      </div>
    </>
  )
}

function SourceCard({ n, result }: { n: number; result: SearchPageResult }) {
  const ctx = useSearchPage()
  const on = ctx.active === n
  const yours = matchesDomain(result.domain, ctx.highlight)
  const content = (
    <>
      <SourceTile source={{ url: "", domain: result.domain }} className="-mt-0.5 size-5" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5">
          <span dir="ltr" className="min-w-0 flex-1 truncate text-start">
            {result.domain}
          </span>
          <span className="shrink-0 tabular-nums">
            <span className="sr-only">, source </span>
            {n}
            <span className="sr-only">: </span>
          </span>
        </span>
        <span className="text-chatcn-fg line-clamp-2 text-[13px] leading-4 font-medium">
          {result.title}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "rounded-chatcn-lg pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)] forced-colors:border forced-colors:border-[CanvasText]",
          "ease-chatcn-out transition-opacity duration-150",
          on && !yours ? "opacity-100" : "opacity-0",
        )}
      />
      <span
        aria-hidden="true"
        data-slot="search-page-ring"
        className={cn(
          "rounded-chatcn-lg pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1.5px_var(--chatcn-primary)] forced-colors:border-2 forced-colors:border-[Highlight]",
          "ease-chatcn-out transition-opacity duration-200",
          yours ? "opacity-100" : "opacity-0",
        )}
      />
    </>
  )
  const cls = cn(
    "chatcn-focus rounded-chatcn-lg relative flex h-16 w-[200px] shrink-0 items-start gap-2.5 px-3 py-2 text-start",
    "ease-chatcn-standard transition-[background-color] duration-150",
    on ? "bg-chatcn-fill-hover" : "bg-chatcn-fill hover:bg-chatcn-fill-hover",
    "forced-colors:border forced-colors:border-[CanvasText]",
  )
  const events = {
    "data-slot": "search-page-source",
    "data-active": on ? "" : undefined,
    "data-highlight": yours ? "" : undefined,
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && ctx.setActive(n),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && ctx.setActive(null),
    onFocus: () => ctx.setActive(n),
    onBlur: () => ctx.setActive(null),
  }
  return (
    <li className="flex">
      {result.href ? (
        <a href={result.href} className={cls} {...events}>
          {content}
        </a>
      ) : (
        <button type="button" onClick={() => ctx.reveal(result.id)} className={cls} {...events}>
          {content}
        </button>
      )}
    </li>
  )
}

/** One sideways row; the edges that hide more cards fade. */
function SourceStrip({ items }: { items: [number, SearchPageResult][] }) {
  const ref = React.useRef<HTMLOListElement>(null)
  const [edges, setEdges] = React.useState({ start: false, end: false })
  React.useEffect(() => {
    const list = ref.current
    if (!list || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const max = list.scrollWidth - list.clientWidth
      const pos = Math.abs(list.scrollLeft)
      setEdges({ start: pos > 1, end: pos < max - 1 })
    }
    measure()
    list.addEventListener("scroll", measure, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(list)
    return () => {
      list.removeEventListener("scroll", measure)
      ro.disconnect()
    }
  }, [])
  return (
    <ol
      ref={ref}
      data-slot="search-page-sources"
      aria-label="Sources"
      data-scroll-start={edges.start ? "" : undefined}
      data-scroll-end={edges.end ? "" : undefined}
      className={cn(
        "-m-1 flex [scrollbar-width:none] gap-2 overflow-x-auto overscroll-x-contain p-1 [&::-webkit-scrollbar]:hidden",
        "[--fade-end:0px] [--fade-start:0px] data-[scroll-end]:[--fade-end:40px] data-[scroll-start]:[--fade-start:40px]",
        "[mask-image:linear-gradient(to_right,transparent,black_var(--fade-start),black_calc(100%-var(--fade-end)),transparent)]",
        "rtl:[mask-image:linear-gradient(to_left,transparent,black_var(--fade-start),black_calc(100%-var(--fade-end)),transparent)]",
      )}
    >
      {items.map(([n, r]) => (
        <SourceCard key={n} n={n} result={r} />
      ))}
    </ol>
  )
}

function AnswerSection({
  answer,
  label,
  streaming,
  expanded,
  setExpanded,
}: {
  answer: SearchPageAnswer | React.ReactNode
  label: string
  streaming: boolean
  expanded: boolean
  setExpanded: (next: boolean) => void
}) {
  const ctx = useSearchPage()
  const labelId = React.useId()
  const bodyId = React.useId()
  const contentRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = React.useState(false)
  React.useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return
    const measure = () => setOverflows(el.offsetHeight > CLAMP + 1)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const collapsed = overflows && !expanded
  const data = isAnswerData(answer) ? answer : null
  const sources = data
    ? Object.keys(data.cite)
        .map(Number)
        .sort((a, b) => a - b)
        .flatMap((n) => {
          const r = ctx.byCite.get(n)
          return r ? [[n, r] as [number, SearchPageResult]] : []
        })
    : []

  return (
    <section
      data-slot="search-page-answer"
      aria-labelledby={labelId}
      className="border-chatcn-border flex flex-col border-b pt-6 pb-5"
    >
      <h2
        id={labelId}
        className="chatcn-text-14 text-chatcn-fg flex h-6 items-center gap-2 font-medium"
      >
        <BookIcon aria-hidden="true" className="text-chatcn-fg-muted size-4" />
        {label}
      </h2>
      {sources.length ? (
        <div className="mt-3">
          <SourceStrip items={sources} />
        </div>
      ) : null}
      <div
        ref={bodyRef}
        id={bodyId}
        data-slot="search-page-answer-body"
        data-state={collapsed ? "collapsed" : overflows ? "expanded" : undefined}
        aria-busy={streaming || undefined}
        onFocusCapture={(e) => {
          // A pill hidden under the fade opens the answer instead of scrolling it.
          if (!collapsed) return
          const t = e.target as HTMLElement
          const body = bodyRef.current
          if (!body) return
          if (t.offsetTop + t.offsetHeight > CLAMP - 48) {
            body.scrollTop = 0
            setExpanded(true)
          }
        }}
        className={cn(
          "text-chatcn-fg mt-4 overflow-hidden",
          collapsed && "[mask-image:linear-gradient(to_bottom,black_calc(100%-72px),transparent)]",
        )}
        style={collapsed ? { maxHeight: CLAMP } : undefined}
      >
        <div ref={contentRef}>
          {data ? (
            <AnswerText answer={data} streaming={streaming} />
          ) : (
            <div className="text-[16px] leading-[26px]">{answer as React.ReactNode}</div>
          )}
        </div>
      </div>
      {overflows ? (
        <button
          type="button"
          data-slot="search-page-expand"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded(!expanded)}
          className={cn(
            // Collapsed, it sits right under the fade; open, it keeps a line's breath.
            collapsed ? "mt-1" : "mt-3",
            "chatcn-focus bg-chatcn-card text-chatcn-fg shadow-chatcn-xs hover:bg-chatcn-fill-hover chatcn-text-14 flex h-9 w-full items-center justify-center gap-1.5 rounded-full font-medium",
            "ease-chatcn-standard transition-[background-color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
          )}
        >
          {expanded ? "Show less" : "Show more"}
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "text-chatcn-fg-muted ease-chatcn-out size-4 transition-[rotate] duration-200 motion-reduce:transition-none",
              expanded && "rotate-180",
            )}
          />
        </button>
      ) : null}
      <div
        data-slot="search-page-answer-footer"
        inert={streaming}
        className={cn(
          "mt-3 flex h-7 items-center gap-1",
          "ease-chatcn-out transition-opacity duration-150",
          streaming ? "opacity-0" : "opacity-100",
        )}
      >
        <p className="chatcn-text-12 text-chatcn-fg-subtle me-auto">
          Check important details in the sources.
        </p>
        <Button size="icon-sm" aria-label="Good overview" className="pointer-coarse:size-11">
          <ThumbsUpIcon />
        </Button>
        <Button size="icon-sm" aria-label="Bad overview" className="pointer-coarse:size-11">
          <ThumbsDownIcon />
        </Button>
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Result
 * -----------------------------------------------------------------------------------------------*/

function ResultItem({ result, index }: { result: SearchPageResult; index: number }) {
  const ctx = useSearchPage()
  const cites = ctx.citedBy.get(result.id) ?? []
  const on = ctx.active !== null && cites.includes(ctx.active)
  const yours = matchesDomain(result.domain, ctx.highlight)
  const cited = yours && cites.length > 0
  const titleId = ctx.titleId(result.id)
  return (
    <li
      id={ctx.resultId(result.id)}
      data-slot="search-page-result"
      data-active={on ? "" : undefined}
      data-highlight={yours ? "" : undefined}
      data-cited={cites.length ? "" : undefined}
      style={{ transitionDelay: `${Math.min(index, 5) * 40}ms` }}
      className="ease-chatcn-out relative isolate -mx-4 scroll-mt-4 px-4 py-3 transition-opacity duration-200 starting:opacity-0"
    >
      <span
        aria-hidden="true"
        className={cn(
          "rounded-chatcn-lg bg-chatcn-fill pointer-events-none absolute inset-0 -z-10 shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)] forced-colors:border forced-colors:border-[CanvasText]",
          "ease-chatcn-out transition-opacity duration-150",
          on ? "opacity-100" : "opacity-0",
        )}
      />
      <span
        aria-hidden="true"
        data-slot="search-page-ring"
        className={cn(
          "rounded-chatcn-lg pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1.5px_var(--chatcn-primary)] forced-colors:border-2 forced-colors:border-[Highlight]",
          "ease-chatcn-out transition-opacity duration-200",
          yours ? "opacity-100" : "opacity-0",
        )}
      />
      <article aria-labelledby={titleId} className="flex min-w-0 flex-col">
        {result.sponsored ? (
          <p className="chatcn-text-12 text-chatcn-fg mb-1 font-medium">Sponsored</p>
        ) : null}
        <div className="flex h-5 min-w-0 items-center gap-2">
          <SourceTile source={{ url: "", domain: result.domain }} className="size-5" />
          <span
            dir="ltr"
            className="chatcn-text-13 text-chatcn-fg-muted min-w-0 truncate rtl:text-end"
          >
            {result.domain}
            {result.path?.length ? (
              <span className="text-chatcn-fg-subtle">{` › ${result.path.join(" › ")}`}</span>
            ) : null}
          </span>
          {cited ? (
            <span
              data-slot="search-page-cited"
              title={`Cited in the ${cites.length === 1 ? "overview as source" : "overview as sources"} ${cites.join(", ")}`}
              className={cn(
                "text-chatcn-primary inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] leading-none font-medium",
                "bg-[color-mix(in_oklab,var(--chatcn-primary)_12%,transparent)]",
                "ease-chatcn-out transition-[opacity,scale] duration-200 starting:scale-96 starting:opacity-0 motion-reduce:starting:scale-100",
                "forced-colors:border forced-colors:border-[CanvasText]",
              )}
            >
              Cited
            </span>
          ) : null}
        </div>
        <h3
          id={titleId}
          className="mt-1.5 text-[20px] leading-7 tracking-[-0.012em] text-pretty text-[var(--chatcn-link,var(--chatcn-blue))]"
        >
          {result.href ? (
            <a
              href={result.href}
              className="chatcn-focus rounded-chatcn-xs decoration-1 underline-offset-[0.18em] hover:underline"
            >
              {result.title}
            </a>
          ) : (
            result.title
          )}
        </h3>
        <p className="text-chatcn-fg-muted mt-1 line-clamp-2 text-[14px] leading-[22px] text-pretty">
          {result.snippet}
        </p>
      </article>
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SearchPage
 * -----------------------------------------------------------------------------------------------*/

const SEARCH_VIEWPORT = { width: 1280, height: 900 }

/**
 * A search results page with an answer above the links. Numbered citations sit on the text
 * baseline and light up their result and source card; `highlight` rings your own site and marks
 * it "Cited" when the answer uses it. Lays out at the true `viewport` and scales to fit: a right
 * rail from 1100 px, one column under 700 px.
 */
function SearchPage({
  viewport = SEARCH_VIEWPORT,
  bezel = "hairline",
  radius = 12,
  screenClassName,
  query,
  answer,
  results,
  streaming = false,
  highlight,
  aside,
  defaultExpanded = false,
  expanded: expandedProp,
  onExpandedChange,
  active: activeProp,
  defaultActive = null,
  onActiveChange,
  brand = "Peruse",
  chrome = "browser",
  address,
  tabs = TABS,
  tab,
  onTabChange,
  onQueryChange,
  onSearch,
  answerLabel = "Overview",
  placeholder = "Search or ask a question…",
  empty,
  clearing = false,
  ...props
}: SearchPageProps) {
  const narrow = viewport.width < 700
  const wide = viewport.width >= 1100
  const reduced = useReducedMotion()
  const [expandedState, setExpandedState] = React.useState(defaultExpanded)
  const expanded = expandedProp ?? expandedState
  const setExpanded = (next: boolean) => {
    if (expandedProp === undefined) setExpandedState(next)
    onExpandedChange?.(next)
  }
  const [activeState, setActiveState] = React.useState<number | null>(defaultActive)
  const active = activeProp === undefined ? activeState : activeProp
  const activeRef = React.useRef(active)
  activeRef.current = active
  const setActive = React.useCallback(
    (n: number | null) => {
      if (n === activeRef.current) return
      if (activeProp === undefined) setActiveState(n)
      onActiveChange?.(n)
    },
    [activeProp, onActiveChange],
  )
  const uid = React.useId()
  const pageRef = React.useRef<HTMLDivElement>(null)

  const cite = isAnswerData(answer) ? answer.cite : null
  const { citedBy, byCite } = React.useMemo(() => {
    const ids = new Map(results.map((r) => [r.id, r]))
    const by = new Map<number, SearchPageResult>()
    const cited = new Map<string, number[]>()
    for (const [k, id] of Object.entries(cite ?? {})) {
      const r = ids.get(id)
      if (!r) continue
      by.set(Number(k), r)
      cited.set(
        id,
        [...(cited.get(id) ?? []), Number(k)].sort((a, b) => a - b),
      )
    }
    return { citedBy: cited, byCite: by }
  }, [results, cite])

  const context = React.useMemo<SearchPageContextValue>(
    () => ({
      active,
      setActive,
      citedBy,
      byCite,
      highlight,
      resultId: (id) => `${uid}-r-${id}`,
      titleId: (id) => `${uid}-t-${id}`,
      // Scrolls the page inside the frame, never the document around it.
      // Measured a frame later, after an answer opened by the same tap has laid out.
      reveal: (id) =>
        requestAnimationFrame(() => {
          const page = pageRef.current
          const el = page?.querySelector<HTMLElement>(`[id="${uid}-r-${id}"]`)
          if (!page || !el) return
          const k = page.getBoundingClientRect().height / page.clientHeight || 1
          const top = (el.getBoundingClientRect().top - page.getBoundingClientRect().top) / k
          if (top >= 0 && top + el.offsetHeight <= page.clientHeight) return
          page.scrollTo({ top: page.scrollTop + top - 16, behavior: reduced ? "auto" : "smooth" })
        }),
    }),
    [active, setActive, citedBy, byCite, highlight, uid, reduced],
  )

  const selected = tab ?? tabs[0]
  const href = address ?? `${brand.toLowerCase()}.com/search?q=${query.trim().replace(/\s+/g, "+")}`
  const gutter = narrow ? "px-4" : "ps-[160px] pe-8"

  return (
    <SearchPageContext.Provider value={context}>
      <FrameLite
        slot="search-page"
        viewport={viewport}
        bezel={bezel}
        radius={radius}
        screenClassName={cn("bg-chatcn-bg text-chatcn-fg flex flex-col", screenClassName)}
        data-layout={narrow ? "narrow" : wide ? "wide" : "regular"}
        {...props}
      >
        {chrome === "browser" ? <SearchChrome address={href} /> : null}
        <div
          ref={pageRef}
          data-slot="search-page-page"
          className="chatcn-scroll relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-[var(--chatcn-safe-top,0px)] pb-[var(--chatcn-safe-bottom,0px)]"
        >
          <header data-slot="search-page-header" className="border-chatcn-border border-b">
            <div
              className={cn(
                "relative flex items-center",
                narrow ? "h-16 px-4" : "h-[72px] ps-[160px] pe-8",
              )}
            >
              {narrow ? null : (
                <span
                  data-slot="search-page-brand"
                  className="text-chatcn-fg absolute start-8 text-[22px] leading-7 font-semibold tracking-[-0.03em] select-none"
                >
                  {brand}
                </span>
              )}
              {/* biome-ignore lint/a11y/useSemanticElements: a form with the search landmark role, as the search element is not yet in every reader */}
              <form
                role="search"
                onSubmit={(e) => {
                  e.preventDefault()
                  onSearch?.(query)
                }}
                className={cn(
                  "bg-chatcn-card shadow-chatcn-sm focus-within:shadow-chatcn-input-focus flex h-11 min-w-0 items-center rounded-full ps-5 pe-1.5 forced-colors:border forced-colors:border-[CanvasText]",
                  "ease-chatcn-standard transition-[box-shadow] duration-150",
                  narrow ? "w-full" : "w-[640px] max-w-full",
                )}
              >
                <input
                  type="search"
                  aria-label="Search"
                  placeholder={placeholder}
                  value={query}
                  readOnly={!onQueryChange}
                  onChange={(e) => onQueryChange?.(e.target.value)}
                  className="text-chatcn-fg placeholder:text-chatcn-fg-subtle min-w-0 flex-1 bg-transparent text-[16px] leading-6 outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                <Button
                  type="button"
                  size="icon-md"
                  aria-label="Clear search"
                  inert={!query}
                  onClick={() => onQueryChange?.("")}
                  className={cn(
                    "ms-0.5 rounded-full pointer-coarse:size-11",
                    query ? "opacity-100" : "opacity-0",
                  )}
                >
                  <XIcon />
                </Button>
                <span aria-hidden="true" className="bg-chatcn-border mx-1 h-6 w-px shrink-0" />
                <Button
                  type="submit"
                  size="icon-md"
                  aria-label="Search"
                  className="text-chatcn-fg rounded-full pointer-coarse:size-11"
                >
                  <SearchIcon />
                </Button>
              </form>
            </div>
            <nav
              aria-label="Search type"
              className={cn(
                "chatcn-text-14 flex h-11 [scrollbar-width:none] gap-6 overflow-x-auto [&::-webkit-scrollbar]:hidden",
                gutter,
              )}
            >
              {tabs.map((t) => {
                const on = t === selected
                return (
                  <button
                    key={t}
                    type="button"
                    aria-current={on ? "page" : undefined}
                    onClick={() => onTabChange?.(t)}
                    className={cn(
                      // The padding gives the inset focus ring room around the word; the margin keeps the spacing.
                      "chatcn-focus rounded-chatcn-sm relative -mx-2 flex shrink-0 items-center px-2 whitespace-nowrap focus-visible:outline-offset-[-2px]",
                      "ease-chatcn-standard transition-[color] duration-150",
                      on
                        ? "text-chatcn-fg font-medium"
                        : "text-chatcn-fg-muted hover:text-chatcn-fg",
                    )}
                  >
                    {t}
                    {on ? (
                      <span
                        aria-hidden="true"
                        className="bg-chatcn-fg absolute inset-x-2 bottom-0 h-0.5"
                      />
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </header>
          <h1 className="sr-only">{`Search results for ${query}`}</h1>
          <div
            data-clearing={clearing ? "" : undefined}
            className={cn(
              "ease-chatcn-out flex items-start gap-12 transition-opacity duration-200",
              clearing && "opacity-0",
              gutter,
            )}
          >
            <main
              data-slot="search-page-main"
              className={cn("min-w-0 flex-1", narrow ? "" : "max-w-[680px]")}
            >
              {answer ? (
                <AnswerSection
                  answer={answer}
                  label={answerLabel}
                  streaming={streaming}
                  expanded={expanded}
                  setExpanded={setExpanded}
                />
              ) : null}
              {results.length ? (
                <ol
                  data-slot="search-page-results"
                  aria-label="Results"
                  className="flex flex-col gap-2 pt-3 pb-10"
                >
                  {results.map((r, i) => (
                    <ResultItem key={r.id} result={r} index={i} />
                  ))}
                </ol>
              ) : answer || empty === null ? null : (
                <div
                  data-slot="search-page-empty"
                  className="chatcn-text-14 text-chatcn-fg-muted py-8"
                >
                  {empty ??
                    (query
                      ? `No results for ${query}. Try fewer or broader words.`
                      : "Type a question to search.")}
                </div>
              )}
            </main>
            {wide && aside ? (
              <aside
                data-slot="search-page-aside"
                className="ease-chatcn-out w-[360px] shrink-0 pt-6 pb-10 transition-opacity delay-100 duration-200 starting:opacity-0"
              >
                {aside}
              </aside>
            ) : null}
          </div>
        </div>
      </FrameLite>
    </SearchPageContext.Provider>
  )
}

export type { AnswerUnit, SearchPageAnswer, SearchPageProps, SearchPageResult }
export { matchesDomain, parseCitations, SearchPage }
