"use client"

import * as React from "react"
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  ChevronsUpDownIcon,
  FolderIcon,
  FolderOpenIcon,
  PlusIcon,
  Settings2Icon,
  UsersIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface ChatProject {
  id: string
  name: string
  /** Knowledge files attached to the project. */
  filesCount?: number
  /** The project has custom instructions. */
  hasInstructions?: boolean
  /** Files still being indexed. Shows a spinner and the count. */
  indexingCount?: number
  /** Shared with others. Shows a people mark. */
  shared?: boolean
  disabled?: boolean
}

const NONE = "__chatcn-none__"
const NBSP = " "

/** "14 files, instructions", "Indexing 3 files". Sentence case, numerals, no unit abbreviations. */
function projectMeta(project: ChatProject) {
  if (project.indexingCount) {
    return `Indexing ${project.indexingCount}${NBSP}${project.indexingCount === 1 ? "file" : "files"}`
  }
  const parts: string[] = []
  if (project.filesCount !== undefined) {
    parts.push(`${project.filesCount}${NBSP}${project.filesCount === 1 ? "file" : "files"}`)
  }
  if (project.hasInstructions) parts.push(parts.length ? "instructions" : "Instructions")
  if (!parts.length) return "No files or instructions"
  return parts.join(", ")
}

/* -------------------------------------------------------------------------------------------------
 * ProjectSwitcher
 * -----------------------------------------------------------------------------------------------*/

interface ProjectSwitcherProps {
  projects: ChatProject[]
  /** Selected project id, or `null` for chats outside any project. */
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (id: string | null) => void
  /** Shows "New project…" at the end of the menu. */
  onCreate?: () => void
  /** Shows "Project settings…" for the selected project. */
  onManage?: (id: string) => void
  /** Offer a "No project" choice. Default true. */
  allowNone?: boolean
  noneLabel?: string
  loading?: boolean
  disabled?: boolean
  /** Icon-only trigger with a tooltip, for a collapsed sidebar rail. */
  compact?: boolean
  side?: "top" | "bottom" | "inline-end"
  align?: "start" | "center" | "end"
  /** Accessible name of the menu and its label. Default "Projects". */
  label?: string
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
}

/**
 * Switches the project a sidebar shows. Each project lists its knowledge files and whether it
 * has instructions, so picking one says what context the next chat starts with.
 */
function ProjectSwitcher({
  projects,
  value: valueProp,
  defaultValue = null,
  onValueChange,
  onCreate,
  onManage,
  allowNone = true,
  noneLabel = "No project",
  loading = false,
  disabled = false,
  compact = false,
  side = "bottom",
  align = "start",
  label = "Projects",
  open,
  defaultOpen,
  onOpenChange,
  className,
}: ProjectSwitcherProps) {
  const [valueState, setValueState] = React.useState<string | null>(defaultValue)
  const value = valueProp !== undefined ? valueProp : valueState
  const current = projects.find((p) => p.id === value) ?? null

  const change = (next: string | null) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  const name = current?.name ?? noneLabel
  const Glyph = current ? FolderOpenIcon : FolderIcon

  const trigger = (
    <MenuTrigger
      disabled={disabled || loading}
      aria-label={compact ? `${label}: ${name}` : undefined}
      data-slot="project-switcher-trigger"
      className={cn(
        "chatcn-focus rounded-chatcn-md text-chatcn-fg flex min-w-0 items-center outline-none select-none",
        "ease-chatcn-standard hover:bg-chatcn-fill data-[popup-open]:bg-chatcn-fill-hover transition-[background-color] duration-150",
        "disabled:pointer-events-none disabled:opacity-60",
        compact
          ? "size-9 justify-center pointer-coarse:size-11"
          : "h-9 w-full gap-2 ps-2 pe-1.5 pointer-coarse:h-11",
        className,
      )}
    >
      {loading ? (
        <Spinner className="text-chatcn-fg-subtle size-4" />
      ) : (
        <Glyph aria-hidden="true" className="text-chatcn-fg-muted size-4 shrink-0" />
      )}
      {compact ? null : (
        <>
          <span className="flex min-w-0 flex-1 flex-col text-start">
            <span className="chatcn-text-14 truncate font-medium">
              {loading ? "Loading projects…" : name}
            </span>
          </span>
          <ChevronsUpDownIcon
            aria-hidden="true"
            className="text-chatcn-fg-subtle size-3.5 shrink-0"
          />
        </>
      )}
    </MenuTrigger>
  )

  return (
    <Menu open={open} defaultOpen={defaultOpen} onOpenChange={(next) => onOpenChange?.(next)}>
      {compact ? (
        <Tooltip content={name} side="right">
          {trigger}
        </Tooltip>
      ) : (
        trigger
      )}
      <MenuContent side={side} align={align} className="w-72">
        <MenuRadioGroup
          value={value ?? NONE}
          onValueChange={(next) => change(next === NONE ? null : (next as string))}
        >
          <MenuLabel>{label}</MenuLabel>
          {projects.length === 0 ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle px-2 pt-0.5 pb-2 text-pretty">
              No projects yet. A project keeps chats, files and instructions together.
            </p>
          ) : null}
          {projects.map((project) => (
            <MenuRadioItem
              key={project.id}
              value={project.id}
              disabled={project.disabled}
              className="items-start py-2"
            >
              <FolderIcon className="mt-0.5" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{project.name}</span>
                  {project.shared ? (
                    <span className="text-chatcn-fg-subtle inline-flex shrink-0 items-center">
                      <UsersIcon aria-hidden="true" className="size-3.5!" />
                      <span className="sr-only">Shared</span>
                    </span>
                  ) : null}
                </span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle flex items-center gap-1.5 tabular-nums">
                  {project.indexingCount ? <Spinner className="size-3" /> : null}
                  {projectMeta(project)}
                </span>
              </span>
            </MenuRadioItem>
          ))}
          {allowNone ? (
            <>
              {projects.length ? <MenuSeparator /> : null}
              <MenuRadioItem value={NONE}>
                <FolderIcon className="opacity-60" />
                <span className="min-w-0 flex-1 truncate">{noneLabel}</span>
              </MenuRadioItem>
            </>
          ) : null}
        </MenuRadioGroup>
        {onCreate || (onManage && current) ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              {onManage && current ? (
                <MenuItem onClick={() => onManage(current.id)}>
                  <Settings2Icon />
                  Project settings…
                </MenuItem>
              ) : null}
              {onCreate ? (
                <MenuItem onClick={onCreate}>
                  <PlusIcon />
                  New project…
                </MenuItem>
              ) : null}
            </MenuGroup>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  )
}

export type { ChatProject, ProjectSwitcherProps }
export { ProjectSwitcher, projectMeta }
