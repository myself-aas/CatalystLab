"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Citation, type CitationSource } from "@/components/ui/chatcn/citation"
import { getSourceDomain, SourceTile } from "@/components/ui/chatcn/sources"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { useChatcnResearchToc } from "@/hooks/use-chatcn-research-toc"
import { CheckIcon, CopyIcon, DownloadIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * Inline text supports `[1]` and `[1, 3]` citations, `**bold**`, `*italic*`, `` `code` `` and
 * `[links](https://...)`. Citations number into `sources`, starting at 1.
 */
type ResearchReportInline = string

type ResearchReportBlock =
  | ResearchReportInline
  | { type: "p"; text: ResearchReportInline }
  | { type: "h3"; text: string }
  | { type: "list"; items: ResearchReportInline[]; ordered?: boolean }
  | { type: "quote"; text: ResearchReportInline; cite?: ResearchReportInline }
  | { type: "table"; head: string[]; rows: ResearchReportInline[][]; caption?: string }
  /** Anything custom, such as a chart. `markdown` is what exports get instead. */
  | { type: "node"; node: React.ReactNode; markdown?: string }

interface ResearchReportSection {
  id: string
  title: string
  blocks: ResearchReportBlock[]
}

interface ResearchReportSource extends CitationSource {
  /** Author and year, or the publisher, shown under the title in the sources list. */
  byline?: string
}

interface ResearchReportProps extends Omit<React.ComponentProps<"article">, "title"> {
  title: string
  /** One or two sentences under the title. */
  dek?: ResearchReportInline
  sections: ResearchReportSection[]
  sources: ResearchReportSource[]
  /** Shown in the meta line, for example "Oct 21, 2026". */
  date?: string
  /** Sources read during the run, when more than the ones cited. */
  sourcesRead?: number
  /** The report is still being written: the last block gets the caret and the TOC fills in. */
  streaming?: boolean
  /** `comfortable` sets prose at 16/26, `default` at 15/24. */
  density?: "default" | "comfortable"
  /** Show the sticky table of contents when there is room. On by default. */
  toc?: boolean
  /** Extra actions after Copy and Download. */
  actions?: React.ReactNode
  /** Download file name. Defaults to the title as a slug. */
  filename?: string
  /** Replace the built-in copy. Receives the Markdown. */
  onCopyMarkdown?: (markdown: string) => void
  /** Replace the built-in download. Receives the Markdown. */
  onDownload?: (markdown: string) => void
  /** Words per minute for the reading time. Defaults to 230. */
  wordsPerMinute?: number
}

/* -------------------------------------------------------------------------------------------------
 * Inline parsing
 * -----------------------------------------------------------------------------------------------*/

const INLINE =
  /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|((?:\s*\[\d+(?:\s*,\s*\d+)*\])+)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*/g

function citationNumbers(match: string) {
  return Array.from(match.matchAll(/\d+/g), (m) => Number(m[0]))
}

/** Plain words of an inline string, for reading time and exports. */
function plainText(text: string) {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, "")
    .replace(/\*\*|`|\*/g, "")
}

interface InlineContext {
  sources: ResearchReportSource[]
  onCite: (index: number, event: React.MouseEvent<HTMLAnchorElement>) => void
}

function renderInline(text: string, ctx: InlineContext): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let last = 0
  let key = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    last = at + m[0].length
    const [, linkText, linkUrl, cites, bold, code, em] = m
    if (linkText && linkUrl) {
      out.push(
        <a
          key={key++}
          href={linkUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(
            "text-chatcn-fg decoration-chatcn-border-strong underline decoration-1 underline-offset-[0.22em]",
            "ease-chatcn-standard hover:decoration-chatcn-fg chatcn-focus rounded-[2px] transition-[text-decoration-color] duration-150",
          )}
        >
          {linkText}
        </a>,
      )
    } else if (cites) {
      // Citations hug the word before them: the leading space is part of the match and dropped.
      const nums = citationNumbers(cites)
      out.push(
        <span key={key++} className="whitespace-nowrap">
          {nums.map((n, i) => {
            const source = ctx.sources[n - 1]
            const comma =
              i > 0 ? (
                <sup
                  aria-hidden="true"
                  className="chatcn-text-12 text-chatcn-fg-subtle top-[-0.4em]"
                >
                  ,
                </sup>
              ) : null
            if (!source)
              return (
                <React.Fragment key={n}>
                  {comma}
                  <sup>{n}</sup>
                </React.Fragment>
              )
            return (
              <React.Fragment key={n}>
                {comma}
                <Citation
                  index={n}
                  source={source}
                  variant="superscript"
                  onClick={(event) => ctx.onCite(n, event)}
                />
              </React.Fragment>
            )
          })}
        </span>,
      )
    } else if (bold) {
      out.push(
        <strong key={key++} className="text-chatcn-fg font-semibold">
          {bold}
        </strong>,
      )
    } else if (code) {
      out.push(
        <code
          key={key++}
          className="bg-chatcn-fill rounded-chatcn-xs px-1 py-px font-mono text-[0.875em] whitespace-nowrap"
        >
          {code}
        </code>,
      )
    } else if (em) {
      out.push(<em key={key++}>{em}</em>)
    }
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/* -------------------------------------------------------------------------------------------------
 * Markdown export and reading time
 * -----------------------------------------------------------------------------------------------*/

function blockText(block: ResearchReportBlock): string {
  if (typeof block === "string") return plainText(block)
  switch (block.type) {
    case "p":
    case "h3":
      return plainText(block.text)
    case "quote":
      return plainText(`${block.text} ${block.cite ?? ""}`)
    case "list":
      return block.items.map(plainText).join(" ")
    case "table":
      return [...block.head, ...block.rows.flat()].map(plainText).join(" ")
    case "node":
      return block.markdown ?? ""
  }
}

function countWords(sections: ResearchReportSection[], extra = "") {
  const text = `${extra} ${sections.map((s) => `${s.title} ${s.blocks.map(blockText).join(" ")}`).join(" ")}`
  return text.split(/\s+/).filter(Boolean).length
}

/** The report as GitHub-flavored Markdown with a numbered sources list. */
function researchReportToMarkdown({
  title,
  dek,
  sections,
  sources,
}: Pick<ResearchReportProps, "title" | "dek" | "sections" | "sources">) {
  const lines: string[] = [`# ${title}`, ""]
  if (dek) lines.push(dek, "")
  for (const section of sections) {
    lines.push(`## ${section.title}`, "")
    for (const block of section.blocks) {
      if (typeof block === "string") lines.push(block, "")
      else if (block.type === "p") lines.push(block.text, "")
      else if (block.type === "h3") lines.push(`### ${block.text}`, "")
      else if (block.type === "quote")
        lines.push(`> ${block.text}${block.cite ? `\n>\n> ${block.cite}` : ""}`, "")
      else if (block.type === "list")
        lines.push(
          ...block.items.map((item, i) => `${block.ordered ? `${i + 1}.` : "-"} ${item}`),
          "",
        )
      else if (block.type === "table") {
        const row = (cells: string[]) =>
          `| ${cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`
        lines.push(row(block.head), row(block.head.map(() => "---")), ...block.rows.map(row), "")
      } else if (block.markdown) lines.push(block.markdown, "")
    }
  }
  if (sources.length > 0) {
    lines.push("## Sources", "")
    sources.forEach((s, i) => {
      const label = s.title ?? getSourceDomain(s.url)
      lines.push(`${i + 1}. [${label}](${s.url})${s.byline ? `, ${s.byline}` : ""}`)
    })
    lines.push("")
  }
  return lines.join("\n")
}

function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "report"
  )
}

/* -------------------------------------------------------------------------------------------------
 * Actions
 * -----------------------------------------------------------------------------------------------*/

/** Copy with a visible label. Only the icon swaps, so the button never changes width. */
function CopyMarkdownButton({
  getValue,
  onCopy,
}: {
  getValue: () => string
  onCopy?: (v: string) => void
}) {
  const [copied, setCopied] = React.useState(false)
  React.useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(id)
  }, [copied])
  const layer = "absolute transition-[opacity,scale,filter] duration-150 ease-chatcn-out"
  return (
    <Button
      size="sm"
      variant="outline"
      className="pointer-coarse:h-11"
      onClick={() => {
        const value = getValue()
        if (onCopy) {
          onCopy(value)
          setCopied(true)
          return
        }
        void navigator.clipboard?.writeText(value).then(() => setCopied(true))
      }}
    >
      <span className="relative grid size-3.5 place-items-center">
        <CopyIcon
          className={cn(layer, copied ? "scale-75 opacity-0 blur-[2px]" : "scale-100 opacity-100")}
        />
        <CheckIcon
          className={cn(layer, copied ? "scale-100 opacity-100" : "scale-75 opacity-0 blur-[2px]")}
        />
      </span>
      Copy as Markdown
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </Button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Blocks
 * -----------------------------------------------------------------------------------------------*/

function ReportBlock({
  block,
  ctx,
  caret,
}: {
  block: ResearchReportBlock
  ctx: InlineContext
  caret: React.ReactNode
}) {
  if (typeof block === "string" || block.type === "p") {
    const text = typeof block === "string" ? block : block.text
    return (
      <p className="text-pretty">
        {renderInline(text, ctx)}
        {caret}
      </p>
    )
  }
  switch (block.type) {
    case "h3":
      return (
        <h3 className="chatcn-text-16 text-chatcn-fg mt-8 font-semibold text-balance">
          {block.text}
          {caret}
        </h3>
      )
    case "list": {
      const List = block.ordered ? "ol" : "ul"
      return (
        <List
          className={cn(
            "flex flex-col gap-2 ps-6",
            block.ordered
              ? "marker:text-chatcn-fg-subtle list-decimal marker:tabular-nums"
              : "marker:text-chatcn-fg-faint list-disc",
          )}
        >
          {block.items.map((item, i) => (
            <li key={i} className="ps-1 text-pretty">
              {renderInline(item, ctx)}
              {i === block.items.length - 1 ? caret : null}
            </li>
          ))}
        </List>
      )
    }
    case "quote":
      return (
        <figure className="border-chatcn-border-strong border-s-2 ps-5">
          <blockquote className="text-chatcn-fg text-pretty [hanging-punctuation:first]">
            {renderInline(block.text, ctx)}
            {block.cite ? null : caret}
          </blockquote>
          {block.cite ? (
            <figcaption className="chatcn-text-13 text-chatcn-fg-subtle mt-2">
              {renderInline(block.cite, ctx)}
              {caret}
            </figcaption>
          ) : null}
        </figure>
      )
    case "table":
      return (
        <figure className="chatcn-scroll -mx-1 overflow-x-auto px-1">
          <table className="chatcn-text-14 w-full border-collapse text-start tabular-nums">
            {block.caption ? (
              <caption className="chatcn-text-13 text-chatcn-fg-subtle mb-2 text-start">
                {block.caption}
              </caption>
            ) : null}
            <thead>
              <tr className="border-chatcn-border-strong border-b">
                {block.head.map((h) => (
                  <th
                    key={h}
                    scope="col"
                    className="chatcn-text-13 text-chatcn-fg-muted py-2 pe-4 text-start align-bottom font-medium last:pe-0"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-chatcn-border border-b last:border-b-0">
                  {row.map((cell, c) => (
                    <td
                      key={c}
                      className={cn(
                        "py-2.5 pe-4 align-top text-pretty last:pe-0",
                        c === 0 ? "text-chatcn-fg font-medium" : "text-chatcn-fg-muted",
                      )}
                    >
                      {renderInline(cell, ctx)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {caret}
        </figure>
      )
    case "node":
      return <div>{block.node}</div>
  }
}

/* -------------------------------------------------------------------------------------------------
 * ResearchReport
 * -----------------------------------------------------------------------------------------------*/

/**
 * A long research report built for reading: a 68ch measure, prose at 16/26, a sticky table of
 * contents that follows the reader, superscript citations that preview on hover and jump to the
 * numbered sources on click, the reading time, and Copy as Markdown and Download.
 */
function ResearchReport({
  title,
  dek,
  sections,
  sources,
  date,
  sourcesRead,
  streaming = false,
  density = "comfortable",
  toc = true,
  actions,
  filename,
  onCopyMarkdown,
  onDownload,
  wordsPerMinute = 230,
  className,
  ...props
}: ResearchReportProps) {
  const uid = React.useId().replace(/:/g, "")
  const rootRef = React.useRef<HTMLElement>(null)
  const sectionDomId = (id: string) => `${uid}-${id}`
  const sourcesId = `${uid}-sources`
  const ids = React.useMemo(
    () => [
      ...sections.map((s) => s.id),
      ...(sources.length > 0 && !streaming ? ["__sources"] : []),
    ],
    [sections, sources.length, streaming],
  )
  const getElement = React.useCallback(
    (id: string) => document.getElementById(id === "__sources" ? sourcesId : sectionDomId(id)),
    [uid, sourcesId],
  )
  const { activeId, setActiveId } = useChatcnResearchToc({ ids, getElement, enabled: toc })
  const [flash, setFlash] = React.useState<number>()

  React.useEffect(() => {
    if (flash === undefined) return
    const id = window.setTimeout(() => setFlash(undefined), 1600)
    return () => window.clearTimeout(id)
  }, [flash])

  const words = React.useMemo(() => countWords(sections, dek), [sections, dek])
  const minutes = Math.max(1, Math.round(words / wordsPerMinute))
  const markdown = () => researchReportToMarkdown({ title, dek, sections, sources })

  const reduced = () =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

  /** Smooth for pointers, instant for keyboard and reduced motion. */
  const jumpTo = (el: HTMLElement | null, keyboard: boolean) => {
    if (!el) return
    el.scrollIntoView({ behavior: keyboard || reduced() ? "auto" : "smooth", block: "start" })
    el.focus({ preventScroll: true })
  }

  const ctx: InlineContext = {
    sources,
    onCite: (index, event) => {
      // Modified clicks still open the source in a new tab.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
      event.preventDefault()
      const el = document.getElementById(`${uid}-source-${index}`)
      jumpTo(el, event.detail === 0)
      setFlash(index)
    },
  }

  const lastSection = sections.length - 1
  const caretFor = (s: number, b: number, count: number) =>
    streaming && s === lastSection && b === count - 1 ? (
      <StreamingCaret activity={sections} />
    ) : null

  const prose = density === "comfortable" ? "chatcn-text-16 leading-[1.625rem]" : "chatcn-text-15"

  const tocItems = [
    ...sections.map((s) => ({ id: s.id, title: s.title })),
    ...(sources.length > 0 && !streaming ? [{ id: "__sources", title: "Sources" }] : []),
  ]

  return (
    <article
      ref={rootRef}
      data-slot="research-report"
      data-streaming={streaming || undefined}
      aria-busy={streaming || undefined}
      className={cn("text-chatcn-fg @container min-w-0", className)}
      {...props}
    >
      <div
        className={cn(
          "grid min-w-0 grid-cols-1 gap-x-10",
          toc && "@3xl:grid-cols-[11rem_minmax(0,1fr)]",
        )}
      >
        {toc ? (
          <nav
            aria-label="Contents"
            data-slot="research-report-toc"
            className="sticky top-8 hidden self-start @3xl:block"
          >
            <p className="chatcn-text-12 text-chatcn-fg-subtle mb-3 font-medium">Contents</p>
            <ol className="flex flex-col">
              {tocItems.map((item) => {
                const active = item.id === activeId
                return (
                  <li
                    key={item.id}
                    className="ease-chatcn-out-soft transition-opacity duration-150 starting:opacity-0"
                  >
                    <a
                      href={`#${item.id === "__sources" ? sourcesId : sectionDomId(item.id)}`}
                      aria-current={active ? "location" : undefined}
                      onClick={(event) => {
                        event.preventDefault()
                        setActiveId(item.id)
                        jumpTo(getElement(item.id), event.detail === 0)
                      }}
                      className={cn(
                        "chatcn-focus chatcn-text-13 -ms-px block border-s py-1.5 ps-3 text-pretty",
                        "ease-chatcn-standard transition-[color,border-color] duration-150",
                        active
                          ? "border-chatcn-accent text-chatcn-fg font-medium"
                          : "border-chatcn-border text-chatcn-fg-subtle hover:text-chatcn-fg-muted hover:border-chatcn-border-strong",
                      )}
                    >
                      {item.title}
                    </a>
                  </li>
                )
              })}
            </ol>
          </nav>
        ) : null}

        <div className="max-w-[68ch] min-w-0">
          <header className="flex flex-col gap-4 pb-2">
            <h1 className="chatcn-text-32 text-chatcn-fg font-semibold text-balance">{title}</h1>
            {dek ? (
              <p className="chatcn-text-18 text-chatcn-fg-muted text-pretty">
                {renderInline(dek, ctx)}
              </p>
            ) : null}
            <div className="border-chatcn-border mt-2 flex flex-wrap items-center gap-x-4 gap-y-3 border-y py-3">
              <p className="chatcn-text-13 text-chatcn-fg-subtle me-auto flex flex-wrap gap-x-1.5 tabular-nums">
                <span>{streaming ? "Writing" : `${minutes} min read`}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {sources.length} {sources.length === 1 ? "source" : "sources"} cited
                  {sourcesRead && sourcesRead > sources.length ? ` of ${sourcesRead} read` : ""}
                </span>
                {date ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{date}</span>
                  </>
                ) : null}
              </p>
              <div className="flex items-center gap-1.5">
                <CopyMarkdownButton getValue={markdown} onCopy={onCopyMarkdown} />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={streaming}
                  className="pointer-coarse:h-11"
                  onClick={() => {
                    const md = markdown()
                    if (onDownload) return onDownload(md)
                    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }))
                    const a = document.createElement("a")
                    a.href = url
                    a.download = `${filename ?? slugify(title)}.md`
                    a.click()
                    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
                  }}
                >
                  <DownloadIcon />
                  Download
                </Button>
                {actions}
              </div>
            </div>
          </header>

          <div className={cn(prose, "text-chatcn-fg")}>
            {sections.map((section, s) => (
              <section
                key={section.id}
                aria-labelledby={sectionDomId(section.id)}
                className="ease-chatcn-out-soft transition-opacity duration-150 starting:opacity-0"
              >
                <h2
                  id={sectionDomId(section.id)}
                  tabIndex={-1}
                  className="chatcn-text-20 text-chatcn-fg mt-10 mb-4 scroll-mt-8 font-semibold text-balance outline-none"
                >
                  {section.title}
                </h2>
                <div className="flex flex-col gap-5">
                  {section.blocks.map((block, b) => (
                    <ReportBlock
                      key={b}
                      block={block}
                      ctx={ctx}
                      caret={caretFor(s, b, section.blocks.length)}
                    />
                  ))}
                  {streaming && s === lastSection && section.blocks.length === 0 ? (
                    <p>
                      <StreamingCaret status="waiting" />
                    </p>
                  ) : null}
                </div>
              </section>
            ))}
          </div>

          {sources.length > 0 && !streaming ? (
            <section aria-labelledby={sourcesId} className="mt-12">
              <h2
                id={sourcesId}
                tabIndex={-1}
                className="chatcn-text-20 text-chatcn-fg mb-3 scroll-mt-8 font-semibold outline-none"
              >
                Sources
              </h2>
              <ol className="flex flex-col">
                {sources.map((source, i) => {
                  const n = i + 1
                  const domain = source.domain ?? getSourceDomain(source.url)
                  return (
                    <li key={source.id ?? source.url}>
                      <a
                        id={`${uid}-source-${n}`}
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        data-flash={flash === n || undefined}
                        className={cn(
                          "chatcn-focus rounded-chatcn-md -mx-2 grid scroll-mt-8 grid-cols-[1.5rem_1fr] gap-x-2 px-2 py-2.5",
                          "ease-chatcn-standard transition-colors duration-150",
                          "hover:bg-chatcn-fill-hover data-[flash]:bg-chatcn-fill-active",
                        )}
                      >
                        <span className="chatcn-text-13 text-chatcn-fg-subtle pt-px text-end font-medium tabular-nums">
                          {n}
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="chatcn-text-14 text-chatcn-fg font-medium text-pretty">
                            {source.title ?? domain}
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <SourceTile source={source} className="size-4" />
                            <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
                              {source.byline ? `${source.byline} · ${domain}` : domain}
                            </span>
                          </span>
                        </span>
                      </a>
                    </li>
                  )
                })}
              </ol>
            </section>
          ) : null}
        </div>
      </div>
    </article>
  )
}

export type {
  ResearchReportBlock,
  ResearchReportInline,
  ResearchReportProps,
  ResearchReportSection,
  ResearchReportSource,
}
export { ResearchReport, researchReportToMarkdown }
