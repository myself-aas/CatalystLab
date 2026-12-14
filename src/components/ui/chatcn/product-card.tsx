"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  BanIcon,
  CheckIcon,
  CircleAlertIcon,
  ClockIcon,
  ImageOffIcon,
  RotateCcwIcon,
  SearchXIcon,
  ShoppingCartIcon,
  StarIcon,
  TriangleAlertIcon,
  TruckIcon,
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

interface ProductVariantOption {
  value: string
  /** Read aloud and shown next to the group name: "Sage", "EU 42". */
  label: string
  /** Any CSS color. Makes the option a swatch. */
  swatch?: string
  /** `false` keeps the option visible but unavailable. */
  available?: boolean
}

interface ProductVariantGroup {
  /** "Color", "Size". Also the key in the selection. */
  name: string
  options: ProductVariantOption[]
}

type ProductStock = "in-stock" | "low-stock" | "out-of-stock" | "preorder"

type ProductCartState = "idle" | "adding" | "added"

interface ProductCardProps extends Omit<React.ComponentProps<"div">, "title" | "children"> {
  title?: string
  merchant?: string
  href?: string
  image?: string
  imageAlt?: string
  /** A short label on the image: "Best match", "Lowest price". */
  badge?: string
  /** Regular price in major units. */
  price?: number
  /** Discounted price. The regular price is struck through next to it. */
  salePrice?: number
  currency?: string
  locale?: string
  /** Out of 5. */
  rating?: number
  reviewCount?: number
  variants?: ProductVariantGroup[]
  /** Controlled selection by group name. */
  selection?: Record<string, string>
  defaultSelection?: Record<string, string>
  onSelectionChange?: (selection: Record<string, string>) => void
  stock?: ProductStock
  /** Units left. Shown for `low-stock`. */
  stockCount?: number
  /** "Ships Dec 2" for preorders, or a delivery promise: "Free delivery Thu, Oct 29". */
  shipping?: string
  /** Return a promise to show progress. A rejection shows an error and keeps the button. */
  onAddToCart?: (selection: Record<string, string>) => unknown | Promise<unknown>
  /** Controlled cart state. */
  cartState?: ProductCartState
  /** Show the compare checkbox. On when `compared` or `onComparedChange` is set. */
  comparable?: boolean
  compared?: boolean
  defaultCompared?: boolean
  onComparedChange?: (compared: boolean) => void
  layout?: "grid" | "list"
  loading?: boolean
  error?: React.ReactNode
  onRetry?: () => void
  empty?: React.ReactNode
  /** Translate or reword any text the card shows or announces. */
  labels?: Partial<ProductCardLabels>
}

/** Every word the card shows or announces. Pass any of them through `labels` to translate. */
interface ProductCardLabels {
  inStock: string
  lowStock: string
  onlyLeft: (count: number) => string
  outOfStock: string
  preorder: string
  soldOutOption: (option: string) => string
  rated: string
  reviews: string
  salePrice: string
  regularPrice: string
  percentOff: (percent: number) => string
  compare: string
  addToCart: string
  selectOption: (group: string) => string
  adding: string
  addedToCart: string
  addingToCart: string
  addAnother: string
  addedAnnouncement: (title: string) => string
  cartError: string
  unavailable: string
  retry: string
  noProduct: string
  noMatch: string
}

const DEFAULT_LABELS: ProductCardLabels = {
  inStock: "In stock",
  lowStock: "Low stock",
  onlyLeft: (count) => `Only ${count} left`,
  outOfStock: "Out of stock",
  preorder: "Pre-order",
  soldOutOption: (option) => `${option}, sold out`,
  rated: "Rated",
  reviews: "reviews",
  salePrice: "Sale price",
  regularPrice: "Regular price",
  percentOff: (percent) => `${percent}% off`,
  compare: "Compare",
  addToCart: "Add to cart",
  selectOption: (group) => `Select ${group.replace(/\s*\(.*\)$/, "").toLowerCase()}`,
  adding: "Adding",
  addedToCart: "Added to cart",
  addingToCart: "Adding to cart",
  addAnother: "Added to cart, add another",
  addedAnnouncement: (title) => `${title} added to cart`,
  cartError: "Not added. The store did not respond, so try again in a moment.",
  unavailable: "Product unavailable",
  retry: "Try again",
  noProduct: "No product found",
  noMatch: "Nothing matched. Try a wider price range or fewer filters.",
}

/* -------------------------------------------------------------------------------------------------
 * Pieces
 * -----------------------------------------------------------------------------------------------*/

function ProductImage({ src, alt, className }: { src?: string; alt?: string; className?: string }) {
  const [state, setState] = React.useState<"loading" | "loaded" | "error">(
    src ? "loading" : "error",
  )
  const ref = React.useRef<HTMLImageElement>(null)
  React.useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setState("loaded")
  }, [])
  return (
    <span className={cn("bg-chatcn-fill relative block overflow-hidden", className)}>
      {src && state !== "error" ? (
        <img
          ref={ref}
          src={src}
          alt={alt ?? ""}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setState("loaded")}
          onError={() => setState("error")}
          className={cn(
            "absolute inset-0 size-full object-cover",
            "ease-chatcn-out transition-opacity duration-200 motion-reduce:transition-none",
            state === "loaded" ? "opacity-100" : "opacity-0",
          )}
        />
      ) : (
        <span className="text-chatcn-fg-faint absolute inset-0 grid place-items-center">
          <ImageOffIcon aria-hidden="true" className="size-5" />
        </span>
      )}
      {/* A hairline keeps light product shots from bleeding into the card. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]"
      />
    </span>
  )
}

/** Five stars filled to the rating, so 4.6 reads as a shape before it reads as a number. */
function Rating({
  value,
  count,
  locale,
  labels,
}: {
  value: number
  count?: number
  locale: string
  labels: ProductCardLabels
}) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100))
  const stars = (
    <span className="flex gap-px">
      {[0, 1, 2, 3, 4].map((i) => (
        <StarIcon key={i} className="size-3 shrink-0 fill-current [stroke-width:0]" />
      ))}
    </span>
  )
  return (
    <span className="chatcn-text-12 text-chatcn-fg-subtle inline-flex items-center gap-1.5 tabular-nums">
      <span aria-hidden="true" className="relative inline-flex">
        <span className="text-chatcn-fill-active">{stars}</span>
        <span
          className="text-chatcn-fg absolute inset-y-0 start-0 overflow-hidden"
          style={{ width: `${pct}%` }}
        >
          {stars}
        </span>
      </span>
      <span className="sr-only">{labels.rated}</span>
      <span className="text-chatcn-fg-muted">{value.toFixed(1)}</span>
      {count !== undefined ? (
        <span>
          <span aria-hidden="true">(</span>
          {new Intl.NumberFormat(locale, {
            notation: count >= 10_000 ? "compact" : "standard",
          }).format(count)}
          <span className="sr-only"> {labels.reviews}</span>
          <span aria-hidden="true">)</span>
        </span>
      ) : null}
    </span>
  )
}

function Price({
  price,
  salePrice,
  money,
  large,
  labels,
}: {
  price: number
  salePrice?: number
  money: Intl.NumberFormat
  large?: boolean
  labels: ProductCardLabels
}) {
  const onSale = salePrice !== undefined && salePrice < price
  const off = onSale ? Math.round((1 - salePrice / price) * 100) : 0
  return (
    <span className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
      <span
        className={cn("text-chatcn-fg font-medium", large ? "chatcn-text-18" : "chatcn-text-15")}
      >
        {onSale ? <span className="sr-only">{labels.salePrice} </span> : null}
        {money.format(onSale ? salePrice : price)}
      </span>
      {onSale ? (
        <>
          <span className="chatcn-text-13 text-chatcn-fg-subtle line-through">
            <span className="sr-only">{labels.regularPrice} </span>
            {money.format(price)}
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-muted">{labels.percentOff(off)}</span>
        </>
      ) : null}
    </span>
  )
}

function VariantGroup({
  group,
  value,
  onChange,
  name,
  labels,
}: {
  group: ProductVariantGroup
  value?: string
  onChange: (value: string) => void
  name: string
  labels: ProductCardLabels
}) {
  const options = group.options.filter((o) => o?.value)
  const swatches = options.some((o) => o.swatch)
  const current = options.find((o) => o.value === value)
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="chatcn-text-12 text-chatcn-fg-subtle mb-1.5">
        {group.name}
        {current ? <span className="text-chatcn-fg-muted">: {current.label}</span> : null}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const unavailable = option.available === false
          const input = (
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              disabled={unavailable}
              onChange={() => onChange(option.value)}
              aria-label={unavailable ? labels.soldOutOption(option.label) : option.label}
              className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-[inherit] outline-none disabled:cursor-not-allowed"
            />
          )
          return swatches ? (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio is rendered inside through `input`
            <label
              key={option.value}
              title={unavailable ? labels.soldOutOption(option.label) : option.label}
              className={cn(
                "relative grid size-7 place-items-center rounded-full pointer-coarse:size-11",
                "ease-chatcn-standard transition-[box-shadow] duration-150",
                "has-[:checked]:shadow-[0_0_0_1.5px_var(--chatcn-accent)]",
                "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-solid",
              )}
            >
              {input}
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none relative size-5 overflow-hidden rounded-full shadow-[inset_0_0_0_1px_var(--chatcn-alpha-300)]",
                  unavailable && "opacity-40",
                )}
                style={{ background: option.swatch }}
              >
                {unavailable ? (
                  <span className="bg-chatcn-fg absolute top-1/2 left-1/2 h-px w-[140%] -translate-1/2 -rotate-45" />
                ) : null}
              </span>
            </label>
          ) : (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio is rendered inside through `input`
            <label
              key={option.value}
              className={cn(
                "chatcn-text-13 rounded-chatcn-sm text-chatcn-fg relative inline-flex h-7 min-w-9 items-center justify-center px-2 tabular-nums select-none pointer-coarse:h-11",
                "shadow-[inset_0_0_0_1px_var(--chatcn-border)] hover:shadow-[inset_0_0_0_1px_var(--chatcn-border-hover)]",
                "ease-chatcn-standard transition-[box-shadow,background-color,color] duration-150",
                "has-[:checked]:bg-chatcn-fill has-[:checked]:shadow-[inset_0_0_0_1.5px_var(--chatcn-accent)]",
                "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-solid",
                unavailable &&
                  "text-chatcn-fg-subtle line-through hover:shadow-[inset_0_0_0_1px_var(--chatcn-border)]",
              )}
            >
              {input}
              <span aria-hidden="true" className="pointer-events-none">
                {option.label}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function StockLine({
  stock,
  stockCount,
  shipping,
  labels,
}: {
  stock?: ProductStock
  stockCount?: number
  shipping?: string
  labels: ProductCardLabels
}) {
  if (!stock && !shipping) return null
  const status =
    stock === "in-stock" ? (
      <span className="text-chatcn-green inline-flex items-center gap-1">
        <CheckIcon aria-hidden="true" className="size-3.5" />
        {labels.inStock}
      </span>
    ) : stock === "low-stock" ? (
      <span className="text-chatcn-amber inline-flex items-center gap-1">
        <TriangleAlertIcon aria-hidden="true" className="size-3.5" />
        {stockCount !== undefined ? labels.onlyLeft(stockCount) : labels.lowStock}
      </span>
    ) : stock === "out-of-stock" ? (
      <span className="text-chatcn-fg-subtle inline-flex items-center gap-1">
        <BanIcon aria-hidden="true" className="size-3.5" />
        {labels.outOfStock}
      </span>
    ) : stock === "preorder" ? (
      <span className="text-chatcn-blue inline-flex items-center gap-1">
        <ClockIcon aria-hidden="true" className="size-3.5" />
        {labels.preorder}
      </span>
    ) : null
  return (
    <p className={cn(factRow, "chatcn-text-12 text-chatcn-fg-subtle items-center gap-y-1")}>
      {status ? <span className={cn(fact, "inline-flex")}>{status}</span> : null}
      {shipping ? (
        <span className={cn(fact, "inline-flex min-w-0 items-center gap-1")}>
          {status ? null : <TruckIcon aria-hidden="true" className="size-3.5" />}
          {shipping}
        </span>
      ) : null}
    </p>
  )
}

function CompareBox({
  checked,
  onChange,
  overlay,
  label,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  overlay?: boolean
  label: string
}) {
  return (
    <label
      className={cn(
        "chatcn-text-12 text-chatcn-fg relative inline-flex h-7 cursor-pointer items-center gap-1.5 select-none pointer-coarse:h-11",
        overlay
          ? "bg-chatcn-card rounded-chatcn-sm shadow-chatcn-xs px-2"
          : "text-chatcn-fg-muted hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
        "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-solid",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          "rounded-chatcn-xs grid size-3.5 place-items-center shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
          "ease-chatcn-standard transition-[background-color,box-shadow] duration-150",
          "peer-checked:bg-chatcn-accent peer-checked:text-chatcn-accent-fg peer-checked:shadow-none",
          "[&_svg]:opacity-0 peer-checked:[&_svg]:opacity-100",
        )}
      >
        <CheckIcon className="size-3 [stroke-width:2]" />
      </span>
      {label}
    </label>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ProductCard
 * -----------------------------------------------------------------------------------------------*/

const surface =
  "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0"

/**
 * A shopping agent's result: the photo, the price (and sale price) formatted for the currency,
 * a rating you can read at a glance, variant pickers that are real radio groups, stock, and an
 * Add to cart that shows progress and confirms. `layout="grid"` stacks for a results grid,
 * `layout="list"` lays out as one row.
 */
function ProductCard({
  title,
  merchant,
  href,
  image,
  imageAlt,
  badge,
  price,
  salePrice,
  currency = "USD",
  locale = "en-US",
  rating,
  reviewCount,
  variants,
  selection: selectionProp,
  defaultSelection,
  onSelectionChange,
  stock,
  stockCount,
  shipping,
  onAddToCart,
  cartState: cartProp,
  comparable,
  compared: comparedProp,
  defaultCompared = false,
  onComparedChange,
  layout = "grid",
  loading = false,
  error,
  onRetry,
  empty,
  labels: labelsProp,
  className,
  ...props
}: ProductCardProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const id = React.useId()
  const groups = (variants ?? []).filter((g) => g?.name && g.options?.length)
  const [selectionState, setSelectionState] = React.useState<Record<string, string>>(() => {
    if (defaultSelection) return defaultSelection
    // Preselect groups with a single available option: there is nothing to choose.
    const initial: Record<string, string> = {}
    for (const g of groups) {
      const open = g.options.filter((o) => o.available !== false)
      if (open.length === 1 && open[0]) initial[g.name] = open[0].value
    }
    return initial
  })
  const selection = selectionProp ?? selectionState
  const [cartState, setCartState] = React.useState<ProductCartState>("idle")
  const [cartError, setCartError] = React.useState<string | null>(null)
  const cart = cartProp ?? cartState
  const [comparedState, setComparedState] = React.useState(defaultCompared)
  const compared = comparedProp ?? comparedState
  const showCompare = comparable ?? (comparedProp !== undefined || onComparedChange !== undefined)
  const list = layout === "list"

  const money = React.useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency })
    } catch {
      return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }
  }, [locale, currency])

  const select = (group: string, value: string) => {
    const next = { ...selection, [group]: value }
    setSelectionState(next)
    onSelectionChange?.(next)
    if (cart === "added") setCartState("idle")
  }

  const missing = groups.find((g) => !selection[g.name])
  const soldOut = stock === "out-of-stock"

  const add = async () => {
    if (missing || soldOut || cart === "adding") return
    setCartError(null)
    const result = onAddToCart?.(selection)
    if (!(result instanceof Promise)) {
      setCartState("added")
      return
    }
    setCartState("adding")
    try {
      await result
      setCartState("added")
    } catch {
      setCartState("idle")
      setCartError(labels.cartError)
    }
  }

  if (error) {
    return (
      <div
        data-slot="product-card"
        data-product-state="error"
        role="alert"
        className={cn(surface, "flex-col gap-2 p-4", className)}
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
        data-slot="product-card"
        data-product-state="loading"
        data-layout={layout}
        aria-busy="true"
        className={cn(
          surface,
          list ? "@container items-start gap-3 p-3" : "flex-col overflow-hidden",
          className,
        )}
        {...props}
      >
        <span className="sr-only">Loading product</span>
        <span
          aria-hidden="true"
          className={cn(
            "bg-chatcn-fill block shrink-0",
            list
              ? "rounded-chatcn-md size-20 @[30rem]:size-24 @[40rem]:size-28"
              : "aspect-[4/3] w-full",
          )}
        />
        <span aria-hidden="true" className={cn("flex flex-1 flex-col gap-2.5", !list && "p-4")}>
          <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-1/4" />
          <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-4/5" />
          <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-1/3" />
          <span className="bg-chatcn-fill rounded-chatcn-xs mt-1 h-4 w-1/4" />
          {list ? null : <span className="bg-chatcn-fill rounded-chatcn-md mt-2 h-8 w-full" />}
        </span>
      </div>
    )
  }

  if (!title) {
    return (
      <div
        data-slot="product-card"
        data-product-state="empty"
        className={cn(surface, "items-start gap-3 p-4", className)}
        {...props}
      >
        <SearchXIcon aria-hidden="true" className="text-chatcn-fg-subtle mt-0.5 size-4 shrink-0" />
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{labels.noProduct}</span>
          <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
            {empty ?? labels.noMatch}
          </span>
        </div>
      </div>
    )
  }

  const titleNode = href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="chatcn-focus rounded-chatcn-xs hover:decoration-chatcn-border-strong underline-offset-2 hover:underline"
    >
      {title}
    </a>
  ) : (
    title
  )

  const cartButton = (
    <Button
      size={list ? "sm" : "md"}
      // Waiting on a choice (or sold out) reads as a quiet outline, not a washed out solid.
      variant={cart === "added" ? "subtle" : missing || soldOut ? "outline" : "solid"}
      disabled={!!missing || soldOut || cart === "adding"}
      onClick={add}
      aria-label={
        cart === "adding" ? labels.addingToCart : cart === "added" ? labels.addAnother : undefined
      }
      className={cn(
        "relative pointer-coarse:h-11",
        !list && "w-full",
        cart === "adding" && "disabled:opacity-100",
        (missing || soldOut) && "disabled:text-chatcn-fg-muted disabled:opacity-100",
      )}
    >
      {/* The label never changes width: states stack in one grid cell and crossfade. */}
      <span className="grid place-items-center">
        {(["idle", "adding", "added"] as const).map((s) => (
          <span
            key={s}
            aria-hidden={cart !== s}
            className={cn(
              "col-start-1 row-start-1 inline-flex items-center gap-1.5",
              "ease-chatcn-out transition-[opacity,filter,scale] duration-150 motion-reduce:transition-none",
              cart === s ? "scale-100 opacity-100" : "scale-95 opacity-0 blur-[2px]",
            )}
          >
            {s === "idle" ? (
              <>
                <ShoppingCartIcon />
                {soldOut
                  ? labels.outOfStock
                  : missing
                    ? labels.selectOption(missing.name)
                    : labels.addToCart}
              </>
            ) : s === "adding" ? (
              <>
                <Spinner />
                {labels.adding}
              </>
            ) : (
              <>
                <CheckIcon className="text-chatcn-green" />
                {labels.addedToCart}
              </>
            )}
          </span>
        ))}
      </span>
    </Button>
  )

  const variantPickers = groups.length ? (
    <div className={cn("flex flex-col gap-3", list && "flex-row flex-wrap gap-x-5")}>
      {groups.map((g) => (
        <VariantGroup
          key={g.name}
          group={g}
          name={`${id}-${g.name}`}
          value={selection[g.name]}
          onChange={(v) => select(g.name, v)}
          labels={labels}
        />
      ))}
    </div>
  ) : null

  const errorLine = cartError ? (
    <p role="alert" className="chatcn-text-12 text-chatcn-red flex items-start gap-1.5">
      <CircleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      {cartError}
    </p>
  ) : null

  const status = (
    <span role="status" className="sr-only">
      {cart === "adding"
        ? labels.addingToCart
        : cart === "added"
          ? labels.addedAnnouncement(title ?? "")
          : ""}
    </span>
  )

  if (list) {
    return (
      <div
        data-slot="product-card"
        data-product-state={cart}
        data-layout="list"
        className={cn(surface, "@container block p-3", className)}
        {...props}
      >
        {/* Narrow (a phone, a side panel): price and actions drop under the details as one row,
            so the title keeps its measure instead of breaking one word per line. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3 @[30rem]:grid-cols-[auto_minmax(0,1fr)_auto] @[30rem]:gap-x-4">
          <span className="relative shrink-0">
            <ProductImage
              src={image}
              alt={imageAlt}
              className="rounded-chatcn-md size-20 @[30rem]:size-24 @[40rem]:size-28"
            />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2 py-0.5">
            <div className="flex min-w-0 flex-col gap-1">
              {merchant || badge ? (
                <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
                  {merchant}
                  {badge ? (
                    <span className="text-chatcn-fg-muted">
                      {merchant ? <span aria-hidden="true"> · </span> : null}
                      {badge}
                    </span>
                  ) : null}
                </span>
              ) : null}
              <h3 className="line-clamp-2 font-medium text-pretty">{titleNode}</h3>
              {rating !== undefined ? (
                <Rating value={rating} count={reviewCount} locale={locale} labels={labels} />
              ) : null}
            </div>
            {variantPickers}
            <StockLine stock={stock} stockCount={stockCount} shipping={shipping} labels={labels} />
            {errorLine}
          </div>
          <div className="col-span-2 flex shrink-0 items-center justify-between gap-3 @[30rem]:col-span-1 @[30rem]:h-full @[30rem]:flex-col @[30rem]:items-end @[30rem]:justify-start @[30rem]:gap-2 @[30rem]:py-0.5 @[30rem]:text-end">
            {price !== undefined ? (
              <Price price={price} salePrice={salePrice} money={money} labels={labels} />
            ) : null}
            <div className="flex flex-row-reverse items-center gap-3 @[30rem]:mt-auto @[30rem]:flex-col @[30rem]:items-end @[30rem]:gap-1">
              {onAddToCart || cartProp ? cartButton : null}
              {showCompare ? (
                <CompareBox
                  label={labels.compare}
                  checked={compared}
                  onChange={(next) => {
                    setComparedState(next)
                    onComparedChange?.(next)
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
        {status}
      </div>
    )
  }

  return (
    <div
      data-slot="product-card"
      data-product-state={cart}
      data-layout="grid"
      className={cn(surface, "flex-col overflow-hidden", className)}
      {...props}
    >
      <span className="relative block">
        <ProductImage src={image} alt={imageAlt} className="aspect-[4/3] w-full" />
        {badge ? (
          <span className="bg-chatcn-card text-chatcn-fg chatcn-text-12 shadow-chatcn-xs rounded-chatcn-sm absolute start-2 top-2 inline-flex h-6 items-center px-1.5 font-medium">
            {badge}
          </span>
        ) : null}
        {showCompare ? (
          <span className="absolute end-2 top-2">
            <CompareBox
              label={labels.compare}
              overlay
              checked={compared}
              onChange={(next) => {
                setComparedState(next)
                onComparedChange?.(next)
              }}
            />
          </span>
        ) : null}
      </span>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-1">
          {merchant ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">{merchant}</span>
          ) : null}
          <h3 className="line-clamp-2 font-medium text-pretty">{titleNode}</h3>
          {rating !== undefined ? (
            <Rating value={rating} count={reviewCount} locale={locale} labels={labels} />
          ) : null}
        </div>
        {price !== undefined ? (
          <Price price={price} salePrice={salePrice} money={money} large labels={labels} />
        ) : null}
        {variantPickers}
        <StockLine stock={stock} stockCount={stockCount} shipping={shipping} labels={labels} />
        {onAddToCart || cartProp ? <div className="mt-auto pt-1">{cartButton}</div> : null}
        {errorLine}
      </div>
      {status}
    </div>
  )
}

export type {
  ProductCardLabels,
  ProductCardProps,
  ProductCartState,
  ProductStock,
  ProductVariantGroup,
  ProductVariantOption,
}
export { ProductCard }
