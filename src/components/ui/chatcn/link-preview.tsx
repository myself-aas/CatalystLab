"use client"

import * as React from "react"
import { ArrowUpRightIcon, GlobeIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type LinkPreviewState = "loading" | "ready" | "error"

interface LinkPreviewProps extends Omit<React.ComponentProps<"a">, "title" | "href"> {
  url: string
  title?: React.ReactNode
  description?: React.ReactNode
  /** Publisher name. Defaults to the domain. */
  siteName?: React.ReactNode
  /** Favicon URL. Falls back to a globe. */
  favicon?: string
  /** Open Graph image. Shown at 1.91:1 in the expanded variant. */
  image?: string
  imageAlt?: string
  /** `loading` shows a skeleton in the final layout. `error` falls back to a plain link. */
  state?: LinkPreviewState
  variant?: "compact" | "expanded"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function domainOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

function Favicon({ src, className }: { src?: string; className?: string }) {
  const [failed, setFailed] = React.useState(false)
  if (!src || failed) {
    return (
      <GlobeIcon
        aria-hidden="true"
        className={cn("text-chatcn-fg-subtle size-4 shrink-0", className)}
      />
    )
  }
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={16}
      height={16}
      onError={() => setFailed(true)}
      className={cn("rounded-chatcn-xs size-4 shrink-0 object-contain", className)}
    />
  )
}

/** Skeleton blocks are static: no shimmer, no pulse. They mirror the real layout exactly. */
function Bone({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("bg-chatcn-fill-hover block rounded-[4px]", className)}
    />
  )
}

function Arrow({ className }: { className?: string }) {
  return (
    <ArrowUpRightIcon
      aria-hidden="true"
      className={cn(
        "text-chatcn-fg-subtle size-3.5 shrink-0 rtl:-scale-x-100",
        // The arrow leans a pixel toward where the link goes while the card is hovered.
        "ease-chatcn-out transition-[color,translate] duration-150 motion-reduce:transition-colors",
        "group-hover/link:text-chatcn-fg group-hover/link:translate-x-px group-hover/link:-translate-y-px",
        "motion-reduce:group-hover/link:translate-none rtl:group-hover/link:-translate-x-px",
        className,
      )}
    />
  )
}

const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>

/* -------------------------------------------------------------------------------------------------
 * LinkPreview
 * -----------------------------------------------------------------------------------------------*/

function LinkPreview({
  url,
  title,
  description,
  siteName,
  favicon,
  image,
  imageAlt = "",
  state = "ready",
  variant = "compact",
  className,
  ...props
}: LinkPreviewProps) {
  const domain = domainOf(url)
  const [imageFailed, setImageFailed] = React.useState(false)
  const expanded = variant === "expanded"

  // An unfurl that failed is still a link. Show it plainly instead of an empty card.
  if (state === "error" || (state === "ready" && !title)) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        data-slot="link-preview"
        data-link-state="error"
        className={cn(
          "chatcn-focus rounded-chatcn-xs chatcn-text-14 text-chatcn-fg inline-flex max-w-full items-center gap-1.5",
          "decoration-chatcn-border-strong hover:decoration-chatcn-accent underline decoration-1 underline-offset-[0.22em]",
          "ease-chatcn-standard transition-[text-decoration-color] duration-150",
          className,
        )}
        {...props}
      >
        <Favicon src={favicon} className="no-underline" />
        <span className="truncate">{domain}</span>
        {NEW_TAB}
      </a>
    )
  }

  const loading = state === "loading"
  const showImage = expanded && image !== undefined && !imageFailed

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-slot="link-preview"
      data-link-state={state}
      data-variant={variant}
      aria-busy={loading || undefined}
      aria-label={loading ? `Loading preview for ${domain}` : undefined}
      className={cn(
        "group/link chatcn-focus bg-chatcn-card shadow-chatcn-xs text-chatcn-fg relative flex min-w-0 overflow-hidden",
        "ease-chatcn-standard transition-[box-shadow,background-color,scale] duration-150",
        // A large card presses less than a button: the same feel without the jolt.
        "active:scale-[0.985] active:duration-100 motion-reduce:active:scale-100",
        "[@media(hover:hover)_and_(pointer:fine)]:hover:shadow-chatcn-sm-hover [@media(hover:hover)_and_(pointer:fine)]:hover:bg-chatcn-bg-subtle",
        "forced-colors:outline-1 forced-colors:outline-solid",
        expanded
          ? "rounded-chatcn-lg w-full max-w-md flex-col"
          : "rounded-chatcn-md max-w-md items-center gap-2.5 py-2 ps-2.5 pe-3",
        className,
      )}
      {...props}
    >
      {expanded && (image !== undefined || loading) ? (
        <span className="bg-chatcn-fill relative block aspect-[1.91/1] w-full overflow-hidden">
          {showImage && !loading ? (
            <img
              src={image}
              alt={imageAlt}
              loading="lazy"
              ref={(el) => {
                // Already decoded (cache, or loaded before hydration): show it without a fade.
                if (el?.complete && el.naturalWidth > 0) el.setAttribute("data-loaded", "")
              }}
              onLoad={(event) => event.currentTarget.setAttribute("data-loaded", "")}
              onError={() => setImageFailed(true)}
              // Arrives inside the reserved 1.91:1 box with a short fade, so nothing moves.
              className="ease-chatcn-out size-full object-cover opacity-0 transition-opacity duration-200 data-[loaded]:opacity-100"
            />
          ) : null}
          <span
            aria-hidden="true"
            className="bg-chatcn-alpha-300 pointer-events-none absolute inset-x-0 bottom-0 h-px"
          />
        </span>
      ) : null}

      {expanded ? (
        <span className="flex min-w-0 flex-col gap-1 p-3">
          <span className="chatcn-text-12 text-chatcn-fg-subtle flex items-center gap-1.5">
            {loading ? <Bone className="size-4" /> : <Favicon src={favicon} />}
            {loading ? (
              <Bone className="h-3 w-24" />
            ) : (
              <span className="truncate">{siteName ?? domain}</span>
            )}
            {loading ? null : <Arrow className="ms-auto" />}
          </span>
          {loading ? (
            <span className="flex flex-col gap-1.5 py-0.5">
              <Bone className="h-3.5 w-11/12" />
              <Bone className="h-3 w-full" />
              <Bone className="h-3 w-2/3" />
            </span>
          ) : (
            <>
              <span className="chatcn-text-14 line-clamp-2 font-medium text-pretty">{title}</span>
              {description ? (
                <span className="chatcn-text-13 text-chatcn-fg-muted line-clamp-2 text-pretty">
                  {description}
                </span>
              ) : null}
            </>
          )}
        </span>
      ) : (
        <>
          {loading ? <Bone className="size-4" /> : <Favicon src={favicon} />}
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            {loading ? (
              <>
                <Bone className="h-3.5 w-40" />
                <Bone className="h-3 w-16" />
              </>
            ) : (
              <>
                <span className="chatcn-text-13 min-w-0 truncate font-medium">{title}</span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">{domain}</span>
              </>
            )}
          </span>
        </>
      )}

      {loading || expanded ? null : <Arrow />}
      {NEW_TAB}
    </a>
  )
}

export type { LinkPreviewProps, LinkPreviewState }
export { LinkPreview }
