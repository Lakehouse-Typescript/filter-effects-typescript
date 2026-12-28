import type { RGBA } from "./parse.js"

// Three box convolutions with transparent boundaries approximate a Gaussian.
// Keep the first two passes' full tails. Cropping each intermediate pass
// darkens edge pixels when the source touches the image boundary.
function kernel(w: number, h: number, sigma: number) {
  const d = Math.floor((sigma * 3 * Math.sqrt(2 * Math.PI)) / 4 + 0.5)
  if (d < 2) return (_plane: Float32Array) => {}
  // A d-wide box has peak weight 1/d in either direction. Once even an
  // opaque input rounds to zero, very large radii need no scratch storage.
  if (255 * Math.min(1, w / d) * Math.min(1, h / d) < 0.5)
    return (plane: Float32Array) => {
      plane.fill(0)
    }
  const last = d % 2 ? d : d + 1
  const center = d - 1 + Math.floor(d / 2)
  const norm = 1 / (d * d * last)
  const first = new Float32Array(Math.max(w, h) + d - 1)
  const second = new Float32Array(first.length + d - 1)
  function pass(plane: Float32Array, rows: number, size: number, step: number, stride: number) {
    for (let row = 0; row < rows; row++) {
      const start = row * step
      let sum = 0
      const count = size + d - 1
      for (let i = 0; i < count; i++) {
        if (i < size) sum += plane[start + i * stride]
        if (i >= d) sum -= plane[start + (i - d) * stride]
        first[i] = sum
      }
      sum = 0
      for (let i = 0; i < count + d - 1; i++) {
        if (i < count) sum += first[i]
        if (i >= d) sum -= first[i - d]
        second[i] = sum
      }
      sum = 0
      for (let i = center - last + 1; i < center; i++) sum += second[i]
      for (let i = 0; i < size; i++) {
        sum += second[i + center]
        plane[start + i * stride] = Math.max(0, sum * norm)
        sum -= second[i + center - last + 1]
      }
    }
  }
  return (plane: Float32Array) => {
    pass(plane, h, w, w, 1)
    pass(plane, w, h, 1, w)
  }
}
function alphaPlane(data: Uint8ClampedArray) {
  const alpha = new Float32Array(data.length / 4)
  for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3]
  return alpha
}
export function blur(data: Uint8ClampedArray, width: number, height: number, sigma: number) {
  if (!sigma) return
  const run = kernel(width, height, sigma)
  const alpha = alphaPlane(data),
    channel = new Float32Array(alpha.length)
  run(alpha)
  // Premultiply by the source coverage before filtering. Dividing by the
  // filtered alpha recovers straight RGB without halos from transparent colors.
  for (let c = 0; c < 3; c++) {
    for (let p = 0; p < alpha.length; p++) channel[p] = data[p * 4 + c] * data[p * 4 + 3]
    run(channel)
    for (let p = 0; p < alpha.length; p++) data[p * 4 + c] = alpha[p] >= 0.5 ? channel[p] / alpha[p] : 0
  }
  for (let p = 0; p < alpha.length; p++) data[p * 4 + 3] = alpha[p]
}
export function shadow(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  sigma: number,
  dx: number,
  dy: number,
  color: RGBA,
) {
  const alpha = alphaPlane(data)
  if (sigma) kernel(w, h, sigma)(alpha)
  const x0 = Math.floor(-dx),
    y0 = Math.floor(-dy),
    fx = -dx - x0,
    fy = -dy - y0
  const read = (x: number, y: number) => (x < 0 || x >= w || y < 0 || y >= h ? 0 : alpha[y * w + x])
  for (let y = 0; y < h; y++) {
    const sy = y + y0
    if (sy < -1 || sy >= h) continue
    for (let x = 0, i = 4 * y * w; x < w; x++, i += 4) {
      const a = data[i + 3]
      if (a === 255) continue
      const sx = x + x0
      let mask = read(sx, sy)
      if (fx || fy)
        mask =
          (mask * (1 - fx) + read(sx + 1, sy) * fx) * (1 - fy) +
          (read(sx, sy + 1) * (1 - fx) + read(sx + 1, sy + 1) * fx) * fy
      const under = ((mask * color[3]) / 255) * (1 - a / 255)
      if (!under) continue
      const out = a + under
      for (let k = 0; k < 3; k++) data[i + k] = (data[i + k] * a + color[k] * under) / out
      data[i + 3] = out
    }
  }
}
