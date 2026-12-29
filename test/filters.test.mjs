import test from "node:test"
import assert from "node:assert/strict"
import { applyFilter, parseFilter, FilterProgram } from "filter-effects-typescript"

const pixel = (source, x = 0, y = 0) =>
  Array.from(source.data.subarray(4 * (y * source.width + x), 4 * (y * source.width + x + 1)))
const spot = (r = 255, g = 0, b = 0, a = 255) => ({
  width: 1,
  height: 1,
  data: new Uint8ClampedArray([r, g, b, a]),
})
const solid = (color, filter) => pixel(applyFilter(spot(...color), filter))
function square(width, height, x, y, side = 1) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let j = y; j < y + side; j++)
    for (let i = x; i < x + side; i++) data.set([255, 0, 0, 255], 4 * (j * width + i))
  return { width, height, data }
}

test("the parser handles all ten CSS filter functions and their defaults", () => {
  const chain = parseFilter(
    "blur() brightness() contrast() drop-shadow(1px -2px) grayscale() hue-rotate() invert() opacity() saturate() sepia()",
  )
  assert.equal(chain.operations.length, 10)
  assert.deepEqual(chain.operations[0], { type: "blur", sigma: 0 })
  assert.deepEqual(chain.operations[3], { type: "drop-shadow", x: 1, y: -2, sigma: 0, color: [0, 0, 0, 255] })
  assert.deepEqual(chain.operations[5], { type: "hue-rotate", amount: 0 })
  assert.deepEqual(chain.outsets, { left: 0, right: 1, top: 2, bottom: 0 })
  for (const n of [1, 2, 4, 6, 7, 8, 9]) assert.equal(chain.operations[n].amount, 1)
  assert.ok(Object.isFrozen(chain.operations))
  assert.ok(Object.isFrozen(chain.operations[3].color))
  assert.equal(parseFilter(" none ").operations.length, 0)
  assert.ok(Object.isFrozen(parseFilter("none").operations))
})

test("percentages, hue units, functional colors and contextual lengths", () => {
  const program = parseFilter(
    " GRAYSCALE(250%) /* rounded */ HuE-Rotate(.25turn) drop-shadow(hsl(210 100% 50% / .25) 1em 2pt 3px)",
    { length: (token) => (token === "1em" ? 20 : NaN) },
  )
  const [gray, hue, shadow] = program.operations
  assert.equal(gray.amount, 1)
  assert.equal(hue.amount, 90)
  assert.equal(shadow.x, 20)
  assert.ok(Math.abs(shadow.y - 8 / 3) < 1e-10)
  assert.deepEqual(shadow.color, [0, 127.5, 255, 63.75])
  assert.equal(parseFilter("hue-rotate(100grad)").operations[0].amount, 90)
  assert.equal(parseFilter("hue-rotate(3.141592653589793rad)").operations[0].amount, 180)
  assert.deepEqual(
    parseFilter("drop-shadow(2px 0 currentColor)", { currentColor: "rebeccapurple" }).operations[0].color,
    [102, 51, 153, 255],
  )
  assert.deepEqual(parseFilter("drop-shadow(2px 0 #1234)").operations[0].color, [17, 34, 51, 68])
  assert.deepEqual(
    parseFilter("drop-shadow(0px 0px rgba(100%, 0%, 0%, 50%))").operations[0].color,
    [255, 0, 0, 127.5],
  )
})

test("invalid syntax rejects a whole chain before processing pixels", () => {
  for (const value of [
    "",
    "none blur(1px)",
    "brightness(2) unknown(3)",
    "blur(-1px)",
    "blur(3)",
    "blur(1%)",
    "opacity(-.1)",
    "grayscale(1 2)",
    "hue-rotate(90)",
    "blur(1px",
    "drop-shadow(2px)",
    "drop-shadow(0 0 -1px)",
    "drop-shadow(5px 3px 3px 1px blue)",
    "drop-shadow(0 red 1px)",
    "drop-shadow(red 0 0 blue)",
    "url(#unknown)",
    "brightness(1e309)",
  ])
    assert.throws(() => parseFilter(value), SyntaxError, value)
})

test("applying a program preserves the source and in-place processing keeps the same storage", () => {
  const input = spot(40, 90, 250, 177),
    program = new FilterProgram("invert(100%)")
  const copy = program.apply(input)
  assert.deepEqual(pixel(input), [40, 90, 250, 177])
  assert.deepEqual(pixel(copy), [215, 165, 5, 177])
  assert.notEqual(copy.data, input.data)
  const data = copy.data
  assert.equal(program.applyInPlace(copy), copy)
  assert.equal(copy.data, data)
  assert.deepEqual(copy.data, input.data)
  assert.notEqual(applyFilter(input, "none").data, input.data)
})

test("color chains clamp intermediate results, preserve precision and change alpha independently", () => {
  assert.deepEqual(solid([255, 0, 0], "grayscale(1)"), [54, 54, 54, 255])
  assert.deepEqual(solid([255, 0, 0], "saturate(0)"), [54, 54, 54, 255])
  assert.deepEqual(solid([255, 0, 0], "sepia(1)"), [100, 89, 69, 255])
  assert.deepEqual(solid([255, 0, 0], "hue-rotate(180deg)"), [0, 109, 109, 255])
  assert.deepEqual(solid([10, 110, 230, 200], "brightness(200%) invert(100%) opacity(.5)"), [235, 35, 0, 100])
  assert.deepEqual(
    solid([10, 110, 230, 200], "invert(100%) brightness(200%) opacity(150%)"),
    [255, 255, 50, 200],
  )
  assert.deepEqual(solid([60, 120, 180, 100], "contrast(0)"), [128, 128, 128, 100])
  assert.deepEqual(solid([2, 4, 200, 10], "brightness(.1) brightness(10)"), [2, 4, 200, 10])
})

test("Gaussian approximation uses transparent borders and premultiplied color", () => {
  const source = square(11, 11, 5, 5)
  for (let i = 0; i < source.data.length; i += 4) if (!source.data[i + 3]) source.data[i + 2] = 255
  const image = applyFilter(source, "blur(1px)")
  assert.deepEqual(pixel(image, 5, 5), [255, 0, 0, 28])
  assert.deepEqual(pixel(image, 4, 5), [255, 0, 0, 21])
  assert.deepEqual(pixel(image, 6, 5), [255, 0, 0, 21])
  assert.deepEqual(pixel(image, 1, 5), [0, 0, 0, 0])
  const edge = applyFilter(spot(), "blur(1px)")
  assert.equal(edge.data[3], 28)
  assert.ok(applyFilter(source, "blur(4px)").data[4 * (5 * 11 + 5) + 3] < 28)
  assert.equal(applyFilter(spot(), "blur(50000px)").data[3], 0)
})

test("drop shadows use the alpha mask, support subpixel offsets and paint behind the source", () => {
  const source = square(8, 6, 2, 1, 2)
  const image = applyFilter(source, "drop-shadow(2.5px 1px #00f)")
  assert.deepEqual(pixel(image, 2, 1), [255, 0, 0, 255])
  assert.deepEqual(pixel(image, 4, 2), [0, 0, 255, 128])
  assert.deepEqual(pixel(image, 5, 2), [0, 0, 255, 255])
  assert.deepEqual(pixel(image, 6, 2), [0, 0, 255, 128])
  assert.deepEqual(pixel(image, 7, 2), [0, 0, 0, 0])
  const under = applyFilter(spot(255, 0, 0, 128), "drop-shadow(0 0 blue)")
  assert.deepEqual(pixel(under), [170, 0, 85, 192])
})

test("a later effect processes earlier drop shadows and CSS pixel scale is explicit", () => {
  const source = square(24, 16, 6, 3, 2)
  const filter = parseFilter("drop-shadow(-2px 1px red) drop-shadow(4px 0 blue) invert()")
  assert.deepEqual(filter.outsets, { left: 2, right: 4, top: 0, bottom: 1 })
  const image = filter.apply(source, 2)
  assert.deepEqual(pixel(image, 2, 5), [0, 255, 255, 255])
  assert.deepEqual(pixel(image, 10, 5), [255, 255, 0, 255])
  assert.deepEqual(pixel(image, 14, 3), [255, 255, 0, 255])
  assert.deepEqual(parseFilter("blur(3px) drop-shadow(6px -10px 2px red)").outsets, {
    left: 9,
    right: 21,
    top: 25,
    bottom: 9,
  })
})
test("image dimensions and scale are validated before allocation or mutation", () => {
  const filter = parseFilter("blur(4px)")
  const input = spot()
  for (const scale of [-1, 0, NaN, Infinity]) assert.throws(() => filter.apply(input, scale), RangeError)
  for (const size of [-1, 1.5, Infinity, 100000000])
    assert.throws(() => filter.apply({ ...input, width: size }), RangeError)
  assert.throws(() => filter.apply({ ...input, data: new Uint8Array(3) }), RangeError)
  assert.throws(() => filter.applyInPlace({ ...input, data: new Uint8Array(4) }), TypeError)
  assert.equal(filter.apply({ width: 0, height: 2, data: new Uint8Array() }).data.length, 0)
  assert.deepEqual(pixel(input), [255, 0, 0, 255])
})

test("shadow masks and chained effects retain intermediate pixels beyond the viewport", () => {
  const edge = square(12, 8, 0, 3)
  const image = applyFilter(edge, "drop-shadow(5px 0 1px blue)")
  assert.deepEqual(pixel(image, 4, 3), [0, 0, 255, 21])
  assert.deepEqual(pixel(image, 6, 3), [0, 0, 255, 21])
  const returned = applyFilter(edge, "drop-shadow(-8px 0 red) drop-shadow(11px 0 blue)")
  assert.deepEqual(pixel(returned, 3, 3), [0, 0, 255, 255])
  const chain = "blur(1px) drop-shadow(4px -1px 2px red) blur(2px)"
  const padded = applyFilter(square(40, 36, 14, 17), chain)
  const cropped = applyFilter(edge, chain)
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 12; x++) assert.deepEqual(pixel(cropped, x, y), pixel(padded, x + 14, y + 14))
  assert.throws(() => applyFilter(edge, "drop-shadow(-100000000px 0) drop-shadow(100000000px 0)"), RangeError)
})

test("modern HSL shadow channels use the same 0 to 100 scale with or without percentages", () => {
  const ink = (color) => parseFilter("drop-shadow(4px 0 " + color + ")").operations[0].color
  const blue = [0, 127.5, 255, 127.5]
  assert.deepEqual(ink("hsl(210 100 50 / 50%)"), blue)
  assert.deepEqual(ink("hsla(210deg 100% 50 / .5)"), blue)
  assert.deepEqual(ink("hsla(210, 100%, 50%, .5)"), blue)
  assert.deepEqual(ink("hsl(0 0 0.5)"), ink("hsl(0 0% 0.5%)"))
  assert.deepEqual(ink("rgb(0 50% 255 / .5)"), blue)
  for (const invalid of [
    "hsl(210, 100, 50)",
    "hsl(210, 100%, 50% / .5)",
    "rgb(0, 50%, 255)",
    "rgba(0 100 255 .5)",
    "rgb(0 / 0 0)",
    "hsl(120 50% 40% / 50% / 20%)",
  ])
    assert.throws(() => ink(invalid), SyntaxError, invalid)
})

test("successive subpixel masks have room to return from each side of a crop", () => {
  for (const [x, y] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const part = (sign, color) =>
      ("drop-shadow(" + sign * x * 0.1 + "px " + sign * y * 0.1 + "px " + color + ") ").repeat(3)
    const chain = parseFilter(part(1, "red") + part(-1, "blue"))
    const inner = square(3, 3, 1 + x, 1 + y)
    const outer = square(19, 19, 9 + x, 9 + y)
    for (const source of [inner, outer])
      for (let i = 3; i < source.data.length; i += 4) if (source.data[i]) source.data[i] = 5
    const cropped = chain.apply(inner, 2)
    const padded = chain.apply(outer, 2)
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++)
        assert.deepEqual(pixel(cropped, col, row), pixel(padded, col + 8, row + 8))
  }
})

test("scaled outsets cover every texel touched by fractional shadow chains", () => {
  const program = parseFilter("drop-shadow(.5px 0 red) ".repeat(4))
  assert.equal(program.outsets.right, 4)
  assert.equal(program.pixelOutsets(), program.outsets)
  for (const [scale, right] of [
    [0.5, 4],
    [1, 4],
    [2, 4],
    [3, 8],
  ]) {
    const outsets = program.pixelOutsets(scale)
    assert.ok(Object.isFrozen(outsets))
    assert.deepEqual(outsets, { left: 0, top: 0, bottom: 0, right })
    const output = program.apply(square(12, 1, 0, 0), scale)
    assert(pixel(output, right)[3] > 0)
    assert.equal(pixel(output, right + 1)[3], 0)
  }
  assert.deepEqual(parseFilter("drop-shadow(-.3px .7px)").pixelOutsets(2), {
    left: 1,
    right: 0,
    top: 0,
    bottom: 2,
  })
  assert.equal(parseFilter("drop-shadow(400px 0 transparent)").outsets.right, 0)
  for (const scale of [-1, 0, NaN, Infinity]) assert.throws(() => program.pixelOutsets(scale), RangeError)
})

test("reused per-channel filters retain intermediate clamps and round once", () => {
  const source = { width: 256, height: 2, data: new Uint8ClampedArray(2048) }
  for (let i = 0; i < 512; i++)
    source.data.set([i % 256, 255 - (i % 256), (61 * i) % 256, (37 * i) % 256], 4 * i)
  const clamp = (v) => Math.min(255, Math.max(0, v))
  const channel = (n) =>
    Math.round(clamp(clamp(clamp(n * 1.65) * 0.3 + 255 * 0.35) * 2.5 + 127.5 * (1 - 2.5)))
  const expected = source.data.map((v, i) => (i % 4 === 3 ? Math.round(v * 0.6) : channel(v)))
  const program = parseFilter("brightness(165%) opacity(60%) invert(35%) contrast(250%)")
  assert.deepEqual(program.apply(source).data, expected)
  assert.deepEqual(program.applyInPlace(source).data, expected)
})
