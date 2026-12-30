/** `grooph image --look`: a graph or a net in a look, as an SVG or a PNG, and what it refuses. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inflateSync } from "node:zlib";

import { parseGraphText, parseNetText, picture } from "@grooph/core";
import { LOOKS, look } from "@grooph/core/looks";
import { run } from "../src/index.js";
import { handle, type McpContext } from "../src/mcp.js";
import { defaultRegistryEnv } from "../src/registry.js";

const repo = join(import.meta.dirname, "../../../..");
const gate = join(repo, "patterns/review-gate.grooph.json");
const rag = join(repo, "architectures/rag-pipeline.grooph-net.json");
const map = join(repo, "fixtures/maps/valid", readdirSync(join(repo, "fixtures/maps/valid")).find((f) => f.endsWith(".grooph-map.json"))!);

async function cli(args: string[], code = 0): Promise<{ out: string; err: string }> {
  const out: string[] = [], err: string[] = [];
  assert.equal(await run(args, { out: (s) => out.push(s), err: (s) => err.push(s) }, () => ""), code, `${args.join(" ")}\n${err.join("\n")}`);
  return { out: out.join("\n"), err: err.join("\n") };
}

test("--look prints core's own drawing, for a graph and for a net", async () => {
  const graph = parseGraphText(readFileSync(gate, "utf8")).doc!;
  const net = parseNetText(readFileSync(rag, "utf8")).net!;
  for (const name of LOOKS) {
    assert.equal((await cli(["image", gate, "--look", name])).out + "\n", look(graph, name, { layout: "phone", theme: "auto" }));
    assert.equal((await cli(["image", rag, "--look", name, "--layout", "wide", "--theme", "dark"])).out + "\n", look(net, name, { layout: "wide", theme: "dark" }));
  }
});

test("--look standard is the picture as it is without --look, and Glass is the first of the others", async () => {
  for (const args of [[gate], [gate, "--theme", "dark"], [gate, "--theme", "chalk"], [rag, "--layout", "wide"], [map]]) {
    assert.equal((await cli(["image", ...args, "--look", "standard"])).out, (await cli(["image", ...args])).out);
  }
  assert.equal(LOOKS[0], "glass");
});

test("a look's PNG is drawn with the look's own lettering, and leaves no font behind", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "grooph-looks-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const left = (): string[] => readdirSync(tmpdir()).filter((f) => f.startsWith("grooph-fonts-"));
  const before = left();
  const file = join(folder, "gate.png");
  await cli(["image", gate, "--look", "arc", "--layout", "wide", "--scale", "1", "--out", file]);
  const png = readFileSync(file);
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 1000);
  assert.deepEqual(left().filter((f) => !before.includes(f)), []);
});

test("what a look does not draw is refused, and says what to do", async () => {
  const refusals: [string[], RegExp][] = [
    [["image", gate, "--look", "paper"], /--look is one of standard, glass, ribbon, arc; got "paper"/],
    [["image", map, "--look", "arc"], /this file is an operation map/],
    [["image", gate, "--look", "arc", "--theme", "chalk"], /--theme is light, dark, or auto with it; got "chalk"/],
    [["image", gate, "--look", "arc", "--view", "stairs"], /Leave out --view, or --look/],
    [["image", gate, "--look", "arc", "--open", "all"], /Leave out --open, or --look/],
    [["image", rag, "--look", "arc", "--no-legend"], /Leave out --no-legend, or --look/],
    [["image", gate, "--look", "arc", "--layout", "tall"], /--layout is phone or wide, got "tall"/],
  ];
  for (const [args, reason] of refusals) assert.match((await cli(args, 1)).err, reason);
});

/** The color of a PNG's first pixel: no filter changes the first pixel of the first row. */
const corner = (png: Uint8Array): string => {
  const bytes = Buffer.from(png);
  const data: Buffer[] = [];
  for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at) + 12) if (bytes.toString("latin1", at + 4, at + 8) === "IDAT") data.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  return inflateSync(Buffer.concat(data)).subarray(1, 5).toString("hex");
};

test("a PNG of Ribbon, which has no ground of its own, gets a page's; the others keep theirs", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "grooph-looks-ground-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const png = async (...args: string[]): Promise<string> => {
    await cli(["image", gate, "--scale", "1", "--out", join(dir, "a.png"), ...args]);
    return corner(readFileSync(join(dir, "a.png")));
  };
  assert.equal(await png("--look", "ribbon"), "ffffffff");
  assert.equal(await png("--look", "ribbon", "--theme", "dark"), "0d1117ff");
  assert.equal((await png("--look", "glass")).slice(6), "00", "Glass has round corners");
});

test("grooph_picture draws a look when it is named, and the picture as it is when none is", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "grooph-looks-mcp-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ctx: McpContext = { project: root, version: "9.9.9", harness: "claude-code", session: "sess-1", now: () => new Date(0), registry: { ...defaultRegistryEnv(), cwd: root, userDir: join(root, "none") } };
  type Drawn = { content: { type: string; text?: string; data?: string }[]; isError?: boolean };
  const graph = JSON.parse(readFileSync(gate, "utf8")) as unknown;
  const draw = async (args: Record<string, unknown>): Promise<Drawn> =>
    ((await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "grooph_picture", arguments: { graph, ...args } } }, ctx)) as { result: Drawn }).result;
  const svgOf = (r: Drawn): string => r.content[1]!.text!;
  const doc = parseGraphText(readFileSync(gate, "utf8")).doc!;
  assert.equal(svgOf(await draw({})), picture(doc, { theme: "auto" }));
  assert.equal(svgOf(await draw({ look: "standard", theme: "dark" })), picture(doc, { theme: "dark" }));
  for (const name of LOOKS) {
    assert.equal(svgOf(await draw({ look: name })), look(doc, name, { layout: "phone", theme: "auto" }));
    assert.equal(svgOf(await draw({ look: name, layout: "wide", theme: "dark" })), look(doc, name, { layout: "wide", theme: "dark" }));
  }
  const png = await draw({ look: "glass", png: true, scale: 1, layout: "wide" });
  assert.equal(Buffer.from(png.content[2]!.data!, "base64").readUInt32BE(16), 1000);
  // A file it drew in a look is one it may draw over; somebody else's is not.
  for (const name of ["glass", "arc", "standard"]) assert.equal((await draw({ look: name, out: "gate.svg" })).isError, undefined);
  assert.equal(readFileSync(join(root, "gate.svg"), "utf8"), picture(doc, { theme: "auto" }));
  for (const [args, reason] of [
    [{ look: "paper" }, /"look" is one of standard, glass, ribbon, arc/],
    [{ look: 5 }, /"look" is a word/],
    [{ look: "glass", view: "stairs" }, /two drawings/],
    [{ look: "glass", graph: JSON.parse(readFileSync(map, "utf8")) as unknown }, /a look draws a graph/],
    [{ layout: "wide" }, /"layout" is for a view in three dimensions or a look/],
  ] as [Record<string, unknown>, RegExp][]) {
    const refused = await draw(args);
    assert.equal(refused.isError, true);
    assert.match(refused.content[0]!.text!, reason);
  }
});
