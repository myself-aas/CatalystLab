"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CreditCardIcon,
  ImageOffIcon,
  LockIcon,
  MapPinIcon,
  RotateCcwIcon,
  ShoppingBagIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface OrderLineItem {
  id: string
  title: string
  /** "EU 42, Ember red". */
  detail?: string
  image?: string
  quantity: number
  /** Price of one unit in major units. */
  unitPrice: number
}

interface OrderPayment {
  /** Card brand as text: "Visa", "Mastercard", "Amex". */
  brand: string
  last4: string
  /** "08/28". */
  expiry?: string
}

interface OrderAddress {
  name: string
  lines: string[]
}

type OrderStatus = "review" | "processing" | "success" | "failed"

/** Every word the summary shows or announces. Pass any of them through `labels` to translate. */
interface OrderSummaryLabels {
  review: string
  placed: string
  failed: string
  withMerchant: (merchant: string) => string
  fromMerchant: (merchant: string) => string
  processing: string
  preparing: string
  itemCount: (count: number) => string
  showItems: (count: number) => string
  hideItems: string
  items: string
  quantity: (count: number) => string
  subtotal: string
  shipping: string
  free: string
  tax: string
  total: string
  payment: string
  expires: (expiry: string) => string
  shipTo: string
  change: string
  changeField: (field: string) => string
  order: string
  copyOrderNumber: string
  processingPayment: string
  holdToPay: (total: string) => string
  holdToRetry: (total: string) => string
  back: string
  confirmAndPay: (total: string) => string
  placeOrder: string
  retry: string
  keepOpen: string
  waitingForOrder: string
  holdHint: string
  chargeHint: (total: string) => string
  confirmHint: string
  cancelOrder: string
  confirmAnnouncement: (total: string) => string
  paymentError: string
}

const DEFAULT_LABELS: OrderSummaryLabels = {
  review: "Review your order",
  placed: "Order placed",
  failed: "Payment failed",
  withMerchant: (merchant) => `With ${merchant}`,
  fromMerchant: (merchant) => `From ${merchant}`,
  processing: "Processing",
  preparing: "Preparing",
  itemCount: (count) => `${count} ${count === 1 ? "item" : "items"}`,
  showItems: (count) => `Show ${count} ${count === 1 ? "item" : "items"}`,
  hideItems: "Hide items",
  items: "Items",
  quantity: (count) => `Qty ${count}`,
  subtotal: "Subtotal",
  shipping: "Shipping",
  free: "Free",
  tax: "Tax",
  total: "Total",
  payment: "Payment",
  expires: (expiry) => `Expires ${expiry}`,
  shipTo: "Ship to",
  change: "Change",
  changeField: (field) => `Change ${field.toLowerCase()}`,
  order: "Order",
  copyOrderNumber: "Copy order number",
  processingPayment: "Processing payment",
  holdToPay: (total) => `Hold to pay ${total}`,
  holdToRetry: (total) => `Hold to try again, ${total}`,
  back: "Back",
  confirmAndPay: (total) => `Confirm and pay ${total}`,
  placeOrder: "Place order",
  retry: "Try again",
  keepOpen: "Keep this chat open while the payment goes through.",
  waitingForOrder: "Waiting for the full order before you can pay.",
  holdHint: "Nothing is charged until the bar fills.",
  chargeHint: (total) => `You will be charged ${total}.`,
  confirmHint: "You confirm the charge on the next step.",
  cancelOrder: "Cancel order",
  confirmAnnouncement: (total) => `Confirm to pay ${total}`,
  paymentError:
    "The payment did not go through and nothing was charged. Try again or use another card.",
}

interface OrderSummaryProps extends Omit<React.ComponentProps<"div">, "title" | "children"> {
  title?: React.ReactNode
  /** "Fieldhouse Running". Who the order is placed with. */
  merchant?: string
  items?: OrderLineItem[]
  /** Defaults to the sum of the line items. */
  subtotal?: number
  /** 0 shows "Free". */
  shipping?: number
  /** "Standard, arrives Thu, Oct 29". */
  shippingLabel?: string
  tax?: number
  discount?: { label: string; amount: number }
  /** Defaults to subtotal + shipping + tax - discount. */
  total?: number
  currency?: string
  locale?: string
  payment?: OrderPayment
  shippingAddress?: OrderAddress
  /** Show a Change link next to payment. */
  onChangePayment?: () => void
  onChangeAddress?: () => void
  /**
   * `hold`: press and hold the button for `holdMs`. `step`: press once to arm, then confirm.
   * Both make a purchase a deliberate act, never one stray click.
   */
  confirmMode?: "hold" | "step"
  holdMs?: number
  /** Resolve with the order number. Reject (with a message) to show the failed state. */
  onConfirm?: () => Promise<{ orderNumber?: string } | undefined> | unknown
  onCancel?: () => void
  /** Controlled status. */
  status?: OrderStatus
  orderNumber?: string
  /** "Receipt sent to rosa@hey.com". Shown after success. */
  receiptNote?: React.ReactNode
  error?: React.ReactNode
  /** Line items collapse behind a count. */
  layout?: "full" | "compact"
  loading?: boolean
  /** The order is still being assembled. Confirm stays blocked. */
  streaming?: boolean
  /** Translate or reword any text the summary shows or announces. */
  labels?: Partial<OrderSummaryLabels>
}

/* -------------------------------------------------------------------------------------------------
 * Hold to confirm
 * -----------------------------------------------------------------------------------------------*/

/**
 * Press and hold. A filled layer wipes across the button with `clip-path` over `holdMs`, linear,
 * so progress is honest. Letting go early snaps it back in 200 ms. Works with Space and Enter held
 * down too. Under reduced motion the fill still runs: it is the progress, not decoration.
 */
function HoldButton({
  label,
  holdMs,
  disabled,
  onComplete,
}: {
  label: React.ReactNode
  holdMs: number
  disabled?: boolean
  onComplete: () => void
}) {
  const [holding, setHolding] = React.useState(false)
  const timer = React.useRef<number | undefined>(undefined)
  const done = React.useRef(onComplete)
  done.current = onComplete

  const start = () => {
    if (disabled || timer.current !== undefined) return
    setHolding(true)
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      setHolding(false)
      done.current()
    }, holdMs)
  }
  const stop = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current)
    timer.current = undefined
    setHolding(false)
  }
  React.useEffect(() => stop, [])

  const content = (
    <span className="inline-flex items-center justify-center gap-1.5">
      <LockIcon aria-hidden="true" className="size-3.5" />
      {label}
    </span>
  )

  return (
    <button
      type="button"
      data-slot="order-summary-hold"
      data-holding={holding || undefined}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        start()
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault()
          start()
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") stop()
      }}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "chatcn-focus rounded-chatcn-md chatcn-text-14 relative isolate h-9 w-full [touch-action:none] overflow-hidden font-medium select-none pointer-coarse:h-11",
        "bg-chatcn-fill text-chatcn-fg",
        "ease-chatcn-out transition-[scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
        "disabled:pointer-events-none disabled:opacity-50",
      )}
    >
      {content}
      <span
        aria-hidden="true"
        className={cn(
          "bg-chatcn-primary text-chatcn-primary-fg absolute inset-0 grid place-items-center",
          holding
            ? "[clip-path:inset(0_0_0_0)]"
            : "[clip-path:inset(0_100%_0_0)] rtl:[clip-path:inset(0_0_0_100%)]",
        )}
        style={{
          transitionProperty: "clip-path",
          transitionTimingFunction: holding ? "linear" : "var(--chatcn-ease-out)",
          transitionDuration: holding ? `${holdMs}ms` : "200ms",
        }}
      >
        {content}
      </span>
      <span className="sr-only">, press and hold for {Math.round(holdMs / 100) / 10} seconds</span>
    </button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Pieces
 * -----------------------------------------------------------------------------------------------*/

function Thumb({ src }: { src?: string }) {
  const [failed, setFailed] = React.useState(!src)
  return (
    <span className="bg-chatcn-fill rounded-chatcn-sm relative grid size-10 shrink-0 place-items-center overflow-hidden">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <ImageOffIcon aria-hidden="true" className="text-chatcn-fg-faint size-4" />
      )}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]"
      />
    </span>
  )
}

function Line({
  label,
  value,
  strong,
  muted,
  className,
}: {
  label: React.ReactNode
  value: React.ReactNode
  strong?: boolean
  muted?: boolean
  className?: string
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", className)}>
      <dt
        className={cn(
          strong ? "text-chatcn-fg font-medium" : "chatcn-text-13 text-chatcn-fg-subtle",
          "min-w-0",
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "shrink-0 tabular-nums",
          strong
            ? "chatcn-text-18 text-chatcn-fg font-semibold tracking-tight"
            : cn("chatcn-text-13", muted ? "text-chatcn-fg-subtle" : "text-chatcn-fg"),
        )}
      >
        {value}
      </dd>
    </div>
  )
}

function Detail({
  icon,
  label,
  onChange,
  disabled,
  children,
  changeLabel,
  changeAria,
}: {
  icon: React.ReactNode
  label: string
  onChange?: () => void
  disabled?: boolean
  children: React.ReactNode
  changeLabel: string
  changeAria: string
}) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden="true" className="text-chatcn-fg-subtle mt-0.5 shrink-0 [&_svg]:size-4">
        {icon}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="chatcn-text-12 text-chatcn-fg-subtle">{label}</span>
        <div className="chatcn-text-13 text-chatcn-fg min-w-0">{children}</div>
      </div>
      {onChange ? (
        <Button
          size="xs"
          variant="ghost"
          disabled={disabled}
          onClick={onChange}
          aria-label={changeAria}
          className="-me-1.5 pointer-coarse:h-11"
        >
          {changeLabel}
        </Button>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * OrderSummary
 * -----------------------------------------------------------------------------------------------*/

const surface =
  "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm @container flex min-w-0 flex-col"

/**
 * Agentic checkout's last step. Every line, every charge and where it ships, in tabular figures,
 * then a confirm that cannot happen by accident: hold the button, or press once to arm and once to
 * pay. While it processes nothing can change; afterwards the card is the receipt with the order
 * number, or a failure that says what to do.
 */
function OrderSummary({
  title,
  merchant,
  items,
  subtotal: subtotalProp,
  shipping,
  shippingLabel,
  tax,
  discount,
  total: totalProp,
  currency = "USD",
  locale = "en-US",
  payment,
  shippingAddress,
  onChangePayment,
  onChangeAddress,
  confirmMode = "hold",
  holdMs = 1200,
  onConfirm,
  onCancel,
  status: statusProp,
  orderNumber: orderNumberProp,
  receiptNote,
  error: errorProp,
  layout = "full",
  loading = false,
  streaming = false,
  labels: labelsProp,
  className,
  ...props
}: OrderSummaryProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const [statusState, setStatusState] = React.useState<OrderStatus>("review")
  const [orderNumberState, setOrderNumberState] = React.useState<string>()
  const [errorState, setErrorState] = React.useState<React.ReactNode>(null)
  const [armed, setArmed] = React.useState(false)
  const [itemsOpen, setItemsOpen] = React.useState(layout === "full")
  const armedAt = React.useRef(0)
  const status = statusProp ?? statusState
  const orderNumber = orderNumberProp ?? orderNumberState
  const shownError = errorProp ?? errorState

  const money = React.useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency })
    } catch {
      return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }
  }, [locale, currency])

  const lines = (items ?? []).filter((it) => it?.title && Number.isFinite(it.unitPrice))
  const count = lines.reduce((n, it) => n + Math.max(0, it.quantity || 0), 0)
  const subtotal = subtotalProp ?? lines.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0)
  const total = totalProp ?? subtotal + (shipping ?? 0) + (tax ?? 0) - (discount?.amount ?? 0)
  const busy = status === "processing"
  const done = status === "success"
  const locked = busy || done || streaming

  React.useEffect(() => {
    if (!armed) return
    const id = window.setTimeout(() => setArmed(false), 8000)
    return () => window.clearTimeout(id)
  }, [armed])

  const confirm = async () => {
    if (locked) return
    setArmed(false)
    setErrorState(null)
    setStatusState("processing")
    try {
      const result = (await onConfirm?.()) as { orderNumber?: unknown } | undefined
      if (result && typeof result.orderNumber === "string") setOrderNumberState(result.orderNumber)
      setStatusState("success")
    } catch (err) {
      setErrorState(err instanceof Error && err.message ? err.message : labels.paymentError)
      setStatusState("failed")
    }
  }

  if (loading) {
    return (
      <div
        data-slot="order-summary"
        data-order-state="loading"
        aria-busy="true"
        className={cn(surface, className)}
        {...props}
      >
        <span className="sr-only">Loading order</span>
        <div aria-hidden="true" className="flex flex-col gap-4 p-4">
          <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-36" />
          {[0, 1].map((i) => (
            <span key={i} className="flex items-center gap-3">
              <span className="bg-chatcn-fill rounded-chatcn-sm size-10" />
              <span className="flex flex-1 flex-col gap-2">
                <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-1/2" />
                <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-1/4" />
              </span>
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-14" />
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="border-chatcn-border flex flex-col gap-2.5 border-t p-4">
          {["w-20", "w-16", "w-12"].map((w) => (
            <span key={w} className="flex justify-between">
              <span className={cn("bg-chatcn-fill rounded-chatcn-xs h-3", w)} />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-14" />
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="border-chatcn-border border-t p-4">
          <span className="bg-chatcn-fill rounded-chatcn-md block h-9 w-full" />
        </div>
      </div>
    )
  }

  if (!lines.length && !streaming) {
    return (
      <div
        data-slot="order-summary"
        data-order-state="empty"
        className={cn(surface, "flex-row items-start gap-3 p-4", className)}
        {...props}
      >
        <ShoppingBagIcon
          aria-hidden="true"
          className="text-chatcn-fg-subtle mt-0.5 size-4 shrink-0"
        />
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">Your cart is empty</span>
          <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
            Ask the agent to add something first. Nothing will be charged.
          </span>
        </div>
      </div>
    )
  }

  const totalText = money.format(total)
  const headline = done
    ? labels.placed
    : status === "failed"
      ? labels.failed
      : (title ?? labels.review)

  return (
    <div
      data-slot="order-summary"
      data-order-state={status}
      data-layout={layout}
      aria-busy={busy || streaming || undefined}
      className={cn(surface, className)}
      {...props}
    >
      {/* Header */}
      <div className="flex items-start gap-3 px-4 pt-4">
        {done || status === "failed" ? (
          <span
            key={status}
            className={cn(
              "mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-4",
              "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
              done ? "text-chatcn-green" : "text-chatcn-red",
            )}
          >
            {done ? <CheckIcon aria-hidden="true" /> : <CircleAlertIcon aria-hidden="true" />}
          </span>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="font-medium text-balance">{headline}</h3>
          {merchant ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle">
              {done ? labels.fromMerchant(merchant) : labels.withMerchant(merchant)}
            </p>
          ) : null}
        </div>
        <span role="status" className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
          {busy ? labels.processing : streaming ? labels.preparing : labels.itemCount(count)}
        </span>
      </div>

      {/* Items */}
      <Collapsible.Root open={itemsOpen} onOpenChange={setItemsOpen} className="flex flex-col">
        {layout === "compact" ? (
          <Collapsible.Trigger
            className={cn(
              "chatcn-focus rounded-chatcn-sm chatcn-text-13 text-chatcn-fg-muted ms-2.5 mt-2 inline-flex h-7 items-center gap-1 self-start px-1.5",
              "hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150 pointer-coarse:h-11",
            )}
          >
            {itemsOpen ? labels.hideItems : labels.showItems(count)}
            <ChevronDownIcon
              aria-hidden="true"
              className={cn(
                "ease-chatcn-out size-3.5 transition-transform duration-200 motion-reduce:transition-none",
                itemsOpen && "rotate-180",
              )}
            />
          </Collapsible.Trigger>
        ) : null}
        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          <ul aria-label={labels.items} className="flex flex-col gap-3 px-4 pt-3">
            {lines.map((it) => (
              <li key={it.id} className="flex items-center gap-3">
                <Thumb src={it.image} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="chatcn-text-13 text-chatcn-fg truncate">{it.title}</span>
                  <span className="chatcn-text-12 text-chatcn-fg-subtle truncate tabular-nums">
                    {it.detail ? `${it.detail} · ` : ""}
                    {it.quantity > 1
                      ? `${it.quantity} × ${money.format(it.unitPrice)}`
                      : labels.quantity(it.quantity)}
                  </span>
                </div>
                <span className="chatcn-text-13 text-chatcn-fg shrink-0 tabular-nums">
                  {money.format(it.unitPrice * it.quantity)}
                </span>
              </li>
            ))}
            {streaming
              ? [0].map((i) => (
                  <li key={`s${i}`} aria-hidden="true" className="flex items-center gap-3">
                    <span className="bg-chatcn-fill rounded-chatcn-sm size-10" />
                    <span className="flex flex-1 flex-col gap-2">
                      <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-1/2" />
                      <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-1/4" />
                    </span>
                  </li>
                ))
              : null}
          </ul>
        </Collapsible.Panel>
      </Collapsible.Root>

      {/* Totals */}
      <dl className="border-chatcn-border mx-4 mt-4 flex flex-col gap-1.5 border-t pt-3">
        <Line label={labels.subtotal} value={money.format(subtotal)} />
        {shipping !== undefined ? (
          <Line
            label={
              <>
                {labels.shipping}
                {shippingLabel ? (
                  <span className="text-chatcn-fg-subtle"> · {shippingLabel}</span>
                ) : null}
              </>
            }
            value={shipping === 0 ? labels.free : money.format(shipping)}
          />
        ) : null}
        {discount ? (
          <Line label={discount.label} value={`-${money.format(discount.amount)}`} />
        ) : null}
        {tax !== undefined ? <Line label={labels.tax} value={money.format(tax)} /> : null}
        <Line strong className="pt-1.5" label={labels.total} value={totalText} />
      </dl>

      {/* Where and how: side by side only when the card itself is wide, so in a chat column the address keeps its lines. */}
      {payment || shippingAddress ? (
        <div className="border-chatcn-border mx-4 mt-4 grid gap-3 border-t pt-3 @[36rem]:grid-cols-2 @[36rem]:gap-x-6">
          {payment ? (
            <Detail
              icon={<CreditCardIcon />}
              label={labels.payment}
              onChange={onChangePayment}
              disabled={locked}
              changeLabel={labels.change}
              changeAria={labels.changeField(labels.payment)}
            >
              <span>
                {payment.brand} <span className="tabular-nums">•••• {payment.last4}</span>
              </span>
              {payment.expiry ? (
                <span className="text-chatcn-fg-subtle block tabular-nums">
                  {labels.expires(payment.expiry)}
                </span>
              ) : null}
            </Detail>
          ) : null}
          {shippingAddress ? (
            <Detail
              icon={<MapPinIcon />}
              label={labels.shipTo}
              onChange={onChangeAddress}
              disabled={locked}
              changeLabel={labels.change}
              changeAria={labels.changeField(labels.shipTo)}
            >
              <span className="block">{shippingAddress.name}</span>
              {shippingAddress.lines.map((l) => (
                <span key={l} className="text-chatcn-fg-subtle block">
                  {l}
                </span>
              ))}
            </Detail>
          ) : null}
        </div>
      ) : null}

      {/* Error */}
      {status === "failed" && shownError ? (
        <p
          role="alert"
          className="chatcn-text-13 text-chatcn-red mx-4 mt-4 flex items-start gap-1.5 text-pretty"
        >
          <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>{shownError}</span>
        </p>
      ) : null}

      {/* Action */}
      {done ? (
        <div className="border-chatcn-border mt-4 flex flex-col gap-1 border-t px-4 py-3">
          {orderNumber ? (
            <div className="flex items-center gap-2">
              <span className="chatcn-text-13 text-chatcn-fg-subtle">{labels.order}</span>
              <span className="chatcn-text-13 text-chatcn-fg font-mono">{orderNumber}</span>
              <CopyButton
                size="icon-xs"
                value={orderNumber}
                label={labels.copyOrderNumber}
                className="ms-auto"
              />
            </div>
          ) : null}
          {receiptNote ? (
            <p className="chatcn-text-12 text-chatcn-fg-subtle">{receiptNote}</p>
          ) : null}
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-2 px-4 pb-4">
          {busy ? (
            <div
              className="bg-chatcn-fill rounded-chatcn-md chatcn-text-14 text-chatcn-fg-muted flex h-9 items-center justify-center gap-2 font-medium pointer-coarse:h-11"
              aria-hidden="true"
            >
              <Spinner />
              {labels.processingPayment}
            </div>
          ) : confirmMode === "hold" ? (
            <HoldButton
              holdMs={holdMs}
              disabled={streaming}
              onComplete={confirm}
              label={
                status === "failed" ? labels.holdToRetry(totalText) : labels.holdToPay(totalText)
              }
            />
          ) : armed ? (
            <div className="flex gap-2">
              <Button
                size="lg"
                variant="outline"
                onClick={() => setArmed(false)}
                className="pointer-coarse:h-11"
              >
                {labels.back}
              </Button>
              <Button
                size="lg"
                variant="solid"
                autoFocus
                onClick={() => {
                  // A double click on Place order must not also confirm.
                  if (performance.now() - armedAt.current < 400) return
                  void confirm()
                }}
                className="flex-1 pointer-coarse:h-11"
              >
                <LockIcon />
                {labels.confirmAndPay(totalText)}
              </Button>
            </div>
          ) : (
            <Button
              size="lg"
              variant="solid"
              disabled={streaming}
              onClick={() => {
                armedAt.current = performance.now()
                setArmed(true)
              }}
              className="w-full pointer-coarse:h-11"
            >
              {status === "failed" ? <RotateCcwIcon /> : null}
              {status === "failed" ? labels.retry : labels.placeOrder}
            </Button>
          )}
          <div className="chatcn-text-12 text-chatcn-fg-subtle flex items-center justify-between gap-3">
            <span className="text-pretty">
              {busy
                ? labels.keepOpen
                : streaming
                  ? labels.waitingForOrder
                  : confirmMode === "hold"
                    ? labels.holdHint
                    : armed
                      ? labels.chargeHint(totalText)
                      : labels.confirmHint}
            </span>
            {onCancel && !busy ? (
              <button
                type="button"
                onClick={onCancel}
                className="chatcn-focus rounded-chatcn-xs hover:text-chatcn-fg ease-chatcn-standard shrink-0 transition-colors duration-150"
              >
                {labels.cancelOrder}
              </button>
            ) : null}
          </div>
          <span role="status" className="sr-only">
            {busy ? labels.processingPayment : armed ? labels.confirmAnnouncement(totalText) : ""}
          </span>
        </div>
      )}
    </div>
  )
}

export type {
  OrderAddress,
  OrderLineItem,
  OrderPayment,
  OrderStatus,
  OrderSummaryLabels,
  OrderSummaryProps,
}
export { OrderSummary }
