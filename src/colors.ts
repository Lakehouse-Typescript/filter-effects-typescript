import type { FilterOperation } from "./parse.js"

type Matrix = readonly number[]
type ColorOperation = Exclude<FilterOperation, { type: "blur" | "drop-shadow" }>
// Each row transforms straight sRGB channels in [0,255], plus a constant.
// Keep each function's clamp, with no intermediate byte quantization.
function matrix({ type, amount: s }: ColorOperation): Matrix {
  const diagonal = (gain: number, bias = 0) => [gain, 0, 0, bias, 0, gain, 0, bias, 0, 0, gain, bias]
  const desaturate = (r: number, g: number, b: number, n: number) => {
    const m = 1 - n
    return [m * r + n, m * g, m * b, 0, m * r, m * g + n, m * b, 0, m * r, m * g, m * b + n, 0]
  }
  switch (type) {
    case "brightness":
      return diagonal(s)
    case "contrast":
      return diagonal(s, 127.5 * (1 - s))
    case "invert":
      return diagonal(1 - 2 * s, 255 * s)
    case "grayscale":
      return desaturate(0.2126, 0.7152, 0.0722, 1 - s)
    case "saturate":
      return desaturate(0.213, 0.715, 0.072, s)
    case "sepia":
      return [
        1 - 0.607 * s,
        0.769 * s,
        0.189 * s,
        0,
        0.349 * s,
        1 - 0.314 * s,
        0.168 * s,
        0,
        0.272 * s,
        0.534 * s,
        1 - 0.869 * s,
        0,
      ]
    case "opacity":
      return diagonal(1)
    case "hue-rotate": {
      const angle = ((s % 360) * Math.PI) / 180,
        c = Math.cos(angle),
        d = Math.sin(angle)
      return [
        0.213 + 0.787 * c - 0.213 * d,
        0.715 - 0.715 * c - 0.715 * d,
        0.072 - 0.072 * c + 0.928 * d,
        0,
        0.213 - 0.213 * c + 0.143 * d,
        0.715 + 0.285 * c + 0.14 * d,
        0.072 - 0.072 * c - 0.283 * d,
        0,
        0.213 - 0.213 * c - 0.787 * d,
        0.715 - 0.715 * c + 0.715 * d,
        0.072 + 0.928 * c + 0.072 * d,
        0,
      ]
    }
  }
}
interface ColorStage {
  type: "color"
  matrices: Matrix[]
  alpha: number
  independent: boolean
  table?: Uint8Array
}
export type Stage = ColorStage | Extract<FilterOperation, { type: "blur" | "drop-shadow" }>
export function stages(operations: readonly FilterOperation[]) {
  const result: Stage[] = []
  let group: Extract<Stage, { type: "color" }> | undefined
  for (const op of operations) {
    if (op.type === "blur" || op.type === "drop-shadow") {
      if ((op.type === "blur" && !op.sigma) || (op.type === "drop-shadow" && !op.color[3])) continue
      result.push(op)
      group = undefined
    } else {
      if (!group) {
        group = { type: "color", matrices: [], alpha: 1, independent: true }
        result.push(group)
      }
      if (op.type === "opacity") group.alpha *= op.amount
      else {
        if (op.type !== "brightness" && op.type !== "contrast" && op.type !== "invert")
          group.independent = false
        group.matrices.push(matrix(op))
      }
    }
  }
  return result
}
const clamp = (n: number) => Math.min(255, Math.max(0, n))
// These functions use the same diagonal and bias on all three channels.
// Build the table at most once per program, retaining every intermediate clamp.
function channelTable(matrices: Matrix[]) {
  const table = new Uint8Array(256)
  for (let i = 0; i < 256; i++) {
    let value = i
    for (const m of matrices) value = clamp(value * m[0] + m[3])
    table[i] = Math.round(value)
  }
  return table
}
export function applyColors(data: Uint8ClampedArray, stage: ColorStage) {
  const { matrices, alpha } = stage
  if (!matrices.length) {
    if (alpha !== 1) for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * alpha)
    return
  }
  if (stage.independent && (stage.table || data.length >= 1024)) {
    const table = (stage.table ??= channelTable(matrices))
    for (let i = 0; i < data.length; i += 4) {
      data[i] = table[data[i]]
      data[i + 1] = table[data[i + 1]]
      data[i + 2] = table[data[i + 2]]
      if (alpha !== 1) data[i + 3] = Math.round(data[i + 3] * alpha)
    }
    return
  }
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    for (const m of matrices) {
      const x = clamp(r * m[0] + g * m[1] + b * m[2] + m[3])
      const y = clamp(r * m[4] + g * m[5] + b * m[6] + m[7])
      b = clamp(r * m[8] + g * m[9] + b * m[10] + m[11])
      r = x
      g = y
    }
    data[i] = Math.round(r)
    data[i + 1] = Math.round(g)
    data[i + 2] = Math.round(b)
    data[i + 3] = Math.round(data[i + 3] * alpha)
  }
}
