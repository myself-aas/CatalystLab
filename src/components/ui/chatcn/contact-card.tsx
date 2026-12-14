"use client"

import * as React from "react"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import {
  ChevronDownIcon,
  CircleAlertIcon,
  ClockIcon,
  ExternalLinkIcon,
  GlobeIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
  RotateCcwIcon,
  StarIcon,
  UserXIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface ContactLink {
  /** "Website", "GitHub", "LinkedIn". Text only: the kit draws no brand marks here. */
  label: string
  href: string
}

interface ContactHours {
  /** 0 is Sunday. Days without an entry are closed. */
  day: number
  /** "08:00", 24 hour, in the contact's time zone. */
  open: string
  /** "18:00". A close earlier than open runs past midnight. */
  close: string
}

interface ContactCardProps extends Omit<React.ComponentProps<"div">, "children"> {
  kind?: "person" | "business"
  name?: string
  avatar?: string
  /** A person's job: "Staff engineer". */
  jobTitle?: string
  /** A business's category: "Bakery". */
  category?: string
  company?: string
  pronouns?: string
  email?: string
  phone?: string
  links?: ContactLink[]
  /** IANA zone. Shows their local time and how far it is from yours. */
  timeZone?: string
  address?: string
  /** Opens maps for the address. */
  addressHref?: string
  /** Business opening hours. Drives the open now line. */
  hours?: ContactHours[]
  /** Out of 5, for businesses. */
  rating?: number
  reviewCount?: number
  /** Fix the clock, for tests and screenshots. Defaults to now, refreshed every minute. */
  now?: Date | number
  locale?: string
  onEmail?: () => void
  onCall?: () => void
  layout?: "full" | "compact"
  loading?: boolean
  error?: React.ReactNode
  onRetry?: () => void
  empty?: React.ReactNode
  /** Translate or reword any text the card shows or announces. */
  labels?: Partial<ContactCardLabels>
}

/* -------------------------------------------------------------------------------------------------
 * Time
 * -----------------------------------------------------------------------------------------------*/

function useNow(fixed?: Date | number) {
  const [now, setNow] = React.useState(() => (fixed !== undefined ? new Date(fixed) : null))
  React.useEffect(() => {
    if (fixed !== undefined) {
      setNow(new Date(fixed))
      return
    }
    setNow(new Date())
    let interval: number | undefined
    // Tick on the minute so the clock never shows a stale minute.
    const first = window.setTimeout(
      () => {
        setNow(new Date())
        interval = window.setInterval(() => setNow(new Date()), 60_000)
      },
      60_000 - (Date.now() % 60_000),
    )
    return () => {
      window.clearTimeout(first)
      if (interval) window.clearInterval(interval)
    }
  }, [fixed])
  return now
}

/** Weekday (0 Sunday) and minutes since midnight in a zone. */
function zoned(date: Date, timeZone?: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"))
  return { day, minutes: Number(get("hour")) * 60 + Number(get("minute")) }
}

/** Offset of a zone from UTC in minutes at a given instant. */
function offset(date: Date, timeZone?: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"))
  return Math.round((asUtc - Math.floor(date.getTime() / 60_000) * 60_000) / 60_000)
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** Every word the card shows or announces. Pass any of them through `labels` to translate. */
interface ContactCardLabels {
  /** Sunday first, as `Date.getDay()` counts. */
  dayNames: readonly [string, string, string, string, string, string, string]
  openNow: string
  closesSoon: string
  until: (time: string) => string
  closed: string
  opens: (day: string | undefined, time: string) => string
  hours: string
  openingHours: string
  slot: (open: string, close: string) => string
  localTime: string
  sameTime: string
  /** "4 h 30 min" ahead or behind. */
  offset: (hours: number, minutes: number, ahead: boolean) => string
  email: string
  call: string
  emailPerson: (name: string) => string
  callPerson: (name: string) => string
  phone: string
  address: string
  links: string
  copyField: (field: string) => string
  copyEmail: string
  copyPhone: string
  copy: string
  copyContact: string
  unavailable: string
  retry: string
  noContact: string
  noMatch: string
}

const DEFAULT_LABELS: ContactCardLabels = {
  dayNames: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  openNow: "Open now",
  closesSoon: "Closes soon",
  until: (time) => `until ${time}`,
  closed: "Closed",
  opens: (day, time) => `opens ${day ? `${day} ` : ""}${time}`,
  hours: "Hours",
  openingHours: "Opening hours",
  slot: (open, close) => `${open} to ${close}`,
  localTime: "local time",
  sameTime: "same time as you",
  offset: (h, m, ahead) => `${m ? `${h} h ${m} min` : `${h} h`} ${ahead ? "ahead" : "behind"}`,
  email: "Email",
  call: "Call",
  emailPerson: (name) => `Email ${name}`,
  callPerson: (name) => `Call ${name}`,
  phone: "Phone",
  address: "Address",
  links: "Links",
  copyField: (field) => `Copy ${field.toLowerCase()}`,
  copyEmail: "Copy email",
  copyPhone: "Copy phone number",
  copy: "Copy",
  copyContact: "Copy contact",
  unavailable: "Contact unavailable",
  retry: "Try again",
  noContact: "No contact found",
  noMatch: "Nobody matched that name. Try a last name or an email address.",
}

type OpenState =
  | { open: true; closesAt: string; soon: boolean }
  | { open: false; opensAt?: string; opensDay?: number }

/** Works out open or closed, including hours that run past midnight. */
function openState(hours: ContactHours[], date: Date, timeZone?: string): OpenState {
  const { day, minutes } = zoned(date, timeZone)
  for (const h of hours) {
    const o = toMinutes(h.open)
    const c = toMinutes(h.close)
    const overnight = c <= o
    const today = h.day === day && minutes >= o && (overnight || minutes < c)
    const spill = overnight && (h.day + 1) % 7 === day && minutes < c
    if (today || spill) {
      const left = today && !overnight ? c - minutes : spill ? c - minutes : c + 1440 - minutes
      return { open: true, closesAt: h.close, soon: left <= 60 }
    }
  }
  for (let i = 0; i < 7; i++) {
    const d = (day + i) % 7
    const next = hours
      .filter((h) => h.day === d && (i > 0 || toMinutes(h.open) > minutes))
      .sort((a, b) => toMinutes(a.open) - toMinutes(b.open))[0]
    if (next) return { open: false, opensAt: next.open, opensDay: i === 0 ? undefined : d }
  }
  return { open: false }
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

function Avatar({
  name,
  src,
  business,
  size,
}: {
  name: string
  src?: string
  business?: boolean
  size: "md" | "lg"
}) {
  const [failed, setFailed] = React.useState(false)
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-chatcn-gray-200 text-chatcn-fg-muted relative grid shrink-0 place-items-center overflow-hidden font-medium",
        business ? "rounded-chatcn-md" : "rounded-full",
        size === "lg" ? "chatcn-text-16 size-12" : "chatcn-text-13 size-9",
      )}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        initials(name)
      )}
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]" />
    </span>
  )
}

/** A detail row with a copy button that appears on hover or focus, and always on touch. */
function Field({
  icon,
  label,
  copy,
  copyLabel,
  children,
}: {
  icon: React.ReactNode
  label: string
  copy?: string
  copyLabel?: string
  children: React.ReactNode
}) {
  return (
    <div className="group/field flex min-h-8 items-center gap-3">
      <span aria-hidden="true" className="text-chatcn-fg-subtle shrink-0 [&_svg]:size-4">
        {icon}
      </span>
      <span className="sr-only">{label}: </span>
      <div className="chatcn-text-13 text-chatcn-fg-muted flex min-w-0 flex-1 items-center">
        {children}
      </div>
      {copy ? (
        <CopyButton
          size="icon-xs"
          value={copy}
          label={copyLabel ?? label}
          className={cn(
            "-me-1 opacity-0 group-focus-within/field:opacity-100 group-hover/field:opacity-100 focus-visible:opacity-100",
            "pointer-coarse:size-11 pointer-coarse:opacity-100",
          )}
        />
      ) : null}
    </div>
  )
}

const linkClass =
  "chatcn-focus rounded-chatcn-xs min-w-0 truncate underline-offset-2 hover:text-chatcn-fg hover:underline"

/* -------------------------------------------------------------------------------------------------
 * ContactCard
 * -----------------------------------------------------------------------------------------------*/

const surface =
  "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col"

/**
 * A person or a business the agent found. People show their local time and how far it is from
 * yours, so you know whether to call. Businesses show whether they are open right now, worked out
 * from their hours in their own zone, with the week one click away. Every value copies.
 */
function ContactCard({
  kind = "person",
  name,
  avatar,
  jobTitle,
  category,
  company,
  pronouns,
  email,
  phone,
  links,
  timeZone,
  address,
  addressHref,
  hours,
  rating,
  reviewCount,
  now: nowProp,
  locale = "en-US",
  onEmail,
  onCall,
  layout = "full",
  loading = false,
  error,
  onRetry,
  empty,
  labels: labelsProp,
  className,
  ...props
}: ContactCardProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const now = useNow(nowProp)
  const [showWeek, setShowWeek] = React.useState(false)
  const weekId = React.useId()
  const business = kind === "business"
  const compact = layout === "compact"

  const clock = React.useMemo(() => {
    if (!now || !timeZone) return null
    try {
      const time = new Intl.DateTimeFormat(locale, {
        timeZone,
        hour: "numeric",
        minute: "2-digit",
      }).format(now)
      const diff = offset(now, timeZone) - offset(now)
      const relation =
        diff === 0
          ? labels.sameTime
          : labels.offset(Math.floor(Math.abs(diff) / 60), Math.abs(diff) % 60, diff > 0)
      return { time, relation }
    } catch {
      return null
    }
  }, [now, timeZone, locale])

  const open = React.useMemo(
    () => (now && hours?.length ? openState(hours, now, timeZone) : null),
    [now, hours, timeZone],
  )
  const today = now ? zoned(now, timeZone).day : -1

  if (error) {
    return (
      <div
        data-slot="contact-card"
        data-contact-state="error"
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
    return (
      <div
        data-slot="contact-card"
        data-contact-state="loading"
        aria-busy="true"
        className={cn(surface, compact ? "p-3" : "", className)}
        {...props}
      >
        <span className="sr-only">Loading contact</span>
        <div aria-hidden="true" className={cn("flex items-center gap-3", !compact && "p-4")}>
          <span
            className={cn("bg-chatcn-fill shrink-0 rounded-full", compact ? "size-9" : "size-12")}
          />
          <span className="flex flex-1 flex-col gap-2">
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-2/5" />
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-3/5" />
          </span>
        </div>
        {compact ? null : (
          <div aria-hidden="true" className="flex flex-col gap-4 px-4 pb-4">
            {["w-1/2", "w-2/5", "w-1/3"].map((w) => (
              <span key={w} className="flex items-center gap-3">
                <span className="bg-chatcn-fill size-4 rounded-full" />
                <span className={cn("bg-chatcn-fill rounded-chatcn-xs h-3", w)} />
              </span>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (!name) {
    return (
      <div
        data-slot="contact-card"
        data-contact-state="empty"
        className={cn(surface, "flex-row items-start gap-3 p-4", className)}
        {...props}
      >
        <UserXIcon aria-hidden="true" className="text-chatcn-fg-subtle mt-0.5 size-4 shrink-0" />
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{labels.noContact}</span>
          <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
            {empty ?? labels.noMatch}
          </span>
        </div>
      </div>
    )
  }

  const subtitle = [business ? category : jobTitle, company].filter(Boolean).join(" · ")

  const openLine = open ? (
    open.open ? (
      <span
        className={cn(
          "inline-flex items-center gap-1.5",
          open.soon ? "text-chatcn-amber" : "text-chatcn-green",
        )}
      >
        <span aria-hidden="true" className="size-1.5 rounded-[2px] bg-current" />
        <span className="font-medium">{open.soon ? labels.closesSoon : labels.openNow}</span>
        <span className="text-chatcn-fg-subtle">· {labels.until(open.closesAt)}</span>
      </span>
    ) : (
      <span className="text-chatcn-fg-muted inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="bg-chatcn-fg-subtle size-1.5 rounded-[2px]" />
        <span className="font-medium">{labels.closed}</span>
        {open.opensAt ? (
          <span className="text-chatcn-fg-subtle">
            ·{" "}
            {labels.opens(
              open.opensDay !== undefined ? labels.dayNames[open.opensDay] : undefined,
              open.opensAt,
            )}
          </span>
        ) : null}
      </span>
    )
  ) : null

  const actions = (
    <>
      {email ? (
        <a
          href={`mailto:${email}`}
          onClick={onEmail}
          aria-label={compact ? labels.emailPerson(name) : undefined}
          className={cn(
            buttonVariants({
              variant: compact ? "ghost" : "outline",
              size: compact ? "icon-sm" : "sm",
            }),
            "pointer-coarse:h-11",
            compact && "pointer-coarse:w-11",
          )}
        >
          <MailIcon />
          {compact ? null : labels.email}
        </a>
      ) : null}
      {phone ? (
        <a
          href={`tel:${phone.replace(/[^\d+]/g, "")}`}
          onClick={onCall}
          aria-label={compact ? labels.callPerson(name) : undefined}
          className={cn(
            buttonVariants({
              variant: compact ? "ghost" : "outline",
              size: compact ? "icon-sm" : "sm",
            }),
            "pointer-coarse:h-11",
            compact && "pointer-coarse:w-11",
          )}
        >
          <PhoneIcon />
          {compact ? null : labels.call}
        </a>
      ) : null}
    </>
  )

  if (compact) {
    return (
      <div
        data-slot="contact-card"
        data-contact-state="ready"
        data-layout="compact"
        className={cn(surface, "flex-row items-center gap-3 p-3", className)}
        {...props}
      >
        <Avatar name={name} src={avatar} business={business} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{name}</span>
          <span className="chatcn-text-13 text-chatcn-fg-subtle truncate">
            {business && openLine ? openLine : subtitle}
            {!business && clock ? <span className="tabular-nums"> · {clock.time}</span> : null}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {actions}
          {email || phone ? (
            <CopyButton
              size="icon-sm"
              value={email ?? phone ?? ""}
              label={email ? labels.copyEmail : labels.copyPhone}
              className="pointer-coarse:size-11"
            />
          ) : null}
        </div>
      </div>
    )
  }

  const week = hours?.length
    ? [1, 2, 3, 4, 5, 6, 0].map((d) => ({
        day: d,
        slots: hours
          .filter((h) => h.day === d)
          .sort((a, b) => toMinutes(a.open) - toMinutes(b.open)),
      }))
    : []

  return (
    <div
      data-slot="contact-card"
      data-contact-state="ready"
      data-layout="full"
      data-kind={kind}
      className={cn(surface, className)}
      {...props}
    >
      {/* Who */}
      <div className="flex items-center gap-3 p-4">
        <Avatar name={name} src={avatar} business={business} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="chatcn-text-15 flex min-w-0 items-baseline gap-1.5 font-medium tracking-tight">
            <span className="line-clamp-2 text-pretty">{name}</span>
            {pronouns ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 font-normal">
                {pronouns}
              </span>
            ) : null}
          </h3>
          {subtitle ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted truncate">{subtitle}</p>
          ) : null}
          {business && rating !== undefined ? (
            <p className="chatcn-text-12 text-chatcn-fg-subtle flex items-center gap-1 tabular-nums">
              <StarIcon
                aria-hidden="true"
                className="text-chatcn-fg size-3 fill-current [stroke-width:0]"
              />
              <span className="sr-only">Rated</span>
              <span className="text-chatcn-fg-muted">{rating.toFixed(1)}</span>
              {reviewCount !== undefined ? (
                <span>
                  ({new Intl.NumberFormat(locale).format(reviewCount)}
                  <span className="sr-only"> reviews</span>)
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>

      {/* Details */}
      <div className="flex flex-col px-4 pb-2">
        {business && openLine ? (
          <div className="flex flex-col">
            <div className="flex min-h-8 items-center gap-3">
              <ClockIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
              <span className="chatcn-text-13 min-w-0 flex-1 tabular-nums">{openLine}</span>
              {week.length ? (
                <button
                  type="button"
                  aria-expanded={showWeek}
                  aria-controls={weekId}
                  onClick={() => setShowWeek((v) => !v)}
                  className={cn(
                    "chatcn-focus rounded-chatcn-sm chatcn-text-12 text-chatcn-fg-subtle -me-1.5 inline-flex h-6 shrink-0 items-center gap-1 px-1.5",
                    "hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150 pointer-coarse:h-11",
                  )}
                >
                  {labels.hours}
                  <ChevronDownIcon
                    aria-hidden="true"
                    className={cn(
                      "ease-chatcn-out size-3.5 transition-transform duration-200 motion-reduce:transition-none",
                      showWeek && "rotate-180",
                    )}
                  />
                </button>
              ) : null}
            </div>
            {showWeek ? (
              <table
                id={weekId}
                className="chatcn-text-13 ms-7 mb-2 w-[calc(100%-1.75rem)] tabular-nums"
              >
                <caption className="sr-only">{labels.openingHours}</caption>
                <tbody>
                  {week.map((w) => (
                    <tr
                      key={w.day}
                      aria-current={w.day === today ? "date" : undefined}
                      className={
                        w.day === today ? "text-chatcn-fg font-medium" : "text-chatcn-fg-muted"
                      }
                    >
                      <th scope="row" className="py-0.5 text-start font-[inherit]">
                        {labels.dayNames[w.day]}
                      </th>
                      <td className="py-0.5 text-end">
                        {w.slots.length ? (
                          w.slots.map((s) => labels.slot(s.open, s.close)).join(", ")
                        ) : (
                          <span className="text-chatcn-fg-subtle">{labels.closed}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        ) : null}
        {!business && clock ? (
          <Field icon={<ClockIcon />} label={labels.localTime}>
            <span className="tabular-nums">
              <span className="text-chatcn-fg">{clock.time}</span> {labels.localTime}
              <span className="text-chatcn-fg-subtle"> · {clock.relation}</span>
            </span>
          </Field>
        ) : null}
        {email ? (
          <Field
            icon={<MailIcon />}
            label={labels.email}
            copy={email}
            copyLabel={labels.copyField(labels.email)}
          >
            {/* Long addresses give way in the middle: the start of the name and the whole domain stay. */}
            <a
              href={`mailto:${email}`}
              onClick={onEmail}
              title={email}
              className={cn(linkClass, "inline-flex max-w-full min-w-0 align-top")}
            >
              {email.includes("@") ? (
                <>
                  <span className="min-w-0 truncate">{email.slice(0, email.lastIndexOf("@"))}</span>
                  <span className="shrink-0">{email.slice(email.lastIndexOf("@"))}</span>
                </>
              ) : (
                <span className="min-w-0 truncate">{email}</span>
              )}
            </a>
          </Field>
        ) : null}
        {phone ? (
          <Field
            icon={<PhoneIcon />}
            label={labels.phone}
            copy={phone}
            copyLabel={labels.copyField(labels.phone)}
          >
            <a
              href={`tel:${phone.replace(/[^\d+]/g, "")}`}
              onClick={onCall}
              dir="ltr"
              className={cn(linkClass, "tabular-nums")}
            >
              {phone}
            </a>
          </Field>
        ) : null}
        {address ? (
          <Field
            icon={<MapPinIcon />}
            label={labels.address}
            copy={address}
            copyLabel={labels.copyField(labels.address)}
          >
            {addressHref ? (
              <a
                href={addressHref}
                target="_blank"
                rel="noreferrer"
                className={cn(linkClass, "whitespace-normal")}
              >
                {address}
              </a>
            ) : (
              <span className="text-pretty">{address}</span>
            )}
          </Field>
        ) : null}
        {links?.length ? (
          <Field icon={<GlobeIcon />} label={labels.links}>
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              {links.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(linkClass, "inline-flex items-center gap-1")}
                >
                  {l.label}
                  <ExternalLinkIcon
                    aria-hidden="true"
                    className="text-chatcn-fg-faint size-3 shrink-0"
                  />
                </a>
              ))}
            </span>
          </Field>
        ) : null}
      </div>

      {/* Actions */}
      {email || phone ? (
        <div className="border-chatcn-border flex items-center gap-2 border-t px-4 py-3">
          {actions}
          <CopyButton
            size="sm"
            variant="ghost"
            value={() => [name, subtitle, email, phone, address].filter(Boolean).join("\n")}
            label={labels.copyContact}
            className="ms-auto pointer-coarse:h-11"
          >
            {labels.copy}
          </CopyButton>
        </div>
      ) : null}
    </div>
  )
}

export type { ContactCardLabels, ContactCardProps, ContactHours, ContactLink }
export { ContactCard }
