import colors from "color-name"

export type RGBA = readonly [number, number, number, number]
export type ColorFunction =
  "brightness" | "contrast" | "grayscale" | "hue-rotate" | "invert" | "opacity" | "saturate" | "sepia"
export type FilterOperation =
  | { readonly type: ColorFunction; readonly amount: number }
  | { readonly type: "blur"; readonly sigma: number }
  | {
      readonly type: "drop-shadow"
      readonly x: number
      readonly y: number
      readonly sigma: number
      readonly color: RGBA
    }

export interface FilterContext {
  /** Resolve a CSS length to pixels in the target's coordinate system. */
  length?: (value: string) => number
  currentColor?: string
}
export interface Outsets {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
const numeric = /^([+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?)([a-z]+|%)?$/
const absolute: Record<string, number> = {
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
}
const clamp = (v: number, max = 1) => Math.min(max, Math.max(0, v))
function fail(value: string): never {
  throw new SyntaxError("Invalid CSS filter value: " + value)
}
function number(input: string, percent = true) {
  const match = numeric.exec(input)
  if (!match || (match[2] && (!percent || match[2] !== "%"))) return fail(input)
  const n = Number(match[1])
  if (!Number.isFinite(n)) return fail(input)
  return match[2] ? n / 100 : n
}
function angle(input: string, unitless = false) {
  const match = numeric.exec(input)
  if (!match) return fail(input)
  const n = Number(match[1])
  if (!Number.isFinite(n)) return fail(input)
  switch (match[2]) {
    case "turn":
      return n * 360
    case "deg":
      return n
    case "grad":
      return n * 0.9
    case "rad":
      return (n * 180) / Math.PI
    case undefined:
      if (unitless || !n) return n
  }
  return fail(input)
}
function length(token: string, context: FilterContext) {
  const match = numeric.exec(token)
  if (match && !match[2]) return Number(match[1]) === 0 ? 0 : NaN
  if (token.includes("%")) return NaN
  if (match && Object.hasOwn(absolute, match[2])) return Number(match[1]) * absolute[match[2]]
  return context.length?.(token) ?? NaN
}
function color(value: string): RGBA {
  if (value === "transparent") return [0, 0, 0, 0]
  if (Object.hasOwn(colors, value)) return [...colors[value as keyof typeof colors], 255]
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(value)) {
    const hex = value.length <= 5 ? value.slice(1).replace(/./g, "$&$&") : value.slice(1)
    const n = parseInt(hex.slice(0, 6), 16)
    return [n >> 16, (n >> 8) & 255, n & 255, hex.length === 8 ? parseInt(hex.slice(6), 16) : 255]
  }
  const m = /^(rgb|hsl)a?\((.*)\)$/s.exec(value)
  if (!m) return fail(value)
  const legacy = m[2].includes(",")
  const args = m[2].trim().split(legacy ? /\s*,\s*/ : /\s*\/\s*/)
  const parts = legacy ? args.slice(0, 3) : args[0].split(/\s+/)
  if (parts.length !== 3 || args.length > (legacy ? 4 : 2)) return fail(value)
  const alpha = 255 * clamp(number(args[legacy ? 3 : 1] ?? "1"))
  if (m[1] === "rgb") {
    if (legacy && parts.some((s) => s.endsWith("%") !== parts[0].endsWith("%"))) return fail(value)
    const channel = (s: string) => clamp(number(s) * (s.endsWith("%") ? 255 : 1), 255)
    return [channel(parts[0]), channel(parts[1]), channel(parts[2]), alpha]
  }
  function percentage(s: string) {
    if (s.endsWith("%")) return clamp(number(s))
    if (legacy) return fail(value)
    return clamp(number(s) / 100)
  }
  const h = angle(parts[0], true),
    s = percentage(parts[1]),
    l = percentage(parts[2])
  const rgb = (n: number) => {
    const k = (((n + h / 30) % 12) + 12) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [rgb(0), rgb(8), rgb(4), alpha]
}
function argumentsOf(value: string) {
  const parts: string[] = []
  let start = 0,
    depth = 0
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth++
    if (value[i] === ")") depth--
    if (!depth && /\s/.test(value[i])) {
      if (start < i) parts.push(value.slice(start, i))
      start = i + 1
    }
  }
  if (start < value.length) parts.push(value.slice(start))
  return parts
}
function shadow(value: string, context: FilterContext): FilterOperation {
  const tokens = argumentsOf(value)
  let shade: string | undefined
  const lengths: number[] = []
  for (const [i, token] of tokens.entries()) {
    const n = length(token, context)
    if (Number.isFinite(n)) lengths.push(n)
    else if (!shade && (i === 0 || i === tokens.length - 1)) shade = token
    else return fail(value)
  }
  const [x, y, sigma = 0] = lengths
  if (lengths.length < 2 || lengths.length > 3 || sigma < 0) return fail(value)
  const ink =
    !shade || shade === "currentcolor" ? (context.currentColor ?? "black").trim().toLowerCase() : shade
  return { type: "drop-shadow", x, y, sigma, color: Object.freeze(color(ink)) }
}
function operation(type: string, arg: string, context: FilterContext): FilterOperation {
  switch (type) {
    case "blur": {
      const sigma = length(arg || "0", context)
      if (!(sigma >= 0 && Number.isFinite(sigma))) return fail(arg)
      return { type, sigma }
    }
    case "drop-shadow":
      return shadow(arg, context)
    case "hue-rotate":
      return { type, amount: angle(arg || "0") }
    case "brightness":
    case "contrast":
    case "saturate":
    case "grayscale":
    case "sepia":
    case "opacity":
    case "invert": {
      const amount = number(arg || "1")
      if (amount < 0) return fail(arg)
      return {
        type,
        amount: type === "saturate" || type === "brightness" || type === "contrast" ? amount : clamp(amount),
      }
    }
    default:
      return fail(type)
  }
}
export function parseOperations(input: string, context: FilterContext): readonly FilterOperation[] {
  const value = input
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim()
    .toLowerCase()
  if (value === "none") return Object.freeze([])
  if (!value) return fail(input)
  const result: FilterOperation[] = []
  const head = /\s*([a-z-]+)\(/y
  while (head.lastIndex < value.length) {
    const m = head.exec(value)
    if (!m || result.length >= 256) return fail(input)
    const start = head.lastIndex
    let i = start,
      depth = 1
    while (depth && i < value.length) {
      const ch = value[i++]
      if (ch === "(") depth++
      if (ch === ")") depth--
    }
    if (depth) return fail(input)
    result.push(Object.freeze(operation(m[1], value.slice(start, i - 1).trim(), context)))
    head.lastIndex = i
  }
  return Object.freeze(result)
}

/** Each bilinear shadow may reach a whole pixel past its integer offset. */
export function outsetsOf(operations: readonly FilterOperation[], scale = 1): Outsets {
  let left = 0,
    top = 0,
    right = 0,
    bottom = 0
  for (const op of operations) {
    if (op.type !== "blur" && op.type !== "drop-shadow") continue
    if (op.type === "drop-shadow" && !op.color[3]) continue
    const extent = Math.ceil(3 * op.sigma * scale)
    const x = op.type === "drop-shadow" ? op.x * scale : 0,
      y = op.type === "drop-shadow" ? op.y * scale : 0
    left += Math.max(0, extent - Math.floor(x))
    right += Math.max(0, extent + Math.ceil(x))
    top += Math.max(0, extent - Math.floor(y))
    bottom += Math.max(0, extent + Math.ceil(y))
  }
  if (![left, right, top, bottom].every(Number.isFinite)) throw new RangeError("Filter extent is too large")
  return Object.freeze({ left, right, top, bottom })
}
