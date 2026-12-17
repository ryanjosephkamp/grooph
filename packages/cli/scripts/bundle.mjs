/**
 * The CLI as one file: core and every command inlined, nothing to install beside it.
 * The npm package, the chat skill and the desktop extension all carry this file
 * (packages/cli/src/paths.ts says where each keeps the patterns, hooks and app around it).
 *
 * The only import left outside is the PNG renderer, an optional dependency with a
 * binary per platform: without it `grooph image --out x.png` says so and the SVG still works.
 */

import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { rolldown } from "rolldown";

export const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
export const repo = join(pkg, "..", "..");

/**
 * Bundle the built CLI (`pnpm -r build` first) into `outFile`, executable, starting with a shebang.
 * `modules`, when given, is handed the path of every module that went into the file, as the bundler itself lists
 * them: what says whose code the one file holds (`npm-package.mjs` writes the third-party notices from it).
 */
export async function bundleCli(outFile, modules) {
  const entry = join(pkg, "dist", "src", "main.js");
  if (!existsSync(entry)) throw new Error("the CLI is not built: run pnpm -r build first");
  mkdirSync(dirname(outFile), { recursive: true });
  const bundle = await rolldown({ input: entry, platform: "node", external: [/^node:/, "@resvg/resvg-js"], logLevel: "warn" });
  try {
    // Comments are for a reader of the source, which the repository has; the one file a person installs carries none.
    const { output } = await bundle.write({ file: outFile, format: "esm", banner: "#!/usr/bin/env node", codeSplitting: false, sourcemap: false, comments: false });
    modules?.(output.flatMap((chunk) => chunk.moduleIds ?? []));
  } finally {
    await bundle.close();
  }
  chmodSync(outFile, 0o755);
  return outFile;
}

/**
 * Build the ES modules together so grooph-net.js imports its registration function and all shared
 * core helpers from ./grooph.js, the file exported as grooph/browser. The classic scripts share one global.
 * Core's modules have no side effects. Only the imported parts belong in each drawing script.
 */
export async function bundleBrowser(outDir, modules) {
  const entry = (file) => join(pkg, "browser", file);
  const netDir = join(repo, "packages", "core", "dist", "src", "net") + sep;
  mkdirSync(outDir, { recursive: true });
  const ids = new Set();
  for (const [input, options] of [
    [{ grooph: entry("module.ts"), "grooph-net": entry("net.ts") }, { format: "esm" }],
    [{ "grooph.global": entry("global.ts") }, { format: "iife", name: "grooph", codeSplitting: false }],
    [{ "grooph-net.global": entry("net-global.ts") }, { format: "iife", codeSplitting: false }],
  ]) {
    // Both classic scripts use the main script's SVG helpers. Keep the object alive if the
    // drawer arrives first. The drawer reads its properties only when asked to render.
    const shared = join(netDir, "../picture/svg.js");
    if ("grooph-net.global" in input) options.globals = { [shared]: '(globalThis[Symbol.for("grooph.internal.net")]??={})' };
    const bundle = await rolldown({
      input,
      external: (id) => !!options.globals && id === shared,
      platform: "browser",
      logLevel: "warn",
      treeshake: { moduleSideEffects: false },
      // Put shared helpers in grooph.js so a page can load it without a third file.
      preserveEntrySignatures: "allow-extension",
    });
    try {
      const { output } = await bundle.write({ dir: outDir, ...options, sourcemap: false, comments: false, minify: true });
      for (const chunk of output) {
        for (const id of chunk.moduleIds ?? []) {
          if (chunk.fileName.startsWith("grooph.") && (normalize(id).startsWith(netDir) || normalize(id) === entry("net-drawer.ts"))) {
            throw new Error(`${chunk.fileName} includes ${id}`);
          }
          ids.add(id);
        }
      }
    } finally {
      await bundle.close();
    }
  }
  for (const file of ["grooph.d.ts", "grooph-net.d.ts"]) copyFileSync(entry(file), join(outDir, file));
  modules?.([...ids]);
  return outDir;
}
