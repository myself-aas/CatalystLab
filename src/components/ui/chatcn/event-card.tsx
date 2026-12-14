"use client"

import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  type CalendarEventInput,
  type CalendarProvider,
  downloadIcs,
  googleCalendarUrl,
  outlookCalendarUrl,
} from "@/lib/chatcn-event-card"
import {
  BanIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  DownloadIcon,
  ExternalLinkIcon,
  MapPinIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  UsersIcon,
  VideoIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type EventRsvp = "accepted" | "tentative" | "declined"

interface EventAttendee {
  name: string
  email?: string
  avatar?: string
  /** Their reply. Missing means they have not answered. */
  status?: EventRsvp | "pending"
  organizer?: boolean
}

interface EventConflict {
  title: string
  /** Display time of the other event: "14:30 to 15:00". */
  time?: string
}

type EventCardStatus = "confirmed" | "tentative" | "cancelled"

/** Every string the card writes itself, for translation. Dates and times follow `locale`. */
interface EventCardLabels {
  going: string
  accept: string
  maybe: string
  decline: string
  addToCalendar: string
  overlapsWith: string
  join: string
  /** Joins two times: "14:00 to 14:45". */
  to: string
  allDay: string
  guests: (total: number, going: number) => string
}

const DEFAULT_LABELS: EventCardLabels = {
  going: "Going?",
  accept: "Accept",
  maybe: "Maybe",
  decline: "Decline",
  addToCalendar: "Add to calendar",
  overlapsWith: "Overlaps with",
  join: "Join",
  to: "to",
  allDay: "All day",
  guests: (total, going) =>
    `${total} ${total === 1 ? "guest" : "guests"}${going ? `, ${going} going` : ""}`,
}

interface EventCardProps extends Omit<React.ComponentProps<"div">, "title" | "children"> {
  title?: string
  /** ISO string with offset, epoch ms or Date. */
  start?: string | number | Date
  end?: string | number | Date
  allDay?: boolean
  /** IANA zone the times are shown in, for example "Europe/Lisbon". Defaults to the viewer's. */
  timeZone?: string
  /** A second zone to show the same times in, for example the organizer's. */
  secondaryTimeZone?: string
  /** Name for the second zone: "Lisbon". Defaults to the zone's short name. */
  secondaryTimeZoneLabel?: string
  locale?: string
  /** Force a 12 or 24 hour clock. Defaults to the locale's. */
  hour12?: boolean
  location?: string
  /** Opens maps for `location`. */
  locationHref?: string
  videoUrl?: string
  /** "Google Meet", "Zoom". Shown on the join row. */
  videoLabel?: string
  description?: string
  /** The calendar it lands in: "Work". */
  calendar?: string
  attendees?: EventAttendee[]
  /** Avatars before the +N chip. Default 4. */
  maxAvatars?: number
  status?: EventCardStatus
  /** Controlled reply. */
  rsvp?: EventRsvp | null
  defaultRsvp?: EventRsvp | null
  /** Return a promise to show progress; a rejection rolls the reply back and shows an error. */
  onRsvpChange?: (rsvp: EventRsvp) => unknown | Promise<unknown>
  /** Other events in the same slot. Shows the amber overlap note. */
  conflicts?: EventConflict[]
  /** Show the Add to calendar menu. Default true. */
  addToCalendar?: boolean
  /** Runs before the default action. Return `false` to handle it yourself. */
  onAddToCalendar?: (provider: CalendarProvider, event: CalendarEventInput) => undefined | boolean
  onJoin?: () => void
  layout?: "full" | "compact"
  labels?: Partial<EventCardLabels>
  loading?: boolean
  error?: React.ReactNode
  onRetry?: () => void
  /** Shown when there is no event, for example a free slot search that found nothing. */
  empty?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Formatting
 * -----------------------------------------------------------------------------------------------*/

const toDate = (v: string | number | Date) => (v instanceof Date ? v : new Date(v))

function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

function zoneName(date: Date, locale: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value
  } catch {
    return undefined
  }
}

interface EventTimes {
  tileMonth: string
  tileDay: string
  date: string
  time: string
  duration?: string
  zone?: string
  secondary?: string
}

function useEventTimes({
  start,
  end,
  allDay,
  timeZone,
  secondaryTimeZone,
  secondaryTimeZoneLabel,
  locale,
  hour12,
  to = "to",
  allDayLabel = "All day",
}: { to?: string; allDayLabel?: string } & Pick<
  EventCardProps,
  | "start"
  | "end"
  | "allDay"
  | "timeZone"
  | "secondaryTimeZone"
  | "secondaryTimeZoneLabel"
  | "locale"
  | "hour12"
>): EventTimes | null {
  return React.useMemo(() => {
    if (start === undefined) return null
    const s = toDate(start)
    if (Number.isNaN(s.getTime())) return null
    const e = end !== undefined ? toDate(end) : undefined
    const loc = locale ?? "en-US"
    const tz = { timeZone }
    const day = (d: Date) =>
      new Intl.DateTimeFormat(loc, {
        ...tz,
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(d)
    const clock = (d: Date, zone?: string) =>
      new Intl.DateTimeFormat(loc, {
        timeZone: zone ?? timeZone,
        hour: "numeric",
        minute: "2-digit",
        ...(hour12 !== undefined ? { hour12 } : {}),
      }).format(d)
    const sameDay = (a: Date, b: Date) =>
      new Intl.DateTimeFormat("en-CA", { ...tz, dateStyle: "short" }).format(a) ===
      new Intl.DateTimeFormat("en-CA", { ...tz, dateStyle: "short" }).format(b)

    const minutes = e ? Math.round((e.getTime() - s.getTime()) / 60_000) : undefined
    const multiDay = e ? !sameDay(s, allDay ? new Date(e.getTime() - 1) : e) : false
    let time: string
    if (allDay)
      time = multiDay && e ? `${allDayLabel}, ${to} ${day(new Date(e.getTime() - 1))}` : allDayLabel
    else if (e && multiDay) time = `${clock(s)} ${to} ${day(e)}, ${clock(e)}`
    else time = e ? `${clock(s)} ${to} ${clock(e)}` : clock(s)

    let secondary: string | undefined
    if (!allDay && secondaryTimeZone && secondaryTimeZone !== timeZone) {
      const label =
        secondaryTimeZoneLabel ?? zoneName(s, loc, secondaryTimeZone) ?? secondaryTimeZone
      const range = e
        ? `${clock(s, secondaryTimeZone)} ${to} ${clock(e, secondaryTimeZone)}`
        : clock(s, secondaryTimeZone)
      secondary = `${range} in ${label}`
    }

    return {
      tileMonth: new Intl.DateTimeFormat(loc, { ...tz, month: "short" }).format(s),
      tileDay: new Intl.DateTimeFormat(loc, { ...tz, day: "numeric" }).format(s),
      date: day(s),
      time,
      duration:
        !allDay && minutes !== undefined && minutes > 0 && !multiDay
          ? formatDuration(minutes)
          : undefined,
      zone: allDay ? undefined : zoneName(s, loc, timeZone),
      secondary,
    }
  }, [
    start,
    end,
    allDay,
    timeZone,
    secondaryTimeZone,
    secondaryTimeZoneLabel,
    locale,
    hour12,
    to,
    allDayLabel,
  ])
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")
  ).toUpperCase()
}

/* -------------------------------------------------------------------------------------------------
 * Pieces
 * -----------------------------------------------------------------------------------------------*/

const RSVP: {
  value: EventRsvp
  label: "accept" | "maybe" | "decline"
  icon: typeof CheckIcon
  tint: string
}[] = [
  { value: "accepted", label: "accept", icon: CheckIcon, tint: "text-chatcn-green" },
  { value: "tentative", label: "maybe", icon: CircleHelpIcon, tint: "text-chatcn-amber" },
  { value: "declined", label: "decline", icon: XIcon, tint: "text-chatcn-red" },
]

const RSVP_WORDS: Record<EventRsvp | "pending", string> = {
  accepted: "Going",
  tentative: "Maybe",
  declined: "Not going",
  pending: "No reply yet",
}

/** A calendar leaf: the month above the day, so the date reads before the title. */
function DateTile({ month, day, compact }: { month: string; day: string; compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-chatcn-fill rounded-chatcn-md flex shrink-0 flex-col items-center justify-center leading-none",
        compact ? "size-10 gap-0.5" : "size-12 gap-1",
      )}
    >
      <span className="chatcn-text-12 text-chatcn-fg-subtle">{month}</span>
      <span
        className={cn(
          "text-chatcn-fg font-medium tabular-nums",
          compact ? "chatcn-text-15" : "chatcn-text-18",
        )}
      >
        {day}
      </span>
    </span>
  )
}

function Avatar({ person, className }: { person: EventAttendee; className?: string }) {
  return (
    <span
      className={cn(
        "bg-chatcn-gray-200 text-chatcn-fg-muted ring-chatcn-card relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full font-medium ring-2",
        // 10 px initials keep two letters clear of the next avatar's ring in an overlapped stack.
        "text-[10px] leading-none",
        className,
      )}
    >
      {person.avatar ? (
        <img src={person.avatar} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        initials(person.name)
      )}
    </span>
  )
}

const STATUS_ICON: Record<EventRsvp | "pending", React.ReactNode> = {
  accepted: <CheckIcon aria-hidden="true" className="text-chatcn-green size-3.5" />,
  tentative: <CircleHelpIcon aria-hidden="true" className="text-chatcn-amber size-3.5" />,
  declined: <XIcon aria-hidden="true" className="text-chatcn-red size-3.5" />,
  pending: null,
}

function Attendees({
  attendees,
  max,
  guests,
}: {
  attendees: EventAttendee[]
  max: number
  guests: EventCardLabels["guests"]
}) {
  const shown = attendees.slice(0, max)
  const extra = attendees.length - shown.length
  const accepted = attendees.filter((a) => a.status === "accepted").length
  const summary = guests(attendees.length, accepted)
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          "chatcn-focus rounded-chatcn-sm -mx-1 flex min-w-0 items-center gap-2 px-1 py-0.5 text-start",
          "hover:bg-chatcn-fill-hover ease-chatcn-standard transition-colors duration-150",
        )}
      >
        <span className="flex shrink-0 items-center ps-1" aria-hidden="true">
          {shown.map((a) => (
            <Avatar key={a.email ?? a.name} person={a} className="-ms-1" />
          ))}
          {extra > 0 ? (
            <span className="bg-chatcn-gray-200 text-chatcn-fg-muted ring-chatcn-card chatcn-text-12 -ms-1 grid h-6 min-w-6 place-items-center rounded-full px-1 font-medium tabular-nums ring-2">
              +{extra}
            </span>
          ) : null}
        </span>
        <span className="chatcn-text-13 text-chatcn-fg-muted truncate tabular-nums">{summary}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1">
        <PopoverTitle className="chatcn-text-13 text-chatcn-fg-subtle px-2 pt-1.5 pb-1 font-normal">
          {summary}
        </PopoverTitle>
        <ul className="flex flex-col">
          {attendees.map((a) => (
            <li
              key={a.email ?? a.name}
              className="rounded-chatcn-md flex min-h-9 items-center gap-2.5 px-2 py-1.5"
            >
              <Avatar person={a} className="ring-0" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="chatcn-text-13 text-chatcn-fg truncate">
                  {a.name}
                  {a.organizer ? <span className="text-chatcn-fg-subtle"> · Organizer</span> : null}
                </span>
                {a.email ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">{a.email}</span>
                ) : null}
              </span>
              <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-1">
                {STATUS_ICON[a.status ?? "pending"]}
                {RSVP_WORDS[a.status ?? "pending"]}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-3">
      <span
        aria-hidden="true"
        className="text-chatcn-fg-subtle grid w-12 shrink-0 place-items-center [&_svg]:size-4"
      >
        {icon}
      </span>
      <div className="chatcn-text-13 text-chatcn-fg-muted group-data-[cancelled]/where:text-chatcn-fg-subtle flex min-w-0 flex-1 items-center gap-2">
        {children}
      </div>
    </div>
  )
}

function AddToCalendar({
  event,
  onAddToCalendar,
  iconOnly,
  label,
}: {
  label: string
  event: CalendarEventInput
  onAddToCalendar?: EventCardProps["onAddToCalendar"]
  iconOnly?: boolean
}) {
  const run = (provider: CalendarProvider) => {
    if (onAddToCalendar?.(provider, event) === false) return
    if (provider === "ics") downloadIcs(event)
    else
      window.open(
        provider === "google" ? googleCalendarUrl(event) : outlookCalendarUrl(event),
        "_blank",
        "noopener,noreferrer",
      )
  }
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size={iconOnly ? "icon-sm" : "sm"}
            variant={iconOnly ? "ghost" : "outline"}
            aria-label={label}
            className="data-[popup-open]:bg-chatcn-fill-hover pointer-coarse:h-11"
          />
        }
      >
        <CalendarPlusIcon />
        {iconOnly ? null : (
          <>
            <span aria-hidden="true" className="hidden @[30rem]:inline">
              {label}
            </span>
            <ChevronDownIcon className="text-chatcn-fg-subtle -me-0.5" />
          </>
        )}
      </MenuTrigger>
      <MenuContent align="end" className="min-w-52">
        <MenuItem onClick={() => run("google")}>
          <ExternalLinkIcon />
          Google Calendar
        </MenuItem>
        <MenuItem onClick={() => run("outlook")}>
          <ExternalLinkIcon />
          Outlook
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => run("ics")}>
          <DownloadIcon />
          Download .ics file
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/* -------------------------------------------------------------------------------------------------
 * EventCard
 * -----------------------------------------------------------------------------------------------*/

const surface =
  "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col"

/**
 * A calendar event from a tool result: when (in the viewer's zone, with an optional second one),
 * where, who, and a reply. Replies are optimistic and roll back if the call fails. Add to calendar
 * opens Google Calendar or Outlook prefilled, or downloads an .ics file built on the client.
 */
function EventCard({
  title,
  start,
  end,
  allDay = false,
  timeZone,
  secondaryTimeZone,
  secondaryTimeZoneLabel,
  locale = "en-US",
  hour12,
  location,
  locationHref,
  videoUrl,
  videoLabel = "Video call",
  description,
  calendar,
  attendees,
  maxAvatars = 4,
  status = "confirmed",
  rsvp: rsvpProp,
  defaultRsvp = null,
  onRsvpChange,
  conflicts,
  addToCalendar = true,
  onAddToCalendar,
  onJoin,
  layout = "full",
  labels: labelsProp,
  loading = false,
  error,
  onRetry,
  empty,
  className,
  ...props
}: EventCardProps) {
  const [rsvpState, setRsvpState] = React.useState<EventRsvp | null>(defaultRsvp)
  const [pending, setPending] = React.useState<EventRsvp | null>(null)
  const [rsvpError, setRsvpError] = React.useState<string | null>(null)
  const rsvp = pending ?? (rsvpProp !== undefined ? rsvpProp : rsvpState)
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const times = useEventTimes({
    to: labels.to,
    allDayLabel: labels.allDay,
    start,
    end,
    allDay,
    timeZone,
    secondaryTimeZone,
    secondaryTimeZoneLabel,
    locale,
    hour12,
  })
  const compact = layout === "compact"
  const cancelled = status === "cancelled"
  const people = (attendees ?? []).filter((a) => a?.name)
  const overlaps = (conflicts ?? []).filter((c) => c?.title)

  const reply = async (next: EventRsvp) => {
    if (next === rsvp || pending) return
    const previous = rsvp
    setRsvpError(null)
    setRsvpState(next)
    const result = onRsvpChange?.(next)
    if (!(result instanceof Promise)) return
    setPending(next)
    try {
      await result
    } catch {
      setRsvpState(previous)
      setRsvpError("Your reply was not sent. Check your connection, then choose again.")
    } finally {
      setPending(null)
    }
  }

  if (error) {
    return (
      <div
        data-slot="event-card"
        data-event-state="error"
        role="alert"
        className={cn(surface, "gap-2 p-4", className)}
        {...props}
      >
        <div className="flex items-center gap-2">
          <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4 shrink-0" />
          <span className="font-medium">Event unavailable</span>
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

  if (loading) {
    return (
      <div
        data-slot="event-card"
        data-event-state="loading"
        aria-busy="true"
        className={cn(surface, className)}
        {...props}
      >
        <span className="sr-only">Loading event</span>
        <div aria-hidden="true" className={cn("flex items-center gap-3", compact ? "p-3" : "p-4")}>
          <span
            className={cn(
              "bg-chatcn-fill rounded-chatcn-md shrink-0",
              compact ? "size-10" : "size-12",
            )}
          />
          <span className="flex flex-1 flex-col gap-2">
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-2/5" />
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-3/5" />
          </span>
        </div>
        {compact ? null : (
          <>
            <div aria-hidden="true" className="flex flex-col gap-3 px-4 pb-4">
              {["w-1/2", "w-1/3", "w-2/5"].map((w) => (
                <span key={w} className="flex items-center gap-3">
                  <span className="grid w-12 place-items-center">
                    <span className="bg-chatcn-fill size-4 rounded-full" />
                  </span>
                  <span className={cn("bg-chatcn-fill rounded-chatcn-xs h-3", w)} />
                </span>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="border-chatcn-border flex items-center justify-between border-t px-4 py-3"
            >
              <span className="bg-chatcn-fill rounded-chatcn-md h-8 w-56" />
              <span className="bg-chatcn-fill rounded-chatcn-sm h-7 w-32" />
            </div>
          </>
        )}
      </div>
    )
  }

  if (!title || !times) {
    return (
      <div
        data-slot="event-card"
        data-event-state="empty"
        className={cn(surface, "flex-row items-start gap-3 p-4", className)}
        {...props}
      >
        <CalendarPlusIcon
          aria-hidden="true"
          className="text-chatcn-fg-subtle mt-0.5 size-4 shrink-0"
        />
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">No event found</span>
          <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
            {empty ?? "Nothing matched that time. Ask for a different day or a wider window."}
          </span>
        </div>
      </div>
    )
  }

  const calendarEvent: CalendarEventInput = {
    title,
    start: start as string | number | Date,
    end,
    allDay,
    location,
    description,
    videoUrl,
  }
  const organizer = people.find((a) => a.organizer)

  const statusLabel = cancelled ? (
    <span className="chatcn-text-12 text-chatcn-red flex shrink-0 items-center gap-1">
      <BanIcon aria-hidden="true" className="size-3.5" />
      Cancelled
    </span>
  ) : status === "tentative" ? (
    <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">Tentative</span>
  ) : null

  const overlapNote =
    overlaps.length > 0 && !cancelled ? (
      <p
        className={cn(
          "chatcn-text-13 bg-chatcn-amber-bg text-chatcn-amber rounded-chatcn-md flex items-start gap-2 px-2.5 py-2",
        )}
      >
        <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span className="min-w-0 text-pretty">
          {labels.overlapsWith} <span className="font-medium">{overlaps[0]?.title}</span>
          {overlaps[0]?.time ? <span className="tabular-nums">, {overlaps[0].time}</span> : null}
          {overlaps.length > 1 ? ` and ${overlaps.length - 1} more` : null}
        </span>
      </p>
    ) : null

  const timeLine = (
    <span className="tabular-nums">
      {times.date}
      <span aria-hidden="true"> · </span>
      <span className="sr-only">, </span>
      {times.time}
      {times.duration ? (
        // A duration never splits across lines ("45" on one line, "min" on the next).
        <span className="text-chatcn-fg-subtle whitespace-nowrap"> ({times.duration})</span>
      ) : null}
      {times.zone ? <span className="text-chatcn-fg-subtle"> {times.zone}</span> : null}
    </span>
  )

  if (compact) {
    return (
      <div
        data-slot="event-card"
        data-event-state={cancelled ? "cancelled" : "ready"}
        data-layout="compact"
        className={cn(surface, "flex-row items-center gap-3 p-3", className)}
        {...props}
      >
        <DateTile month={times.tileMonth} day={times.tileDay} compact />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn("min-w-0 truncate font-medium", cancelled && "text-chatcn-fg-muted")}
            >
              {title}
            </span>
            {overlaps.length > 0 && !cancelled ? (
              <span className="text-chatcn-amber flex shrink-0 items-center gap-1">
                <TriangleAlertIcon aria-hidden="true" className="size-3.5" />
                <span className="chatcn-text-12">Overlap</span>
              </span>
            ) : null}
            {statusLabel}
          </span>
          <span className="chatcn-text-13 text-chatcn-fg-muted truncate">
            {timeLine}
            {location ? (
              <span className="text-chatcn-fg-subtle">
                <span aria-hidden="true"> · </span>
                {location}
              </span>
            ) : null}
          </span>
        </div>
        {rsvp && !cancelled ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle hidden shrink-0 items-center gap-1 sm:flex">
            {STATUS_ICON[rsvp]}
            {RSVP_WORDS[rsvp]}
          </span>
        ) : null}
        {videoUrl && !cancelled ? (
          <a
            href={videoUrl}
            target="_blank"
            rel="noreferrer"
            onClick={onJoin}
            className={cn(
              "chatcn-focus rounded-chatcn-sm chatcn-text-13 text-chatcn-fg bg-chatcn-fill hover:bg-chatcn-fill-hover inline-flex h-7 shrink-0 items-center gap-1.5 px-2.5 font-medium",
              "ease-chatcn-standard transition-[background-color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100 pointer-coarse:h-11",
            )}
          >
            <VideoIcon aria-hidden="true" className="size-3.5" />
            {labels.join}
          </a>
        ) : null}
        {addToCalendar && !cancelled ? (
          <AddToCalendar
            event={calendarEvent}
            onAddToCalendar={onAddToCalendar}
            label={labels.addToCalendar}
            iconOnly
          />
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-slot="event-card"
      data-event-state={cancelled ? "cancelled" : "ready"}
      data-layout="full"
      className={cn(surface, className)}
      {...props}
    >
      {/* When */}
      <div className="flex items-start gap-3 p-4 pb-3">
        <DateTile month={times.tileMonth} day={times.tileDay} />
        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
          <div className="flex items-start justify-between gap-3">
            <h3
              className={cn(
                "chatcn-text-15 font-medium tracking-tight text-balance",
                cancelled && "text-chatcn-fg-muted",
              )}
            >
              {title}
            </h3>
            {statusLabel}
          </div>
          <p className="chatcn-text-13 text-chatcn-fg-muted">{timeLine}</p>
          {times.secondary ? (
            <p className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">{times.secondary}</p>
          ) : null}
        </div>
      </div>

      {/* Where and who */}
      {location || videoUrl || people.length || calendar || description || overlapNote ? (
        // Cancelled steps the text down the gray ramp and fades only pictures, so every line
        // stays readable.
        <div
          data-cancelled={cancelled ? "" : undefined}
          className={cn(
            "group/where flex flex-col gap-1 px-4 pb-3",
            cancelled && "[&_img]:opacity-60",
          )}
        >
          {videoUrl ? (
            <Row icon={<VideoIcon />}>
              <span className="min-w-0 truncate">
                {videoLabel}
                <span className="text-chatcn-fg-subtle">
                  <span aria-hidden="true"> · </span>
                  {videoUrl.replace(/^https?:\/\//, "")}
                </span>
              </span>
              <a
                href={videoUrl}
                target="_blank"
                rel="noreferrer"
                onClick={onJoin}
                tabIndex={cancelled ? -1 : undefined}
                aria-disabled={cancelled || undefined}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm chatcn-text-12 text-chatcn-fg bg-chatcn-fill hover:bg-chatcn-fill-hover ms-auto inline-flex h-6 shrink-0 items-center px-2 font-medium",
                  "ease-chatcn-standard transition-[background-color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100 pointer-coarse:h-11",
                  cancelled && "pointer-events-none",
                )}
              >
                {labels.join}
              </a>
            </Row>
          ) : null}
          {location ? (
            <Row icon={<MapPinIcon />}>
              {locationHref ? (
                <a
                  href={locationHref}
                  target="_blank"
                  rel="noreferrer"
                  className="chatcn-focus hover:text-chatcn-fg rounded-chatcn-xs line-clamp-2 text-pretty underline-offset-2 hover:underline"
                >
                  {location}
                </a>
              ) : (
                <span className="line-clamp-2 text-pretty">{location}</span>
              )}
            </Row>
          ) : null}
          {people.length ? (
            <Row icon={<UsersIcon />}>
              <Attendees attendees={people} max={maxAvatars} guests={labels.guests} />
            </Row>
          ) : null}
          {calendar ? (
            <Row icon={<span className="bg-chatcn-accent size-2 rounded-[2px]" />}>
              <span className="truncate">
                {calendar}
                {organizer ? (
                  <span className="text-chatcn-fg-subtle"> · Invited by {organizer.name}</span>
                ) : null}
              </span>
            </Row>
          ) : null}
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle ms-15 line-clamp-3 pt-1 text-pretty">
              {description}
            </p>
          ) : null}
          {overlapNote ? <div className="ms-15 pt-2">{overlapNote}</div> : null}
        </div>
      ) : null}

      {/* Reply */}
      {cancelled ? (
        <p className="border-chatcn-border chatcn-text-13 text-chatcn-fg-subtle border-t px-4 py-3">
          {organizer ? `${organizer.name} cancelled this event.` : "This event was cancelled."}{" "}
          Nothing is needed from you.
        </p>
      ) : onRsvpChange || rsvpProp !== undefined || defaultRsvp || addToCalendar ? (
        <div className="border-chatcn-border @container flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3">
          {onRsvpChange || rsvpProp !== undefined || defaultRsvp ? (
            // Narrow (a phone): the reply control fills the row and keeps the calendar button
            // beside it; the "Going?" prompt and the glyphs return once there is room.
            <div className="flex min-w-0 flex-1 items-center gap-3 @[26rem]:flex-none">
              <span className="chatcn-text-13 text-chatcn-fg-subtle hidden @[26rem]:inline">
                {labels.going}
              </span>
              <ToggleGroup
                value={rsvp ? [rsvp] : []}
                onValueChange={(next) => {
                  const picked = next[0] as EventRsvp | undefined
                  if (picked) void reply(picked)
                }}
                aria-label="Your reply"
                className="bg-chatcn-fill rounded-chatcn-md flex h-8 flex-1 items-center gap-0.5 p-0.5 @[26rem]:flex-none pointer-coarse:h-11"
              >
                {RSVP.map((option) => {
                  const Icon = option.icon
                  return (
                    <Toggle
                      key={option.value}
                      value={option.value}
                      disabled={pending !== null && pending !== option.value}
                      className={cn(
                        "group/rsvp chatcn-focus rounded-chatcn-sm chatcn-text-13 inline-flex h-full flex-1 items-center justify-center gap-1.5 px-2.5 font-medium @[26rem]:flex-none",
                        "text-chatcn-fg-subtle ease-chatcn-standard transition-[color,background-color,box-shadow] duration-150",
                        "hover:text-chatcn-fg data-[pressed]:bg-chatcn-card data-[pressed]:text-chatcn-fg data-[pressed]:shadow-chatcn-xs",
                        "disabled:opacity-50",
                      )}
                    >
                      {pending === option.value ? (
                        <Spinner className="size-3.5" />
                      ) : (
                        <Icon
                          aria-hidden="true"
                          className={cn(
                            "hidden size-3.5 @[26rem]:block",
                            rsvp === option.value && option.tint,
                          )}
                        />
                      )}
                      {labels[option.label]}
                    </Toggle>
                  )
                })}
              </ToggleGroup>
            </div>
          ) : null}
          {addToCalendar ? (
            <div className="ms-auto">
              <AddToCalendar
                event={calendarEvent}
                onAddToCalendar={onAddToCalendar}
                label={labels.addToCalendar}
              />
            </div>
          ) : null}
          <span role="status" className="sr-only">
            {pending ? "Sending your reply" : rsvp ? `Replied ${RSVP_WORDS[rsvp]}` : ""}
          </span>
          {rsvpError ? (
            <p
              role="alert"
              className="chatcn-text-13 text-chatcn-red flex w-full items-start gap-1.5"
            >
              <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              {rsvpError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export type {
  EventAttendee,
  EventCardLabels,
  EventCardProps,
  EventCardStatus,
  EventConflict,
  EventRsvp,
}
export { EventCard }
