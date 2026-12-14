"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  BriefcaseIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  PlaneIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

// Separated facts: each fact carries its dot in the gap before it, and the row clips the dot of
// whichever fact starts a line, so a wrapped row never starts or ends on a separator.
const factRow = "flex flex-wrap overflow-hidden gap-x-3"
const fact =
  "relative -ms-3 ps-3 before:absolute before:start-0 before:w-3 before:text-center before:text-chatcn-fg-subtle before:content-['·']"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface FlightPlace {
  /** IATA code: "LIS". */
  code: string
  city?: string
  /** Airport name for the details view: "Humberto Delgado". */
  airport?: string
  terminal?: string
  /** Local time at the airport, already formatted: "07:15". */
  time: string
  /** Days after the leg's first departure: 1 shows "+1". */
  dayOffset?: number
}

interface FlightStop {
  code: string
  city?: string
  /** Layover in minutes. */
  duration: number
  overnight?: boolean
  /** The connection changes airport, for example LHR to LGW. */
  airportChange?: boolean
}

interface FlightSegment {
  flightNumber: string
  /** Operating carrier when it differs from the leg's. */
  carrier?: string
  aircraft?: string
  from: FlightPlace
  to: FlightPlace
  /** Minutes in the air. */
  duration: number
}

interface FlightLeg {
  /** "Outbound", "Return". */
  label?: string
  /** "Thu, Nov 12". */
  date?: string
  carrier: string
  /** The carrier's mark. User supplied: the kit ships no airline logos. */
  logo?: React.ReactNode
  departure: FlightPlace
  arrival: FlightPlace
  /** Door to door minutes, layovers included. */
  duration: number
  stops?: FlightStop[]
  /** Each flight with its layovers between, for the details view. */
  segments?: FlightSegment[]
}

interface FlightBaggage {
  /** Cabin bags included. */
  carryOn?: number
  /** Checked bags included. */
  checked?: number
}

interface FlightCardProps extends Omit<React.ComponentProps<"div">, "children" | "onSelect"> {
  legs?: FlightLeg[]
  /** Total price in major units. */
  price?: number
  currency?: string
  locale?: string
  /** "Round trip, 1 adult". */
  priceNote?: string
  /** "Economy", "Premium economy", "Business". */
  cabin?: string
  /** Fare family: "Classic", "Basic". */
  fareName?: string
  baggage?: FlightBaggage
  /** Shows "3 seats left" in amber. */
  seatsLeft?: number
  /** "Cheapest", "Fastest". */
  badge?: string
  /** Layovers shorter than this are flagged as short connections. Default 60 minutes. */
  shortConnection?: number
  selected?: boolean
  onSelect?: () => void
  /** Specific verb: "Select flight", "Choose return". */
  selectLabel?: string
  layout?: "full" | "compact"
  loading?: boolean
  error?: React.ReactNode
  onRetry?: () => void
  empty?: React.ReactNode
  /** Translate or reword any text the card shows or announces. */
  labels?: Partial<FlightCardLabels>
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

/** Every word the card shows or announces. Pass any of them through `labels` to translate. */
interface FlightCardLabels {
  /** "2 h 40 min" */
  duration: (hours: number, minutes: number) => string
  /** "2 hours 40 minutes", read by screen readers. */
  spokenDuration: (hours: number, minutes: number) => string
  nonstop: string
  stops: (count: number) => string
  airportChange: string
  overnight: string
  shortConnection: string
  layover: (duration: string, place: string) => string
  terminal: (terminal: string) => string
  /** The whole leg in one sentence for screen readers. */
  spokenLeg: (leg: {
    label?: string
    carrier: string
    from: string
    departs: string
    to: string
    arrives: string
    dayOffset?: number
    duration: string
    stops: string
  }) => string
  details: string
  toggleDetails: (open: boolean, leg?: string) => string
  checkedBags: (count: number) => string
  carryOnOnly: string
  noBags: string
  seatsLeft: (count: number) => string
  select: string
  selected: string
  unavailable: string
  retry: string
  loading: string
  noFlights: string
  noFlightsHint: string
}

const DEFAULT_LABELS: FlightCardLabels = {
  duration: (h, m) => (!h ? `${m} min` : m ? `${h} h ${m} min` : `${h} h`),
  spokenDuration: (h, m) =>
    [
      h ? `${h} ${h === 1 ? "hour" : "hours"}` : "",
      m ? `${m} ${m === 1 ? "minute" : "minutes"}` : "",
    ]
      .filter(Boolean)
      .join(" "),
  nonstop: "Nonstop",
  stops: (count) => `${count} ${count === 1 ? "stop" : "stops"}`,
  airportChange: "Change airports",
  overnight: "Overnight layover",
  shortConnection: "Short connection",
  layover: (time, place) => `${time} layover in ${place}`,
  terminal: (t) => `terminal ${t}`,
  spokenLeg: (l) =>
    `${l.label ? `${l.label}, ` : ""}${l.carrier}, departs ${l.from} ${l.departs}, arrives ${l.to} ${l.arrives}${l.dayOffset ? ` plus ${l.dayOffset} day` : ""}, ${l.duration}, ${l.stops}`,
  details: "Details",
  toggleDetails: (open, leg) =>
    `${open ? "Hide" : "Show"} details${leg ? ` for ${leg.toLowerCase()}` : ""}`,
  checkedBags: (count) => `${count} checked ${count === 1 ? "bag" : "bags"}`,
  carryOnOnly: "Carry-on only",
  noBags: "No bags included",
  seatsLeft: (count) => `${count} ${count === 1 ? "seat" : "seats"} left at this price`,
  select: "Select",
  selected: "Selected",
  unavailable: "Flight unavailable",
  retry: "Search again",
  loading: "Loading flight",
  noFlights: "No flights found",
  noFlightsHint: "Nothing flies on those dates. Try a day either side or a nearby airport.",
}

function duration(minutes: number, labels: FlightCardLabels) {
  const m = Math.round(minutes)
  return labels.duration(Math.floor(m / 60), m % 60)
}

/** Spoken form: "2 hours 40 minutes". */
function spokenDuration(minutes: number, labels: FlightCardLabels) {
  const m = Math.round(minutes)
  return labels.spokenDuration(Math.floor(m / 60), m % 60)
}

function stopIssue(stop: FlightStop, short: number, labels: FlightCardLabels) {
  if (stop.airportChange) return labels.airportChange
  if (stop.overnight) return labels.overnight
  if (stop.duration < short) return labels.shortConnection
  return undefined
}

function stopsSummary(stops: FlightStop[], labels: FlightCardLabels) {
  if (!stops.length) return labels.nonstop
  return `${labels.stops(stops.length)}, ${stops.map((s) => s.code).join(", ")}`
}

/* -------------------------------------------------------------------------------------------------
 * Route line
 * -----------------------------------------------------------------------------------------------*/

/**
 * The trip as a line: a solid square at each end (the kit's mark), a hollow square for every
 * stop, duration above and stops below. Mirrors itself in RTL through logical positioning.
 */
function RouteLine({
  leg,
  short,
  compact,
  labels,
}: {
  leg: FlightLeg
  short: number
  compact?: boolean
  labels: FlightCardLabels
}) {
  const stops = leg.stops ?? []
  const flagged = stops.some((s) => stopIssue(s, short, labels))
  return (
    <div
      className={cn("flex min-w-14 flex-1 flex-col items-center", compact ? "gap-1" : "gap-1.5")}
    >
      <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
        <bdi>{duration(leg.duration, labels)}</bdi>
      </span>
      <span aria-hidden="true" className="relative flex h-2 w-full items-center">
        <span className="bg-chatcn-border-strong absolute inset-x-1 top-1/2 h-px -translate-y-1/2" />
        <span className="bg-chatcn-fg relative size-1.5 shrink-0 rounded-[2px]" />
        {stops.map((s, i) => (
          <span
            key={`${s.code}-${i}`}
            className={cn(
              "bg-chatcn-card absolute top-1/2 size-2 -translate-y-1/2 rounded-[2px] shadow-[inset_0_0_0_1.5px_currentColor] ltr:-translate-x-1/2 rtl:translate-x-1/2",
              stopIssue(s, short, labels) ? "text-chatcn-amber" : "text-chatcn-fg-subtle",
            )}
            style={{ insetInlineStart: `${((i + 1) / (stops.length + 1)) * 100}%` }}
          />
        ))}
        <span className="bg-chatcn-fg relative ms-auto size-1.5 shrink-0 rounded-[2px]" />
      </span>
      <span
        className={cn(
          "chatcn-text-12 max-w-full truncate",
          flagged ? "text-chatcn-amber" : "text-chatcn-fg-subtle",
        )}
      >
        {compact && stops.length ? labels.stops(stops.length) : stopsSummary(stops, labels)}
      </span>
    </div>
  )
}

function Endpoint({
  place,
  align,
  compact,
}: {
  place: FlightPlace
  align: "start" | "end"
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-0.5",
        // A shared width keeps the route lines of stacked legs the same length.
        !compact && "w-20 sm:w-28",
        align === "end" ? "items-end text-end" : "items-start",
      )}
    >
      <span
        className={cn(
          "text-chatcn-fg leading-none font-medium tracking-tight tabular-nums",
          compact ? "chatcn-text-15" : "chatcn-text-20",
        )}
      >
        {place.time}
        {place.dayOffset ? (
          <sup className="chatcn-text-12 text-chatcn-fg-subtle ms-0.5 font-normal">
            +{place.dayOffset}
            <span className="sr-only"> day{place.dayOffset > 1 ? "s" : ""}</span>
          </sup>
        ) : null}
      </span>
      <span className="chatcn-text-12 text-chatcn-fg-subtle max-w-full truncate">
        <span className="text-chatcn-fg-muted font-medium">{place.code}</span>
        {place.city && !compact ? <span className="hidden sm:inline"> {place.city}</span> : null}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Details
 * -----------------------------------------------------------------------------------------------*/

function Node({ hollow }: { hollow?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative z-10 mt-[5px] size-2 shrink-0 rounded-[2px]",
        hollow
          ? "bg-chatcn-card shadow-[inset_0_0_0_1.5px_var(--chatcn-fg-subtle)]"
          : "bg-chatcn-fg",
      )}
    />
  )
}

function LegDetails({
  leg,
  short,
  labels,
}: {
  leg: FlightLeg
  short: number
  labels: FlightCardLabels
}) {
  const segments = leg.segments ?? []
  const stops = leg.stops ?? []
  return (
    <ol className="flex flex-col">
      {segments.map((seg, i) => {
        const stop = stops[i]
        const issue = stop ? stopIssue(stop, short, labels) : undefined
        const last = i === segments.length - 1
        return (
          <React.Fragment key={`${seg.flightNumber}-${i}`}>
            <li className="relative flex flex-col">
              {/* Departure */}
              <div className="flex gap-3">
                <span className="chatcn-text-13 text-chatcn-fg w-11 shrink-0 font-medium tabular-nums">
                  {seg.from.time}
                </span>
                <Node />
                <span className="chatcn-text-13 text-chatcn-fg min-w-0">
                  {seg.from.code}
                  <span className="text-chatcn-fg-subtle">
                    {seg.from.airport
                      ? ` ${seg.from.airport}`
                      : seg.from.city
                        ? ` ${seg.from.city}`
                        : ""}
                    {seg.from.terminal ? `, ${labels.terminal(seg.from.terminal)}` : ""}
                  </span>
                </span>
              </div>
              {/* In the air */}
              <div className="flex gap-3">
                <span className="w-11 shrink-0" />
                <span aria-hidden="true" className="flex w-2 shrink-0 justify-center">
                  <span className="bg-chatcn-border-strong w-px" />
                </span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle py-2 tabular-nums">
                  {seg.carrier ?? leg.carrier} {seg.flightNumber}
                  {seg.aircraft ? ` · ${seg.aircraft}` : ""} · {duration(seg.duration, labels)}
                </span>
              </div>
              {/* Arrival */}
              <div className="flex gap-3">
                <span className="chatcn-text-13 text-chatcn-fg w-11 shrink-0 font-medium tabular-nums">
                  {seg.to.time}
                  {seg.to.dayOffset ? (
                    <sup className="chatcn-text-12 text-chatcn-fg-subtle ms-0.5 font-normal">
                      +{seg.to.dayOffset}
                    </sup>
                  ) : null}
                </span>
                <Node />
                <span className="chatcn-text-13 text-chatcn-fg min-w-0">
                  {seg.to.code}
                  <span className="text-chatcn-fg-subtle">
                    {seg.to.airport ? ` ${seg.to.airport}` : seg.to.city ? ` ${seg.to.city}` : ""}
                    {seg.to.terminal ? `, ${labels.terminal(seg.to.terminal)}` : ""}
                  </span>
                </span>
              </div>
            </li>
            {stop && !last ? (
              <li className="flex gap-3">
                <span className="w-11 shrink-0" />
                <span aria-hidden="true" className="flex w-2 shrink-0 justify-center">
                  <span className="border-chatcn-border-strong w-0 border-s border-dashed" />
                </span>
                <span
                  className={cn(
                    "chatcn-text-12 flex items-center gap-1.5 py-2.5",
                    issue ? "text-chatcn-amber" : "text-chatcn-fg-subtle",
                  )}
                >
                  {issue ? (
                    <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  ) : null}
                  <span className="tabular-nums">
                    {labels.layover(duration(stop.duration, labels), stop.city ?? stop.code)}
                    {issue ? `, ${issue.toLowerCase()}` : ""}
                  </span>
                </span>
              </li>
            ) : null}
          </React.Fragment>
        )
      })}
    </ol>
  )
}

/* -------------------------------------------------------------------------------------------------
 * FlightCard
 * -----------------------------------------------------------------------------------------------*/

const surface =
  "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col"

function CarrierMark({ leg }: { leg: FlightLeg }) {
  return leg.logo ? (
    <span
      aria-hidden="true"
      className="rounded-chatcn-sm grid size-5 shrink-0 place-items-center overflow-hidden [&>img]:size-full [&>img]:object-contain [&>svg]:size-full"
    >
      {leg.logo}
    </span>
  ) : null
}

function LegRow({
  leg,
  short,
  compact,
  index,
  total,
  labels,
}: {
  leg: FlightLeg
  short: number
  compact?: boolean
  index: number
  total: number
  labels: FlightCardLabels
}) {
  const [open, setOpen] = React.useState(false)
  const stops = leg.stops ?? []
  const canExpand = !compact && (leg.segments?.length ?? 0) > 0
  const spoken = labels.spokenLeg({
    label: leg.label,
    carrier: leg.carrier,
    from: leg.departure.code,
    departs: leg.departure.time,
    to: leg.arrival.code,
    arrives: leg.arrival.time,
    dayOffset: leg.arrival.dayOffset,
    duration: spokenDuration(leg.duration, labels),
    stops: stopsSummary(stops, labels),
  })

  const route = (
    <div className={cn("flex items-center", compact ? "gap-3" : "gap-4")} aria-hidden="true">
      <Endpoint place={leg.departure} align="start" compact={compact} />
      <RouteLine leg={leg} short={short} compact={compact} labels={labels} />
      <Endpoint place={leg.arrival} align="end" compact={compact} />
    </div>
  )

  if (compact) {
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="sr-only">{spoken}</span>
        <span
          className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5"
          aria-hidden="true"
        >
          <CarrierMark leg={leg} />
          <span className="text-chatcn-fg-muted truncate">{leg.carrier}</span>
          {leg.date ? <span className="shrink-0">· {leg.date}</span> : null}
        </span>
        {route}
      </div>
    )
  }

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      className={cn("flex flex-col", index > 0 && "border-chatcn-border border-t")}
      data-leg={index}
    >
      <div className="flex flex-col gap-3 px-4 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <CarrierMark leg={leg} />
          <span className="chatcn-text-13 text-chatcn-fg min-w-0 truncate font-medium">
            {leg.carrier}
          </span>
          {leg.label || leg.date ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate">
              <span aria-hidden="true">· </span>
              {[leg.label, leg.date].filter(Boolean).join(", ")}
            </span>
          ) : null}
          {canExpand ? (
            <Collapsible.Trigger
              className={cn(
                "chatcn-focus rounded-chatcn-sm chatcn-text-12 text-chatcn-fg-subtle ms-auto -me-1.5 inline-flex h-6 shrink-0 items-center gap-1 px-1.5",
                "hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150 pointer-coarse:h-11",
              )}
              aria-label={labels.toggleDetails(open, total > 1 ? leg.label : undefined)}
            >
              {labels.details}
              <ChevronDownIcon
                aria-hidden="true"
                className={cn(
                  "ease-chatcn-out size-3.5 transition-transform duration-200 motion-reduce:transition-none",
                  open && "rotate-180",
                )}
              />
            </Collapsible.Trigger>
          ) : null}
        </div>
        <span className="sr-only">{spoken}</span>
        {route}
      </div>
      {canExpand ? (
        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          <div className="px-4 pt-1 pb-4">
            <LegDetails leg={leg} short={short} labels={labels} />
          </div>
        </Collapsible.Panel>
      ) : null}
    </Collapsible.Root>
  )
}

/**
 * A flight option from a travel agent: carrier (name in text, logo through a slot), times and
 * airports on a drawn route line, stops with their layovers, then price, cabin, bags and one
 * select action. Return trips stack their legs; each leg opens to show every flight and
 * connection.
 */
function FlightCard({
  legs,
  price,
  currency = "USD",
  locale = "en-US",
  priceNote,
  cabin,
  fareName,
  baggage,
  seatsLeft,
  badge,
  shortConnection = 60,
  selected = false,
  onSelect,
  selectLabel,
  layout = "full",
  loading = false,
  error,
  onRetry,
  empty,
  labels: labelsProp,
  className,
  ...props
}: FlightCardProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const compact = layout === "compact"
  const list = (legs ?? []).filter((l) => l?.departure && l.arrival)
  const money = React.useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      })
    } catch {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
    }
  }, [locale, currency])

  if (error) {
    return (
      <div
        data-slot="flight-card"
        data-flight-state="error"
        role="alert"
        className={cn(surface, "gap-2 p-4", className)}
        {...props}
      >
        <div className="flex items-center gap-2">
          <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4 shrink-0" />
          <span className="font-medium">{labels.unavailable}</span>
        </div>
        <p className="chatcn-text-13 text-chatcn-fg-subtle ps-6 text-pretty">{error}</p>
        {onRetry ? (
          <Button size="sm" variant="outline" className="ms-6 self-start" onClick={onRetry}>
            <RotateCcwIcon />
            {labels.retry}
          </Button>
        ) : null}
      </div>
    )
  }

  if (loading) {
    const rows = compact ? 1 : 2
    return (
      <div
        data-slot="flight-card"
        data-flight-state="loading"
        data-layout={layout}
        aria-busy="true"
        className={cn(surface, compact && "flex-row items-center gap-4 p-3", className)}
        {...props}
      >
        <span className="sr-only">{labels.loading}</span>
        {Array.from({ length: rows }, (_, i) => (
          <div
            key={i}
            aria-hidden="true"
            className={cn(
              "flex flex-1 flex-col gap-3",
              !compact && "px-4 pt-4 pb-3",
              i > 0 && "border-chatcn-border border-t",
            )}
          >
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-32" />
            <span className="flex items-center gap-4">
              <span className="flex flex-col gap-1.5">
                <span className="bg-chatcn-fill rounded-chatcn-xs h-5 w-14" />
                <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-8" />
              </span>
              <span className="bg-chatcn-fill h-px flex-1" />
              <span className="flex flex-col items-end gap-1.5">
                <span className="bg-chatcn-fill rounded-chatcn-xs h-5 w-14" />
                <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-8" />
              </span>
            </span>
          </div>
        ))}
        {compact ? (
          <span aria-hidden="true" className="bg-chatcn-fill rounded-chatcn-sm h-7 w-20" />
        ) : (
          <div
            aria-hidden="true"
            className="border-chatcn-border flex items-center justify-between border-t px-4 py-3"
          >
            <span className="flex flex-col gap-1.5">
              <span className="bg-chatcn-fill rounded-chatcn-xs h-5 w-20" />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-28" />
            </span>
            <span className="bg-chatcn-fill rounded-chatcn-md h-8 w-24" />
          </div>
        )}
      </div>
    )
  }

  if (!list.length) {
    return (
      <div
        data-slot="flight-card"
        data-flight-state="empty"
        className={cn(surface, "flex-row items-start gap-3 p-4", className)}
        {...props}
      >
        <PlaneIcon aria-hidden="true" className="text-chatcn-fg-subtle mt-0.5 size-4 shrink-0" />
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{labels.noFlights}</span>
          <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
            {empty ?? labels.noFlightsHint}
          </span>
        </div>
      </div>
    )
  }

  const bags =
    baggage && (baggage.checked !== undefined || baggage.carryOn !== undefined)
      ? baggage.checked
        ? labels.checkedBags(baggage.checked)
        : baggage.carryOn
          ? labels.carryOnOnly
          : labels.noBags
      : undefined
  const fare = [cabin, fareName].filter(Boolean).join(", ")

  const selectButton = onSelect ? (
    <Button
      size={compact ? "sm" : "md"}
      variant={selected ? "subtle" : "solid"}
      aria-pressed={selected}
      onClick={onSelect}
      className="pointer-coarse:h-11"
    >
      {selected ? (
        <span
          key="on"
          className="inline-flex items-center gap-1.5 motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
        >
          <CheckIcon />
          {labels.selected}
        </span>
      ) : (
        (selectLabel ?? labels.select)
      )}
    </Button>
  ) : null

  const priceBlock =
    price !== undefined ? (
      <div
        className={cn("flex min-w-0 flex-col", compact ? "items-end gap-0.5 text-end" : "gap-0.5")}
      >
        <span
          className={cn(
            "text-chatcn-fg font-medium tracking-tight tabular-nums",
            compact ? "chatcn-text-15" : "chatcn-text-20",
          )}
        >
          {money.format(price)}
        </span>
        {priceNote ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">{priceNote}</span>
        ) : null}
      </div>
    ) : null

  if (compact) {
    return (
      <div
        data-slot="flight-card"
        data-flight-state={selected ? "selected" : "ready"}
        data-layout="compact"
        className={cn(
          surface,
          "flex-row items-center gap-4 p-3 ps-4",
          selected && "shadow-[0_0_0_1.5px_var(--chatcn-accent)]",
          className,
        )}
        {...props}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {list.map((leg, i) => (
            <LegRow
              key={i}
              leg={leg}
              short={shortConnection}
              compact
              index={i}
              total={list.length}
              labels={labels}
            />
          ))}
        </div>
        <div className="border-chatcn-border flex shrink-0 flex-col items-end justify-center gap-2 self-stretch border-s ps-4">
          {badge ? <span className="chatcn-text-12 text-chatcn-fg-muted">{badge}</span> : null}
          {priceBlock}
          {selectButton}
        </div>
      </div>
    )
  }

  return (
    <div
      data-slot="flight-card"
      data-flight-state={selected ? "selected" : "ready"}
      data-layout="full"
      className={cn(surface, selected && "shadow-[0_0_0_1.5px_var(--chatcn-accent)]", className)}
      {...props}
    >
      {list.map((leg, i) => (
        <LegRow
          key={i}
          leg={leg}
          short={shortConnection}
          index={i}
          total={list.length}
          labels={labels}
        />
      ))}
      <div className="border-chatcn-border flex flex-wrap items-end gap-x-4 gap-y-3 border-t px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-baseline gap-2">
            {priceBlock}
            {badge ? (
              <span className="bg-chatcn-fill text-chatcn-fg-muted chatcn-text-12 rounded-chatcn-xs self-center px-1.5 py-0.5 font-medium">
                {badge}
              </span>
            ) : null}
          </div>
          {fare || bags || seatsLeft !== undefined ? (
            <p className={cn(factRow, "chatcn-text-12 text-chatcn-fg-subtle items-center gap-y-1")}>
              {fare ? <span className={fact}>{fare}</span> : null}
              {bags ? (
                <span className={cn(fact, "inline-flex items-center gap-1")}>
                  <BriefcaseIcon aria-hidden="true" className="size-3.5" />
                  <bdi>{bags}</bdi>
                </span>
              ) : null}
              {seatsLeft !== undefined ? (
                <span className={cn(fact, "text-chatcn-amber inline-flex items-center gap-1")}>
                  {labels.seatsLeft(seatsLeft)}
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
        {selectButton}
      </div>
    </div>
  )
}

export type {
  FlightBaggage,
  FlightCardLabels,
  FlightCardProps,
  FlightLeg,
  FlightPlace,
  FlightSegment,
  FlightStop,
}
export { FlightCard }
