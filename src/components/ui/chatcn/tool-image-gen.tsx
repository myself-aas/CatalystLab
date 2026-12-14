"use client"

import {
  type AspectRatio,
  type GeneratedImage,
  type GenerationStatus,
  ImageGeneration,
  type ImageGenerationProps,
} from "@/components/ui/chatcn/image-generation"
import { ToolCall, ToolCallSection } from "@/components/ui/chatcn/tool-call"
import {
  asRecord,
  isToolRunning,
  pickNumber,
  pickString,
  type ToolBaseProps,
  ToolDetail,
  type ToolRendererMap,
  type ToolRendererProps,
  toolBasePropsFromPart,
} from "@/components/ui/chatcn/tool-fallback"
import { ImageIcon, ShieldIcon } from "@/lib/chatcn-icons"

interface ToolImageGenProps extends ToolBaseProps {
  prompt?: string
  /** The prompt as the provider rewrote it. Shown under the images when it differs. */
  revisedPrompt?: string
  images?: GeneratedImage[]
  /** Variations requested. Defaults to the number of images, or 1. */
  count?: number
  aspectRatio?: AspectRatio
  /** 0 to 100 while generating, when the provider streams progress. */
  progress?: number
  /** The provider declined the prompt. Shows calm copy instead of the raw error. */
  blocked?: boolean
  /** Actions for the finished images, passed through to `ImageGeneration`. */
  onUpscale?: ImageGenerationProps["onUpscale"]
  onVary?: ImageGenerationProps["onVary"]
  onUseAsReference?: ImageGenerationProps["onUseAsReference"]
}

/** Error text that means the provider refused the prompt, not that something broke. */
const POLICY = /content[\s_-]?policy|moderation|safety|blocked|refus|not allowed|violat/i

/**
 * An image generation tool call: the prompt in the header, the frames with the progressive reveal
 * while it runs, then the images with their actions. Open by default, since the image is the
 * point of the call.
 */
function ToolImageGen({
  name = "generate_image",
  prompt,
  revisedPrompt,
  images = [],
  count,
  aspectRatio = "1:1",
  progress,
  blocked,
  onUpscale,
  onVary,
  onUseAsReference,
  defaultOpen = true,
  ...props
}: ToolImageGenProps) {
  const state = props.state
  const running = isToolRunning(state, props.decision)
  const done = state === "output-available"
  const policy = blocked ?? (state === "output-error" && POLICY.test(String(props.errorText ?? "")))
  const total = Math.min(4, Math.max(1, count ?? (images.length || 1)))
  const plural = total > 1

  const status: GenerationStatus | null = running
    ? "generating"
    : done
      ? "done"
      : state === "output-error"
        ? policy
          ? "blocked"
          : "failed"
        : null

  // Failures use the call's own error section with Retry. A refusal gets calm copy in a row
  // instead of empty frames: inside a tool call there is no layout to hold.
  const body =
    status === "blocked" ? (
      <div data-slot="tool-image-gen-blocked" className="flex items-start gap-2.5">
        <ShieldIcon aria-hidden="true" className="text-chatcn-fg-muted mt-0.5 size-4 shrink-0" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="chatcn-text-13 text-chatcn-fg font-medium">This image wasn’t created</p>
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
            The prompt may go against the content policy. Try describing the scene and mood instead
            of a specific person or brand.
          </p>
        </div>
      </div>
    ) : status && status !== "failed" && prompt !== undefined ? (
      <>
        <ImageGeneration
          prompt={prompt}
          status={status}
          images={images}
          count={total}
          aspectRatio={aspectRatio}
          progress={progress}
          showPrompt={false}
          onUpscale={onUpscale}
          onVary={onVary}
          onUseAsReference={onUseAsReference}
        />
        {done && revisedPrompt && revisedPrompt !== prompt ? (
          <ToolCallSection label="Revised prompt">
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{revisedPrompt}</p>
          </ToolCallSection>
        ) : null}
      </>
    ) : undefined

  return (
    <ToolCall
      name={name}
      icon={<ImageIcon />}
      statusLabel={status === "blocked" ? "Blocked" : undefined}
      title={
        running
          ? plural
            ? "Generating images"
            : "Generating image"
          : done
            ? plural
              ? `Generated ${total} images`
              : "Generated image"
            : plural
              ? "Generate images"
              : "Generate image"
      }
      detail={<ToolDetail>{prompt}</ToolDetail>}
      defaultOpen={defaultOpen}
      {...props}
    >
      {body}
    </ToolCall>
  )
}

/** `"1024x1536"` to `"2:3"`, `"16:9"` stays. Unknown sizes fall back to square. */
function aspectFromInput(input: unknown): AspectRatio {
  const ratio = pickString(input, "aspect_ratio", "aspectRatio", "ratio")
  if (ratio && /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(ratio)) return ratio as AspectRatio
  const size = pickString(input, "size", "resolution")
  const match = size ? /^(\d+)\s*[x×]\s*(\d+)$/.exec(size) : null
  if (match) {
    const w = Number(match[1])
    const h = Number(match[2])
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
    const d = gcd(w, h) || 1
    return `${w / d}:${h / d}` as AspectRatio
  }
  return "1:1"
}

/**
 * Normalizes common image outputs: `{ images: [...] }`, OpenAI's `{ data: [{ url | b64_json }] }`,
 * a bare array, or a single `{ url }`. Base64 becomes a data URL.
 */
function generatedImagesFrom(output: unknown): {
  images: GeneratedImage[]
  revisedPrompt?: string
} {
  const record = asRecord(output)
  const list: unknown[] = Array.isArray(output)
    ? output
    : Array.isArray(record.images)
      ? record.images
      : Array.isArray(record.data)
        ? record.data
        : output !== undefined && output !== null
          ? [output]
          : []
  let revisedPrompt = pickString(output, "revised_prompt", "revisedPrompt")
  const images = list.flatMap((item): GeneratedImage[] => {
    if (typeof item === "string") return [{ src: item }]
    const b64 = pickString(item, "b64_json", "base64", "b64")
    const mime = pickString(item, "mime_type", "mimeType", "media_type") ?? "image/png"
    const src =
      pickString(item, "url", "src", "image_url") ??
      (b64 ? `data:${mime};base64,${b64}` : undefined)
    if (!src) return []
    revisedPrompt ??= pickString(item, "revised_prompt", "revisedPrompt")
    return [
      {
        src,
        width: pickNumber(item, "width"),
        height: pickNumber(item, "height"),
        alt: pickString(item, "alt", "description"),
      },
    ]
  })
  return { images, revisedPrompt }
}

function ToolImageGenPart(props: ToolRendererProps) {
  const { part } = props
  const { images, revisedPrompt } = generatedImagesFrom(part.output)
  return (
    <ToolImageGen
      {...toolBasePropsFromPart(props)}
      prompt={pickString(part.input, "prompt", "description", "query")}
      revisedPrompt={revisedPrompt}
      images={images}
      count={pickNumber(part.input, "n", "count", "num_images", "numberOfImages")}
      aspectRatio={aspectFromInput(part.input)}
      progress={pickNumber(part.output, "progress", "percent")}
    />
  )
}

/** Tool names this renderer handles. Spread into your renderer map. */
const toolImageGenRenderers: ToolRendererMap = {
  generate_image: ToolImageGenPart,
  image_generation: ToolImageGenPart,
  create_image: ToolImageGenPart,
  text_to_image: ToolImageGenPart,
  dall_e: ToolImageGenPart,
}

export type { ToolImageGenProps }
export {
  aspectFromInput,
  generatedImagesFrom,
  ToolImageGen,
  ToolImageGenPart,
  toolImageGenRenderers,
}
