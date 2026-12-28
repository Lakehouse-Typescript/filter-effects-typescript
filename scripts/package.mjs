import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const cwd = await mkdtemp(join(tmpdir(), "filter-effects-consumer-"))
const npm = process.platform === "win32" ? "npm.cmd" : "npm"
try {
  const [tarball] = JSON.parse(
    execFileSync(npm, ["pack", "--ignore-scripts", "--json", "--pack-destination", cwd], {
      cwd: root,
      encoding: "utf8",
    }),
  )
  const files = tarball.files.map((f) => f.path)
  for (const name of [
    "dist/index.js",
    "dist/index.d.ts",
    "README.md",
    "LICENSE",
    "examples/filters.mjs",
    "examples/filters.png",
  ])
    assert.ok(files.includes(name), name)
  assert.ok(files.every((f) => !f.startsWith("node_modules/") && !f.startsWith("test/")))
  await writeFile(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }))
  execFileSync(
    npm,
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "./" + tarball.filename,
      "fast-png@>=7",
    ],
    { cwd, stdio: "inherit" },
  )
  await copyFile(join(root, "test/api.ts"), join(cwd, "api.ts"))
  execFileSync(
    process.execPath,
    [
      join(root, "node_modules/typescript/bin/tsc"),
      "--strict",
      "--target",
      "ES2023",
      "--module",
      "NodeNext",
      "--lib",
      "ES2023",
      "api.ts",
    ],
    { cwd, stdio: "inherit" },
  )
  execFileSync(process.execPath, ["api.js"], { cwd, stdio: "inherit" })
  const output = join(cwd, "sample.png")
  const examples = join(cwd, "node_modules/filter-effects-typescript/examples")
  execFileSync(process.execPath, [join(examples, "filters.mjs"), output], { cwd, stdio: "inherit" })
  assert.ok(
    (await readFile(output)).equals(await readFile(join(examples, "filters.png"))),
    "Demo reproduction",
  )
  console.log("Packaged ESM, strict TypeScript and PNG example checks passed")
} finally {
  await rm(cwd, { recursive: true, force: true })
}
