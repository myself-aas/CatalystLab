"use client"

import * as React from "react"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { useDelayedPresence } from "@/components/ui/chatcn/thinking-indicator"
import { VoiceOrb, type VoiceOrbState } from "@/components/ui/chatcn/voice-orb"
import { type ChatcnLevel, useChatcnPrefersReducedMotion } from "@/hooks/use-chatcn-voice-canvas"
import { FrameLite, type FrameLiteProps, useFitScale } from "@/lib/chatcn-frames"
import {
  AudioLinesIcon,
  MessageCircleIcon,
  MusicIcon,
  NavigationIcon,
  PhoneIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type CarScreen = "wide" | "portrait"

interface CarDisplayProps
  extends Omit<FrameLiteProps, "bezel">,
    Omit<React.ComponentProps<"div">, "children"> {
  /** `wide` (default): 1920 by 720, the long dashboard screen. `portrait`: 1200 by 1600. */
  screen?: CarScreen
  /** Adds the top of a steering wheel rim in the foreground on the driver's side. */
  context?: boolean
  children?: React.ReactNode
}

interface CarDockItem {
  id: string
  label: string
  icon: React.ReactNode
}

interface CarDockProps extends Omit<React.ComponentProps<"nav">, "onSelect"> {
  /** Default: navigation, music, phone, messages and the assistant. */
  items?: CarDockItem[]
  /** Id or ids shown as on: the app in view, the assistant while it listens. */
  active?: string | string[]
  onSelect?: (id: string) => void
  /** Clock under the apps, such as `6:12`. */
  time?: string
  /** Outside temperature, such as `48 °F`. */
  temperature?: string
}

interface CarVoiceBarProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The orb's state. The bar rises when it leaves `idle` and falls when it returns. */
  state?: VoiceOrbState
  level?: ChatcnLevel
  inputLevel?: ChatcnLevel
  outputLevel?: ChatcnLevel
  /** One line: what was heard while listening, what is said while speaking. */
  transcript?: string
  /** Replaces the voice orb, such as with another presence. */
  core?: React.ReactNode
  onStop?: () => void
}

type CarTilePlace = "main" | "side"

interface CarTileProps extends React.ComponentProps<"section"> {
  /** `main` is the large start tile, `side` the end one (in portrait: top and bottom). Tiles with the same place share it, and only the shown one is seen. */
  place?: CarTilePlace
  /** Fades out (2 px blur at the crossing) and leaves the tab order; the tile it shares a place with fades in. */
  hidden?: boolean
}

interface CarMapStop {
  id: string
  /** Where on the route, from 0 (the car) to 1 (the top edge). */
  at: number
  label: string
  /** Fades the marker out before it is removed. */
  hidden?: boolean
}

interface CarMapProps extends React.ComponentProps<"div"> {
  /** The next turn, in the panel at the top. */
  maneuver?: { distance: string; road: string }
  /** Arrival time, time left and distance left, in the panel at the bottom. */
  eta?: { arrival: string; duration: string; distance: string }
  stops?: CarMapStop[]
}

interface CarActionProps extends React.ComponentProps<"button"> {
  variant?: "primary" | "secondary"
  icon?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Geometry and context
 * -----------------------------------------------------------------------------------------------*/

const VIEWPORTS: Record<CarScreen, { width: number; height: number }> = {
  wide: { width: 1920, height: 720 },
  portrait: { width: 1200, height: 1600 },
}
/** The thin bezel of `FrameLite`, in viewport px. */
const BEZEL = 10

interface CarContextValue {
  screen: CarScreen
  /** A small viewport (under 1280 wide, 960 in portrait): fewer details, larger type for the size. */
  compact: boolean
  reduced: boolean
}

const CarContext = React.createContext<CarContextValue>({
  screen: "wide",
  compact: false,
  reduced: false,
})

/**
 * Car sizes, in viewport px. Touch targets are 76 px or more on the full screen: a driver hits
 * them at arm's length, at a glance, on a moving road. The compact set is for small embeds, where
 * the same screen is drawn with fewer details at a larger relative size so it stays readable.
 */
const DENSITY = {
  full: cn(
    "[--cd-btn:76px] [--cd-dock:132px] [--cd-gap:12px] [--cd-icon:32px] [--cd-pad:16px]",
    "[--cd-in:16px] [--cd-ir:8px] [--cd-r:24px] [--cd-tp:28px]",
    "[--cd-t1:44px] [--cd-t2:28px] [--cd-t3:21px]",
    "[--cd-act:76px] [--cd-bar:96px] [--cd-orb-in:26px] [--cd-ring:4px] [--cd-stop:64px]",
  ),
  compact: cn(
    "[--cd-btn:44px] [--cd-dock:88px] [--cd-gap:6px] [--cd-icon:22px] [--cd-pad:12px]",
    "[--cd-in:10px] [--cd-ir:6px] [--cd-r:16px] [--cd-tp:18px]",
    "[--cd-t1:32px] [--cd-t2:24px] [--cd-t3:19px]",
    "[--cd-act:52px] [--cd-bar:68px] [--cd-orb-in:16px] [--cd-ring:3px] [--cd-stop:48px]",
  ),
}
const ORB = { full: 44, compact: 36 }

/**
 * Screen colours. Night (the default) is the kit's dark canvas with tiles one step up; day is a
 * faint gray screen with white tiles. The route is the theme's blue: a route in progress is the
 * one coloured thing a car screen shows.
 */
const SCREEN_VARS = cn(
  "[--cd-screen:color-mix(in_oklab,var(--chatcn-fg)_4%,var(--chatcn-bg))] dark:[--cd-screen:var(--chatcn-bg)]",
  "[--cd-tile:var(--chatcn-bg)] dark:[--cd-tile:color-mix(in_oklab,var(--chatcn-bg),var(--chatcn-fg)_6%)]",
  "[--cd-edge:color-mix(in_oklab,var(--chatcn-fg)_9%,transparent)] dark:[--cd-edge:color-mix(in_oklab,var(--chatcn-fg)_7%,transparent)]",
  "[--cd-key:color-mix(in_oklab,var(--chatcn-fg)_6%,var(--cd-screen))] dark:[--cd-key:color-mix(in_oklab,var(--chatcn-fg)_9%,var(--cd-screen))]",
  "[--cd-key-on:color-mix(in_oklab,var(--chatcn-fg)_14%,var(--cd-screen))] dark:[--cd-key-on:color-mix(in_oklab,var(--chatcn-fg)_22%,var(--cd-screen))]",
  "[--cd-key-tile:color-mix(in_oklab,var(--chatcn-fg)_6%,var(--cd-tile))] dark:[--cd-key-tile:color-mix(in_oklab,var(--chatcn-fg)_10%,var(--cd-tile))]",
  "[--cd-key-tile-on:color-mix(in_oklab,var(--chatcn-fg)_11%,var(--cd-tile))] dark:[--cd-key-tile-on:color-mix(in_oklab,var(--chatcn-fg)_16%,var(--cd-tile))]",
  "[--cd-raise:var(--chatcn-bg)] dark:[--cd-raise:color-mix(in_oklab,var(--chatcn-bg),var(--chatcn-fg)_13%)]",
  "[--cd-map:color-mix(in_oklab,var(--chatcn-fg)_3%,var(--chatcn-bg))] dark:[--cd-map:color-mix(in_oklab,var(--chatcn-bg),var(--chatcn-fg)_5%)]",
  "[--cd-route:var(--chatcn-blue)]",
)

const carFocus =
  "outline-none focus-visible:[outline:var(--cd-ring)_solid_var(--chatcn-accent)] focus-visible:[outline-offset:var(--cd-ring)]"
const press =
  "ease-chatcn-out transition-[background-color,color,scale] duration-150 active:scale-[0.97]"
const hoverKey = "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--cd-key-on)]"

/* -------------------------------------------------------------------------------------------------
 * The dash and the wheel
 * -----------------------------------------------------------------------------------------------*/

/** Scene layout in viewport px: the screen with its bezel, the dash margins and the band. */
function sceneOf(viewport: { width: number; height: number }) {
  const sw = viewport.width + BEZEL * 2
  const sh = viewport.height + BEZEL * 2
  const side = Math.round(Math.min(sw, sh) * 0.16)
  const below = Math.round(Math.min(sw, sh) * 0.11)
  return {
    sw,
    sh,
    side,
    below,
    w: sw + side * 2,
    h: sh + below,
    top: Math.round(sh * (sw > sh ? 0.56 : 0.74)),
  }
}

// design-lint-ignore-next-line the rim is hardware: 70% black in both themes, from the frames spec
const RIM = "oklch(0 0 0 / 0.7)"
/** The frames spec's reflection: 40 units of 8% light fading down, its sides faded too. */
const REFLECTION =
  // design-lint-ignore-next-line a functional fade, the screen's light on the dash, from the frames spec
  "pointer-events-none mx-auto bg-linear-to-b from-[color-mix(in_oklab,var(--chatcn-on-media)_8%,transparent)] to-transparent [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)] forced-colors:hidden"

/**
 * The top of a steering wheel rim, seen from the driver's seat: a thick ellipse rising from the
 * lower corner, out of focus (8 px), at 70% black. It never reaches the dock or the voice orb
 * and covers under 9% of the screen.
 */
function WheelArc({ scene }: { scene: ReturnType<typeof sceneOf> }) {
  const id = React.useId().replace(/:/g, "")
  const { sw, sh, side, w, h } = scene
  const rx = sw * (sw > sh ? 0.3 : 0.42)
  const ry = rx * 0.86
  const cx = side + sw * (sw > sh ? 0.27 : 0.36)
  const top = sh - (sw > sh ? 52 : 70)
  const cy = top + ry
  const t = Math.round(Math.min(sw, sh) * 0.096)
  return (
    <svg
      aria-hidden="true"
      data-slot="car-display-wheel"
      viewBox={`0 0 ${w} ${h}`}
      className="pointer-events-none absolute inset-0 size-full forced-colors:hidden"
    >
      <defs>
        <filter id={`${id}b`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>
      <g filter={`url(#${id}b)`}>
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={RIM} strokeWidth={t} />
        {/* The light catching the top of the rim, so it reads as round. */}
        <ellipse
          cx={cx}
          cy={cy + t * 0.18}
          rx={rx - t * 0.18}
          ry={ry - t * 0.18}
          fill="none"
          stroke="var(--chatcn-on-media)"
          strokeOpacity={0.07}
          strokeWidth={t * 0.22}
        />
      </g>
    </svg>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CarDisplay
 * -----------------------------------------------------------------------------------------------*/

const NIGHT_OPT_OUT = /(^|\s)(light|dark)(\s|$)/

/**
 * A car's centre screen standing in a flat dash. Children lay out at the true viewport and scale
 * to fit: put a `CarDock` first, then tiles in a `CarGrid` and a `CarVoiceBar`, which floats over
 * the tiles. The screen wears the night look (the `dark` class) unless `screenClassName` names
 * `light` or `dark`. In right to left layouts the dock and the wheel move to the other side.
 */
function CarDisplay({
  screen = "wide",
  viewport: viewportProp,
  width = "100%",
  radius: radiusProp,
  screenClassName,
  safe,
  context = false,
  className,
  style,
  children,
  ref,
  ...props
}: CarDisplayProps) {
  const viewport = viewportProp ?? VIEWPORTS[screen]
  const compact = screen === "wide" ? viewport.width < 1280 : viewport.width < 960
  const reduced = useChatcnPrefersReducedMotion()
  const root = React.useRef<HTMLDivElement | null>(null)
  const setRoot = React.useCallback(
    (node: HTMLDivElement | null) => {
      root.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<HTMLDivElement | null>).current = node
    },
    [ref],
  )
  const scene = sceneOf(viewport)
  const k = useFitScale(root, scene.w)
  const radius = radiusProp ?? (compact ? 28 : 40)
  const night = !NIGHT_OPT_OUT.test(screenClassName ?? "")
  const ctx = React.useMemo(() => ({ screen, compact, reduced }), [screen, compact, reduced])
  const pct = (n: number, of: number) => `${(n / of) * 100}%`

  return (
    <div
      ref={setRoot}
      data-slot="car-display"
      data-screen={screen}
      data-density={compact ? "compact" : "full"}
      data-context={context ? "" : undefined}
      className={cn("relative isolate min-w-0 shrink-0 overflow-hidden", className)}
      style={{
        width,
        maxWidth: typeof width === "number" ? "100%" : `min(100%, ${scene.w}px)`,
        aspectRatio: `${scene.w} / ${scene.h}`,
        borderEndStartRadius: 24 * k,
        borderEndEndRadius: 24 * k,
        ...style,
      }}
      {...props}
    >
      <div
        aria-hidden="true"
        data-slot="car-display-dash"
        className={cn(
          "absolute inset-x-0 bottom-0 forced-colors:border",
          "bg-[color-mix(in_oklab,var(--chatcn-fg)_94%,var(--chatcn-bg))] dark:bg-[color-mix(in_oklab,var(--chatcn-bg)_92%,var(--chatcn-fg))]",
          "shadow-[inset_0_1px_0_color-mix(in_oklab,var(--chatcn-on-media)_10%,transparent)]",
        )}
        style={{ top: pct(scene.top, scene.h), borderRadius: 24 * k }}
      />
      <div
        className="absolute top-0"
        style={{ insetInlineStart: pct(scene.side, scene.w), width: pct(scene.sw, scene.w) }}
      >
        <CarContext.Provider value={ctx}>
          <FrameLite
            slot="car-display-screen"
            viewport={viewport}
            bezel="thin"
            radius={radius}
            safe={safe}
            screenClassName={cn(
              "text-chatcn-fg grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-[var(--cd-screen)]",
              "[&>*]:col-start-2 [&>*]:row-start-1 [&>[data-slot=car-dock]]:col-start-1",
              night && "dark",
              SCREEN_VARS,
              compact ? DENSITY.compact : DENSITY.full,
              screenClassName,
            )}
          >
            {children}
          </FrameLite>
        </CarContext.Provider>
        {/* The screen's lower edge, barely caught on the dash below it. */}
        <div
          aria-hidden="true"
          data-slot="car-display-reflection"
          className={REFLECTION}
          style={{ width: pct(scene.sw - radius * 2, scene.sw), height: 40 * k }}
        />
      </div>
      {context ? (
        <div className="pointer-events-none absolute inset-0 rtl:-scale-x-100">
          <WheelArc scene={scene} />
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CarDock
 * -----------------------------------------------------------------------------------------------*/

const DOCK_ITEMS: CarDockItem[] = [
  { id: "navigation", label: "Navigation", icon: <NavigationIcon /> },
  { id: "music", label: "Music", icon: <MusicIcon /> },
  { id: "phone", label: "Phone", icon: <PhoneIcon /> },
  { id: "messages", label: "Messages", icon: <MessageCircleIcon /> },
  { id: "assistant", label: "Assistant", icon: <AudioLinesIcon /> },
]

/** The rail of round app buttons on the driver's side, with the clock and the outside temperature. */
function CarDock({
  items = DOCK_ITEMS,
  active,
  onSelect,
  time,
  temperature,
  className,
  ...props
}: CarDockProps) {
  const on = new Set(Array.isArray(active) ? active : active ? [active] : [])
  return (
    <nav
      aria-label="Apps"
      data-slot="car-dock"
      className={cn(
        "flex w-(--cd-dock) shrink-0 flex-col items-center gap-(--cd-gap) py-(--cd-pad)",
        className,
      )}
      {...props}
    >
      {items.map((item) => {
        const pressed = on.has(item.id)
        return (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-pressed={pressed}
            data-slot="car-dock-item"
            data-active={pressed ? "" : undefined}
            onClick={() => onSelect?.(item.id)}
            className={cn(
              "grid size-(--cd-btn) shrink-0 place-items-center rounded-full [&_svg]:size-(--cd-icon) [&_svg]:[stroke-width:1.75]",
              pressed
                ? "text-chatcn-fg bg-[var(--cd-key-on)]"
                : cn("text-chatcn-fg-muted bg-[var(--cd-key)]", hoverKey),
              "forced-colors:border",
              press,
              carFocus,
            )}
          >
            {item.icon}
          </button>
        )
      })}
      {time || temperature ? (
        <p data-slot="car-dock-status" className="mt-auto flex flex-col items-center text-center">
          {time ? (
            <time
              dir="auto"
              className="leading-[1.15] font-medium tracking-[-0.01em] text-(length:--cd-t2) tabular-nums"
            >
              {time}
            </time>
          ) : null}
          {temperature ? (
            <span
              dir="auto"
              className="text-chatcn-fg-subtle mt-0.5 leading-[1.2] text-(length:--cd-t3) tabular-nums"
            >
              {temperature}
            </span>
          ) : null}
        </p>
      ) : null}
    </nav>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CarGrid and CarTile
 * -----------------------------------------------------------------------------------------------*/

/** Two tiles: side by side on the wide screen, stacked on the portrait one. */
function CarGrid({ className, style, ...props }: React.ComponentProps<"div">) {
  const { screen } = React.useContext(CarContext)
  return (
    <div
      data-slot="car-grid"
      className={cn("grid min-h-0 min-w-0 gap-(--cd-pad) p-(--cd-pad) ps-0", className)}
      style={{
        gridTemplateAreas: screen === "wide" ? '"main side"' : '"main" "side"',
        ...(screen === "wide"
          ? {
              gridTemplateColumns: "minmax(0,1.38fr) minmax(0,1fr)",
              gridTemplateRows: "minmax(0,1fr)",
            }
          : {
              gridTemplateRows: "minmax(0,1.25fr) minmax(0,1fr)",
              gridTemplateColumns: "minmax(0,1fr)",
            }),
        ...style,
      }}
      {...props}
    />
  )
}

/**
 * A rounded tile for map, media and answer content. Two tiles may share a place: the hidden one
 * fades out with a 2 px blur while the shown one fades in from 98%, in the same box, so nothing
 * around them moves.
 */
function CarTile({ place = "main", hidden = false, className, style, ...props }: CarTileProps) {
  const { reduced } = React.useContext(CarContext)
  return (
    <section
      data-slot="car-tile"
      data-place={place}
      data-state={hidden ? "hidden" : "shown"}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      className={cn(
        "relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-(--cd-r) bg-[var(--cd-tile)]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--cd-edge)] forced-colors:border",
        reduced
          ? "transition-opacity duration-150"
          : hidden
            ? "ease-chatcn-out transition-[opacity,scale,filter] duration-[210ms]"
            : "ease-chatcn-out transition-[opacity,scale,filter] duration-[280ms]",
        hidden
          ? cn("pointer-events-none opacity-0", !reduced && "scale-[0.98] blur-[2px]")
          : "blur-0 scale-100 opacity-100",
        className,
      )}
      style={{ gridArea: place, ...style }}
      {...props}
    />
  )
}

/** A big touch button for tiles, 76 px tall on the full screen. */
function CarAction({ variant = "secondary", icon, className, children, ...props }: CarActionProps) {
  return (
    <button
      type="button"
      data-slot="car-action"
      data-variant={variant}
      className={cn(
        "inline-flex h-(--cd-act) shrink-0 items-center justify-center gap-[0.4em] rounded-full px-[1.15em] leading-none font-medium whitespace-nowrap text-(length:--cd-t2)",
        "[&_svg]:size-[1.05em] [&_svg]:shrink-0 [&_svg]:[stroke-width:1.75]",
        icon ? "ps-[0.95em]" : null,
        variant === "primary"
          ? "bg-chatcn-primary text-chatcn-primary-fg"
          : cn(
              "text-chatcn-fg bg-[var(--cd-key-tile)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--cd-key-tile-on)]",
            ),
        "forced-colors:border",
        press,
        carFocus,
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CarVoiceBar
 * -----------------------------------------------------------------------------------------------*/

const STOP_LABEL: Partial<Record<VoiceOrbState, string>> = {
  listening: "Stop listening",
  thinking: "Cancel",
  speaking: "Stop speaking",
}

/**
 * The assistant's bar over the bottom of the tiles: the voice orb, one line of transcript and a
 * stop button. It rises 24 px when `state` leaves `idle` and falls back when it returns. The line
 * stays on one line and fades at its end when it runs long. While thinking, the words stay for
 * 300 ms and then give way to the kit's "Thinking" shimmer, held at least 400 ms. Controls it
 * covers stay in the tab order unless you leave room under the bar or make them `inert` while it
 * is up.
 */
function CarVoiceBar({
  state = "idle",
  level,
  inputLevel,
  outputLevel,
  transcript,
  core,
  onStop,
  className,
  ...props
}: CarVoiceBarProps) {
  const { compact, reduced } = React.useContext(CarContext)
  const open = state !== "idle"
  const thinking = useDelayedPresence(state === "thinking")
  const line = React.useRef<HTMLSpanElement>(null)
  const [long, setLong] = React.useState(false)

  // Fade the end only when the words run past it.
  React.useLayoutEffect(() => {
    const el = line.current
    if (!el) return
    const check = () => setLong(el.scrollWidth > el.clientWidth + 1)
    check()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [transcript])

  // Screen readers hear what was asked once listening ends, and the answer once it is spoken.
  const [said, setSaid] = React.useState("")
  const prev = React.useRef(state)
  React.useEffect(() => {
    if (prev.current !== state && (prev.current === "listening" || prev.current === "speaking"))
      setSaid(transcript ?? "")
    prev.current = state
  }, [state, transcript])

  const empty = !transcript && state === "listening"
  return (
    <div
      data-slot="car-voice-bar"
      data-state={open ? "open" : "closed"}
      data-voice-state={state}
      aria-hidden={open ? undefined : true}
      inert={open ? undefined : true}
      className={cn(
        "relative z-10 flex h-(--cd-bar) min-w-0 items-center self-end rounded-full bg-[var(--cd-raise)]",
        "ms-5 me-[calc(var(--cd-pad)+20px)] mb-[calc(var(--cd-pad)+20px)]",
        "shadow-[inset_0_0_0_1px_var(--cd-edge),var(--chatcn-shadow-lg)] forced-colors:border",
        reduced
          ? "transition-opacity duration-150"
          : open
            ? "ease-chatcn-out transition-[opacity,translate] duration-[260ms]"
            : "ease-chatcn-out transition-[opacity,translate] duration-[195ms]",
        open
          ? "translate-y-0 opacity-100"
          : cn("pointer-events-none opacity-0", !reduced && "translate-y-6"),
        className,
      )}
      {...props}
    >
      <span data-slot="car-voice-bar-core" className="flex shrink-0 ps-(--cd-orb-in)">
        {core ?? (
          <VoiceOrb
            state={state}
            level={level}
            inputLevel={inputLevel}
            outputLevel={outputLevel}
            size={compact ? ORB.compact : ORB.full}
            reducedMotion={reduced || undefined}
          />
        )}
      </span>
      <span className="relative grid min-w-0 flex-1 items-center px-[0.75em] leading-[1.3] text-(length:--cd-t2)">
        <span
          ref={line}
          dir="auto"
          data-slot="car-voice-bar-transcript"
          data-long={long ? "" : undefined}
          className={cn(
            // Hugs its words and sits at the bar's start, beside the orb, in either layout and
            // whatever language the words are in; it never grows past the space it has.
            "col-start-1 row-start-1 max-w-full justify-self-start overflow-hidden whitespace-nowrap",
            // The fade follows the words' own direction (`dir="auto"`), not the page's: an English
            // line on a right to left page still runs out at its right end.
            "data-[long]:[mask-image:linear-gradient(to_right,black_calc(100%-2.5em),transparent)] data-[long]:[&:dir(rtl)]:[mask-image:linear-gradient(to_left,black_calc(100%-2.5em),transparent)]",
            // One line gives way to the other: out first, then in, never both at once.
            "ease-chatcn-out transition-[opacity,color]",
            thinking ? "opacity-0 duration-[120ms]" : "opacity-100 delay-[120ms] duration-150",
            empty || state === "thinking" ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
          )}
        >
          {empty ? "Listening…" : transcript}
        </span>
        <span
          aria-hidden={!thinking || undefined}
          className={cn(
            "ease-chatcn-out col-start-1 row-start-1 transition-opacity",
            thinking ? "opacity-100 delay-[120ms] duration-150" : "opacity-0 duration-[120ms]",
          )}
        >
          <ShimmerText active={thinking}>Thinking</ShimmerText>
        </span>
      </span>
      <button
        type="button"
        aria-label={STOP_LABEL[state] ?? "Stop"}
        data-slot="car-voice-bar-stop"
        onClick={onStop}
        className={cn(
          "relative me-[calc((var(--cd-bar)-var(--cd-stop))/2)] grid size-(--cd-stop) shrink-0 place-items-center rounded-full",
          "before:absolute before:-inset-1.5 before:rounded-full",
          "text-chatcn-fg bg-[var(--cd-key-on)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[color-mix(in_oklab,var(--chatcn-fg)_28%,var(--cd-raise))]",
          "forced-colors:border",
          press,
          carFocus,
        )}
      >
        <span
          aria-hidden="true"
          className="size-[30%] rounded-[4px] bg-current forced-colors:bg-[ButtonText]"
        />
      </button>
      <span aria-live="polite" className="sr-only">
        {said}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CarMap
 * -----------------------------------------------------------------------------------------------*/

/** The map is drawn in this box and covers its tile from the centre. */
const MAP = { w: 1000, h: 680 }
/** The street grid is turned a little, as real streets are. */
const TILT = -11
/** Route corners, in the turned grid: north from the car, right at the junction, north again. */
const ROUTE: [number, number][] = [
  [440, 420],
  [440, 220],
  [700, 220],
  [700, -160],
]

function routeLength() {
  let total = 0
  for (let i = 1; i < ROUTE.length; i++) {
    const a = ROUTE[i - 1] as [number, number]
    const b = ROUTE[i] as [number, number]
    total += Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  return total
}
const ROUTE_LEN = routeLength()
/** The share of the route inside the map; stops at 0 to 1 land between the car and the top edge. */
const ROUTE_SEEN = 0.82

function pointAt(t: number): [number, number] {
  let left = Math.min(1, Math.max(0, t)) * ROUTE_LEN * ROUTE_SEEN
  for (let i = 1; i < ROUTE.length; i++) {
    const a = ROUTE[i - 1] as [number, number]
    const b = ROUTE[i] as [number, number]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (left <= len)
      return [a[0] + ((b[0] - a[0]) * left) / len, a[1] + ((b[1] - a[1]) * left) / len]
    left -= len
  }
  return ROUTE[ROUTE.length - 1] as [number, number]
}

/** The route as a path with rounded corners, the way a navigation line follows the streets. */
function routePath(r = 34) {
  let d = `M${ROUTE[0]?.join(" ")}`
  for (let i = 1; i < ROUTE.length - 1; i++) {
    const [ax, ay] = ROUTE[i - 1] as [number, number]
    const [bx, by] = ROUTE[i] as [number, number]
    const [cx, cy] = ROUTE[i + 1] as [number, number]
    const l1 = Math.hypot(bx - ax, by - ay)
    const l2 = Math.hypot(cx - bx, cy - by)
    d += ` L${bx - ((bx - ax) * r) / l1} ${by - ((by - ay) * r) / l1}`
    d += ` Q${bx} ${by} ${bx + ((cx - bx) * r) / l2} ${by + ((cy - by) * r) / l2}`
  }
  return `${d} L${ROUTE[ROUTE.length - 1]?.join(" ")}`
}
const ROUTE_D = routePath()

/** Street lines in the turned grid, spaced unevenly the way a real district is. */
const XS = [-250, -150, -60, 40, 132, 222, 330, 440, 536, 612, 700, 800, 884, 990, 1090, 1190]
const YS = [-260, -168, -70, 30, 120, 220, 316, 420, 520, 610, 712, 820]
const MAJOR_X = [440, 700]
const MAJOR_Y = [220, 520]
/** The park's block, kept free of streets. */
const PARK = { x0: 800, y0: 220, x1: 990, y1: 420 }

/**
 * Minor streets as block edges. About one edge in six is left out (a deterministic pick), so
 * some blocks merge into larger ones and the grid stops reading as graph paper.
 */
const STREETS = (() => {
  const keep = (i: number, j: number) => (i * 7 + j * 13 + i * j) % 6 !== 2
  const inPark = (x: number, y0: number, y1: number, vertical: boolean) =>
    vertical
      ? x > PARK.x0 && x < PARK.x1 && y0 >= PARK.y0 && y1 <= PARK.y1
      : x > PARK.y0 && x < PARK.y1 && y0 >= PARK.x0 && y1 <= PARK.x1
  let minor = ""
  XS.forEach((x, i) => {
    if (MAJOR_X.includes(x)) return
    for (let j = 0; j < YS.length - 1; j++) {
      const y0 = YS[j] as number
      const y1 = YS[j + 1] as number
      if (keep(i, j) && !inPark(x, y0, y1, true)) minor += `M${x} ${y0}V${y1}`
    }
  })
  YS.forEach((y, j) => {
    if (MAJOR_Y.includes(y)) return
    for (let i = 0; i < XS.length - 1; i++) {
      const x0 = XS[i] as number
      const x1 = XS[i + 1] as number
      if (keep(j + 3, i) && !inPark(y, x0, x1, false)) minor += `M${x0} ${y}H${x1}`
    }
  })
  const major =
    MAJOR_X.map((x) => `M${x} -400V1100`).join("") + MAJOR_Y.map((y) => `M-400 ${y}H1400`).join("")
  return { minor, major }
})()

/** A stop on the route: a ring in the route's blue around a charge glyph. It arrives with a short fade from 90%. */
function StopMarker({ at, hidden, reduced }: { at: number; hidden: boolean; reduced: boolean }) {
  const [x, y] = pointAt(at)
  const [shown, setShown] = React.useState(reduced)
  React.useEffect(() => {
    if (shown) return
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
    return () => cancelAnimationFrame(id)
  }, [shown])
  return (
    <g data-slot="car-map-stop" transform={`translate(${x} ${y}) rotate(${-TILT})`}>
      <g
        className="ease-chatcn-out [transform-origin:center] transition-[opacity,scale] duration-[240ms] [transform-box:fill-box]"
        style={{ opacity: shown && !hidden ? 1 : 0, scale: shown && !hidden ? "1" : "0.9" }}
      >
        <circle r={25} fill="var(--cd-tile)" stroke="var(--cd-route)" strokeWidth={5} />
        <path
          d="M2.5 -12 L-8 2.5 H0.5 L-2.5 12 L8 -2.5 H-0.5 Z"
          fill="var(--cd-route)"
          stroke="var(--cd-route)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </g>
    </g>
  )
}

/**
 * A calm route map drawn from the theme: a turned street grid, a river and a park in tints of
 * the theme's blue and green, the route in blue with a casing, the car where it starts and a
 * marker for each stop. No map tiles, no provider. Panels for the next turn and the arrival sit
 * on top. It covers its tile from the centre, so any tile size keeps the car and route in view.
 */
function CarMap({ maneuver, eta, stops = [], className, ...props }: CarMapProps) {
  const { compact, reduced } = React.useContext(CarContext)
  const car = ROUTE[0] as [number, number]
  const panel =
    "absolute start-(--cd-in) z-10 rounded-(--cd-ir) bg-[var(--cd-tile)] shadow-[inset_0_0_0_1px_var(--cd-edge)] forced-colors:border"
  return (
    <div
      data-slot="car-map"
      className={cn("absolute inset-0 overflow-hidden bg-[var(--cd-map)]", className)}
      {...props}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${MAP.w} ${MAP.h}`}
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full"
      >
        <g
          transform={`rotate(${TILT} ${MAP.w / 2} ${MAP.h / 2})`}
          fill="none"
          strokeLinecap="round"
        >
          <path
            d="M880 -320 C 900 -140, 1010 -40, 1110 60 S 1240 260, 1420 330"
            stroke="color-mix(in oklab, var(--chatcn-blue) 16%, var(--cd-map))"
            strokeWidth={56}
          />
          <rect
            x={PARK.x0 + 10}
            y={PARK.y0 + 10}
            width={PARK.x1 - PARK.x0 - 20}
            height={PARK.y1 - PARK.y0 - 20}
            rx={10}
            fill="color-mix(in oklab, var(--chatcn-green) 9%, var(--cd-map))"
          />
          <path
            d={STREETS.minor}
            stroke="color-mix(in oklab, var(--chatcn-fg) 7%, var(--cd-map))"
            strokeWidth={3}
          />
          <path
            d={STREETS.major}
            stroke="color-mix(in oklab, var(--chatcn-fg) 13%, var(--cd-map))"
            strokeWidth={9}
          />
          <path
            d={ROUTE_D}
            stroke="color-mix(in oklab, var(--cd-route) 45%, var(--cd-map))"
            strokeWidth={20}
            strokeLinejoin="round"
          />
          <path d={ROUTE_D} stroke="var(--cd-route)" strokeWidth={12} strokeLinejoin="round" />
          <text
            x={640}
            y={507}
            fontSize={compact ? 21 : 17}
            textAnchor="middle"
            fill="var(--chatcn-fg-subtle)"
            stroke="var(--cd-map)"
            strokeWidth={5}
            paintOrder="stroke"
            className="font-medium"
          >
            Kirk Street
          </text>
          {stops.map((s) => (
            <StopMarker key={s.id} at={s.at} hidden={!!s.hidden} reduced={reduced} />
          ))}
          <g data-slot="car-map-car" transform={`translate(${car[0]} ${car[1]})`}>
            <circle r={30} fill="color-mix(in oklab, var(--cd-route) 18%, transparent)" />
            <circle r={19} fill="var(--cd-route)" stroke="var(--cd-tile)" strokeWidth={5} />
            <path d="M0 -9 L7.5 8 L0 4 L-7.5 8 Z" fill="var(--cd-tile)" strokeLinejoin="round" />
          </g>
        </g>
      </svg>
      {stops.length ? (
        <ul className="sr-only" aria-label="Stops on the route">
          {stops
            .filter((s) => !s.hidden)
            .map((s) => (
              <li key={s.id}>{s.label}</li>
            ))}
        </ul>
      ) : null}
      {maneuver ? (
        <div
          data-slot="car-map-maneuver"
          className={cn(
            panel,
            "top-(--cd-in) flex items-center gap-[0.6em] py-[0.55em] ps-[0.6em] pe-[0.9em] text-(length:--cd-t2)",
          )}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-[1.6em] shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 21v-8.5A4.5 4.5 0 0 1 11.5 8H19" />
            <path d="m15 4 4 4-4 4" />
          </svg>
          <span className="flex min-w-0 flex-col">
            <span
              dir="auto"
              className="leading-[1.05] font-semibold tracking-[-0.02em] text-(length:--cd-t1) tabular-nums"
            >
              {maneuver.distance}
            </span>
            <span className="text-chatcn-fg-muted mt-[0.15em] truncate leading-[1.25] text-(length:--cd-t3)">
              {maneuver.road}
            </span>
          </span>
        </div>
      ) : null}
      {eta ? (
        <p
          data-slot="car-map-eta"
          className={cn(
            panel,
            "bottom-(--cd-in) flex items-baseline gap-[0.5em] px-[0.7em] py-[0.5em] leading-[1.2] text-(length:--cd-t2)",
          )}
        >
          <span dir="auto" className="font-semibold tabular-nums">
            {eta.arrival}
          </span>
          <span dir="auto" className="text-chatcn-fg-muted text-(length:--cd-t3) tabular-nums">
            {eta.duration}
            {compact ? null : <span aria-hidden="true"> · </span>}
            {compact ? null : eta.distance}
          </span>
        </p>
      ) : null}
    </div>
  )
}

export type {
  CarActionProps,
  CarDisplayProps,
  CarDockItem,
  CarDockProps,
  CarMapProps,
  CarMapStop,
  CarScreen,
  CarTilePlace,
  CarTileProps,
  CarVoiceBarProps,
}
export { CarAction, CarDisplay, CarDock, CarGrid, CarMap, CarTile, CarVoiceBar }
