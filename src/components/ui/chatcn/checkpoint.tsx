"use client"

import { Popover } from "@base-ui/react/popover"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { FileCodeIcon, HistoryIcon, MessageSquareIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

interface CheckpointFile {
  path: string
  /** Lines added since the checkpoint, which rewinding removes. */
  additions?: number
  /** Lines removed since the checkpoint, which rewinding restores. */
  deletions?: number
}

interface CheckpointProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Defaults to "Checkpoint". */
  label?: React.ReactNode
  /** When it was taken, shown after the label. */
  time?: React.ReactNode
  /** Messages after this point that rewinding removes. */
  messages?: number
  /** Files changed after this point that rewinding reverts. */
  files?: CheckpointFile[]
  /** Called after the user confirms. Return a promise to show progress on the button. */
  onRestore?: () => void | Promise<void>
  /** Disable rewinding, for example while a reply is streaming. */
  disabled?: boolean
}

const NBSP = "\u00a0"

function plural(n: number, one: string, many: string) {
  return `${n}${NBSP}${n === 1 ? one : many}`
}

/**
 * A path that keeps its file name: the folders truncate first, the base name never does, so
 * `src/components/…/billing-form.tsx` still says which file it is.
 */
function FilePath({ path }: { path: string }) {
  const cut = path.lastIndexOf("/") + 1
  const dir = path.slice(0, cut)
  const base = path.slice(cut)
  return (
    <span
      title={path}
      dir="ltr"
      className="chatcn-text-12 flex min-w-0 flex-1 font-mono whitespace-nowrap"
    >
      {dir ? <span className="text-chatcn-fg-muted min-w-0 truncate">{dir}</span> : null}
      <span className="min-w-0 shrink-0 truncate">{base}</span>
    </span>
  )
}

/**
 * A restore point in the thread. "Rewind to here" asks first and lists exactly what will be
 * lost: the messages after it and every file change with its line counts.
 */
function Checkpoint({
  label = "Checkpoint",
  time,
  messages = 0,
  files = [],
  onRestore,
  disabled = false,
  className,
  ...props
}: CheckpointProps) {
  const [open, setOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const nothing = messages === 0 && files.length === 0
  const id = React.useId()

  const confirm = async () => {
    try {
      setBusy(true)
      await onRestore?.()
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-slot="checkpoint"
      className={cn(
        "chatcn-text-12 text-chatcn-fg-subtle group/checkpoint flex w-full min-w-0 items-center gap-3",
        "before:bg-chatcn-border after:bg-chatcn-border before:h-px before:w-4 before:shrink-0 after:h-px after:min-w-6 after:flex-1",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
        <HistoryIcon aria-hidden="true" />
        <span className="truncate">{label}</span>
        {time ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{time}</span>
          </>
        ) : null}
      </span>

      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          disabled={disabled}
          render={
            <Button
              size="xs"
              className={cn(
                "text-chatcn-fg-subtle hover:text-chatcn-fg data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg order-last -me-2",
                "pointer-coarse:h-9",
              )}
            />
          }
        >
          Rewind to here
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="bottom"
            align="end"
            sideOffset={6}
            className="z-50 outline-none"
          >
            <Popover.Popup
              aria-labelledby={`${id}-title`}
              aria-describedby={`${id}-description`}
              data-slot="checkpoint-confirm"
              className={cn(
                "rounded-chatcn-xl bg-chatcn-surface shadow-chatcn-lg w-80 max-w-[calc(100vw-2rem)] origin-(--transform-origin) p-1.5 outline-none",
                "ease-chatcn-out transition-[opacity,scale] duration-180",
                "data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
                "data-[ending-style]:scale-98 data-[ending-style]:opacity-0 data-[ending-style]:duration-140",
                "data-[instant]:transition-none motion-reduce:transition-none",
              )}
            >
              <div className="flex flex-col gap-1 px-2 pt-1.5 pb-2.5">
                <h2 id={`${id}-title`} className="chatcn-text-14 text-chatcn-fg font-medium">
                  Rewind to this checkpoint?
                </h2>
                <p
                  id={`${id}-description`}
                  className="chatcn-text-13 text-chatcn-fg-muted text-pretty"
                >
                  {nothing
                    ? "Nothing has changed since this point."
                    : "This can’t be undone. You will lose:"}
                </p>
              </div>

              {nothing ? null : (
                <ul className="rounded-chatcn-md bg-chatcn-inset chatcn-text-13 text-chatcn-fg chatcn-scroll flex max-h-56 flex-col overflow-y-auto py-1">
                  {messages > 0 ? (
                    <li className="[&_svg]:text-chatcn-fg-subtle flex h-8 items-center gap-2 px-2.5 [&_svg]:size-3.5">
                      <MessageSquareIcon aria-hidden="true" />
                      {plural(messages, "message", "messages")} after this point
                    </li>
                  ) : null}
                  {files.map((file) => (
                    <li
                      key={file.path}
                      className="[&_svg]:text-chatcn-fg-subtle flex h-8 min-w-0 items-center gap-2 px-2.5 [&_svg]:size-3.5 [&_svg]:shrink-0"
                    >
                      <FileCodeIcon aria-hidden="true" />
                      <FilePath path={file.path} />
                      <span className="chatcn-text-12 shrink-0 font-mono tabular-nums">
                        {file.additions ? (
                          <span className="text-chatcn-diff-add-fg">
                            <span className="sr-only">{file.additions} lines added</span>
                            <span aria-hidden="true">+{file.additions}</span>
                          </span>
                        ) : null}
                        {file.additions && file.deletions ? " " : null}
                        {file.deletions ? (
                          <span className="text-chatcn-diff-del-fg">
                            <span className="sr-only">{file.deletions} lines removed</span>
                            <span aria-hidden="true">−{file.deletions}</span>
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-end gap-1.5 px-0.5 pt-2.5 pb-0.5">
                <Popover.Close render={<Button size="sm">Cancel</Button>} />
                <Button
                  size="sm"
                  variant="solid"
                  disabled={busy || nothing}
                  aria-busy={busy || undefined}
                  onClick={() => void confirm()}
                  // Working, not unavailable: the button keeps its ink while the spinner turns.
                  className={cn("relative", busy && "disabled:opacity-100")}
                >
                  {/* The spinner takes the label's place in the same footprint. */}
                  <span className={cn(busy && "invisible")}>Rewind</span>
                  {busy ? (
                    <span className="absolute inset-0 grid place-items-center">
                      <Spinner />
                      <span className="sr-only">Rewinding</span>
                    </span>
                  ) : null}
                </Button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

export type { CheckpointFile, CheckpointProps }
export { Checkpoint }
