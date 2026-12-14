"use client"

import * as React from "react"
import { Image, ImageLightbox, type ImageSource } from "@/components/ui/chatcn/image"
import { cn } from "@/lib/utils"

interface ImageGridProps extends Omit<React.ComponentProps<"div">, "children"> {
  images: ImageSource[]
  /** Tiles to show before the last one turns into "+N". Default 4. */
  max?: number
  /** Show a download action in the lightbox. On by default. */
  download?: boolean
}

/**
 * Layouts by count. One image keeps its own shape; two sit side by side; three lead with a tall
 * tile; four make a square; more show the first `max` with a "+N" count on the last tile.
 */
const LAYOUT: Record<number, { grid: string; tiles: string[] }> = {
  2: { grid: "grid-cols-2 aspect-[2/1]", tiles: ["", ""] },
  3: { grid: "grid-cols-2 grid-rows-2 aspect-[3/2]", tiles: ["row-span-2", "", ""] },
  4: { grid: "grid-cols-2 grid-rows-2 aspect-square sm:aspect-[4/3]", tiles: ["", "", "", ""] },
}

function ImageGrid({ images, max = 4, download = true, className, ...props }: ImageGridProps) {
  const [open, setOpen] = React.useState(false)
  const [index, setIndex] = React.useState(0)
  const show = (i: number) => {
    setIndex(i)
    setOpen(true)
  }

  const visibleCount = Math.min(images.length, Math.max(1, Math.min(max, 4)))
  const visible = images.slice(0, visibleCount)
  const extra = images.length - visibleCount
  const first = images[0]

  if (!first) return null

  const lightbox = (
    <ImageLightbox
      images={images}
      index={index}
      onIndexChange={setIndex}
      open={open}
      onOpenChange={setOpen}
      download={download}
    />
  )

  if (images.length === 1) {
    return (
      <div data-slot="image-grid" data-count={1} className={cn("max-w-md", className)} {...props}>
        <Image {...first} lightbox={false} onOpen={() => show(0)} />
        {lightbox}
      </div>
    )
  }

  const layout = LAYOUT[visibleCount] ?? LAYOUT[4]
  return (
    <div
      data-slot="image-grid"
      data-count={images.length}
      className={cn(
        "rounded-chatcn-lg grid w-full max-w-md gap-1 overflow-hidden",
        layout?.grid,
        className,
      )}
      {...props}
    >
      {visible.map((image, i) => {
        const overflow = extra > 0 && i === visibleCount - 1
        return (
          <div key={image.src} className={cn("relative min-h-0 min-w-0", layout?.tiles[i])}>
            <Image
              src={image.src}
              alt={image.alt}
              placeholder={image.placeholder}
              fit="cover"
              lightbox={false}
              onOpen={overflow ? undefined : () => show(i)}
              // Tiles share the grid's outer radius; inner corners stay square.
              className="size-full rounded-none"
            />
            {overflow ? (
              <button
                type="button"
                onClick={() => show(i)}
                aria-label={`Show ${extra} more ${extra === 1 ? "image" : "images"}`}
                className={cn(
                  "chatcn-focus bg-chatcn-bg/70 absolute inset-0 grid place-items-center",
                  "chatcn-text-24 text-chatcn-fg font-medium tracking-tight tabular-nums",
                  "ease-chatcn-standard transition-[background-color] duration-150",
                  "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-chatcn-bg/60",
                )}
              >
                +{extra}
              </button>
            ) : null}
          </div>
        )
      })}
      {lightbox}
    </div>
  )
}

export type { ImageGridProps }
export { ImageGrid }
