"use client"

import { MICRO_EASE } from "@/lib/chatcn-micro"

interface SendMorphOptions {
  /** The composer's text field (textarea or contenteditable) the message leaves from. */
  from: HTMLElement
  /** The sent bubble, already rendered in the thread. It stays hidden until the text lands. */
  to: HTMLElement
  /** The message text. */
  text: string
  /** Milliseconds. Default 420. */
  duration?: number
}

/**
 * Sends a message the way it feels: the words leave the composer and travel into the bubble they
 * become, while the box around them grows from nothing into the bubble's own fill and corners.
 * The text is laid out at the bubble's width from the first frame, so lines never rewrap in
 * flight. Render the bubble first (it is hidden while the morph runs), then call this. Resolves
 * when the bubble is showing. Under reduced motion it shows the bubble at once.
 */
async function sendMorph({ from, to, text, duration = 420 }: SendMorphOptions): Promise<void> {
  if (typeof window === "undefined") return
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  const end = to.getBoundingClientRect()
  if (still || !end.width) return
  const look = getComputedStyle(to)
  const field = getComputedStyle(from)
  const padTop = Number.parseFloat(look.paddingTop) || 0
  const padStart = Number.parseFloat(look.paddingInlineStart) || 0
  const start = textStart(from)

  const ghost = document.createElement("div")
  ghost.setAttribute("aria-hidden", "true")
  ghost.className = "pointer-events-none fixed z-[2147483000] overflow-hidden"
  ghost.style.boxSizing = "border-box"
  ghost.style.padding = look.padding
  ghost.style.font = look.font
  ghost.style.letterSpacing = look.letterSpacing
  ghost.style.color = look.color
  ghost.style.whiteSpace = "pre-wrap"
  ghost.style.overflowWrap = "anywhere"
  ghost.style.width = `${end.width}px`
  ghost.style.height = `${end.height}px`
  ghost.style.left = `${end.left}px`
  ghost.style.top = `${end.top}px`
  ghost.style.transformOrigin = "0 0"
  ghost.textContent = text
  document.body.appendChild(ghost)

  // The box starts where the first line of text sat in the composer, as a hairline of the bubble,
  // and the text inside starts exactly over the composer's text.
  const dx = start.left - padStart - end.left
  const dy = start.top - padTop - end.top
  const sx = Math.max(0.2, Math.min(1, start.width / Math.max(1, end.width - padStart * 2)))
  const radius = look.borderRadius
  const bg = look.backgroundColor
  const fieldColor = field.color

  to.style.opacity = "0"
  const box = ghost.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px)`,
        clipPath: `inset(0 ${(1 - sx) * 100}% ${Math.max(0, end.height - padTop - start.height)}px 0 round ${radius})`,
        backgroundColor: "transparent",
        color: fieldColor,
      },
      {
        offset: 0.35,
        backgroundColor: bg,
      },
      {
        transform: "translate(0px, 0px)",
        clipPath: `inset(0 0% 0px 0 round ${radius})`,
        backgroundColor: bg,
        color: look.color,
      },
    ],
    { duration, easing: MICRO_EASE.out, fill: "forwards" },
  )
  try {
    await box.finished
  } catch {
    // Cancelled: fall through and show the bubble.
  }
  to.style.opacity = ""
  ghost.remove()
}

/** Where the text begins inside a text field: its content box, one line tall. */
function textStart(el: HTMLElement): { left: number; top: number; width: number; height: number } {
  const r = el.getBoundingClientRect()
  const s = getComputedStyle(el)
  const line = Number.parseFloat(s.lineHeight) || Number.parseFloat(s.fontSize) * 1.5 || 20
  const left =
    r.left +
    (Number.parseFloat(s.paddingInlineStart) || 0) +
    (Number.parseFloat(s.borderLeftWidth) || 0)
  const top =
    r.top + (Number.parseFloat(s.paddingTop) || 0) + (Number.parseFloat(s.borderTopWidth) || 0)
  const width =
    r.width -
    (Number.parseFloat(s.paddingInlineStart) || 0) -
    (Number.parseFloat(s.paddingInlineEnd) || 0)
  return { left, top, width, height: line }
}

export type { SendMorphOptions }
export { sendMorph }
