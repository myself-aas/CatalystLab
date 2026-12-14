"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  BanIcon,
  CheckIcon,
  CircleAlertIcon,
  ClockIcon,
  InfoIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ConfirmationStatus = "pending" | "confirming" | "confirmed" | "cancelled" | "error" | "expired"

interface ConfirmationDetail {
  label: string
  value: string
  /** A quieter second line under the value. */
  detail?: string
}

interface ConfirmationLineItem {
  label: string
  amount: number
  detail?: string
}

interface ConfirmationCardProps extends Omit<React.ComponentProps<"div">, "title"> {
  title?: React.ReactNode
  description?: React.ReactNode
  /** Who asked: "Requested by the travel agent". Keeps agent-initiated actions attributable. */
  source?: React.ReactNode
  details?: ConfirmationDetail[]
  lineItems?: ConfirmationLineItem[]
  total?: { label?: string; amount: number }
  currency?: string
  locale?: string
  /** Terms, refund policy or a warning, shown above the actions. */
  note?: React.ReactNode
  /** Specific verb: "Book flight", "Place order", "Send invoice". */
  confirmLabel?: string
  cancelLabel?: string
  /** Called on the user's explicit confirm. Resolve with a reference to show on the receipt. */
  onConfirm?: () => unknown | Promise<{ reference?: string } | undefined>
  onCancel?: () => void
  /** Controlled status. Uncontrolled cards manage their own. */
  status?: ConfirmationStatus
  /** Booking or order reference shown once confirmed. */
  reference?: string
  /** Epoch ms when the quote expires. Shows a countdown and blocks confirming after it. */
  expiresAt?: number
  error?: React.ReactNode
  /** The summary is still streaming. Confirm stays blocked until it is complete. */
  streaming?: boolean
  /**
   * Confirm arms this many ms after it becomes available (mounted and done streaming), so a card
   * that streams in under the pointer cannot be confirmed by a click meant for something else.
   * Until then the button reports itself disabled. Default 600.
   */
  armDelayMs?: number
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function useCountdown(expiresAt: number | undefined, active: boolean) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  // Until then there is no countdown to show, rather than one that reads as expired.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!active || expiresAt === undefined) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [expiresAt, active])
  if (expiresAt === undefined || now === null) return undefined
  return Math.max(0, expiresAt - now)
}

function formatRemaining(ms: number) {
  const total = Math.ceil(ms / 1000)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, "0")}`
}

/* -------------------------------------------------------------------------------------------------
 * ConfirmationCard
 * -----------------------------------------------------------------------------------------------*/

/**
 * The safe pattern for actions an agent wants to take on the user's behalf: everything that will
 * happen, in plain rows, and one explicit confirm. Nothing runs until the user presses it, confirm
 * is blocked while the summary streams or after the quote expires, and the card becomes the
 * receipt afterwards.
 */
function ConfirmationCard({
  title = "Confirm this action",
  description,
  source,
  details,
  lineItems,
  total,
  currency = "USD",
  locale = "en-US",
  note,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  status: statusProp,
  reference: referenceProp,
  expiresAt,
  error: errorProp,
  streaming = false,
  armDelayMs = 600,
  className,
  ...props
}: ConfirmationCardProps) {
  const [statusState, setStatusState] = React.useState<ConfirmationStatus>("pending")
  const [reference, setReference] = React.useState<string>()
  const [error, setError] = React.useState<React.ReactNode>(null)
  const [armed, setArmed] = React.useState(armDelayMs <= 0)
  React.useEffect(() => {
    if (streaming) {
      setArmed(armDelayMs <= 0)
      return
    }
    if (armDelayMs <= 0) return setArmed(true)
    const id = window.setTimeout(() => setArmed(true), armDelayMs)
    return () => window.clearTimeout(id)
  }, [streaming, armDelayMs])

  const remaining = useCountdown(expiresAt, (statusProp ?? statusState) === "pending")
  const expired = remaining !== undefined && remaining <= 0
  let status = statusProp ?? statusState
  if (status === "pending" && expired) status = "expired"
  const ref = referenceProp ?? reference
  const shownError = errorProp ?? error

  const money = React.useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale, currency],
  )

  const rows = (details ?? []).filter((d) => d?.label && typeof d.value === "string")
  const items = (lineItems ?? []).filter((it) => it?.label && typeof it.amount === "number")
  const done = status === "confirmed" || status === "cancelled"
  const busy = status === "confirming"
  const blocked = streaming || status === "expired" || busy || done

  const confirm = async () => {
    if (blocked || !armed) return
    setError(null)
    setStatusState("confirming")
    try {
      const result = (await onConfirm?.()) as { reference?: unknown } | undefined
      if (result && typeof result === "object" && typeof result.reference === "string")
        setReference(result.reference)
      setStatusState("confirmed")
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Nothing was charged. Try again.",
      )
      setStatusState("error")
    }
  }

  const headIcon =
    status === "confirmed" ? (
      <CheckIcon />
    ) : status === "cancelled" ? (
      <BanIcon />
    ) : status === "error" ? (
      <CircleAlertIcon />
    ) : status === "expired" ? (
      <ClockIcon />
    ) : null

  const statusText =
    status === "confirmed"
      ? "Confirmed"
      : status === "cancelled"
        ? "Cancelled"
        : status === "expired"
          ? "Quote expired"
          : status === "error"
            ? "Failed"
            : streaming
              ? "Preparing"
              : remaining !== undefined
                ? `Held for ${formatRemaining(remaining)}`
                : "Needs your confirmation"

  return (
    <div
      data-slot="confirmation-card"
      data-confirmation-state={status}
      aria-busy={streaming || busy || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col",
        className,
      )}
      {...props}
    >
      {/* Header */}
      <div className="flex items-start gap-3 px-4 pt-4">
        {headIcon ? (
          <span
            key={status}
            className={cn(
              "mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-4",
              "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
              status === "error"
                ? "text-chatcn-red"
                : status === "confirmed"
                  ? "text-chatcn-green"
                  : "text-chatcn-fg-subtle",
            )}
          >
            {headIcon}
          </span>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3
            className={cn(
              "font-medium text-balance",
              status === "cancelled" && "text-chatcn-fg-muted",
            )}
          >
            {title}
          </h3>
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{description}</p>
          ) : null}
          {source ? <p className="chatcn-text-12 text-chatcn-fg-subtle">{source}</p> : null}
        </div>
        <span
          role="status"
          className={cn(
            // 2 px down puts the 12 px label on the 14 px title's baseline.
            "chatcn-text-12 mt-0.5 shrink-0 tabular-nums",
            status === "error" ? "text-chatcn-red" : "text-chatcn-fg-subtle",
          )}
        >
          {statusText}
        </span>
      </div>

      {status === "cancelled" ? (
        <p className="chatcn-text-13 text-chatcn-fg-subtle px-4 ps-11 pt-1 pb-4">
          Nothing was booked or charged. The agent was told you declined.
        </p>
      ) : (
        <>
          {/* Summary */}
          <div
            className={cn(
              "flex flex-col gap-3 px-4 pt-3 pb-4",
              // Expired: values step down the gray ramp instead of fading, so they stay readable.
              status === "expired" && "[&_.text-chatcn-fg]:text-chatcn-fg-muted",
            )}
          >
            {rows.length > 0 || streaming ? (
              <dl className="flex flex-col">
                {rows.map((d) => (
                  <div
                    key={d.label}
                    className="border-chatcn-border flex items-baseline justify-between gap-4 border-b py-2 first:pt-0"
                  >
                    <dt className="chatcn-text-13 text-chatcn-fg-subtle shrink-0">{d.label}</dt>
                    <dd className="flex min-w-0 flex-col items-end text-end">
                      <span className="chatcn-text-13 text-chatcn-fg">{d.value}</span>
                      {d.detail ? (
                        <span className="chatcn-text-12 text-chatcn-fg-subtle">{d.detail}</span>
                      ) : null}
                    </dd>
                  </div>
                ))}
                {streaming
                  ? [0, 1].map((i) => (
                      <div
                        key={`s${i}`}
                        aria-hidden="true"
                        className="border-chatcn-border flex items-center justify-between border-b py-2.5 first:pt-0.5"
                      >
                        <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-20" />
                        <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-32" />
                      </div>
                    ))
                  : null}
              </dl>
            ) : null}

            {items.length > 0 || total ? (
              <div className="flex flex-col gap-1.5">
                {items.map((it) => (
                  <div
                    key={it.label}
                    className="chatcn-text-13 flex items-baseline justify-between gap-4"
                  >
                    <span className="text-chatcn-fg-subtle min-w-0">
                      {it.label}
                      {it.detail ? (
                        <span className="text-chatcn-fg-faint"> · {it.detail}</span>
                      ) : null}
                    </span>
                    <span className="text-chatcn-fg shrink-0 tabular-nums">
                      {money.format(it.amount)}
                    </span>
                  </div>
                ))}
                {total ? (
                  <div
                    className={cn(
                      "flex items-baseline justify-between gap-4",
                      items.length > 0 && "border-chatcn-border mt-1 border-t pt-2.5",
                    )}
                  >
                    <span className="text-chatcn-fg font-medium">{total.label ?? "Total"}</span>
                    <span className="chatcn-text-16 text-chatcn-fg font-semibold tabular-nums">
                      {money.format(total.amount)}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {note && status !== "confirmed" ? (
              <p className="chatcn-text-12 text-chatcn-fg-subtle flex items-start gap-1.5 text-pretty">
                <InfoIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                <span>{note}</span>
              </p>
            ) : null}

            {shownError ? (
              <p role="alert" className="chatcn-text-13 text-chatcn-red flex items-start gap-1.5">
                <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{shownError}</span>
              </p>
            ) : null}

            {status === "expired" ? (
              <p className="chatcn-text-13 text-chatcn-fg-muted">
                This quote expired. Ask the agent for a new price before confirming.
              </p>
            ) : null}
          </div>

          {/* Footer */}
          {status === "confirmed" ? (
            ref ? (
              <div className="border-chatcn-border flex items-center gap-2 border-t px-4 py-3">
                <span className="chatcn-text-13 text-chatcn-fg-subtle">Reference</span>
                <span className="chatcn-text-13 text-chatcn-fg font-mono">{ref}</span>
                <CopyButton size="icon-xs" value={ref} label="Copy reference" className="ms-auto" />
              </div>
            ) : null
          ) : (
            <div className="border-chatcn-border flex items-center justify-end gap-2 border-t px-4 py-3">
              {onCancel ? (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setStatusState("cancelled")
                    onCancel()
                  }}
                  className="pointer-coarse:h-11"
                >
                  {cancelLabel}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="solid"
                disabled={blocked}
                // Not armed yet: looks ready, but says so and ignores the click.
                aria-disabled={!armed || undefined}
                onClick={confirm}
                className="relative pointer-coarse:h-11"
              >
                <span className={cn("inline-flex items-center gap-1.5", busy && "invisible")}>
                  {status === "error" ? <RotateCcwIcon /> : null}
                  {status === "error" ? "Try again" : confirmLabel}
                </span>
                {busy ? (
                  <span className="absolute inset-0 grid place-items-center">
                    <Spinner label="Confirming" />
                  </span>
                ) : null}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export type { ConfirmationCardProps, ConfirmationDetail, ConfirmationLineItem, ConfirmationStatus }
export { ConfirmationCard }
