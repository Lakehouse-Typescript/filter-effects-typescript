# filter-effects-typescript

Apply CSS filters to straight-alpha sRGB pixels in TypeScript. Parse a chain once and reuse it across images, frames or rendering layers. The library works with typed arrays and runs entirely on the CPU.

![A circular lighthouse scene in its original colors, sepia, hue rotation and grayscale](examples/filters.png)

The [example](examples/filters.mjs) draws the same lighthouse four times. From left to right, it uses the original colors, `sepia(85%)`, `hue-rotate(145deg)` and `grayscale(1)`. Each scene gets a soft shadow from its alpha mask.

## Filter an image

```ts
import { applyFilter, parseFilter } from "filter-effects-typescript"

const source = {
  width: 2,
  height: 1,
  data: new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]),
}

const effect = parseFilter("drop-shadow(1px 0 blue) grayscale(1)")
const result = effect.apply(source)
// [54, 54, 54, 255, 18, 18, 18, 255]

const lighter = applyFilter(result, "brightness(125%)")
```

The declaration order matters. Here `grayscale(1)` applies to both the original red pixel and the new blue shadow. Move it before `drop-shadow()` to keep the shadow blue.

- `applyFilter(image, filter, scale = 1)` accepts a CSS string or a compiled `FilterProgram`.
- `parseFilter(css, context?)` and `new FilterProgram(css, context?)` produce a reusable program with immutable `operations` and `outsets`.
- `program.apply(image, scale = 1)` returns a fresh `PixelImage` with the input dimensions and a `Uint8ClampedArray`.
- `program.applyInPlace(image, scale = 1)` writes back to the same clamped array and returns the provided image. An `ImageData` object from Canvas 2D fits this interface directly.

A `PixelSource` has integer `width` and `height` plus a `Uint8Array` or `Uint8ClampedArray` containing four bytes per pixel in RGBA order, left to right and top to bottom. Use a positive `scale` for the number of image pixels per CSS pixel. For example, `blur(2px)` at scale 2 uses a standard deviation of four image pixels.

## CSS functions

The parser follows the function syntax in [Filter Effects Module Level 1](https://www.w3.org/TR/filter-effects-1/). Use `none` for a pass through.

| Function                                  | Arguments                                                    | Example                                        |
| ----------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| `brightness`, `contrast`, `saturate`      | Nonnegative number or percentage                             | `contrast(125%)`                               |
| `grayscale`, `invert`, `opacity`, `sepia` | Amount capped at one                                         | `invert(.2) opacity(65%)`                      |
| `hue-rotate`                              | Angle in degrees, radians, gradians or turns                 | `hue-rotate(-.25turn)`                         |
| `blur`                                    | Nonnegative standard deviation                               | `blur(2.5px)`                                  |
| `drop-shadow`                             | Horizontal and vertical offsets with optional blur and color | `drop-shadow(4px 2px 3px rgb(15 40 70 / 50%))` |

The default amount is one for color and opacity functions. Empty `blur()` and `hue-rotate()` use zero. Shadow colors accept named colors, hex, RGB, HSL, `transparent` and `currentColor`. Set `currentColor` on the context to supply the target color, which defaults to black. Absolute CSS lengths resolve directly. A length callback can add document-specific units and expressions.

```ts
const shadow = parseFilter("drop-shadow(1em 0 2px)", {
  currentColor: "#204355",
  length: (token) => (token === "1em" ? 16 : NaN),
})
// shadow.outsets is { left: 0, right: 22, top: 6, bottom: 6 }
```

Invalid declarations and URL references raise `SyntaxError` during parsing. A chain can contain up to 256 functions.

## Edges and precision

For the complete outer shadow, place the artwork on a transparent image with space around it. Each side needs `Math.ceil(program.outsets[side] * scale)` pixels of padding. The filter preserves the input dimensions and retains intermediate pixels that can return to the image through a later effect. Source and intermediate image bounds are each limited to 32 Mi pixels. Invalid dimensions, excessive workspaces and invalid scales raise `RangeError`.

Adjacent color operations run in one pass with clamping after each function. Blur uses three separable sliding box convolutions to approximate a Gaussian with transparent edges. Premultiplied color keeps the colors of transparent pixels from bleeding into visible edges. Shadows use bilinear sampling for fractional offsets.

## Run from source

Use Node.js 20 or newer with npm. The demo writes `build/filters.png` and also accepts a destination path after `npm run demo --`.

```sh
npm ci
npm test
npm run demo
npm run test:package
```

The package check installs the tarball in a temporary ESM project, compiles and runs a strict TypeScript consumer, and reproduces the example. Run the optional Chromium comparison locally to check coverage and visible channel values against Canvas 2D.

```sh
npx playwright install chromium
npm run test:parity
```

[Apache License 2.0](LICENSE)
