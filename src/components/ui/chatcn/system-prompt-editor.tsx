"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { CheckIcon, ChevronDownIcon, HistoryIcon } from "@/lib/chatcn-icons"
import { estimateTokens, parseTemplate } from "@/lib/chatcn-prompt-template"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface PromptVersion {
  id: string
  content: string
  savedAt: Date | number | string
  author?: string
  /** A short name, for example "Shorter refund policy". Defaults to "Version n". */
  label?: string
}

type PromptSaveStatus = "idle" | "saving" | "saved" | "error"

interface SystemPromptEditorProps
  extends Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "title" | "children"> {
  /** The saved prompt. The editor keeps its own draft until Save. */
  value?: string
  defaultValue?: string
  /** Every edit to the draft. */
  onDraftChange?: (draft: string) => void
  /** Save the draft. Cmd/Ctrl+S also saves. Return a promise to show Saving; throw to show the error. */
  onSave?: (content: string) => void | Promise<void>
  /** Saved versions, newest first. Restoring one loads it as an unsaved draft. */
  versions?: PromptVersion[]
  onRestore?: (version: PromptVersion) => void
  /** Token counter. Defaults to a four-characters-per-token estimate, shown with `≈`. */
  countTokens?: (text: string) => number
  /** Shows a meter: quiet below 80%, amber up to the budget, red past it. */
  tokenBudget?: number
  /** Show line numbers in a gutter. */
  lineNumbers?: boolean
  /**
   * Variables the prompt is rendered with. `{{name}}` placeholders not in the list get an amber
   * wavy underline. Leave unset to treat every placeholder as known.
   */
  variables?: string[]
  /** Default "System prompt". */
  title?: React.ReactNode
  placeholder?: string
  /** Height before the prompt scrolls inside. Default 360. */
  maxHeight?: number | string
  /** Default 160. */
  minHeight?: number | string
  readOnly?: boolean
  disabled?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "
const TAG = /(<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?\/?>)/g

function toDate(value: Date | number | string) {
  return value instanceof Date ? value : new Date(value)
}

function relativeTime(date: Date, now: number) {
  const s = Math.round((now - date.getTime()) / 1000)
  if (s < 45) return "Just now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m}${NBSP}min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}${NBSP}h ago`
  const d = Math.round(h / 24)
  if (d === 1) return "Yesterday"
  if (d < 7) return `${d}${NBSP}days ago`
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

/** Platform-aware shortcut label. */
function useModKey() {
  const [mac, setMac] = React.useState(true)
  React.useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
  }, [])
  return mac ? "⌘" : "Ctrl"
}

/** Text runs inside a line: XML-style tags recede to gray, everything else is plain. */
function PlainRun({ text }: { text: string }) {
  if (!text.includes("<")) return <>{text}</>
  const parts = text.split(TAG)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="text-chatcn-fg-subtle">
            {part}
          </span>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}

/**
 * The highlighted copy of one line. It must lay out exactly like the textarea: same font, size,
 * line height, padding and wrapping, and no change in weight or letter spacing on any run.
 */
function MirrorLine({ line, known }: { line: string; known: Set<string> | null }) {
  if (line === "") return <>{"​"}</>
  return (
    <>
      {parseTemplate(line).map((segment) => {
        if (segment.type === "text") return <PlainRun key={segment.start} text={segment.text} />
        const unknown = known !== null && !known.has(segment.name)
        return (
          <span
            key={segment.start}
            data-variable={segment.name}
            data-unknown={unknown ? "" : undefined}
            className={cn(
              "rounded-[3px]",
              unknown
                ? "bg-chatcn-amber-bg text-chatcn-amber decoration-chatcn-amber underline decoration-wavy decoration-1 underline-offset-[3px]"
                : "bg-chatcn-blue-bg text-chatcn-blue shadow-[0_0_0_1px_var(--chatcn-blue-bg)]",
            )}
          >
            <span className="opacity-60">{"{{"}</span>
            {segment.text.slice(2, -2)}
            <span className="opacity-60">{"}}"}</span>
          </span>
        )
      })}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Token meter
 * -----------------------------------------------------------------------------------------------*/

function TokenMeter({
  count,
  budget,
  estimated,
}: {
  count: number
  budget?: number
  estimated: boolean
}) {
  const ratio = budget ? count / budget : 0
  const level = !budget ? "none" : ratio > 1 ? "over" : ratio >= 0.8 ? "near" : "ok"
  const label = `${estimated ? "About " : ""}${count.toLocaleString()} tokens${budget ? ` of ${budget.toLocaleString()}` : ""}`
  return (
    <span
      data-slot="system-prompt-tokens"
      data-token-level={level}
      className={cn(
        "chatcn-text-12 flex min-w-0 items-center gap-2 tabular-nums",
        level === "over"
          ? "text-chatcn-red"
          : level === "near"
            ? "text-chatcn-amber"
            : "text-chatcn-fg-subtle",
      )}
    >
      {budget ? (
        // biome-ignore lint/a11y/useSemanticElements: a native meter cannot be styled consistently
        <span
          role="meter"
          aria-label="Token budget"
          aria-valuemin={0}
          aria-valuemax={budget}
          aria-valuenow={Math.min(count, budget)}
          aria-valuetext={label}
          className="bg-chatcn-fill-active relative h-1 w-12 shrink-0 overflow-hidden rounded-full"
        >
          <span
            className={cn(
              "absolute inset-y-0 start-0 w-full origin-left rounded-full rtl:origin-right",
              level === "over"
                ? "bg-chatcn-red"
                : level === "near"
                  ? "bg-chatcn-amber"
                  : "bg-chatcn-accent",
            )}
            style={{ transform: `scaleX(${Math.min(1, ratio)})` }}
          />
        </span>
      ) : null}
      <span aria-hidden={budget ? true : undefined} dir="ltr" className="truncate">
        {estimated ? "≈ " : ""}
        {count.toLocaleString()}
        {budget ? ` / ${budget.toLocaleString()}` : ""} tokens
        {level === "over" ? `, ${(count - (budget ?? 0)).toLocaleString()} over` : ""}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SystemPromptEditor
 * -----------------------------------------------------------------------------------------------*/

/**
 * An editor for system prompts. A plain textarea sits over a highlighted copy of its text, so the
 * caret, selection, undo, spellcheck and IME composition are all native. `{{variables}}` are
 * tinted, unknown ones get a wavy underline, XML tags recede. Tokens are counted live against a
 * budget, saved versions can be restored, and Cmd/Ctrl+S saves.
 */
/** The clock once mounted; null while rendering, which must not read it (Next.js prerender). */
function useMountedNow() {
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => setNow(Date.now()), [])
  return now
}

function SystemPromptEditor({
  value,
  defaultValue = "",
  onDraftChange,
  onSave,
  versions,
  onRestore,
  countTokens,
  tokenBudget,
  lineNumbers = false,
  variables,
  title = "System prompt",
  placeholder = "You are a support agent for a payments API. Answer in two short paragraphs…",
  maxHeight = 360,
  minHeight = 160,
  readOnly = false,
  disabled = false,
  className,
  id: idProp,
  ...props
}: SystemPromptEditorProps) {
  const now = useMountedNow()
  const autoId = React.useId()
  const id = idProp ?? autoId
  const [savedState, setSavedState] = React.useState(value ?? defaultValue)
  const saved = value ?? savedState
  const [draft, setDraftState] = React.useState(saved)
  const [status, setStatus] = React.useState<PromptSaveStatus>("idle")
  const [restored, setRestored] = React.useState<PromptVersion | null>(null)
  const savedTimer = React.useRef(0)
  const mod = useModKey()

  // A new saved value from outside replaces the draft only when there are no unsaved edits.
  const prevSaved = React.useRef(saved)
  React.useEffect(() => {
    if (prevSaved.current === saved) return
    const wasDirty = draft !== prevSaved.current
    prevSaved.current = saved
    if (!wasDirty) setDraftState(saved)
  }, [saved, draft])
  React.useEffect(() => () => window.clearTimeout(savedTimer.current), [])

  const setDraft = (next: string) => {
    setDraftState(next)
    onDraftChange?.(next)
    if (status === "saved" || status === "error") setStatus("idle")
  }

  const dirty = draft !== saved
  const editable = !readOnly && !disabled
  const canSave = dirty && editable && status !== "saving" && onSave !== undefined

  const save = async () => {
    if (!canSave) return
    setStatus("saving")
    try {
      await onSave?.(draft)
      if (value === undefined) setSavedState(draft)
      prevSaved.current = draft
      setRestored(null)
      setStatus("saved")
      window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(() => setStatus("idle"), 2000)
    } catch {
      setStatus("error")
    }
  }

  const tokens = React.useMemo(() => (countTokens ?? estimateTokens)(draft), [countTokens, draft])
  const lines = React.useMemo(() => draft.split("\n"), [draft])
  const known = React.useMemo(() => (variables ? new Set(variables) : null), [variables])
  const placeholders = React.useMemo(() => {
    const names = new Set<string>()
    for (const s of parseTemplate(draft)) if (s.type === "variable") names.add(s.name)
    return [...names]
  }, [draft])
  const unknownCount = known ? placeholders.filter((n) => !known.has(n)).length : 0
  const digits = String(lines.length).length
  const currentVersion = versions?.find((v) => v.content === saved)

  const size = (v: number | string) => (typeof v === "number" ? `${v}px` : v)

  const statusText =
    status === "saving"
      ? "Saving"
      : status === "saved"
        ? "Saved"
        : status === "error"
          ? "Couldn't save. Check your connection and press Save again."
          : restored && dirty
            ? `Restored ${restored.label ?? "an older version"}. Save to keep it.`
            : dirty
              ? "Unsaved changes"
              : null

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Cmd/Ctrl+S bubbles up from the controls inside
    <div
      data-slot="system-prompt-editor"
      data-dirty={dirty ? "" : undefined}
      data-save-status={status}
      onKeyDown={(event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          event.key.toLowerCase() === "s" &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault()
          void save()
        }
      }}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg flex min-w-0 flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        // Disabled sinks the card and steps the prompt down the gray ramp. No fade: every line
        // of text keeps its contrast.
        disabled && "bg-chatcn-bg-subtle shadow-chatcn-border",
        className,
      )}
      {...props}
    >
      {/* Header */}
      <div className="border-chatcn-border/70 flex h-11 shrink-0 items-center gap-2 border-b ps-4 pe-2">
        <label htmlFor={id} className="chatcn-text-14 min-w-0 truncate font-medium">
          {title}
        </label>
        {readOnly ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">Read only</span>
        ) : null}
        {placeholders.length > 0 ? (
          <span
            dir="ltr"
            className="chatcn-text-12 text-chatcn-fg-subtle hidden shrink-0 tabular-nums sm:inline"
          >
            {placeholders.length} {placeholders.length === 1 ? "variable" : "variables"}
            {unknownCount > 0 ? (
              <span className="text-chatcn-amber">, {unknownCount} unknown</span>
            ) : null}
          </span>
        ) : null}
        <span className="flex-1" />
        {versions && versions.length > 0 ? (
          <Menu>
            <MenuTrigger
              render={<Button size="sm" />}
              disabled={disabled}
              className="pointer-coarse:h-11"
            >
              <HistoryIcon />
              History
              <ChevronDownIcon className="text-chatcn-fg-subtle -me-0.5" />
            </MenuTrigger>
            <MenuContent align="end" className="w-72">
              <MenuGroup>
                <MenuLabel>
                  {versions.length} saved {versions.length === 1 ? "version" : "versions"}
                </MenuLabel>
                {versions.map((version, index) => {
                  const current = version === currentVersion
                  const name = version.label ?? `Version ${versions.length - index}`
                  const date = toDate(version.savedAt)
                  return (
                    <MenuItem
                      key={version.id}
                      disabled={readOnly}
                      onClick={() => {
                        if (current && !dirty) return
                        setDraft(version.content)
                        setRestored({ ...version, label: name })
                        onRestore?.(version)
                      }}
                      className="items-start py-2"
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate">{name}</span>
                        <span className="chatcn-text-12 text-chatcn-fg-subtle truncate tabular-nums">
                          <time dateTime={date.toISOString()}>
                            {relativeTime(date, now ?? date.getTime())}
                          </time>
                          {version.author ? ` · ${version.author}` : ""}
                        </span>
                      </span>
                      {current ? (
                        <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-1 pt-0.5">
                          <CheckIcon aria-hidden="true" className="size-3.5!" />
                          Current
                        </span>
                      ) : null}
                    </MenuItem>
                  )
                })}
              </MenuGroup>
            </MenuContent>
          </Menu>
        ) : null}
        <CopyButton
          size="icon-sm"
          label="Copy prompt"
          value={() => draft}
          disabled={draft === ""}
          className="pointer-coarse:size-11"
        />
      </div>

      {/* Editor: the textarea and its highlighted mirror share one scroll container. */}
      <div
        data-slot="system-prompt-scroll"
        className="chatcn-scroll relative overflow-y-auto overscroll-contain"
        style={{ maxHeight: size(maxHeight) }}
      >
        <div
          className="relative"
          style={
            {
              minHeight: size(minHeight),
              "--gutter": lineNumbers ? `calc(${Math.max(2, digits)}ch + 1.75rem)` : "0px",
            } as React.CSSProperties
          }
        >
          <div
            aria-hidden="true"
            data-slot="system-prompt-mirror"
            className={cn(
              "chatcn-text-13 py-3 font-mono leading-5 select-none rtl:font-sans",
              disabled && "text-chatcn-fg-muted",
            )}
          >
            {lines.map((line, index) => (
              <div key={index} className="flex">
                {lineNumbers ? (
                  <span className="text-chatcn-fg-subtle w-(--gutter) shrink-0 ps-3 pe-3 text-end tabular-nums">
                    {index + 1}
                  </span>
                ) : null}
                <span
                  className={cn(
                    "min-w-0 flex-1 break-words whitespace-pre-wrap",
                    lineNumbers ? "ps-3 pe-4" : "px-4",
                  )}
                >
                  {draft === "" ? "​" : <MirrorLine line={line} known={known} />}
                </span>
              </div>
            ))}
          </div>
          {lineNumbers ? (
            <span
              aria-hidden="true"
              className="bg-chatcn-border/60 pointer-events-none absolute inset-y-0 start-(--gutter) w-px"
            />
          ) : null}
          <textarea
            id={id}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            readOnly={readOnly}
            disabled={disabled}
            placeholder={placeholder}
            spellCheck={false}
            autoComplete="off"
            aria-describedby={`${id}-status`}
            className={cn(
              "chatcn-text-13 absolute inset-y-0 start-(--gutter) end-0 block h-full resize-none overflow-hidden bg-transparent py-3 font-mono leading-5 break-words whitespace-pre-wrap outline-none rtl:font-sans",
              lineNumbers ? "ps-3 pe-4" : "px-4",
              "caret-chatcn-fg text-transparent",
              "placeholder:text-chatcn-fg-subtle",
              "selection:bg-chatcn-accent/20",
              "disabled:cursor-not-allowed",
            )}
          />
        </div>
      </div>

      {/* Footer */}
      <div className="border-chatcn-border/70 flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t py-1.5 ps-4 pe-2">
        <TokenMeter count={tokens} budget={tokenBudget} estimated={countTokens === undefined} />
        <span className="flex-1" />
        <p
          id={`${id}-status`}
          aria-live="polite"
          className={cn(
            "chatcn-text-12 flex min-w-0 items-center gap-1.5",
            status === "error"
              ? "text-chatcn-red"
              : dirty
                ? "text-chatcn-fg-muted"
                : "text-chatcn-fg-subtle",
          )}
        >
          {status === "saved" ? (
            <CheckIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
            />
          ) : dirty && status === "idle" ? (
            <span aria-hidden="true" className="bg-chatcn-fg size-1.5 shrink-0 rounded-full" />
          ) : null}
          {statusText ? <span className="min-w-0 text-pretty">{statusText}</span> : null}
        </p>
        {onSave && !readOnly ? (
          <span className="flex shrink-0 items-center gap-1">
            {dirty && status !== "saving" ? (
              <Button
                size="sm"
                disabled={disabled}
                onClick={() => {
                  setDraft(saved)
                  setRestored(null)
                }}
                className="pointer-coarse:h-11"
              >
                Discard
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="solid"
              disabled={!canSave}
              onClick={() => void save()}
              aria-keyshortcuts="Meta+S Control+S"
              className="min-w-[4.5rem] pe-1.5 pointer-coarse:h-11"
            >
              {status === "saving" ? <Spinner /> : null}
              Save
              <Kbd
                dir="ltr"
                className="bg-chatcn-primary-fg/15 text-chatcn-primary-fg/70 h-4 min-w-4 shadow-none"
              >
                {mod === "Ctrl" ? "Ctrl S" : "⌘S"}
              </Kbd>
            </Button>
          </span>
        ) : null}
      </div>
    </div>
  )
}

export type { PromptSaveStatus, PromptVersion, SystemPromptEditorProps }
export { SystemPromptEditor }
