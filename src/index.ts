import {
  parseOperations,
  outsetsOf,
  type FilterContext,
  type FilterOperation,
  type Outsets,
} from "./parse.js"
import { stages, applyColors, type Stage } from "./colors.js"
import { blur, shadow } from "./blur.js"
export type { FilterContext, FilterOperation, ColorFunction, RGBA, Outsets } from "./parse.js"

export interface PixelSource {
  readonly width: number
  readonly height: number
  readonly data: Uint8Array | Uint8ClampedArray
}
export interface PixelImage extends PixelSource {
  readonly data: Uint8ClampedArray
}

function validate(input: PixelSource, scale: number) {
  const { width, height, data } = input
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 0 ||
    height < 0 ||
    width * height > 32 * 1024 * 1024
  )
    throw new RangeError("Expected nonnegative image dimensions up to 32 Mi pixels")
  if (
    !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
    data.length !== 4 * width * height
  )
    throw new RangeError("Expected four channels per RGBA pixel")
  if (!(scale > 0 && Number.isFinite(scale))) throw new RangeError("Expected a positive pixel scale")
}

// A later shadow or blur can bring intermediate pixels back into the image.
// Keep only the overlap of the preceding support and the remaining filters'
// reverse support. A drop shadow blurs its mask before shifting it.
function workspace(stages: readonly Stage[], scale: number) {
  const steps = stages.flatMap((op) =>
    op.type === "color"
      ? []
      : [
          {
            radius: Math.ceil(3 * op.sigma * scale),
            x: op.type === "drop-shadow" ? op.x * scale : 0,
            y: op.type === "drop-shadow" ? op.y * scale : 0,
          },
        ],
  )
  function extent(axis: "x" | "y", direction: number) {
    let before = 0,
      after = 0,
      extra = 0
    // Each bilinear shift can touch the next whole texel. Round the support
    // of each stage before adding it to the preceding or remaining reach.
    for (const step of steps) after += Math.max(0, step.radius - Math.floor(direction * step[axis]))
    for (const step of steps) {
      const delta = direction * step[axis]
      const reverse = -Math.floor(delta)
      after -= Math.max(0, step.radius + reverse)
      extra = Math.max(extra, Math.min(before + step.radius, after + Math.max(0, reverse)))
      before += Math.max(0, step.radius + Math.ceil(delta))
    }
    return Math.ceil(extra)
  }
  return { left: extent("x", -1), right: extent("x", 1), top: extent("y", -1), bottom: extent("y", 1) }
}

/** A reusable, immutable chain of filters in CSS declaration order. */
export class FilterProgram {
  readonly operations: readonly FilterOperation[]
  readonly outsets: Outsets
  readonly #stages: ReturnType<typeof stages>
  constructor(source: string, context: FilterContext = {}) {
    this.operations = parseOperations(source, context)
    this.outsets = outsetsOf(this.operations)
    this.#stages = stages(this.operations)
    Object.freeze(this)
  }
  /** Whole-pixel transparent margins at the same scale used for rendering. */
  pixelOutsets(scale = 1): Outsets {
    if (!(scale > 0 && Number.isFinite(scale))) throw new RangeError("Expected a positive pixel scale")
    return scale === 1 ? this.outsets : outsetsOf(this.operations, scale)
  }
  /** Return an independent straight-alpha image, keeping the original dimensions. */
  apply(source: PixelSource, scale = 1): PixelImage {
    validate(source, scale)
    const image = { width: source.width, height: source.height, data: new Uint8ClampedArray(source.data) }
    this.#run(image, scale)
    return image
  }
  /** Process a writable, exclusively owned image. */
  applyInPlace<Image extends PixelImage>(image: Image, scale = 1): Image {
    validate(image, scale)
    if (!(image.data instanceof Uint8ClampedArray)) throw new TypeError("Expected a clamped pixel array")
    this.#run(image, scale)
    return image
  }
  #run({ width, height, data }: PixelImage, scale: number) {
    if (!data.length) return
    if (this.#stages.length === 1 && this.#stages[0].type !== "drop-shadow")
      return this.#process(data, width, height, scale)
    const { left, right, top, bottom } = workspace(this.#stages, scale)
    const w = width + left + right,
      h = height + top + bottom
    if (w === width && h === height) return this.#process(data, width, height, scale)
    if (!(w * h <= 32 * 1024 * 1024)) throw new RangeError("Filter workspace exceeds 32 Mi pixels")
    const layer = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < height; y++)
      layer.set(data.subarray(y * width * 4, (y + 1) * width * 4), ((y + top) * w + left) * 4)
    this.#process(layer, w, h, scale)
    for (let y = 0; y < height; y++) {
      const start = ((y + top) * w + left) * 4
      data.set(layer.subarray(start, start + width * 4), y * width * 4)
    }
  }
  #process(data: Uint8ClampedArray, width: number, height: number, scale: number) {
    for (const stage of this.#stages) {
      switch (stage.type) {
        case "color":
          applyColors(data, stage)
          break
        case "blur":
          blur(data, width, height, stage.sigma * scale)
          break
        case "drop-shadow":
          shadow(data, width, height, stage.sigma * scale, stage.x * scale, stage.y * scale, stage.color)
          break
      }
    }
  }
}
export function parseFilter(source: string, context?: FilterContext) {
  return new FilterProgram(source, context)
}
export function applyFilter(image: PixelSource, filter: string | FilterProgram, scale = 1) {
  return (typeof filter === "string" ? parseFilter(filter) : filter).apply(image, scale)
}
