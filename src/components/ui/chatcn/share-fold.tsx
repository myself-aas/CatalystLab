"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface ShareFoldProps extends Omit<React.ComponentProps<"div">, "children" | "title"> {
  title: string
  /** A line or two of the conversation, shown on the card. */
  excerpt: string
  /** The share link once made. Setting it plays the fold. */
  url?: string | null
  /** Makes the link (and copies it). */
  onShare: () => void
  /** Back to the card. */
  onReset?: () => void
}

/**
 * Sharing as folding a note. The conversation sits as a small card; press Share and the card
 * folds in half like a letter, its top half turning down over the bottom, then the folded note
 * shrinks into the link it became, copied and ready to paste. The fold is the moment the
 * conversation leaves your hands; the link stays as the receipt.
 */
function ShareFold({
  title,
  excerpt,
  url = null,
  onShare,
  onReset,
  className,
  ...props
}: ShareFoldProps) {
  const reduced = useReducedMotion()
  const cardRef = React.useRef<HTMLDivElement>(null)
  const topRef = React.useRef<HTMLDivElement>(null)
  const [stage, setStage] = React.useState<"card" | "folding" | "link">(url ? "link" : "card")
  const seen = React.useRef(url)

  React.useLayoutEffect(() => {
    const was = seen.current
    seen.current = url
    if (!url) {
      setStage("card")
      return
    }
    if (was || reduced) {
      setStage("link")
      return
    }
    setStage("folding")
    const top = topRef.current
    const card = cardRef.current
    if (!top || !card) return
    const fold = top.animate([{ transform: "rotateX(0deg)" }, { transform: "rotateX(-180deg)" }], {
      duration: 380,
      easing: "cubic-bezier(0.65, 0, 0.35, 1)",
      fill: "forwards",
    })
    const shrink = card.animate(
      [
        { transform: "none", opacity: 1, offset: 0 },
        { transform: "none", opacity: 1, offset: 0.55 },
        { transform: "translateY(6px) scale(0.5, 0.32)", opacity: 1, offset: 0.88 },
        { transform: "translateY(8px) scale(0.46, 0.28)", opacity: 0, offset: 1 },
      ],
      { duration: 600, easing: MICRO_EASE.inOut, fill: "forwards" },
    )
    shrink.finished.then(() => setStage("link")).catch(() => {})
    return () => {
      fold.cancel()
      shrink.cancel()
    }
  }, [url, reduced])

  const lines = (
    <div className="flex flex-col gap-1.5 p-4">
      <span className="text-chatcn-fg chatcn-text-14 truncate font-medium">{title}</span>
      <span className="text-chatcn-fg-muted chatcn-text-13 line-clamp-3 text-pretty">
        {excerpt}
      </span>
    </div>
  )

  return (
    <div
      data-slot="share-fold"
      data-stage={stage}
      className={cn("flex flex-col items-start gap-3", className)}
      {...props}
    >
      {stage !== "link" ? (
        // Keyed apart from the link, so the shrink's held end state never lands on the link.
        <div key="card" ref={cardRef} className="w-full max-w-xs origin-center [perspective:700px]">
          <div className="relative h-36">
            {/* The bottom half stays; the top half folds down over it. */}
            <div className="bg-chatcn-card border-chatcn-border rounded-chatcn-xl absolute inset-0 overflow-hidden border [clip-path:inset(50%_0_0_0)]">
              {lines}
            </div>
            <div
              ref={topRef}
              className="absolute inset-x-0 top-0 h-1/2 origin-bottom [transform-style:preserve-3d]"
            >
              <div className="bg-chatcn-card border-chatcn-border rounded-t-chatcn-xl absolute inset-0 h-[200%] overflow-hidden border [backface-visibility:hidden] [clip-path:inset(0_0_50%_0)]">
                {lines}
              </div>
              {/* The flap's back carries the link, so folding the card reveals what it became. */}
              <div className="bg-chatcn-bg-subtle border-chatcn-border rounded-b-chatcn-xl text-chatcn-fg-muted chatcn-text-13 absolute inset-0 flex [transform:rotateX(180deg)] items-center gap-2 border px-4 font-mono [backface-visibility:hidden]">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="text-chatcn-green size-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4.5 12.75L7.73 15.98A2.5 2.5 0 0 0 11.27 15.98L19.75 7.5" />
                </svg>
                <span className="truncate">{url ? url.replace(/^https?:\/\//, "") : ""}</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          key="link"
          role="status"
          className="border-chatcn-border bg-chatcn-card shadow-chatcn-sm chatcn-text-13 rounded-chatcn-lg inline-flex h-10 max-w-full items-center gap-2 border ps-3 pe-1 motion-safe:animate-[chatcn-swap_260ms_var(--chatcn-ease-out)]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="text-chatcn-green size-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4.5 12.75L7.73 15.98A2.5 2.5 0 0 0 11.27 15.98L19.75 7.5" />
          </svg>
          <span className="text-chatcn-fg truncate font-mono">
            {url?.replace(/^https?:\/\//, "")}
          </span>
          <span className="text-chatcn-fg-subtle shrink-0">Copied</span>
          {onReset ? (
            <button
              type="button"
              onClick={onReset}
              className="chatcn-focus text-chatcn-fg-muted hover:bg-chatcn-fill hover:text-chatcn-fg chatcn-text-12 rounded-chatcn-md h-8 px-3 transition-colors duration-150"
            >
              Done
            </button>
          ) : null}
        </div>
      )}
      {stage === "card" ? (
        <button
          type="button"
          onClick={onShare}
          className="chatcn-focus bg-chatcn-primary text-chatcn-primary-fg hover:bg-chatcn-primary-hover rounded-chatcn-md chatcn-text-13 h-8 px-3 font-medium transition-[background-color,scale] duration-150 active:scale-[0.97]"
        >
          Share conversation
        </button>
      ) : null}
    </div>
  )
}

export type { ShareFoldProps }
export { ShareFold }
