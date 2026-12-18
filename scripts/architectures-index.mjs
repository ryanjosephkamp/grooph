#!/usr/bin/env node
/** Write the architecture catalog and its views. With --check, report missing or stale files. */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { canonicalizeNet, formatIssue, netMermaid, netPicture, parseNetText, validateNet } from "../packages/core/dist/src/index.js";

const dir = join(import.meta.dirname, "../architectures");
const check = process.argv.includes("--check");
const outputs = new Map();
const architectures = [];
const problems = [];
for (const file of readdirSync(dir).filter((name) => name.endsWith(".grooph-net.json")).sort()) {
  const text = readFileSync(join(dir, file), "utf8");
  const { net, issues } = parseNetText(text);
  const found = net ? validateNet(net) : issues;
  if (!net || found.length) {
    problems.push(...found.map((issue) => `${file}: ${formatIssue(issue)}`));
    continue;
  }
  const { id, name, description, sources, blocks, links } = net;
  if (file !== `${id}.grooph-net.json`) problems.push(`${file}: expected ${id}.grooph-net.json`);
  if (canonicalizeNet(net) !== text) problems.push(`Run grooph canonicalize architectures/${file} --write`);
  if (!description || !sources?.length) {
    problems.push(`${file}: give a description and at least one source`);
    continue;
  }
  architectures.push({ id, name, description, sources, blocks: blocks.length, links: links.length, file });
  outputs.set(`pictures/${id}.svg`, netPicture(net, { theme: "light" }));
  outputs.set(`pictures/${id}.dark.svg`, netPicture(net, { theme: "dark" }));
  outputs.set(`mermaid/${id}.mmd`, netMermaid(net));
}

const credit = (s) => `[${s.title}](${s.url}), ${[s.authors, s.year, s.figure].filter(Boolean).join(", ")}`;
outputs.set("index.json", JSON.stringify({ architectures }, null, 2) + "\n");
outputs.set("README.md", `# Built-in architectures

Each [net](../docs/nets.md) opens as a diagram you can edit. Use its id to read the outline or save a copy.

\`\`\`sh
grooph template list
grooph template show transformer
grooph template use transformer --name "Translation" --out translation.grooph-net.json
grooph image translation.grooph-net.json --open dec-layer --out decoder.svg
\`\`\`

${architectures.map(({ id, name, description, sources, blocks, links, file }) => `## [${name}](${file})

\`${id}\` · ${blocks} blocks · ${links} links · [Light](pictures/${id}.svg) · [Dark](pictures/${id}.dark.svg) · [Mermaid](mermaid/${id}.mmd)

${description}

${sources.map((s) => "- " + credit(s)).join("\n")}`).join("\n\n")}

After editing a net, run \`node scripts/architectures-index.mjs\` from the repository root with core built.
`);

// A removed architecture must not leave a picture or flowchart in the catalog.
for (const [folder, suffix] of [["pictures", ".svg"], ["mermaid", ".mmd"]]) {
  const path = join(dir, folder);
  if (!existsSync(path)) continue;
  for (const name of readdirSync(path)) {
    const file = `${folder}/${name}`;
    if (!name.endsWith(suffix) || outputs.has(file)) continue;
    if (check) problems.push(`architectures/${file} has no corresponding net`);
    else if (!problems.length) rmSync(join(dir, file));
  }
}
for (const [file, text] of outputs) {
  const path = join(dir, file);
  if (check) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== text) problems.push(`architectures/${file} is stale or missing`);
  } else if (!problems.length) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`${check ? "Checked" : "Wrote"} the index and views for ${architectures.length} architectures.`);
}
