import assert from "node:assert/strict"
import { chromium } from "playwright"
import { applyFilter } from "filter-effects-typescript"

const width = 128,
  height = 84
const cases = [
  "none",
  "grayscale()",
  "grayscale(42%)",
  "brightness(1.6)",
  "contrast(135%)",
  "invert(65%)",
  "saturate(180%)",
  "sepia(65%)",
  "opacity(35%)",
  "hue-rotate(108deg)",
  "hue-rotate(-.2turn)",
  "invert(100%) brightness(80%) contrast(130%)",
  "brightness(165%) opacity(60%) invert(35%) contrast(250%)",
  "sepia(.45) hue-rotate(.7rad) saturate(170%)",
  "blur(.5px)",
  "blur(1px)",
  "blur(1.5px)",
  "blur(2px)",
  "blur(4px)",
  "blur(9px)",
  "drop-shadow(10px -4px #248ab7)",
  "drop-shadow(10px -4px hsl(210 100 50 / 50%))",
  "drop-shadow(13px 2px 4px red)",
  "drop-shadow(9px 6px 3px rgb(18 81 74 / 70%))",
  "grayscale(65%) blur(3px) opacity(60%)",
  "drop-shadow(-4px 1px 2px red) drop-shadow(6px 5px 2px blue)",
  "opacity(50%) invert() drop-shadow(5px 5px black)",
]
const browser = await chromium.launch()
let failed = 0
try {
  const page = await browser.newPage()
  const { source, outputs } = await page.evaluate(
    ({ width, height, cases }) => {
      function make() {
        const canvas = document.createElement("canvas")
        canvas.width = width
        canvas.height = height
        return canvas.getContext("2d", { willReadFrequently: true })
      }
      const s = make()
      for (const [x, y, w, h, color] of [
        [0, 28, 10, 8, "#2277ff"],
        [26, 18, 43, 30, "#134778"],
        [49, 29, 40, 33, "#c64e18"],
        [78, 16, 18, 38, "rgba(40, 178, 78, .5)"],
        [36, 52, 8, 8, "white"],
      ]) {
        s.fillStyle = color
        s.fillRect(x, y, w, h)
      }
      const read = (ctx) => Array.from(ctx.getImageData(0, 0, width, height).data)
      return {
        source: read(s),
        outputs: cases.map((filter) => {
          const c = make()
          c.filter = filter
          if (filter !== "none" && c.filter === "none") throw Error("Chromium rejected " + filter)
          c.drawImage(s.canvas, 0, 0)
          return read(c)
        }),
      }
    },
    { width, height, cases },
  )
  const image = { width, height, data: new Uint8ClampedArray(source) }
  for (const [i, filter] of cases.entries()) {
    const actual = applyFilter(image, filter).data
    const expected = outputs[i]
    let total = 0,
      peak = 0,
      ink = 0
    // Compare visible color contributions and coverage. Fully transparent
    // texels can have different straight RGB values after readback.
    for (let p = 0; p < actual.length; p += 4) {
      const a = actual[p + 3],
        b = expected[p + 3]
      if (!a && !b) continue
      ink++
      for (let k = 0; k < 4; k++) {
        const delta = k === 3 ? Math.abs(a - b) : Math.abs(actual[p + k] * a - expected[p + k] * b) / 255
        total += delta
        peak = Math.max(peak, delta)
      }
    }
    const mean = total / (4 * ink)
    const passes = filter.match(/(?:blur|drop-shadow)\(/g)?.length ?? 0
    const ok = ink > 0 && mean <= 1 && peak <= 3 * Math.max(1, passes)
    if (!ok) failed++
    console.log(ok ? "pass" : "FAIL", filter, "mean", mean.toFixed(3), "peak", peak.toFixed(2))
  }
} finally {
  await browser.close()
}
assert.equal(failed, 0)
console.log(cases.length + " filter programs matched Chromium")
