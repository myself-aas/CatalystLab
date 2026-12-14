"use client"

import * as React from "react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/chatcn/dialog"
import { type DocumentSource, DocumentViewer } from "@/components/ui/chatcn/document-viewer"
import { FileTextIcon } from "@/lib/chatcn-icons"
import type { ChatcnSourceDocumentPart } from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface SourceDocumentProps extends Omit<React.ComponentProps<"button">, "children"> {
  document: DocumentSource
  /** Cited page. Shown on the chip and opened in the viewer. */
  page?: number
  /** The cited passage, highlighted in the viewer. Shown as an excerpt on the card. */
  quote?: string
  /** Citation number, when the chip stands for a numbered source. */
  index?: number
  /** Hide the title on the chip, leaving the number and page. Useful for dense answers. */
  hideTitle?: boolean
  /** Marks the chip whose document is showing in your own viewer. */
  active?: boolean
  /** `chip` sits inline in an answer; `card` belongs in a sources list. */
  variant?: "chip" | "card"
  /**
   * `dialog` opens the built-in viewer. `none` only calls `onOpen`, so you can show the
   * `DocumentViewer` in your own side panel.
   */
  viewer?: "dialog" | "none"
  onOpen?: () => void
  /** Loading and error states for the viewer, while the page text is fetched. */
  viewerLoading?: boolean
  viewerError?: React.ReactNode
  onViewerRetry?: () => void
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/** Maps a `source-document` part to the props `SourceDocument` needs. Add pages yourself. */
function documentFromPart(part: ChatcnSourceDocumentPart): DocumentSource {
  return {
    id: part.sourceId,
    title: part.title,
    filename: part.filename,
    mediaType: part.mediaType,
  }
}

function kindLabel(doc: DocumentSource) {
  const ext = doc.filename?.split(".").pop()?.toUpperCase()
  if (ext && ext.length <= 4) return ext
  if (doc.mediaType === "application/pdf") return "PDF"
  return "Document"
}

/* -------------------------------------------------------------------------------------------------
 * SourceDocument
 * -----------------------------------------------------------------------------------------------*/

/**
 * A document source with its cited page. Opens the document with the cited passage highlighted
 * and scrolled into view, in a dialog by default or wherever you render `DocumentViewer`.
 */
function SourceDocument({
  document: doc,
  page,
  quote,
  index,
  hideTitle = false,
  active = false,
  variant = "chip",
  viewer = "dialog",
  onOpen,
  viewerLoading,
  viewerError,
  onViewerRetry,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  onClick,
  ...props
}: SourceDocumentProps) {
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  const trigger =
    variant === "chip" ? (
      <button
        type="button"
        data-slot="source-document"
        data-variant="chip"
        aria-haspopup={viewer === "dialog" ? "dialog" : undefined}
        aria-pressed={viewer === "none" ? active : undefined}
        data-active={active || undefined}
        onClick={(event) => {
          onClick?.(event)
          if (event.defaultPrevented) return
          onOpen?.()
          if (viewer === "dialog") setOpen(true)
        }}
        className={cn(
          "chatcn-focus rounded-chatcn-sm bg-chatcn-fill text-chatcn-fg-muted relative ms-1 inline-flex h-6 max-w-64 items-center gap-1.5 px-1.5 align-middle",
          // Selected chip: the accent (ink by default) is allowed on selection, so themes recolor it.
          "data-[active]:bg-chatcn-accent data-[active]:text-chatcn-accent-fg data-[active]:[&_span]:text-chatcn-accent-fg",
          "chatcn-text-12 font-medium select-none",
          "ease-chatcn-standard transition-[background-color,color,scale] duration-150",
          "hover:bg-chatcn-fill-active hover:text-chatcn-fg data-[active]:hover:bg-chatcn-accent data-[active]:hover:text-chatcn-accent-fg active:scale-(--chatcn-press-scale) active:duration-100",
          "after:absolute after:-inset-1 after:content-[''] pointer-coarse:after:-inset-2.5",
          className,
        )}
        {...props}
      >
        <span className="sr-only">Open </span>
        {index !== undefined ? (
          <span className="text-chatcn-fg-subtle tabular-nums">{index}</span>
        ) : (
          <FileTextIcon aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        {/* Spaces keep the accessible name readable; flex layout ignores them. */}{" "}
        {hideTitle ? (
          <span className="sr-only">{doc.title}</span>
        ) : (
          <span className="min-w-0 truncate">{doc.title}</span>
        )}
        {page ? " " : null}
        {page ? (
          <span className="text-chatcn-fg-subtle shrink-0 font-normal tabular-nums">
            p.&nbsp;{page}
          </span>
        ) : null}
      </button>
    ) : (
      <button
        type="button"
        data-slot="source-document"
        data-variant="card"
        aria-haspopup={viewer === "dialog" ? "dialog" : undefined}
        onClick={(event) => {
          onClick?.(event)
          if (event.defaultPrevented) return
          onOpen?.()
          if (viewer === "dialog") setOpen(true)
        }}
        className={cn(
          "chatcn-focus rounded-chatcn-lg group/doc flex w-full min-w-0 items-start gap-3 p-3 text-start",
          "bg-chatcn-card shadow-chatcn-xs ease-chatcn-standard transition-[background-color,box-shadow] duration-150",
          "hover:bg-chatcn-fill-hover",
          className,
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          className="bg-chatcn-fill text-chatcn-fg-subtle rounded-chatcn-sm grid h-10 min-w-8 shrink-0 place-items-center px-1"
        >
          <span className="chatcn-text-12 font-medium tracking-tight">
            {kindLabel(doc).slice(0, 4)}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="chatcn-text-14 text-chatcn-fg min-w-0 truncate font-medium">
              {doc.title}
            </span>
            {page ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle ms-auto shrink-0 tabular-nums">
                Page {page}
              </span>
            ) : null}
          </span>
          {doc.filename ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle truncate" dir="ltr">
              {doc.filename}
              {doc.pageCount ? ` · ${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"}` : ""}
            </span>
          ) : null}
          {quote ? (
            // The passage wears the same edge it has in the viewer, so the click lands somewhere
            // you have already seen.
            <span className="chatcn-text-13 text-chatcn-fg-muted border-chatcn-border-strong mt-1.5 line-clamp-2 border-s-2 ps-2.5 text-pretty">
              {quote}
            </span>
          ) : null}
        </span>
      </button>
    )

  if (viewer !== "dialog") return trigger

  return (
    <>
      {trigger}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="lg"
          showClose={false}
          className="h-[min(48rem,calc(100dvh-2rem))] w-[min(52rem,calc(100vw-2rem))]"
        >
          <DocumentViewer
            className="h-full"
            document={doc}
            highlight={page && quote ? { page, quote } : undefined}
            defaultPage={page}
            loading={viewerLoading}
            error={viewerError}
            onRetry={onViewerRetry}
            onClose={() => setOpen(false)}
            renderTitle={(title) => (
              <DialogTitle render={<div />} className="font-normal">
                {title}
              </DialogTitle>
            )}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

export type { SourceDocumentProps }
export { documentFromPart, SourceDocument }
