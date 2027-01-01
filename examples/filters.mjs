// Run `npm run demo` from the repository root.

import { mkdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { encode } from "fast-png"
import { parseFilter } from "filter-effects-typescript"

const tile = 252,
  height = 266
const recipes = ["", "sepia(85%)", "hue-rotate(145deg)", "grayscale(1)"]
const width = tile * recipes.length
const source = { width: tile, height, data: new Uint8ClampedArray(4 * tile * height) }
const paper = [249, 247, 239]
const data = new Uint8ClampedArray(width * height * 4)

// A small coastal scene in local coordinates, sampled four times along
// each axis so the circular outline also exercises partially covered pixels.
function coast(x, y) {
  if (x * x + y * y > 100 * 100) return
  const ink = 0x15394a,
    cream = 0xfff3d1,
    red = 0xd55236
  const r = Math.abs(x - 26)
  let color = 0x75c2c0
  if ((x + 40) ** 2 + (y + 34) ** 2 <= 31 ** 2) color = 0xffc34b
  for (const [cx, cy, span] of [
    [-8, -66, 6],
    [8, -77, 5],
    [-45, 2, 5],
  ]) {
    const dx = Math.abs(x - cx)
    if (dx < span && Math.abs(y - cy + dx * 0.47) < 1.15) color = ink
  }
  if (y > 12 - 7 * Math.sin(x * 0.045) - 4 * Math.cos(x * 0.022)) color = 0x458c83
  if (y > 20) color = 0x277d94
  if (y > 23 && y < 67 && y % 10 < 2 && Math.abs(x + 43 + 7 * Math.cos(0.8 * y)) < 20) color = 0xffcd75
  if (y >= -46 && y < 26 && r < 12 + (y + 46) * 0.11) {
    color = (y >= -32 && y < -18) || (y >= -5 && y < 9) ? red : cream
    if (r < 3 && ((y >= -14 && y < -8) || y > 13)) color = ink
  }
  if (y >= -62 && y < -46 && r < 10) color = r < 6 ? 0xffcf65 : ink
  if (y >= -73 && y < -60 && r < 1.2 * (y + 73)) color = red
  if ((r < 1.5 && y >= -78 && y < -70) || (r < 17 && y >= -49 && y < -44) || (r < 15 && y >= -62 && y < -58))
    color = ink
  if (y > 15 + 0.007 * (x - 39) ** 2 + 4 * Math.sin(x * 0.14)) color = ink
  if (y > 39 + 7 * Math.sin(x * 0.046)) color = 0x2fa2a1
  if (y > 57 + 8 * Math.sin((x - 14) * 0.048)) color = 0x146879
  if (y > 71 + 8 * Math.sin((x + 18) * 0.04)) color = ink
  return color
}
for (let y = 0; y < height; y++)
  for (let x = 0; x < tile; x++) {
    let red = 0,
      green = 0,
      blue = 0,
      count = 0
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const color = coast(x + (i + 0.5) / 4 - 126, y + (j + 0.5) / 4 - 129)
        if (color === undefined) continue
        red += color >> 16
        green += (color >> 8) & 255
        blue += color & 255
        count++
      }
    if (count)
      source.data.set([red / count, green / count, blue / count, (255 * count) / 16], 4 * (y * tile + x))
  }
for (const [index, recipe] of recipes.entries()) {
  const filter = parseFilter(recipe + " drop-shadow(0 6px 5px #0a253b40)")
  const image = filter.apply(source)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < tile; x++) {
      const p = 4 * (y * tile + x),
        q = 4 * (y * width + index * tile + x)
      const alpha = image.data[p + 3] / 255
      for (let i = 0; i < 3; i++) data[q + i] = alpha * image.data[p + i] + (1 - alpha) * paper[i]
      data[q + 3] = 255
    }
}
const file = resolve(process.argv[2] ?? "build/filters.png")
await mkdir(dirname(file), { recursive: true })
await writeFile(file, encode({ width, height, data }))
console.log("Wrote", file)
