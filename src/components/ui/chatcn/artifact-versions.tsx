"use client"

import { Menu } from "@base-ui/react/menu"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface ArtifactVersion {
  id: string
  /** Shown in the list. Defaults to `Version 3`. */
  label?: string
  /** When this version was written. Drives "Edited 2 min ago". */
  createdAt?: Date | number | string
  /** Lines added since the previous version. Computed from `content` when omitted. */
  additions?: number
  /** Lines removed since the previous version. Computed from `content` when omitted. */
  deletions?: number
  /** One line on what changed, for example the user request that produced it. */
  summary?: string
  /** Full content of this version. Only used to compute the diff summary. */
  content?: string
}

interface ArtifactVersionsProps extends Omit<React.ComponentProps<"div">, "onChange"> {
  /** Oldest first. */
  versions: ArtifactVersion[]
  value?: string
  defaultValue?: string
  onValueChange?: (id: string) => void
  /** Show "Edited 2 min ago" and the diff summary next to the switcher. */
  showMeta?: boolean
  disabled?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = "\u00a0"
const MINUS = "\u2212"

/**
 * Line diff counts between two texts. Exact LCS for normal artifact sizes; above about four
 * million cell comparisons it falls back to a multiset count, which is close and never slow.
 */
function diffLines(previous: string, next: string): { additions: number; deletions: number } {
  const a = previous.split("\n")
  const b = next.split("\n")
  // Trim the shared head and tail first: most edits touch a small region.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length - 1
  let endB = b.length - 1
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--
    endB--
  }
  const x = a.slice(start, endA + 1)
  const y = b.slice(start, endB + 1)
  if (x.length === 0 || y.length === 0) return { additions: y.length, deletions: x.length }

  let common = 0
  if (x.length * y.length <= 4_000_000) {
    let prev = new Uint32Array(y.length + 1)
    let row = new Uint32Array(y.length + 1)
    for (let i = 1; i <= x.length; i++) {
      for (let j = 1; j <= y.length; j++) {
        row[j] =
          x[i - 1] === y[j - 1]
            ? (prev[j - 1] as number) + 1
            : Math.max(prev[j] as number, row[j - 1] as number)
      }
      ;[prev, row] = [row, prev]
    }
    common = prev[y.length] as number
  } else {
    const counts = new Map<string, number>()
    for (const line of x) counts.set(line, (counts.get(line) ?? 0) + 1)
    for (const line of y) {
      const n = counts.get(line) ?? 0
      if (n > 0) {
        common++
        counts.set(line, n - 1)
      }
    }
  }
  return { additions: y.length - common, deletions: x.length - common }
}

function toTime(value: ArtifactVersion["createdAt"]) {
  if (value === undefined) return undefined
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isNaN(t) ? undefined : t
}

/** "just now", "2 min ago", "3 h ago", "yesterday", then a short date. */
function formatRelative(time: number, now: number) {
  const s = Math.max(0, Math.round((now - time) / 1000))
  if (s < 45) return "just now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m}${NBSP}min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}${NBSP}h ago`
  if (h < 48) return "yesterday"
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

/** Re-renders every 30 seconds so relative times stay true without ticking visibly. */
function useNow(active: boolean, fallback: number) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  // Until then times read relative to the newest one, so the first render is stable.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [active])
  return now ?? fallback
}

function statsFor(versions: ArtifactVersion[], index: number) {
  const version = versions[index]
  if (!version) return undefined
  if (version.additions !== undefined || version.deletions !== undefined) {
    return { additions: version.additions ?? 0, deletions: version.deletions ?? 0 }
  }
  const previous = versions[index - 1]
  if (index === 0) {
    return version.content !== undefined
      ? { additions: version.content.split("\n").length, deletions: 0 }
      : undefined
  }
  if (version.content === undefined || previous?.content === undefined) return undefined
  return diffLines(previous.content, version.content)
}

function DiffStat({
  additions,
  deletions,
  className,
}: {
  additions: number
  deletions: number
  className?: string
}) {
  return (
    <span
      data-slot="artifact-diff-stat"
      className={cn("chatcn-text-12 inline-flex gap-1.5 font-mono tabular-nums", className)}
    >
      <span className="text-chatcn-fg-muted">
        <span className="sr-only">{additions} lines added</span>
        <span aria-hidden="true">+{additions}</span>
      </span>
      <span className="text-chatcn-fg-subtle">
        <span className="sr-only">{deletions} lines removed</span>
        <span aria-hidden="true">
          {MINUS}
          {deletions}
        </span>
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ArtifactVersions
 * -----------------------------------------------------------------------------------------------*/

function ArtifactVersions({
  versions,
  value: valueProp,
  defaultValue,
  onValueChange,
  showMeta = false,
  disabled = false,
  className,
  ...props
}: ArtifactVersionsProps) {
  const [valueState, setValueState] = React.useState(
    () => defaultValue ?? versions.at(-1)?.id ?? "",
  )
  const value = valueProp ?? valueState
  const index = Math.max(
    0,
    versions.findIndex((v) => v.id === value),
  )
  const current = versions[index]
  const latestIndex = versions.length - 1
  const hasTimes = versions.some((v) => v.createdAt !== undefined)
  const newest = Math.max(0, ...versions.map((v) => toTime(v.createdAt) ?? 0))
  const now = useNow(hasTimes, newest)

  // A new version arriving moves an uncontrolled switcher to it, the way a fresh edit should.
  const lastLatest = React.useRef(versions.at(-1)?.id)
  React.useEffect(() => {
    const latest = versions.at(-1)?.id
    if (latest === lastLatest.current) return
    const wasOnLatest = valueState === lastLatest.current
    lastLatest.current = latest
    if (valueProp === undefined && latest && wasOnLatest) setValueState(latest)
  }, [versions, valueProp, valueState])

  const select = (id: string) => {
    if (valueProp === undefined) setValueState(id)
    onValueChange?.(id)
  }

  if (!current) return null
  const time = toTime(current.createdAt)
  const stats = statsFor(versions, index)
  const single = versions.length < 2

  return (
    <div
      data-slot="artifact-versions"
      className={cn("flex min-w-0 items-center gap-2", className)}
      {...props}
    >
      <div className="flex shrink-0 items-center">
        <Button
          size="icon-xs"
          aria-label="Previous version"
          disabled={disabled || index === 0}
          onClick={() => select(versions[index - 1]?.id ?? current.id)}
        >
          <ChevronLeftIcon className="rtl:-scale-x-100" />
        </Button>
        <Menu.Root>
          <Menu.Trigger
            disabled={disabled || single}
            aria-label={`v${index + 1} of ${versions.length}, choose a version`}
            className={cn(
              "chatcn-focus rounded-chatcn-sm chatcn-text-12 text-chatcn-fg inline-flex h-6 items-center gap-1 px-1.5 font-medium whitespace-nowrap tabular-nums select-none",
              "ease-chatcn-standard transition-colors duration-150",
              "hover:bg-chatcn-fill-hover data-[popup-open]:bg-chatcn-fill-hover disabled:pointer-events-none",
            )}
          >
            {/* The trailing space keeps the computed text "v4 of 4", matching the accessible name. */}
            {`v${index + 1} `}
            {single ? null : (
              <>
                <span className="text-chatcn-fg-subtle font-normal @max-[26rem]:hidden">
                  of {versions.length}
                </span>
                <ChevronsUpDownIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3" />
              </>
            )}
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner side="bottom" align="end" sideOffset={6} className="z-50 outline-none">
              <Menu.Popup
                data-slot="artifact-versions-menu"
                className={cn(
                  "rounded-chatcn-lg bg-chatcn-surface shadow-chatcn-lg chatcn-scroll max-h-(--available-height) w-72 overflow-y-auto p-1 outline-none",
                  "ease-chatcn-out origin-(--transform-origin) transition-[opacity,scale] duration-180",
                  "data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
                  "data-[ending-style]:scale-98 data-[ending-style]:opacity-0 data-[ending-style]:duration-140",
                  "data-[instant]:transition-none motion-reduce:transition-opacity",
                )}
              >
                <Menu.RadioGroup value={current.id} onValueChange={(id: string) => select(id)}>
                  {versions
                    .map((version, i) => ({ version, i }))
                    .reverse()
                    .map(({ version, i }) => {
                      const t = toTime(version.createdAt)
                      const s = statsFor(versions, i)
                      return (
                        <Menu.RadioItem
                          key={version.id}
                          value={version.id}
                          closeOnClick
                          className={cn(
                            "rounded-chatcn-md grid cursor-default grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2 px-2 py-1.5 outline-none select-none",
                            "data-[highlighted]:bg-chatcn-fill-hover",
                          )}
                        >
                          <span className="grid h-5 place-items-center">
                            <Menu.RadioItemIndicator keepMounted={false}>
                              <CheckIcon className="text-chatcn-fg size-3.5" />
                            </Menu.RadioItemIndicator>
                          </span>
                          <span className="flex min-w-0 flex-col">
                            <span className="chatcn-text-13 text-chatcn-fg flex items-baseline gap-1.5 leading-5 font-medium">
                              {version.label ?? `Version ${i + 1}`}
                              {i === latestIndex ? (
                                <span className="chatcn-text-12 text-chatcn-fg-subtle font-normal">
                                  Latest
                                </span>
                              ) : null}
                            </span>
                            {version.summary ? (
                              <span className="chatcn-text-12 text-chatcn-fg-muted truncate">
                                {version.summary}
                              </span>
                            ) : null}
                            {t !== undefined ? (
                              <span className="chatcn-text-12 text-chatcn-fg-subtle">
                                Edited {formatRelative(t, now)}
                              </span>
                            ) : null}
                          </span>
                          {s ? <DiffStat {...s} className="leading-5" /> : <span />}
                        </Menu.RadioItem>
                      )
                    })}
                </Menu.RadioGroup>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        <Button
          size="icon-xs"
          aria-label="Next version"
          disabled={disabled || index >= latestIndex}
          onClick={() => select(versions[index + 1]?.id ?? current.id)}
        >
          <ChevronRightIcon className="rtl:-scale-x-100" />
        </Button>
      </div>
      {showMeta && (time !== undefined || stats) ? (
        <span
          data-slot="artifact-versions-meta"
          // Inside a narrow @container (the artifact panel), the switcher keeps the room.
          className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-2 truncate @max-[28rem]:hidden"
        >
          {time !== undefined ? (
            <span className="truncate">Edited {formatRelative(time, now)}</span>
          ) : null}
          {stats && index > 0 ? <DiffStat {...stats} /> : null}
        </span>
      ) : null}
    </div>
  )
}

export type { ArtifactVersion, ArtifactVersionsProps }
export { ArtifactVersions, DiffStat, diffLines, formatRelative }
