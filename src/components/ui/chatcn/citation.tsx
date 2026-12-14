"use client"

import { PreviewCard } from "@base-ui/react/preview-card"
import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { getSourceDomain, type Source, SourceTile } from "@/components/ui/chatcn/sources"
import { ExternalLinkIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

interface CitationSource extends Source {
  /** The exact passage that supports the claim. Highlighted inside `snippet` when found there. */
  quote?: string
}

interface CitationProps extends Omit<React.ComponentProps<"a">, "href" | "children"> {
  /** The number shown, matching the position in `Sources`. */
  index: number
  source: CitationSource
  /** `inline` is a small pill on the baseline; `superscript` is a raised number. */
  variant?: "inline" | "superscript"
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/** Splits the snippet around the quote so the supporting passage can be highlighted. */
function highlight(snippet: string, quote?: string): React.ReactNode {
  if (!quote) return snippet
  const at = snippet.toLowerCase().indexOf(quote.toLowerCase())
  if (at < 0) return snippet
  return (
    <>
      {snippet.slice(0, at)}
      <mark className="bg-chatcn-fill-active text-chatcn-fg rounded-chatcn-xs box-decoration-clone px-0.5 py-px">
        {snippet.slice(at, at + quote.length)}
      </mark>
      {snippet.slice(at + quote.length)}
    </>
  )
}

function useCoarsePointer() {
  const [coarse, setCoarse] = React.useState(false)
  React.useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)")
    const update = () => setCoarse(mq.matches)
    update()
    mq.addEventListener("change", update)
    return () => mq.removeEventListener("change", update)
  }, [])
  return coarse
}

/**
 * An inline numbered source. Hover or focus opens a card with the title, the site and the
 * supporting excerpt highlighted. Pointer opens animate (180 ms from the pill); keyboard focus
 * opens instantly. On touch, the first tap opens the card instead of leaving the page.
 */
function Citation({
  index,
  source,
  variant = "inline",
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  onClick,
  ...props
}: CitationProps) {
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }
  const coarse = useCoarsePointer()
  const domain = source.domain ?? getSourceDomain(source.url)
  const title = source.title ?? domain

  const trigger = (
    <PreviewCard.Trigger
      href={source.url}
      target="_blank"
      rel="noreferrer"
      delay={200}
      closeDelay={100}
      aria-label={`Source ${index}: ${title}`}
      data-slot="citation"
      data-variant={variant}
      onClick={(event) => {
        onClick?.(event)
        if (coarse && !open) {
          event.preventDefault()
          setOpen(true)
        }
      }}
      className={cn(
        "chatcn-focus relative tabular-nums no-underline select-none",
        "ease-chatcn-standard transition-[color,background-color] duration-150",
        // Extends the hit area to 24 px without changing the line box.
        "after:absolute after:-inset-1 after:content-[''] pointer-coarse:after:-inset-3",
        variant === "inline"
          ? cn(
              "rounded-chatcn-xs bg-chatcn-fill text-chatcn-fg-muted ms-1 inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center px-1",
              "chatcn-text-12 relative -top-px align-baseline leading-none font-medium",
              "hover:bg-chatcn-fill-active hover:text-chatcn-fg data-[popup-open]:bg-chatcn-fill-active data-[popup-open]:text-chatcn-fg",
            )
          : cn(
              "rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-subtle ms-px px-px leading-none font-medium",
              "hover:text-chatcn-fg data-[popup-open]:text-chatcn-fg",
            ),
        className,
      )}
      {...props}
    >
      {index}
    </PreviewCard.Trigger>
  )

  return (
    <PreviewCard.Root open={open} onOpenChange={setOpen}>
      {variant === "superscript" ? <sup className="top-[-0.4em]">{trigger}</sup> : trigger}
      <PreviewCard.Portal>
        <PreviewCard.Positioner side="top" sideOffset={6} collisionPadding={8} className="z-50">
          <PreviewCard.Popup
            data-slot="citation-card"
            className={cn(
              "rounded-chatcn-lg bg-chatcn-surface shadow-chatcn-md w-80 max-w-[calc(100vw-1rem)] origin-(--transform-origin) p-3",
              "ease-chatcn-out transition-[opacity,scale] duration-180",
              "data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
              "data-[ending-style]:scale-98 data-[ending-style]:opacity-0 data-[ending-style]:duration-140",
              // Opened by keyboard focus: no animation.
              "data-[instant]:transition-none motion-reduce:transition-opacity",
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <SourceTile source={source} className="size-4" />
              <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 flex-1 truncate">
                {domain}
              </span>
              <span className="chatcn-text-12 text-chatcn-fg-subtle font-medium tabular-nums">
                {index}
              </span>
            </div>
            <p className="chatcn-text-14 text-chatcn-fg mt-2 line-clamp-2 font-medium text-balance">
              {title}
            </p>
            {source.snippet ? (
              <p className="chatcn-text-13 text-chatcn-fg-muted mt-1 line-clamp-4 text-pretty">
                {highlight(source.snippet, source.quote)}
              </p>
            ) : null}
            <div className="border-chatcn-border -mx-1.5 mt-3 -mb-1.5 flex items-center gap-1 border-t pt-1.5">
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: "ghost", size: "xs" }), "me-auto")}
              >
                <ExternalLinkIcon />
                Open source
              </a>
              <CopyButton value={source.url} label="Copy link" size="icon-xs" />
            </div>
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  )
}

export type { CitationProps, CitationSource }
export { Citation }
