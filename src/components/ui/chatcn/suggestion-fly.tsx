"use client"

import { MICRO_EASE } from "@/lib/chatcn-micro"

interface SuggestionFlyOptions {
  /** The suggestion that was picked: its label text, or the whole chip. */
  from: HTMLElement
  /** The composer's text field the prompt lands in. */
  to: HTMLElement
  /**
   * Called the moment the chip arrives: put the full prompt in the composer here. The field is
   * then unrolled from the start so the prompt reads as the chip opening up.
   */
  onLand: () => void
  /** Milliseconds for the flight. Default 460. */
  duration?: number
}

/**
 * Starter prompts that go somewhere. The picked suggestion's words lift off the list and travel
 * on an arc to where the composer's text begins, settling to the size of the text they are about
 * to become. As they land they give way to the full prompt, which unrolls across the field from
 * the start. The suggestion in the list dims while its copy is away. Under reduced motion the
 * prompt just appears.
 */
async function suggestionFly({ from, to, onLand, duration = 460 }: SuggestionFlyOptions) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  if (still) {
    onLand()
    return
  }
  const a = from.getBoundingClientRect()
  const field = getComputedStyle(to)
  const t = to.getBoundingClientRect()
  const tx = t.left + (Number.parseFloat(field.paddingInlineStart) || 0)
  const line = Number.parseFloat(field.lineHeight) || 24
  const ty = t.top + (Number.parseFloat(field.paddingTop) || 0) + line / 2

  // The scale the suggestion is drawn at (1, unless something above it is scaled): the copy flies
  // at the same size it left.
  const k0 = from.offsetWidth ? a.width / from.offsetWidth : 1
  const chip = from.cloneNode(true) as HTMLElement
  chip.removeAttribute("id")
  chip.setAttribute("aria-hidden", "true")
  chip.inert = true
  Object.assign(chip.style, {
    position: "fixed",
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${from.offsetWidth || a.width}px`,
    height: `${from.offsetHeight || a.height}px`,
    margin: "0",
    zIndex: "2147483000",
    pointerEvents: "none",
    transformOrigin: "0 0",
    transform: `scale(${k0})`,
  })
  document.body.appendChild(chip)
  from.animate(
    [
      { opacity: 1 },
      { opacity: 0.35, offset: 0.2 },
      { opacity: 0.35, offset: 0.8 },
      { opacity: 1 },
    ],
    {
      duration: duration + 300,
    },
  )

  const dx = tx - a.left - 10
  const dy = ty - (a.top + a.height / 2)
  const lift = Math.min(80, 20 + Math.abs(dy) * 0.25)
  const frames: Keyframe[] = []
  const N = 16
  for (let i = 0; i <= N; i++) {
    const p = i / N
    const k = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2
    const x = dx * k
    const y = dy * k - lift * 4 * k * (1 - k)
    frames.push({
      transform: `translate(${x}px, ${y}px) scale(${k0 * (1 + 0.04 * Math.sin(Math.PI * k))})`,
      opacity: k < 0.85 ? 1 : 1 - (k - 0.85) / 0.15,
      offset: p,
    })
  }
  try {
    await chip.animate(frames, { duration, easing: "linear", fill: "forwards" }).finished
  } catch {
    // Cancelled: land anyway.
  }
  chip.remove()
  onLand()
  // One frame for the new text to render, then unroll it from the start of the field.
  await new Promise((r) => requestAnimationFrame(() => r(null)))
  const rtl = field.direction === "rtl"
  to.animate(
    [{ clipPath: rtl ? "inset(0 0 0 100%)" : "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }],
    { duration: 420, easing: MICRO_EASE.out },
  )
}

export type { SuggestionFlyOptions }
export { suggestionFly }
