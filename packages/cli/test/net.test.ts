import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { canonicalizeNet, decodeSharePayload, netMermaid, netOutlineMarkdown, netPicture, parseNetText, sharePayloadFrom, themed } from "@grooph/core";
import { run } from "../src/index.js";
import { inflateRaw } from "../src/share-io.js";

const dir = join(import.meta.dirname, "../../../../fixtures/nets");
const pipeline = join(dir, "valid/training-pipeline.grooph-net.json");
const projected = join(dir, "valid/projections-example.grooph-net.json");
const read = (file: string) => readFileSync(file, "utf8");
const net = parseNetText(read(pipeline)).net!;

async function cli(args: string[], code = 0, input = "") {
  const out: string[] = [], err: string[] = [];
  const result = await run(args, { out: (s) => out.push(s), err: (s) => err.push(s) }, () => input);
  assert.equal(result, code, `${args.join(" ")}\n${err.join("\n")}`);
  return { out: out.join("\n"), err: err.join("\n") };
}

test("validate distinguishes net errors from warnings, and shape counts blocks, links, and paths", async () => {
  assert.match((await cli(["validate", pipeline])).out, /no issues/);
  const invalid = join(dir, "invalid/E_NEST_CYCLE/parents.grooph-net.json");
  const result = JSON.parse((await cli(["validate", invalid, "--json"], 1)).out);
  assert.equal(result.kind, "net");
  assert.equal(result.issues[0].code, "E_NEST_CYCLE");
  assert.deepEqual(JSON.parse((await cli(["shape", pipeline, "--json"])).out), { blocks: 12, links: 13, paths: 2 });
});

test("canonicalize and apply recognize a net in a plain JSON file and write only on success", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "grooph-net-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "net.json"), ops = join(folder, "ops.json");
  writeFileSync(file, JSON.stringify(net));
  await cli(["canonicalize", file, "--write"]);
  assert.equal(read(file), canonicalizeNet(net));
  writeFileSync(ops, JSON.stringify([{ op: "setNet", patch: { name: "Edited" } }]));
  const dry = await cli(["apply", file, ops, "--json"]);
  assert.equal(JSON.parse(dry.out).written, false);
  assert.equal(read(file), read(pipeline));
  await cli(["apply", file, ops, "--write"]);
  const edited = canonicalizeNet({ ...net, name: "Edited" });
  assert.equal(read(file), edited);
  const rejected = await cli(["apply", file, "--ops", "-", "--write"], 1, '[{"op":"removeBlock","id":"missing"}]');
  assert.match(rejected.err, /E_DANGLING_REF/);
  for (const input of ["[null]", '[{"op":"setBlock","id":"classifier"}]']) {
    const result = await cli(["apply", file, "--ops", "-", "--write"], 1, input);
    assert.match(result.err, /E_SCHEMA/);
    assert.equal(read(file), edited);
  }
  await cli(["apply", file, "--ops", "-", "--write"], 0, '[{"op":"setNet","patch":{"flow":null}}]');
  assert.ok(!Object.hasOwn(JSON.parse(read(file)), "flow"));
});

test("outline and mermaid print the full net", async () => {
  assert.equal((await cli(["outline", pipeline])).out + "\n", netOutlineMarkdown(net));
  assert.equal((await cli(["mermaid", pipeline])).out + "\n", netMermaid(net));
  await cli(["mermaid", pipeline, "--agentflow"], 1);
});

test("share carries the canonical net in the link and in the file", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "grooph-net-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "copy.json");
  const result = await cli(["share", pipeline, "--out", file]);
  assert.match(result.out, /\n  12 blocks · 13 links · 2 paths\n/);
  assert.doesNotMatch(result.out, /cannot display/);
  assert.match((await cli(["embed", pipeline], 1)).err, /cannot use a net/);
  const decoded = decodeSharePayload(sharePayloadFrom(result.out.split("\n").at(-1)!)!, inflateRaw);
  assert.ok(decoded.ok);
  assert.equal(decoded.envelope.kind, "net");
  assert.deepEqual(decoded.envelope.doc, net);
  assert.equal(read(file), canonicalizeNet(net));
});

test("image passes layout, path, theme, folding, and text options and writes SVG and PNG", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "grooph-net-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const svg = join(folder, "view.svg"), png = join(folder, "view.png");
  const result = await cli(["image", pipeline, "--layout", "wide", "--path", "train", "--theme", "blueprint-dark", "--formulas", "--no-legend"]);
  assert.equal(result.out + "\n", themed(netPicture(net, { layout: "wide", path: "train", formulas: true, legend: false }), "blueprint", "dark"));
  await cli(["image", projected, "--open", "projections", "--close", "all", "--notes", "--concrete", "--out", svg]);
  assert.match(read(svg), />width = 64</);
  assert.match(read(svg), />One projection for each input to attention\.</);
  await cli(["image", pipeline, "--close", "classifier", "--theme", "dark", "--out", png, "--scale", "2"]);
  const bytes = readFileSync(png);
  assert.equal(bytes.readUInt32BE(16), 800);
  assert.ok(bytes.readUInt32BE(20) > 400 && bytes.length > 10000);
  assert.equal(bytes.toString("ascii", bytes.length - 8, bytes.length - 4), "IEND");
  await cli(["image", join(dir, "valid/heads.grooph-net.json"), "--theme", "chalk", "--out", png]);
  assert.ok(readFileSync(png).readUInt32BE(20) > 2000);
  const stacks = join(dir, "valid/encoder-decoder.grooph-net.json");
  const doc = parseNetText(read(stacks)).net!;
  for (const [args, options] of [
    [["--close", "all"], { close: "all" }],
    [["--close", "encoder", "--close", "decoder"], { close: "all" }],
    [["--open", "encoder", "--open", "decoder", "--close", "all"], { open: "all" }],
    [["--open", "encoder", "--close", "encoder"], { close: ["encoder"] }],
  ] as const) {
    assert.equal((await cli(["image", stacks, ...args])).out + "\n", netPicture(doc, options));
  }
  for (const flag of ["--open", "--close"]) assert.match((await cli(["image", pipeline, flag, "missing"], 1)).err, /no block "missing" in this net/);
  for (const flag of ["--path", "--open", "--close", "--layout", "--view"]) await cli(["image", pipeline, flag, "unknown"], 1);
});

test("commands that cannot use a net name an alternative on one line", async () => {
  for (const argv of [["plan"], ["glyph"], ["explain"], ["watch"], ["watch", "--map"], ["sub", "list"], ["embed"], ["page", "--out", "view.html"]]) {
    const { err } = await cli([...argv, pipeline], 1);
    for (const name of ["image", "outline", "mermaid", "validate", "canonicalize", "apply", "shape", "share", "docs/nets.md"]) assert.ok(err.includes(name), err);
    assert.match(err, /^grooph: .*net.*grooph image[^\n]*$/);
  }
});
