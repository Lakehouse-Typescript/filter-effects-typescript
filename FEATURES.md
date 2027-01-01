# Filter Effects TypeScript features

[Project overview](README.md) · [Quick start](README.md#quick-start)

[Run the lighthouse demo](README.md#quick-start) with `npm run demo`. Compare the original, sepia, hue-rotated and grayscale scenes in `build/filters.png`. The [example](examples/filters.mjs) draws each shadow from the same alpha mask.

## Choose an effect

- [Filter an image](README.md#filter-an-image) with `applyFilter` for a single transformation or `parseFilter` to reuse a chain across frames.
- Combine [CSS functions](README.md#css-functions) in declaration order. Put `grayscale(1)` before `drop-shadow(1px 0 blue)` to keep the shadow blue. Reverse the order to turn both the artwork and its shadow gray.
- Pass a color and a length resolver to match the surrounding document’s `currentColor` and relative units.

## Keep the edges visible

Use `program.outsets` to [plan transparent padding](README.md#edges-and-precision) at scale 1. For a high-resolution preview, use `program.pixelOutsets(scale)` and pass the same scale to `apply` or `applyInPlace`. The margins include the full reach of each fractional shadow in output pixels.

Modern shadow colors accept both `hsl(210 100 50 / 50%)` and `hsl(210 100% 50% / 50%)`. Reuse the program across frames to share the channel lookup table for brightness, contrast and inversion.
