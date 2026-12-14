"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type CoinTone = "blue" | "teal" | "purple" | "amber" | "green" | "red"

interface ModelCoinModel {
  id: string
  name: string
  /** The model's mark (your provider logo). Without one, the coin shows the name's initials. */
  mark?: React.ReactNode
  /** The coin's colour. Default: one picked from the id, so each model keeps its own. */
  tone?: CoinTone
}

const TONES: Record<CoinTone, string> = {
  blue: "bg-chatcn-blue-bg text-chatcn-blue ring-chatcn-blue-border",
  teal: "bg-chatcn-teal-bg text-[color-mix(in_oklab,var(--chatcn-teal)_94%,var(--chatcn-fg))] ring-chatcn-teal-border",
  purple: "bg-chatcn-purple-bg text-chatcn-purple ring-chatcn-purple-border",
  amber: "bg-chatcn-amber-bg text-chatcn-amber ring-chatcn-amber-border",
  green: "bg-chatcn-green-bg text-chatcn-green ring-chatcn-green-border",
  red: "bg-chatcn-red-bg text-chatcn-red ring-chatcn-red-border",
}

function toneOf(model: ModelCoinModel): CoinTone {
  if (model.tone) return model.tone
  const keys = Object.keys(TONES) as CoinTone[]
  let h = 0
  for (let i = 0; i < model.id.length; i++) h = (h * 31 + model.id.charCodeAt(i)) >>> 0
  return keys[h % keys.length] as CoinTone
}

interface ModelCoinProps extends Omit<React.ComponentProps<"button">, "children"> {
  model: ModelCoinModel
  /** Shown after the name, usually a chevron for the picker this opens. */
  trailing?: React.ReactNode
}

/**
 * The model in use, as a coin. Switch models and the coin flips on its vertical axis, the old
 * mark on its face and the new one on its back, while the name rolls over to the new one and the
 * chip eases to its new width. Use it as the trigger of any model picker: it only animates the
 * change. Under reduced motion the mark and name swap with a fade.
 */
function ModelCoin({ model, trailing, className, ...props }: ModelCoinProps) {
  const reduced = useReducedMotion()
  const [face, setFace] = React.useState(model)
  const [back, setBack] = React.useState<ModelCoinModel | null>(null)
  const coinRef = React.useRef<HTMLSpanElement>(null)
  const nameRef = React.useRef<HTMLSpanElement>(null)
  const width = React.useRef(0)

  if (model.id !== face.id && back?.id !== model.id) {
    // The new model goes on the back of the coin; the flip reveals it.
    setBack(model)
  }

  React.useLayoutEffect(() => {
    const coin = coinRef.current
    const name = nameRef.current
    if (!back || !coin || !name) return
    const from = width.current
    const to = name.scrollWidth
    if (reduced) {
      setFace(back)
      setBack(null)
      return
    }
    const flip = coin.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(180deg)" }], {
      duration: 520,
      easing: "cubic-bezier(0.65, 0, 0.35, 1)",
    })
    // The name rolls: the old one lifts away, the new one rises into its place.
    name.querySelector("[data-coin-name=in]")?.animate(
      [
        { transform: "translateY(70%)", opacity: 0, filter: "blur(2px)" },
        { transform: "none", opacity: 1, filter: "blur(0)" },
      ],
      { duration: 320, delay: 80, easing: MICRO_EASE.out, fill: "backwards" },
    )
    name.querySelector("[data-coin-name=out]")?.animate(
      [
        { transform: "none", opacity: 1, filter: "blur(0)" },
        { transform: "translateY(-70%)", opacity: 0, filter: "blur(2px)" },
      ],
      { duration: 240, easing: MICRO_EASE.out, fill: "forwards" },
    )
    if (from && from !== to) {
      name.animate([{ width: `${from}px` }, { width: `${to}px` }], {
        duration: 320,
        easing: MICRO_EASE.out,
      })
    }
    flip.finished
      .then(() => {
        setFace(back)
        setBack(null)
      })
      .catch(() => {})
    return () => flip.cancel()
  }, [back, reduced])

  React.useLayoutEffect(() => {
    width.current = nameRef.current?.scrollWidth ?? 0
  })

  const showing = back ?? face
  return (
    <button
      type="button"
      data-slot="model-coin"
      className={cn(
        "chatcn-focus text-chatcn-fg chatcn-text-13 hover:bg-chatcn-fill inline-flex h-8 items-center gap-2 rounded-full ps-1.5 pe-2.5 font-medium",
        "transition-colors duration-150",
        className,
      )}
      {...props}
    >
      <span className="relative size-5 shrink-0 [perspective:160px]">
        <span ref={coinRef} className="absolute inset-0 [transform-style:preserve-3d]">
          <Face model={face} />
          {back ? <Face model={back} flipped /> : null}
        </span>
      </span>
      <span ref={nameRef} className="relative inline-grid overflow-hidden whitespace-nowrap">
        <span key={showing.id} data-coin-name="in" className="col-start-1 row-start-1">
          {showing.name}
        </span>
        {back && !reduced ? (
          <span aria-hidden="true" data-coin-name="out" className="col-start-1 row-start-1">
            {face.name}
          </span>
        ) : null}
      </span>
      {trailing ? (
        <span className="text-chatcn-fg-subtle -ms-0.5 [&_svg]:size-3.5">{trailing}</span>
      ) : null}
    </button>
  )
}

function Face({ model, flipped }: { model: ModelCoinModel; flipped?: boolean }) {
  const initials = model.name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute inset-0 grid place-items-center rounded-full ring-1 [backface-visibility:hidden]",
        TONES[toneOf(model)],
        "chatcn-text-12 overflow-hidden font-semibold [&_svg]:size-3.5",
      )}
      style={flipped ? { transform: "rotateY(180deg)" } : undefined}
    >
      {model.mark ?? <span className="text-[9px] leading-none tracking-tight">{initials}</span>}
    </span>
  )
}

export type { CoinTone, ModelCoinModel, ModelCoinProps }
export { ModelCoin }
