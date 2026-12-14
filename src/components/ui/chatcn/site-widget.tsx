"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ConversationDivider } from "@/components/ui/chatcn/conversation-divider"
import { Message, MessageAvatar, MessageContent } from "@/components/ui/chatcn/message"
import {
  PromptInput,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ui/chatcn/prompt-input"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Suggestion, Suggestions } from "@/components/ui/chatcn/suggestions"
import { useDelayedPresence } from "@/components/ui/chatcn/thinking-indicator"
import { FrameLite, type FrameLiteProps } from "@/lib/chatcn-frames"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  FileTextIcon,
  MessageCircleIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Context
 * -----------------------------------------------------------------------------------------------*/

interface WidgetPerson {
  name: string
  initials: string
}

interface SiteWidgetContextValue {
  assistant: WidgetPerson
  /** The viewport is under 640 px: the panel is a full screen sheet. */
  sheet: boolean
}

const SiteWidgetContext = React.createContext<SiteWidgetContextValue | null>(null)

/** The assistant and layout of the nearest `SiteWidgetFrame`. Null outside one. */
function useSiteWidget() {
  return React.useContext(SiteWidgetContext)
}

/* -------------------------------------------------------------------------------------------------
 * Avatar
 * -----------------------------------------------------------------------------------------------*/

/**
 * Initials in a circle. The assistant is ink on paper turned over (filled with the text color),
 * a person is a quiet gray disc, so the two read apart without an icon.
 */
function WidgetAvatar({
  person,
  kind,
  size = 24,
  className,
}: {
  person: WidgetPerson
  kind: "assistant" | "person"
  size?: 24 | 32 | 40
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="site-widget-avatar"
      data-kind={kind}
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-medium select-none forced-colors:border forced-colors:border-[CanvasText]",
        size === 40
          ? "chatcn-text-15 size-10"
          : size === 32
            ? "chatcn-text-13 size-8"
            : "size-6 text-[11px] leading-none",
        kind === "assistant"
          ? "bg-chatcn-fg text-chatcn-bg"
          : "bg-chatcn-fill-active text-chatcn-fg-muted",
        className,
      )}
    >
      {person.initials}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SitePlaceholder
 * -----------------------------------------------------------------------------------------------*/

const BARS = [38, 46, 41, 52, 49, 58, 55, 63, 60, 71, 68, 82]
const INVOICES = [
  ["INV-2043", "Paid", "$480.00"],
  ["INV-2042", "Paid", "$1,240.00"],
  ["INV-2041", "Due", "$96.00"],
]

function SiteCard({
  title,
  text,
  children,
}: {
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-chatcn-lg shadow-chatcn-border flex flex-col p-5">
      <div className="flex h-[72px] flex-col justify-end">{children}</div>
      <p className="chatcn-text-14 mt-5 font-medium">{title}</p>
      <p className="chatcn-text-13 mt-1 text-pretty">{text}</p>
    </div>
  )
}

/**
 * The default host page: a quiet product site for a billing service, with a nav, a hero and three
 * feature cards. Low contrast on purpose (muted ink, hairlines), so the widget is the subject.
 * Decoration only: hidden from assistive technology and never focusable.
 */
function SitePlaceholder({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="site-placeholder"
      aria-hidden="true"
      className={cn(
        "bg-chatcn-bg text-chatcn-fg-subtle @container size-full overflow-hidden pt-[var(--chatcn-safe-top,0px)] select-none",
        className,
      )}
      {...props}
    >
      <div className="mx-auto flex h-16 max-w-[1040px] items-center gap-8 px-8 @max-[40rem]:px-5">
        <span className="text-[17px] font-semibold tracking-[-0.02em]">Plainbill</span>
        <span className="chatcn-text-14 flex flex-1 items-center gap-6 @max-[40rem]:hidden">
          <span>Product</span>
          <span>Pricing</span>
          <span>Customers</span>
          <span>Docs</span>
        </span>
        <span className="chatcn-text-13 rounded-chatcn-md shadow-chatcn-xs ms-auto flex h-8 items-center px-3 font-medium">
          Sign in
        </span>
      </div>
      <div className="mx-auto max-w-[1040px] px-8 pt-16 @max-[40rem]:px-5 @max-[40rem]:pt-10">
        <h2 className="max-w-[600px] text-[44px] leading-[52px] font-medium tracking-[-0.025em] text-balance @max-[40rem]:text-[30px] @max-[40rem]:leading-[36px]">
          Billing that keeps up with every plan change
        </h2>
        <p className="mt-4 text-[16px] leading-6 text-pretty">
          Upgrades, prorations and invoices, handled the moment a customer switches plans.
        </p>
        <div className="chatcn-text-14 mt-7 flex items-center gap-3 font-medium">
          <span className="bg-chatcn-fg-subtle text-chatcn-bg rounded-chatcn-md flex h-9 items-center px-4">
            Start free trial
          </span>
          <span className="rounded-chatcn-md shadow-chatcn-xs flex h-9 items-center px-4">
            Book a demo
          </span>
        </div>
        <div className="mt-14 grid grid-cols-3 gap-6 @max-[40rem]:mt-10 @max-[40rem]:grid-cols-1 @max-[40rem]:gap-4">
          <SiteCard
            title="Revenue you can read"
            text="Recurring revenue, churn and upgrades, updated the moment a payment lands."
          >
            <span className="flex h-16 items-end gap-1.5">
              {BARS.map((h, i) => (
                <span
                  key={h}
                  className={cn(
                    "flex-1 rounded-[2px]",
                    i === BARS.length - 1 ? "bg-chatcn-fg-faint" : "bg-chatcn-fill-active",
                  )}
                  style={{ height: `${h}%` }}
                />
              ))}
            </span>
          </SiteCard>
          <SiteCard
            title="Invoices that send themselves"
            text="Every plan change makes a correct invoice and sends it, with the receipt."
          >
            <span className="chatcn-text-12 divide-chatcn-border flex flex-col divide-y tabular-nums">
              {INVOICES.map(([id, status, amount]) => (
                <span key={id} className="flex h-6 items-center gap-3">
                  <span>{id}</span>
                  <span>{status}</span>
                  <span className="ms-auto">{amount}</span>
                </span>
              ))}
            </span>
          </SiteCard>
          <SiteCard
            title="Fair plan changes"
            text="Prorate upgrades and downgrades to the day, or hold them for the next cycle."
          >
            <span className="chatcn-text-13 divide-chatcn-border flex flex-col divide-y">
              {[
                ["Prorate mid cycle", true],
                ["Email the new invoice", false],
              ].map(([label, on]) => (
                <span key={String(label)} className="flex h-9 items-center justify-between">
                  {label}
                  <span
                    className={cn(
                      "flex h-5 w-8 items-center rounded-full p-0.5",
                      on ? "bg-chatcn-fg-faint justify-end" : "bg-chatcn-fill-active",
                    )}
                  >
                    <span className="bg-chatcn-bg shadow-chatcn-xs size-4 rounded-full" />
                  </span>
                </span>
              ))}
            </span>
          </SiteCard>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Browser chrome
 * -----------------------------------------------------------------------------------------------*/

function SiteChrome({ address }: { address: string }) {
  return (
    <div
      data-slot="site-widget-chrome"
      aria-hidden="true"
      className="border-chatcn-border bg-chatcn-bg-subtle text-chatcn-fg-subtle relative flex h-11 shrink-0 items-center border-b px-2.5"
    >
      <span className="grid size-7 place-items-center [&_svg]:size-4 rtl:[&_svg]:-scale-x-100">
        <ArrowLeftIcon />
      </span>
      <span className="text-chatcn-fg-faint grid size-7 place-items-center [&_svg]:size-4 rtl:[&_svg]:-scale-x-100">
        <ArrowRightIcon />
      </span>
      <span
        dir="ltr"
        className="bg-chatcn-fill-hover chatcn-text-13 text-chatcn-fg-muted absolute inset-x-0 mx-auto flex h-7 w-60 max-w-[calc(100%-160px)] items-center justify-center rounded-full px-3"
      >
        <span className="truncate">{address}</span>
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SiteWidgetFrame
 * -----------------------------------------------------------------------------------------------*/

type SiteWidgetComposer = "static" | "live" | "none"

interface SiteWidgetFrameProps
  extends FrameLiteProps,
    Omit<React.ComponentProps<"div">, "children" | "onChange"> {
  /** The host page. Defaults to `SitePlaceholder`. */
  site?: React.ReactNode
  /** `browser` (default) draws a 44 px bar with back, forward and the address. */
  chrome?: "browser" | "none"
  /** Shown in the address pill. Default "example.com". */
  address?: string
  assistant: WidgetPerson
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** A short message above the launcher, shown `nudgeAfter` ms after it is set. */
  nudge?: string
  /** Default 800. */
  nudgeAfter?: number
  /** The panel body: `WidgetMessage`, `WidgetHandoff`. */
  children?: React.ReactNode
  /** Suggested replies above the composer: one row that scrolls sideways. */
  chips?: string[]
  onChip?: (chip: string) => void
  /** `static` (default) draws the composer without taking input, `live` sends with `onSend`. */
  composer?: SiteWidgetComposer
  onSend?: (text: string) => void
  /** Composer placeholder. Default "Ask a question…". */
  placeholder?: string
  /** The welcome at the top of the thread: the avatar, "Hi, I’m {name}" and `intro`. Default true. */
  welcome?: boolean
  /** One line under the greeting, such as what the assistant can help with. */
  intro?: string
  /** The day stamp above the messages. Default "Today"; `false` hides it. */
  stamp?: string | false
}

const SITE_VIEWPORT = { width: 1280, height: 800 }
const EASE = "ease-chatcn-out"

/**
 * A website with a support assistant in the corner: the launcher, a nudge above it, and a panel
 * that grows out of the launcher's corner into a chat with sources and a handoff to a person.
 * Under a 640 px viewport the panel is a full screen sheet, as on phones. Everything lays out at
 * the true `viewport` and scales to fit.
 */
function SiteWidgetFrame({
  viewport = SITE_VIEWPORT,
  bezel = "hairline",
  radius = 12,
  screenClassName,
  site,
  chrome = "browser",
  address = "example.com",
  assistant,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  nudge,
  nudgeAfter = 800,
  children,
  chips,
  onChip,
  composer = "static",
  onSend,
  placeholder = "Ask a question…",
  welcome = true,
  intro,
  stamp = "Today",
  ...props
}: SiteWidgetFrameProps) {
  const sheet = viewport.width < 640
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const panelId = React.useId()
  const nameId = React.useId()
  const launcherRef = React.useRef<HTMLButtonElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const focusIn = React.useRef(false)
  const returnFocus = React.useRef(false)

  const setOpen = (next: boolean) => {
    if (next === open) return
    if (next) focusIn.current = true
    else returnFocus.current = Boolean(panelRef.current?.contains(document.activeElement ?? null))
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  // Focus goes into the panel only when a person opened it (a scripted open never steals focus),
  // and back to the launcher when the panel closes around it.
  React.useLayoutEffect(() => {
    const panel = panelRef.current
    if (open) {
      if (!focusIn.current) return
      focusIn.current = false
      const target =
        panel?.querySelector<HTMLElement>("textarea:not([readonly])") ??
        panel?.querySelector<HTMLElement>("button:not([disabled])") ??
        panel
      target?.focus({ preventScroll: true })
      return
    }
    if (returnFocus.current || panel?.contains(document.activeElement ?? null)) {
      launcherRef.current?.focus({ preventScroll: true })
    }
    returnFocus.current = false
  }, [open])

  // The nudge shows `nudgeAfter` ms after its text is set and stays away once the panel opened
  // or it was dismissed, until the text changes.
  const [nudgeReady, setNudgeReady] = React.useState(false)
  const [nudgeDone, setNudgeDone] = React.useState<string | null>(null)
  React.useEffect(() => {
    setNudgeReady(false)
    if (!nudge) {
      setNudgeDone(null)
      return
    }
    const id = window.setTimeout(() => setNudgeReady(true), nudgeAfter)
    return () => window.clearTimeout(id)
  }, [nudge, nudgeAfter])
  React.useEffect(() => {
    if (open && nudge) setNudgeDone(nudge)
  }, [open, nudge])
  const nudgeShown = Boolean(nudge) && nudgeReady && !open && nudgeDone !== nudge

  // The thread follows new messages while the reader is at the bottom.
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const atBottom = React.useRef(true)
  React.useEffect(() => {
    const body = bodyRef.current
    const content = contentRef.current
    if (!body || !content || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => {
      if (atBottom.current) body.scrollTop = body.scrollHeight
    })
    ro.observe(content)
    return () => ro.disconnect()
  }, [])

  // A full screen sheet keeps Tab inside, like any modal.
  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      return
    }
    if (!sheet || event.key !== "Tab") return
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        "button:not([disabled]), textarea:not([readonly]), a[href]",
      ),
    ).filter((el) => !el.closest("[inert]"))
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const context = React.useMemo(() => ({ assistant, sheet }), [assistant, sheet])

  const composerNode =
    composer === "none" ? null : (
      <div
        data-slot="site-widget-composer"
        data-composer={composer}
        inert={composer === "static" || !open}
        className="border-chatcn-border focus-within:border-chatcn-border-strong shrink-0 border-t pb-[var(--chatcn-safe-bottom,0px)] transition-[border-color] duration-150"
      >
        <PromptInput
          variant="minimal"
          onSubmit={({ text }) => onSend?.(text)}
          className="h-[52px] items-center rounded-none bg-transparent py-2 ps-2 pe-3 shadow-none focus-within:shadow-none"
        >
          <PromptInputTextarea
            placeholder={placeholder}
            readOnly={composer === "static"}
            tabIndex={composer === "static" ? -1 : undefined}
            className="max-h-9 ps-2"
          />
          <PromptInputSubmit />
        </PromptInput>
      </div>
    )

  return (
    <SiteWidgetContext.Provider value={context}>
      <FrameLite
        slot="site-widget"
        viewport={viewport}
        bezel={bezel}
        radius={radius}
        screenClassName={cn("bg-chatcn-bg text-chatcn-fg flex flex-col", screenClassName)}
        data-layout={sheet ? "sheet" : "panel"}
        data-state={open ? "open" : "closed"}
        {...props}
      >
        {chrome === "browser" ? <SiteChrome address={address} /> : null}
        <div data-slot="site-widget-page" className="relative min-h-0 flex-1 overflow-hidden">
          {site ?? <SitePlaceholder />}

          {/* Nudge: one tap opens the chat; the cross only dismisses. */}
          <div
            data-slot="site-widget-nudge"
            data-state={nudgeShown ? "open" : "closed"}
            inert={!nudgeShown}
            className={cn(
              "bg-chatcn-card rounded-chatcn-xl shadow-chatcn-md absolute end-6 bottom-[calc(92px+var(--chatcn-safe-bottom,0px))] z-10 w-[260px] max-w-[calc(100%-48px)] forced-colors:border forced-colors:border-[CanvasText]",
              "origin-bottom-right rtl:origin-bottom-left",
              EASE,
              "transition-[opacity,scale,visibility] duration-200 data-[state=closed]:duration-100",
              "data-[state=closed]:invisible data-[state=closed]:scale-92 data-[state=closed]:opacity-0",
              "motion-reduce:data-[state=closed]:scale-100",
            )}
          >
            <button
              type="button"
              data-slot="site-widget-nudge-open"
              onClick={() => setOpen(true)}
              className="chatcn-focus rounded-chatcn-xl flex w-full items-start gap-2.5 p-3 pe-10 text-start focus-visible:outline-offset-0"
            >
              <WidgetAvatar person={assistant} kind="assistant" className="mt-px" />
              <span className="chatcn-text-14 text-chatcn-fg line-clamp-2 min-w-0 pt-0.5 text-pretty">
                <span className="sr-only">{`${assistant.name}: `}</span>
                {nudge}
              </span>
            </button>
            <Button
              size="icon-xs"
              aria-label="Dismiss"
              onClick={() => setNudgeDone(nudge ?? null)}
              className="absolute end-2.5 top-2.5 rounded-full pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']"
            >
              <XIcon />
            </Button>
          </div>

          {/* Panel, or a full screen sheet under 640 px. */}
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-labelledby={nameId}
            aria-modal={sheet || undefined}
            tabIndex={-1}
            inert={!open}
            data-slot="site-widget-panel"
            data-state={open ? "open" : "closed"}
            onKeyDown={onPanelKeyDown}
            className={cn(
              "bg-chatcn-card absolute z-20 flex flex-col overflow-hidden outline-none forced-colors:border forced-colors:border-[CanvasText]",
              sheet
                ? cn(
                    "inset-0",
                    "ease-chatcn-drawer transition-[opacity,translate,visibility] duration-450 data-[state=closed]:duration-300",
                    "data-[state=closed]:invisible data-[state=closed]:translate-y-full",
                    "motion-reduce:transition-[opacity,visibility] motion-reduce:duration-150 motion-reduce:data-[state=closed]:translate-y-0 motion-reduce:data-[state=closed]:opacity-0",
                  )
                : cn(
                    "ease-chatcn-out rounded-chatcn-xl shadow-chatcn-lg end-6 bottom-24 h-[600px] max-h-[calc(100%-120px)] w-[380px]",
                    "origin-bottom-right rtl:origin-bottom-left",
                    // Opacity lands first so the panel never reads as a ghost over the page.
                    "[transition:opacity_100ms_var(--chatcn-ease-out),scale_220ms_var(--chatcn-ease-out),visibility_220ms]",
                    "data-[state=closed]:[transition:opacity_165ms_var(--chatcn-ease-out),scale_165ms_var(--chatcn-ease-out),visibility_165ms]",
                    "data-[state=closed]:invisible data-[state=closed]:scale-94 data-[state=closed]:opacity-0",
                    "motion-reduce:data-[state=closed]:scale-100",
                  ),
            )}
          >
            <div
              data-slot="site-widget-header"
              className="border-chatcn-border flex shrink-0 items-center gap-3 border-b ps-4 pe-3 pt-[var(--chatcn-safe-top,0px)]"
              style={{ height: "calc(64px + var(--chatcn-safe-top, 0px))" }}
            >
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <WidgetAvatar person={assistant} kind="assistant" size={32} />
                <span className="flex min-w-0 flex-col">
                  <span
                    id={nameId}
                    className="chatcn-text-15 text-chatcn-fg truncate font-semibold tracking-[-0.01em]"
                  >
                    {assistant.name}
                  </span>
                  <span className="chatcn-text-13 text-chatcn-fg-subtle truncate">
                    Usually replies at once
                  </span>
                </span>
              </span>
              <span className="flex">
                <Button
                  size="icon-md"
                  aria-label="Close chat"
                  onClick={() => setOpen(false)}
                  className="pointer-coarse:size-11"
                >
                  {sheet ? <ChevronDownIcon /> : <XIcon />}
                </Button>
              </span>
            </div>
            <div
              ref={bodyRef}
              data-slot="site-widget-body"
              onScroll={(e) => {
                const el = e.currentTarget
                atBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
              }}
              className="chatcn-scroll chatcn-scroll-fade focus-visible:outline-chatcn-accent min-h-0 flex-1 overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid"
            >
              <div
                ref={contentRef}
                role="log"
                aria-label={`Conversation with ${assistant.name}`}
                className="flex flex-col gap-5 px-4 py-5"
              >
                {welcome ? (
                  <div data-slot="site-widget-welcome" className="flex flex-col items-start">
                    <WidgetAvatar person={assistant} kind="assistant" size={40} />
                    <p className="chatcn-text-15 text-chatcn-fg mt-3 font-medium">
                      Hi, I’m {assistant.name}
                    </p>
                    {intro ? (
                      <p className="chatcn-text-14 text-chatcn-fg-muted mt-0.5 text-balance">
                        {intro}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {stamp ? (
                  <p
                    data-slot="site-widget-stamp"
                    className="chatcn-text-12 text-chatcn-fg-subtle text-center"
                  >
                    {stamp}
                  </p>
                ) : null}
                {children}
              </div>
            </div>
            {chips?.length ? <WidgetChips chips={chips} onChip={onChip} /> : null}
            {composerNode}
          </div>

          {/* Launcher. The chat glyph turns away as the chevron turns in. */}
          <button
            ref={launcherRef}
            type="button"
            data-slot="site-widget-launcher"
            data-state={open ? "open" : "closed"}
            aria-label={open ? "Close chat" : `Chat with ${assistant.name}`}
            aria-expanded={open}
            aria-controls={panelId}
            aria-haspopup="dialog"
            onClick={() => setOpen(!open)}
            className={cn(
              "chatcn-focus bg-chatcn-primary text-chatcn-primary-fg hover:bg-chatcn-primary-hover shadow-chatcn-md absolute end-6 bottom-[calc(24px+var(--chatcn-safe-bottom,0px))] z-10 grid size-14 place-items-center rounded-full",
              "ease-chatcn-standard transition-[background-color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
              "forced-colors:border forced-colors:border-[ButtonText]",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "absolute grid place-items-center transition-[opacity,rotate,scale,filter] duration-180",
                EASE,
                open
                  ? "scale-75 rotate-90 opacity-0 blur-[2px]"
                  : "scale-100 rotate-0 opacity-100 blur-none",
                "motion-reduce:scale-100! motion-reduce:rotate-0! motion-reduce:blur-none!",
              )}
            >
              <MessageCircleIcon size={24} />
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "absolute grid place-items-center transition-[opacity,rotate,scale,filter] duration-180",
                EASE,
                open
                  ? "scale-100 rotate-0 opacity-100 blur-none"
                  : "scale-75 -rotate-90 opacity-0 blur-[2px]",
                "motion-reduce:scale-100! motion-reduce:rotate-0! motion-reduce:blur-none!",
              )}
            >
              <ChevronDownIcon size={24} />
            </span>
          </button>
        </div>
      </FrameLite>
    </SiteWidgetContext.Provider>
  )
}

/* -------------------------------------------------------------------------------------------------
 * WidgetMessage
 * -----------------------------------------------------------------------------------------------*/

interface WidgetMessageProps extends Omit<React.ComponentProps<"div">, "children"> {
  from: "user" | "assistant" | "person"
  /** Who wrote it, for `person` (required there) or to override the frame's assistant. */
  author?: WidgetPerson
  /**
   * The reply is on its way: nothing for 300 ms, then "Thinking", held at least 400 ms once
   * shown. The message keeps its place, so the answer lands where the label was.
   */
  pending?: boolean
  /** Text, then optionally a `WidgetSources` under it. */
  children?: React.ReactNode
}

/** One message in the panel. People and the assistant get their initials; you get a bubble. */
function WidgetMessage({ from, author, pending = false, children, ...props }: WidgetMessageProps) {
  const ctx = useSiteWidget()
  const shown = useDelayedPresence(pending)
  const thinking = pending || shown

  const parts = React.Children.toArray(children)
  const after = parts.filter((c) => React.isValidElement(c) && c.type === WidgetSources)
  const body = parts.filter((c) => !after.includes(c))
  const text = body.length === 1 && typeof body[0] === "string" ? body[0] : body

  if (from === "user") {
    return (
      <Message from="user" animate data-from="user" {...props}>
        <MessageContent>{text}</MessageContent>
      </Message>
    )
  }

  const who = author ?? ctx?.assistant ?? { name: "Assistant", initials: "A" }
  return (
    <Message
      from="assistant"
      animate
      data-from={from}
      data-pending={thinking ? "" : undefined}
      aria-busy={thinking || undefined}
      className={cn(
        "ease-chatcn-out transition-opacity duration-150",
        thinking && !shown && "opacity-0",
      )}
      {...props}
    >
      <MessageAvatar name={who.name} className="size-6 bg-transparent shadow-none">
        <WidgetAvatar person={who} kind={from === "person" ? "person" : "assistant"} />
      </MessageAvatar>
      {thinking ? (
        <div role="status" className="chatcn-text-14 flex h-6 items-center">
          <ShimmerText>Thinking</ShimmerText>
        </div>
      ) : (
        <>
          <MessageContent className="ease-chatcn-out transition-opacity duration-150 starting:opacity-0">
            {text}
          </MessageContent>
          {after}
        </>
      )}
    </Message>
  )
}

/* -------------------------------------------------------------------------------------------------
 * WidgetSources
 * -----------------------------------------------------------------------------------------------*/

interface WidgetSource {
  title: string
  href?: string
}

interface WidgetSourcesProps extends Omit<React.ComponentProps<"ul">, "children"> {
  sources: WidgetSource[]
}

/** The help articles behind an answer, as small outline chips under it. */
function WidgetSources({ sources, className, ...props }: WidgetSourcesProps) {
  if (!sources.length) return null
  const chip = cn(
    "bg-chatcn-card text-chatcn-fg-muted shadow-chatcn-xs chatcn-text-12 inline-flex h-6 max-w-[240px] items-center gap-1 rounded-full ps-1.5 pe-2.5 font-medium",
    "[&_svg]:text-chatcn-fg-subtle [&_svg]:size-3.5 [&_svg]:shrink-0",
  )
  return (
    <ul
      data-slot="widget-sources"
      aria-label="Sources"
      className={cn(
        "ease-chatcn-out flex min-w-0 flex-wrap gap-1.5 transition-opacity duration-150 starting:opacity-0",
        className,
      )}
      {...props}
    >
      {sources.map((s) => (
        <li key={s.title} className="flex min-w-0">
          {s.href ? (
            <a
              href={s.href}
              className={cn(
                chip,
                "chatcn-focus hover:bg-chatcn-fill-hover hover:text-chatcn-fg transition-[background-color,color] duration-150",
              )}
            >
              <FileTextIcon />
              <span className="truncate">{s.title}</span>
            </a>
          ) : (
            <span className={chip}>
              <FileTextIcon />
              <span className="truncate">{s.title}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

/* -------------------------------------------------------------------------------------------------
 * WidgetChips
 * -----------------------------------------------------------------------------------------------*/

interface WidgetChipsProps extends Omit<React.ComponentProps<"div">, "children" | "onChange"> {
  chips: string[]
  onChip?: (chip: string) => void
}

/** Suggested replies: one row that scrolls sideways inside the panel, never wider than it. */
function WidgetChips({ chips, onChip, className, ...props }: WidgetChipsProps) {
  return (
    <div
      data-slot="widget-chips"
      className={cn("min-w-0 shrink-0 overflow-hidden px-4 pb-2", className)}
      {...props}
    >
      <Suggestions variant="chips" scroll>
        {chips.map((chip) => (
          <Suggestion key={chip} value={chip} onSelect={onChip}>
            {chip}
          </Suggestion>
        ))}
      </Suggestions>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * WidgetHandoff
 * -----------------------------------------------------------------------------------------------*/

interface WidgetHandoffProps extends Omit<React.ComponentProps<"div">, "children"> {
  person: WidgetPerson
  /** Default "A teammate joined". */
  children?: React.ReactNode
}

/** Where a person takes over from the assistant: a centred rule with their initials. */
function WidgetHandoff({ person, children = "A teammate joined", ...props }: WidgetHandoffProps) {
  return (
    <ConversationDivider
      data-slot="widget-handoff"
      variant="event"
      icon={<WidgetAvatar person={person} kind="person" />}
      title={person.name}
      {...props}
    >
      {children}
    </ConversationDivider>
  )
}

export type {
  SiteWidgetComposer,
  SiteWidgetContextValue,
  SiteWidgetFrameProps,
  WidgetChipsProps,
  WidgetHandoffProps,
  WidgetMessageProps,
  WidgetPerson,
  WidgetSource,
  WidgetSourcesProps,
}
export {
  SitePlaceholder,
  SiteWidgetFrame,
  useSiteWidget,
  WidgetChips,
  WidgetHandoff,
  WidgetMessage,
  WidgetSources,
}
