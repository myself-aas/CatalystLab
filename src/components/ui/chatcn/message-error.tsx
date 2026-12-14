"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  ChevronDownIcon,
  CircleAlertIcon,
  ContextWindowIcon,
  HourglassIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  WifiIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

type MessageErrorKind = "network" | "rate-limit" | "context" | "filtered" | "generic"

interface MessageErrorProps extends Omit<React.ComponentProps<"div">, "title"> {
  kind?: MessageErrorKind
  /** Override the headline. */
  title?: React.ReactNode
  /** Override the explanation. */
  description?: React.ReactNode
  /** Technical detail (status code, request id), behind a disclosure. */
  details?: string
  /** Epoch ms when sending is allowed again, for `rate-limit`. Drives the countdown. */
  retryAt?: number
  onRetry?: () => void
  onSwitchModel?: () => void
  onNewChat?: () => void
  onEdit?: () => void
}

const NBSP = "\u00a0"

const COPY: Record<
  MessageErrorKind,
  { title: string; description: string; icon: React.ReactNode }
> = {
  network: {
    title: "Connection lost",
    description: "The reply stopped before it finished. Check your connection, then retry.",
    icon: <WifiIcon />,
  },
  "rate-limit": {
    title: "Rate limit reached",
    description: "You have sent a lot of messages in a short time.",
    icon: <HourglassIcon />,
  },
  context: {
    title: "This chat is too long",
    description:
      "The conversation no longer fits in the model’s context window. Start a new chat with a summary, or switch to a model with a larger window.",
    icon: <ContextWindowIcon />,
  },
  filtered: {
    title: "Reply withheld",
    description:
      "The content filter stopped this reply. Rephrase the request, or remove the part that may have triggered it.",
    icon: <ShieldAlertIcon />,
  },
  generic: {
    title: "The reply failed",
    description: "The model returned an error. Retry, or switch models if it keeps happening.",
    icon: <CircleAlertIcon />,
  },
}

function useCountdown(until: number | undefined) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  // Until then a pending wait is unknown (null), shown as waiting without a number.
  const [now, setNow] = React.useState<number | null>(null)
  const left =
    until === undefined ? 0 : now === null ? null : Math.max(0, Math.ceil((until - now) / 1000))
  React.useEffect(() => {
    setNow(Date.now())
    if (until === undefined || until <= Date.now()) return
    const id = window.setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= until) window.clearInterval(id)
    }, 1000)
    return () => window.clearInterval(id)
  }, [until])
  return left
}

function formatWait(seconds: number) {
  if (seconds < 60) return `${seconds}${NBSP}s`
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

/**
 * A failed reply, with the fix next to it. Red is reserved for the icon; the copy stays calm and
 * says what to do. Network, rate limit (with a live countdown), context too long, content filter
 * and a generic failure.
 */
function MessageError({
  kind = "generic",
  title,
  description,
  details,
  retryAt,
  onRetry,
  onSwitchModel,
  onNewChat,
  onEdit,
  className,
  ...props
}: MessageErrorProps) {
  const copy = COPY[kind]
  const wait = useCountdown(kind === "rate-limit" ? retryAt : undefined)
  const waiting = wait === null || wait > 0

  const rateText = waiting
    ? wait === null
      ? "You can send again shortly."
      : `You can send again in ${formatWait(wait)}.`
    : "You can send again now."

  const actions: React.ReactNode[] = []
  if (onRetry && kind !== "context" && kind !== "filtered") {
    actions.push(
      <Button key="retry" size="sm" variant="outline" disabled={waiting} onClick={onRetry}>
        <RotateCcwIcon />
        <span className="tabular-nums">
          {waiting && wait !== null ? `Retry in ${formatWait(wait)}` : "Retry"}
        </span>
      </Button>,
    )
  }
  if (onEdit && kind === "filtered") {
    actions.push(
      <Button key="edit" size="sm" variant="outline" onClick={onEdit}>
        <PencilIcon />
        Edit message
      </Button>,
    )
  }
  if (onNewChat && kind === "context") {
    actions.push(
      <Button key="new" size="sm" variant="outline" onClick={onNewChat}>
        <PlusIcon />
        Start new chat
      </Button>,
    )
  }
  if (onSwitchModel && kind !== "network" && kind !== "filtered") {
    actions.push(
      <Button key="switch" size="sm" onClick={onSwitchModel}>
        Switch model
      </Button>,
    )
  }

  return (
    <div
      role="alert"
      data-slot="message-error"
      data-kind={kind}
      className={cn(
        "rounded-chatcn-lg shadow-chatcn-border flex w-full max-w-[68ch] flex-col gap-3 p-4",
        className,
      )}
      {...props}
    >
      <div className="flex gap-3">
        <span
          aria-hidden="true"
          className="text-chatcn-red mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-4"
        >
          {copy.icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="chatcn-text-14 text-chatcn-fg font-medium">{title ?? copy.title}</p>
          <p className="chatcn-text-14 text-chatcn-fg-muted text-pretty">
            {description ?? copy.description}
            {kind === "rate-limit" && description === undefined ? (
              <>
                {" "}
                <span className="tabular-nums">{rateText}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      {actions.length > 0 || details ? (
        <div className="flex flex-wrap items-center gap-1.5 ps-7">
          {actions}
          {details ? <ErrorDetails details={details} /> : null}
        </div>
      ) : null}
    </div>
  )
}

function ErrorDetails({ details }: { details: string }) {
  return (
    <Collapsible.Root className="contents">
      <Collapsible.Trigger
        className={cn(
          "chatcn-focus rounded-chatcn-sm chatcn-text-13 text-chatcn-fg-subtle hover:text-chatcn-fg group/details inline-flex h-7 items-center gap-1 px-2",
          "transition-colors duration-150 [&_svg]:size-3.5",
        )}
      >
        Details
        <ChevronDownIcon
          aria-hidden="true"
          className="ease-chatcn-out transition-transform duration-200 group-data-[panel-open]/details:rotate-180 motion-reduce:transition-none"
        />
      </Collapsible.Trigger>
      <Collapsible.Panel className="basis-full">
        <pre className="rounded-chatcn-md bg-chatcn-inset chatcn-text-12 text-chatcn-fg-muted chatcn-scroll mt-1.5 overflow-x-auto px-3 py-2 font-mono whitespace-pre-wrap">
          {details}
        </pre>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

export type { MessageErrorKind, MessageErrorProps }
export { MessageError }
