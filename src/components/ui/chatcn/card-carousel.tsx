"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ChevronLeftIcon, ChevronRightIcon, ImageOffIcon, StarIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

// Separated facts: each fact carries its dot in the gap before it, and the row clips the dot of
// whichever fact starts a line, so a wrapped row never starts or ends on a separator.
const factRow = "flex flex-wrap overflow-hidden gap-x-3"
const fact =
  "relative -ms-3 ps-3 before:absolute before:start-0 before:w-3 before:text-center before:text-chatcn-fg-subtle before:content-['·']"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface CarouselItem {
  id: string
  title: string
  /** One line under the title: a venue, a seller, a neighborhood. */
  subtitle?: string
  image?: string
  imageAlt?: string
  /** Price or headline figure, set in the corner of the body. */
  price?: string
  /** Out of 5. */
  rating?: number
  reviews?: number
  /** Short facts joined with dots: "2.1 km", "Open until 22:00". */
  meta?: string[]
  /** A short label on the image, like "Best match". */
  badge?: string
  href?: string
}

interface CardCarouselProps extends Omit<React.ComponentProps<"section">, "title" | "onSelect"> {
  title?: React.ReactNode
  description?: React.ReactNode
  items?: CarouselItem[]
  /** Card width in px. The rail snaps card by card. */
  itemWidth?: number
  /** Image aspect ratio, width over height. */
  aspect?: number
  onSelect?: (item: CarouselItem, index: number) => void
  /** Render a card yourself. Keep the root a focusable link or button. */
  renderItem?: (item: CarouselItem, index: number) => React.ReactNode
  /** Cards to reserve while results stream in. */
  expectedCount?: number
  loading?: boolean
  streaming?: boolean
  empty?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Card
 * -----------------------------------------------------------------------------------------------*/

function CarouselImage({ src, alt, aspect }: { src?: string; alt?: string; aspect: number }) {
  const [state, setState] = React.useState<"loading" | "loaded" | "error">(
    src ? "loading" : "error",
  )
  const ref = React.useRef<HTMLImageElement>(null)
  React.useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setState("loaded")
  }, [])
  return (
    <span
      className="bg-chatcn-fill relative block w-full overflow-hidden"
      style={{ aspectRatio: String(aspect) }}
    >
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
            "ease-chatcn-out transition-opacity duration-200",
            state === "loaded" ? "opacity-100" : "opacity-0",
          )}
        />
      ) : (
        <span className="text-chatcn-fg-faint absolute inset-0 grid place-items-center">
          <ImageOffIcon aria-hidden="true" className="size-5" />
        </span>
      )}
    </span>
  )
}

function CarouselCard({
  item,
  aspect,
  onSelect,
}: {
  item: CarouselItem
  aspect: number
  onSelect?: () => void
}) {
  const body = (
    <>
      <span className="relative block">
        <CarouselImage src={item.image} alt={item.imageAlt} aspect={aspect} />
        {item.badge ? (
          <span className="bg-chatcn-card text-chatcn-fg chatcn-text-12 shadow-chatcn-xs rounded-chatcn-sm absolute start-2 top-2 px-1.5 py-0.5 font-medium">
            {item.badge}
          </span>
        ) : null}
      </span>
      <span className="flex flex-col gap-0.5 p-3">
        <span className="flex items-baseline justify-between gap-2">
          <span className="chatcn-text-14 text-chatcn-fg min-w-0 truncate font-medium">
            {item.title}
          </span>
          {item.price ? (
            <span className="chatcn-text-14 text-chatcn-fg shrink-0 tabular-nums">
              {item.price}
            </span>
          ) : null}
        </span>
        {item.subtitle ? (
          <span className="chatcn-text-13 text-chatcn-fg-subtle truncate">{item.subtitle}</span>
        ) : null}
        {item.rating !== undefined || item.meta?.length ? (
          <span
            className={cn(factRow, "chatcn-text-12 text-chatcn-fg-subtle mt-1 min-w-0 gap-y-0.5")}
          >
            {item.rating !== undefined ? (
              <span
                className={cn(
                  fact,
                  "text-chatcn-fg inline-flex shrink-0 items-center gap-0.5 tabular-nums",
                )}
              >
                <StarIcon aria-hidden="true" className="size-3 fill-current" />
                <span className="sr-only">Rated</span>
                {item.rating.toFixed(1)}
                {item.reviews !== undefined ? (
                  <span className="text-chatcn-fg-subtle">
                    ({new Intl.NumberFormat("en-US", { notation: "compact" }).format(item.reviews)})
                  </span>
                ) : null}
              </span>
            ) : null}
            {item.meta?.map((m) => (
              // Facts never truncate ("Open until 9 pm" is the useful part): the row wraps instead.
              <span key={m} className={cn(fact, "min-w-0")}>
                {m}
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </>
  )
  const className = cn(
    "chatcn-focus rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex h-full flex-col overflow-hidden text-start",
    "ease-chatcn-standard hover:shadow-chatcn-sm-hover transition-shadow duration-150",
  )
  if (item.href) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noreferrer noopener"
        onClick={onSelect}
        className={className}
        draggable={false}
      >
        {body}
      </a>
    )
  }
  if (onSelect) {
    return (
      <button type="button" onClick={onSelect} className={cn(className, "w-full")}>
        {body}
      </button>
    )
  }
  return <div className={className}>{body}</div>
}

/* -------------------------------------------------------------------------------------------------
 * CardCarousel
 * -----------------------------------------------------------------------------------------------*/

/**
 * Horizontal results that snap card by card. Arrows page the rail and disable at either end; the
 * rail also scrolls by trackpad, touch, and Tab moving focus into view. Logical scroll math keeps
 * RTL correct.
 */
function CardCarousel({
  title,
  description,
  items: itemsProp,
  itemWidth = 224,
  aspect = 4 / 3,
  onSelect,
  renderItem,
  expectedCount,
  loading = false,
  streaming = false,
  empty,
  className,
  ...props
}: CardCarouselProps) {
  const items = React.useMemo(
    () => (itemsProp ?? []).filter((it) => it && typeof it.title === "string"),
    [itemsProp],
  )
  const railRef = React.useRef<HTMLUListElement>(null)
  const [edges, setEdges] = React.useState({ start: true, end: true })
  const pending = loading || (items.length === 0 && streaming)
  const reserved = Math.max(0, (expectedCount ?? (pending ? 4 : 0)) - items.length)
  const headingId = React.useId()

  const measure = React.useCallback(() => {
    const rail = railRef.current
    if (!rail) return
    // scrollLeft runs negative in RTL; the absolute value is the distance from the start edge.
    const offset = Math.abs(rail.scrollLeft)
    const max = rail.scrollWidth - rail.clientWidth
    setEdges({ start: offset <= 1, end: offset >= max - 1 })
  }, [])

  React.useLayoutEffect(() => {
    measure()
    const rail = railRef.current
    if (!rail) return
    const observer = new ResizeObserver(measure)
    observer.observe(rail)
    return () => observer.disconnect()
  }, [measure, items.length, reserved])

  const page = (direction: 1 | -1) => {
    const rail = railRef.current
    if (!rail) return
    const rtl = getComputedStyle(rail).direction === "rtl"
    const amount = Math.max(
      itemWidth,
      Math.floor(rail.clientWidth / (itemWidth + 12)) * (itemWidth + 12),
    )
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    rail.scrollBy({
      left: direction * amount * (rtl ? -1 : 1),
      behavior: reduce ? "auto" : "smooth",
    })
  }

  const scrollable = !(edges.start && edges.end)

  return (
    <section
      data-slot="card-carousel"
      aria-labelledby={title ? headingId : undefined}
      aria-roledescription="carousel"
      aria-busy={pending || streaming || undefined}
      className={cn("chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-3", className)}
      {...props}
    >
      {title || description || scrollable ? (
        <div className="flex items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {title ? (
              <h3 id={headingId} className="font-medium text-balance">
                {title}
              </h3>
            ) : null}
            {description ? (
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{description}</p>
            ) : null}
          </div>
          {scrollable ? (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label="Previous results"
                disabled={edges.start}
                onClick={() => page(-1)}
                className="pointer-coarse:size-11"
              >
                <ChevronLeftIcon className="rtl:rotate-180" />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label="Next results"
                disabled={edges.end}
                onClick={() => page(1)}
                className="pointer-coarse:size-11"
              >
                <ChevronRightIcon className="rtl:rotate-180" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!pending && items.length === 0 ? (
        <p className="bg-chatcn-inset rounded-chatcn-lg chatcn-text-13 text-chatcn-fg-subtle px-4 py-8 text-center">
          {empty ?? "No results to show."}
        </p>
      ) : (
        <ul
          ref={railRef}
          onScroll={measure}
          className={cn(
            "-mx-1 flex snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain px-1 pt-1 pb-2",
            "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          )}
        >
          {items.map((item, i) => (
            <li
              key={item.id}
              className={cn(
                // Relative so screen reader text inside a card stays in the rail and never
                // widens the page.
                "relative shrink-0 snap-start",
                // Only results that stream in reveal; a finished list appears at once.
                streaming && "motion-safe:animate-[chatcn-rise_200ms_var(--chatcn-ease-out-soft)]",
              )}
              style={{ width: itemWidth }}
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${items.length}${streaming ? "+" : ""}: ${item.title}`}
            >
              {renderItem ? (
                renderItem(item, i)
              ) : (
                <CarouselCard
                  item={item}
                  aspect={aspect}
                  onSelect={onSelect ? () => onSelect(item, i) : undefined}
                />
              )}
            </li>
          ))}
          {Array.from({ length: reserved }, (_, i) => (
            <li
              key={`r${i}`}
              aria-hidden="true"
              className="rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm shrink-0 snap-start overflow-hidden"
              style={{ width: itemWidth }}
            >
              <span
                className="bg-chatcn-fill block w-full"
                style={{ aspectRatio: String(aspect) }}
              />
              {/* The title, subtitle and facts line boxes of a real card, so arriving items do not grow the rail. */}
              <span className="flex flex-col gap-0.5 p-3">
                <span className="flex h-5 items-center">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-3/4" />
                </span>
                <span className="flex h-5 items-center">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-1/2" />
                </span>
                <span className="mt-1 flex h-4 items-center">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-2/3" />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export type { CardCarouselProps, CarouselItem }
export { CardCarousel }
