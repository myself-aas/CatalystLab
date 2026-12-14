"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  CircleAlertIcon,
  CircleCheckIcon,
  EyeIcon,
  EyeOffIcon,
  Trash2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** What `onValidate` returns: a boolean, or a verdict with a line of detail. */
type ApiKeyValidation = boolean | { valid: boolean; message?: React.ReactNode }

/** A stored key, described without the key itself. Keep the full key on your server. */
interface ApiKeySaved {
  /** The public prefix, for example `sk-ant-`. */
  prefix?: string
  /** The last four characters. */
  last4: string
  addedAt?: Date | number | string
  lastUsedAt?: Date | number | string
  /** Who added it, for shared workspaces. */
  addedBy?: string
}

/**
 * - `empty`: nothing typed.
 * - `typing`: a key is in the field and has not been checked.
 * - `validating`: `onValidate` is running.
 * - `valid`: the provider accepted it.
 * - `invalid`: wrong format, or the provider rejected it.
 * - `error`: the check itself failed (network, timeout).
 * - `saving`, `saved`, `removing`.
 */
type ApiKeyState =
  | "empty"
  | "typing"
  | "validating"
  | "valid"
  | "invalid"
  | "error"
  | "saving"
  | "saved"
  | "removing"

/** Known key formats. Patterns are loose on length so new key versions keep passing. */
interface ApiKeyFormat {
  pattern: RegExp
  /** How to fix a key that does not match, for example "Anthropic keys start with sk-ant-." */
  hint: string
  placeholder: string
}

const apiKeyFormats = {
  anthropic: {
    pattern: /^sk-ant-[A-Za-z0-9_-]{32,}$/,
    hint: "Anthropic keys start with sk-ant-.",
    placeholder: "sk-ant-api03-…",
  },
  openai: {
    pattern: /^sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}$/,
    hint: "OpenAI keys start with sk- or sk-proj-.",
    placeholder: "sk-proj-…",
  },
  google: {
    pattern: /^AIza[0-9A-Za-z_-]{35}$/,
    hint: "Google AI keys start with AIza and are 39 characters long.",
    placeholder: "AIza…",
  },
  openrouter: {
    pattern: /^sk-or-v1-[a-f0-9]{64}$/,
    hint: "OpenRouter keys start with sk-or-v1-.",
    placeholder: "sk-or-v1-…",
  },
  groq: {
    pattern: /^gsk_[A-Za-z0-9]{32,}$/,
    hint: "Groq keys start with gsk_.",
    placeholder: "gsk_…",
  },
  xai: {
    pattern: /^xai-[A-Za-z0-9]{32,}$/,
    hint: "xAI keys start with xai-.",
    placeholder: "xai-…",
  },
} satisfies Record<string, ApiKeyFormat>

interface ApiKeyInputProps
  extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue" | "children"> {
  /** Default "API key". */
  label?: React.ReactNode
  /** One line under the label, for example where the key is stored. */
  description?: React.ReactNode
  /** Provider name, used in status copy: "Checking with Anthropic". */
  provider?: string
  /**
   * Provider mark before the label. chatcn bundles no provider logos: pass your own 16 px node
   * (with the provider's permission).
   */
  logo?: React.ReactNode
  /** Trailing slot in the label row, for example a "Create a key" link. */
  action?: React.ReactNode
  /** Format check that runs on blur, paste and save. A key that fails never reaches `onValidate`. */
  pattern?: RegExp
  /** How to fix a key that fails `pattern`. */
  formatHint?: string
  /** Default "Paste your key…". Give an example, like `sk-ant-api03-…`. */
  placeholder?: string
  /** Initial key. Set on the input's value only, never written to an attribute. */
  defaultValue?: string
  /** Called on every change. Keep the key in memory, never in logs or analytics. */
  onValueChange?: (key: string) => void
  /**
   * Live check against the provider, run after a paste, on Enter and before saving. Return a
   * boolean or `{ valid, message }`; throw when the check itself fails. The signal aborts when
   * the key changes.
   */
  onValidate?: (
    key: string,
    context: { signal: AbortSignal },
  ) => ApiKeyValidation | Promise<ApiKeyValidation>
  /** Check pasted keys right away. Default true. */
  validateOnPaste?: boolean
  /** Store the key. Shows Save key when set. Return a promise to show Saving; throw to show the error. */
  onSave?: (key: string) => void | Promise<void>
  /** The stored key. Controlled: pass `null` for none. */
  saved?: ApiKeySaved | null
  /** Uncontrolled initial stored key. */
  defaultSaved?: ApiKeySaved | null
  /** Delete the stored key. Shows Remove when set, behind a confirmation. */
  onRemove?: () => void | Promise<void>
  /** Override the validation display, for checks you run yourself. */
  status?: "validating" | "valid" | "invalid" | "error"
  /** Override the status line under the field. */
  message?: React.ReactNode
  /** Open the remove confirmation on mount. For previews and docs. */
  defaultConfirmingRemove?: boolean
  disabled?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const DOT = "•"
const NBSP = " "
const MIN_CHECKING_MS = 400

/** The public prefix of a key, like `sk-ant-` or `gsk_`. Empty when there is none. */
function keyPrefix(key: string) {
  const match = /^(?:[A-Za-z]{2,5}[-_](?:[A-Za-z]{2,7}\d{0,2}[-_])?(?:v\d[-_])?|AIza)/.exec(key)
  const prefix = match?.[0] ?? ""
  // Never show more than a third of a short key.
  return prefix.length * 3 > key.length ? "" : prefix
}

/** Describe a key without holding it: prefix and last four. */
function describeKey(key: string): ApiKeySaved {
  const prefix = keyPrefix(key)
  return { ...(prefix ? { prefix } : {}), last4: key.length >= 12 ? key.slice(-4) : "" }
}

/**
 * Pasted text often carries more than the key: a trailing newline, quotes, `Bearer `, or a whole
 * `.env` line. Returns the key and whether anything beyond whitespace was dropped.
 */
function cleanPastedKey(text: string): { key: string; stripped: boolean } {
  let key = text.trim()
  let stripped = false
  const env = /^(?:export\s+)?[A-Z][A-Z0-9_]*\s*[=:]\s*/.exec(key)
  if (env) {
    key = key.slice(env[0].length)
    stripped = true
  }
  if (/^bearer\s+/i.test(key)) {
    key = key.replace(/^bearer\s+/i, "")
    stripped = true
  }
  const quoted = /^(["'`])(.*)\1$/s.exec(key)
  if (quoted) {
    key = quoted[2] ?? ""
    stripped = true
  }
  return { key: key.replace(/\s+/g, ""), stripped }
}

function toDate(value: Date | number | string) {
  return value instanceof Date ? value : new Date(value)
}

function relativeTime(date: Date, now: number) {
  const s = Math.round((now - date.getTime()) / 1000)
  if (s < 45) return "just now"
  const m = Math.round(s / 60)
  if (m < 60) return `${m}${NBSP}min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}${NBSP}h ago`
  const d = Math.round(h / 24)
  if (d === 1) return "yesterday"
  if (d < 30) return `${d}${NBSP}days ago`
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return `on ${date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })}`
}

/** The clock once mounted; null while rendering, which must not read it (Next.js prerender). */
function useMountedNow() {
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => setNow(Date.now()), [])
  return now
}

function Time({ value, prefix }: { value: Date | number | string; prefix: string }) {
  const now = useMountedNow()
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) return null
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
      {prefix} {relativeTime(date, now ?? date.getTime())}
    </time>
  )
}

/** Fixed-length dots between prefix and last four, so the mask never leaks the key's length. */
function MaskedKey({ hint, className }: { hint: ApiKeySaved; className?: string }) {
  return (
    <span dir="ltr" className={cn("flex min-w-0 items-center font-mono whitespace-pre", className)}>
      {hint.prefix ? <span className="text-chatcn-fg-muted shrink-0">{hint.prefix}</span> : null}
      <span aria-hidden="true" className="text-chatcn-fg-faint shrink-0 tracking-[0.12em]">
        {DOT.repeat(hint.last4 ? 6 : 12)}
      </span>
      {hint.last4 ? <span className="text-chatcn-fg shrink-0">{hint.last4}</span> : null}
    </span>
  )
}

const statusIcon = "mt-0.5 size-3.5 shrink-0"

/* -------------------------------------------------------------------------------------------------
 * ApiKeyInput
 * -----------------------------------------------------------------------------------------------*/

/**
 * A bring-your-own-key field. The key lives only in the input's value: never in state that
 * renders, never in an attribute, and the input clears once the key is saved. Masked as
 * `sk-ant-••••••a9F2` when not focused, with a reveal toggle, paste cleanup, a format check,
 * an optional live check, and a stored state with a confirmed remove.
 */
function ApiKeyInput({
  label = "API key",
  description,
  provider,
  logo,
  action,
  pattern,
  formatHint,
  placeholder = "Paste your key…",
  defaultValue,
  onValueChange,
  onValidate,
  validateOnPaste = true,
  onSave,
  saved: savedProp,
  defaultSaved = null,
  onRemove,
  status: statusProp,
  message: messageProp,
  defaultConfirmingRemove = false,
  disabled = false,
  className,
  id: idProp,
  ...props
}: ApiKeyInputProps) {
  const autoId = React.useId()
  const id = idProp ?? autoId
  const inputRef = React.useRef<HTMLInputElement>(null)
  const controller = React.useRef<AbortController | null>(null)

  const [savedState, setSavedState] = React.useState<ApiKeySaved | null>(defaultSaved)
  const saved = savedProp !== undefined ? savedProp : savedState
  const setSaved = (next: ApiKeySaved | null) => {
    if (savedProp === undefined) setSavedState(next)
  }

  // Only a description of the key renders; the key itself stays in the input.
  const [hint, setHint] = React.useState<ApiKeySaved | null>(() =>
    defaultValue ? describeKey(defaultValue) : null,
  )
  const [phase, setPhase] = React.useState<
    "idle" | "validating" | "valid" | "invalid" | "error" | "saving" | "removing"
  >("idle")
  const [detail, setDetail] = React.useState<React.ReactNode>(null)
  const [note, setNote] = React.useState<string | null>(null)
  const [revealed, setRevealed] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const [replacing, setReplacing] = React.useState(false)
  const [confirming, setConfirming] = React.useState(defaultConfirmingRemove)
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  const replaceRef = React.useRef<HTMLButtonElement>(null)

  // Write the initial key straight to the DOM property. React would mirror a `value` or
  // `defaultValue` prop into the `value` attribute, where any script or extension can read it.
  React.useLayoutEffect(() => {
    if (inputRef.current && defaultValue) inputRef.current.value = defaultValue
  }, [])
  React.useEffect(() => () => controller.current?.abort(), [])

  const read = () => inputRef.current?.value ?? ""
  const who = provider ?? "the provider"
  const article = provider && /^[AEIOU]/i.test(provider) ? "an" : "a"
  const formatMessage = `This doesn't look like ${article} ${provider ?? "valid"} key. ${formatHint ?? "Check that you copied the whole key."}`

  const reset = () => {
    controller.current?.abort()
    controller.current = null
    setPhase("idle")
    setDetail(null)
  }

  /** Format first, then the live check. Resolves true when the key can be saved. */
  const check = async (key: string): Promise<boolean> => {
    controller.current?.abort()
    if (!key) {
      setPhase("idle")
      return false
    }
    if (pattern && !pattern.test(key)) {
      setPhase("invalid")
      setDetail(formatMessage)
      return false
    }
    if (!onValidate) {
      setPhase("idle")
      setDetail(null)
      return true
    }
    const ctrl = new AbortController()
    controller.current = ctrl
    setPhase("validating")
    setDetail(null)
    const started = Date.now()
    try {
      const result = await onValidate(key, { signal: ctrl.signal })
      // Loaders that flash read as glitches: hold the check for at least 400 ms.
      const wait = MIN_CHECKING_MS - (Date.now() - started)
      if (wait > 0) await new Promise((r) => window.setTimeout(r, wait))
      if (ctrl.signal.aborted) return false
      const valid = typeof result === "boolean" ? result : result.valid
      const message = typeof result === "boolean" ? undefined : result.message
      setPhase(valid ? "valid" : "invalid")
      setDetail(
        valid
          ? (message ?? null)
          : (message ??
              `${provider ?? "The provider"} rejected this key. Check that it hasn't been revoked, or create a new one.`),
      )
      return valid
    } catch {
      if (ctrl.signal.aborted) return false
      setPhase("error")
      setDetail(`Couldn't reach ${who} to check the key. Check your connection and try again.`)
      return false
    }
  }

  const save = async () => {
    const key = read()
    if (!key || disabled || phase === "validating" || phase === "saving") return
    const ok = phase === "valid" ? true : await check(key)
    if (!ok || !onSave) return
    setPhase("saving")
    try {
      await onSave(key)
      const next: ApiKeySaved = { ...describeKey(key), addedAt: new Date() }
      setSaved(next)
      if (inputRef.current) inputRef.current.value = ""
      setHint(null)
      setRevealed(false)
      setReplacing(false)
      setPhase("idle")
      setDetail(null)
      setNote(null)
      onValueChange?.("")
      // The field unmounts; keep focus on the stored row.
      window.requestAnimationFrame(() => replaceRef.current?.focus())
    } catch {
      setPhase("error")
      setDetail("Couldn't save the key. Try again in a moment.")
    }
  }

  const remove = async () => {
    setPhase("removing")
    try {
      await onRemove?.()
      setSaved(null)
      setConfirming(false)
      setPhase("idle")
      setDetail(null)
      window.requestAnimationFrame(() => inputRef.current?.focus())
    } catch {
      setPhase("idle")
      setConfirming(false)
      setDetail(null)
      setNote("Couldn't remove the key. Try again in a moment.")
    }
  }

  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const key = event.target.value
    setHint(key ? describeKey(key) : null)
    setNote(null)
    reset()
    onValueChange?.(key)
  }

  const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const text = event.clipboardData.getData("text")
    if (!text) return
    const replacesAll =
      input.value === "" ||
      (input.selectionStart === 0 && input.selectionEnd === input.value.length)
    if (!replacesAll) return
    event.preventDefault()
    const { key, stripped } = cleanPastedKey(text)
    input.value = key
    setHint(key ? describeKey(key) : null)
    setNote(stripped ? "Kept only the key from the pasted text." : null)
    reset()
    onValueChange?.(key)
    if (validateOnPaste) void check(key)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return
    // biome-ignore lint/suspicious/noExplicitAny: keyCode 229 is the only Safari IME signal
    if (event.nativeEvent.isComposing || (event.nativeEvent as any).keyCode === 229) return
    event.preventDefault()
    if (onSave) void save()
    else void check(read())
  }

  const onBlur = () => {
    setFocused(false)
    const key = read()
    if (key && pattern && !pattern.test(key) && phase === "idle") {
      setPhase("invalid")
      setDetail(formatMessage)
    }
  }

  /* ---- Derived state ---- */

  const showField = !saved || replacing
  const shownPhase = statusProp ?? phase
  const state: ApiKeyState =
    saved && !replacing
      ? phase === "removing"
        ? "removing"
        : "saved"
      : shownPhase === "idle"
        ? hint
          ? "typing"
          : "empty"
        : shownPhase === "removing"
          ? "saved"
          : shownPhase
  const invalid = shownPhase === "invalid" || shownPhase === "error"
  const masked = !revealed && !focused && hint !== null
  const busy = shownPhase === "validating" || shownPhase === "saving"
  const shownMessage = messageProp !== undefined ? messageProp : detail

  const messageId = `${id}-message`
  const descriptionId = `${id}-description`
  const maskId = `${id}-mask`

  let statusLine: React.ReactNode = null
  if (showField && shownPhase === "validating") {
    statusLine = (
      <p className="text-chatcn-fg-subtle flex items-start gap-1.5">
        <Spinner className={statusIcon} />
        {shownMessage ?? `Checking with ${who}`}
      </p>
    )
  } else if (showField && shownPhase === "valid") {
    statusLine = (
      <p className="text-chatcn-fg-muted flex items-start gap-1.5">
        <CircleCheckIcon
          aria-hidden="true"
          className={cn(
            statusIcon,
            "text-chatcn-green motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
          )}
        />
        <span className="min-w-0 text-pretty">
          <span className="text-chatcn-fg font-medium">Key works</span>
          {shownMessage ? <span>. {shownMessage}</span> : null}
        </span>
      </p>
    )
  } else if (showField && invalid) {
    statusLine = (
      <p className="text-chatcn-red flex items-start gap-1.5">
        <CircleAlertIcon aria-hidden="true" className={statusIcon} />
        <span className="min-w-0 text-pretty">{shownMessage ?? formatMessage}</span>
      </p>
    )
  } else if (shownMessage && shownPhase !== "saving") {
    statusLine = <p className="text-chatcn-fg-subtle text-pretty">{shownMessage}</p>
  }

  return (
    <div
      data-slot="api-key-input"
      data-key-state={state}
      aria-busy={busy || state === "removing" || undefined}
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    >
      <div className="flex min-h-5 items-center gap-2">
        {logo ? (
          <span
            aria-hidden="true"
            className="text-chatcn-fg grid size-4 shrink-0 place-items-center [&_svg]:size-4"
          >
            {logo}
          </span>
        ) : null}
        <label
          htmlFor={showField ? id : undefined}
          id={`${id}-label`}
          className="chatcn-text-14 text-chatcn-fg min-w-0 truncate font-medium"
        >
          {label}
        </label>
        {action ? (
          <span className="chatcn-text-13 text-chatcn-fg-subtle ms-auto shrink-0">{action}</span>
        ) : null}
      </div>
      {description ? (
        <p id={descriptionId} className="chatcn-text-13 text-chatcn-fg-muted -mt-1 text-pretty">
          {description}
        </p>
      ) : null}

      {showField ? (
        <div className="flex min-w-0 items-center gap-2">
          <div
            data-slot="api-key-field"
            data-invalid={invalid ? "" : undefined}
            data-disabled={disabled ? "" : undefined}
            className={cn(
              "rounded-chatcn-md bg-chatcn-card shadow-chatcn-xs relative flex h-9 min-w-0 flex-1 items-center",
              "ease-chatcn-standard transition-shadow duration-150",
              "focus-within:shadow-chatcn-input-focus",
              "data-[invalid]:shadow-[0_0_0_1px_var(--chatcn-red)] data-[invalid]:focus-within:shadow-[0_0_0_1px_var(--chatcn-red),0_0_0_4px_var(--chatcn-red-bg)]",
              "data-[disabled]:opacity-50",
              "pointer-coarse:h-11",
              "forced-colors:outline-1 forced-colors:outline-solid",
            )}
          >
            {/* Keys read left to right in every language. */}
            <div dir="ltr" className="relative flex h-full min-w-0 flex-1">
              <input
                ref={inputRef}
                id={id}
                type={revealed ? "text" : "password"}
                disabled={disabled || phase === "saving"}
                placeholder={placeholder}
                aria-invalid={invalid || undefined}
                aria-describedby={
                  [
                    description ? descriptionId : null,
                    statusLine || note ? messageId : null,
                    masked ? maskId : null,
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onChange={onChange}
                onPaste={onPaste}
                onKeyDown={onKeyDown}
                onFocus={() => setFocused(true)}
                onBlur={onBlur}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                // Ask password managers and session replay tools to leave the field alone.
                data-1p-ignore=""
                data-lpignore="true"
                data-bwignore=""
                data-private=""
                className={cn(
                  "chatcn-text-13 text-chatcn-fg h-full w-full min-w-0 bg-transparent ps-3 pe-1 font-mono outline-none",
                  "placeholder:text-chatcn-fg-subtle placeholder:font-sans",
                  "disabled:cursor-not-allowed",
                  masked && "text-transparent",
                )}
              />
              {masked && hint ? (
                <span
                  aria-hidden="true"
                  className="chatcn-text-13 pointer-events-none absolute inset-y-0 start-3 end-1 flex items-center overflow-hidden"
                >
                  <MaskedKey hint={hint} />
                </span>
              ) : null}
              {masked && hint?.last4 ? (
                <span id={maskId} className="sr-only">
                  Key ending in {hint.last4}
                </span>
              ) : null}
            </div>
            <span className="flex shrink-0 items-center pe-1">
              <Tooltip content={revealed ? "Hide key" : "Show key"}>
                <Button
                  size="icon-sm"
                  aria-label={revealed ? "Hide key" : "Show key"}
                  aria-pressed={revealed}
                  aria-controls={id}
                  disabled={disabled || !hint}
                  onClick={() => setRevealed((r) => !r)}
                  className="rounded-chatcn-xs pointer-coarse:size-9"
                >
                  {revealed ? <EyeOffIcon /> : <EyeIcon />}
                </Button>
              </Tooltip>
            </span>
          </div>
          {replacing ? (
            <Button
              size="lg"
              variant="outline"
              disabled={phase === "saving"}
              onClick={() => {
                if (inputRef.current) inputRef.current.value = ""
                setHint(null)
                setReplacing(false)
                setNote(null)
                reset()
                window.requestAnimationFrame(() => replaceRef.current?.focus())
              }}
              className="pointer-coarse:h-11"
            >
              Cancel
            </Button>
          ) : null}
          {onSave ? (
            <Button
              size="lg"
              variant="solid"
              disabled={disabled || !hint || busy || shownPhase === "invalid"}
              onClick={() => void save()}
              className="min-w-[5.5rem] pointer-coarse:h-11"
            >
              {shownPhase === "saving" ? <Spinner /> : null}
              Save key
            </Button>
          ) : null}
        </div>
      ) : saved ? (
        <div
          data-slot="api-key-saved"
          className={cn(
            "rounded-chatcn-md bg-chatcn-bg-subtle shadow-chatcn-border flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 ps-3 pe-1.5",
            "forced-colors:outline-1 forced-colors:outline-solid",
          )}
        >
          {confirming ? (
            <ConfirmRemove
              cancelRef={cancelRef}
              removing={phase === "removing"}
              provider={provider}
              onCancel={() => {
                setConfirming(false)
                window.requestAnimationFrame(() => replaceRef.current?.focus())
              }}
              onConfirm={() => void remove()}
            />
          ) : (
            <>
              <span className="flex min-w-0 flex-1 flex-col">
                <MaskedKey hint={saved} className="chatcn-text-13" />
                <span className="sr-only">
                  {saved.last4 ? `Saved key ending in ${saved.last4}` : "Key saved"}
                </span>
                {saved.addedAt || saved.lastUsedAt ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 flex-wrap gap-x-1.5 tabular-nums">
                    {saved.addedAt ? (
                      <span>
                        <Time value={saved.addedAt} prefix="Added" />
                        {saved.addedBy ? ` by ${saved.addedBy}` : null}
                      </span>
                    ) : null}
                    {saved.addedAt && saved.lastUsedAt ? <span aria-hidden="true">·</span> : null}
                    {saved.lastUsedAt ? <Time value={saved.lastUsedAt} prefix="Last used" /> : null}
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-0.5">
                <Button
                  ref={replaceRef}
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    setReplacing(true)
                    setNote(null)
                    window.requestAnimationFrame(() => inputRef.current?.focus())
                  }}
                  className="pointer-coarse:h-11"
                >
                  Replace
                </Button>
                {onRemove ? (
                  <Tooltip content="Remove key">
                    <Button
                      size="icon-sm"
                      aria-label="Remove key"
                      disabled={disabled}
                      onClick={() => {
                        setConfirming(true)
                        setNote(null)
                        window.requestAnimationFrame(() => cancelRef.current?.focus())
                      }}
                      className="hover:text-chatcn-red pointer-coarse:size-11"
                    >
                      <Trash2Icon />
                    </Button>
                  </Tooltip>
                ) : null}
              </span>
            </>
          )}
        </div>
      ) : null}

      <div
        id={messageId}
        aria-live="polite"
        className="chatcn-text-13 flex flex-col gap-1 empty:hidden"
      >
        {statusLine}
        {note ? <p className="text-chatcn-fg-subtle text-pretty">{note}</p> : null}
      </div>
    </div>
  )
}

function ConfirmRemove({
  cancelRef,
  removing,
  provider,
  onCancel,
  onConfirm,
}: {
  cancelRef: React.RefObject<HTMLButtonElement | null>
  removing: boolean
  provider?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an inline confirmation, not a form fieldset
    <div
      role="group"
      aria-label="Remove key"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !removing) {
          event.stopPropagation()
          onCancel()
        }
      }}
      className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1.5"
    >
      <span className="flex min-w-0 flex-col">
        <span className="chatcn-text-13 text-chatcn-fg font-medium">Remove this key?</span>
        <span className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">
          Requests{provider ? ` to ${provider}` : ""} stop working until you add a new one.
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <Button
          ref={cancelRef}
          size="sm"
          disabled={removing}
          onClick={onCancel}
          className="pointer-coarse:h-11"
        >
          Cancel
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={removing}
          onClick={onConfirm}
          className="text-chatcn-red min-w-[6.5rem] pointer-coarse:h-11"
        >
          {removing ? <Spinner /> : null}
          Remove key
        </Button>
      </span>
    </div>
  )
}

export type { ApiKeyFormat, ApiKeyInputProps, ApiKeySaved, ApiKeyState, ApiKeyValidation }
export { ApiKeyInput, apiKeyFormats, cleanPastedKey, describeKey }
