"use client"

import { Button } from "@/components/ui/chatcn/button"
import { ToolCall } from "@/components/ui/chatcn/tool-call"
import {
  isToolRunning,
  pickString,
  type ToolBaseProps,
  ToolDetail,
  type ToolRendererMap,
  type ToolRendererProps,
  toolBasePropsFromPart,
} from "@/components/ui/chatcn/tool-fallback"
import { MemoryIcon, Undo2Icon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/** What the tool did to memory. */
type MemoryAction = "save" | "update" | "forget"

interface ToolMemoryProps extends ToolBaseProps {
  action: MemoryAction
  /** The memory text: what was saved, the new text of an update, or what was forgotten. */
  memory?: string
  /** The text before an update, shown struck through. */
  previous?: string
  /** Revert the change. Shows Undo once the tool is done. */
  onUndo?: () => void
  /** Open the memory manager. */
  onManage?: () => void
}

const TITLES: Record<
  MemoryAction,
  { running: string; done: string; failed: string; idle: string }
> = {
  save: {
    running: "Saving to memory",
    done: "Saved to memory",
    failed: "Couldn't save to memory",
    idle: "Save to memory",
  },
  update: {
    running: "Updating memory",
    done: "Updated memory",
    failed: "Couldn't update memory",
    idle: "Update memory",
  },
  forget: { running: "Forgetting", done: "Forgot", failed: "Couldn't forget", idle: "Forget" },
}

/**
 * A memory tool call: saved, updated or forgotten, with the exact text so people can see what
 * the assistant now knows. Updates show the old line struck through above the new one. Undo and
 * Manage memories sit under the text once the call is done.
 */
function ToolMemory({
  name,
  action,
  memory,
  previous,
  onUndo,
  onManage,
  ...props
}: ToolMemoryProps) {
  const running = isToolRunning(props.state, props.decision)
  const done = props.state === "output-available"
  const title =
    TITLES[action][
      running || props.state === "approval-requested"
        ? "running"
        : done
          ? "done"
          : props.state === "output-error"
            ? "failed"
            : "idle"
    ]

  const body =
    memory !== undefined ? (
      <div data-slot="tool-memory" data-memory-action={action} className="flex flex-col gap-2.5">
        <div className="border-chatcn-border flex flex-col gap-1 border-s ps-3">
          {action === "update" && previous ? (
            <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty line-through decoration-1">
              <span className="sr-only">Before: </span>
              {previous}
            </p>
          ) : null}
          <p
            className={cn(
              "chatcn-text-14 text-pretty",
              action === "forget"
                ? "text-chatcn-fg-muted line-through decoration-1"
                : "text-chatcn-fg",
            )}
          >
            {action === "update" && previous ? <span className="sr-only">After: </span> : null}
            {memory}
          </p>
        </div>
        {done && (onUndo || onManage) ? (
          <div className="flex items-center gap-1">
            {onUndo ? (
              <Button size="xs" onClick={onUndo} className="-ms-2">
                <Undo2Icon />
                Undo
              </Button>
            ) : null}
            {onManage ? (
              <Button size="xs" onClick={onManage} className={cn(!onUndo && "-ms-2")}>
                Manage memories
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    ) : undefined

  return (
    <ToolCall
      name={name ?? `${action}_memory`}
      icon={<MemoryIcon />}
      title={title}
      detail={memory ? <ToolDetail>{memory}</ToolDetail> : undefined}
      {...props}
    >
      {body}
    </ToolCall>
  )
}

/* -------------------------------------------------------------------------------------------------
 * From a message part
 * -----------------------------------------------------------------------------------------------*/

/**
 * Reads the action from the tool name (`save_memory`, `update_memory`, `forget_memory`) or from an
 * `action` / `command` field for single-tool designs (`memory` with `{ action: "update" }`).
 */
function memoryActionOf(name: string, input: unknown): MemoryAction {
  const field = pickString(input, "action", "command", "operation", "op")?.toLowerCase() ?? ""
  const source = `${field} ${name.toLowerCase()}`
  if (/forget|delete|remove|clear/.test(source)) return "forget"
  if (/update|edit|replace|modify|str_replace/.test(source)) return "update"
  return "save"
}

function ToolMemoryPart(props: ToolRendererProps & { onUndo?: () => void; onManage?: () => void }) {
  const { part, onUndo, onManage } = props
  const base = toolBasePropsFromPart(props)
  const action = memoryActionOf(base.name ?? "", part.input)
  const memory =
    pickString(part.input, "memory", "content", "text", "fact", "new_text", "newText", "value") ??
    pickString(part.output, "memory", "content", "text")
  const previous = pickString(part.input, "previous", "old_text", "oldText", "old", "before")
  return (
    <ToolMemory
      {...base}
      action={action}
      memory={memory}
      previous={previous}
      onUndo={onUndo}
      onManage={onManage}
    />
  )
}

/** Tool names this renderer handles. Spread into your renderer map. */
const toolMemoryRenderers: ToolRendererMap = {
  memory: ToolMemoryPart,
  save_memory: ToolMemoryPart,
  add_memory: ToolMemoryPart,
  remember: ToolMemoryPart,
  update_memory: ToolMemoryPart,
  edit_memory: ToolMemoryPart,
  forget_memory: ToolMemoryPart,
  delete_memory: ToolMemoryPart,
  forget: ToolMemoryPart,
}

export type { MemoryAction, ToolMemoryProps }
export { memoryActionOf, ToolMemory, ToolMemoryPart, toolMemoryRenderers }
