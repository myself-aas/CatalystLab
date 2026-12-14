"use client"

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import * as React from "react"
import {
  PromptInput,
  PromptInputButton,
  type PromptInputStatus,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ui/chatcn/prompt-input"
import { useChatcnShellKeyboard } from "@/hooks/use-chatcn-shell-keyboard"
import {
  ArtifactIcon,
  CameraIcon,
  CompassIcon,
  FileIcon,
  ImageIcon,
  ImagesIcon,
  PlusIcon,
  WebSearchIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Tools and sources
 * -----------------------------------------------------------------------------------------------*/

interface ComposerMobileSource {
  id: string
  label: string
  icon: React.ReactNode
}

interface ComposerMobileTool {
  id: string
  label: string
  /** One line under the label. */
  description?: string
  icon: React.ReactNode
  /** Composer placeholder while the tool is on. */
  placeholder?: string
  disabled?: boolean
}

/** Camera, Photos and Files: the attach row of every mobile chat app. */
const composerMobileSources: ComposerMobileSource[] = [
  { id: "camera", label: "Camera", icon: <CameraIcon /> },
  { id: "photos", label: "Photos", icon: <ImagesIcon /> },
  { id: "files", label: "Files", icon: <FileIcon /> },
]

const composerMobileTools: ComposerMobileTool[] = [
  {
    id: "web-search",
    label: "Web search",
    description: "Search the web and cite sources",
    icon: <WebSearchIcon />,
    placeholder: "Search the web…",
  },
  {
    id: "deep-research",
    label: "Deep research",
    description: "Read dozens of sources, then write a report",
    icon: <CompassIcon />,
    placeholder: "Describe what to research…",
  },
  {
    id: "image",
    label: "Image",
    description: "Create or edit an image",
    icon: <ImageIcon />,
    placeholder: "Describe an image…",
  },
  {
    id: "canvas",
    label: "Canvas",
    description: "Draft code or a document side by side",
    icon: <ArtifactIcon />,
    placeholder: "Describe what to write…",
  },
]

/* -------------------------------------------------------------------------------------------------
 * ComposerMobile
 * -----------------------------------------------------------------------------------------------*/

interface ComposerMobileProps
  extends Omit<React.ComponentProps<"div">, "onSubmit" | "defaultValue"> {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Send button or Cmd/Ctrl+Enter. On touch screens Enter adds a line. */
  onSubmit?: (message: { text: string; tools: string[] }) => void
  /** `streaming` turns Send into Stop in the same footprint. */
  status?: PromptInputStatus
  onStop?: () => void
  disabled?: boolean
  /** Default "Message…". A tool with its own placeholder overrides it while on. */
  placeholder?: string
  /** Attach sources in the sheet. Pass `[]` to hide the row. */
  sources?: ComposerMobileSource[]
  /** Toggleable tools in the sheet. Pass `[]` to hide the list. */
  tools?: ComposerMobileTool[]
  /** Ids of the tools that are on. Controlled with `onToolsChange`, or uncontrolled. */
  activeTools?: string[]
  defaultActiveTools?: string[]
  onToolsChange?: (ids: string[]) => void
  /** One tool turned on or off from the sheet or its chip. */
  onToolSelect?: (id: string, active: boolean) => void
  /** A source picked in the sheet. Open the camera, photo library or file picker from here. */
  onAttach?: (sourceId: string) => void
  /** Above the input row: attachments or context chips. Active tools show as chips here too. */
  header?: React.ReactNode
  /**
   * - `sticky` (default): bottom of a scrolling column.
   * - `fixed`: bottom of the viewport, for a full-page chat.
   * - `absolute`: bottom of a positioned parent, for frames and demos.
   */
  position?: "sticky" | "fixed" | "absolute"
  /** Override the measured keyboard height in px, for demos and tests. */
  keyboardInset?: number
  /** Tools sheet. Controlled with `onSheetOpenChange`, or uncontrolled. */
  sheetOpen?: boolean
  defaultSheetOpen?: boolean
  onSheetOpenChange?: (open: boolean) => void
  /** Portal container for the sheet. */
  container?: DialogPrimitive.Portal.Props["container"]
}

const positions = {
  sticky: "sticky bottom-0",
  fixed: "fixed inset-x-0 bottom-0 z-40",
  absolute: "absolute inset-x-0 bottom-0 z-10",
}

/**
 * The phone composer. One row: tools, a growing field and Send. It rides the on-screen keyboard
 * (iOS overlays the keyboard instead of resizing the page, so the composer moves itself up by the
 * covered height, tracking it without a transition) and drops the home-indicator padding while the
 * keyboard is up. Tools and attach sources live in a bottom sheet.
 */
function ComposerMobile({
  value: valueProp,
  defaultValue = "",
  onValueChange,
  onSubmit,
  status = "idle",
  onStop,
  disabled = false,
  placeholder = "Message…",
  sources = composerMobileSources,
  tools = composerMobileTools,
  activeTools: activeProp,
  defaultActiveTools = [],
  onToolsChange,
  onToolSelect,
  onAttach,
  header,
  position = "sticky",
  keyboardInset,
  sheetOpen: sheetProp,
  defaultSheetOpen = false,
  onSheetOpenChange,
  container,
  className,
  style,
  ...props
}: ComposerMobileProps) {
  const [valueState, setValueState] = React.useState(defaultValue)
  const value = valueProp ?? valueState
  const setValue = (next: string) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  const [activeState, setActiveState] = React.useState(defaultActiveTools)
  const active = activeProp ?? activeState
  const setTool = (id: string, on: boolean) => {
    const next = on ? [...active.filter((t) => t !== id), id] : active.filter((t) => t !== id)
    if (activeProp === undefined) setActiveState(next)
    onToolsChange?.(next)
    onToolSelect?.(id, on)
  }

  const [sheetState, setSheetState] = React.useState(defaultSheetOpen)
  const sheetOpen = sheetProp ?? sheetState
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const setSheet = (open: boolean) => {
    // Lower the keyboard first: a sheet under a keyboard is half hidden.
    if (open) textareaRef.current?.blur()
    if (sheetProp === undefined) setSheetState(open)
    onSheetOpenChange?.(open)
  }

  const measured = useChatcnShellKeyboard({ enabled: keyboardInset === undefined })
  const inset = keyboardInset ?? measured.inset
  const keyboardOpen = inset > 0

  const activeTools = tools.filter((t) => active.includes(t.id))
  const toolPlaceholder = activeTools.find((t) => t.placeholder)?.placeholder
  const hasSheet = sources.length > 0 || tools.length > 0

  return (
    <div
      data-slot="composer-mobile"
      data-keyboard={keyboardOpen ? "open" : "closed"}
      className={cn(
        positions[position],
        "bg-chatcn-bg flex w-full flex-col gap-2 px-3 pt-2",
        // A short fade above the composer so text scrolls under it instead of being cut.
        "before:bg-chatcn-bg before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:[mask-image:linear-gradient(to_top,black,transparent)]",
        keyboardOpen ? "pb-3" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        className,
      )}
      // Tracks the keyboard frame by frame: a transition here would lag behind it.
      style={{ ...style, translate: inset ? `0 ${-inset}px` : undefined }}
      {...props}
    >
      {header || activeTools.length ? (
        <div
          data-slot="composer-mobile-header"
          className="flex min-w-0 flex-wrap items-center gap-1.5"
        >
          {activeTools.map((tool) => (
            <span
              key={tool.id}
              data-slot="composer-mobile-chip"
              className="bg-chatcn-fill chatcn-text-13 text-chatcn-fg rounded-chatcn-md inline-flex h-8 items-center gap-1.5 ps-2.5 pe-0.5 [&>svg]:size-3.5"
            >
              {tool.icon}
              {tool.label}
              <button
                type="button"
                aria-label={`Turn off ${tool.label}`}
                onClick={() => setTool(tool.id, false)}
                className="chatcn-focus rounded-chatcn-sm text-chatcn-fg-subtle hover:text-chatcn-fg relative grid size-7 place-items-center outline-none before:absolute before:-inset-1.5 before:content-['']"
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          ))}
          {header}
        </div>
      ) : null}

      <PromptInput
        variant="minimal"
        value={value}
        onValueChange={setValue}
        onSubmit={({ text }) => {
          onSubmit?.({ text, tools: active })
          setValue("")
        }}
        status={status}
        onStop={onStop}
        disabled={disabled}
        className="items-end"
      >
        {hasSheet ? (
          <PromptInputButton
            tooltip="Add photos, files and tools"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            data-slot="composer-mobile-tools"
            onClick={() => setSheet(true)}
            className="rounded-full"
          >
            <PlusIcon />
          </PromptInputButton>
        ) : null}
        <PromptInputTextarea
          ref={textareaRef}
          placeholder={toolPlaceholder ?? placeholder}
          enterKeyHint="send"
          className="chatcn-text-16 max-h-[30dvh]"
        />
        <PromptInputSubmit className="pointer-coarse:size-11" />
      </PromptInput>

      {hasSheet ? (
        <ToolsSheet
          open={sheetOpen}
          onOpenChange={setSheet}
          sources={sources}
          tools={tools}
          active={active}
          container={container}
          onAttach={(id) => {
            onAttach?.(id)
            setSheet(false)
          }}
          onToggle={(id, on) => {
            setTool(id, on)
            if (on) setSheet(false)
          }}
        />
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Tools sheet: 500 ms on the drawer curve, drag the grabber down to dismiss.
 * -----------------------------------------------------------------------------------------------*/

interface ToolsSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sources: ComposerMobileSource[]
  tools: ComposerMobileTool[]
  active: string[]
  container?: DialogPrimitive.Portal.Props["container"]
  onAttach: (id: string) => void
  onToggle: (id: string, on: boolean) => void
}

function ToolsSheet({
  open,
  onOpenChange,
  sources,
  tools,
  active,
  container,
  onAttach,
  onToggle,
}: ToolsSheetProps) {
  const popupRef = React.useRef<HTMLDivElement>(null)
  const drag = React.useRef<{ y: number; t: number; dy: number; v: number } | null>(null)

  const backdropRef = React.useRef<HTMLDivElement>(null)
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // The whole header drags, like the grabber; its Close button stays a button.
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, t: event.timeStamp, dy: 0, v: 0 }
  }
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    const popup = popupRef.current
    if (!state || !popup) return
    const raw = event.clientY - state.y
    // Up meets resistance; down tracks the finger 1:1.
    const dy = raw < 0 ? -Math.sqrt(-raw) * 2 : raw
    const dt = Math.max(1, event.timeStamp - state.t)
    state.v = (dy - state.dy) / dt
    state.dy = dy
    state.t = event.timeStamp
    popup.style.transition = "none"
    popup.style.translate = `0 ${dy}px`
    // The scrim lifts with the sheet, so the page behind reads as coming back.
    const backdrop = backdropRef.current
    if (backdrop) {
      backdrop.style.transition = "none"
      backdrop.style.opacity = String(1 - Math.max(0, dy) / popup.offsetHeight)
    }
  }
  const onPointerUp = () => {
    const state = drag.current
    const popup = popupRef.current
    drag.current = null
    if (!state || !popup) return
    popup.style.transition = ""
    const backdrop = backdropRef.current
    if (backdrop) {
      backdrop.style.transition = ""
      backdrop.style.opacity = ""
    }
    // A flick (over 0.11 px/ms) or a drag past a quarter of the height dismisses.
    if (state.dy > popup.offsetHeight * 0.25 || state.v > 0.11) {
      popup.style.translate = "0 100%"
      onOpenChange(false)
    } else popup.style.translate = ""
  }

  return (
    <DialogPrimitive.Root
      open={open}
      // The popup unmounts after its exit, so a drag offset left inline never outlives a close.
      onOpenChange={(next) => onOpenChange(next)}
    >
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Backdrop
          ref={backdropRef}
          className={cn(
            "bg-chatcn-scrim fixed inset-0 z-50",
            "ease-chatcn-drawer transition-opacity duration-500",
            "data-[ending-style]:opacity-0 data-[ending-style]:duration-[375ms] data-[starting-style]:opacity-0",
          )}
        />
        <DialogPrimitive.Popup
          ref={popupRef}
          initialFocus={popupRef}
          data-slot="composer-mobile-sheet"
          className={cn(
            "rounded-t-chatcn-2xl bg-chatcn-surface shadow-chatcn-xl fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col outline-none",
            "overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]",
            "ease-chatcn-drawer transition-[translate,opacity] duration-500",
            "data-[ending-style]:translate-y-full data-[ending-style]:duration-[375ms] data-[starting-style]:translate-y-full",
            "motion-reduce:data-[starting-style]:translate-y-0 motion-reduce:data-[starting-style]:opacity-0",
            "motion-reduce:duration-150 motion-reduce:data-[ending-style]:translate-y-0 motion-reduce:data-[ending-style]:opacity-0",
            "forced-colors:outline-1 forced-colors:outline-solid",
          )}
        >
          <div
            data-slot="composer-mobile-sheet-handle"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="flex shrink-0 cursor-grab touch-none flex-col select-none active:cursor-grabbing"
          >
            <div aria-hidden="true" className="flex h-6 items-center justify-center">
              <span className="bg-chatcn-border-strong h-1 w-9 rounded-full" />
            </div>
            <div className="flex items-center justify-between px-5 pb-3">
              <DialogPrimitive.Title className="chatcn-text-16 text-chatcn-fg font-semibold">
                Add to message
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label="Close"
                className="chatcn-focus text-chatcn-fg-subtle hover:text-chatcn-fg hover:bg-chatcn-fill-hover -me-2 grid size-11 place-items-center rounded-full outline-none"
              >
                <XIcon aria-hidden="true" className="size-4.5" />
              </DialogPrimitive.Close>
            </div>
          </div>
          <div className="chatcn-scroll min-h-0 overflow-y-auto overscroll-contain px-3">
            {sources.length ? (
              <fieldset className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 px-2 pt-0 pb-4">
                <legend className="sr-only">Attach</legend>
                {sources.map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    data-slot="composer-mobile-source"
                    onClick={() => onAttach(source.id)}
                    className={cn(
                      "chatcn-focus chatcn-press bg-chatcn-fill-hover rounded-chatcn-lg text-chatcn-fg flex h-20 flex-col items-center justify-center gap-2 outline-none",
                      "hover:bg-chatcn-fill-active transition-[background-color,scale] duration-150",
                      "[&_svg]:text-chatcn-fg-muted [&_svg]:size-5.5",
                    )}
                  >
                    {source.icon}
                    <span className="chatcn-text-13 font-medium">{source.label}</span>
                  </button>
                ))}
              </fieldset>
            ) : null}
            {tools.length ? (
              <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0 pb-2">
                <legend className="sr-only">Tools</legend>
                {tools.map((tool) => {
                  const on = active.includes(tool.id)
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      role="switch"
                      aria-checked={on}
                      disabled={tool.disabled}
                      data-slot="composer-mobile-tool"
                      onClick={() => onToggle(tool.id, !on)}
                      className={cn(
                        "chatcn-focus rounded-chatcn-lg flex min-h-14 w-full items-center gap-4 px-2 py-2 text-start outline-none",
                        "hover:bg-chatcn-fill transition-[background-color] duration-150",
                        "disabled:opacity-50",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="text-chatcn-fg-muted grid size-5 shrink-0 place-items-center [&_svg]:size-5"
                      >
                        {tool.icon}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="chatcn-text-15 text-chatcn-fg">{tool.label}</span>
                        {tool.description ? (
                          <span className="chatcn-text-13 text-chatcn-fg-subtle truncate">
                            {tool.description}
                          </span>
                        ) : null}
                      </span>
                      <SwitchMark on={on} />
                    </button>
                  )
                })}
              </fieldset>
            ) : null}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** The visual half of a switch row. The row itself is the `role="switch"` control. */
function SwitchMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "ease-chatcn-standard relative h-5 w-8 shrink-0 rounded-full transition-[background-color] duration-150",
        on ? "bg-chatcn-accent" : "bg-chatcn-fill-active",
      )}
    >
      <span
        className={cn(
          "shadow-chatcn-xs absolute start-0.5 top-0.5 size-4 rounded-full",
          "ease-chatcn-out transition-[translate,background-color] duration-200 motion-reduce:transition-none",
          // Off is a muted thumb, on is an ink track: readable in both themes without color.
          on
            ? "bg-chatcn-accent-fg translate-x-3 rtl:-translate-x-3"
            : "bg-chatcn-fg-faint translate-x-0",
        )}
      />
    </span>
  )
}

export type { ComposerMobileProps, ComposerMobileSource, ComposerMobileTool }
export { ComposerMobile, composerMobileSources, composerMobileTools }
