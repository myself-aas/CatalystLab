/**
 * Prompt template parsing for `{{variable}}` placeholders, shared by the system prompt editor and
 * the prompt template form. Dependency free and safe to run on every keystroke.
 *
 * Syntax:
 *   {{name}}            a variable
 *   {{ name }}          spaces inside the braces are ignored
 *   {{name:default}}    a variable with a default value (everything after the first colon)
 *
 * Names start with a letter or underscore and may contain letters, digits, `_`, `-` and `.`.
 * Anything else inside double braces is left as plain text.
 */

/** One `{{...}}` occurrence or a run of plain text. Offsets are into the source string. */
type TemplateSegment =
  | { type: "text"; text: string; start: number; end: number }
  | {
      type: "variable"
      /** The raw source, for example `{{tone:friendly}}`. */
      text: string
      name: string
      /** The text after the colon, when there is one. An empty default (`{{x:}}`) is `""`. */
      defaultValue?: string
      start: number
      end: number
    }

interface TemplateVariable {
  name: string
  /** The first default found for this name, if any occurrence has one. */
  defaultValue?: string
  /** How many times the variable appears. */
  count: number
}

const VARIABLE = /\{\{\s*([A-Za-z_][\w.-]*)\s*(?::([^}]*))?\}\}/g

/** Split a template into text and variable segments, in order. */
function parseTemplate(source: string): TemplateSegment[] {
  const segments: TemplateSegment[] = []
  let last = 0
  for (const match of source.matchAll(VARIABLE)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (start > last) {
      segments.push({ type: "text", text: source.slice(last, start), start: last, end: start })
    }
    segments.push({
      type: "variable",
      text: match[0],
      name: match[1] ?? "",
      ...(match[2] !== undefined ? { defaultValue: match[2].trim() } : {}),
      start,
      end,
    })
    last = end
  }
  if (last < source.length) {
    segments.push({ type: "text", text: source.slice(last), start: last, end: source.length })
  }
  return segments
}

/** Unique variables in order of first appearance. */
function templateVariables(source: string): TemplateVariable[] {
  const byName = new Map<string, TemplateVariable>()
  for (const segment of parseTemplate(source)) {
    if (segment.type !== "variable") continue
    const existing = byName.get(segment.name)
    if (existing) {
      existing.count += 1
      if (existing.defaultValue === undefined && segment.defaultValue !== undefined) {
        existing.defaultValue = segment.defaultValue
      }
    } else {
      byName.set(segment.name, {
        name: segment.name,
        ...(segment.defaultValue !== undefined ? { defaultValue: segment.defaultValue } : {}),
        count: 1,
      })
    }
  }
  return [...byName.values()]
}

/**
 * Fill a template. A variable takes its value, then its inline default, and otherwise stays as
 * `{{name}}` so a missing value is visible instead of silently empty. Pass `missing: ""` to drop
 * missing variables instead.
 */
function fillTemplate(
  source: string,
  values: Record<string, string | undefined>,
  { missing }: { missing?: string } = {},
): string {
  return parseTemplate(source)
    .map((segment) => {
      if (segment.type === "text") return segment.text
      const value = values[segment.name]
      if (value !== undefined && value !== "") return value
      if (segment.defaultValue !== undefined && segment.defaultValue !== "") {
        return segment.defaultValue
      }
      return missing ?? `{{${segment.name}}}`
    })
    .join("")
}

/** Rough token count: about four characters per token for English prose and code. */
function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(text.length / 4)
}

/** Turns `customer_name` and `customerName` into "Customer name". */
function humanizeVariable(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_.-]+/g, " ")
    .trim()
    .toLowerCase()
  if (!words) return name
  // Common acronyms keep their capitals: `incident_id` is "Incident ID".
  const fixed = words.replace(/\b(id|url|api|sql|json|pr|ui)\b/g, (w) => w.toUpperCase())
  return fixed.charAt(0).toUpperCase() + fixed.slice(1)
}

export type { TemplateSegment, TemplateVariable }
export { estimateTokens, fillTemplate, humanizeVariable, parseTemplate, templateVariables }
