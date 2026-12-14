"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Conversation, ConversationContent } from "@/components/ui/chatcn/conversation"
import { EmptyState } from "@/components/ui/chatcn/empty-state"
import { Markdown } from "@/components/ui/chatcn/markdown"
import { Message, MessageContent } from "@/components/ui/chatcn/message"
import { type MessagePartComponents, MessageParts } from "@/components/ui/chatcn/message-parts"
import {
  type ComposerMode,
  composerModes,
  ModeChips,
  ModeSwitcher,
  modePlaceholder,
} from "@/components/ui/chatcn/mode-switcher"
import {
  PromptInput,
  PromptInputActions,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from "@/components/ui/chatcn/prompt-input"
import { Reasoning, reasoningPropsFromPart } from "@/components/ui/chatcn/reasoning"
import {
  type ResearchActivity,
  type ResearchCurrent,
  type ResearchPhase,
  type ResearchPlanStep,
  ResearchProgress,
  type ResearchStatus,
} from "@/components/ui/chatcn/research-progress"
import {
  ResearchReport,
  type ResearchReportBlock,
  type ResearchReportSection,
  type ResearchReportSource,
} from "@/components/ui/chatcn/research-report"
import { ResizableGroup, ResizableHandle, ResizablePanel } from "@/components/ui/chatcn/resizable"
import { ScrollToBottom } from "@/components/ui/chatcn/scroll-to-bottom"
import { type SearchResult, SearchResults } from "@/components/ui/chatcn/search-results"
import { getSourceDomain, SourceTile } from "@/components/ui/chatcn/sources"
import { Suggestion, Suggestions } from "@/components/ui/chatcn/suggestions"
import {
  pickNumber,
  pickString,
  renderToolPart,
  type ToolRendererMap,
} from "@/components/ui/chatcn/tool-fallback"
import { webSearchResultsFrom } from "@/components/ui/chatcn/tool-web-search"
import { TooltipProvider } from "@/components/ui/chatcn/tooltip"
import { formatChatcnDuration, useChatcnElapsed } from "@/hooks/use-chatcn-elapsed"
import { ArrowRightIcon, FileTextIcon, PlusIcon } from "@/lib/chatcn-icons"
import {
  type ChatcnActions,
  type ChatcnDataPart,
  type ChatcnMessage,
  type ChatcnPart,
  type ChatcnSourceUrlPart,
  type ChatcnTextPart,
  type ChatcnToolPart,
  getToolName,
  isTerminalToolState,
  isToolPart,
} from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** Request status, identical to AI SDK `useChat().status`. */
type ResearchAgentStatus = "ready" | "submitted" | "streaming" | "error"

/** What a research tool does: search the web or read a page. */
type ResearchToolKind = "search" | "read"

/** One web search the agent ran, with its results so far. */
interface ResearchSearch {
  id: string
  query: string
  results: SearchResult[]
  /** Total matches reported by the search API. */
  total?: number
  durationMs?: number
  state: "running" | "done" | "error"
  error?: string
}

/** One page the agent opened. */
interface ResearchRead {
  id: string
  url: string
  title?: string
  state: "running" | "done" | "error"
}

/** A source found during the run, with what happened to it. */
interface ResearchAgentSource extends ResearchReportSource {
  /** The agent opened and read the page. */
  read?: boolean
  /** Citation number in the report, starting at 1. */
  cited?: number
}

/**
 * Data of a `data-research-plan` part. Stream updates by replacing `data`, the way AI SDK
 * reconciles data parts by `id`.
 */
interface ResearchPlanData {
  /** A short name for the topic, for the header and the progress card. Defaults to the question. */
  title?: string
  steps: ResearchPlanStep[]
}

/**
 * Data of a `data-research-report` part. `markdown` grows while the agent writes: `#` title,
 * a first paragraph as the dek, `##` sections, `###`, lists, `>` quotes and pipe tables.
 * Citations are `[1]` or `[1, 3]` and number into `sources`.
 */
interface ResearchReportData {
  title?: string
  markdown: string
  /** Cited source URLs in citation order. Defaults to every source in the order found. */
  sources?: string[]
  state?: "streaming" | "done"
  /** Shown in the report meta line, for example "Oct 21, 2026". */
  date?: string
}

/** The report, ready for `ResearchReport`. */
interface ResearchAgentReport {
  title: string
  dek?: string
  sections: ResearchReportSection[]
  sources: ResearchReportSource[]
  streaming: boolean
  date?: string
}

/** Everything the block shows, derived from the messages by `researchFromMessages`. */
interface ResearchState {
  /** The question being researched: the last user message. */
  question: string
  /** Short name of the topic from the plan, when the agent gave one. */
  topic?: string
  status: ResearchStatus
  phase: ResearchPhase
  plan: ResearchPlanStep[]
  current?: ResearchCurrent
  activity: ResearchActivity[]
  searches: ResearchSearch[]
  reads: ResearchRead[]
  sources: ResearchAgentSource[]
  report?: ResearchAgentReport
  sourcesFound: number
  sourcesRead: number
}

type ResearchView = "search" | "report" | "sources"

interface ResearchAgentSuggestion {
  label: string
  /** The full prompt, when it differs from the label. */
  prompt?: string
  icon?: React.ReactNode
}

interface ResearchAgentProps extends Omit<React.ComponentProps<"div">, "title"> {
  messages: ChatcnMessage[]
  /** Same values as `useChat().status`. */
  status?: ResearchAgentStatus
  /** Shown in the progress card when the run fails. Say how to fix it. */
  error?: Error | null
  /** `send`, `stop`, `approve` and `deny`. Missing actions hide their controls. */
  actions?: ChatcnActions
  /**
   * Called on send with the active composer modes, so the request can turn deep research on or
   * off. Without it, `actions.send` gets the text.
   */
  onSend?: (text: string, options: { modes: string[] }) => void
  /** Overrides for anything derived from `messages`, such as a plan kept outside the thread. */
  research?: Partial<ResearchState>
  /** Header title. Defaults to the report title, then the question. */
  title?: React.ReactNode
  /** Extra controls at the end of the header. */
  headerActions?: React.ReactNode
  onNewResearch?: () => void
  /** Composer modes. Defaults to the chatcn four. */
  modes?: ComposerMode[]
  /** Active modes, controlled. */
  activeModes?: string[]
  /** Active modes at start. Defaults to deep research on. */
  defaultActiveModes?: string[]
  onActiveModesChange?: (modes: string[]) => void
  /** Composer placeholder when no mode sets one. */
  placeholder?: string
  emptyTitle?: React.ReactNode
  emptyDescription?: React.ReactNode
  /** Up to four starters on the empty state. Picking one sends it. */
  suggestions?: (string | ResearchAgentSuggestion)[]
  /** Tool names that count as searches or reads. Merged over the defaults. */
  toolKinds?: Record<string, ResearchToolKind>
  /** Renderers for any other tool the agent calls. Unknown tools fall back. */
  toolRenderers?: ToolRendererMap
  /** Epoch ms when the run started. Measured when omitted. */
  startedAt?: number
  /** Final run time. Measured when omitted. */
  durationMs?: number
  /** Workspace view, controlled. Defaults to following the run: results, then the report. */
  view?: ResearchView
  onViewChange?: (view: ResearchView) => void
  /** Fill the viewport. Otherwise the block fills its parent: give the parent a height. */
  fullHeight?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Derivation
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

/** Tool names chatcn reads as research steps. Pass `toolKinds` to add yours. */
const researchToolKinds: Record<string, ResearchToolKind> = {
  web_search: "search",
  search_web: "search",
  google_search: "search",
  brave_search: "search",
  search: "search",
  web_fetch: "read",
  fetch_url: "read",
  fetch: "read",
  browse: "read",
  read_url: "read",
  open_url: "read",
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function slug(text: string) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  )
}

function splitRow(line: string) {
  const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|")
  return cells.map((c) => c.trim())
}

/**
 * Parses report Markdown into `ResearchReport` sections. Tolerant of a document that is still
 * being written: a half-typed line simply renders as it is.
 */
function parseReportMarkdown(markdown: string): {
  title?: string
  dek?: string
  sections: ResearchReportSection[]
} {
  let title: string | undefined
  const dek: string[] = []
  const sections: ResearchReportSection[] = []
  let section: ResearchReportSection | null = null
  let para: string[] = []
  let list: { items: string[]; ordered: boolean } | null = null
  let table: { head: string[]; rows: string[][] } | null = null
  let quote: string[] = []

  const push = (block: ResearchReportBlock) => {
    if (section) section.blocks.push(block)
    else if (typeof block === "object" && block.type === "p") dek.push(block.text)
  }
  const flush = () => {
    if (para.length) push({ type: "p", text: para.join(" ") })
    if (list) push({ type: "list", items: list.items, ordered: list.ordered })
    if (table) push({ type: "table", head: table.head, rows: table.rows })
    if (quote.length) push({ type: "quote", text: quote.join(" ") })
    para = []
    list = null
    table = null
    quote = []
  }

  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd()
    const trimmed = line.trim()
    if (!trimmed) {
      flush()
      continue
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed)
    if (heading) {
      flush()
      const level = heading[1]?.length ?? 1
      const text = heading[2] ?? ""
      if (level === 1) title = text
      else if (level === 2) {
        section = { id: `${slug(text)}-${sections.length}`, title: text, blocks: [] }
        sections.push(section)
      } else push({ type: "h3", text })
      continue
    }
    const bullet = /^(?:[-*]|(\d+)\.)\s+(.*)$/.exec(trimmed)
    if (bullet) {
      if (para.length || table || quote.length) flush()
      const ordered = bullet[1] !== undefined
      if (!list || list.ordered !== ordered) {
        flush()
        list = { items: [], ordered }
      }
      list.items.push(bullet[2] ?? "")
      continue
    }
    if (trimmed.startsWith("|")) {
      if (!table) {
        flush()
        table = { head: splitRow(trimmed), rows: [] }
      } else if (!/^\|?[\s:|-]+\|?$/.test(trimmed)) table.rows.push(splitRow(trimmed))
      continue
    }
    if (trimmed.startsWith(">")) {
      if (!quote.length) flush()
      quote.push(trimmed.replace(/^>\s?/, ""))
      continue
    }
    if (list || table || quote.length) flush()
    para.push(trimmed)
  }
  flush()
  return { title, dek: dek.length ? dek.join(" ") : undefined, sections }
}

function textOf(message: ChatcnMessage) {
  return message.parts
    .filter((p): p is ChatcnTextPart => p.type === "text")
    .map((p) => p.text)
    .join("\n\n")
    .trim()
}

function dataOf<T>(parts: ChatcnPart[], type: string): T | undefined {
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]
    if (part?.type === type) return (part as ChatcnDataPart<T>).data
  }
  return undefined
}

function toolState(part: ChatcnToolPart): "running" | "done" | "error" {
  if (part.state === "output-error" || part.state === "output-denied") return "error"
  return isTerminalToolState(part.state) && !part.preliminary ? "done" : "running"
}

/**
 * Reads a research run out of the messages of its latest turn:
 * - web search tool calls become searches, their results become sources,
 * - page fetches become reads,
 * - `source-url` parts add sources,
 * - a `data-research-plan` part gives the plan, a `data-research-report` part the report.
 */
function researchFromMessages(
  messages: ChatcnMessage[],
  options: {
    busy?: boolean
    failed?: boolean
    toolKinds?: Record<string, ResearchToolKind>
  } = {},
): ResearchState {
  const kinds = { ...researchToolKinds, ...options.toolKinds }
  const lastUser = messages.findLastIndex((m) => m.role === "user")
  const question = lastUser >= 0 ? textOf(messages[lastUser] as ChatcnMessage) : ""
  // Research of earlier turns stays in the thread; the workspace shows the latest run that has one.
  let turn = messages.slice(lastUser + 1)
  const hasResearch = (list: ChatcnMessage[]) =>
    list.some((m) =>
      m.parts.some(
        (p) =>
          p.type === "data-research-plan" ||
          p.type === "data-research-report" ||
          (isToolPart(p) && kinds[getToolName(p)] !== undefined),
      ),
    )
  if (!hasResearch(turn)) {
    // A follow-up without research: keep showing the last run.
    for (let i = lastUser - 1; i >= 0; i--) {
      if (messages[i]?.role !== "user") continue
      const earlier = messages.slice(
        i + 1,
        messages.findIndex((m, j) => j > i && m.role === "user"),
      )
      if (hasResearch(earlier)) {
        turn = earlier
        break
      }
    }
  }
  const parts = turn.flatMap((m) => m.parts)

  const searches: ResearchSearch[] = []
  const reads: ResearchRead[] = []
  const activity: ResearchActivity[] = []
  const byUrl = new Map<string, ResearchAgentSource>()
  const addSource = (source: ResearchAgentSource) => {
    const known = byUrl.get(source.url)
    if (known) {
      byUrl.set(source.url, {
        ...known,
        title: known.title ?? source.title,
        snippet: known.snippet ?? source.snippet,
        byline: known.byline ?? source.byline,
        read: known.read || source.read,
      })
    } else byUrl.set(source.url, source)
  }

  let currentTool: { kind: ResearchToolKind; part: ChatcnToolPart } | undefined
  for (const part of parts) {
    if (part.type === "source-url") {
      const p = part as ChatcnSourceUrlPart
      addSource({ id: p.sourceId, url: p.url, title: p.title })
      continue
    }
    if (!isToolPart(part)) continue
    const kind = kinds[getToolName(part)]
    if (!kind) continue
    const state = toolState(part)
    if (state === "running") currentTool = { kind, part }
    if (kind === "search") {
      const query = pickString(part.input, "query", "q", "search") ?? ""
      const raw = Array.isArray(part.output)
        ? part.output
        : ((part.output as { results?: unknown[] } | undefined)?.results ?? [])
      const results: SearchResult[] = webSearchResultsFrom(part.output).map((r, i) => ({
        url: r.url,
        title: r.title ?? getSourceDomain(r.url),
        snippet: r.snippet,
        favicon: r.favicon,
        site: pickString(raw[i], "site", "source", "publisher"),
        date: pickString(raw[i], "date", "published", "publishedAt"),
      }))
      for (const r of results)
        addSource({ url: r.url, title: r.title, snippet: r.snippet, byline: r.site })
      searches.push({
        id: part.toolCallId,
        query,
        results,
        total: pickNumber(part.output, "total", "totalResults"),
        durationMs: pickNumber(part.output, "durationMs", "duration"),
        state,
        error: part.errorText,
      })
      if (query) activity.push({ id: part.toolCallId, kind: "search", text: query })
    } else {
      const url = pickString(part.input, "url", "href") ?? pickString(part.output, "url")
      if (!url) continue
      const title = pickString(part.output, "title")
      reads.push({ id: part.toolCallId, url, title, state })
      addSource({ url, title, read: state === "done" })
      activity.push({
        id: part.toolCallId,
        kind: "read",
        text: title ?? byUrl.get(url)?.title ?? getSourceDomain(url),
        url,
      })
    }
  }

  const planData = dataOf<ResearchPlanData>(parts, "data-research-plan")
  const plan = planData?.steps ?? []
  const reportData = dataOf<ResearchReportData>(parts, "data-research-report")
  let report: ResearchAgentReport | undefined
  const sources = [...byUrl.values()]
  if (reportData) {
    const parsed = parseReportMarkdown(reportData.markdown)
    const cited = reportData.sources
      ? reportData.sources.map((url) => byUrl.get(url) ?? { url })
      : sources
    cited.forEach((source, i) => {
      const known = byUrl.get(source.url)
      if (known) known.cited = i + 1
    })
    report = {
      title: reportData.title ?? parsed.title ?? question,
      dek: parsed.dek,
      sections: parsed.sections,
      sources: cited.map(({ read: _r, cited: _c, ...s }) => s),
      streaming: reportData.state !== "done",
      date: reportData.date,
    }
  }

  const busy = options.busy ?? false
  const status: ResearchStatus =
    report && !report.streaming
      ? "complete"
      : options.failed
        ? "failed"
        : busy
          ? "running"
          : "cancelled"
  const phase: ResearchPhase = report
    ? "writing"
    : currentTool
      ? currentTool.kind === "search"
        ? "searching"
        : "reading"
      : reads.length
        ? "reading"
        : searches.length
          ? "searching"
          : "planning"

  let current: ResearchCurrent | undefined
  if (report?.streaming) {
    const last = report.sections.at(-1)
    current = { kind: "write", text: last?.title ?? report.title }
  } else if (currentTool?.kind === "search") {
    current = { kind: "search", text: pickString(currentTool.part.input, "query", "q") ?? "" }
  } else if (currentTool) {
    const url = pickString(currentTool.part.input, "url", "href")
    current = {
      kind: "read",
      text: (url && byUrl.get(url)?.title) || (url ? getSourceDomain(url) : "a page"),
      url,
    }
  } else if (plan.length) {
    const active = plan.find((s) => s.status === "active")
    if (active && typeof active.title === "string") current = { kind: "plan", text: active.title }
  }

  return {
    question,
    topic: planData?.title,
    status,
    phase,
    plan,
    current,
    activity,
    searches,
    reads,
    sources: [...byUrl.values()],
    report,
    sourcesFound: byUrl.size,
    sourcesRead: reads.filter((r) => r.state === "done").length,
  }
}

/** True for tool parts that the progress card and the workspace already show. */
function isResearchToolPart(part: ChatcnPart, kinds: Record<string, ResearchToolKind>) {
  return isToolPart(part) && kinds[getToolName(part)] !== undefined
}

/** Width of the block, so it lays out by its own size: the docs column, a sheet or a page. */
function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = React.useState<number>()
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/* -------------------------------------------------------------------------------------------------
 * Context for part renderers
 * -----------------------------------------------------------------------------------------------*/

interface ResearchContextValue {
  research: ResearchState
  startedAt?: number
  durationMs?: number
  error?: Error | null
  renderers: ToolRendererMap
  actions: ChatcnActions
  openReport: () => void
}

const ResearchContext = React.createContext<ResearchContextValue | null>(null)

function useResearchContext() {
  const ctx = React.useContext(ResearchContext)
  if (!ctx) throw new Error("Research parts must be rendered inside ResearchAgent.")
  return ctx
}

function PlanPart() {
  const { research, startedAt, durationMs, error, actions, openReport } = useResearchContext()
  const r = research
  const cited = r.report?.sources.length ?? 0
  return (
    <ResearchProgress
      className="my-1 w-full"
      title={r.topic ?? (r.question || "Research")}
      status={r.status}
      phase={r.phase}
      plan={r.plan}
      sourcesRead={r.sourcesRead}
      sourcesFound={r.sourcesFound}
      current={r.current}
      activity={r.activity}
      startedAt={startedAt}
      durationMs={durationMs}
      error={
        error?.message ?? "The run stopped before the report was written. Retry to start again."
      }
      summary={`Read ${plural(r.sourcesRead, "source")} and cited ${cited}.`}
      onCancel={actions.stop}
      onOpenReport={r.report ? openReport : undefined}
    />
  )
}

function ReportPart() {
  const { research, openReport } = useResearchContext()
  const report = research.report
  if (!report) return null
  // Same count as the report's own reading time, so the two never disagree.
  const blockText = (b: ResearchReportBlock): string =>
    typeof b === "string"
      ? b
      : b.type === "list"
        ? b.items.join(" ")
        : b.type === "table"
          ? [...b.head, ...b.rows.flat()].join(" ")
          : b.type === "node"
            ? (b.markdown ?? "")
            : b.text
  const words = `${report.dek ?? ""} ${report.sections
    .map((s) => `${s.title} ${s.blocks.map(blockText).join(" ")}`)
    .join(" ")}`
    .replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, "")
    .split(/\s+/)
    .filter(Boolean).length
  return (
    <button
      type="button"
      onClick={openReport}
      data-slot="research-agent-report-link"
      className={cn(
        "chatcn-focus group/report rounded-chatcn-lg shadow-chatcn-border flex w-full min-w-0 items-center gap-3 px-3.5 py-3 text-start",
        "ease-chatcn-standard hover:bg-chatcn-fill-hover transition-colors duration-150 pointer-coarse:min-h-11",
      )}
    >
      <span className="text-chatcn-fg-muted grid size-8 shrink-0 place-items-center [&_svg]:size-4">
        <FileTextIcon />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="chatcn-text-14 text-chatcn-fg truncate font-medium">{report.title}</span>
        <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
          {report.streaming
            ? `Writing, ${plural(report.sections.length, "section")} so far`
            : `${Math.max(1, Math.round(words / 230))}${NBSP}min read · ${plural(report.sources.length, "source")} cited`}
        </span>
      </span>
      <ArrowRightIcon className="text-chatcn-fg-subtle ease-chatcn-out size-4 shrink-0 transition-transform duration-150 group-hover/report:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover/report:-translate-x-0.5" />
    </button>
  )
}

const ResearchTool: MessagePartComponents["tool"] = ({ part, stopped }) => {
  const { renderers, actions } = useResearchContext()
  return renderToolPart(part, renderers, {
    stopped,
    variant: "inline",
    onApprove: actions.approve ? (id, scope) => void actions.approve?.(id, { scope }) : undefined,
    onDeny: actions.deny ? (id, reason) => void actions.deny?.(id, reason) : undefined,
  })
}

const ResearchReasoning: MessagePartComponents["reasoning"] = ({ part, streaming }) => (
  <Reasoning
    {...reasoningPropsFromPart(part)}
    state={streaming ? "streaming" : "done"}
    className="-mx-2"
  />
)

const partComponents: Partial<MessagePartComponents> = {
  tool: ResearchTool,
  reasoning: ResearchReasoning,
  "data-research-plan": PlanPart,
  "data-research-report": ReportPart,
}

const renderMarkdown = (text: string, { streaming }: { streaming: boolean }) => (
  <Markdown streaming={streaming}>{text}</Markdown>
)

/* -------------------------------------------------------------------------------------------------
 * Tabs
 * -----------------------------------------------------------------------------------------------*/

interface TabItem<T extends string> {
  id: T
  label: string
  count?: number
  /** A quiet dot: something new arrived on a tab that is not showing. */
  fresh?: boolean
}

function TabBar<T extends string>({
  items,
  value,
  onValueChange,
  label,
  idPrefix,
  className,
}: {
  items: TabItem<T>[]
  value: T
  onValueChange: (value: T) => void
  label: string
  idPrefix: string
  className?: string
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const step =
      event.key === "ArrowRight" ? (rtl ? -1 : 1) : event.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0
    let next = index
    if (step) next = (index + step + items.length) % items.length
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = items.length - 1
    else return
    event.preventDefault()
    const item = items[next]
    if (!item) return
    onValueChange(item.id)
    refs.current[next]?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex min-w-0 items-center gap-0.5", className)}
    >
      {items.map((item, i) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(item.id)}
            onKeyDown={(event) => onKeyDown(event, i)}
            className={cn(
              "chatcn-focus rounded-chatcn-sm chatcn-text-13 relative inline-flex h-7 min-w-0 items-center gap-1.5 px-2.5 whitespace-nowrap",
              "ease-chatcn-standard transition-[color,background-color] duration-150 pointer-coarse:h-11",
              selected
                ? "bg-chatcn-fill text-chatcn-fg font-medium"
                : "text-chatcn-fg-subtle hover:text-chatcn-fg",
            )}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 ? (
              <span className="text-chatcn-fg-subtle font-normal tabular-nums">{item.count}</span>
            ) : null}
            {item.fresh && !selected ? (
              <span aria-hidden="true" className="bg-chatcn-fg size-1.5 rounded-full" />
            ) : null}
            {item.fresh && !selected ? <span className="sr-only">, updated</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Workspace views
 * -----------------------------------------------------------------------------------------------*/

function WorkspaceScroll({
  label,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { label: string }) {
  return (
    <div
      role="tabpanel"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll areas must be reachable by keyboard
      tabIndex={0}
      className={cn(
        "chatcn-focus chatcn-scroll min-h-0 flex-1 overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function Placeholder({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-1.5 px-6 py-24 text-center">
      <p className="chatcn-text-14 text-chatcn-fg font-medium">{title}</p>
      <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{children}</p>
    </div>
  )
}

function SearchView({ searches }: { searches: ResearchSearch[] }) {
  if (searches.length === 0) {
    return (
      <Placeholder title="No searches yet">
        Each search the agent runs shows up here with its results as they arrive.
      </Placeholder>
    )
  }
  // Newest first: the live search is always at the top, older ones settle below.
  const list = [...searches].reverse()
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-10 px-5 py-6 @3xl/research-agent:px-8 @3xl/research-agent:py-8">
      {list.map((s) => (
        <SearchResults
          key={s.id}
          query={s.query}
          results={s.results}
          total={s.total}
          durationMs={s.state === "done" ? s.durationMs : undefined}
          loading={s.state === "running" && s.results.length === 0}
          error={s.state === "error" ? (s.error ?? "This search failed.") : undefined}
          className="ease-chatcn-out-soft transition-opacity duration-150 starting:opacity-0"
        />
      ))}
    </div>
  )
}

type SourceFilter = "all" | "read" | "cited"

function SourcesView({ sources }: { sources: ResearchAgentSource[] }) {
  const [filter, setFilter] = React.useState<SourceFilter>("all")
  if (sources.length === 0) {
    return (
      <Placeholder title="No sources yet">
        Sources collect here as the agent finds them, marked once read and once cited.
      </Placeholder>
    )
  }
  const read = sources.filter((s) => s.read).length
  const cited = sources.filter((s) => s.cited).length
  const shown = sources.filter((s) =>
    filter === "read" ? s.read : filter === "cited" ? s.cited : true,
  )
  const filters: { id: SourceFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: sources.length },
    { id: "read", label: "Read", count: read },
    { id: "cited", label: "Cited", count: cited },
  ]
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-6 @3xl/research-agent:px-8 @3xl/research-agent:py-8">
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to a filter bar */}
      <div role="group" aria-label="Filter sources" className="flex items-center gap-1">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "chatcn-focus chatcn-press chatcn-text-13 inline-flex h-7 items-center gap-1.5 rounded-full px-3 pointer-coarse:h-11",
              "ease-chatcn-standard transition-[color,background-color,box-shadow,scale] duration-150",
              filter === f.id
                ? "bg-chatcn-fg text-chatcn-bg"
                : "text-chatcn-fg-muted hover:text-chatcn-fg shadow-[inset_0_0_0_1px_var(--chatcn-border)]",
            )}
          >
            {f.label}
            <span className="tabular-nums opacity-70">{f.count}</span>
          </button>
        ))}
      </div>
      <ol className="flex flex-col">
        {shown.map((source) => {
          const domain = source.domain ?? getSourceDomain(source.url)
          return (
            <li key={source.url}>
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  "chatcn-focus rounded-chatcn-md -mx-2 grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 px-2 py-2.5",
                  "ease-chatcn-standard hover:bg-chatcn-fill-hover transition-colors duration-150",
                )}
              >
                <SourceTile source={source} className="mt-0.5 size-5" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="chatcn-text-14 text-chatcn-fg truncate font-medium">
                    {source.title ?? domain}
                  </span>
                  <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
                    {source.byline ? `${source.byline} · ${domain}` : domain}
                  </span>
                  {source.snippet ? (
                    <span className="chatcn-text-13 text-chatcn-fg-muted mt-0.5 line-clamp-2 text-pretty">
                      {source.snippet}
                    </span>
                  ) : null}
                </span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle mt-0.5 shrink-0 tabular-nums">
                  {source.cited ? (
                    <span className="text-chatcn-fg font-medium">Cited [{source.cited}]</span>
                  ) : source.read ? (
                    "Read"
                  ) : (
                    "Found"
                  )}
                </span>
              </a>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function ReportView({
  report,
  sourcesRead,
  status,
}: {
  report?: ResearchAgentReport
  sourcesRead: number
  status: ResearchStatus
}) {
  if (!report) {
    return (
      <Placeholder title={status === "running" ? "The report comes last" : "No report"}>
        {status === "running"
          ? "Once the agent has read enough, it writes the report here, with every claim cited."
          : "This run ended before the report was written."}
      </Placeholder>
    )
  }
  return (
    <ResearchReport
      className="px-5 py-6 @3xl/research-agent:px-10 @3xl/research-agent:py-10"
      title={report.title}
      dek={report.dek}
      sections={report.sections}
      sources={report.sources}
      sourcesRead={sourcesRead}
      date={report.date}
      streaming={report.streaming}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * ResearchAgent
 * -----------------------------------------------------------------------------------------------*/

const WIDE = 768

/**
 * A deep research surface: the conversation with a live progress card on one side; the search
 * results, the sources and the cited report on the other. Everything is derived from the
 * messages, so it runs on AI SDK `useChat` (through `useChatcnChat`) or any runtime that streams
 * web search and fetch tool calls plus two data parts, `data-research-plan` and
 * `data-research-report`.
 */
function ResearchAgent({
  messages,
  status = "ready",
  error,
  actions = {},
  onSend,
  research: overrides,
  title,
  headerActions,
  onNewResearch,
  modes = composerModes,
  activeModes: activeModesProp,
  defaultActiveModes = ["deep-research"],
  onActiveModesChange,
  placeholder = "Ask a follow-up…",
  emptyTitle = "What should I research?",
  emptyDescription = "Deep research reads dozens of sources, then writes a report with every claim cited.",
  suggestions = [],
  toolKinds,
  toolRenderers = {},
  startedAt: startedAtProp,
  durationMs,
  view: viewProp,
  onViewChange,
  fullHeight = false,
  className,
  ...props
}: ResearchAgentProps) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const width = useWidth(rootRef)
  const wide = width === undefined || width >= WIDE
  const uid = React.useId().replace(/:/g, "")

  const busy = status === "submitted" || status === "streaming"
  const kinds = React.useMemo(() => ({ ...researchToolKinds, ...toolKinds }), [toolKinds])
  const derived = React.useMemo(
    () => researchFromMessages(messages, { busy, failed: status === "error", toolKinds }),
    [messages, busy, status, toolKinds],
  )
  const research = React.useMemo(() => ({ ...derived, ...overrides }), [derived, overrides])
  const hasRun = research.plan.length > 0 || research.searches.length > 0 || !!research.report

  // The run clock: starts when a run starts, freezes when it ends.
  const running = research.status === "running" && hasRun
  const [autoStart, setAutoStart] = React.useState<number>()
  React.useEffect(() => {
    if (running) setAutoStart((t) => t ?? Date.now())
  }, [running])
  const lastUserId = messages.findLast((m) => m.role === "user")?.id
  // A new question starts a new clock.
  React.useEffect(() => setAutoStart(undefined), [lastUserId])
  const startedAt = startedAtProp ?? autoStart
  const elapsed = useChatcnElapsed({ running, startedAt, durationMs })

  // Modes in the composer.
  const [modesState, setModesState] = React.useState(defaultActiveModes)
  const activeModes = activeModesProp ?? modesState
  const setActiveModes = (next: string[]) => {
    if (activeModesProp === undefined) setModesState(next)
    onActiveModesChange?.(next)
  }

  // The workspace follows the run (results, then the report) until the reader picks a view.
  const autoView: ResearchView = research.report ? "report" : "search"
  const [picked, setPicked] = React.useState<ResearchView>()
  React.useEffect(() => setPicked(undefined), [lastUserId])
  const view = viewProp ?? picked ?? autoView
  const setView = (next: ResearchView) => {
    setPicked(next)
    onViewChange?.(next)
  }
  // Narrow: one pane at a time.
  const [pane, setPane] = React.useState<"activity" | "workspace">("activity")
  const [seenReport, setSeenReport] = React.useState(false)
  React.useEffect(() => {
    if (!wide && pane === "workspace" && view === "report") setSeenReport(true)
  }, [wide, pane, view])
  React.useEffect(() => setSeenReport(false), [lastUserId])

  const openReport = React.useCallback(() => {
    setPicked("report")
    onViewChange?.("report")
    setPane("workspace")
  }, [onViewChange])

  const [input, setInput] = React.useState("")
  const send = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setInput("")
    if (onSend) onSend(trimmed, { modes: activeModes })
    else void actions.send?.(trimmed)
  }
  const canSend = Boolean(onSend || actions.send)

  const context = React.useMemo<ResearchContextValue>(
    () => ({
      research,
      startedAt,
      durationMs,
      error,
      renderers: toolRenderers,
      actions,
      openReport,
    }),
    [research, startedAt, durationMs, error, toolRenderers, actions, openReport],
  )

  const empty = messages.length === 0
  const last = messages.at(-1)
  const liveId = busy && last?.role === "assistant" ? last.id : undefined
  // While research runs, the progress card is the activity: no extra Thinking row under it.
  const researching = running && research.phase !== "planning"

  const viewItems: TabItem<ResearchView>[] = [
    { id: "search", label: "Results", count: research.searches.length },
    {
      id: "report",
      label: "Report",
      fresh: !!research.report && !seenReport && !wide,
    },
    { id: "sources", label: "Sources", count: research.sourcesFound },
  ]

  const composer = (
    <PromptInput
      value={input}
      onValueChange={setInput}
      onSubmit={({ text }) => send(text)}
      status={busy ? "streaming" : "idle"}
      onStop={actions.stop}
      disabled={!canSend}
      variant={empty ? "hero" : "default"}
    >
      <PromptInputTextarea
        placeholder={modePlaceholder(
          modes,
          activeModes,
          empty ? "Describe what to research…" : placeholder,
        )}
        aria-label="Research question"
      />
      <PromptInputToolbar>
        <PromptInputTools>
          <ModeSwitcher
            modes={modes}
            value={activeModes}
            onValueChange={setActiveModes}
            side="top"
          />
          <ModeChips modes={modes} value={activeModes} onValueChange={setActiveModes} />
        </PromptInputTools>
        <PromptInputActions>
          <PromptInputSubmit />
        </PromptInputActions>
      </PromptInputToolbar>
    </PromptInput>
  )

  const thread = (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <Conversation className="flex-1">
        <ConversationContent
          label="Research conversation"
          className="max-w-[640px] gap-8 pt-6 pb-8"
          viewportClassName="[mask-image:linear-gradient(to_bottom,transparent,black_24px)]"
        >
          {messages.map((message) => (
            <ThreadMessage
              key={message.id}
              message={message}
              streaming={message.id === liveId && !researching}
              live={message.id === liveId}
              kinds={kinds}
            />
          ))}
        </ConversationContent>
        <ScrollToBottom />
      </Conversation>
      <div className="mx-auto w-full max-w-[640px] shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] @3xl/research-agent:px-5 @3xl/research-agent:pb-4">
        {composer}
      </div>
    </div>
  )

  const workspace = (
    <div className="bg-chatcn-bg-subtle flex size-full min-h-0 flex-col">
      {wide ? (
        <div className="border-chatcn-border flex h-11 shrink-0 items-center gap-2 border-b px-3">
          <TabBar
            items={viewItems}
            value={view}
            onValueChange={setView}
            label="Research output"
            idPrefix={uid}
          />
        </div>
      ) : null}
      <WorkspaceScroll
        id={`${uid}-panel`}
        label={viewItems.find((v) => v.id === view)?.label ?? "Research output"}
        key={view}
      >
        {view === "search" ? (
          <SearchView searches={research.searches} />
        ) : view === "sources" ? (
          <SourcesView sources={research.sources} />
        ) : (
          <ReportView
            report={research.report}
            sourcesRead={research.sourcesRead}
            status={research.status}
          />
        )}
      </WorkspaceScroll>
    </div>
  )

  const headerTitle =
    title ??
    (empty
      ? "New research"
      : (research.report?.title ?? research.topic ?? research.question) || "Research")
  const statusLabel = !hasRun
    ? busy
      ? "Starting"
      : undefined
    : research.status === "running"
      ? research.phase === "writing"
        ? "Writing"
        : research.phase === "planning"
          ? "Planning"
          : "Researching"
      : research.status === "complete"
        ? "Complete"
        : research.status === "failed"
          ? "Failed"
          : "Stopped"

  type NarrowTab = "activity" | ResearchView
  const narrowItems: TabItem<NarrowTab>[] = [{ id: "activity", label: "Activity" }, ...viewItems]
  const narrowValue: NarrowTab = pane === "activity" ? "activity" : view

  return (
    <TooltipProvider>
      <ResearchContext.Provider value={context}>
        <div
          ref={rootRef}
          data-slot="research-agent"
          data-research-status={hasRun ? research.status : undefined}
          data-layout={wide ? "split" : "tabs"}
          className={cn(
            "bg-chatcn-bg text-chatcn-fg @container/research-agent relative flex min-h-0 w-full min-w-0 flex-col overflow-hidden",
            fullHeight ? "h-dvh" : "h-full",
            className,
          )}
          {...props}
        >
          <header
            data-slot="research-agent-header"
            className="border-chatcn-border flex h-12 shrink-0 items-center gap-3 border-b ps-4 pe-2 @3xl/research-agent:ps-5 @3xl/research-agent:pe-3"
          >
            <h1 className="chatcn-text-14 text-chatcn-fg min-w-0 flex-1 truncate font-medium">
              {headerTitle}
            </h1>
            {hasRun || statusLabel ? (
              <p className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-1.5 tabular-nums">
                {statusLabel ? (
                  <span className={cn(research.status === "failed" && hasRun && "text-chatcn-red")}>
                    {statusLabel}
                  </span>
                ) : null}
                {hasRun && research.sourcesFound > 0 ? (
                  <span className="hidden @md/research-agent:inline">
                    <span aria-hidden="true">· </span>
                    {plural(research.sourcesFound, "source")}
                  </span>
                ) : null}
                {hasRun && elapsed.ms !== undefined ? (
                  <span>
                    <span aria-hidden="true">· </span>
                    {formatChatcnDuration(elapsed.ms, { precise: false })}
                  </span>
                ) : null}
              </p>
            ) : null}
            {headerActions}
            {onNewResearch && !empty ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={onNewResearch}
                className="text-chatcn-fg-muted hover:text-chatcn-fg gap-1.5 pointer-coarse:h-11"
              >
                <PlusIcon />
                <span className="hidden @md/research-agent:inline">New research</span>
                <span className="sr-only @md/research-agent:hidden">New research</span>
              </Button>
            ) : null}
          </header>

          {empty ? (
            <div className="chatcn-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
              <EmptyState
                className="mx-auto w-full max-w-[680px] flex-1 px-4 py-10"
                title={emptyTitle}
                description={emptyDescription}
                composer={composer}
              />
              {suggestions.length ? (
                <Suggestions
                  variant="chips"
                  scroll
                  className="mx-auto -mt-6 mb-10 w-full max-w-[680px] px-4"
                >
                  {suggestions.slice(0, 4).map((s) => {
                    const item = typeof s === "string" ? { label: s } : s
                    return (
                      <Suggestion
                        key={item.label}
                        icon={item.icon}
                        value={item.prompt ?? item.label}
                        onSelect={send}
                        disabled={!canSend}
                      >
                        {item.label}
                      </Suggestion>
                    )
                  })}
                </Suggestions>
              ) : null}
            </div>
          ) : wide ? (
            <ResizableGroup direction="horizontal" className="min-h-0 flex-1">
              <ResizablePanel
                id={`${uid}-activity`}
                defaultSize={40}
                minSize="360px"
                className="flex flex-col"
              >
                {thread}
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel
                id={`${uid}-workspace`}
                defaultSize={60}
                minSize="400px"
                className="flex flex-col"
              >
                {workspace}
              </ResizablePanel>
            </ResizableGroup>
          ) : (
            <>
              <div className="border-chatcn-border shrink-0 [scrollbar-width:none] overflow-x-auto border-b px-2 py-1.5">
                <TabBar
                  items={narrowItems}
                  value={narrowValue}
                  onValueChange={(next) => {
                    if (next === "activity") setPane("activity")
                    else {
                      setPane("workspace")
                      setView(next)
                    }
                  }}
                  label="Research"
                  idPrefix={`${uid}-narrow`}
                />
              </div>
              {pane === "activity" ? thread : workspace}
            </>
          )}
        </div>
      </ResearchContext.Provider>
    </TooltipProvider>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Thread message
 * -----------------------------------------------------------------------------------------------*/

const ThreadMessage = React.memo(function ThreadMessage({
  message,
  streaming,
  live,
  kinds,
}: {
  message: ChatcnMessage
  streaming: boolean
  live: boolean
  kinds: Record<string, ResearchToolKind>
}) {
  // Searches and reads live in the progress card and the workspace, not as rows in the thread.
  const visible = React.useMemo(
    () => ({ ...message, parts: message.parts.filter((p) => !isResearchToolPart(p, kinds)) }),
    [message, kinds],
  )
  if (message.role === "user") {
    return (
      <Message from="user">
        <MessageContent>{textOf(message)}</MessageContent>
      </Message>
    )
  }
  return (
    <Message from="assistant" state={live ? "streaming" : "done"} announce={false}>
      <MessageContent className="w-full">
        <MessageParts
          message={visible}
          streaming={streaming}
          renderText={renderMarkdown}
          components={partComponents}
        />
      </MessageContent>
    </Message>
  )
})

export type {
  ResearchAgentProps,
  ResearchAgentReport,
  ResearchAgentSource,
  ResearchAgentStatus,
  ResearchAgentSuggestion,
  ResearchPlanData,
  ResearchRead,
  ResearchReportData,
  ResearchSearch,
  ResearchState,
  ResearchToolKind,
  ResearchView,
}
export { parseReportMarkdown, ResearchAgent, researchFromMessages, researchToolKinds }
