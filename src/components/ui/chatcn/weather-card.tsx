"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  CircleAlertIcon,
  CloudIcon,
  CloudLightningIcon,
  CloudRainIcon,
  CloudSunIcon,
  DropletIcon,
  MoonIcon,
  RotateCcwIcon,
  SnowflakeIcon,
  SunIcon,
  WindIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type WeatherCondition =
  | "clear"
  | "clear-night"
  | "partly-cloudy"
  | "cloudy"
  | "rain"
  | "storm"
  | "snow"
  | "wind"
  | "fog"

interface WeatherHour {
  time: string
  temp: number
  condition?: WeatherCondition
  /** Chance of precipitation, 0 to 100. */
  precip?: number
}

interface WeatherDay {
  day: string
  high: number
  low: number
  condition?: WeatherCondition
  precip?: number
  /**
   * Marks today's row: its range bar carries a dot at the current temperature. Defaults to the
   * row whose `day` reads "Today".
   */
  today?: boolean
}

/** Which edges of a horizontal scroller hide content, so only those edges fade. */
// `deps` re-measures when the items change.
function useScrollEdges(ref: React.RefObject<HTMLElement | null>, deps: unknown) {
  const [edges, setEdges] = React.useState({ start: false, end: false, rtl: false })
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const rtl = getComputedStyle(el).direction === "rtl"
      const x = Math.abs(el.scrollLeft)
      const next = { start: x > 1, end: x + el.clientWidth < el.scrollWidth - 1, rtl }
      setEdges((prev) =>
        prev.start === next.start && prev.end === next.end && prev.rtl === next.rtl ? prev : next,
      )
    }
    measure()
    el.addEventListener("scroll", measure, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      el.removeEventListener("scroll", measure)
      ro.disconnect()
    }
  }, [ref, deps])
  return edges
}

function edgeMask({ start, end, rtl }: { start: boolean; end: boolean; rtl: boolean }) {
  if (!start && !end) return undefined
  const left = rtl ? end : start
  const right = rtl ? start : end
  const image = `linear-gradient(to right, ${left ? "transparent, black 2rem" : "black"}, ${right ? "black calc(100% - 2rem), transparent" : "black"})`
  return { maskImage: image, WebkitMaskImage: image }
}

interface WeatherCardProps extends Omit<React.ComponentProps<"div">, "children"> {
  location?: string
  /** "Updated 14:05" or a date. */
  updated?: string
  unit?: "C" | "F"
  temp?: number
  condition?: WeatherCondition
  /** Condition in words. Defaults to a label for `condition`. */
  summary?: string
  high?: number
  low?: number
  feelsLike?: number
  humidity?: number
  /** Wind speed with its unit: "14 km/h". */
  wind?: string
  hourly?: WeatherHour[]
  daily?: WeatherDay[]
  loading?: boolean
  streaming?: boolean
  error?: React.ReactNode
  onRetry?: () => void
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const ICONS: Record<WeatherCondition, React.ComponentType<{ className?: string }>> = {
  clear: SunIcon,
  "clear-night": MoonIcon,
  "partly-cloudy": CloudSunIcon,
  cloudy: CloudIcon,
  rain: CloudRainIcon,
  storm: CloudLightningIcon,
  snow: SnowflakeIcon,
  wind: WindIcon,
  fog: CloudIcon,
}

const LABELS: Record<WeatherCondition, string> = {
  clear: "Clear",
  "clear-night": "Clear",
  "partly-cloudy": "Partly cloudy",
  cloudy: "Cloudy",
  rain: "Rain",
  storm: "Thunderstorms",
  snow: "Snow",
  wind: "Windy",
  fog: "Fog",
}

/** Natural color per condition: warm sun, blue rain, violet storms, pale ice, gray cloud and fog. */
const TINTS: Record<WeatherCondition, string> = {
  clear: "text-chatcn-amber",
  "clear-night": "text-chatcn-purple",
  "partly-cloudy": "text-chatcn-amber",
  cloudy: "text-chatcn-fg-subtle",
  rain: "text-chatcn-blue",
  storm: "text-chatcn-purple",
  snow: "text-chatcn-teal",
  wind: "text-chatcn-teal",
  fog: "text-chatcn-fg-subtle",
}

function ConditionIcon({
  condition,
  className,
}: {
  condition?: WeatherCondition
  className?: string
}) {
  const Icon = ICONS[condition ?? "cloudy"] ?? CloudIcon
  return <Icon aria-hidden="true" className={cn(TINTS[condition ?? "cloudy"], className)} />
}

/**
 * The week's ranges share one cool to warm scale, so each bar shows its own slice of the same
 * gradient: a cold day is blue, a hot one runs into amber. The gradient encodes temperature.
 */
const TEMPERATURE_SCALE =
  "linear-gradient(90deg, var(--chatcn-blue), var(--chatcn-teal) 35%, var(--chatcn-amber) 70%, var(--chatcn-chart-5))"

const deg = (v: number) => `${Math.round(v)}°`

/* -------------------------------------------------------------------------------------------------
 * WeatherCard
 * -----------------------------------------------------------------------------------------------*/

/**
 * The reference generative widget: current conditions, an hourly strip and a week of ranges.
 * Weekly bars share one scale, so a cold day reads as a short bar near the start, like a
 * thermometer laid flat.
 */
function WeatherCard({
  location,
  updated,
  unit = "C",
  temp,
  condition,
  summary,
  high,
  low,
  feelsLike,
  humidity,
  wind,
  hourly,
  daily,
  loading = false,
  streaming = false,
  error,
  onRetry,
  className,
  ...props
}: WeatherCardProps) {
  const pending = loading || (temp === undefined && streaming)
  const days = (daily ?? []).filter(
    (d) => d && typeof d.high === "number" && typeof d.low === "number",
  )
  const hours = (hourly ?? []).filter((h) => h && typeof h.temp === "number")
  const weekMin = days.length ? Math.min(...days.map((d) => d.low)) : 0
  const weekMax = days.length ? Math.max(...days.map((d) => d.high)) : 1
  const span = weekMax - weekMin || 1
  const words = summary ?? (condition ? LABELS[condition] : undefined)
  const todayIndex = days.some((d) => d.today)
    ? days.findIndex((d) => d.today)
    : days.findIndex((d) => d.day.trim().toLowerCase() === "today")
  const hourlyRef = React.useRef<HTMLOListElement>(null)
  const edges = useScrollEdges(hourlyRef, `${hours.length}-${pending}`)
  const scrolls = edges.start || edges.end

  if (error) {
    return (
      <div
        data-slot="weather-card"
        role="alert"
        className={cn(
          "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex flex-col gap-2 p-4",
          className,
        )}
        {...props}
      >
        <div className="flex items-center gap-2">
          <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4 shrink-0" />
          <span className="font-medium">
            Weather unavailable{location ? ` for ${location}` : ""}
          </span>
        </div>
        <p className="chatcn-text-13 text-chatcn-fg-subtle ps-6 text-pretty">{error}</p>
        {onRetry ? (
          <Button size="sm" variant="outline" className="ms-6 self-start" onClick={onRetry}>
            <RotateCcwIcon />
            Try again
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-slot="weather-card"
      aria-busy={pending || streaming || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col",
        className,
      )}
      {...props}
    >
      {/* Now */}
      <div className="flex items-start gap-4 p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="chatcn-text-13 text-chatcn-fg-subtle flex items-center gap-1.5">
            {location ? (
              <span className="text-chatcn-fg-muted truncate font-medium">{location}</span>
            ) : (
              <span
                aria-hidden="true"
                className="bg-chatcn-fill rounded-chatcn-xs my-0.5 h-3 w-24"
              />
            )}
            {updated ? <span className="shrink-0">{updated}</span> : null}
          </span>
          {pending ? (
            <span
              aria-hidden="true"
              className="bg-chatcn-fill rounded-chatcn-xs my-2 block h-11 w-28"
            />
          ) : (
            <span className="chatcn-text-56 text-chatcn-fg leading-none font-medium tracking-tight">
              <span className="sr-only">
                {`${Math.round(temp ?? 0)} degrees ${unit === "C" ? "Celsius" : "Fahrenheit"}`}
              </span>
              <span aria-hidden="true">{deg(temp ?? 0)}</span>
              <span
                aria-hidden="true"
                className="chatcn-text-24 text-chatcn-fg-subtle align-top font-normal"
              >
                {unit}
              </span>
            </span>
          )}
          <span className="chatcn-text-13 text-chatcn-fg-muted flex flex-wrap items-center gap-x-2">
            {words ? <span className="text-chatcn-fg">{words}</span> : null}
            {high !== undefined && low !== undefined ? (
              <span className="tabular-nums">
                H {deg(high)} L {deg(low)}
              </span>
            ) : null}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-3">
          {pending ? (
            <span aria-hidden="true" className="bg-chatcn-fill size-10 rounded-full" />
          ) : (
            <span
              key={condition}
              className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
            >
              <ConditionIcon condition={condition} className="size-10 [stroke-width:1.25]" />
            </span>
          )}
          <dl className="chatcn-text-12 text-chatcn-fg-subtle flex flex-col items-end gap-0.5 tabular-nums">
            {feelsLike !== undefined ? (
              <div className="flex gap-1">
                <dt>Feels like</dt>
                <dd className="text-chatcn-fg-muted">{deg(feelsLike)}</dd>
              </div>
            ) : null}
            {humidity !== undefined ? (
              <div className="flex items-center gap-1">
                <dt>
                  <DropletIcon aria-hidden="true" className="size-3" />
                  <span className="sr-only">Humidity</span>
                </dt>
                <dd className="text-chatcn-fg-muted">{Math.round(humidity)}%</dd>
              </div>
            ) : null}
            {wind ? (
              <div className="flex items-center gap-1">
                <dt>
                  <WindIcon aria-hidden="true" className="size-3" />
                  <span className="sr-only">Wind</span>
                </dt>
                <dd className="text-chatcn-fg-muted">{wind}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      {/* Hourly */}
      {hours.length > 0 || pending ? (
        <div className="border-chatcn-border border-t">
          {/* Only the edges that hide hours fade; the strip joins the tab order only when it scrolls. */}
          <ol
            ref={hourlyRef}
            aria-label="Hourly forecast"
            tabIndex={scrolls ? 0 : undefined}
            style={edgeMask(edges)}
            className="chatcn-focus relative flex [scrollbar-width:none] gap-1 overflow-x-auto overscroll-x-contain px-2 py-3 [&::-webkit-scrollbar]:hidden"
          >
            {(pending ? Array.from({ length: 8 }, () => null) : hours).map((h, i) => (
              <li key={i} className="flex min-w-12 flex-1 flex-col items-center gap-1.5 px-1">
                {h ? (
                  <>
                    <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
                      {h.time}
                    </span>
                    <ConditionIcon condition={h.condition} className="size-4" />
                    <span className="sr-only">{h.condition ? LABELS[h.condition] : ""}</span>
                    <span className="chatcn-text-13 text-chatcn-fg font-medium tabular-nums">
                      {deg(h.temp)}
                    </span>
                    <span
                      className={cn(
                        "chatcn-text-12 tabular-nums",
                        h.precip && h.precip >= 30 ? "text-chatcn-blue" : "invisible",
                      )}
                    >
                      {h.precip ?? 0}%
                    </span>
                  </>
                ) : (
                  // Same line boxes as a real hour (time, glyph, temperature, rain), so nothing moves when data lands.
                  <span aria-hidden="true" className="contents">
                    <span className="flex h-4 items-center">
                      <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-7" />
                    </span>
                    <span className="bg-chatcn-fill size-4 rounded-full" />
                    <span className="flex h-5 items-center">
                      <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-6" />
                    </span>
                    <span className="h-4" />
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {/* Week */}
      {pending && days.length === 0 ? (
        <ol aria-hidden="true" className="border-chatcn-border flex flex-col border-t px-4 py-2">
          {[0.2, 0.1, 0.05, 0.15, 0.25].map((offset, i) => (
            <li
              key={i}
              className="grid h-9 grid-cols-[3rem_1.25rem_2.25rem_2rem_1fr_2rem] items-center gap-2"
            >
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-9" />
              <span className="bg-chatcn-fill size-4 rounded-full" />
              <span />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-6 justify-self-end" />
              <span className="bg-chatcn-fill relative h-1 rounded-full">
                <span
                  className="bg-chatcn-fill-active absolute inset-y-0 rounded-full"
                  style={{ insetInlineStart: `${offset * 100}%`, width: "55%" }}
                />
              </span>
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-6" />
            </li>
          ))}
        </ol>
      ) : null}
      {days.length > 0 ? (
        <ol
          aria-label="Daily forecast"
          className="border-chatcn-border flex flex-col border-t px-4 py-2"
        >
          {days.map((d, i) => {
            const left = ((d.low - weekMin) / span) * 100
            const width = Math.max(4, ((d.high - d.low) / span) * 100)
            return (
              <li
                key={`${d.day}-${i}`}
                className="grid h-9 grid-cols-[3rem_1.25rem_2.25rem_2rem_1fr_2rem] items-center gap-2"
              >
                <span className="chatcn-text-13 text-chatcn-fg">{d.day}</span>
                <ConditionIcon condition={d.condition} className="size-4" />
                <span className="chatcn-text-12 text-chatcn-blue text-end tabular-nums">
                  {d.precip && d.precip >= 30 ? `${d.precip}%` : ""}
                </span>
                <span className="sr-only">
                  {d.condition ? `${LABELS[d.condition]}, ` : ""}low {deg(d.low)}, high{" "}
                  {deg(d.high)}
                </span>
                <span
                  aria-hidden="true"
                  className="chatcn-text-13 text-chatcn-fg-subtle text-end tabular-nums"
                >
                  {deg(d.low)}
                </span>
                {/* Physical left plus a mirrored track in RTL keeps the gradient running cool to warm from the start. */}
                <span
                  className="bg-chatcn-fill-active relative h-1 rounded-full rtl:-scale-x-100"
                  aria-hidden="true"
                >
                  <span
                    className="absolute inset-y-0 rounded-full"
                    style={{
                      left: `${left}%`,
                      width: `${width}%`,
                      backgroundImage: TEMPERATURE_SCALE,
                      // Stretch the gradient to the full track, then slide it so this bar shows its slice.
                      backgroundSize: `${(100 / width) * 100}% 100%`,
                      backgroundPosition:
                        width >= 100 ? "0 0" : `${(left / (100 - width)) * 100}% 0`,
                    }}
                  />
                  {i === todayIndex && temp !== undefined && !pending ? (
                    // Now, placed on today's range: where the day is so far, on the week's scale.
                    <span
                      data-slot="weather-card-now"
                      className="bg-chatcn-fg ring-chatcn-card absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2"
                      style={{
                        left: `${((Math.min(Math.max(temp, d.low), d.high) - weekMin) / span) * 100}%`,
                      }}
                    />
                  ) : null}
                </span>
                <span aria-hidden="true" className="chatcn-text-13 text-chatcn-fg tabular-nums">
                  {deg(d.high)}
                </span>
              </li>
            )
          })}
        </ol>
      ) : null}
    </div>
  )
}

export type { WeatherCardProps, WeatherCondition, WeatherDay, WeatherHour }
export { WeatherCard }
