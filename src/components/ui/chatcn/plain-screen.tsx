"use client"

import type * as React from "react"
import { FrameLite, type FrameLiteProps } from "@/lib/chatcn-frames"
import { BatteryFullIcon, WifiIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

const VIEWPORT = { width: 393, height: 852 }
const SAFE = { top: 59, bottom: 34 }

/** Four signal bars, drawn in `em` so they follow the status bar type. */
function SignalBars() {
  return (
    <span aria-hidden="true" className="flex h-[0.7em] items-end gap-[0.12em]">
      {[0.4, 0.6, 0.8, 1].map((h) => (
        <span
          key={h}
          className="w-[0.2em] rounded-[0.06em] bg-current forced-colors:bg-[CanvasText]"
          style={{ height: `${h * 100}%` }}
        />
      ))}
    </span>
  )
}

interface PlainScreenStatusBarProps extends React.ComponentProps<"div"> {
  /** Default "9:41". */
  time?: string
}

/**
 * The time on the start side; signal, Wi-Fi and battery on the end side. Decoration only: hidden
 * from assistive technology, like a real status bar is from the page under it.
 */
function PlainScreenStatusBar({ time = "9:41", className, ...props }: PlainScreenStatusBarProps) {
  return (
    <div
      data-slot="plain-screen-status-bar"
      aria-hidden="true"
      className={cn(
        "text-chatcn-fg pointer-events-none absolute inset-x-0 top-0 z-10 flex h-[54px] items-center justify-between px-8 pt-1.5 text-[17px] leading-none font-semibold tabular-nums",
        className,
      )}
      {...props}
    >
      <span className="w-14 text-center tracking-[-0.01em]">{time}</span>
      <span className="flex items-center gap-[0.3em]">
        <SignalBars />
        <WifiIcon size={21} strokeWidth={2} />
        <BatteryFullIcon size={27} strokeWidth={1.75} />
      </span>
    </div>
  )
}

interface PlainScreenProps extends FrameLiteProps, Omit<React.ComponentProps<"div">, "children"> {
  /** `true` (default) draws the status bar; an element replaces it; `false` hides it. */
  statusBar?: boolean | React.ReactNode
  children?: React.ReactNode
}

/**
 * A flat phone sized screen for free demos: 393 by 852 viewport px, 48 px corners, a thin dark
 * bezel and the safe areas a phone has (59 top, 34 bottom). No body, no buttons, no cutout.
 * Children lay out at the true viewport and read the insets from `--chatcn-safe-*`.
 */
function PlainScreen({
  viewport = VIEWPORT,
  bezel = "thin",
  radius = 48,
  safe = SAFE,
  statusBar = true,
  screenClassName,
  children,
  ...props
}: PlainScreenProps) {
  const bar = statusBar === true ? <PlainScreenStatusBar /> : statusBar === false ? null : statusBar
  return (
    <FrameLite
      slot="plain-screen"
      viewport={viewport}
      bezel={bezel}
      radius={radius}
      safe={safe}
      screenClassName={cn("bg-chatcn-bg text-chatcn-fg", screenClassName)}
      {...props}
    >
      <div data-slot="plain-screen-content" className="relative size-full">
        {children}
      </div>
      {bar}
      {safe?.bottom ? (
        <span
          data-slot="plain-screen-home-indicator"
          aria-hidden="true"
          className="bg-chatcn-fg/85 pointer-events-none absolute bottom-2 left-1/2 z-10 h-[5px] w-[134px] -translate-x-1/2 rounded-full"
        />
      ) : null}
    </FrameLite>
  )
}

export type { PlainScreenProps, PlainScreenStatusBarProps }
export { PlainScreen, PlainScreenStatusBar }
