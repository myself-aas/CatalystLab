"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { EyeIcon, InfoIcon, ShieldIcon, TriangleAlertIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * - `refusal`: the assistant won't do part of a request. Plain prose, the reason, what it can do.
 * - `warning`: something needs a decision before the agent continues, such as a page that tries
 *   to give the agent instructions.
 * - `sensitive`: content is covered until the person chooses to see it.
 * - `disclaimer`: the one quiet line under the composer.
 */
type SafetyNoticeKind = "refusal" | "warning" | "sensitive" | "disclaimer"

interface SafetyAlternative {
  label: string
  /** The prompt to send. Defaults to `label`. */
  prompt?: string
}

interface SafetyNoticeProps extends Omit<React.ComponentProps<"div">, "title" | "content"> {
  kind?: SafetyNoticeKind
  /** One sentence, in the first person for refusals: "I can't write that email as your bank." */
  title?: React.ReactNode
  /** Why, without blame. For `sensitive`, what is covered. */
  children?: React.ReactNode
  /** What the assistant can do instead. Rendered as buttons for `refusal`. */
  alternatives?: SafetyAlternative[]
  onAlternative?: (prompt: string) => void
  /** Actions for `warning`: usually Stop and Continue. */
  actions?: React.ReactNode
  /** A link to the policy or help page, for `refusal` and `warning`. */
  learnMoreHref?: string
  learnMoreLabel?: string
  /** For `sensitive`: the covered content. */
  content?: React.ReactNode
  /** For `sensitive`: controlled reveal. */
  revealed?: boolean
  defaultRevealed?: boolean
  onRevealedChange?: (revealed: boolean) => void
}

/* -------------------------------------------------------------------------------------------------
 * SafetyNotice
 * -----------------------------------------------------------------------------------------------*/

/**
 * Safety messaging that stays calm: no red banners for refusals, no blame, always a next step.
 * A refusal reads as part of the answer. A warning asks for one decision. Sensitive content is
 * covered with a plain description and a Show button. The disclaimer is one muted line.
 */
function SafetyNotice({
  kind = "refusal",
  title,
  children,
  alternatives = [],
  onAlternative,
  actions,
  learnMoreHref,
  learnMoreLabel = "How this works",
  content,
  revealed: revealedProp,
  defaultRevealed = false,
  onRevealedChange,
  className,
  ...props
}: SafetyNoticeProps) {
  const [revealedState, setRevealedState] = React.useState(defaultRevealed)
  const revealed = revealedProp ?? revealedState
  const contentRef = React.useRef<HTMLDivElement>(null)

  if (kind === "disclaimer") {
    return (
      <p
        data-slot="safety-notice"
        data-kind="disclaimer"
        className={cn("chatcn-text-12 text-chatcn-fg-subtle text-center text-balance", className)}
        {...(props as React.ComponentProps<"p">)}
      >
        {children ?? title ?? "The assistant can make mistakes. Check important details."}
      </p>
    )
  }

  if (kind === "sensitive") {
    if (revealed) {
      return (
        <div
          ref={contentRef}
          tabIndex={-1}
          data-slot="safety-notice"
          data-kind="sensitive"
          data-revealed=""
          className={cn("outline-none", className)}
          {...props}
        >
          {content}
        </div>
      )
    }
    return (
      <div
        data-slot="safety-notice"
        data-kind="sensitive"
        className={cn(
          "bg-chatcn-bg-subtle rounded-chatcn-lg flex flex-col items-start gap-3 p-4",
          "forced-colors:outline-1 forced-colors:outline-solid",
          className,
        )}
        {...props}
      >
        <div className="flex items-start gap-3">
          <EyeIcon aria-hidden="true" className="text-chatcn-fg-muted mt-0.5 size-4 shrink-0" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="chatcn-text-14 text-chatcn-fg font-medium text-pretty">
              {title ?? "This content is hidden"}
            </p>
            {children ? (
              <div className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{children}</div>
            ) : null}
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="ms-7 pointer-coarse:h-11"
          onClick={() => {
            if (revealedProp === undefined) setRevealedState(true)
            onRevealedChange?.(true)
            window.requestAnimationFrame(() => contentRef.current?.focus({ preventScroll: true }))
          }}
        >
          Show content
        </Button>
      </div>
    )
  }

  if (kind === "warning") {
    return (
      <div
        role="alert"
        data-slot="safety-notice"
        data-kind="warning"
        className={cn(
          "bg-chatcn-bg-subtle shadow-chatcn-border rounded-chatcn-lg flex flex-col gap-3 p-4",
          "forced-colors:outline-1 forced-colors:outline-solid",
          "ease-chatcn-out transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0",
          "motion-reduce:starting:translate-y-0",
          className,
        )}
        {...props}
      >
        <div className="flex items-start gap-3">
          <TriangleAlertIcon aria-hidden="true" className="text-chatcn-fg mt-0.5 size-4 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="chatcn-text-14 text-chatcn-fg font-medium text-pretty">{title}</p>
            {children ? (
              <div className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{children}</div>
            ) : null}
          </div>
        </div>
        {actions || learnMoreHref ? (
          <div className="flex flex-wrap items-center gap-1.5 ps-7">
            {actions}
            {learnMoreHref ? <LearnMore href={learnMoreHref} label={learnMoreLabel} /> : null}
          </div>
        ) : null}
      </div>
    )
  }

  // Refusal: part of the answer, not a system error.
  return (
    <div
      data-slot="safety-notice"
      data-kind="refusal"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    >
      <div className="flex items-start gap-3">
        <ShieldIcon aria-hidden="true" className="text-chatcn-fg-subtle mt-1 size-4 shrink-0" />
        <div className="chatcn-text-15 flex min-w-0 flex-col gap-1.5 leading-6">
          {title ? <p className="text-chatcn-fg text-pretty">{title}</p> : null}
          {children ? <div className="text-chatcn-fg-muted text-pretty">{children}</div> : null}
        </div>
      </div>
      {alternatives.length > 0 ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to suggestions
        <div role="group" aria-label="What I can do instead" className="flex flex-col gap-1.5 ps-7">
          <p className="chatcn-text-12 text-chatcn-fg-subtle">What I can do instead</p>
          <div className="flex flex-wrap gap-1.5">
            {alternatives.map((alt) => (
              <Button
                key={alt.label}
                size="sm"
                variant="outline"
                onClick={() => onAlternative?.(alt.prompt ?? alt.label)}
                className="h-auto min-h-7 py-1 text-start whitespace-normal pointer-coarse:min-h-11"
              >
                {alt.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {learnMoreHref ? (
        <div className="ps-7">
          <LearnMore href={learnMoreHref} label={learnMoreLabel} />
        </div>
      ) : null}
    </div>
  )
}

function LearnMore({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "chatcn-focus rounded-chatcn-xs chatcn-text-13 text-chatcn-fg-muted hover:text-chatcn-fg inline-flex items-center gap-1 px-1",
        "decoration-chatcn-border-strong underline decoration-1 underline-offset-[0.22em] transition-colors duration-150",
      )}
    >
      <InfoIcon aria-hidden="true" className="size-3.5" />
      {label}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

export type { SafetyAlternative, SafetyNoticeKind, SafetyNoticeProps }
export { SafetyNotice }
