import {
  FilterProgram,
  applyFilter,
  parseFilter,
  type FilterContext,
  type FilterOperation,
  type Outsets,
  type PixelImage,
  type PixelSource,
  type RGBA,
} from "filter-effects-typescript"

const input: PixelSource = {
  width: 4,
  height: 1,
  data: new Uint8Array([15, 55, 110, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
}
const context: FilterContext = { currentColor: "#368", length: (token) => (token === "1em" ? 2 : NaN) }
const program: FilterProgram = parseFilter("drop-shadow(1em 0) invert()", context)
const margins: Outsets = program.outsets
const scaled: Outsets = program.pixelOutsets(2)
if (scaled.right !== 4) throw Error("Expected a four-pixel offset at double scale")
const first: FilterOperation = program.operations[0]
if (first.type !== "drop-shadow" || margins.right !== 2) throw Error("Expected a two-pixel offset")
const color: RGBA = first.color
const image: PixelImage = applyFilter(input, program)
if (image.data[8] !== 255 - color[0] || image.data[11] !== 255) throw Error("Expected a filtered shadow")
if (new FilterProgram("opacity(.5)").applyInPlace(image) !== image || image.data[3] !== 128)
  throw Error("Expected in-place opacity")
if (input.data[3] !== 255) throw Error("Original image changed")
const layer = { ...image, name: "overlay" }
const filtered: typeof layer = program.applyInPlace(layer)
if (filtered !== layer || filtered.name !== "overlay") {
  throw Error("Expected the same layer")
}
