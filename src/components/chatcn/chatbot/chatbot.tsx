"use client"

import * as React from "react"
import { Attachment, AttachmentList } from "@/components/ui/chatcn/attachment"
import { Button } from "@/components/ui/chatcn/button"
import {
  Conversation,
  ConversationContent,
  useConversation,
} from "@/components/ui/chatcn/conversation"
import { EmptyState } from "@/components/ui/chatcn/empty-state"
import { Markdown } from "@/components/ui/chatcn/markdown"
import { Message, MessageContent, MessageStatus } from "@/components/ui/chatcn/message"
import {
  MessageAction,
  MessageActionCopy,
  MessageActions,
} from "@/components/ui/chatcn/message-actions"
import { MessageError, type MessageErrorKind } from "@/components/ui/chatcn/message-error"
import { MessageFeedback } from "@/components/ui/chatcn/message-feedback"
import { type MessagePartComponents, MessageParts } from "@/components/ui/chatcn/message-parts"
import {
  type ModelOption,
  ModelPicker,
  type ModelProvider,
} from "@/components/ui/chatcn/model-picker"
import {
  PromptInput,
  PromptInputActions,
  PromptInputAttachButton,
  PromptInputAttachments,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from "@/components/ui/chatcn/prompt-input"
import { Reasoning, reasoningPropsFromPart } from "@/components/ui/chatcn/reasoning"
import { ReasoningEffort } from "@/components/ui/chatcn/reasoning-effort"
import { ScrollToBottom } from "@/components/ui/chatcn/scroll-to-bottom"
import { Sources, sourcesFromParts } from "@/components/ui/chatcn/sources"
import { Suggestion, Suggestions } from "@/components/ui/chatcn/suggestions"
import { ThinkingIndicator } from "@/components/ui/chatcn/thinking-indicator"
import { toolBashRenderers } from "@/components/ui/chatcn/tool-bash"
import type { ToolCallProps } from "@/components/ui/chatcn/tool-call"
import { toolCodeExecRenderers } from "@/components/ui/chatcn/tool-code-exec"
import { renderToolPart, type ToolRendererMap } from "@/components/ui/chatcn/tool-fallback"
import { toolFileEditRenderers } from "@/components/ui/chatcn/tool-file-edit"
import { toolFileReadRenderers } from "@/components/ui/chatcn/tool-file-read"
import { toolFileWriteRenderers } from "@/components/ui/chatcn/tool-file-write"
import { toolMcpRenderers } from "@/components/ui/chatcn/tool-mcp"
import { toolSearchCodeRenderers } from "@/components/ui/chatcn/tool-search-code"
import { toolWebFetchRenderers } from "@/components/ui/chatcn/tool-web-fetch"
import { toolWebSearchRenderers } from "@/components/ui/chatcn/tool-web-search"
import { Tooltip, TooltipProvider } from "@/components/ui/chatcn/tooltip"
import type { FileRejection } from "@/hooks/use-chatcn-file-drop"
import { RotateCcwIcon, SquarePenIcon } from "@/lib/chatcn-icons"
import {
  type ChatcnActions,
  type ChatcnFilePart,
  type ChatcnMessage,
  type ChatcnTextPart,
  isToolPart,
} from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** Request status, identical to AI SDK `useChat().status`. */
type ChatbotStatus = "ready" | "submitted" | "streaming" | "error"

/**
 * The parts of `useChatcnChat()` the block reads. Pass the whole result: `<Chatbot chat={chat} />`.
 * Typed structurally, so the block itself never imports a runtime.
 */
interface ChatbotChat {
  chatcnMessages: ChatcnMessage[]
  status: ChatbotStatus
  error?: Error
  actions: ChatcnActions
  /** Used by New chat. `useChat` provides it. */
  setMessages?: (messages: never[]) => void
  clearError?: () => void
}

interface ChatbotSuggestion {
  label: string
  /** The full prompt, when it differs from the label. */
  prompt?: string
  icon?: React.ReactNode
}

type ChatbotFeedback = "up" | "down"

interface ChatbotProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** `useChatcnChat()` result. Supplies messages, status, error and actions in one prop. */
  chat?: ChatbotChat
  /** Messages to render. Overrides `chat.chatcnMessages`. */
  messages?: ChatcnMessage[]
  /** Overrides `chat.status`. Defaults to `ready`. */
  status?: ChatbotStatus
  /** Overrides `chat.error`. Shown under the last message with a retry. */
  error?: Error | null
  /** Overrides `chat.actions`. Missing actions hide their controls. */
  actions?: ChatcnActions

  /** Header title. Defaults to "New chat" until the first message, then "Chat". */
  title?: React.ReactNode
  /** Replaces the whole header. Pass `null` to render no header. */
  header?: React.ReactNode
  /** Extra controls at the end of the default header, before New chat. */
  headerActions?: React.ReactNode
  /** Below the composer: a disclaimer, usage or a keyboard hint. */
  footer?: React.ReactNode
  /** New chat. Defaults to stopping the response and clearing `chat` messages. */
  onNewChat?: () => void

  /** Empty state heading. */
  emptyTitle?: React.ReactNode
  /** One line under the empty state heading. */
  emptyDescription?: React.ReactNode
  /** Up to four starters under the composer while the chat is empty. Picking one sends it. */
  suggestions?: (string | ChatbotSuggestion)[]

  /** Models for the picker in the composer. No picker without them. */
  models?: ModelOption[]
  providers?: ModelProvider[]
  model?: string
  defaultModel?: string
  onModelChange?: (id: string) => void
  renderProviderMark?: (providerId: string) => React.ReactNode

  /**
   * Reasoning effort. The control shows when any of these props is set, and is disabled while
   * the selected model lacks the `reasoning` capability.
   */
  reasoningEffort?: string
  defaultReasoningEffort?: string
  onReasoningEffortChange?: (value: string) => void

  /** Composer placeholder. */
  placeholder?: string
  /** Allow attachments. Defaults to true. */
  attachments?: boolean
  /** Same syntax as `<input accept>`. Defaults to images, PDFs, text and code. */
  accept?: string
  /** Bytes. Defaults to 20 MB. */
  maxFileSize?: number
  /**
   * Upload a file and return its URL. Without it, files are sent inline as data URLs, which is
   * fine for prototypes and small images.
   */
  uploadFile?: (file: File, onProgress: (progress: number) => void) => Promise<{ url: string }>

  /** Tool name to renderer. Defaults to every chatcn tool renderer; unknown tools fall back. */
  toolRenderers?: ToolRendererMap
  /** `inline` (default) keeps long traces quiet; `card` gives every call a card. */
  toolVariant?: ToolCallProps["variant"]
  /** Thumbs up or down on an assistant message, with the reasons picked after a thumbs down. */
  onFeedback?: (messageId: string, value: ChatbotFeedback | null, reasons?: string[]) => void
  /**
   * Fill the viewport and keep the composer above the on-screen keyboard. For a chat that is
   * the whole page. Otherwise the block fills its parent: give the parent a height.
   */
  fullHeight?: boolean
  /** Focus the composer on mount. */
  autoFocus?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "
const DEFAULT_ACCEPT =
  "image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.go,.rs,.sql,.yaml,.yml,.toml"

const defaultToolRenderers: ToolRendererMap = {
  ...toolWebSearchRenderers,
  ...toolWebFetchRenderers,
  ...toolSearchCodeRenderers,
  ...toolFileReadRenderers,
  ...toolFileEditRenderers,
  ...toolFileWriteRenderers,
  ...toolBashRenderers,
  ...toolCodeExecRenderers,
  ...toolMcpRenderers,
}

/** The prose of a message, for copy. Reasoning and tool calls are left out. */
function messageText(message: ChatcnMessage) {
  return message.parts
    .filter((p): p is ChatcnTextPart => p.type === "text")
    .map((p) => p.text)
    .join("\n\n")
    .trim()
}

/** The first line of the first user message: a good default title for the thread. */
function firstUserText(messages: ChatcnMessage[]) {
  const first = messages.find((m) => m.role === "user")
  return first ? (messageText(first).split("\n")[0] ?? "") : ""
}

/** True once a message has something to show besides empty text and step markers. */
function hasVisibleParts(message: ChatcnMessage) {
  return message.parts.some(
    (p) => p.type !== "step-start" && !(p.type === "text" && !(p as ChatcnTextPart).text),
  )
}

/** Maps a runtime error to the matching `MessageError` copy. */
function chatbotErrorKind(error: Error | null | undefined): MessageErrorKind {
  const text = `${error?.name ?? ""} ${error?.message ?? ""}`.toLowerCase()
  if (/rate.?limit|429|too many requests|quota/.test(text)) return "rate-limit"
  if (/context.{0,20}(length|window)|too long|maximum context|token limit/.test(text))
    return "context"
  if (/content.?filter|safety|moderation|blocked/.test(text)) return "filtered"
  if (/network|failed to fetch|fetch failed|connection|offline|econn|timeout/.test(text))
    return "network"
  return "generic"
}

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."))
    reader.readAsDataURL(file)
  })
}

function formatBytes(bytes: number) {
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)}${NBSP}MB`
  return `${Math.round(bytes / 1000)}${NBSP}KB`
}

const isMac = () =>
  typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform ?? "")

/** Height of the visual viewport, so a full-height chat shrinks above the on-screen keyboard. */
function useVisualViewportHeight(enabled: boolean) {
  const [height, setHeight] = React.useState<number>()
  React.useEffect(() => {
    const vv = window.visualViewport
    if (!enabled || !vv) return
    const update = () => {
      // Only while the keyboard (or zoom) shrinks the viewport; otherwise 100dvh is right.
      setHeight(vv.height < window.innerHeight - 1 ? vv.height : undefined)
      if (vv.height < window.innerHeight - 1) window.scrollTo(0, 0)
    }
    update()
    vv.addEventListener("resize", update)
    return () => vv.removeEventListener("resize", update)
  }, [enabled])
  return height
}

/* -------------------------------------------------------------------------------------------------
 * Part renderers. Module-level and fed through context, so streaming re-renders never remount a
 * tool call or a reasoning block.
 * -----------------------------------------------------------------------------------------------*/

interface PartContextValue {
  renderers: ToolRendererMap
  variant: ToolCallProps["variant"]
  approve?: ChatcnActions["approve"]
  deny?: ChatcnActions["deny"]
}

const PartContext = React.createContext<PartContextValue>({
  renderers: defaultToolRenderers,
  variant: "inline",
})

/**
 * When an approval is answered its footer goes away and the thread gets shorter. The browser
 * clamps the scroll position upward, which stick-to-bottom can read as the reader scrolling up.
 * If the reader was following when they answered, follow again once the layout settles.
 */
function useFollowAfterApproval(state: string) {
  const conversation = useConversation()
  // A ref, not a dependency: the context changes with every scroll and would cancel the timer.
  const scrollToBottom = React.useRef(conversation?.scrollToBottom)
  scrollToBottom.current = conversation?.scrollToBottom
  const wasFollowing = React.useRef(false)
  const previous = React.useRef(state)
  if (state === "approval-requested") wasFollowing.current = conversation?.isAtBottom ?? false
  React.useEffect(() => {
    const was = previous.current
    previous.current = state
    if (was !== "approval-requested" || state === "approval-requested" || !wasFollowing.current)
      return
    const id = window.setTimeout(() => scrollToBottom.current?.({ behavior: "smooth" }), 120)
    return () => window.clearTimeout(id)
  }, [state])
}

const ChatbotTool: MessagePartComponents["tool"] = ({ part, stopped }) => {
  const { renderers, variant, approve, deny } = React.useContext(PartContext)
  useFollowAfterApproval(part.state)
  return renderToolPart(part, renderers, {
    stopped,
    variant,
    onApprove: approve ? (id, scope) => void approve(id, { scope }) : undefined,
    onDeny: deny ? (id, reason) => void deny(id, reason) : undefined,
  })
}

const ChatbotReasoning: MessagePartComponents["reasoning"] = ({ part, streaming }) => (
  // Inline rows pad their hover fill; pull them out so icons line up with the tool calls.
  <Reasoning
    {...reasoningPropsFromPart(part)}
    state={streaming ? "streaming" : "done"}
    className="-mx-2"
  />
)

const ChatbotSources: MessagePartComponents["sources"] = ({ parts }) => (
  <Sources sources={sourcesFromParts(parts)} />
)

const partComponents: Partial<MessagePartComponents> = {
  tool: ChatbotTool,
  reasoning: ChatbotReasoning,
  sources: ChatbotSources,
}

const renderMarkdown = (text: string, { streaming }: { streaming: boolean }) => (
  <Markdown streaming={streaming}>{text}</Markdown>
)

/* -------------------------------------------------------------------------------------------------
 * Composer attachments
 * -----------------------------------------------------------------------------------------------*/

interface PendingFile {
  id: string
  file: File
  previewUrl?: string
  status: "uploading" | "ready" | "error"
  progress: number
  url?: string
  error?: string
}

function useAttachments(uploadFile: ChatbotProps["uploadFile"]) {
  const [items, setItems] = React.useState<PendingFile[]>([])
  const patch = React.useCallback((id: string, next: Partial<PendingFile>) => {
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...next } : i)))
  }, [])

  const start = React.useCallback(
    (item: PendingFile) => {
      const job = uploadFile
        ? uploadFile(item.file, (progress) => patch(item.id, { progress })).then((r) => r.url)
        : readAsDataUrl(item.file)
      job.then(
        (url) => patch(item.id, { url, status: "ready", progress: 1 }),
        () => patch(item.id, { status: "error", error: "Upload failed. Retry or remove it." }),
      )
    },
    [uploadFile, patch],
  )

  const add = (files: File[]) => {
    const next = files.map<PendingFile>((file) => ({
      id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      status: "uploading",
      progress: 0,
    }))
    setItems((list) => [...list, ...next])
    for (const item of next) start(item)
  }

  const remove = (id: string) => {
    setItems((list) => {
      const item = list.find((i) => i.id === id)
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl)
      return list.filter((i) => i.id !== id)
    })
  }

  const retry = (id: string) => {
    const item = items.find((i) => i.id === id)
    if (!item) return
    patch(id, { status: "uploading", progress: 0, error: undefined })
    start(item)
  }

  /** Hands the files over for sending and empties the tray. Object URLs stay valid for the thread. */
  const take = (): ChatcnFilePart[] => {
    const parts = items
      .filter((i) => i.status === "ready" && i.url)
      .map((i) => ({
        type: "file" as const,
        mediaType: i.file.type || "application/octet-stream",
        url: i.url as string,
        filename: i.file.name,
      }))
    setItems([])
    return parts
  }

  const clear = () => {
    for (const i of items) if (i.previewUrl) URL.revokeObjectURL(i.previewUrl)
    setItems([])
  }

  return {
    items,
    add,
    remove,
    retry,
    take,
    clear,
    uploading: items.some((i) => i.status === "uploading"),
  }
}

/* -------------------------------------------------------------------------------------------------
 * Chatbot
 * -----------------------------------------------------------------------------------------------*/

/**
 * A complete chat surface: header with New chat, the thread with streaming Markdown, reasoning,
 * tool calls and approvals, message actions, an empty state with suggestions, and a composer with
 * attachments, model picker and reasoning effort. Wire it to AI SDK with `useChatcnChat`:
 *
 *   const chat = useChatcnChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) })
 *   <Chatbot chat={chat} models={models} suggestions={starters} />
 */
function Chatbot({
  chat,
  messages: messagesProp,
  status: statusProp,
  error: errorProp,
  actions: actionsProp,
  title,
  header,
  headerActions,
  footer,
  onNewChat,
  emptyTitle = "What should we work on?",
  emptyDescription,
  suggestions = [],
  models,
  providers,
  model: modelProp,
  defaultModel,
  onModelChange,
  renderProviderMark,
  reasoningEffort: effortProp,
  defaultReasoningEffort,
  onReasoningEffortChange,
  placeholder = "Ask anything…",
  attachments = true,
  accept = DEFAULT_ACCEPT,
  maxFileSize = 20_000_000,
  uploadFile,
  toolRenderers = defaultToolRenderers,
  toolVariant = "inline",
  onFeedback,
  fullHeight = false,
  autoFocus = false,
  className,
  style,
  ...props
}: ChatbotProps) {
  const messages = messagesProp ?? chat?.chatcnMessages ?? []
  const status = statusProp ?? chat?.status ?? "ready"
  const error = errorProp === undefined ? chat?.error : (errorProp ?? undefined)
  const actions = actionsProp ?? chat?.actions ?? {}
  const busy = status === "submitted" || status === "streaming"
  const empty = messages.length === 0

  const [input, setInput] = React.useState("")
  const [notice, setNotice] = React.useState<string>()
  const [stopped, setStopped] = React.useState<ReadonlySet<string>>(() => new Set())
  const [feedback, setFeedback] = React.useState<Record<string, ChatbotFeedback | null>>({})
  const files = useAttachments(uploadFile)

  const [modelState, setModelState] = React.useState(defaultModel ?? models?.[0]?.id)
  const model = modelProp ?? modelState
  const selectedModel = models?.find((m) => m.id === model)
  const [effortState, setEffortState] = React.useState(defaultReasoningEffort ?? "medium")
  const effort = effortProp ?? effortState
  const showEffort =
    effortProp !== undefined ||
    defaultReasoningEffort !== undefined ||
    onReasoningEffortChange !== undefined
  const effortDisabled = Boolean(
    selectedModel && !selectedModel.capabilities?.includes("reasoning"),
  )

  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const composerRef = React.useRef<HTMLDivElement>(null)
  const flipFrom = React.useRef<number | null>(null)
  const viewportHeight = useVisualViewportHeight(fullHeight)

  // The composer glides between the centered empty state and the bottom of the thread, so the
  // first send reads as one object moving instead of a jump. FLIP: measure, change, invert, play.
  const rememberComposer = () => {
    flipFrom.current = composerRef.current?.getBoundingClientRect().top ?? null
  }
  React.useLayoutEffect(() => {
    const el = composerRef.current
    const from = flipFrom.current
    flipFrom.current = null
    if (!el || from === null || !el.animate) return
    const delta = from - el.getBoundingClientRect().top
    if (Math.abs(delta) < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      return
    el.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], {
      duration: 280,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    })
  }, [empty])

  React.useEffect(() => {
    if (autoFocus) textareaRef.current?.focus({ preventScroll: true })
  }, [autoFocus])

  React.useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(undefined), 5000)
    return () => window.clearTimeout(id)
  }, [notice])

  const send = (text: string) => {
    if (!actions.send || busy || files.uploading) return
    const trimmed = text.trim()
    const parts = files.take()
    if (!trimmed && parts.length === 0) return
    if (empty) rememberComposer()
    setInput("")
    void actions.send(trimmed, parts.length ? { files: parts } : undefined)
  }

  const stop = () => {
    const last = messages.at(-1)
    if (last?.role === "assistant") setStopped((s) => new Set(s).add(last.id))
    actions.stop?.()
  }

  const newChat =
    onNewChat ??
    (chat?.setMessages
      ? () => {
          if (busy) actions.stop?.()
          chat.clearError?.()
          chat.setMessages?.([])
        }
      : undefined)

  const startNewChat = () => {
    if (!newChat) return
    if (!empty) rememberComposer()
    setStopped(new Set())
    setFeedback({})
    setInput("")
    files.clear()
    newChat()
    textareaRef.current?.focus({ preventScroll: true })
  }

  // Cmd/Ctrl+Shift+O starts a new chat, like the desktop apps.
  const startRef = React.useRef(startNewChat)
  startRef.current = startNewChat
  React.useEffect(() => {
    if (!newChat) return
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "o" &&
        !event.isComposing
      ) {
        event.preventDefault()
        startRef.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [newChat])

  const retry = () => {
    chat?.clearError?.()
    void actions.regenerate?.()
  }

  const onRejected = (rejections: FileRejection[]) => {
    const first = rejections[0]
    if (!first) return
    setNotice(
      first.reason === "size"
        ? `${first.file.name} is over ${formatBytes(maxFileSize)}. Attach a smaller file.`
        : `${first.file.name} can’t be attached. Attach an image, a PDF, code or a text file.`,
    )
  }

  const partContext = React.useMemo<PartContextValue>(
    () => ({
      renderers: toolRenderers,
      variant: toolVariant,
      approve: actions.approve,
      deny: actions.deny,
    }),
    [toolRenderers, toolVariant, actions.approve, actions.deny],
  )

  // The reply being written: the last assistant message while the request is live.
  const last = messages.at(-1)
  const liveId = busy && last?.role === "assistant" ? last.id : undefined
  // Before the first visible part, a single pending row holds the place, so the thinking
  // indicator keeps its timing instead of restarting when the empty message arrives.
  const pending = busy && (last?.role !== "assistant" || !hasVisibleParts(last))
  const shown = pending && last?.role === "assistant" ? messages.slice(0, -1) : messages
  const showError = status === "error" || (error !== undefined && !busy)
  const shortcut = isMac() ? "⌘⇧O" : "Ctrl+Shift+O"
  const starters = suggestions.slice(0, 4).map((s) => (typeof s === "string" ? { label: s } : s))

  const headerNode =
    header !== undefined ? (
      header
    ) : (
      <header
        data-slot="chatbot-header"
        className="flex h-12 shrink-0 items-center gap-2 ps-4 pe-2 sm:ps-5 sm:pe-3"
      >
        <h1 className="chatcn-text-14 text-chatcn-fg min-w-0 flex-1 truncate font-medium">
          {title ?? (empty ? "New chat" : firstUserText(messages) || "Chat")}
        </h1>
        {headerActions}
        {newChat && !empty ? <NewChatButton onClick={startNewChat} shortcut={shortcut} /> : null}
      </header>
    )

  return (
    <TooltipProvider>
      <PartContext.Provider value={partContext}>
        <div
          data-slot="chatbot"
          data-empty={empty ? "" : undefined}
          data-chat-status={status}
          className={cn(
            "bg-chatcn-bg text-chatcn-fg relative flex min-h-0 w-full min-w-0 flex-col overflow-hidden",
            fullHeight ? "h-dvh" : "h-full",
            className,
          )}
          style={viewportHeight ? { ...style, height: viewportHeight } : style}
          {...props}
        >
          {headerNode}

          <div className="flex min-h-0 flex-1 flex-col">
            {empty ? (
              <EmptyState
                key="empty"
                title={emptyTitle}
                description={emptyDescription}
                className="flex-1 justify-center py-8 sm:[margin-top:auto] sm:flex-none sm:justify-end sm:pt-0 sm:pb-8"
              />
            ) : (
              <Conversation key="thread" className="flex-1">
                <ConversationContent
                  label="Messages"
                  className="gap-8 pt-6 pb-8"
                  viewportClassName="[mask-image:linear-gradient(to_bottom,transparent,black_24px)]"
                >
                  {shown.map((message, i) => (
                    <ChatbotMessage
                      key={message.id}
                      message={message}
                      latest={i === shown.length - 1 && !pending && !showError}
                      streaming={message.id === liveId}
                      stopped={stopped.has(message.id)}
                      busy={busy}
                      actions={actions}
                      feedback={feedback[message.id] ?? null}
                      onFeedback={(value, reasons) => {
                        setFeedback((f) => ({ ...f, [message.id]: value }))
                        onFeedback?.(message.id, value, reasons)
                      }}
                    />
                  ))}
                  {pending ? (
                    <Message
                      key="chatcn-pending"
                      from="assistant"
                      state="streaming"
                      announce={false}
                    >
                      <ThinkingIndicator />
                    </Message>
                  ) : null}
                  {showError ? (
                    <MessageError
                      kind={chatbotErrorKind(error)}
                      details={error?.message}
                      onRetry={actions.regenerate ? retry : undefined}
                      onNewChat={newChat ? startNewChat : undefined}
                    />
                  ) : null}
                </ConversationContent>
                <ScrollToBottom />
              </Conversation>
            )}

            <div
              key="composer"
              ref={composerRef}
              data-slot="chatbot-composer"
              className={cn(
                "mx-auto flex w-full max-w-[720px] shrink-0 flex-col gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4",
                empty && "sm:mb-auto sm:pb-12",
              )}
            >
              <PromptInput
                value={input}
                onValueChange={setInput}
                onSubmit={({ text }) => send(text)}
                status={busy ? "streaming" : files.uploading ? "submitting" : "idle"}
                onStop={stop}
                disabled={!actions.send}
                onFiles={attachments ? (list) => files.add(list) : undefined}
                onFilesRejected={onRejected}
                accept={accept}
                maxFileSize={maxFileSize}
                pasteTextAsFileAt={8000}
                hasContent={files.items.length > 0}
              >
                <PromptInputAttachments>
                  {files.items.length ? (
                    <AttachmentList>
                      {files.items.map((item) => (
                        <Attachment
                          key={item.id}
                          variant="card"
                          name={item.file.name}
                          size={item.file.size}
                          type={item.file.type}
                          previewUrl={item.previewUrl}
                          status={item.status}
                          progress={item.progress}
                          error={item.error}
                          onRetry={() => files.retry(item.id)}
                          onRemove={() => files.remove(item.id)}
                        />
                      ))}
                    </AttachmentList>
                  ) : null}
                </PromptInputAttachments>
                <PromptInputTextarea ref={textareaRef} placeholder={placeholder} />
                <PromptInputToolbar>
                  <PromptInputTools>
                    <PromptInputAttachButton />
                  </PromptInputTools>
                  <PromptInputActions>
                    {models?.length ? (
                      <ModelPicker
                        models={models}
                        providers={providers}
                        value={model}
                        onValueChange={(id) => {
                          if (modelProp === undefined) setModelState(id)
                          onModelChange?.(id)
                        }}
                        renderProviderMark={renderProviderMark}
                        size="sm"
                        side="top"
                        align="end"
                      />
                    ) : null}
                    {showEffort ? (
                      <ReasoningEffort
                        size="sm"
                        value={effort}
                        onValueChange={(value) => {
                          if (effortProp === undefined) setEffortState(value)
                          onReasoningEffortChange?.(value)
                        }}
                        disabled={effortDisabled}
                        className="@max-lg/prompt-input:hidden"
                      />
                    ) : null}
                    <PromptInputSubmit />
                  </PromptInputActions>
                </PromptInputToolbar>
              </PromptInput>

              {notice ? (
                <p role="alert" className="chatcn-text-12 text-chatcn-fg px-1">
                  {notice}
                </p>
              ) : null}

              {empty && starters.length > 0 ? (
                // One scrolling row on phones, centered and wrapped on wider screens.
                <Suggestions
                  variant="chips"
                  scroll
                  className={cn(
                    "max-sm:order-first sm:mt-2",
                    "sm:[&>[role=group]]:flex-wrap sm:[&>[role=group]]:justify-center sm:[&>[role=group]]:overflow-visible sm:[&>[role=group]]:[mask-image:none]",
                  )}
                >
                  {starters.map((s) => (
                    <Suggestion
                      key={s.label}
                      icon={s.icon}
                      value={s.prompt ?? s.label}
                      onSelect={send}
                      disabled={!actions.send}
                    >
                      {s.label}
                    </Suggestion>
                  ))}
                </Suggestions>
              ) : null}

              {footer ? (
                <div
                  data-slot="chatbot-footer"
                  className="chatcn-text-12 text-chatcn-fg-subtle px-1 text-center text-pretty"
                >
                  {footer}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </PartContext.Provider>
    </TooltipProvider>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ChatbotMessage
 * -----------------------------------------------------------------------------------------------*/

interface ChatbotMessageProps {
  message: ChatcnMessage
  latest: boolean
  streaming: boolean
  stopped: boolean
  busy: boolean
  actions: ChatcnActions
  feedback: ChatbotFeedback | null
  onFeedback: (value: ChatbotFeedback | null, reasons?: string[]) => void
}

/** One turn. Memoized: only the message being written re-renders while tokens stream. */
const ChatbotMessage = React.memo(function ChatbotMessage({
  message,
  latest,
  streaming,
  stopped,
  busy,
  actions,
  feedback,
  onFeedback,
}: ChatbotMessageProps) {
  if (message.role === "user") {
    const text = messageText(message)
    const fileParts = message.parts.filter((p): p is ChatcnFilePart => p.type === "file")
    return (
      <Message from="user">
        {fileParts.length ? (
          <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
            {fileParts.map((f, i) => (
              <Attachment
                key={`${f.url.slice(0, 48)}-${i}`}
                variant={f.mediaType.startsWith("image/") ? "card" : "chip"}
                name={f.filename ?? "Attachment"}
                type={f.mediaType}
                previewUrl={f.mediaType.startsWith("image/") ? f.url : undefined}
              />
            ))}
          </div>
        ) : null}
        {text ? <MessageContent>{text}</MessageContent> : null}
        {text ? (
          // Out of the flow, in the gap under the bubble, so hidden actions add no empty row.
          <MessageActions visible={false} className="absolute end-0 top-full mt-0.5">
            <MessageActionCopy value={text} label="Copy message" />
          </MessageActions>
        ) : null}
      </Message>
    )
  }

  if (message.role === "system") {
    return (
      <Message from="system">
        <MessageContent>{messageText(message)}</MessageContent>
      </Message>
    )
  }

  return (
    <AssistantMessage
      message={message}
      latest={latest}
      streaming={streaming}
      stopped={stopped}
      busy={busy}
      actions={actions}
      feedback={feedback}
      onFeedback={onFeedback}
    />
  )
}, sameMessage)

function AssistantMessage({
  message,
  latest,
  streaming,
  stopped,
  busy,
  actions,
  feedback,
  onFeedback,
}: ChatbotMessageProps) {
  const { variant } = React.useContext(PartContext)
  const text = messageText(message)
  // Waiting on a person: the reply is not finished, so there is nothing to copy or rate yet.
  const waiting = message.parts.some((p) => isToolPart(p) && p.state === "approval-requested")
  return (
    <Message
      from="assistant"
      state={streaming ? "streaming" : stopped ? "stopped" : "done"}
      latest={latest}
      // Markdown announces each finished answer itself.
      announce={false}
    >
      <MessageContent>
        <MessageParts
          message={message}
          streaming={streaming}
          stopped={stopped}
          renderText={renderMarkdown}
          components={partComponents}
          toolVariant={variant}
        />
      </MessageContent>
      <MessageStatus />
      {!streaming && !waiting ? (
        <MessageActions>
          {text ? <MessageActionCopy value={text} label="Copy response" /> : null}
          <MessageFeedback
            value={feedback}
            onValueChange={(value) => onFeedback(value)}
            onReason={(reasons) => onFeedback("down", reasons)}
          />
          {actions.regenerate ? (
            <MessageAction
              label="Retry response"
              disabled={busy}
              onClick={() => void actions.regenerate?.(message.id)}
            >
              <RotateCcwIcon />
            </MessageAction>
          ) : null}
        </MessageActions>
      ) : null}
    </Message>
  )
}

function sameMessage(a: ChatbotMessageProps, b: ChatbotMessageProps) {
  return (
    a.message === b.message &&
    a.latest === b.latest &&
    a.streaming === b.streaming &&
    a.stopped === b.stopped &&
    a.busy === b.busy &&
    a.feedback === b.feedback &&
    a.actions === b.actions
  )
}

/* -------------------------------------------------------------------------------------------------
 * New chat button
 * -----------------------------------------------------------------------------------------------*/

function NewChatButton({
  shortcut,
  ...props
}: React.ComponentProps<typeof Button> & { shortcut: string }) {
  return (
    <Tooltip content="New chat" shortcut={shortcut}>
      <Button
        size="sm"
        variant="ghost"
        aria-keyshortcuts="Meta+Shift+O Control+Shift+O"
        className="text-chatcn-fg-muted hover:text-chatcn-fg gap-1.5 pointer-coarse:h-11"
        {...props}
      >
        <SquarePenIcon />
        <span>New chat</span>
      </Button>
    </Tooltip>
  )
}

export type { ChatbotChat, ChatbotFeedback, ChatbotProps, ChatbotStatus, ChatbotSuggestion }
export { Chatbot, chatbotErrorKind }
