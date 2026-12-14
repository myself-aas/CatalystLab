/**
 * chatcn export: turn a conversation into Markdown, JSON or a print-ready HTML document, and hand
 * the result to the browser as a download or a print dialog. No runtime import: messages follow
 * the `ChatcnMessage` contract, so AI SDK `UIMessage` arrays work as they are.
 */

import {
  type ChatcnMessage,
  type ChatcnPart,
  type ChatcnToolPart,
  getToolName,
  isToolPart,
} from "@/lib/chatcn-types"

/* -------------------------------------------------------------------------------------------------
 * Options
 * -----------------------------------------------------------------------------------------------*/

export interface ChatcnExportOptions {
  /** Conversation title. Becomes the Markdown heading, the JSON `title` and the print title. */
  title?: string
  /** Include reasoning text. Off by default: it is long and rarely what people want to share. */
  includeReasoning?: boolean
  /**
   * How tool calls appear in Markdown and print. `summary` (default) is one line per call, `full`
   * adds input and output as JSON code blocks, `none` drops them. JSON always keeps every part.
   */
  tools?: "summary" | "full" | "none"
  /** Include `system` messages. Off by default. */
  includeSystem?: boolean
  /** Names shown for each role. Defaults to You, Assistant and System. */
  roleLabels?: Partial<Record<ChatcnMessage["role"], string>>
  /** Export time, for JSON and file names. Defaults to now. */
  date?: Date
}

const DEFAULT_LABELS: Record<ChatcnMessage["role"], string> = {
  user: "You",
  assistant: "Assistant",
  system: "System",
}

/* -------------------------------------------------------------------------------------------------
 * Tool summaries
 * -----------------------------------------------------------------------------------------------*/

const DETAIL_KEYS = [
  "path",
  "file",
  "filePath",
  "query",
  "command",
  "cmd",
  "url",
  "pattern",
  "name",
]

function toolDetail(input: unknown): string | undefined {
  if (!input || typeof input !== "object") return undefined
  for (const key of DETAIL_KEYS) {
    const value = (input as Record<string, unknown>)[key]
    if (typeof value === "string" && value.length > 0) return value
  }
  return undefined
}

const STATE_WORDS: Record<string, string> = {
  "input-streaming": "running",
  "input-available": "running",
  "approval-requested": "waiting for approval",
  "approval-responded": "running",
  "output-available": "done",
  "output-error": "failed",
  "output-denied": "denied",
}

/** One line for a tool call: `edit_file` on `src/lib/retry.ts`, done. */
export function summarizeToolCall(part: ChatcnToolPart): string {
  const name = getToolName(part) || "tool"
  const detail = toolDetail(part.input)
  const state = STATE_WORDS[part.state] ?? part.state
  const target = detail ? ` on \`${oneLine(detail, 120)}\`` : ""
  const error =
    part.state === "output-error" && part.errorText ? `: ${oneLine(part.errorText)}` : ""
  return `Used \`${name}\`${target}, ${state}${error}`
}

function oneLine(text: string, max = 200) {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function json(value: unknown) {
  try {
    return typeof value === "string" ? value : JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

/** A fence longer than any backtick run inside, so code never closes the block early. */
function fence(body: string, lang = "") {
  const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map((run) => run.length))
  const marks = "`".repeat(longest + 1)
  return `${marks}${lang}\n${body}\n${marks}`
}

/* -------------------------------------------------------------------------------------------------
 * Markdown
 * -----------------------------------------------------------------------------------------------*/

function partToMarkdown(part: ChatcnPart, options: ChatcnExportOptions): string | null {
  const tools = options.tools ?? "summary"
  if (part.type === "text") return String((part as { text: string }).text).trim() || null
  if (part.type === "reasoning") {
    if (!options.includeReasoning) return null
    const text = String((part as { text: string }).text).trim()
    if (!text) return null
    return `> **Reasoning**\n${text
      .split("\n")
      .map((line) => `> ${line}`.trimEnd())
      .join("\n")}`
  }
  if (isToolPart(part)) {
    if (tools === "none") return null
    const line = `- ${summarizeToolCall(part)}`
    if (tools === "summary") return line
    const blocks = [line]
    if (part.input !== undefined) blocks.push(fence(json(part.input), "json"))
    if (part.output !== undefined) blocks.push(fence(json(part.output), "json"))
    return blocks.join("\n\n")
  }
  if (part.type === "source-url") {
    const p = part as { url: string; title?: string }
    return `- Source: [${p.title ?? p.url}](${p.url})`
  }
  if (part.type === "source-document") {
    const p = part as { title: string; filename?: string }
    return `- Source: ${p.title}${p.filename ? ` (${p.filename})` : ""}`
  }
  if (part.type === "file") {
    const p = part as { url: string; filename?: string; mediaType: string }
    const name = p.filename ?? p.mediaType
    // Data URLs would bloat the file with base64; keep the name only.
    return p.url.startsWith("data:") ? `- File: ${name}` : `- File: [${name}](${p.url})`
  }
  // step-start, data parts and unknown parts carry nothing a reader needs.
  return null
}

/** Joins parts, keeping consecutive list lines (tools, sources) together as one list. */
function joinParts(chunks: string[]) {
  let out = ""
  let prevList = false
  for (const chunk of chunks) {
    const isList = chunk.startsWith("- ") && !chunk.includes("\n")
    if (out) out += isList && prevList ? "\n" : "\n\n"
    out += chunk
    prevList = isList
  }
  return out
}

/**
 * Markdown for a whole conversation. Each turn starts with its author in bold; turns are
 * separated by a rule. Tool calls become one-line summaries, reasoning is left out unless asked.
 */
export function toMarkdown(messages: ChatcnMessage[], options: ChatcnExportOptions = {}): string {
  const labels = { ...DEFAULT_LABELS, ...options.roleLabels }
  const turns: string[] = []
  for (const message of messages) {
    if (message.role === "system" && !options.includeSystem) continue
    const chunks = message.parts
      .map((part) => partToMarkdown(part, options))
      .filter((chunk): chunk is string => Boolean(chunk))
    if (chunks.length === 0) continue
    turns.push(`**${labels[message.role]}**\n\n${joinParts(chunks)}`)
  }
  const head = options.title ? `# ${oneLine(options.title)}\n\n` : ""
  return `${head}${turns.join("\n\n---\n\n")}\n`
}

/* -------------------------------------------------------------------------------------------------
 * JSON
 * -----------------------------------------------------------------------------------------------*/

export interface ChatcnExportDocument {
  title?: string
  exportedAt: string
  messages: ChatcnMessage[]
}

/**
 * Lossless JSON: every part is kept as it is, so the file can be loaded back as messages.
 * Reasoning parts are removed unless `includeReasoning` is set.
 */
export function toJSON(messages: ChatcnMessage[], options: ChatcnExportOptions = {}): string {
  const kept = messages
    .filter((m) => m.role !== "system" || options.includeSystem)
    .map((m) => ({
      ...m,
      parts: options.includeReasoning ? m.parts : m.parts.filter((p) => p.type !== "reasoning"),
    }))
  const doc: ChatcnExportDocument = {
    ...(options.title ? { title: options.title } : {}),
    exportedAt: (options.date ?? new Date()).toISOString(),
    messages: kept,
  }
  return `${JSON.stringify(doc, null, 2)}\n`
}

/* -------------------------------------------------------------------------------------------------
 * Print
 * -----------------------------------------------------------------------------------------------*/

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** Light Markdown to HTML for print: fenced code, inline code, bold, paragraphs and list lines. */
function proseToHtml(text: string) {
  const out: string[] = []
  const parts = text.split(/(```[\s\S]*?(?:```|$))/g)
  for (const part of parts) {
    if (part.startsWith("```")) {
      const body = part.replace(/^```[^\n]*\n?/, "").replace(/```$/, "")
      out.push(`<pre><code>${escapeHtml(body.replace(/\n$/, ""))}</code></pre>`)
      continue
    }
    for (const para of part.split(/\n{2,}/)) {
      const trimmed = para.trim()
      if (!trimmed) continue
      const inline = escapeHtml(trimmed)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      const lines = inline.split("\n")
      if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l))) {
        const ordered = /^\s*\d+\./.test(lines[0] ?? "")
        const items = lines.map((l) => `<li>${l.replace(/^\s*([-*]|\d+\.)\s/, "")}</li>`).join("")
        out.push(ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`)
      } else out.push(`<p>${lines.join("<br>")}</p>`)
    }
  }
  return out.join("\n")
}

/**
 * A standalone HTML document for printing or saving as PDF: system fonts, a 68ch measure, the
 * author above each turn and page breaks that never split a code block.
 */
export function toPrintHtml(messages: ChatcnMessage[], options: ChatcnExportOptions = {}): string {
  const labels = { ...DEFAULT_LABELS, ...options.roleLabels }
  const title = options.title ?? "Conversation"
  const turns = messages
    .filter((m) => m.role !== "system" || options.includeSystem)
    .map((m) => {
      const chunks = m.parts
        .map((part) => {
          if (part.type === "text" || (part.type === "reasoning" && options.includeReasoning)) {
            const body = proseToHtml(String((part as { text: string }).text))
            return part.type === "reasoning" ? `<blockquote>${body}</blockquote>` : body
          }
          if (isToolPart(part) && (options.tools ?? "summary") !== "none")
            return `<p class="tool">${escapeHtml(summarizeToolCall(part).replace(/`/g, ""))}</p>`
          if (part.type === "source-url") {
            const p = part as { url: string; title?: string }
            return `<p class="tool">Source: ${escapeHtml(p.title ?? p.url)} (${escapeHtml(p.url)})</p>`
          }
          return ""
        })
        .filter(Boolean)
      if (chunks.length === 0) return ""
      return `<section class="${m.role}"><h2>${escapeHtml(labels[m.role])}</h2>${chunks.join("\n")}</section>`
    })
    .filter(Boolean)
    .join("\n")

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page { margin: 18mm 16mm; }
/* design-lint-ignore-next-line raw-color: the print sheet renders outside the theme and is always ink on paper */
:root { --ink: oklch(0.21 0 0); --soft: oklch(0.3 0 0); --quote: oklch(0.45 0 0); --muted: oklch(0.5 0 0); --quote-rule: oklch(0.85 0 0); --rule: oklch(0.9 0 0); --code: oklch(0.97 0 0); }
* { box-sizing: border-box; }
body { font: 11pt/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); max-width: 68ch; margin: 0 auto; }
h1 { font-size: 18pt; font-weight: 600; margin: 0 0 18pt; letter-spacing: -0.01em; }
h2 { font-size: 9pt; font-weight: 600; color: var(--muted); margin: 0 0 4pt; }
section { padding: 10pt 0; border-top: 0.5pt solid var(--rule); }
section.user p { color: var(--soft); }
p, ul, ol, pre, blockquote { margin: 0 0 8pt; }
code { font: 9.5pt ui-monospace, SFMono-Regular, Menlo, monospace; }
pre { background: var(--code); padding: 8pt 10pt; border-radius: 6pt; white-space: pre-wrap; break-inside: avoid; }
blockquote { color: var(--quote); border-inline-start: 1.5pt solid var(--quote-rule); padding-inline-start: 8pt; }
.tool { color: var(--muted); font-size: 9.5pt; }
</style></head>
<body><h1>${escapeHtml(title)}</h1>
${turns}
</body></html>`
}

/* -------------------------------------------------------------------------------------------------
 * Browser helpers
 * -----------------------------------------------------------------------------------------------*/

/** A safe file name: `fix-webhook-retries-2026-10-26.md`. */
export function exportFilename(title: string | undefined, extension: string, date = new Date()) {
  const slug = (title ?? "conversation")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "")
  const day = date.toISOString().slice(0, 10)
  return `${slug || "conversation"}-${day}.${extension.replace(/^\./, "")}`
}

/** Saves text as a file through a temporary object URL. */
export function downloadText(filename: string, text: string, mediaType = "text/plain") {
  const blob = new Blob([text], { type: `${mediaType};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.rel = "noopener"
  a.style.display = "none"
  document.body.append(a)
  a.click()
  a.remove()
  // Revoke on the next task: Safari cancels the download if the URL dies synchronously.
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * Prints an HTML document from a hidden iframe, so only the conversation is printed, never the
 * app around it. The browser's print dialog offers Save as PDF.
 */
export function printHtml(html: string) {
  const frame = document.createElement("iframe")
  frame.setAttribute("aria-hidden", "true")
  frame.tabIndex = -1
  frame.style.cssText = "position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;"
  frame.srcdoc = html
  frame.onload = () => {
    const win = frame.contentWindow
    if (!win) return frame.remove()
    win.addEventListener("afterprint", () => frame.remove(), { once: true })
    win.focus()
    win.print()
    // Some browsers never fire afterprint for an iframe; clean up after a minute regardless.
    window.setTimeout(() => frame.remove(), 60_000)
  }
  document.body.append(frame)
}
