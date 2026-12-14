"use client"

import { Dialog } from "@base-ui/react/dialog"
import * as React from "react"
import type { ArtifactKind } from "@/components/ui/chatcn/artifact"
import { type ArtifactVersion, ArtifactVersions } from "@/components/ui/chatcn/artifact-versions"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import {
  ResizableGroup,
  ResizableHandle,
  ResizablePanel,
  type ResizableSize,
} from "@/components/ui/chatcn/resizable"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  CircleAlertIcon,
  DownloadIcon,
  Maximize2Icon,
  Minimize2Icon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ArtifactView = "code" | "preview"

interface ArtifactRenderContext {
  content: string
  language?: string
  streaming: boolean
}

interface ArtifactPanelProps extends Omit<React.ComponentProps<"section">, "title" | "content"> {
  title: React.ReactNode
  kind?: ArtifactKind
  /** Short type label next to the title, for example `React component`. */
  label?: React.ReactNode
  /** The artifact source: code, markdown or HTML. */
  content: string
  /** Language of `content`, for `renderCode` and the download extension. */
  language?: string
  /** Download file name. Defaults to the title plus an extension from `language`. */
  filename?: string
  /** True while the model is writing. Code shows a caret and follows the end. */
  streaming?: boolean

  versions?: ArtifactVersion[]
  version?: string
  onVersionChange?: (id: string) => void

  view?: ArtifactView
  defaultView?: ArtifactView
  onViewChange?: (view: ArtifactView) => void

  /** A rendered preview, or a function of the content. Use `JsxPreview` for React artifacts. */
  preview?: React.ReactNode | ((context: ArtifactRenderContext) => React.ReactNode)
  /** HTML to preview in a sandboxed iframe. HTML artifacts use `content` by default. */
  previewHtml?: string
  /** URL to preview in a sandboxed iframe. */
  previewSrc?: string
  /** iframe sandbox tokens. Never add `allow-same-origin` next to `allow-scripts`. */
  sandbox?: string
  /** A runtime error from the preview. Shows a bar with `onFixError`. */
  previewError?: React.ReactNode
  onFixError?: () => void

  /** Replace the code view, for example with a highlighted code block. */
  renderCode?: (context: ArtifactRenderContext) => React.ReactNode
  /** Extra header actions, placed before copy. Use `ArtifactPanelAction`. */
  actions?: React.ReactNode
  onClose?: () => void

  fullscreen?: boolean
  defaultFullscreen?: boolean
  onFullscreenChange?: (fullscreen: boolean) => void
}

/* -------------------------------------------------------------------------------------------------
 * Layout context: lets the panel adapt to the side panel or the mobile sheet.
 * -----------------------------------------------------------------------------------------------*/

type Presentation = "side" | "sheet" | "inline"

const LayoutContext = React.createContext<{ presentation: Presentation; titleId?: string }>({
  presentation: "inline",
})

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const EXTENSIONS: Record<string, string> = {
  tsx: "tsx",
  jsx: "jsx",
  typescript: "ts",
  ts: "ts",
  javascript: "js",
  js: "js",
  html: "html",
  css: "css",
  markdown: "md",
  md: "md",
  python: "py",
  py: "py",
  json: "json",
  svg: "svg",
  mermaid: "mmd",
}

function slugify(text: string) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "artifact"
  )
}

function downloadText(text: string, name: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function useControllable<T>(prop: T | undefined, initial: T, onChange?: (value: T) => void) {
  const [state, setState] = React.useState(initial)
  const value = prop ?? state
  const set = React.useCallback(
    (next: T) => {
      if (prop === undefined) setState(next)
      onChange?.(next)
    },
    [prop, onChange],
  )
  return [value, set] as const
}

function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    const mql = window.matchMedia(query)
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }
}

function useMediaQuery(query: string) {
  const subscribe = React.useMemo(() => subscribeMedia(query), [query])
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

interface ArtifactPanelActionProps extends React.ComponentProps<typeof Button> {
  /** Tooltip and accessible name. */
  label: string
}

/** An icon action for the panel header, with a tooltip. */
function ArtifactPanelAction({ label, children, ...props }: ArtifactPanelActionProps) {
  return (
    <Tooltip content={label} side="bottom">
      <Button size="icon-sm" aria-label={label} {...props}>
        {children}
      </Button>
    </Tooltip>
  )
}

/** The model is writing here: the same square caret the rest of chatcn uses. */
function Caret() {
  return (
    <span
      aria-hidden="true"
      data-slot="streaming-caret"
      className="bg-chatcn-accent ms-0.5 inline-block size-[0.55em] translate-y-[0.04em] rounded-[2px] align-baseline"
    />
  )
}

/**
 * Plain monochrome code with line numbers. While streaming it follows the end, unless the reader
 * has scrolled up, and the caret marks where the model is writing.
 */
function ArtifactCode({
  content,
  streaming = false,
  className,
}: {
  content: string
  streaming?: boolean
  className?: string
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const pinned = React.useRef(true)
  const lines = React.useMemo(() => {
    const all = content.split("\n")
    if (!streaming && all.length > 1 && all.at(-1) === "") all.pop()
    return all
  }, [content, streaming])
  const digits = String(lines.length).length

  React.useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && streaming && pinned.current) el.scrollTop = el.scrollHeight
  }, [content, streaming])

  return (
    <div
      ref={scrollRef}
      data-slot="artifact-code"
      onScroll={(event) => {
        const el = event.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
      }}
      className={cn(
        "chatcn-scroll size-full overflow-auto [overflow-anchor:none]",
        "chatcn-text-13 font-mono leading-5",
        className,
      )}
    >
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable code must be reachable by keyboard */}
      <pre tabIndex={0} className="chatcn-focus w-max min-w-full py-3 outline-offset-[-2px]">
        <code className="block">
          {lines.map((line, i) => (
            <span key={i} className="flex">
              <span
                aria-hidden="true"
                className="bg-chatcn-bg text-chatcn-fg-subtle sticky start-0 shrink-0 ps-4 pe-4 text-end tabular-nums select-none"
                style={{ width: `calc(${digits}ch + 2rem)` }}
              >
                {i + 1}
              </span>
              <span className="text-chatcn-fg pe-6 whitespace-pre">
                {line}
                {streaming && i === lines.length - 1 ? <Caret /> : null}
              </span>
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}

/** Code and Preview. A segmented control with a sliding pill; keyboard switches never animate. */
function ViewToggle({
  value,
  onChange,
  panelId,
  disabledPreview,
}: {
  value: ArtifactView
  onChange: (view: ArtifactView) => void
  panelId: string
  disabledPreview?: boolean
}) {
  const [instant, setInstant] = React.useState(false)
  const views: ArtifactView[] = ["code", "preview"]
  return (
    <div
      role="tablist"
      aria-label="Artifact view"
      data-slot="artifact-view-toggle"
      data-view={value}
      data-instant={instant ? "" : undefined}
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return
        event.preventDefault()
        setInstant(true)
        const next = value === "code" ? "preview" : "code"
        if (next === "preview" && disabledPreview) return
        onChange(event.key === "Home" ? "code" : event.key === "End" ? "preview" : next)
        const target = event.currentTarget.querySelector<HTMLButtonElement>(
          `[data-view-option="${event.key === "Home" ? "code" : event.key === "End" ? "preview" : next}"]`,
        )
        target?.focus()
      }}
      onPointerDown={() => setInstant(false)}
      className="group/toggle bg-chatcn-fill rounded-chatcn-md relative grid h-7 grid-cols-2 p-0.5"
    >
      <span
        aria-hidden="true"
        className={cn(
          "bg-chatcn-card shadow-chatcn-xs rounded-chatcn-sm absolute inset-y-0.5 start-0.5 w-[calc(50%-2px)]",
          "ease-chatcn-in-out transition-[translate] duration-200",
          "group-data-[view=preview]/toggle:translate-x-full rtl:group-data-[view=preview]/toggle:-translate-x-full",
          "group-data-[instant]/toggle:transition-none motion-reduce:transition-none",
        )}
      />
      {views.map((view) => {
        const selected = value === view
        return (
          <button
            key={view}
            type="button"
            role="tab"
            data-view-option={view}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            disabled={view === "preview" && disabledPreview}
            onClick={() => onChange(view)}
            className={cn(
              "chatcn-focus rounded-chatcn-sm chatcn-text-12 relative z-[1] min-w-16 px-2.5 font-medium",
              "ease-chatcn-standard transition-colors duration-150 disabled:opacity-50",
              selected ? "text-chatcn-fg" : "text-chatcn-fg-subtle hover:text-chatcn-fg",
            )}
          >
            {view === "code" ? "Code" : "Preview"}
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ArtifactPanel
 * -----------------------------------------------------------------------------------------------*/

function ArtifactPanel({
  title,
  kind = "code",
  label,
  content,
  language,
  filename,
  streaming = false,
  versions,
  version,
  onVersionChange,
  view: viewProp,
  defaultView,
  onViewChange,
  preview,
  previewHtml,
  previewSrc,
  sandbox = "allow-scripts allow-forms allow-popups allow-modals",
  previewError,
  onFixError,
  renderCode,
  actions,
  onClose,
  fullscreen: fullscreenProp,
  defaultFullscreen = false,
  onFullscreenChange,
  className,
  onKeyDown,
  ...props
}: ArtifactPanelProps) {
  const { presentation, titleId: contextTitleId } = React.useContext(LayoutContext)
  const fallbackTitleId = React.useId()
  const titleId = contextTitleId ?? fallbackTitleId
  const bodyId = React.useId()

  const html = previewHtml ?? (kind === "html" ? content : undefined)
  const hasPreview =
    preview !== undefined || html !== undefined || previewSrc !== undefined || kind === "image"
  const hasToolbar = hasPreview || streaming || Boolean(versions?.length)

  // Code while the model writes, then the preview once it is done, unless the reader chose.
  const chose = React.useRef(false)
  const initialView: ArtifactView = defaultView ?? (hasPreview && !streaming ? "preview" : "code")
  const [viewState, setViewState] = React.useState<ArtifactView>(initialView)
  const view = hasPreview ? (viewProp ?? viewState) : "code"
  const setView = (next: ArtifactView) => {
    chose.current = true
    if (viewProp === undefined) setViewState(next)
    onViewChange?.(next)
  }
  const wasStreaming = React.useRef(streaming)
  React.useEffect(() => {
    if (wasStreaming.current === streaming) return
    wasStreaming.current = streaming
    if (chose.current || viewProp !== undefined || !hasPreview) return
    const next = streaming ? "code" : "preview"
    setViewState(next)
    onViewChange?.(next)
  }, [streaming, hasPreview, viewProp, onViewChange])

  const [fullscreen, setFullscreen] = useControllable(
    fullscreenProp,
    defaultFullscreen,
    onFullscreenChange,
  )
  const isFullscreen = fullscreen && presentation !== "sheet"

  // An iframe reloads on every srcDoc change, so it only takes content once writing settles.
  const [settledHtml, setSettledHtml] = React.useState(streaming ? undefined : html)
  React.useEffect(() => {
    if (!streaming) setSettledHtml(html)
  }, [html, streaming])

  const renderContext: ArtifactRenderContext = { content, language, streaming }
  const titleText = typeof title === "string" ? title : "artifact"
  const extension =
    EXTENSIONS[language ?? ""] ?? (kind === "html" ? "html" : kind === "document" ? "md" : "txt")
  const downloadName = filename ?? `${slugify(titleText)}.${extension}`
  const lineCount = content ? content.split("\n").length : 0

  let body: React.ReactNode
  if (view === "code") {
    body = renderCode ? (
      renderCode(renderContext)
    ) : (
      <ArtifactCode content={content} streaming={streaming} />
    )
  } else if (preview !== undefined) {
    body = (
      <div data-slot="artifact-preview" className="chatcn-scroll size-full overflow-auto">
        {typeof preview === "function" ? preview(renderContext) : preview}
      </div>
    )
  } else if (kind === "image" && !html && !previewSrc) {
    body = (
      <div
        data-slot="artifact-preview"
        className="chatcn-scroll grid size-full place-items-center overflow-auto p-6"
      >
        <img
          src={content}
          alt={titleText}
          className="rounded-chatcn-md shadow-chatcn-border max-h-full max-w-full object-contain"
        />
      </div>
    )
  } else if (previewSrc || settledHtml !== undefined) {
    body = (
      <iframe
        data-slot="artifact-preview"
        title={`${titleText} preview`}
        src={previewSrc}
        srcDoc={previewSrc ? undefined : settledHtml}
        sandbox={sandbox}
        className="bg-chatcn-bg size-full border-0"
      />
    )
  } else {
    body = (
      <div className="chatcn-text-13 text-chatcn-fg-subtle flex size-full items-center justify-center gap-2">
        <Spinner />
        Building preview…
      </div>
    )
  }

  return (
    <section
      aria-labelledby={titleId}
      data-slot="artifact-panel"
      data-artifact-view={view}
      data-streaming={streaming ? "" : undefined}
      data-fullscreen={isFullscreen ? "" : undefined}
      data-presentation={presentation}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented || event.key !== "Escape") return
        if (isFullscreen) {
          event.preventDefault()
          setFullscreen(false)
        } else if (onClose && presentation !== "sheet") {
          event.preventDefault()
          onClose()
        }
      }}
      className={cn(
        "bg-chatcn-bg text-chatcn-fg @container flex size-full min-h-0 min-w-0 flex-col",
        isFullscreen && "fixed inset-0 z-50",
        className,
      )}
      {...props}
    >
      <header
        data-slot="artifact-panel-header"
        className={cn(
          "flex h-12 shrink-0 items-center gap-2 ps-4 pe-2",
          !hasToolbar && "border-chatcn-border border-b",
        )}
      >
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h2 id={titleId} className="chatcn-text-14 text-chatcn-fg truncate font-medium">
            {title}
          </h2>
          {label ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 truncate max-sm:hidden">
              {label}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {actions}
          <Tooltip content={kind === "code" ? "Copy code" : "Copy"} side="bottom">
            <CopyButton
              value={() => content}
              label={kind === "code" ? "Copy code" : "Copy"}
              disabled={content.length === 0}
            />
          </Tooltip>
          <ArtifactPanelAction
            label="Download"
            disabled={content.length === 0 || streaming}
            onClick={() =>
              downloadText(content, downloadName, kind === "html" ? "text/html" : "text/plain")
            }
          >
            <DownloadIcon />
          </ArtifactPanelAction>
          {presentation === "sheet" ? null : (
            <ArtifactPanelAction
              label={isFullscreen ? "Exit full screen" : "Full screen"}
              onClick={() => setFullscreen(!isFullscreen)}
            >
              {isFullscreen ? <Minimize2Icon /> : <Maximize2Icon />}
            </ArtifactPanelAction>
          )}
          {onClose ? (
            <>
              <span aria-hidden="true" className="bg-chatcn-border mx-1 h-4 w-px" />
              <ArtifactPanelAction label="Close artifact" onClick={onClose}>
                <XIcon />
              </ArtifactPanelAction>
            </>
          ) : null}
        </div>
      </header>

      {/* An empty toolbar is only a gap: it shows when it holds a toggle, progress or versions. */}
      {hasToolbar ? (
        <div
          data-slot="artifact-panel-toolbar"
          className="border-chatcn-border flex h-10 shrink-0 items-center gap-3 border-b ps-3 pe-2"
        >
          {hasPreview ? <ViewToggle value={view} onChange={setView} panelId={bodyId} /> : null}
          <div
            aria-live="polite"
            className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5"
          >
            {streaming ? (
              <>
                <Spinner className="text-chatcn-fg" />
                <span className="text-chatcn-fg-muted">Writing…</span>
                <span aria-hidden="true" className="@max-[28rem]:hidden">
                  ·
                </span>
                <span className="tabular-nums @max-[28rem]:hidden">
                  {lineCount}
                  {" "}lines
                </span>
              </>
            ) : null}
          </div>
          {versions && versions.length > 0 ? (
            <ArtifactVersions
              versions={versions}
              value={version}
              onValueChange={onVersionChange}
              showMeta={!streaming}
              disabled={streaming}
              className="ms-auto min-w-0 flex-row-reverse"
            />
          ) : null}
        </div>
      ) : null}

      <div
        id={bodyId}
        {...(hasPreview
          ? { role: "tabpanel", "aria-label": view === "code" ? "Code" : "Preview" }
          : {})}
        data-slot="artifact-panel-body"
        className="relative min-h-0 flex-1"
      >
        {body}
        {previewError && view === "preview" ? (
          <div
            role="alert"
            className="bg-chatcn-surface shadow-chatcn-md rounded-chatcn-lg absolute inset-x-3 bottom-3 flex items-start gap-2.5 p-3"
          >
            <CircleAlertIcon className="text-chatcn-red mt-0.5 size-4 shrink-0" />
            <div className="chatcn-text-13 text-chatcn-fg min-w-0 flex-1">
              <p className="font-medium">The preview hit an error</p>
              <p className="text-chatcn-fg-muted chatcn-text-12 mt-0.5 font-mono break-words">
                {previewError}
              </p>
            </div>
            {onFixError ? (
              <Button size="sm" variant="solid" onClick={onFixError}>
                Fix error
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ArtifactLayout: the chat with the panel beside it, or a bottom sheet on small screens.
 * -----------------------------------------------------------------------------------------------*/

interface ArtifactLayoutProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The conversation. */
  children: React.ReactNode
  /** The panel, usually an `ArtifactPanel`. */
  panel: React.ReactNode
  open: boolean
  onOpenChange?: (open: boolean) => void
  /** `auto` uses the sheet below 768 px. */
  layout?: "auto" | "side" | "sheet"
  /** Panel size on open. Percent of the layout, or pixels like `"640px"`. */
  defaultSize?: ResizableSize
  minSize?: ResizableSize
  maxSize?: ResizableSize
  /** Smallest width the conversation keeps. */
  minContentSize?: ResizableSize
  /** Persist the split in localStorage under this key. */
  autoSaveId?: string
  /** Accessible name for the sheet on small screens. */
  sheetLabel?: string
}

const EXIT_MS = 200

function ArtifactLayout({
  children,
  panel,
  open,
  onOpenChange,
  layout = "auto",
  defaultSize = 45,
  minSize = "360px",
  maxSize = 75,
  minContentSize = "320px",
  autoSaveId,
  sheetLabel = "Artifact",
  className,
  ...props
}: ArtifactLayoutProps) {
  const small = useMediaQuery("(max-width: 767px)")
  const sheet = layout === "sheet" || (layout === "auto" && small)

  // Keep the side panel mounted for its exit, then let the conversation take the space back.
  const [mounted, setMounted] = React.useState(open)
  const [closing, setClosing] = React.useState(false)
  React.useEffect(() => {
    if (open) {
      setMounted(true)
      setClosing(false)
      return
    }
    if (!mounted) return
    setClosing(true)
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const id = window.setTimeout(
      () => {
        setMounted(false)
        setClosing(false)
      },
      reduce ? 0 : EXIT_MS,
    )
    return () => window.clearTimeout(id)
  }, [open, mounted])

  if (sheet) {
    return (
      <div
        data-slot="artifact-layout"
        data-presentation="sheet"
        className={cn("relative size-full min-h-0", className)}
        {...props}
      >
        {children}
        <ArtifactSheet open={open} onOpenChange={onOpenChange} label={sheetLabel}>
          {panel}
        </ArtifactSheet>
      </div>
    )
  }

  return (
    <div
      data-slot="artifact-layout"
      data-presentation="side"
      className={cn("size-full min-h-0", className)}
      {...props}
    >
      <ResizableGroup direction="horizontal" autoSaveId={autoSaveId}>
        <ResizablePanel id="chatcn-artifact-content" minSize={minContentSize}>
          {children}
        </ResizablePanel>
        {mounted ? (
          <>
            <ResizableHandle aria-label="Resize artifact panel" />
            <ResizablePanel
              id="chatcn-artifact-panel"
              defaultSize={defaultSize}
              minSize={minSize}
              maxSize={maxSize}
            >
              <div
                data-slot="artifact-layout-panel"
                data-closing={closing ? "" : undefined}
                className={cn(
                  "size-full",
                  // Enter: 16 px from the side plus opacity, 280 ms. Exit is shorter and quieter.
                  "ease-chatcn-out transition-[translate,opacity] duration-280",
                  "starting:translate-x-4 starting:opacity-0 rtl:starting:-translate-x-4",
                  "data-[closing]:translate-x-4 data-[closing]:opacity-0 data-[closing]:duration-200 rtl:data-[closing]:-translate-x-4",
                  "motion-reduce:transition-opacity motion-reduce:data-[closing]:translate-x-0 motion-reduce:starting:translate-x-0",
                )}
              >
                <LayoutContext.Provider value={{ presentation: "side" }}>
                  {panel}
                </LayoutContext.Provider>
              </div>
            </ResizablePanel>
          </>
        ) : null}
      </ResizableGroup>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Mobile sheet: 500 ms on the drawer curve, drag the grabber down to dismiss.
 * -----------------------------------------------------------------------------------------------*/

function ArtifactSheet({
  open,
  onOpenChange,
  label,
  children,
}: {
  open: boolean
  onOpenChange?: (open: boolean) => void
  label: string
  children: React.ReactNode
}) {
  const popupRef = React.useRef<HTMLDivElement>(null)
  const titleId = React.useId()
  const drag = React.useRef<{ y: number; t: number; dy: number; v: number } | null>(null)

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, t: event.timeStamp, dy: 0, v: 0 }
  }
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    const popup = popupRef.current
    if (!state || !popup) return
    const raw = event.clientY - state.y
    // Dragging up meets resistance; dragging down tracks the finger 1:1.
    const dy = raw < 0 ? -Math.sqrt(-raw) * 2 : raw
    const dt = Math.max(1, event.timeStamp - state.t)
    state.v = (dy - state.dy) / dt
    state.dy = dy
    state.t = event.timeStamp
    popup.style.transition = "none"
    popup.style.translate = `0 ${dy}px`
  }
  const onPointerUp = () => {
    const state = drag.current
    const popup = popupRef.current
    drag.current = null
    if (!state || !popup) return
    popup.style.transition = ""
    const dismiss = state.dy > popup.offsetHeight * 0.25 || state.v > 0.5
    if (dismiss) {
      popup.style.translate = "0 100%"
      onOpenChange?.(false)
    } else popup.style.translate = ""
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => onOpenChange?.(next)}>
      <Dialog.Portal>
        <Dialog.Backdrop
          className={cn(
            "bg-chatcn-scrim fixed inset-0 z-50",
            "ease-chatcn-drawer transition-opacity duration-500",
            "data-[ending-style]:opacity-0 data-[ending-style]:duration-[375ms] data-[starting-style]:opacity-0",
          )}
        />
        <Dialog.Popup
          ref={popupRef}
          // Focus the sheet itself: a focus ring and tooltip on Close would greet every open.
          initialFocus={popupRef}
          aria-labelledby={titleId}
          data-slot="artifact-sheet"
          className={cn(
            "rounded-t-chatcn-xl bg-chatcn-bg shadow-chatcn-xl fixed inset-x-0 bottom-0 z-50 flex h-[88dvh] flex-col overflow-hidden outline-none",
            "overscroll-contain pb-[env(safe-area-inset-bottom)]",
            "ease-chatcn-drawer transition-[translate,opacity] duration-500",
            "data-[ending-style]:translate-y-full data-[ending-style]:duration-[375ms] data-[starting-style]:translate-y-full",
            "motion-reduce:data-[starting-style]:translate-y-0 motion-reduce:data-[starting-style]:opacity-0",
            "motion-reduce:duration-150 motion-reduce:data-[ending-style]:translate-y-0 motion-reduce:data-[ending-style]:opacity-0",
          )}
        >
          <Dialog.Title id={titleId} className="sr-only">
            {label}
          </Dialog.Title>
          <div
            aria-hidden="true"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="flex h-5 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          >
            <span className="bg-chatcn-border-strong h-1 w-9 rounded-full" />
          </div>
          <div className="min-h-0 flex-1">
            <LayoutContext.Provider value={{ presentation: "sheet" }}>
              {children}
            </LayoutContext.Provider>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export type {
  ArtifactLayoutProps,
  ArtifactPanelActionProps,
  ArtifactPanelProps,
  ArtifactRenderContext,
  ArtifactView,
}
export { ArtifactCode, ArtifactLayout, ArtifactPanel, ArtifactPanelAction }
