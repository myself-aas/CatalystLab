"use client"

import * as React from "react"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import { type ChangedFile, FileName, FileStatusBadge } from "@/components/ui/chatcn/changed-files"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { diffStats, splitPath } from "@/lib/chatcn-diff"
import {
  ArrowRightIcon,
  CheckIcon,
  CircleXIcon,
  CloudUploadIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitPullRequestIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type CommitCardState = "drafting" | "created" | "pushing" | "pushed" | "failed"

interface CommitCardProps extends Omit<React.ComponentProps<"div">, "title"> {
  state: CommitCardState
  /** A commit, or a pull request opened from the branch. */
  kind?: "commit" | "pull-request"
  /** Subject line, a blank line, then the body. Streams in while `drafting`. */
  message: string
  /** Full or short sha. Shown as seven characters, copied in full. */
  sha?: string
  branch?: string
  /** Target branch of a pull request. */
  baseBranch?: string
  /** Remote name in the pushed label. Defaults to `origin`. */
  remote?: string
  /** Pull request number. */
  number?: number
  files?: ChangedFile[]
  /** Files shown before "Show all". Defaults to 4. */
  maxFiles?: number
  /** Link to the commit or pull request. */
  href?: string
  linkLabel?: string
  errorText?: React.ReactNode
  /** Shows Push on a created commit. */
  onPush?: () => void
  onRetry?: () => void
  /** Extra controls in the footer. */
  actions?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function splitMessage(message: string) {
  const text = message.replace(/^\s+/, "")
  const newline = text.indexOf("\n")
  if (newline === -1) return { subject: text, body: "" }
  return { subject: text.slice(0, newline), body: text.slice(newline + 1).replace(/^\n+/, "") }
}

function label(state: CommitCardState, pr: boolean, remote: string) {
  switch (state) {
    case "drafting":
      return pr ? "Drafting pull request" : "Drafting commit message"
    case "created":
      return pr ? "Pull request opened" : "Committed"
    case "pushing":
      return `Pushing to ${remote}`
    case "pushed":
      return pr ? "Pull request opened" : `Pushed to ${remote}`
    case "failed":
      return pr ? "Could not open the pull request" : "Push failed"
  }
}

/** State glyph. Swaps with the kit's blur crossfade so drafting to pushed reads as one object. */
function CommitGlyph({ state, pr }: { state: CommitCardState; pr: boolean }) {
  let glyph: React.ReactNode
  let tone = "text-chatcn-fg"
  if (state === "drafting" || state === "pushing") glyph = <Spinner />
  else if (state === "failed") {
    glyph = <CircleXIcon />
    tone = "text-chatcn-red"
  } else if (state === "pushed") glyph = pr ? <GitPullRequestIcon /> : <CheckIcon />
  else glyph = pr ? <GitPullRequestIcon /> : <GitCommitHorizontalIcon />
  return (
    <span className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}>
      <span
        key={state}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyph}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CommitCard
 * -----------------------------------------------------------------------------------------------*/

/**
 * A commit or pull request the agent made: the message streams in while drafting, then the short
 * sha, branch, files changed and a link land in place. Push sits in the footer until it is done.
 */
function CommitCard({
  state,
  kind = "commit",
  message,
  sha,
  branch,
  baseBranch,
  remote = "origin",
  number,
  files,
  maxFiles = 4,
  href,
  linkLabel,
  errorText,
  onPush,
  onRetry,
  actions,
  className,
  ...props
}: CommitCardProps) {
  const pr = kind === "pull-request"
  const drafting = state === "drafting"
  const { subject, body } = splitMessage(message)
  const [showAll, setShowAll] = React.useState(false)
  const totals = files ? diffStats(files) : undefined
  const shownFiles = files ? (showAll ? files : files.slice(0, maxFiles)) : []
  const hidden = files ? files.length - shownFiles.length : 0
  const short = sha?.slice(0, 7)
  const hasFooter =
    !drafting &&
    Boolean(
      href || (onPush && state === "created" && !pr) || (onRetry && state === "failed") || actions,
    )

  return (
    <div
      data-slot="commit-card"
      data-commit-state={state}
      data-kind={kind}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm chatcn-text-14 text-chatcn-fg overflow-hidden",
        className,
      )}
      {...props}
    >
      <div className="flex h-10 items-center gap-2.5 px-3.5">
        <CommitGlyph state={state} pr={pr} />
        <span aria-live="polite" className="min-w-0 flex-1 truncate font-medium">
          {drafting ? (
            <ShimmerText>{label(state, pr, remote)}</ShimmerText>
          ) : (
            <span className={state === "failed" ? "text-chatcn-red" : undefined}>
              {label(state, pr, remote)}
            </span>
          )}
        </span>
        {pr && number !== undefined && !drafting ? (
          <span className="chatcn-text-13 text-chatcn-fg-subtle shrink-0 font-mono tabular-nums">
            #{number}
          </span>
        ) : null}
        {short && !drafting && !pr ? (
          <span className="flex shrink-0 items-center">
            <span className="chatcn-text-12 text-chatcn-fg-muted bg-chatcn-fill rounded-chatcn-xs px-1.5 py-0.5 font-mono tabular-nums">
              {short}
            </span>
            <CopyButton
              size="icon-xs"
              value={sha ?? ""}
              label="Copy commit sha"
              // The 24 px hit area overhangs the inset, so the glyph lines up with the body text.
              className="text-chatcn-fg-subtle ms-0.5 -me-1.5"
            />
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 px-3.5 pb-3.5">
        <div className="flex flex-col gap-1">
          <p className="chatcn-text-14 min-h-5 font-medium text-balance [overflow-wrap:anywhere]">
            {subject}
            {drafting && !body ? <StreamingCaret activity={message} /> : null}
          </p>
          {body ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty [overflow-wrap:anywhere] whitespace-pre-wrap">
              {body}
              {drafting ? <StreamingCaret activity={message} /> : null}
            </p>
          ) : null}
        </div>

        {branch || totals ? (
          <div className="chatcn-text-12 text-chatcn-fg-subtle flex flex-wrap items-center gap-x-3 gap-y-1">
            {branch ? (
              <span className="flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5">
                <GitBranchIcon aria-hidden="true" className="shrink-0" />
                <span className="text-chatcn-fg-muted truncate font-mono">{branch}</span>
                {pr && baseBranch ? (
                  <>
                    <ArrowRightIcon aria-label="into" className="shrink-0 rtl:rotate-180" />
                    <span className="text-chatcn-fg-muted truncate font-mono">{baseBranch}</span>
                  </>
                ) : null}
              </span>
            ) : null}
            {totals ? (
              <span className="flex items-center gap-1.5 tabular-nums">
                {totals.files} {totals.files === 1 ? "file" : "files"} changed
                <span aria-hidden="true" className="text-chatcn-diff-add-fg font-mono font-medium">
                  +{totals.additions}
                </span>
                <span aria-hidden="true" className="text-chatcn-diff-del-fg font-mono">
                  -{totals.deletions}
                </span>
                <span className="sr-only">
                  , {totals.additions} added, {totals.deletions} removed
                </span>
              </span>
            ) : null}
          </div>
        ) : null}

        {shownFiles.length > 0 ? (
          <ul data-slot="commit-card-files" className="flex flex-col gap-1">
            {shownFiles.map((file) => {
              const { dir, name } = splitPath(file.path)
              return (
                <li key={file.path} className="chatcn-text-12 flex min-w-0 items-center gap-2">
                  <FileStatusBadge status={file.status} />
                  <span
                    dir="ltr"
                    className="flex min-w-0 flex-1 font-mono [contain:inline-size]"
                    title={file.path}
                  >
                    {/* The folder gives way first; the file name stays whole. */}
                    {dir ? (
                      <span className="text-chatcn-fg-subtle min-w-0 truncate">{dir}</span>
                    ) : null}
                    <span className="text-chatcn-fg flex max-w-[calc(100%-2ch)] min-w-0 shrink-0">
                      <FileName name={name} />
                    </span>
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">
                    <span
                      className={
                        file.additions > 0 ? "text-chatcn-diff-add-fg" : "text-chatcn-fg-subtle"
                      }
                    >
                      +{file.additions}
                    </span>{" "}
                    <span
                      className={
                        file.deletions > 0 ? "text-chatcn-diff-del-fg" : "text-chatcn-fg-subtle"
                      }
                    >
                      -{file.deletions}
                    </span>
                  </span>
                </li>
              )
            })}
            {hidden > 0 || showAll ? (
              <li>
                <Button
                  size="xs"
                  className="text-chatcn-fg-subtle -ms-2 tabular-nums"
                  onClick={() => setShowAll((v) => !v)}
                  aria-expanded={showAll}
                >
                  {showAll ? "Show fewer" : `Show ${hidden} more`}
                </Button>
              </li>
            ) : null}
          </ul>
        ) : null}

        {state === "failed" && errorText ? (
          <p className="chatcn-text-12 text-chatcn-fg bg-chatcn-inset rounded-chatcn-md px-3 py-2.5 font-mono leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap">
            {errorText}
          </p>
        ) : null}
      </div>

      {hasFooter ? (
        // Same 14 px inset as the body, no rule: the buttons are the boundary.
        <div className="flex items-center gap-2 px-3.5 pb-3.5">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ size: "sm", variant: "outline" }),
                "pointer-coarse:h-11",
              )}
            >
              <ExternalLinkIcon />
              {linkLabel ?? (pr ? "View pull request" : "View commit")}
            </a>
          ) : null}
          {actions}
          <span className="flex-1" />
          {state === "failed" && onRetry ? (
            <Button size="sm" variant="outline" className="pointer-coarse:h-11" onClick={onRetry}>
              <RotateCcwIcon />
              Retry
            </Button>
          ) : null}
          {state === "created" && onPush && !pr ? (
            <Button size="sm" variant="solid" className="pointer-coarse:h-11" onClick={onPush}>
              <CloudUploadIcon />
              Push
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export type { CommitCardProps, CommitCardState }
export { CommitCard }
