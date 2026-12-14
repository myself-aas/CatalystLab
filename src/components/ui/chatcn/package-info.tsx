"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  ArrowRightIcon,
  ChevronDownIcon,
  CircleXIcon,
  ExternalLinkIcon,
  PackageIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type PackageChange = "major" | "minor" | "patch" | "added" | "removed"
type PackageInfoState = "installing" | "installed" | "failed"

interface PackageDependency {
  name: string
  version?: string
  /** For an update, the version it moved from. */
  from?: string
  change: "added" | "removed" | "updated"
}

interface PackageInfoLabels {
  installing: string
  failed: string
  retry: string
  dependencies: (n: number) => string
  copy: string
  open: string
  changes: Record<PackageChange, string>
}

const defaultLabels: PackageInfoLabels = {
  installing: "Installing",
  failed: "Install failed",
  retry: "Retry",
  dependencies: (n) => (n === 1 ? "1 dependency changed" : `${n} dependencies changed`),
  copy: "Copy install command",
  open: "Open on the registry",
  changes: {
    major: "Major, may break",
    minor: "Minor",
    patch: "Patch",
    added: "Added",
    removed: "Removed",
  },
}

interface PackageInfoProps extends Omit<React.ComponentProps<"div">, "children"> {
  name: string
  /** The version now. Leave out for a removed package. */
  version?: string
  /** The version before, for an upgrade or downgrade. */
  previousVersion?: string
  /** Read from the two versions when left out. */
  change?: PackageChange
  description?: React.ReactNode
  dependencies?: PackageDependency[]
  license?: string
  /** Install size in bytes, gzip. */
  size?: number
  href?: string
  /** The command shown and copied, for example `pnpm add zod@4.1.0`. */
  command?: string
  state?: PackageInfoState
  error?: React.ReactNode
  onRetry?: () => void
  labels?: Partial<PackageInfoLabels>
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)/

/** Which part of the version moved, read from two semver strings. */
function semverChange(from?: string, to?: string): PackageChange | undefined {
  if (!from && to) return "added"
  if (from && !to) return "removed"
  const a = SEMVER.exec(from ?? "")
  const b = SEMVER.exec(to ?? "")
  if (!a || !b) return undefined
  if (a[1] !== b[1]) return "major"
  if (a[2] !== b[2]) return "minor"
  return "patch"
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} kB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const changeTone: Record<PackageChange, string> = {
  major: "text-chatcn-amber bg-chatcn-amber-bg shadow-[inset_0_0_0_1px_var(--chatcn-amber-border)]",
  minor: "text-chatcn-blue bg-chatcn-blue-bg shadow-[inset_0_0_0_1px_var(--chatcn-blue-border)]",
  patch: "text-chatcn-fg-muted bg-chatcn-fill",
  added: "text-chatcn-green bg-chatcn-green-bg shadow-[inset_0_0_0_1px_var(--chatcn-green-border)]",
  removed: "text-chatcn-red bg-chatcn-red-bg shadow-[inset_0_0_0_1px_var(--chatcn-red-border)]",
}

/* -------------------------------------------------------------------------------------------------
 * PackageInfo
 * -----------------------------------------------------------------------------------------------*/

/**
 * A package an agent added, upgraded or removed. The version change reads at a glance, from and
 * to, with what kind of change it is in words and color: a major bump says it may break, which is
 * the one thing a reviewer needs to notice. The dependencies it pulled in or dropped sit behind a
 * count, each marked with a plus or minus. While installing it says so; if it fails, the error
 * says why and Retry is right there.
 */
function PackageInfo({
  name,
  version,
  previousVersion,
  change: changeProp,
  description,
  dependencies = [],
  license,
  size,
  href,
  command,
  state = "installed",
  error,
  onRetry,
  labels: labelsProp,
  className,
  ...props
}: PackageInfoProps) {
  const labels = { ...defaultLabels, ...labelsProp }
  const change = changeProp ?? semverChange(previousVersion, version)
  const [open, setOpen] = React.useState(false)
  const listId = React.useId()

  return (
    <div
      data-slot="package-info"
      data-state={state}
      data-change={change}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm chatcn-text-14 text-chatcn-fg w-full overflow-hidden",
        className,
      )}
      {...props}
    >
      <div className="flex items-start gap-3 p-3.5">
        <span
          aria-hidden="true"
          className="bg-chatcn-fill text-chatcn-fg-muted rounded-chatcn-md grid size-8 shrink-0 place-items-center [&_svg]:size-4"
        >
          {state === "installing" ? <Spinner className="size-4" /> : <PackageIcon />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="min-w-0 truncate font-mono font-medium">{name}</span>
            {previousVersion || version ? (
              <span className="chatcn-text-13 text-chatcn-fg-muted inline-flex items-center gap-1.5 font-mono tabular-nums">
                {previousVersion ? (
                  // The old version steps down the gray ramp instead of fading, so it stays readable.
                  <span
                    className={cn(version && "text-chatcn-fg-subtle line-through decoration-1")}
                  >
                    {previousVersion}
                  </span>
                ) : null}
                {previousVersion && version ? (
                  <ArrowRightIcon aria-hidden="true" className="size-3 shrink-0 rtl:-scale-x-100" />
                ) : null}
                {version ? <span className="text-chatcn-fg">{version}</span> : null}
              </span>
            ) : null}
            {change && state !== "failed" ? (
              <span
                className={cn(
                  "chatcn-text-12 rounded-chatcn-sm px-1.5 py-px font-medium whitespace-nowrap",
                  changeTone[change],
                )}
              >
                {labels.changes[change]}
              </span>
            ) : null}
          </div>
          {state === "installing" ? (
            <span className="chatcn-text-13 text-chatcn-fg-subtle">{labels.installing}</span>
          ) : description ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{description}</p>
          ) : null}
        </div>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            aria-label={`${labels.open}: ${name}`}
            className="chatcn-focus rounded-chatcn-md text-chatcn-fg-subtle [@media(hover:hover)]:hover:bg-chatcn-fill-hover [@media(hover:hover)]:hover:text-chatcn-fg grid size-8 shrink-0 place-items-center pointer-coarse:size-11"
          >
            <ExternalLinkIcon aria-hidden="true" className="size-4" />
          </a>
        ) : null}
      </div>

      {state === "failed" ? (
        <div className="border-chatcn-border flex items-start gap-2.5 border-t px-3.5 py-3">
          <CircleXIcon aria-hidden="true" className="text-chatcn-red mt-0.5 size-4 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="chatcn-text-13 text-chatcn-red font-medium">{labels.failed}</span>
            {error ? (
              <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{error}</p>
            ) : null}
          </div>
          {onRetry ? (
            <Button size="sm" variant="outline" onClick={onRetry} className="shrink-0">
              <RotateCcwIcon />
              {labels.retry}
            </Button>
          ) : null}
        </div>
      ) : null}

      {dependencies.length > 0 && state !== "failed" ? (
        <div className="border-chatcn-border border-t">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((o) => !o)}
            className="chatcn-focus chatcn-text-13 text-chatcn-fg-muted [@media(hover:hover)]:hover:text-chatcn-fg flex h-9 w-full items-center gap-2 px-3.5 text-start"
          >
            <ChevronDownIcon
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 transition-transform duration-150",
                !open && "-rotate-90 rtl:rotate-90",
              )}
            />
            {labels.dependencies(dependencies.length)}
          </button>
          {open ? (
            <ul
              id={listId}
              className="chatcn-text-13 flex flex-col gap-1 px-3.5 ps-9 pb-3 font-mono motion-safe:animate-[chatcn-enter_180ms_var(--chatcn-ease-out)]"
            >
              {dependencies.map((d) => (
                <li key={d.name} className="flex min-w-0 items-baseline gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "w-3 shrink-0 text-center",
                      d.change === "added"
                        ? "text-chatcn-green"
                        : d.change === "removed"
                          ? "text-chatcn-red"
                          : "text-chatcn-fg-subtle",
                    )}
                  >
                    {d.change === "added" ? "+" : d.change === "removed" ? "-" : "~"}
                  </span>
                  <span className="sr-only">{d.change}</span>
                  <span className="text-chatcn-fg min-w-0 truncate">{d.name}</span>
                  <span className="text-chatcn-fg-subtle shrink-0 tabular-nums">
                    {d.from ? `${d.from} to ` : ""}
                    {d.version}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {command || license || size !== undefined ? (
        <div className="border-chatcn-border bg-chatcn-bg-subtle flex min-h-10 items-center gap-3 border-t ps-3.5 pe-1.5">
          {command ? (
            <code className="chatcn-text-12 text-chatcn-fg-muted min-w-0 flex-1 truncate font-mono">
              {command}
            </code>
          ) : (
            <span className="flex-1" />
          )}
          <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-2 tabular-nums">
            {license ? <span>{license}</span> : null}
            {license && size !== undefined ? <span aria-hidden="true">·</span> : null}
            {size !== undefined ? <span>{formatSize(size)} gzip</span> : null}
          </span>
          {command ? <CopyButton value={command} label={labels.copy} /> : null}
        </div>
      ) : null}
    </div>
  )
}

export type {
  PackageChange,
  PackageDependency,
  PackageInfoLabels,
  PackageInfoProps,
  PackageInfoState,
}
export { PackageInfo, semverChange }
