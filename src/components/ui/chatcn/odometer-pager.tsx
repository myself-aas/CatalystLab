"use client"

import * as React from "react"
import { createFrameLoop, useFitScale, useFrameLoop, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface OdometerPagerProps extends Omit<React.ComponentProps<"nav">, "children" | "onChange"> {
  page: number
  pageCount: number
  onPageChange: (page: number) => void
  /** Shows a "Go to" field after the pager. Default true. */
  goTo?: boolean
}

const BTN = 36
const ELL = 20
const GAP = 2
const STEP = 28
const SLOTS = (() => {
  const w = [BTN, ELL, BTN, BTN, BTN, ELL, BTN]
  let x = BTN + 6
  return w.map((wd) => {
    const s = { x, w: wd }
    x += wd + GAP
    return s
  })
})()
const PAGER_W = (SLOTS[6]?.x ?? 0) + BTN + 6 + BTN
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Pagination whose page numbers are an odometer. Jump far, by typing a page or clicking the end,
 * and the three middle numbers roll past like wheels, staggered left to right, blurred by their own
 * speed, settling a hair past the mark and back. The dark pill stretches toward the new page, its
 * leading edge first, and squashes with the reel it rides on; the numbers inside it are a second,
 * white copy clipped to the pill, so they invert cleanly as it passes over.
 */
function OdometerPager({
  page,
  pageCount,
  onPageChange,
  goTo = true,
  className,
  ...props
}: OdometerPagerProps) {
  const reduced = useReducedMotion()
  const loopRef = useFrameLoop()
  const boxRef = React.useRef<HTMLDivElement>(null)
  const scale = useFitScale(boxRef, PAGER_W)
  const uid = React.useId().replace(/:/g, "")
  const N = Math.max(1, pageCount)
  const winFor = React.useCallback(
    (p: number, a: number) =>
      p >= a && p <= a + 2 && p !== 1 && p !== N
        ? a
        : Math.min(Math.max(2, N - 3), Math.max(2, p - 1)),
    [N],
  )
  const slotOf = (p: number, a: number) => (p === 1 ? 0 : p === N ? 6 : 2 + (p - a))
  const st = React.useRef({ page, a: winFor(page, 2) })
  const [win, setWin] = React.useState(st.current.a)
  const [draft, setDraft] = React.useState("")
  const pillRef = React.useRef<HTMLDivElement>(null)
  const invRef = React.useRef<HTMLDivElement>(null)
  const reelRefs = React.useRef<(HTMLElement | null)[]>([])
  const ellRefs = React.useRef<(HTMLElement | null)[]>([])
  const blurRefs = React.useRef<(SVGFEGaussianBlurElement | null)[]>([])

  // The window of three middle pages follows the page.
  React.useEffect(() => {
    const s = st.current
    s.a = winFor(page, s.a)
    s.page = page
    setWin(s.a)
  }, [page, winFor])

  React.useEffect(() => {
    const s = st.current
    const reels = [0, 1, 2].map((j) => ({
      v: s.a + j,
      from: s.a + j,
      to: s.a + j,
      t0: 0,
      dur: 1,
      last: s.a + j,
    }))
    const start = SLOTS[slotOf(s.page, s.a)] ?? { x: 0 }
    const pill = { L: start.x, R: start.x + BTN, vL: 0, vR: 0, sy: 0, vsy: 0 }
    const ell = [1, 1]
    let last = performance.now()
    const tick = (now: number): boolean => {
      const dt = Math.min(1 / 30, (now - last) / 1000)
      last = now
      let speed = 0
      reels.forEach((r, j) => {
        const want = s.a + j
        if (want !== r.to) {
          const dist = Math.abs(want - r.v)
          r.from = r.v
          r.to = want
          r.t0 = now + j * 55
          r.dur = reduced ? 1 : dist > 1.5 ? 620 + Math.min(14, dist) * 26 : 420
        }
        const t = Math.max(0, Math.min(1, (now - r.t0) / r.dur))
        const sign = Math.sign(r.to - r.from)
        // Ease through, then settle a hair past the mark and back.
        const bump =
          t > 0.72 && !reduced ? Math.sin(((t - 0.72) / 0.28) * Math.PI) * 0.14 * sign : 0
        r.v = r.from + (r.to - r.from) * easeInOut(t) + bump
        const vel = Math.abs(r.v - r.last) / Math.max(dt, 1e-3)
        r.last = r.v
        if (j === slotOf(s.page, s.a) - 2) speed = vel
        blurRefs.current[j]?.setAttribute(
          "stdDeviation",
          `0 ${Math.min(3.2, vel * STEP * 0.0042).toFixed(2)}`,
        )
        const base = Math.floor(r.v + 0.5)
        const frac = r.v - base
        for (const layer of [0, 9]) {
          for (let k = 0; k < 3; k++) {
            const el = reelRefs.current[layer + j * 3 + k]
            if (!el) continue
            const n = base + k - 1
            const txt = n >= 1 && n <= N ? String(n) : ""
            if (el.textContent !== txt) el.textContent = txt
            el.style.transform = `translateY(${((k - 1 - frac) * STEP).toFixed(2)}px)`
          }
        }
      })
      // The ellipses fade when there is no gap to stand for.
      ;[s.a > 2 ? 1 : 0, s.a + 2 < N - 1 ? 1 : 0].forEach((v, i) => {
        ell[i] = (ell[i] ?? 1) + (v - (ell[i] ?? 1)) * Math.min(1, dt * 14)
        for (const layer of [0, 2]) {
          const el = ellRefs.current[layer + i]
          if (el) el.style.opacity = (ell[i] ?? 1).toFixed(3)
        }
      })
      // The pill: a stiff leading edge, a soft trailing one, squashed by the reel's speed.
      const slot = SLOTS[slotOf(s.page, s.a)] ?? { x: 0 }
      const tl = slot.x
      const tr = slot.x + BTN
      if (reduced) {
        pill.L = tl
        pill.R = tr
      } else {
        const right = tr > pill.R + 0.5 ? true : tl < pill.L - 0.5 ? false : null
        const kL: [number, number] = right === false ? [600, 32] : [180, 23]
        const kR: [number, number] = right === true ? [600, 32] : [180, 23]
        const sy = Math.min(0.42, speed * 0.022)
        for (let n = 0; n < 4; n++) {
          const h = dt / 4
          pill.vL += (-kL[0] * (pill.L - tl) - kL[1] * pill.vL) * h
          pill.L += pill.vL * h
          pill.vR += (-kR[0] * (pill.R - tr) - kR[1] * pill.vR) * h
          pill.R += pill.vR * h
          pill.vsy += (-420 * (pill.sy - sy) - 22 * pill.vsy) * h
          pill.sy += pill.vsy * h
        }
      }
      const w = pill.R - pill.L
      const ph = BTN * (1 + pill.sy) * Math.min(1, Math.max(0.82, (BTN / w) ** 0.25))
      const pw = w * (1 - pill.sy * 0.18)
      const px = pill.L + (w - pw) / 2
      const top = (BTN - ph) / 2
      const rr = Math.min(10, ph / 2)
      const pe = pillRef.current
      if (pe) {
        pe.style.transform = `translate(${px}px, ${top}px)`
        pe.style.width = `${pw}px`
        pe.style.height = `${ph}px`
        pe.style.borderRadius = `${rr}px`
      }
      if (invRef.current)
        invRef.current.style.clipPath = `inset(${top}px ${PAGER_W - px - pw}px ${BTN - top - ph}px ${px}px round ${rr}px)`
      return (
        reels.some((r) => r.t0 > 0 && now - r.t0 < r.dur + 34) ||
        Math.abs(pill.L - tl) + Math.abs(pill.R - tr) > 0.05 ||
        Math.abs(pill.vL) + Math.abs(pill.vR) > 0.5 ||
        Math.abs(pill.sy) + Math.abs(pill.vsy) > 0.002
      )
    }
    const el = pillRef.current
    const loop = el ? createFrameLoop(el, tick) : null
    loopRef.current = loop
    return () => loop?.stop()
    // slotOf reads N, which the effect already depends on.
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  }, [N, reduced])

  const go = (n: number) => {
    const c = Math.max(1, Math.min(N, n))
    if (c !== page) onPageChange(c)
  }
  const numbers = (inv: boolean) => (
    <div
      aria-hidden="true"
      className={cn(
        "chatcn-text-15 absolute inset-0 leading-9 font-medium tabular-nums",
        inv ? "text-chatcn-bg" : "text-chatcn-fg",
      )}
    >
      <span className="absolute top-0 h-9 text-center" style={{ left: SLOTS[0]?.x, width: BTN }}>
        1
      </span>
      {[1, 5].map((slot, i) => (
        <span
          key={slot}
          ref={(el) => {
            ellRefs.current[(inv ? 2 : 0) + i] = el
          }}
          className={cn(
            "absolute top-0 h-9 text-center",
            inv ? "opacity-60" : "text-chatcn-fg-muted",
          )}
          style={{ left: SLOTS[slot]?.x, width: ELL }}
        >
          …
        </span>
      ))}
      {[0, 1, 2].map((j) => (
        <span
          key={j}
          className="absolute top-0 h-9 overflow-hidden text-center"
          style={{ left: SLOTS[2 + j]?.x, width: BTN, filter: `url(#${uid}b${j})` }}
        >
          {[0, 1, 2].map((k) => (
            <i
              key={k}
              ref={(el) => {
                reelRefs.current[(inv ? 9 : 0) + j * 3 + k] = el
              }}
              className="absolute inset-x-0 top-0 not-italic will-change-transform"
            />
          ))}
        </span>
      ))}
      {N > 1 ? (
        <span className="absolute top-0 h-9 text-center" style={{ left: SLOTS[6]?.x, width: BTN }}>
          {N}
        </span>
      ) : null}
    </div>
  )
  const hits = [1, null, win, win + 1, win + 2, null, N]
  const arrow =
    "bg-chatcn-card hover:bg-chatcn-fill text-chatcn-fg disabled:text-chatcn-fg-faint shadow-chatcn-border rounded-chatcn-md focus-visible:shadow-chatcn-input-focus absolute top-0 z-[2] grid size-9 place-items-center outline-none transition-[background-color,transform] active:scale-[0.94] disabled:cursor-default"

  return (
    <nav
      data-slot="odometer-pager"
      aria-label="Pagination"
      className={cn("flex items-center justify-between gap-3", className)}
      {...props}
    >
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          {[0, 1, 2].map((j) => (
            <filter key={j} id={`${uid}b${j}`} x="-20%" y="-60%" width="140%" height="220%">
              <feGaussianBlur
                ref={(el) => {
                  blurRefs.current[j] = el
                }}
                stdDeviation="0 0"
              />
            </filter>
          ))}
        </defs>
      </svg>
      {/* Drawn at one size; on a narrow phone the whole row scales to fit. */}
      <div
        ref={boxRef}
        className="min-w-0 flex-1"
        style={{ height: BTN * scale, maxWidth: PAGER_W }}
      >
        <div
          className="relative h-9 origin-top-left"
          style={{ width: PAGER_W, transform: scale < 1 ? `scale(${scale})` : undefined }}
        >
          <button
            type="button"
            className={arrow}
            style={{ left: 0 }}
            disabled={page <= 1}
            onClick={() => go(page - 1)}
            aria-label="Previous page"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m14.5 6-6 6 6 6" />
            </svg>
          </button>
          <div className="absolute inset-0">
            <div
              ref={pillRef}
              className="bg-chatcn-fg shadow-chatcn-sm absolute top-0 left-0 will-change-transform"
            />
            {numbers(false)}
            <div ref={invRef} className="pointer-events-none absolute inset-0">
              {numbers(true)}
            </div>
            {hits.map((p, i) =>
              p == null ||
              (i === 6 && N <= 1) ||
              (i >= 2 && i <= 4 && (p < 2 || p > N - 1)) ? null : (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots
                  key={i}
                  type="button"
                  className="rounded-chatcn-md hover:bg-chatcn-fill focus-visible:shadow-chatcn-input-focus absolute top-0 h-9 cursor-pointer transition-[background-color,transform] duration-150 outline-none active:scale-[0.94] aria-[current=page]:hover:bg-transparent"
                  style={{ left: SLOTS[i]?.x, width: BTN }}
                  aria-label={`Page ${p}`}
                  aria-current={p === page ? "page" : undefined}
                  onClick={() => go(p)}
                />
              ),
            )}
          </div>
          <button
            type="button"
            className={arrow}
            style={{ left: PAGER_W - BTN }}
            disabled={page >= N}
            onClick={() => go(page + 1)}
            aria-label="Next page"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m9.5 6 6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
      {goTo ? (
        <input
          value={draft}
          inputMode="numeric"
          placeholder="Go to"
          aria-label="Go to page"
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, String(N).length))}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            const n = Number.parseInt(draft, 10)
            if (n) go(n)
            setDraft("")
          }}
          className="bg-chatcn-card text-chatcn-fg placeholder:text-chatcn-fg-subtle shadow-chatcn-border focus:shadow-chatcn-input-focus rounded-chatcn-md chatcn-text-15 h-9 w-16 text-center font-medium tabular-nums outline-none focus:placeholder:text-transparent"
        />
      ) : null}
    </nav>
  )
}

export type { OdometerPagerProps }
export { OdometerPager }
