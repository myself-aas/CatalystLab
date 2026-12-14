"use client"

import * as React from "react"
import { LockKeyholeIcon, LockKeyholeOpenIcon } from "@/lib/chatcn-icons"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface SeedDiceProps extends Omit<React.ComponentProps<"div">, "children" | "onChange"> {
  seed: number
  onSeedChange: (seed: number) => void
  locked?: boolean
  onLockedChange?: (locked: boolean) => void
  /** Digits shown. Default 6. */
  digits?: number
  label?: string
}

// Face orientations of the cube: [rotateX, rotateY] that bring each face to the front.
const FACES: [number, number][] = [
  [0, 0],
  [0, -90],
  [0, 180],
  [0, 90],
  [-90, 0],
  [90, 0],
]
const PIPS: number[][] = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]]
const S = 18

/**
 * A seed you can roll. Press the die and it tumbles in three dimensions before landing on a face,
 * while every digit of the seed spins like a slot drum and stops left to right on the new number.
 * The lock keeps the seed: the die greys out and the digits stay put, so the next generation is
 * reproducible. Typing a seed still works; it is a number field underneath.
 */
function SeedDice({
  seed,
  onSeedChange,
  locked = false,
  onLockedChange,
  digits = 6,
  label = "Seed",
  className,
  ...props
}: SeedDiceProps) {
  const reduced = useReducedMotion()
  const cubeRef = React.useRef<HTMLSpanElement>(null)
  const turn = React.useRef<[number, number]>([0, 0])
  const strips = React.useRef<(HTMLSpanElement | null)[]>([])
  const prev = React.useRef(seed)
  const text = String(Math.abs(Math.trunc(seed)) % 10 ** digits).padStart(digits, "0")

  React.useLayoutEffect(() => {
    const before = String(Math.abs(Math.trunc(prev.current)) % 10 ** digits).padStart(digits, "0")
    prev.current = seed
    if (before === text) return
    strips.current.forEach((strip, i) => {
      if (!strip) return
      const to = Number(text[i])
      if (reduced) {
        strip.style.transform = `translateY(${-to * (100 / 30)}%)`
        return
      }
      const from = Number(before[i])
      // Each drum makes at least one full turn, the later digits a little more.
      const travel = 10 + to + (i > digits / 2 ? 10 : 0)
      strip
        .animate(
          [
            { transform: `translateY(${-from * (100 / 30)}%)` },
            { transform: `translateY(${-travel * (100 / 30)}%)` },
          ],
          { duration: 520 + i * 70, easing: MICRO_EASE.out },
        )
        .finished.then(() => {
          strip.style.transform = `translateY(${-to * (100 / 30)}%)`
        })
        .catch(() => {})
      strip.style.transform = `translateY(${-travel * (100 / 30)}%)`
    })
  }, [seed, text, digits, reduced])

  const roll = () => {
    if (locked) return
    const next = Math.floor(Math.random() * 10 ** digits)
    const face = FACES[Math.floor(Math.random() * FACES.length)] ?? [0, 0]
    const [x0, y0] = turn.current
    // Land on the chosen face, after two or three full tumbles.
    const x1 = x0 - (x0 % 360) + 720 + face[0]
    const y1 = y0 - (y0 % 360) + 540 + face[1]
    turn.current = [x1, y1]
    if (!reduced) {
      cubeRef.current?.animate(
        [
          { transform: `rotateX(${x0}deg) rotateY(${y0}deg)` },
          { transform: `rotateX(${x1}deg) rotateY(${y1}deg)` },
        ],
        { duration: 760, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", fill: "forwards" },
      )
    } else if (cubeRef.current) {
      cubeRef.current.style.transform = `rotateX(${x1}deg) rotateY(${y1}deg)`
    }
    onSeedChange(next)
  }

  return (
    <div
      data-slot="seed-dice"
      data-locked={locked ? "" : undefined}
      className={cn(
        "border-chatcn-border bg-chatcn-card rounded-chatcn-lg inline-flex h-10 items-center gap-2 border ps-1.5 pe-1",
        className,
      )}
      {...props}
    >
      <button
        type="button"
        aria-label="Roll a new seed"
        disabled={locked}
        onClick={roll}
        className="chatcn-focus hover:bg-chatcn-fill rounded-chatcn-md grid size-8 shrink-0 place-items-center transition-[background-color,opacity] duration-150 disabled:opacity-35"
      >
        <span className="[perspective:120px]" style={{ width: S, height: S }}>
          <span ref={cubeRef} className="relative block size-full [transform-style:preserve-3d]">
            {PIPS.map((pips, f) => (
              <span
                key={f}
                className="bg-chatcn-card border-chatcn-fg absolute inset-0 grid grid-cols-3 grid-rows-3 place-items-center rounded-[4px] border-[1.5px] p-[2px]"
                style={{ transform: faceTransform(f) }}
              >
                {Array.from({ length: 9 }, (_, cell) => (
                  <span
                    key={cell}
                    className={cn(
                      "size-[2.5px] rounded-full",
                      pips.includes(cell) ? "bg-chatcn-fg" : "",
                    )}
                  />
                ))}
              </span>
            ))}
          </span>
        </span>
      </button>
      <span className="text-chatcn-fg-subtle chatcn-text-12">{label}</span>
      <span
        role="img"
        aria-label={`${label} ${text}`}
        className={cn(
          "text-chatcn-fg chatcn-text-14 flex h-5 overflow-hidden font-mono leading-5 transition-colors duration-200",
          locked && "text-chatcn-fg-muted",
        )}
      >
        {text.split("").map((d, i) => (
          <span key={i} aria-hidden="true" className="relative h-5 w-[0.62em] overflow-hidden">
            <span
              ref={(el) => {
                strips.current[i] = el
              }}
              className="absolute inset-x-0 top-0 flex flex-col"
              style={{ transform: `translateY(${-Number(d) * (100 / 30)}%)` }}
            >
              {Array.from({ length: 30 }, (_, n) => (
                <span key={n} className="block h-5 text-center">
                  {n % 10}
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
      {onLockedChange ? (
        <button
          type="button"
          aria-pressed={locked}
          aria-label={locked ? "Unlock seed" : "Lock seed"}
          onClick={() => onLockedChange(!locked)}
          className={cn(
            "chatcn-focus rounded-chatcn-md grid size-8 shrink-0 place-items-center transition-colors duration-150",
            locked
              ? "text-chatcn-fg bg-chatcn-fill"
              : "text-chatcn-fg-subtle hover:bg-chatcn-fill hover:text-chatcn-fg",
          )}
        >
          {locked ? (
            <LockKeyholeIcon aria-hidden="true" className="size-3.5" />
          ) : (
            <LockKeyholeOpenIcon aria-hidden="true" className="size-3.5" />
          )}
        </button>
      ) : null}
    </div>
  )
}

function faceTransform(f: number) {
  const half = S / 2
  return [
    `translateZ(${half}px)`,
    `rotateY(90deg) translateZ(${half}px)`,
    `rotateY(180deg) translateZ(${half}px)`,
    `rotateY(-90deg) translateZ(${half}px)`,
    `rotateX(90deg) translateZ(${half}px)`,
    `rotateX(-90deg) translateZ(${half}px)`,
  ][f]
}

export type { SeedDiceProps }
export { SeedDice }
