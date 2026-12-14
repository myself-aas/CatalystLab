"use client"

import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { MapPinIcon, NavigationIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

// Separated facts: each fact carries its dot in the gap before it, and the row clips the dot of
// whichever fact starts a line, so a wrapped row never starts or ends on a separator.
const factRow = "flex flex-wrap overflow-hidden gap-x-3"
const fact =
  "relative -ms-3 ps-3 before:absolute before:start-0 before:w-3 before:text-center before:text-chatcn-fg-subtle before:content-['·']"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface MapPlaceholderProps extends Omit<React.ComponentProps<"div">, "children"> {
  name?: string
  address?: string
  lat?: number
  lng?: number
  /** Short facts joined with dots: "1.2 km away", "Open until 23:00". */
  meta?: string[]
  /** A static map image. Without one, a monochrome street pattern stands in. */
  src?: string
  /** Render your own map (an embed or a map library) in the frame. */
  mapSlot?: React.ReactNode
  /** Directions link. Defaults to an OpenStreetMap search for the coordinates or address. */
  directionsHref?: string | false
  /** Map frame height in px. */
  height?: number
  loading?: boolean
  streaming?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * The pattern: streets, a park and water drawn from a seed, so one place always looks the same.
 * -----------------------------------------------------------------------------------------------*/

function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const W = 480
const H = 240

function StreetPattern({ seed }: { seed: number }) {
  const shapes = React.useMemo(() => {
    const rand = seeded(seed)
    const angle = rand() * 40 - 20
    const spacingX = 34 + rand() * 18
    const spacingY = 30 + rand() * 16
    const minor: string[] = []
    for (let x = -W; x < W * 2; x += spacingX) minor.push(`M${x},${-H}V${H * 2}`)
    for (let y = -H; y < H * 2; y += spacingY) minor.push(`M${-W},${y}H${W * 2}`)
    // Two arterials that cross near, but not at, the pin.
    const a1 = H / 2 + (rand() - 0.5) * 70
    const a2 = W / 2 + (rand() - 0.5) * 140
    const major = [
      `M${-40},${a1 + 30} C${W * 0.3},${a1 - 10} ${W * 0.6},${a1 + 24} ${W + 40},${a1 - 18}`,
      `M${a2 - 30},${-40} C${a2 + 10},${H * 0.35} ${a2 - 24},${H * 0.65} ${a2 + 16},${H + 40}`,
    ]
    const waterTop = rand() > 0.5
    const wy = waterTop ? 18 + rand() * 20 : H - 18 - rand() * 20
    const water = waterTop
      ? `M-10,-10H${W + 10}V${wy}C${W * 0.75},${wy + 26} ${W * 0.45},${wy - 18} ${W * 0.2},${wy + 14}S-10,${wy + 6} -10,${wy}Z`
      : `M-10,${H + 10}H${W + 10}V${wy}C${W * 0.75},${wy - 26} ${W * 0.45},${wy + 18} ${W * 0.2},${wy - 14}S-10,${wy - 6} -10,${wy}Z`
    const park = {
      x: rand() > 0.5 ? W * 0.08 + rand() * 40 : W * 0.68 + rand() * 40,
      y: H * 0.28 + rand() * 40,
      w: 70 + rand() * 40,
      h: 46 + rand() * 24,
    }
    return { angle, minor: minor.join(""), major, water, park }
  }, [seed])

  const patternId = React.useId()
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
    >
      <defs>
        <pattern id={patternId} patternUnits="userSpaceOnUse" width="6" height="6">
          <circle cx="3" cy="3" r="0.8" fill="var(--chatcn-gray-600)" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="var(--chatcn-gray-200)" />
      <g transform={`rotate(${shapes.angle} ${W / 2} ${H / 2})`}>
        <path d={shapes.minor} stroke="var(--chatcn-card)" strokeWidth="2.5" fill="none" />
        <rect
          x={shapes.park.x}
          y={shapes.park.y}
          width={shapes.park.w}
          height={shapes.park.h}
          rx="6"
          fill="var(--chatcn-gray-300)"
        />
        <rect
          x={shapes.park.x}
          y={shapes.park.y}
          width={shapes.park.w}
          height={shapes.park.h}
          rx="6"
          fill={`url(#${patternId})`}
          opacity="0.6"
        />
      </g>
      <path d={shapes.water} fill="var(--chatcn-gray-400)" />
      {shapes.major.map((d) => (
        <g key={d}>
          <path
            d={d}
            stroke="var(--chatcn-gray-400)"
            strokeWidth="9"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d={d}
            stroke="var(--chatcn-card)"
            strokeWidth="6"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      ))}
    </svg>
  )
}

/** The place marker: an ink dot with a surface ring over a quiet accuracy halo. No pulsing. */
function Pin() {
  return (
    <span
      aria-hidden="true"
      className="absolute start-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2"
    >
      <span className="bg-chatcn-fg/10 absolute -inset-5 rounded-full" />
      <span className="bg-chatcn-fg shadow-chatcn-md relative grid size-7 place-items-center rounded-full ring-2 ring-[var(--chatcn-card)]">
        <MapPinIcon className="text-chatcn-bg size-3.5" />
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * MapPlaceholder
 * -----------------------------------------------------------------------------------------------*/

function formatCoord(lat: number, lng: number) {
  const f = (v: number, pos: string, neg: string) =>
    `${Math.abs(v).toFixed(4)}°${v >= 0 ? pos : neg}`
  return `${f(lat, "N", "S")}, ${f(lng, "E", "W")}`
}

/**
 * A location card: map frame on top, place details and actions below. Pass `src` for a static
 * map image or `mapSlot` for a live map; otherwise a street pattern seeded from the coordinates
 * stands in, so the card never waits on a map provider.
 */
function MapPlaceholder({
  name,
  address,
  lat,
  lng,
  meta,
  src,
  mapSlot,
  directionsHref,
  height = 168,
  loading = false,
  streaming = false,
  className,
  ...props
}: MapPlaceholderProps) {
  const hasCoords = typeof lat === "number" && typeof lng === "number"
  const pending = loading || (!name && streaming)
  const seed = hash(
    hasCoords ? `${lat.toFixed(3)},${lng.toFixed(3)}` : (address ?? name ?? "chatcn"),
  )
  const [imgState, setImgState] = React.useState<"loading" | "loaded" | "error">("loading")
  const href =
    directionsHref === false
      ? undefined
      : (directionsHref ??
        (hasCoords
          ? `https://www.openstreetmap.org/directions?to=${lat},${lng}`
          : address
            ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`
            : undefined))

  return (
    <div
      data-slot="map-placeholder"
      aria-busy={pending || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col overflow-hidden",
        className,
      )}
      {...props}
    >
      <div
        className="bg-chatcn-fill relative w-full overflow-hidden"
        style={{ height }}
        role="img"
        aria-label={
          pending
            ? "Loading map"
            : `Map of ${name ?? address ?? "the location"}${hasCoords ? `, ${formatCoord(lat, lng)}` : ""}`
        }
      >
        {pending ? null : mapSlot ? (
          mapSlot
        ) : (
          <>
            <StreetPattern seed={seed} />
            {src && imgState !== "error" ? (
              <img
                src={src}
                alt=""
                onLoad={() => setImgState("loaded")}
                onError={() => setImgState("error")}
                className={cn(
                  "absolute inset-0 size-full object-cover grayscale",
                  "ease-chatcn-out transition-opacity duration-200",
                  imgState === "loaded" ? "opacity-100" : "opacity-0",
                )}
              />
            ) : null}
            <Pin />
            {hasCoords ? (
              // Coordinates sit where a map's attribution would.
              <span
                aria-hidden="true"
                className="bg-chatcn-card/85 text-chatcn-fg-subtle chatcn-text-12 rounded-chatcn-xs absolute end-2 bottom-2 px-1.5 py-0.5 font-mono whitespace-nowrap tabular-nums"
              >
                {formatCoord(lat, lng)}
              </span>
            ) : null}
          </>
        )}
      </div>

      <div className="flex flex-col gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          {pending ? (
            <>
              <span
                aria-hidden="true"
                className="bg-chatcn-fill rounded-chatcn-xs my-1 h-3.5 w-40"
              />
              <span aria-hidden="true" className="bg-chatcn-fill rounded-chatcn-xs my-1 h-3 w-56" />
            </>
          ) : (
            <>
              <span className="font-medium text-balance">{name ?? address}</span>
              {address && name ? (
                <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">{address}</span>
              ) : null}
            </>
          )}
          {meta && meta.length > 0 ? (
            <span className={cn(factRow, "chatcn-text-12 text-chatcn-fg-subtle mt-1")}>
              {meta.map((m) => (
                <span key={m} className={fact}>
                  {m}
                </span>
              ))}
            </span>
          ) : null}
        </div>

        {!pending && (href || address || hasCoords) ? (
          <div className="flex items-center gap-2">
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer noopener"
                className={cn(
                  buttonVariants({ variant: "solid", size: "sm" }),
                  "pointer-coarse:h-11",
                )}
              >
                <NavigationIcon />
                Directions
              </a>
            ) : null}
            {address ? (
              <CopyButton
                size="sm"
                variant="outline"
                value={address}
                label="Copy address"
                className="pointer-coarse:h-11"
              >
                Copy address
              </CopyButton>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export type { MapPlaceholderProps }
export { MapPlaceholder }
