"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { StepTimer } from "@/components/ui/chatcn/step-timer"
import { TASK_STATUS_TEXT, type TaskStatus, TaskStatusGlyph } from "@/components/ui/chatcn/task"
import { MaximizeIcon, MinusIcon, PlusIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface WorkflowNode {
  id: string
  label: string
  /** Mono context under the label: the tool, the model, the file. */
  detail?: string
  status: TaskStatus
  /** Text at the end of the node. Replaces the timer. */
  meta?: React.ReactNode
  /** Final run time in ms, shown once done, with a decimal under 10 s. */
  durationMs?: number
  /** Epoch ms when the node started. Ticks in whole seconds while in progress. */
  startedAt?: number
  /** Manual position of the node's top-left corner in px. Omit both for automatic layout. */
  x?: number
  y?: number
}

interface WorkflowEdge {
  from: string
  to: string
  /** A word on the edge: "approved", "on failure". */
  label?: string
}

interface WorkflowProps extends Omit<React.ComponentProps<"div">, "onSelect"> {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  /**
   * Animate the edges flowing into running nodes. Defaults to true while any node is in
   * progress. Static under reduced motion.
   */
  running?: boolean
  selectedId?: string
  onSelect?: (id: string) => void
  /** Drag to pan, Ctrl or Cmd plus wheel (or pinch) to zoom, with zoom controls. */
  interactive?: boolean
  /** Viewport height when interactive. Defaults to the graph's own height, capped at 480. */
  height?: number
  /** Accessible name of the graph. */
  label?: string
  nodeWidth?: number
  nodeHeight?: number
}

/* -------------------------------------------------------------------------------------------------
 * Layout: a layered left-to-right layout. Each node's column is its longest path from a source,
 * rows follow the order you pass nodes in, and short columns center against the tallest.
 * -----------------------------------------------------------------------------------------------*/

const GAP_X = 48
const GAP_Y = 16
const PAD = 16
const RADIUS = 8

interface Placed extends WorkflowNode {
  px: number
  py: number
  rank: number
}

function layout(nodes: WorkflowNode[], edges: WorkflowEdge[], w: number, h: number) {
  const ids = new Set(nodes.map((n) => n.id))
  const incoming = new Map<string, string[]>()
  for (const n of nodes) incoming.set(n.id, [])
  for (const e of edges) {
    if (ids.has(e.from) && ids.has(e.to)) incoming.get(e.to)?.push(e.from)
  }
  const rank = new Map<string, number>()
  const visiting = new Set<string>()
  const rankOf = (id: string): number => {
    const known = rank.get(id)
    if (known !== undefined) return known
    // A cycle back to a node being ranked counts as a source, so loops never hang the layout.
    if (visiting.has(id)) return 0
    visiting.add(id)
    const parents = incoming.get(id) ?? []
    const r = parents.length === 0 ? 0 : Math.max(...parents.map(rankOf)) + 1
    visiting.delete(id)
    rank.set(id, r)
    return r
  }
  const columns: WorkflowNode[][] = []
  for (const n of nodes) {
    const r = rankOf(n.id)
    if (!columns[r]) columns[r] = []
    columns[r]?.push(n)
  }
  const tallest = Math.max(1, ...columns.map((c) => c?.length ?? 0))
  const placed: Placed[] = []
  columns.forEach((column, r) => {
    if (!column) return
    const offset = ((tallest - column.length) * (h + GAP_Y)) / 2
    column.forEach((n, row) => {
      placed.push({
        ...n,
        rank: r,
        px: n.x ?? PAD + r * (w + GAP_X),
        py: n.y ?? PAD + offset + row * (h + GAP_Y),
      })
    })
  })
  const width = Math.max(0, ...placed.map((p) => p.px + w)) + PAD
  const height = Math.max(0, ...placed.map((p) => p.py + h)) + PAD
  return { placed, width, height }
}

/** An orthogonal path with rounded corners, from a source's right port to a target's left port. */
function edgePath(x1: number, y1: number, x2: number, y2: number) {
  const dy = y2 - y1
  if (Math.abs(dy) < 1) return `M ${x1} ${y1} H ${x2}`
  if (x2 <= x1 + RADIUS * 2) {
    // Backwards or cramped: a soft curve reads better than a knot of corners.
    const c = Math.max(40, (x1 - x2) / 2 + 40)
    return `M ${x1} ${y1} C ${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`
  }
  const mx = x1 + (x2 - x1) / 2
  const r = Math.min(RADIUS, Math.abs(dy) / 2, (x2 - x1) / 2)
  const s = Math.sign(dy)
  return [
    `M ${x1} ${y1}`,
    `H ${mx - r}`,
    `Q ${mx} ${y1} ${mx} ${y1 + s * r}`,
    `V ${y2 - s * r}`,
    `Q ${mx} ${y2} ${mx + r} ${y2}`,
    `H ${x2}`,
  ].join(" ")
}

type EdgeState = "pending" | "done" | "active" | "failed"

function edgeState(from?: WorkflowNode, to?: WorkflowNode): EdgeState {
  if (!from || !to) return "pending"
  if (to.status === "failed" && from.status === "done") return "failed"
  if (from.status === "done" && to.status === "in-progress") return "active"
  if (from.status === "done" && to.status !== "pending" && to.status !== "blocked") return "done"
  return "pending"
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  )
}

/* -------------------------------------------------------------------------------------------------
 * Edge
 * -----------------------------------------------------------------------------------------------*/

/**
 * One edge. The active one (into a running node) carries a dashed overlay whose dash offset flows
 * toward the target while the workflow runs: direction without decoration. The flow uses the Web
 * Animations API, stops when the run stops and never starts under reduced motion.
 */
function WorkflowEdgePath({
  d,
  state,
  flowing,
}: {
  d: string
  state: EdgeState
  flowing: boolean
}) {
  const flowRef = React.useRef<SVGPathElement>(null)
  React.useEffect(() => {
    const path = flowRef.current
    if (!path || !flowing || prefersReducedMotion() || typeof path.animate !== "function") return
    const animation = path.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -12 }], {
      duration: 700,
      iterations: Number.POSITIVE_INFINITY,
      easing: "linear",
    })
    return () => animation.cancel()
  }, [flowing])

  return (
    <g data-edge-state={state}>
      <path
        d={d}
        fill="none"
        strokeWidth={1.25}
        strokeLinecap="round"
        className={cn(
          state === "pending" && "stroke-chatcn-border-strong",
          state === "done" && "stroke-chatcn-fg-faint",
          state === "active" &&
            (flowing ? "stroke-chatcn-border-strong" : "stroke-chatcn-fg-faint"),
          state === "failed" && "stroke-chatcn-fg-faint",
        )}
      />
      {state === "active" && flowing ? (
        <path
          ref={flowRef}
          d={d}
          fill="none"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeDasharray="4 8"
          className="stroke-chatcn-fg motion-reduce:[stroke-dasharray:none]"
        />
      ) : null}
    </g>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Workflow
 * -----------------------------------------------------------------------------------------------*/

/**
 * A node graph of an agent workflow with live status. Nodes are real buttons on a roving tab
 * stop: Tab enters the graph, arrow keys follow the edges and the columns. Edges are SVG paths
 * with rounded corners. No dependencies.
 */
function Workflow({
  nodes,
  edges,
  running: runningProp,
  selectedId,
  onSelect,
  interactive = false,
  height: heightProp,
  label = "Workflow",
  nodeWidth = 184,
  nodeHeight = 52,
  className,
  ...props
}: WorkflowProps) {
  const { placed, width, height } = React.useMemo(
    () => layout(nodes, edges, nodeWidth, nodeHeight),
    [nodes, edges, nodeWidth, nodeHeight],
  )
  const byId = React.useMemo(() => new Map(placed.map((p) => [p.id, p])), [placed])
  const running = runningProp ?? nodes.some((n) => n.status === "in-progress")
  const [focusId, setFocusId] = React.useState<string | undefined>(
    () => nodes.find((n) => n.status === "in-progress")?.id ?? nodes[0]?.id,
  )
  const tabStop = byId.has(focusId ?? "") ? focusId : placed[0]?.id
  const nodeRefs = React.useRef(new Map<string, HTMLButtonElement>())
  const viewportRef = React.useRef<HTMLDivElement>(null)

  /* Pan and zoom ------------------------------------------------------------------------------ */
  const viewHeight = heightProp ?? Math.min(480, height)
  const [view, setView] = React.useState({ x: 0, y: 0, k: 1 })
  const [panning, setPanning] = React.useState(false)
  const pan = React.useRef<{ id: number; x: number; y: number; vx: number; vy: number } | null>(
    null,
  )

  const fit = React.useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const k = Math.min(1, el.clientWidth / width, viewHeight / height)
    setView({ k, x: (el.clientWidth - width * k) / 2, y: (viewHeight - height * k) / 2 })
  }, [width, height, viewHeight])

  React.useLayoutEffect(() => {
    if (interactive) fit()
  }, [interactive, fit])

  const zoomTo = (k: number, cx?: number, cy?: number) => {
    const el = viewportRef.current
    if (!el) return
    const next = Math.max(0.4, Math.min(2, k))
    const ox = cx ?? el.clientWidth / 2
    const oy = cy ?? viewHeight / 2
    setView((v) => ({
      k: next,
      x: ox - ((ox - v.x) / v.k) * next,
      y: oy - ((oy - v.y) / v.k) * next,
    }))
  }

  // Ctrl or Cmd plus wheel zooms (trackpad pinch arrives this way). A plain wheel scrolls the page.
  React.useEffect(() => {
    const el = viewportRef.current
    if (!el || !interactive) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      setView((v) => {
        const k = Math.max(0.4, Math.min(2, v.k * Math.exp(-event.deltaY * 0.01)))
        const ox = event.clientX - rect.left
        const oy = event.clientY - rect.top
        return { k, x: ox - ((ox - v.x) / v.k) * k, y: oy - ((oy - v.y) / v.k) * k }
      })
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [interactive])

  /** Keeps a node focused with the keyboard inside the viewport. */
  const reveal = (id: string) => {
    const el = viewportRef.current
    const node = byId.get(id)
    if (!interactive || !el || !node) return
    setView((v) => {
      const left = node.px * v.k + v.x
      const top = node.py * v.k + v.y
      const right = left + nodeWidth * v.k
      const bottom = top + nodeHeight * v.k
      let { x, y } = v
      if (left < PAD) x += PAD - left
      else if (right > el.clientWidth - PAD) x -= right - (el.clientWidth - PAD)
      if (top < PAD) y += PAD - top
      else if (bottom > viewHeight - PAD) y -= bottom - (viewHeight - PAD)
      return x === v.x && y === v.y ? v : { ...v, x, y }
    })
  }

  /* Keyboard ---------------------------------------------------------------------------------- */
  const focusNode = (id: string | undefined) => {
    if (!id) return
    setFocusId(id)
    reveal(id)
    nodeRefs.current.get(id)?.focus({ preventScroll: interactive })
  }

  const neighbor = (id: string, key: string): string | undefined => {
    const node = byId.get(id)
    if (!node) return undefined
    const nearest = (candidates: Placed[]) =>
      candidates.sort(
        (a, b) =>
          Math.abs(a.py - node.py) - Math.abs(b.py - node.py) ||
          Math.abs(a.px - node.px) - Math.abs(b.px - node.px),
      )[0]?.id
    if (key === "ArrowRight" || key === "ArrowLeft") {
      const forward = key === "ArrowRight"
      const linked = edges
        .filter((e) => (forward ? e.from === id : e.to === id))
        .map((e) => byId.get(forward ? e.to : e.from))
        .filter((n): n is Placed => n !== undefined)
      if (linked.length > 0) return nearest(linked)
      return nearest(placed.filter((p) => (forward ? p.px > node.px : p.px < node.px)))
    }
    const down = key === "ArrowDown"
    const column = placed
      .filter(
        (p) => Math.abs(p.px - node.px) < nodeWidth / 2 && (down ? p.py > node.py : p.py < node.py),
      )
      .sort((a, b) => (down ? a.py - b.py : b.py - a.py))
    return column[0]?.id
  }

  const contentStyle: React.CSSProperties = interactive
    ? {
        width,
        height,
        transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
        transformOrigin: "0 0",
      }
    : { width, height }

  return (
    <div
      data-slot="workflow"
      data-running={running ? "" : undefined}
      className={cn("chatcn-text-14 text-chatcn-fg relative min-w-0", className)}
      {...props}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a graph viewport, not a form group */}
      <div
        ref={viewportRef}
        role="group"
        aria-roledescription="workflow graph"
        aria-label={label}
        data-panning={panning ? "" : undefined}
        className={cn(
          "relative min-w-0",
          interactive
            ? "cursor-grab touch-none overflow-hidden data-[panning]:cursor-grabbing"
            : "chatcn-scroll overflow-x-auto overscroll-x-contain",
        )}
        style={interactive ? { height: viewHeight } : undefined}
        onPointerDown={(event) => {
          if (!interactive || event.button !== 0) return
          if ((event.target as HTMLElement).closest("[data-slot=workflow-node]")) return
          event.currentTarget.setPointerCapture(event.pointerId)
          pan.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            vx: view.x,
            vy: view.y,
          }
          setPanning(true)
        }}
        onPointerMove={(event) => {
          const p = pan.current
          if (!p || p.id !== event.pointerId) return
          setView((v) => ({ ...v, x: p.vx + event.clientX - p.x, y: p.vy + event.clientY - p.y }))
        }}
        onPointerUp={() => {
          pan.current = null
          setPanning(false)
        }}
        onPointerCancel={() => {
          pan.current = null
          setPanning(false)
        }}
      >
        <div className="relative" style={contentStyle}>
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {edges.map((edge) => {
              const from = byId.get(edge.from)
              const to = byId.get(edge.to)
              if (!from || !to) return null
              const x1 = from.px + nodeWidth
              const y1 = from.py + nodeHeight / 2
              const x2 = to.px
              const y2 = to.py + nodeHeight / 2
              const state = edgeState(from, to)
              return (
                <WorkflowEdgePath
                  key={`${edge.from}->${edge.to}`}
                  d={edgePath(x1, y1, x2, y2)}
                  state={state}
                  flowing={running && state === "active"}
                />
              )
            })}
          </svg>

          {edges.map((edge) => {
            const from = byId.get(edge.from)
            const to = byId.get(edge.to)
            if (!edge.label || !from || !to) return null
            const x = (from.px + nodeWidth + to.px) / 2
            const y = (from.py + to.py) / 2 + nodeHeight / 2
            return (
              <span
                key={`label-${edge.from}->${edge.to}`}
                aria-hidden="true"
                className="bg-chatcn-card shadow-chatcn-border rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-subtle pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 px-1 leading-4 whitespace-nowrap"
                style={{ left: x, top: y }}
              >
                {edge.label}
              </span>
            )
          })}

          {placed.map((node) => {
            const selected = node.id === selectedId
            const current = node.status === "in-progress"
            return (
              <button
                key={node.id}
                ref={(el) => {
                  if (el) nodeRefs.current.set(node.id, el)
                  else nodeRefs.current.delete(node.id)
                }}
                type="button"
                data-slot="workflow-node"
                data-task-status={node.status}
                data-selected={selected ? "" : undefined}
                tabIndex={node.id === tabStop ? 0 : -1}
                aria-pressed={onSelect ? selected : undefined}
                onFocus={() => setFocusId(node.id)}
                onClick={() => onSelect?.(node.id)}
                onKeyDown={(event) => {
                  let next: string | undefined
                  if (event.key.startsWith("Arrow")) next = neighbor(node.id, event.key)
                  else if (event.key === "Home") next = placed[0]?.id
                  else if (event.key === "End") next = placed[placed.length - 1]?.id
                  else return
                  event.preventDefault()
                  focusNode(next)
                }}
                className={cn(
                  "rounded-chatcn-md bg-chatcn-card absolute flex items-center gap-2.5 px-3 text-start outline-none",
                  "ease-chatcn-standard transition-[box-shadow,background-color] duration-150",
                  current
                    ? "shadow-[0_0_0_1px_var(--chatcn-fg)]"
                    : "shadow-chatcn-xs hover:shadow-chatcn-sm-hover",
                  node.status === "skipped" || node.status === "cancelled" ? "opacity-60" : "",
                  selected && "bg-chatcn-fill",
                  "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:outline-offset-2",
                  "forced-colors:outline-1 forced-colors:outline-solid",
                )}
                style={{ left: node.px, top: node.py, width: nodeWidth, height: nodeHeight }}
              >
                <TaskStatusGlyph status={node.status} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={cn(
                      "chatcn-text-13 truncate font-medium",
                      node.status === "pending" ? "text-chatcn-fg-muted" : "text-chatcn-fg",
                    )}
                  >
                    {node.label}
                    {/* The name comes from the visible text, plus the status in words. */}
                    <span className="sr-only">
                      , {TASK_STATUS_TEXT[node.status].toLowerCase()},{" "}
                    </span>
                  </span>
                  {node.detail ? (
                    <span className="chatcn-text-12 text-chatcn-fg-subtle truncate font-mono">
                      {node.detail}
                    </span>
                  ) : null}
                </span>
                {node.meta ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
                    {node.meta}
                  </span>
                ) : node.status === "failed" ? (
                  <span className="chatcn-text-12 text-chatcn-red shrink-0">Failed</span>
                ) : (node.status === "in-progress" && node.startedAt !== undefined) ||
                  (node.status === "done" && node.durationMs !== undefined) ? (
                  <StepTimer
                    running={node.status === "in-progress"}
                    startedAt={node.startedAt}
                    durationMs={node.durationMs}
                    className="shrink-0"
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {interactive ? (
        <div className="bg-chatcn-surface shadow-chatcn-sm rounded-chatcn-md absolute end-2 bottom-2 flex items-center gap-0.5 p-0.5">
          <Button size="icon-xs" aria-label="Zoom out" onClick={() => zoomTo(view.k / 1.2)}>
            <MinusIcon />
          </Button>
          <span className="chatcn-text-12 text-chatcn-fg-subtle w-10 text-center tabular-nums">
            {Math.round(view.k * 100)}%
          </span>
          <Button size="icon-xs" aria-label="Zoom in" onClick={() => zoomTo(view.k * 1.2)}>
            <PlusIcon />
          </Button>
          <span aria-hidden="true" className="bg-chatcn-border mx-0.5 h-4 w-px" />
          <Button size="icon-xs" aria-label="Fit to view" onClick={fit}>
            <MaximizeIcon />
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export type { WorkflowEdge, WorkflowNode, WorkflowProps }
export { Workflow }
