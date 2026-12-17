/**
 * Regenerate the proof under `fixtures/composed/`, the golden packages under `fixtures/golden/<target>/<graph>/`,
 * the golden pictures of the sample operation map under `fixtures/maps/pictures/`,
 * and of three graphs under `fixtures/pictures/`: two with no subgrooph, and one with its subgrooph closed and open.
 *
 *   pnpm --filter @grooph/core run golden:write
 *
 * `test/compile.test.ts` compares `compile()` against these files byte for byte,
 * so run this whenever the compiler's output changes on purpose — and read the
 * diff before committing it: the golden files are the package a human reviews.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalize } from "../canonicalize.js";
import { compile } from "../compile/index.js";
import { netPicture, type NetPictureOptions } from "../net/picture.js";
import { parseNetText } from "../net/validate.js";
import { parseMapText } from "../map.js";
import { offlineKit } from "../offline-kit.js";
import { offlinePageWith } from "../offline.js";
import { setTarget } from "../ops/edit.js";
import { parseGraphText } from "../parse.js";
import { picture } from "../picture/graph-picture.js";
import { pictureWithUnits } from "../picture/graph-units.js";
import { mapPicture } from "../picture/map-picture.js";
import { unitsKit } from "../picture/units-kit.js";
import { COMPOSED, composedProof } from "./composed.js";

/** What the golden offline pages are made with: a version that is no release's, and a link, so the footer's two forms are in them. */
export const PAGE_OPTIONS = { version: "0.0.0", link: "https://example.test/grooph/#/open?d=x" };

const repoRoot = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 10; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("workspace root not found");
})();

/**
 * The proof that composing works (`composed.ts`): a built-in template cut into two templates and put together again
 * as two subgroophs. Written first, because its graph is one of the golden packages below.
 */
{
  const file = `patterns/${COMPOSED.template}.grooph.json`;
  const parsed = parseGraphText(readFileSync(join(repoRoot, file), "utf8"));
  if (!parsed.doc) throw new Error(`${file} does not parse: ${JSON.stringify(parsed.issues, null, 2)}`);
  const proof = composedProof(parsed.doc);
  const outDir = join(repoRoot, "fixtures", "composed");
  mkdirSync(outDir, { recursive: true });
  for (const doc of [...proof.parts, proof.graph]) {
    const out = join(outDir, `${doc.id}.grooph.json`);
    writeFileSync(out, canonicalize(doc), "utf8");
    process.stdout.write(`wrote ${relative(repoRoot, out)}\n`);
  }
}

/**
 * The review loop at the default level (`adaptive`), and a small graph at `fixed`, so both §9 texts are reviewable;
 * and the composed graph, whose lead's brief names its two subgroophs as units.
 *
 * The first two again for Codex. Their files name Claude Code, and a package is one harness's files (an export for
 * a harness the document does not name is refused, `E_NO_TARGET`): each is exported as the same graph with Codex
 * named in it, by the `setTarget` op, which is what a person does first and what CI's golden step does.
 */
const GOLDENS = [
  { graph: "fixtures/valid/review-loop.grooph.json", target: "claude-code" as const },
  { graph: "fixtures/valid/fix-until-green.grooph.json", target: "claude-code" as const },
  { graph: `fixtures/composed/${COMPOSED.id}.grooph.json`, target: "claude-code" as const },
  { graph: "fixtures/valid/review-loop.grooph.json", target: "codex" as const },
  { graph: "fixtures/valid/fix-until-green.grooph.json", target: "codex" as const },
];

for (const golden of GOLDENS) {
  const parsed = parseGraphText(readFileSync(join(repoRoot, golden.graph), "utf8"));
  if (!parsed.doc) throw new Error(`${golden.graph} does not parse: ${JSON.stringify(parsed.issues, null, 2)}`);

  const result = compile(parsed.doc.target?.harness === golden.target ? parsed.doc : setTarget(parsed.doc, golden.target), golden.target);
  const outDir = join(repoRoot, "fixtures", "golden", golden.target, parsed.doc.id);
  if (existsSync(outDir)) rmSync(outDir, { recursive: true });

  for (const [path, contents] of Object.entries(result.files)) {
    const file = join(outDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents, "utf8");
  }
  process.stdout.write(`wrote ${relative(repoRoot, outDir)} (${Object.keys(result.files).length} files)\n`);
  for (const path of walk(outDir)) process.stdout.write(`  ${relative(outDir, path)}\n`);
}

/**
 * Maps as their pictures, light and dark: what `grooph image` writes. The first is the made-up sample that
 * docs/operation-map.md §6 shows; the three after it are older fixtures the tests were written against.
 */
const MAP_PICTURES = [
  "fixtures/maps/valid/a-small-studio.grooph-map.json",
  "fixtures/maps/valid/a-product-team.grooph-map.json",
  "fixtures/maps/valid/a-product-team-first-draft.grooph-map.json",
  // The same operation with its lead drawn as a person, and the smallest map that has one.
  "fixtures/maps/valid/a-product-team-with-its-lead.grooph-map.json",
  "fixtures/maps/valid/a-person-and-two-sessions.grooph-map.json",
];

for (const file of MAP_PICTURES) {
  const parsed = parseMapText(readFileSync(join(repoRoot, file), "utf8"));
  if (!parsed.map) throw new Error(`${file} does not parse: ${JSON.stringify(parsed.issues, null, 2)}`);
  const outDir = join(repoRoot, "fixtures", "maps", "pictures");
  mkdirSync(outDir, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    const out = join(outDir, `${parsed.map.id}.${theme}.svg`);
    writeFileSync(out, mapPicture(parsed.map, { theme }), "utf8");
    process.stdout.write(`wrote ${relative(repoRoot, out)}\n`);
  }
}

/** Nets in both forms, with the folded examples expanded and each named path shown on its own. */
const nets = join(repoRoot, "fixtures", "nets");
for (const file of readdirSync(join(nets, "valid")).filter((name) => name.endsWith(".grooph-net.json")).sort()) {
  const parsed = parseNetText(readFileSync(join(nets, "valid", file), "utf8"));
  if (!parsed.net) throw new Error(`${file} does not parse: ${JSON.stringify(parsed.issues)}`);
  const net = parsed.net;
  const write = (suffix: string, options: NetPictureOptions) => {
    const out = join(nets, "pictures", `${net.id}.${suffix}.svg`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, netPicture(net, options));
    process.stdout.write(`wrote ${relative(repoRoot, out)}\n`);
  };
  for (const theme of ["light", "dark"] as const) {
    write(theme, { theme });
    write(`${theme}.wide`, { theme, layout: "wide" });
    if (net.blocks.some((b) => b.collapsed)) write(`${theme}.open-all`, { theme, open: "all" });
  }
  for (const path of net.paths ?? []) write(path.id, { theme: "light", path: path.id });
}

/** Two graphs as their pictures, light and dark: the acceptance graph, and a fan-out with margin edges on both sides. */
const GRAPH_PICTURES = ["fixtures/valid/review-loop.grooph.json", "patterns/specialist-critic-bank.grooph.json"];

for (const file of GRAPH_PICTURES) {
  const parsed = parseGraphText(readFileSync(join(repoRoot, file), "utf8"));
  if (!parsed.doc) throw new Error(`${file} does not parse: ${JSON.stringify(parsed.issues, null, 2)}`);
  const outDir = join(repoRoot, "fixtures", "pictures");
  mkdirSync(outDir, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    const out = join(outDir, `${parsed.doc.id}.${theme}.svg`);
    writeFileSync(out, picture(parsed.doc, { theme }), "utf8");
    process.stdout.write(`wrote ${relative(repoRoot, out)}\n`);
  }
}

/** A graph with a subgrooph, as its picture with the box closed and with it open, light and dark. */
{
  const file = "fixtures/valid/subgrooph-in-a-graph.grooph.json";
  const parsed = parseGraphText(readFileSync(join(repoRoot, file), "utf8"));
  if (!parsed.doc) throw new Error(`${file} does not parse: ${JSON.stringify(parsed.issues, null, 2)}`);
  for (const theme of ["light", "dark"] as const) {
    for (const open of [false, true]) {
      const out = join(repoRoot, "fixtures", "pictures", `${parsed.doc.id}${open ? ".open" : ""}.${theme}.svg`);
      writeFileSync(out, pictureWithUnits(unitsKit, parsed.doc, { theme, ...(open ? { open: "all" as const } : {}) }), "utf8");
      process.stdout.write(`wrote ${relative(repoRoot, out)}\n`);
    }
  }
}

/**
 * The offline page of one graph and one map (`offline.ts`), whole: the one file a person keeps. The maker is handed
 * its parts and fetched by the web app as a piece, and the CLI binds them; these two files are what both must make.
 */
{
  const outDir = join(repoRoot, "fixtures", "pages");
  mkdirSync(outDir, { recursive: true });
  const graph = parseGraphText(readFileSync(join(repoRoot, "fixtures/valid/review-loop.grooph.json"), "utf8")).doc;
  const map = parseMapText(readFileSync(join(repoRoot, "fixtures/maps/valid/a-person-and-two-sessions.grooph-map.json"), "utf8")).map;
  if (!graph || !map) throw new Error("the offline pages' documents do not parse");
  for (const doc of [graph, map]) {
    const out = join(outDir, `${doc.id}.html`);
    writeFileSync(out, offlinePageWith(offlineKit, doc, PAGE_OPTIONS), "utf8");
    process.stdout.write(`wrote ${relative(repoRoot, out)}\n`);
  }
}

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
}
