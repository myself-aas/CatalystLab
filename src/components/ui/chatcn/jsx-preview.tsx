"use client"

/**
 * JsxPreview renders a JSX string written by a model, without running it.
 *
 * Safety model:
 * - Nothing is evaluated. No `eval`, no `new Function`, no `dangerouslySetInnerHTML`. The string
 *   is parsed by a small parser into a tree of plain values, then rendered with `createElement`.
 * - Expressions inside `{}` may only be literals (strings, numbers, booleans, null, arrays and
 *   objects of literals) or paths into `bindings` such as `{user.name}`. Anything else, including
 *   function calls, arrow functions and template interpolation, renders as nothing.
 * - Only allowlisted HTML and SVG tags render. `script`, `style`, `iframe`, `object`, `embed` and
 *   friends are dropped with their contents. Capitalized tags render only when you pass them in
 *   `components`; unknown ones render their children.
 * - Event handler props (`on*`), `ref`, `dangerouslySetInnerHTML` and unknown attributes are
 *   dropped. URLs must be `http`, `https`, `mailto` or `tel`; images may also use `data:image/`.
 *   Links always open in a new tab with `noopener noreferrer`. Forms never submit.
 * - Inline styles drop `url()`, `expression()`, `behavior` and `position: fixed` or `sticky`. The
 *   preview root also uses `contain: layout paint`, so nothing paints outside it.
 * - Class names are passed through, so previews pick up your CSS. Remote images do load, which
 *   reveals the viewer's IP to that host; pass `allowImages={false}` to block them.
 */

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CircleAlertIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Tree
 * -----------------------------------------------------------------------------------------------*/

type JsxValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | JsxValue[]
  | { [key: string]: JsxValue }

type JsxNode =
  | { kind: "text"; value: string }
  | { kind: "expr"; value: JsxValue; unsupported?: boolean }
  | { kind: "element"; name: string; props: Record<string, JsxValue>; children: JsxNode[] }

/** Marks an expression the parser will not evaluate. */
const UNSUPPORTED = Symbol("unsupported")

class JsxParseError extends Error {
  /** Offset in the extracted JSX where parsing stopped. */
  readonly position: number

  constructor(message: string, position: number) {
    super(message)
    this.name = "JsxParseError"
    this.position = position
  }
}

/** Thrown internally when the input ends mid-construct. Streaming callers render what came before. */
class EndOfInput extends Error {}

/* -------------------------------------------------------------------------------------------------
 * Source extraction: model output is often a whole component, not bare JSX.
 * -----------------------------------------------------------------------------------------------*/

/** Finds the JSX in a component source: the first `return (<...` or the first tag. */
function extractJsx(source: string): string {
  const fence = /```[\w-]*\n([\s\S]*?)(```|$)/.exec(source)
  const text = fence ? (fence[1] ?? "") : source
  const ret = /return\s*\(?\s*(?=<[A-Za-z>])/.exec(text)
  if (ret) return text.slice(ret.index + ret[0].length)
  // A component whose return has not arrived yet: its generics are not JSX.
  if (/\b(function|export|const|import)\b|=>/.test(text.slice(0, text.search(/<|$/)))) return ""
  const tag = /<[A-Za-z>]/.exec(text)
  return tag ? text.slice(tag.index) : ""
}

/* -------------------------------------------------------------------------------------------------
 * Parser
 * -----------------------------------------------------------------------------------------------*/

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  middot: "·",
  hellip: "…",
  times: "×",
  rarr: "→",
  larr: "←",
  copy: "©",
}

function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1))
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match
    }
    return ENTITIES[code.toLowerCase()] ?? match
  })
}

/** JSX whitespace: lines are trimmed, blank lines dropped, line breaks become one space. */
function jsxText(raw: string) {
  if (!raw.includes("\n")) return decodeEntities(raw)
  const lines = raw.split(/\r?\n/)
  const kept: string[] = []
  lines.forEach((line, i) => {
    let value = line
    if (i > 0) value = value.trimStart()
    if (i < lines.length - 1) value = value.trimEnd()
    if (value) kept.push(value)
  })
  return decodeEntities(kept.join(" "))
}

/** Reads a balanced `{...}` body, aware of strings, template literals and comments. */
function readBraced(src: string, start: number): { body: string; end: number } {
  let depth = 0
  let i = start
  while (i < src.length) {
    const ch = src[i]
    // A quote right after a letter is prose inside nested JSX ("Don't"), not a string.
    const prose = (ch === "'" || ch === '"') && /[\w.!?]/.test(src[i - 1] ?? "")
    if ((ch === '"' || ch === "'" || ch === "`") && !prose) {
      const quote = ch
      i++
      while (i < src.length && src[i] !== quote) i += src[i] === "\\" ? 2 : 1
      if (i >= src.length) throw new EndOfInput()
    } else if (ch === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2)
      if (close < 0) throw new EndOfInput()
      i = close + 1
    } else if (ch === "{") depth++
    else if (ch === "}") {
      depth--
      if (depth === 0) return { body: src.slice(start + 1, i), end: i + 1 }
    }
    i++
  }
  throw new EndOfInput()
}

/** Evaluates literal-only expressions. Returns UNSUPPORTED for anything that would need code. */
function evaluate(expr: string, bindings: Record<string, unknown>): JsxValue | typeof UNSUPPORTED {
  const src = expr.replace(/\/\*[\s\S]*?\*\//g, "").trim()
  if (src === "") return undefined
  let i = 0
  const ws = () => {
    while (i < src.length && /\s/.test(src[i] as string)) i++
  }
  const fail = () => {
    throw UNSUPPORTED
  }
  const value = (): JsxValue => {
    ws()
    const ch = src[i]
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch
      let out = ""
      i++
      while (i < src.length && src[i] !== quote) {
        if (quote === "`" && src[i] === "$" && src[i + 1] === "{") fail()
        if (src[i] === "\\") {
          const next = src[i + 1] ?? ""
          out += next === "n" ? "\n" : next === "t" ? "\t" : next
          i += 2
        } else out += src[i++]
      }
      if (src[i] !== quote) fail()
      i++
      return out
    }
    if (ch === "{") {
      i++
      const obj: Record<string, JsxValue> = {}
      ws()
      while (src[i] !== "}") {
        ws()
        let key: string
        if (src[i] === '"' || src[i] === "'") key = String(value())
        else {
          const m = /^[A-Za-z_$][\w$-]*/.exec(src.slice(i))
          if (!m) fail()
          key = (m as RegExpExecArray)[0]
          i += key.length
        }
        ws()
        if (src[i] !== ":") fail()
        i++
        obj[key] = value()
        ws()
        if (src[i] === ",") i++
        ws()
        if (i >= src.length) fail()
      }
      i++
      return obj
    }
    if (ch === "[") {
      i++
      const arr: JsxValue[] = []
      ws()
      while (src[i] !== "]") {
        arr.push(value())
        ws()
        if (src[i] === ",") i++
        ws()
        if (i >= src.length) fail()
      }
      i++
      return arr
    }
    const num = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i))
    if (num) {
      i += num[0].length
      return Number(num[0])
    }
    const path = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[(?:\d+|"[^"]*"|'[^']*')\])*/.exec(
      src.slice(i),
    )
    if (path) {
      const word = path[0]
      i += word.length
      if (word === "true") return true
      if (word === "false") return false
      if (word === "null") return null
      if (word === "undefined") return undefined
      const keys = word.match(/[A-Za-z_$][\w$]*|\d+|"[^"]*"|'[^']*'/g) ?? []
      let current: unknown = bindings
      for (const raw of keys) {
        const key = raw.replace(/^["']|["']$/g, "")
        if (current === null || typeof current !== "object" || !Object.hasOwn(current, key)) fail()
        current = (current as Record<string, unknown>)[key]
      }
      if (typeof current === "function" || typeof current === "symbol") fail()
      return current as JsxValue
    }
    return fail()
  }
  try {
    const result = value()
    ws()
    return i === src.length ? result : UNSUPPORTED
  } catch (error) {
    if (error === UNSUPPORTED) return UNSUPPORTED
    throw error
  }
}

interface ParseResult {
  nodes: JsxNode[]
  /** True when the input ended early and open elements were closed for it. */
  partial: boolean
}

/**
 * Parses JSX into a plain tree. With `tolerant`, input that ends mid-way still yields the
 * complete part: open elements are closed and a half-written tag is left out.
 */
function parseJsx(
  input: string,
  options: { bindings?: Record<string, unknown>; tolerant?: boolean } = {},
): ParseResult {
  const src = extractJsx(input)
  const bindings = options.bindings ?? {}
  let i = 0
  let partial = false

  const ws = () => {
    while (i < src.length && /\s/.test(src[i] as string)) i++
  }
  const need = () => {
    if (i >= src.length) throw new EndOfInput()
  }

  const parseName = () => {
    const m = /^[A-Za-z][\w.:-]*/.exec(src.slice(i))
    if (!m) {
      need()
      throw new JsxParseError(`Expected a tag name at ${i}`, i)
    }
    i += m[0].length
    return m[0]
  }

  /**
   * Two patterns that model-written UI leans on, still without running code:
   * `{flag && <Jsx />}` renders when the binding is truthy, and
   * `{items.map((item, i) => <Jsx />)}` renders the template once per item in a bound array.
   */
  const expand = (body: string): JsxNode[] | null => {
    const sub = (template: string, scope: Record<string, unknown>) =>
      parseJsx(template, { bindings: scope, tolerant: options.tolerant }).nodes
    const cond = /^\s*(!?)\s*([A-Za-z_$][\w$.]*)\s*&&\s*\(?\s*(?=<)/.exec(body)
    if (cond) {
      const value = evaluate(cond[2] as string, bindings)
      if (value === UNSUPPORTED) return [{ kind: "expr", value: null, unsupported: true }]
      const truthy = cond[1] ? !value : Boolean(value)
      return truthy ? sub(body.slice(cond[0].length), bindings) : []
    }
    const map =
      /^\s*([A-Za-z_$][\w$.]*)\.map\(\s*\(?\s*([A-Za-z_$][\w$]*)\s*(?:,\s*([A-Za-z_$][\w$]*)\s*)?\)?\s*=>\s*\(?\s*(?=<)/.exec(
        body,
      )
    if (map) {
      const list = evaluate(map[1] as string, bindings)
      if (!Array.isArray(list)) return [{ kind: "expr", value: null, unsupported: true }]
      const template = body.slice(map[0].length)
      return list.flatMap((item, index) =>
        sub(template, {
          ...bindings,
          [map[2] as string]: item,
          ...(map[3] ? { [map[3]]: index } : {}),
        }),
      )
    }
    return null
  }

  /** Stops at the end of input in tolerant mode, keeping every child that finished. */
  const stop = () => {
    if (!options.tolerant) throw new EndOfInput()
    i = src.length
    partial = true
  }

  const parseChildren = (until: string): JsxNode[] => {
    const children: JsxNode[] = []
    while (i < src.length) {
      if (src.startsWith("</", i)) {
        const at = i
        i += 2
        ws()
        if (i >= src.length || !/[\w>]/.test(src[i] as string)) {
          stop()
          break
        }
        const name = src[i] === ">" ? "" : parseName()
        ws()
        if (i >= src.length) {
          // The closing tag is still arriving: treat the element as closed.
          stop()
          break
        }
        if (src[i] !== ">") throw new JsxParseError(`Expected > at ${i}`, i)
        i++
        if (name !== until) {
          throw new JsxParseError(`Expected </${until}> but found </${name}>`, at)
        }
        return children
      }
      if (src[i] === "<") {
        try {
          children.push(parseElement())
        } catch (error) {
          // Only an unfinished opening tag gets here: leave the half-written element out.
          if (!(error instanceof EndOfInput)) throw error
          stop()
          break
        }
        continue
      }
      if (src[i] === "{") {
        try {
          const { body, end } = readBraced(src, i)
          i = end
          const expanded = expand(body)
          if (expanded) children.push(...expanded)
          else {
            const value = evaluate(body, bindings)
            children.push(
              value === UNSUPPORTED
                ? { kind: "expr", value: null, unsupported: true }
                : { kind: "expr", value },
            )
          }
        } catch (error) {
          if (!(error instanceof EndOfInput)) throw error
          stop()
          break
        }
        continue
      }
      const next = src.slice(i).search(/[<{]/)
      const end = next < 0 ? src.length : i + next
      const text = jsxText(src.slice(i, end))
      if (text) children.push({ kind: "text", value: text })
      i = end
    }
    if (!options.tolerant) throw new JsxParseError(`<${until}> is never closed`, i)
    partial = true
    return children
  }

  const parseElement = (): JsxNode => {
    i++ // <
    ws()
    need()
    let name = ""
    if (src[i] !== ">") name = parseName()
    const props: Record<string, JsxValue> = {}
    while (true) {
      ws()
      need()
      if (src.startsWith("/>", i)) {
        i += 2
        return { kind: "element", name, props, children: [] }
      }
      if (src[i] === "/" && i + 1 >= src.length) throw new EndOfInput()
      if (src[i] === ">") {
        i++
        break
      }
      if (src[i] === "{") {
        // Spread props would need evaluation: skipped.
        i = readBraced(src, i).end
        continue
      }
      const attr = /^[A-Za-z_][\w:.-]*/.exec(src.slice(i))
      if (!attr) throw new JsxParseError(`Unexpected ${src[i]} in <${name}> at ${i}`, i)
      i += attr[0].length
      ws()
      need()
      if (src[i] !== "=") {
        props[attr[0]] = true
        continue
      }
      i++
      ws()
      need()
      const quote = src[i]
      if (quote === '"' || quote === "'") {
        const close = src.indexOf(quote, i + 1)
        if (close < 0) throw new EndOfInput()
        props[attr[0]] = decodeEntities(src.slice(i + 1, close))
        i = close + 1
      } else if (quote === "{") {
        const { body, end } = readBraced(src, i)
        i = end
        const value = evaluate(body, bindings)
        if (value !== UNSUPPORTED) props[attr[0]] = value
      } else throw new JsxParseError(`Unexpected ${quote} in <${name}> at ${i}`, i)
    }
    return { kind: "element", name, props, children: parseChildren(name) }
  }

  ws()
  if (i >= src.length) return { nodes: [], partial: options.tolerant === true }
  if (src[i] !== "<") throw new JsxParseError("Expected JSX to start with a tag", i)
  try {
    const root = parseElement()
    return { nodes: [root], partial }
  } catch (error) {
    if (error instanceof EndOfInput) {
      if (!options.tolerant) throw new JsxParseError("The JSX ends before it is complete", i)
      return { nodes: [], partial: true }
    }
    throw error
  }
}

/* -------------------------------------------------------------------------------------------------
 * Renderer
 * -----------------------------------------------------------------------------------------------*/

const ALLOWED_TAGS = new Set(
  (
    "a abbr article aside b blockquote br button caption code col colgroup dd del details dfn div dl dt em figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i img input ins kbd label legend li main mark meter nav ol optgroup option output p pre progress q s samp section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul var fieldset hgroup " +
    "svg g path circle ellipse line polyline polygon rect text tspan defs lineargradient radialgradient stop clippath mask use title desc"
  ).split(" "),
)

const DROPPED_TAGS = new Set(
  "script style iframe frame frameset object embed link meta base template noscript portal applet".split(
    " ",
  ),
)

const ATTR_RENAME: Record<string, string> = {
  class: "className",
  for: "htmlFor",
  tabindex: "tabIndex",
  readonly: "readOnly",
  maxlength: "maxLength",
  colspan: "colSpan",
  rowspan: "rowSpan",
  viewbox: "viewBox",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "stroke-dasharray": "strokeDasharray",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
  "text-anchor": "textAnchor",
}

const ALLOWED_ATTRS = new Set(
  (
    "className id title role style alt src href target rel type name placeholder value defaultValue checked defaultChecked disabled readOnly required min max step maxLength rows cols colSpan rowSpan htmlFor tabIndex width height loading open dateTime lang dir hidden " +
    "viewBox fill stroke strokeWidth strokeLinecap strokeLinejoin strokeDasharray strokeOpacity fillOpacity fillRule clipRule d cx cy r rx ry x y x1 y1 x2 y2 points transform opacity offset stopColor stopOpacity gradientUnits gradientTransform textAnchor preserveAspectRatio xmlns"
  ).split(" "),
)

const URL_ATTRS = new Set(["href", "src"])

function safeUrl(value: string, tag: string, allowImages: boolean) {
  const url = value.trim()
  if (tag === "img") {
    if (!allowImages) return undefined
    if (/^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(url)) return url
  }
  if (/^(https?:|mailto:|tel:)/i.test(url)) return url
  return undefined
}

function safeStyle(value: JsxValue): React.CSSProperties | undefined {
  let entries: [string, JsxValue][] = []
  if (typeof value === "string") {
    entries = value
      .split(";")
      .map((decl) => decl.split(":"))
      .filter((pair) => pair.length >= 2)
      .map(([k, ...v]) => [
        (k as string).trim().replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
        v.join(":").trim(),
      ])
  } else if (value && typeof value === "object" && !Array.isArray(value)) {
    entries = Object.entries(value)
  }
  const style: Record<string, string | number> = {}
  for (const [key, v] of entries) {
    if (typeof v !== "string" && typeof v !== "number") continue
    const text = String(v)
    if (/url\s*\(|expression\s*\(|javascript:|@import/i.test(text)) continue
    if (/^(behavior|MozBinding)$/i.test(key)) continue
    // Fixed boxes could cover the host app; they render in flow instead.
    if (key === "position" && /fixed|sticky/i.test(text)) continue
    style[key] = v
  }
  return Object.keys(style).length ? (style as React.CSSProperties) : undefined
}

interface RenderOptions {
  components: Record<string, React.ElementType>
  allowImages: boolean
  unknownComponent: "unwrap" | "omit"
}

function toChild(value: JsxValue, key: number): React.ReactNode {
  if (value === null || value === undefined || typeof value === "boolean") return null
  if (typeof value === "string" || typeof value === "number") return value
  if (Array.isArray(value)) return value.map((v, i) => toChild(v, i))
  // Objects are not valid children in React; show nothing rather than crash.
  void key
  return null
}

function renderNodes(nodes: JsxNode[], options: RenderOptions, path = "0"): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${path}.${index}`
    if (node.kind === "text") return node.value
    if (node.kind === "expr") return node.unsupported ? null : toChild(node.value, index)
    const children = renderNodes(node.children, options, key)
    if (node.name === "") return <React.Fragment key={key}>{children}</React.Fragment>

    const isComponent = /^[A-Z]/.test(node.name)
    if (isComponent) {
      const Component =
        options.components[node.name] ??
        node.name
          .split(".")
          .reduce<unknown>(
            (acc, part) =>
              acc && (typeof acc === "object" || typeof acc === "function")
                ? (acc as Record<string, unknown>)[part]
                : undefined,
            options.components,
          )
      if (!Component) {
        return options.unknownComponent === "omit" ? null : (
          <React.Fragment key={key}>{children}</React.Fragment>
        )
      }
      const props: Record<string, unknown> = { key }
      for (const [name, value] of Object.entries(node.props)) {
        if (/^on[A-Z]/.test(name) || name === "ref" || name === "dangerouslySetInnerHTML") continue
        props[name] = value
      }
      return React.createElement(
        Component as React.ElementType,
        props,
        ...(children.length ? children : []),
      )
    }

    const tag = node.name.toLowerCase()
    if (DROPPED_TAGS.has(tag)) return null
    if (!ALLOWED_TAGS.has(tag)) return <React.Fragment key={key}>{children}</React.Fragment>
    // SVG gradient and clip tags are case sensitive.
    const element =
      tag === "lineargradient"
        ? "linearGradient"
        : tag === "radialgradient"
          ? "radialGradient"
          : tag === "clippath"
            ? "clipPath"
            : tag

    const props: Record<string, unknown> = { key }
    for (const [raw, value] of Object.entries(node.props)) {
      const name = ATTR_RENAME[raw.toLowerCase()] ?? raw
      const isData = /^(data|aria)-[\w-]+$/.test(name)
      if (!isData && !ALLOWED_ATTRS.has(name)) continue
      if (name === "style") {
        const style = safeStyle(value)
        if (style) props.style = style
        continue
      }
      if (URL_ATTRS.has(name)) {
        const url = typeof value === "string" ? safeUrl(value, tag, options.allowImages) : undefined
        if (url) props[name] = url
        continue
      }
      if (value !== null && typeof value === "object") continue
      props[name] = value
    }
    if (tag === "a") {
      props.target = "_blank"
      props.rel = "noopener noreferrer"
    }
    if (tag === "img") {
      if (!props.src) return null
      props.referrerPolicy = "no-referrer"
      props.loading = "lazy"
    }
    if (tag === "form") props.onSubmit = (event: React.FormEvent) => event.preventDefault()
    if (tag === "input" || tag === "textarea" || tag === "select") {
      // Uncontrolled, so React never warns about a value without onChange.
      if ("value" in props) {
        props.defaultValue = props.value
        delete props.value
      }
      if ("checked" in props) {
        props.defaultChecked = props.checked
        delete props.checked
      }
    }
    if (tag === "input" || tag === "img" || tag === "br" || tag === "hr" || tag === "col") {
      return React.createElement(element, props)
    }
    return React.createElement(element, props, ...children)
  })
}

/* -------------------------------------------------------------------------------------------------
 * Error boundary
 * -----------------------------------------------------------------------------------------------*/

class PreviewBoundary extends React.Component<
  {
    resetKey: string
    fallback: (error: Error) => React.ReactNode
    children: React.ReactNode
    onError?: (error: Error) => void
  },
  { error: Error | null; key: string }
> {
  state = { error: null as Error | null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  static getDerivedStateFromProps(
    props: { resetKey: string },
    state: { error: Error | null; key: string },
  ) {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey }
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error)
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children
  }
}

/* -------------------------------------------------------------------------------------------------
 * JsxPreview
 * -----------------------------------------------------------------------------------------------*/

interface JsxPreviewProps extends Omit<React.ComponentProps<"div">, "children" | "onError"> {
  /** JSX source. A whole component works too: the returned JSX is extracted. */
  jsx: string
  /** True while the model is still writing. Renders the complete part and holds the last good tree on errors. */
  streaming?: boolean
  /** Components the JSX may use, by tag name: `{ Button, Card }`. Nothing else capitalized renders. */
  components?: Record<string, React.ElementType>
  /** Values for `{name}` and `{user.name}` expressions. */
  bindings?: Record<string, unknown>
  /** Load images from remote hosts and data URLs. Defaults to true. */
  allowImages?: boolean
  /** What to do with a capitalized tag that is not in `components`. */
  unknownComponent?: "unwrap" | "omit"
  /** Called on a parse error (complete input only) or a render error. */
  onError?: (error: Error) => void
  /** Replace the calm fallback. */
  renderError?: (error: Error, source: string) => React.ReactNode
}

/** Where a parse error stopped, as a line and column in the source the caller passed. */
function errorLocation(error: Error, source: string) {
  if (!(error instanceof JsxParseError)) return null
  const extracted = extractJsx(source)
  const base = extracted ? source.indexOf(extracted) : -1
  if (base < 0) return null
  const offset = Math.min(source.length, base + error.position)
  const before = source.slice(0, offset)
  return { line: before.split("\n").length, column: offset - before.lastIndexOf("\n") }
}

function JsxPreviewFallback({ error, source }: { error: Error; source: string }) {
  const [showSource, setShowSource] = React.useState(false)
  const location = React.useMemo(() => errorLocation(error, source), [error, source])
  // The offset is noise once the line is named.
  const message = location ? error.message.replace(/ at \d+$/, "") : error.message
  const lines = React.useMemo(() => source.split("\n"), [source])
  const sourceRef = React.useRef<HTMLPreElement>(null)

  // Opening the source brings the failing line into view inside the box, never scrolling the page.
  React.useLayoutEffect(() => {
    const box = sourceRef.current
    const row = box?.querySelector<HTMLElement>("[data-error-line]")
    if (!box || !row) return
    box.scrollTop = Math.max(0, row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2)
  }, [showSource])

  return (
    <div role="alert" data-slot="jsx-preview-error" className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-2.5">
        <CircleAlertIcon className="text-chatcn-fg-subtle mt-0.5 size-4 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="chatcn-text-13 text-chatcn-fg font-medium">This preview could not render</p>
          <p className="chatcn-text-12 text-chatcn-fg-muted font-mono break-words">
            {location ? (
              <span className="text-chatcn-fg tabular-nums">Line {location.line}: </span>
            ) : null}
            {message}
          </p>
        </div>
        <Button
          size="xs"
          variant="ghost"
          aria-expanded={showSource}
          onClick={() => setShowSource((v) => !v)}
        >
          {showSource ? "Hide source" : "Show source"}
        </Button>
      </div>
      {showSource ? (
        <pre
          ref={sourceRef}
          data-slot="jsx-preview-source"
          className="rounded-chatcn-md bg-chatcn-inset chatcn-text-12 text-chatcn-fg-muted chatcn-scroll relative max-h-72 overflow-auto py-2.5 font-mono leading-5"
        >
          {lines.map((text, i) => {
            const failing = location?.line === i + 1
            return (
              <span
                key={i}
                data-error-line={failing ? "" : undefined}
                className={cn(
                  "grid grid-cols-[2.5rem_minmax(0,1fr)] pe-3",
                  failing && "bg-chatcn-red-bg text-chatcn-fg",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "pe-3 text-end tabular-nums select-none",
                    failing ? "text-chatcn-red" : "text-chatcn-fg-subtle",
                  )}
                >
                  {i + 1}
                </span>
                <span className="break-words whitespace-pre-wrap">{text || " "}</span>
              </span>
            )
          })}
        </pre>
      ) : null}
    </div>
  )
}

function JsxPreview({
  jsx,
  streaming = false,
  components,
  bindings,
  allowImages = true,
  unknownComponent = "unwrap",
  onError,
  renderError,
  className,
  style,
  ...props
}: JsxPreviewProps) {
  // Parsing can trail the stream by a frame without anyone noticing; typing stays smooth.
  const deferred = React.useDeferredValue(jsx)
  const source = streaming ? deferred : jsx
  const lastGood = React.useRef<JsxNode[]>([])

  const parsed = React.useMemo(() => {
    try {
      const result = parseJsx(source, { bindings, tolerant: streaming })
      lastGood.current = result.nodes
      return { nodes: result.nodes, error: null as Error | null }
    } catch (error) {
      // Mid-stream errors are usually a token away from fixing themselves: hold the last tree.
      if (streaming) return { nodes: lastGood.current, error: null }
      return { nodes: [], error: error as Error }
    }
  }, [source, bindings, streaming])

  React.useEffect(() => {
    if (parsed.error) onError?.(parsed.error)
  }, [parsed.error, onError])

  const fallback = (error: Error) =>
    renderError ? renderError(error, jsx) : <JsxPreviewFallback error={error} source={jsx} />

  let content: React.ReactNode
  if (parsed.error) content = fallback(parsed.error)
  else {
    const options: RenderOptions = { components: components ?? {}, allowImages, unknownComponent }
    content = (
      <PreviewBoundary resetKey={source} fallback={fallback} onError={onError}>
        {renderNodes(parsed.nodes, options)}
      </PreviewBoundary>
    )
  }

  return (
    <div
      data-slot="jsx-preview"
      data-streaming={streaming ? "" : undefined}
      className={cn("chatcn-scroll relative isolate min-w-0 overflow-auto", className)}
      // Contain paint and layout: fixed children stay inside, nothing paints over the app.
      style={{ contain: "layout paint", ...style }}
      {...props}
    >
      {content}
    </div>
  )
}

export type { JsxNode, JsxPreviewProps, JsxValue }
export { extractJsx, JsxParseError, JsxPreview, parseJsx }
