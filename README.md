# Filter Effects TypeScript

Apply a chain of CSS filters to RGBA images in TypeScript. Parse the chain once and reuse it for every frame or layer. The filters run on the CPU and take typed arrays of straight-alpha sRGB pixels.

Node.js 20+ · [Quick start](#quick-start) · [Install from source](#install-from-source) · [Check the order of filters](#check-the-order-of-filters) · [Features](https://github.com/Lakehouse-Typescript/filter-effects-typescript/blob/main/FEATURES.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

![A circular lighthouse scene in its original colors, sepia, hue rotation and grayscale](examples/filters.png)

The [lighthouse](examples/filters.mjs) appears in its original colors, then with `sepia(85%)`, `hue-rotate(145deg)` and `grayscale(1)`. Each scene casts a soft shadow shaped by its alpha mask.

<a id="run-from-source"></a>

## Quick start

Run these commands from the repository root to test the filters, render the [lighthouse example](examples/filters.mjs) and verify the package.

```sh
npm ci
npm test
npm run demo
npm run test:package
```

Open `build/filters.png` to compare the four scenes. To choose another output path, pass it after `npm run demo --`.

## Filter an image

Give a red pixel a blue shadow, then convert both pixels to grayscale.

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

Filters run from left to right. Here `grayscale(1)` affects both the red pixel and its shadow. Move it before `drop-shadow()` to keep the shadow blue.

- `applyFilter(image, filter, scale = 1)` accepts a CSS string or a compiled `FilterProgram`.
- `parseFilter(css, context?)` and `new FilterProgram(css, context?)` produce a reusable program with immutable `operations` and `outsets`.
- `program.apply(image, scale = 1)` returns a fresh `PixelImage` with the input dimensions and a `Uint8ClampedArray`.
- `program.applyInPlace(image, scale = 1)` writes back to the same clamped array and returns the provided image. An `ImageData` object from Canvas 2D fits this interface directly.

A `PixelSource` has integer `width` and `height` values and a `Uint8Array` or `Uint8ClampedArray` of pixel data. Store four bytes per pixel in RGBA order, left to right and top to bottom.

Set `scale` to the number of image pixels per CSS pixel. It must be positive. At scale 2, `blur(2px)` has a standard deviation of four image pixels.

## CSS functions

The parser follows the function syntax in [Filter Effects Module Level 1](https://www.w3.org/TR/filter-effects-1/). Use `none` to keep the original pixels.

| Function                                  | Arguments                                                    | Example                                        |
| ----------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| `brightness`, `contrast`, `saturate`      | Nonnegative number or percentage                             | `contrast(125%)`                               |
| `grayscale`, `invert`, `opacity`, `sepia` | Amount capped at one                                         | `invert(.2) opacity(65%)`                      |
| `hue-rotate`                              | Angle in degrees, radians, gradians or turns                 | `hue-rotate(-.25turn)`                         |
| `blur`                                    | Nonnegative standard deviation                               | `blur(2.5px)`                                  |
| `drop-shadow`                             | Horizontal and vertical offsets with optional blur and color | `drop-shadow(4px 2px 3px rgb(15 40 70 / 50%))` |

Color and opacity functions default to one. Empty `blur()` and `hue-rotate()` use zero.

Shadows accept named colors, hex, RGB, HSL, `transparent` and `currentColor`. Set `currentColor` in the context to override the default black. The parser resolves absolute CSS lengths directly. Use a `length` callback for document-specific units and expressions.

```ts
const shadow = parseFilter("drop-shadow(1em 0 2px)", {
  currentColor: "#204355",
  length: (token) => (token === "1em" ? 16 : NaN),
})
// shadow.outsets is { left: 0, right: 22, top: 6, bottom: 6 }
```

Chain up to 256 CSS functions. The parser reports malformed declarations and `url()` references with `SyntaxError`.

## Edges and precision

The output keeps the input dimensions. To show the full shadow, place your artwork on a transparent background and add `Math.ceil(program.outsets[side] * scale)` pixels of padding on each side.

The filter keeps intermediate pixels that a later effect can bring back into view. The source and each intermediate image can hold up to 32 Mi pixels. Dimensions, workspace sizes and scales outside the supported range raise `RangeError`.

Adjacent color operations run in one pass with clamping after each function. Blur uses three separable sliding box convolutions to approximate a Gaussian with transparent edges. Premultiplied color keeps translucent edges clean. Shadows use bilinear sampling for fractional offsets.

## Check the order of filters

Render the same lighthouse with brightness applied before contrast, then reverse the two filters. Compare the highlight colors in both images. The [pixel exchange example](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs/blob/main/docs/guides/independent-packages.md#exchange-rgba-frames) shows how to pass the RGBA buffer between tools.

## Install from source

Run these commands from the repository root to test the package in a temporary project. The final command prints `applyFilter`, confirming that the installed package exports it.

```sh
npm install
app=$(mktemp -d)
npm pack --silent --pack-destination "$app"
npm --prefix "$app" install "$app"/*.tgz
(cd "$app" && node --input-type=module -e "import { applyFilter } from 'filter-effects-typescript'; console.log(applyFilter.name)")
```

## Verification

The package check installs the tarball in a temporary ESM project, compiles and runs a strict TypeScript consumer, and reproduces the example. Run the optional Chromium comparison locally to check coverage and visible channel values against Canvas 2D.

```sh
npx playwright install chromium
npm run test:parity
```
