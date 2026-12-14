"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/chatcn/dialog"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  CheckIcon,
  DownloadIcon,
  GlobeIcon,
  LinkIcon,
  LockIcon,
  RefreshCwIcon,
  UsersIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ShareVisibility = "private" | "workspace" | "link"
type ShareExportFormat = "markdown" | "pdf"

interface ShareSnapshotMessage {
  from: "user" | "assistant"
  text: string
}

interface ShareDialogProps {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** The button that opens the dialog. */
  trigger?: React.ReactElement
  title?: React.ReactNode
  /** The chat's title, shown in the header and the snapshot. */
  chatTitle?: string
  /** The first messages of the snapshot. Or pass `preview` for your own rendering. */
  messages?: ShareSnapshotMessage[]
  preview?: React.ReactNode
  /** Total messages in the snapshot, for the caption. Defaults to `messages.length`. */
  messageCount?: number
  visibility?: ShareVisibility
  defaultVisibility?: ShareVisibility
  onVisibilityChange?: (visibility: ShareVisibility) => void
  /** Adds the "People in {workspace}" option. */
  workspace?: string
  /** The current share link, once created. */
  link?: string
  /** Create or update the link. Return the URL; throw to show the error. */
  onCreateLink?: (visibility: Exclude<ShareVisibility, "private">) => string | Promise<string>
  onDeleteLink?: () => void
  /** Messages sent since the link was created. Shows Update link. */
  newMessages?: number
  /** Export the chat. Return a promise to show progress on the button. */
  onExport?: (format: ShareExportFormat) => void | Promise<void>
}

/* -------------------------------------------------------------------------------------------------
 * Snapshot
 * -----------------------------------------------------------------------------------------------*/

/** A miniature of what people will see: the chat title and the first turns, fading out. */
function ShareSnapshot({
  chatTitle,
  messages = [],
  preview,
  messageCount,
}: Pick<ShareDialogProps, "chatTitle" | "messages" | "preview" | "messageCount">) {
  const count = messageCount ?? messages.length
  return (
    <figure data-slot="share-snapshot" className="flex flex-col gap-2">
      <div
        aria-hidden="true"
        className={cn(
          "bg-chatcn-bg-subtle rounded-chatcn-lg relative h-36 overflow-hidden px-4 pt-3.5",
          "[mask-image:linear-gradient(to_bottom,black_55%,transparent)]",
        )}
      >
        {preview ?? (
          <div className="flex flex-col gap-2.5">
            {chatTitle ? (
              <p className="chatcn-text-13 text-chatcn-fg truncate font-medium">{chatTitle}</p>
            ) : null}
            {messages.slice(0, 4).map((m, i) =>
              m.from === "user" ? (
                <p
                  key={i}
                  className="chatcn-text-12 bg-chatcn-fill text-chatcn-fg rounded-chatcn-md ms-auto max-w-[80%] px-2.5 py-1.5"
                >
                  {/* Clamp an inner span: padding on the clamped box would show the next line. */}
                  <span className="line-clamp-2">{m.text}</span>
                </p>
              ) : (
                <p key={i} className="chatcn-text-12 text-chatcn-fg-muted line-clamp-3 text-pretty">
                  {m.text}
                </p>
              ),
            )}
          </div>
        )}
      </div>
      <figcaption className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
        Snapshot{count ? ` of ${count} ${count === 1 ? "message" : "messages"}` : ""}. Your name and
        memories are not shared.
      </figcaption>
    </figure>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Export button
 * -----------------------------------------------------------------------------------------------*/

function ExportButton({
  format,
  onExport,
}: {
  format: ShareExportFormat
  onExport: NonNullable<ShareDialogProps["onExport"]>
}) {
  const [state, setState] = React.useState<"idle" | "busy" | "done" | "error">("idle")
  const timer = React.useRef(0)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])
  const label = format === "markdown" ? "Markdown" : "PDF"
  return (
    <Button
      size="sm"
      aria-label={`Export as ${label}`}
      disabled={state === "busy"}
      onClick={async () => {
        setState("busy")
        try {
          await onExport(format)
          setState("done")
        } catch {
          setState("error")
        }
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setState("idle"), 2000)
      }}
      className="pointer-coarse:h-11"
    >
      <span className="grid size-3.5 place-items-center">
        <span
          key={state}
          className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
        >
          {state === "busy" ? <Spinner /> : state === "done" ? <CheckIcon /> : <DownloadIcon />}
        </span>
      </span>
      {state === "error" ? "Try again" : label}
      <span aria-live="polite" className="sr-only">
        {state === "done" ? `${label} exported` : state === "error" ? "Export failed" : ""}
      </span>
    </Button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ShareDialog
 * -----------------------------------------------------------------------------------------------*/

/**
 * Share a chat as a snapshot: who can open it, the link with Copy link, a note that later
 * messages stay private, Update link when the chat has moved on, and export as Markdown or PDF.
 */
function ShareDialog({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title = "Share chat",
  chatTitle,
  messages,
  preview,
  messageCount,
  visibility: visibilityProp,
  defaultVisibility = "link",
  onVisibilityChange,
  workspace,
  link,
  onCreateLink,
  onDeleteLink,
  newMessages = 0,
  onExport,
}: ShareDialogProps) {
  const [visibilityState, setVisibilityState] = React.useState(defaultVisibility)
  const visibility = visibilityProp ?? visibilityState
  const setVisibility = (next: ShareVisibility) => {
    if (visibilityProp === undefined) setVisibilityState(next)
    onVisibilityChange?.(next)
  }
  const [creating, setCreating] = React.useState(false)
  const [error, setError] = React.useState(false)
  const name = React.useId()

  const create = async () => {
    if (!onCreateLink || visibility === "private") return
    setCreating(true)
    setError(false)
    try {
      await onCreateLink(visibility)
    } catch {
      setError(true)
    } finally {
      setCreating(false)
    }
  }

  const options: {
    value: ShareVisibility
    label: string
    description: string
    icon: React.ReactNode
  }[] = [
    {
      value: "private",
      label: "Only you",
      description: "Existing links stop working.",
      icon: <LockIcon />,
    },
    ...(workspace
      ? [
          {
            value: "workspace" as const,
            label: `People in ${workspace}`,
            description: "Anyone signed in to your workspace.",
            icon: <UsersIcon />,
          },
        ]
      : []),
    {
      value: "link",
      label: "Anyone with the link",
      description: "No sign in needed. They can't reply.",
      icon: <GlobeIcon />,
    },
  ]

  return (
    <Dialog open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent size="md" data-slot="share-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {chatTitle ? (
            <DialogDescription className="truncate">{chatTitle}</DialogDescription>
          ) : null}
        </DialogHeader>

        <div className="chatcn-scroll flex min-h-0 flex-col gap-5 overflow-y-auto px-5 pt-4 pb-5">
          <ShareSnapshot
            chatTitle={chatTitle}
            messages={messages}
            preview={preview}
            messageCount={messageCount}
          />

          <div role="radiogroup" aria-label="Who can open it" className="-mx-2 flex flex-col">
            {options.map((option) => {
              const checked = option.value === visibility
              return (
                <label
                  key={option.value}
                  data-checked={checked ? "" : undefined}
                  className={cn(
                    "rounded-chatcn-md flex min-h-11 cursor-pointer items-center gap-3 px-2 py-2 select-none",
                    "hover:bg-chatcn-fill-hover transition-colors duration-150",
                    "has-[:focus-visible]:outline-chatcn-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2",
                  )}
                >
                  <input
                    type="radio"
                    name={name}
                    value={option.value}
                    checked={checked}
                    onChange={() => setVisibility(option.value)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
                      checked ? "text-chatcn-fg" : "text-chatcn-fg-subtle",
                    )}
                  >
                    {option.icon}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="chatcn-text-14 text-chatcn-fg font-medium">
                      {option.label}
                    </span>
                    <span className="chatcn-text-12 text-chatcn-fg-subtle">
                      {option.description}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0 rounded-full",
                      "ease-chatcn-out transition-[box-shadow] duration-150",
                      checked
                        ? "shadow-[inset_0_0_0_5px_var(--chatcn-fg)]"
                        : "shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                    )}
                  />
                </label>
              )
            })}
          </div>

          {visibility === "private" ? null : link ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <label className="bg-chatcn-fill rounded-chatcn-md flex h-8 min-w-0 flex-1 items-center gap-2 px-2.5 pointer-coarse:h-11">
                  <LinkIcon
                    aria-hidden="true"
                    className="text-chatcn-fg-subtle size-3.5 shrink-0"
                  />
                  <span className="sr-only">Share link</span>
                  <input
                    readOnly
                    value={link}
                    onFocus={(event) => event.currentTarget.select()}
                    className="chatcn-text-13 text-chatcn-fg min-w-0 flex-1 truncate bg-transparent font-mono outline-none"
                  />
                </label>
                <CopyButton value={link} size="md" variant="solid" className="pointer-coarse:h-11">
                  Copy link
                </CopyButton>
              </div>
              <p className="chatcn-text-12 text-chatcn-fg-subtle flex min-h-6 flex-wrap items-center gap-x-2 text-pretty">
                {newMessages > 0 ? (
                  <>
                    <span className="text-chatcn-fg-muted tabular-nums">
                      {newMessages} new {newMessages === 1 ? "message" : "messages"} since you
                      shared.
                    </span>
                    {onCreateLink ? (
                      <Button size="xs" onClick={create} disabled={creating} className="-my-1">
                        {creating ? <Spinner /> : <RefreshCwIcon />}
                        Update link
                      </Button>
                    ) : null}
                  </>
                ) : (
                  "Messages you send after sharing stay private."
                )}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Button
                variant="solid"
                disabled={!onCreateLink || creating}
                onClick={create}
                className="pointer-coarse:h-11"
              >
                {creating ? <Spinner /> : <LinkIcon />}
                {creating ? "Creating link" : "Create link"}
              </Button>
              <p
                aria-live="polite"
                className={cn(
                  "chatcn-text-12",
                  error ? "text-chatcn-red" : "text-chatcn-fg-subtle",
                )}
              >
                {error
                  ? "Couldn't create the link. Check your connection and try again."
                  : "Shares the chat as it is now. Later messages stay private."}
              </p>
            </div>
          )}
        </div>

        {onExport || (link && onDeleteLink) ? (
          <div className="border-chatcn-border flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
            {onExport ? (
              // biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to two buttons
              <div role="group" aria-label="Export" className="flex items-center gap-1">
                <span className="chatcn-text-13 text-chatcn-fg-muted me-1">Export</span>
                <ExportButton format="markdown" onExport={onExport} />
                <ExportButton format="pdf" onExport={onExport} />
              </div>
            ) : (
              <span />
            )}
            {link && onDeleteLink ? (
              <Button size="sm" onClick={onDeleteLink} className="pointer-coarse:h-11">
                Delete link
              </Button>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

export type { ShareDialogProps, ShareExportFormat, ShareSnapshotMessage, ShareVisibility }
export { ShareDialog, ShareSnapshot }
