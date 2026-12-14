"use client"

import * as React from "react"
import { ChevronRightIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** A JSON Schema subset: what tool and API schemas actually use. */
interface SchemaNode {
  type?: string | string[]
  description?: string
  properties?: Record<string, SchemaNode>
  required?: string[]
  items?: SchemaNode
  enum?: (string | number | boolean | null)[]
  format?: string
  default?: unknown
  example?: unknown
  nullable?: boolean
}

interface SchemaParameter {
  name: string
  in: "path" | "query" | "header" | "cookie"
  required?: boolean
  schema?: SchemaNode
  description?: string
}

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS"

interface SchemaDisplayLabels {
  parameters: string
  request: string
  response: string
  required: string
  oneOf: string
  defaultValue: string
  expand: (name: string) => string
}

const defaultLabels: SchemaDisplayLabels = {
  parameters: "Parameters",
  request: "Request body",
  response: "Response",
  required: "required",
  oneOf: "one of",
  defaultValue: "default",
  expand: (name) => `Show the fields of ${name}`,
}

interface SchemaDisplayProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** For an HTTP endpoint. Leave out for a tool's input schema. */
  method?: HttpMethod
  /** `/v1/invoices/{id}`: path parameters are marked. */
  path?: string
  /** A tool name, shown when there is no method and path. */
  title?: React.ReactNode
  description?: React.ReactNode
  parameters?: SchemaParameter[]
  requestBody?: SchemaNode
  responseBody?: SchemaNode
  /** How many levels open on mount. Default 1. */
  defaultDepth?: number
  labels?: Partial<SchemaDisplayLabels>
}

const methodTone: Record<HttpMethod, string> = {
  GET: "text-chatcn-blue",
  HEAD: "text-chatcn-blue",
  OPTIONS: "text-chatcn-fg-muted",
  POST: "text-chatcn-green",
  PUT: "text-chatcn-amber",
  PATCH: "text-chatcn-amber",
  DELETE: "text-chatcn-red",
}

const typeOf = (node: SchemaNode): string => {
  const t = Array.isArray(node.type) ? node.type.join(" | ") : node.type
  if (t === "array" && node.items) return `${typeOf(node.items)}[]`
  return [t ?? (node.properties ? "object" : "any"), node.nullable ? "null" : null]
    .filter(Boolean)
    .join(" | ")
}

const isBranch = (node: SchemaNode) =>
  Boolean(node.properties && Object.keys(node.properties).length) ||
  Boolean(node.items?.properties && Object.keys(node.items.properties).length)

const childrenOf = (node: SchemaNode) => node.properties ?? node.items?.properties ?? {}
const requiredOf = (node: SchemaNode) => node.required ?? node.items?.required ?? []

/* -------------------------------------------------------------------------------------------------
 * Field
 * -----------------------------------------------------------------------------------------------*/

function Field({
  name,
  node,
  required,
  depth,
  openDepth,
  labels,
  tag,
}: {
  name: string
  node: SchemaNode
  required: boolean
  /** Where a parameter goes: path, query, header. */
  tag?: string
  depth: number
  openDepth: number
  labels: SchemaDisplayLabels
}) {
  const branch = isBranch(node)
  const [open, setOpen] = React.useState(depth < openDepth)
  const id = React.useId()
  const kids = childrenOf(node)
  const req = requiredOf(node)

  const head = (
    <>
      <span className="text-chatcn-fg font-mono font-medium">{name}</span>
      <span className="text-chatcn-fg-subtle font-mono">{typeOf(node)}</span>
      {node.format ? (
        <span className="text-chatcn-fg-subtle font-mono">({node.format})</span>
      ) : null}
      {tag ? <span className="chatcn-text-12 text-chatcn-fg-subtle">{tag}</span> : null}
      {required ? (
        <span className="chatcn-text-12 text-chatcn-amber font-medium">{labels.required}</span>
      ) : null}
    </>
  )

  return (
    <li className="flex min-w-0 flex-col">
      <div className="flex min-w-0 flex-col gap-1 py-2">
        {branch ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((o) => !o)}
            className="chatcn-focus rounded-chatcn-xs chatcn-text-13 -ms-5 flex min-w-0 flex-wrap items-baseline gap-x-2 text-start"
          >
            <ChevronRightIcon
              aria-hidden="true"
              className={cn(
                "text-chatcn-fg-subtle size-3.5 shrink-0 translate-y-0.5 transition-transform duration-150 rtl:-scale-x-100",
                open && "rotate-90 rtl:-rotate-90",
              )}
            />
            {head}
          </button>
        ) : (
          <div className="chatcn-text-13 flex min-w-0 flex-wrap items-baseline gap-x-2">{head}</div>
        )}
        {node.description ? (
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{node.description}</p>
        ) : null}
        {node.enum?.length ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle flex flex-wrap items-center gap-1.5">
            <span>{labels.oneOf}</span>
            {node.enum.map((v) => (
              <code
                key={String(v)}
                className="bg-chatcn-fill rounded-chatcn-xs text-chatcn-fg px-1 font-mono"
              >
                {JSON.stringify(v)}
              </code>
            ))}
          </p>
        ) : null}
        {node.default !== undefined ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle">
            {labels.defaultValue}{" "}
            <code className="text-chatcn-fg font-mono">{JSON.stringify(node.default)}</code>
          </p>
        ) : null}
      </div>
      {branch && open ? (
        <ul id={id} className="border-chatcn-border ms-[-0.6rem] flex flex-col border-s ps-5">
          {Object.entries(kids).map(([k, v]) => (
            <Field
              key={k}
              name={k}
              node={v}
              required={req.includes(k)}
              depth={depth + 1}
              openDepth={openDepth}
              labels={labels}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-chatcn-border flex flex-col border-t px-4 pt-3 pb-2">
      <h4 className="chatcn-text-12 text-chatcn-fg-subtle font-medium">{title}</h4>
      {children}
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SchemaDisplay
 * -----------------------------------------------------------------------------------------------*/

/**
 * An API endpoint or a tool's input, readable. The method and path come first, with path
 * parameters marked; then the parameters and the request and response bodies as a typed tree:
 * every field with its type, format, whether it is required, the values it allows and its
 * default. Nested objects fold, so a large schema opens at the top level and you go as deep as
 * you need.
 */
function SchemaDisplay({
  method,
  path,
  title,
  description,
  parameters = [],
  requestBody,
  responseBody,
  defaultDepth = 1,
  labels: labelsProp,
  className,
  ...props
}: SchemaDisplayProps) {
  const labels = { ...defaultLabels, ...labelsProp }

  const tree = (node: SchemaNode) => {
    const kids = childrenOf(node)
    const req = requiredOf(node)
    const entries = Object.entries(kids)
    if (entries.length === 0) {
      return <p className="chatcn-text-13 text-chatcn-fg-subtle py-2 font-mono">{typeOf(node)}</p>
    }
    return (
      <ul className="flex flex-col ps-5">
        {entries.map(([k, v]) => (
          <Field
            key={k}
            name={k}
            node={v}
            required={req.includes(k)}
            depth={1}
            openDepth={defaultDepth}
            labels={labels}
          />
        ))}
      </ul>
    )
  }

  return (
    <div
      data-slot="schema-display"
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm chatcn-text-14 text-chatcn-fg w-full overflow-hidden",
        className,
      )}
      {...props}
    >
      <div className="flex flex-col gap-1.5 px-4 py-3">
        <div className="flex min-w-0 items-baseline gap-2.5 font-mono">
          {method ? (
            <span className={cn("chatcn-text-13 shrink-0 font-semibold", methodTone[method])}>
              {method}
            </span>
          ) : null}
          {path ? (
            <span className="chatcn-text-14 min-w-0 [overflow-wrap:anywhere]">
              {path.split(/(\{[^}]+\})/g).map((part, i) =>
                part.startsWith("{") ? (
                  <span key={i} className="text-chatcn-accent">
                    {part}
                  </span>
                ) : (
                  part.split("/").map((seg, j) => (
                    <React.Fragment key={`${i}-${j}`}>
                      {j > 0 ? (
                        <>
                          /<wbr />
                        </>
                      ) : null}
                      {seg}
                    </React.Fragment>
                  ))
                ),
              )}
            </span>
          ) : (
            <span className="chatcn-text-14 font-medium">{title}</span>
          )}
        </div>
        {description ? (
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{description}</p>
        ) : null}
      </div>

      {parameters.length ? (
        <Section title={labels.parameters}>
          <ul className="flex flex-col ps-5">
            {parameters.map((p) => (
              <Field
                key={`${p.in}-${p.name}`}
                name={p.name}
                node={{ ...(p.schema ?? {}), description: p.description ?? p.schema?.description }}
                tag={`in ${p.in}`}
                required={Boolean(p.required)}
                depth={1}
                openDepth={defaultDepth}
                labels={labels}
              />
            ))}
          </ul>
        </Section>
      ) : null}
      {requestBody ? <Section title={labels.request}>{tree(requestBody)}</Section> : null}
      {responseBody ? <Section title={labels.response}>{tree(responseBody)}</Section> : null}
    </div>
  )
}

export type { HttpMethod, SchemaDisplayLabels, SchemaDisplayProps, SchemaNode, SchemaParameter }
export { SchemaDisplay }
