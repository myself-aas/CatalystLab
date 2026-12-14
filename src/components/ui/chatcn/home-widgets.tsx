"use client"

import * as React from "react"
import {
  BookOpenIcon,
  CalculatorIcon,
  CalendarIcon,
  CameraIcon,
  CheckIcon,
  ClockIcon,
  CloudSunIcon,
  CompassIcon,
  FlashlightIcon,
  HeadphonesIcon,
  ImageIcon,
  MailIcon,
  MapIcon,
  MessageCircleIcon,
  MusicIcon,
  NotebookIcon,
  PhoneIcon,
  SearchIcon,
  SettingsIcon,
  WalletIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Geometry (viewport px, laid out for a 393 wide phone screen with 48 px corners)
 * -----------------------------------------------------------------------------------------------*/

type HomeWidgetSize = "small" | "medium" | "large" | "inline" | "circular" | "rectangular"
type HomeWidgetTone = "default" | "tinted"

/**
 * The home grid: four 60 px cells with 35 px gaps, 24 px in from each side. Widgets span whole
 * cells, so their edges line up with the app squares, and the 24 px margin under a 24 px widget
 * corner makes it concentric with the 48 px screen corner.
 */
const CELL = 60
const GAP = 35
const GRID_TOP = 72
/** The dock: inset 8 with 40 px ends, concentric with the screen corners. */
const DOCK_H = 80
const DOCK_INSET = 8

const SIZES: Record<HomeWidgetSize, { w?: number; h?: number; span?: [number, number] }> = {
  small: { w: 155, h: 155, span: [2, 2] },
  medium: { w: 345, h: 155, span: [4, 2] },
  large: { w: 345, h: 345, span: [4, 4] },
  circular: { w: 72, h: 72 },
  rectangular: { w: 160, h: 72 },
  inline: {},
}

/** The wallpaper: one flat neutral, a step off the widget cards in each theme. */
const WALL = "[--hw-wall:var(--chatcn-fill)] dark:[--hw-wall:var(--chatcn-bg)] bg-(--hw-wall)"
/**
 * The dock, the search pill and the lock discs: a light veil of ink over the wallpaper, lighter in
 * dark so the cards above it still read as the raised surface.
 */
const VEIL =
  "bg-[color-mix(in_oklab,var(--chatcn-fg)_6%,transparent)] dark:bg-[color-mix(in_oklab,var(--chatcn-fg)_4%,transparent)]"
/** Forced colours drop the veil, so the shapes it draws keep an outline. */
const VEIL_EDGE = "forced-colors:border forced-colors:border-[CanvasText]"

const isHome = (size: HomeWidgetSize) => Boolean(SIZES[size].span)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/* -------------------------------------------------------------------------------------------------
 * Swap: a crossfade in one footprint
 * -----------------------------------------------------------------------------------------------*/

/**
 * Fades the old content out, then the new one in, in the same grid cell, so a line that changes
 * never reflows what is around it and two texts never show through each other. Content with the
 * same `id` updates in place.
 */
function WidgetSwap({
  id,
  className,
  children,
}: {
  id: string
  className?: string
  children: React.ReactNode
}) {
  const [cur, setCur] = React.useState(id)
  const [prev, setPrev] = React.useState<{ id: string; node: React.ReactNode } | null>(null)
  const last = React.useRef(children)
  if (id !== cur) {
    setPrev({ id: cur, node: last.current })
    setCur(id)
  }
  React.useEffect(() => {
    last.current = children
  })
  React.useEffect(() => {
    if (!prev) return
    // Dropped once it has faded, so a change in width lands while the new content fades in.
    const t = window.setTimeout(() => setPrev(null), 130)
    return () => window.clearTimeout(t)
  }, [prev])
  const layer = "col-start-1 row-start-1 min-w-0 ease-chatcn-out transition-opacity"
  return (
    <span data-slot="widget-swap" className={cn("grid min-w-0", className)}>
      {prev ? (
        <span
          key={`out:${prev.id}`}
          aria-hidden="true"
          className={cn(layer, "opacity-0 duration-[120ms] starting:opacity-100")}
        >
          {prev.node}
        </span>
      ) : null}
      <span
        key={cur}
        className={cn(layer, prev && "delay-[90ms] duration-[180ms] starting:opacity-0")}
      >
        {children}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * HomeWidget
 * -----------------------------------------------------------------------------------------------*/

interface HomeWidgetProps extends React.ComponentProps<"div"> {
  /** Home: `small`, `medium`, `large`. Lock: `inline`, `circular`, `rectangular`. Default `small`. */
  size?: HomeWidgetSize
  /** Home sizes only. `tinted` puts the content on a muted fill with no hairline. */
  tone?: HomeWidgetTone
  /** The widget's accessible name, such as the task it reports on. */
  label?: string
  /** Read out politely when it changes, such as "2 options ready" on completion. */
  announce?: string
}

/**
 * One widget at a standard phone size. Home sizes are cards with 24 px corners and 16 px padding,
 * so anything inside with a fill takes 8 px corners. Lock sizes have no card: they sit on the
 * wallpaper in one ink, the way lock screen widgets do.
 */
function HomeWidget({
  size = "small",
  tone = "default",
  label,
  announce,
  className,
  style,
  children,
  ...props
}: HomeWidgetProps) {
  const home = isHome(size)
  const { w, h } = SIZES[size]
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of widget content, not a form
    <div
      data-slot="home-widget"
      data-size={size}
      data-tone={home ? tone : undefined}
      role="group"
      aria-label={label}
      className={cn(
        "text-chatcn-fg relative min-w-0 shrink-0",
        home &&
          "rounded-chatcn-2xl flex flex-col overflow-hidden p-4 forced-colors:border forced-colors:border-[CanvasText]",
        home &&
          (tone === "tinted"
            ? "bg-chatcn-fill-active"
            : "bg-chatcn-card dark:bg-chatcn-surface shadow-chatcn-border"),
        size === "circular" && cn("grid place-items-center rounded-full", VEIL),
        size === "rectangular" && "flex flex-col justify-center",
        size === "inline" && "inline-flex max-w-full items-center gap-1.5",
        className,
      )}
      style={{ width: w, height: h, ...style }}
      {...props}
    >
      {children}
      {announce !== undefined ? (
        <span aria-live="polite" className="sr-only">
          {announce}
        </span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

/** The quiet line at the top of a home widget: a 14 px icon and who is reporting. */
function WidgetLabel({
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<"p"> & { icon?: React.ReactNode }) {
  return (
    <p
      data-slot="widget-label"
      className={cn(
        "text-chatcn-fg-muted flex h-4 min-w-0 items-center gap-1.5 text-[13px] leading-4 font-medium [&_svg]:size-3.5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </p>
  )
}

interface WidgetGaugeProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** 0 to 100. */
  value: number
  /** The accessible name, such as "Research". */
  label: string
  /** Diameter in viewport px. Default 72, the circular lock size. */
  size?: number
  /** Ring width. Default 6. */
  stroke?: number
  /** Replaces the centre. Default: the percentage, and a check at 100. */
  children?: React.ReactNode
  /** A small word under the number. */
  caption?: string
}

/**
 * A ring that fills clockwise from the top. It is a `progressbar`: the value is real progress, and
 * the fill eases between reports so a stepped feed reads as one calm sweep. The figures are
 * tabular, so the number never shifts as it climbs.
 */
function WidgetGauge({
  value,
  label,
  size = 72,
  stroke = 6,
  caption,
  children,
  className,
  style,
  ...props
}: WidgetGaugeProps) {
  const v = clamp(value, 0, 100)
  const done = v >= 100
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const centre = children ?? (
    <WidgetSwap id={done ? "done" : "value"} className="place-items-center">
      {done ? (
        <CheckIcon size={Math.round(size * 0.36)} strokeWidth={2.25} />
      ) : (
        <span className="flex flex-col items-center">
          <span
            dir="ltr"
            className="flex items-baseline font-semibold tracking-[-0.02em] tabular-nums"
            style={{ fontSize: Math.round(size * 0.28), lineHeight: 1 }}
          >
            {Math.round(v)}
            <span className="ms-px text-[0.5em] font-medium tracking-normal">%</span>
          </span>
          {caption ? (
            <span className="text-chatcn-fg-muted mt-0.5 text-[10px] leading-3 font-medium">
              {caption}
            </span>
          ) : null}
        </span>
      )}
    </WidgetSwap>
  )
  return (
    <div
      data-slot="widget-gauge"
      data-state={done ? "done" : "running"}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      className={cn("relative grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size, ...style }}
      {...props}
    >
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="absolute inset-0 -rotate-90 overflow-visible"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-[color-mix(in_oklab,var(--chatcn-fg)_14%,transparent)] forced-colors:stroke-[GrayText]"
        />
        <circle
          data-slot="widget-gauge-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          className={cn(
            "stroke-chatcn-accent ease-chatcn-out transition-[stroke-dashoffset,opacity] duration-280 motion-reduce:transition-none forced-colors:stroke-[CanvasText]",
            v === 0 && "opacity-0",
          )}
        />
      </svg>
      <span className="relative min-w-0">{centre}</span>
    </div>
  )
}

/** A 4 px bar whose fill slides in from the start side, so its rounded end keeps its shape. */
function WidgetBar({
  value,
  label,
  className,
}: {
  value: number
  label: string
  className?: string
}) {
  const v = clamp(value, 0, 1)
  return (
    <div
      data-slot="widget-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      className={cn(
        "relative h-1 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--chatcn-fg)_12%,transparent)] [--hw-dir:1] rtl:[--hw-dir:-1] forced-colors:border forced-colors:border-[CanvasText]",
        className,
      )}
    >
      <div
        className="bg-chatcn-accent ease-chatcn-out absolute inset-0 rounded-full transition-transform duration-280 motion-reduce:transition-none forced-colors:bg-[CanvasText]"
        style={{ transform: `translateX(calc(var(--hw-dir) * ${((v - 1) * 100).toFixed(2)}%))` }}
      />
    </div>
  )
}

interface WidgetProgressProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** The task, such as "Researching your Lisbon trip". Two lines at most. */
  title: string
  step?: number
  steps?: number
  /** What the current step is doing, after the step count. */
  detail?: string
  /** 0 to 1. Default `step / steps`. */
  value?: number
  /** A muted line or two under the title: what has been found so far. */
  children?: React.ReactNode
}

/** The task name, "Step 3 of 5" with what it is doing, and a 4 px bar under them. */
function WidgetProgress({
  title,
  step,
  steps,
  detail,
  value,
  className,
  children,
  ...props
}: WidgetProgressProps) {
  const v = value ?? (step !== undefined && steps ? step / steps : 0)
  const count = step !== undefined && steps ? `Step ${step} of ${steps}` : null
  return (
    <div
      data-slot="widget-progress"
      className={cn("flex min-h-0 min-w-0 flex-1 flex-col", className)}
      {...props}
    >
      <p
        dir="auto"
        className="line-clamp-2 text-[17px] leading-[22px] font-semibold tracking-[-0.015em] text-balance"
      >
        {title}
      </p>
      {children ? (
        <div className="text-chatcn-fg-muted mt-0.5 line-clamp-2 text-[15px] leading-5 text-pretty">
          {children}
        </div>
      ) : null}
      <div className="mt-auto flex flex-col gap-2 pt-2">
        <p className="flex h-4 min-w-0 items-baseline gap-1.5 text-[13px] leading-4">
          {count ? <span className="shrink-0 font-medium tabular-nums">{count}</span> : null}
          {detail ? (
            <WidgetSwap id={detail} className="text-chatcn-fg-muted">
              <span dir="auto" className="block truncate">
                {detail}
              </span>
            </WidgetSwap>
          ) : null}
        </p>
        <WidgetBar value={v} label={title} />
      </div>
    </div>
  )
}

interface WidgetListItem {
  id: string
  text: string
}

interface WidgetListProps extends React.ComponentProps<"ol"> {
  items: readonly (string | WidgetListItem)[]
  /** How many are finished, from the top. The next one is in progress. */
  done?: number
}

const STATE_WORDS = { done: "Done", active: "In progress", todo: "To do" } as const

/** Lines whose checks fill in order: done ones fill and dim, the next is half drawn. */
function WidgetList({ items, done = 0, className, ...props }: WidgetListProps) {
  return (
    <ol
      data-slot="widget-list"
      className={cn("flex min-w-0 flex-col gap-2.5", className)}
      {...props}
    >
      {items.map((item, i) => {
        const it = typeof item === "string" ? { id: item, text: item } : item
        const state = i < done ? "done" : i === done ? "active" : "todo"
        return (
          <li
            key={it.id}
            data-slot="widget-list-item"
            data-state={state}
            className="flex min-w-0 items-center gap-2.5"
          >
            <ListCheck state={state} />
            <span
              dir="auto"
              className={cn(
                "min-w-0 truncate text-[15px] leading-5",
                state === "done" ? "text-chatcn-fg-muted" : "text-chatcn-fg",
                state === "active" && "font-medium",
              )}
            >
              <span className="sr-only">{`${STATE_WORDS[state]}: `}</span>
              {it.text}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** 18 px: an empty ring, a half filled one in progress, or a filled disc with a check. */
function ListCheck({ state }: { state: "done" | "active" | "todo" }) {
  const on = state === "done"
  return (
    <span
      aria-hidden="true"
      data-slot="widget-list-check"
      className="relative size-[18px] shrink-0"
    >
      <svg aria-hidden="true" viewBox="0 0 18 18" className="absolute inset-0 size-full">
        <circle
          cx="9"
          cy="9"
          r="8.25"
          fill="none"
          strokeWidth="1.5"
          className="stroke-[color-mix(in_oklab,var(--chatcn-fg)_32%,transparent)] forced-colors:stroke-[CanvasText]"
        />
        <path
          d="M9 3.5a5.5 5.5 0 0 1 0 11Z"
          className={cn(
            "fill-chatcn-fg transition-opacity duration-150",
            state === "active" ? "opacity-100" : "opacity-0",
          )}
        />
      </svg>
      <span
        className={cn(
          "bg-chatcn-accent text-chatcn-accent-fg ease-chatcn-out absolute inset-0 grid place-items-center rounded-full transition-[opacity,scale] duration-200 motion-reduce:transition-opacity forced-colors:bg-[CanvasText] forced-colors:text-[Canvas]",
          on ? "scale-100 opacity-100" : "scale-75 opacity-0",
        )}
      >
        <CheckIcon
          size={12}
          strokeWidth={2.75}
          className={cn(
            "ease-chatcn-out transition-[clip-path] delay-75 duration-200 motion-reduce:transition-none",
            on ? "[clip-path:inset(0_0_0_0)]" : "[clip-path:inset(0_100%_0_0)]",
          )}
        />
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Screens
 * -----------------------------------------------------------------------------------------------*/

interface ScreenWidget {
  id: string
  size: HomeWidgetSize
  /** The widget's accessible name. */
  label: string
  tone?: HomeWidgetTone
  announce?: string
  /** Home only: the 1 based grid column (1 or 3 for a small) and row. Left out, it flows. */
  col?: number
  row?: number
  content: React.ReactNode
}

function AppSquare({ icon }: { icon: React.ReactNode }) {
  return (
    <span
      data-slot="home-screen-app"
      className="rounded-chatcn-xl bg-chatcn-card dark:bg-chatcn-surface shadow-chatcn-border text-chatcn-fg-subtle grid size-[60px] place-items-center forced-colors:border forced-colors:border-[CanvasText] [&_svg]:size-7"
    >
      {icon}
    </span>
  )
}

const DEFAULT_APPS = [
  MailIcon,
  CalendarIcon,
  ImageIcon,
  CameraIcon,
  MapIcon,
  ClockIcon,
  CloudSunIcon,
  NotebookIcon,
  BookOpenIcon,
  WalletIcon,
  HeadphonesIcon,
  CalculatorIcon,
  SettingsIcon,
]

const DEFAULT_DOCK = [PhoneIcon, MessageCircleIcon, CompassIcon, MusicIcon]
const draw = (Icon: (typeof DEFAULT_APPS)[number]) => <Icon strokeWidth={1.5} />

interface HomeScreenProps extends React.ComponentProps<"div"> {
  widgets?: readonly ScreenWidget[]
  /** Icons for the app squares that fill the free cells, in order. Default: a set of kit icons. */
  apps?: readonly React.ReactNode[]
  /** Four icons for the dock, or `false` for none. */
  dock?: readonly React.ReactNode[] | false
  /** The pill between the grid and the dock. Default "Search"; `false` hides it. */
  search?: string | false
  /** Grid rows. Default 6. */
  rows?: number
}

/**
 * A home screen: a 4 column grid of 60 px app squares with widgets placed by span, a search pill
 * and a dock of four. Fills its parent (inside `PlainScreen`, a 393 by 852 viewport). The squares
 * are blank with one muted kit icon each; they are decoration, so only the widgets are read out.
 */
function HomeScreen({
  widgets = [],
  apps,
  dock,
  search = "Search",
  rows = 6,
  className,
  children,
  ...props
}: HomeScreenProps) {
  let used = 0
  for (const w of widgets) {
    const span = SIZES[w.size].span
    if (span) used += span[0] * span[1]
  }
  const free = Math.max(0, rows * 4 - used)
  const icons =
    apps ??
    Array.from({ length: free }, (_, i) => draw(DEFAULT_APPS[i % DEFAULT_APPS.length] ?? MailIcon))
  const dockIcons = dock === false ? [] : (dock ?? DEFAULT_DOCK.map(draw))
  const gridBottom = GRID_TOP + rows * CELL + (rows - 1) * GAP
  return (
    <div
      data-slot="home-screen"
      className={cn("text-chatcn-fg relative size-full overflow-hidden", WALL, className)}
      {...props}
    >
      <div
        data-slot="home-screen-grid"
        className="absolute inset-x-0 mx-auto w-fit"
        style={{
          display: "grid",
          gridAutoFlow: "dense",
          top: GRID_TOP,
          gridTemplateColumns: `repeat(4, ${CELL}px)`,
          gridAutoRows: CELL,
          gap: GAP,
        }}
      >
        {widgets.map((w) => {
          const span = SIZES[w.size].span ?? [2, 2]
          return (
            <HomeWidget
              key={w.id}
              size={isHome(w.size) ? w.size : "small"}
              tone={w.tone}
              label={w.label}
              announce={w.announce}
              style={{
                gridColumn: `${w.col ?? "auto"} / span ${span[0]}`,
                gridRow: `${w.row ?? "auto"} / span ${span[1]}`,
              }}
            >
              {w.content}
            </HomeWidget>
          )
        })}
        {icons.slice(0, free).map((icon, i) => (
          // Decorative squares in a fixed order; their place is their identity.
          <span key={i} aria-hidden="true" className="contents">
            <AppSquare icon={icon} />
          </span>
        ))}
      </div>
      {search ? (
        <span
          data-slot="home-screen-search"
          aria-hidden="true"
          className={cn(
            "text-chatcn-fg-muted absolute start-1/2 flex h-[30px] -translate-x-1/2 items-center gap-1 rounded-full ps-2.5 pe-3 text-[13px] leading-4 font-medium rtl:translate-x-1/2",
            VEIL,
            VEIL_EDGE,
          )}
          style={{ top: `calc((${gridBottom}px + 100% - ${DOCK_H + DOCK_INSET}px) / 2 - 15px)` }}
        >
          <SearchIcon size={14} strokeWidth={2} />
          {search}
        </span>
      ) : null}
      {dockIcons.length ? (
        <div
          data-slot="home-screen-dock"
          aria-hidden="true"
          className={cn("absolute grid place-content-center rounded-full", VEIL, VEIL_EDGE)}
          style={{
            insetInline: DOCK_INSET,
            bottom: DOCK_INSET,
            height: DOCK_H,
            gridTemplateColumns: `repeat(4, ${CELL}px)`,
            columnGap: GAP,
          }}
        >
          {dockIcons.slice(0, 4).map((icon, i) => (
            <AppSquare key={i} icon={icon} />
          ))}
        </div>
      ) : null}
      {children}
    </div>
  )
}

interface LockScreenProps extends React.ComponentProps<"div"> {
  /** Default "9:41". */
  time?: string
  /** The line over the clock, such as "Tuesday 17 November", or "Tue 17" beside an inline widget. */
  date: string
  /** One line beside the date. */
  inline?: Omit<ScreenWidget, "id" | "size" | "col" | "row" | "tone">
  /** Up to four slots under the clock: a circular widget takes one, a rectangular one takes two. */
  widgets?: readonly ScreenWidget[]
  /** The flashlight and camera buttons in the bottom corners. Default `true`. */
  controls?: boolean
}

/**
 * A lock screen: the date line, a large clock and a row of lock widgets under it, on the same flat
 * wallpaper as the home screen. The two buttons at the foot sit on circles that share the screen
 * corners' centres.
 */
function LockScreen({
  time = "9:41",
  date,
  inline,
  widgets = [],
  controls = true,
  className,
  children,
  ...props
}: LockScreenProps) {
  const dateRef = React.useRef<HTMLDivElement>(null)
  // The date line is centred, so when the inline widget's text changes width the line would jump.
  // It glides to its new place instead, with a transform from where it was.
  React.useEffect(() => {
    const row = dateRef.current
    if (!row || typeof ResizeObserver === "undefined") return
    let left = row.offsetLeft
    const ro = new ResizeObserver(() => {
      const now = row.offsetLeft
      const dx = left - now
      left = now
      if (!dx || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
      row.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
        duration: 220,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      })
    })
    ro.observe(row)
    return () => ro.disconnect()
  }, [])
  return (
    <div
      data-slot="lock-screen"
      className={cn("text-chatcn-fg relative size-full overflow-hidden", WALL, className)}
      {...props}
    >
      <div className="absolute inset-x-0 top-[66px] flex flex-col items-center">
        <div
          ref={dateRef}
          data-slot="lock-screen-date"
          className="flex h-[22px] max-w-[345px] min-w-0 items-center gap-2 text-[17px] leading-[22px] font-medium tracking-[-0.01em]"
        >
          <span className="shrink-0">{date}</span>
          {inline ? (
            <HomeWidget
              size="inline"
              label={inline.label}
              announce={inline.announce}
              className="text-chatcn-fg-muted"
            >
              {inline.content}
            </HomeWidget>
          ) : null}
        </div>
        <p
          data-slot="lock-screen-clock"
          className="mt-0.5 text-[84px] leading-[88px] font-normal tracking-[-0.04em] tabular-nums"
        >
          {time}
        </p>
        {widgets.length ? (
          <div data-slot="lock-screen-widgets" className="mt-3 flex items-center gap-4">
            {widgets.map((w) => (
              <HomeWidget
                key={w.id}
                size={isHome(w.size) || w.size === "inline" ? "circular" : w.size}
                label={w.label}
                announce={w.announce}
              >
                {w.content}
              </HomeWidget>
            ))}
          </div>
        ) : null}
      </div>
      {children}
      {controls ? (
        <div aria-hidden="true" data-slot="lock-screen-controls">
          {[FlashlightIcon, CameraIcon].map((Icon, i) => (
            <span
              key={i ? "camera" : "flashlight"}
              className={cn(
                "absolute bottom-[23px] grid size-[50px] place-items-center rounded-full",
                i === 0 ? "start-[23px]" : "end-[23px]",
                VEIL,
                VEIL_EDGE,
              )}
            >
              <Icon size={22} strokeWidth={1.75} />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export type {
  HomeScreenProps,
  HomeWidgetProps,
  HomeWidgetSize,
  HomeWidgetTone,
  LockScreenProps,
  ScreenWidget,
  WidgetGaugeProps,
  WidgetListItem,
  WidgetListProps,
  WidgetProgressProps,
}
export {
  HomeScreen,
  HomeWidget,
  LockScreen,
  WidgetBar,
  WidgetGauge,
  WidgetLabel,
  WidgetList,
  WidgetProgress,
  WidgetSwap,
}
