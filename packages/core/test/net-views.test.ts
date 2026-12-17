import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import * as base from "../src/base.js";
import {
  PICTURE_THEMES, layoutNet, netMermaid, netOutline, netOutlineMarkdown, netPicture, parseNetText, readMermaidSyntax, themed,
  type Block, type Link, type Net, type NetLayout, type NetPictureOptions,
} from "../src/index.js";
import { fixturesDir, read } from "./helpers.js";

const root = join(fixturesDir, "nets");
const fixture = (id: string) => parseNetText(read(join(root, "valid", `${id}.grooph-net.json`))).net!;
const pipeline = fixture("training-pipeline");
const projected = fixture("projections-example");
const block = (id: string, extra: Partial<Block> = {}): Block => ({ id, kind: "linear", ...extra });
const link = (from: string, to: string, extra: Partial<Link> = {}): Link => ({ id: `${from}-${to}`, from, to, ...extra });
const net = (blocks: Block[], links: Link[]): Net => ({ groophNet: 0, id: "net", name: "Example", version: 1, blocks, links });
const get = (l: NetLayout, id: string) => [...l.boxes, ...l.frames].find((box) => box.id === id)!;

type Bounds = { x: number; y: number; width: number; height: number };
const overlaps = (a: Bounds, b: Bounds) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function checkBounds(layout: NetLayout): void {
  const { boxes, frames, links, width, height } = layout;
  const captions = links.flatMap((l) => l.captions);
  for (const rect of [...boxes, ...frames, ...captions]) {
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height, JSON.stringify(rect));
  }
  const solids = [...boxes, ...captions];
  for (const [i, a] of solids.entries()) {
    for (const b of solids.slice(i + 1)) assert.ok(!overlaps(a, b), JSON.stringify([a, b]));
  }
  for (const { id, points } of links) {
    assert.ok(points.length >= 2, id);
    for (const [i, p] of points.entries()) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height, id);
      if (!i) continue;
      const a = points[i - 1]!;
      assert.ok(a.x === p.x || a.y === p.y, id);
      const line = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), width: Math.abs(a.x - p.x), height: Math.abs(a.y - p.y) };
      for (const b of solids) assert.ok(!overlaps(line, b), `${id} crosses ${JSON.stringify(b)}`);
    }
  }
}

for (const file of readdirSync(join(root, "valid")).filter((f) => f.endsWith(".grooph-net.json")).sort()) {
  const doc = fixture(file.split(".")[0]!);
  test(`${doc.id} fits, repeats its geometry, and keeps lines clear of words and boxes`, () => {
    assert.equal(layoutNet(doc).width, 400);
    for (const options of [{}, { layout: "wide" }, { open: "all" }, { close: "all" }, { formulas: true, notes: true }] as const) {
      const layout = layoutNet(doc, options);
      assert.deepEqual(layoutNet(doc, options), layout);
      checkBounds(layout);
    }
  });

  test(`${doc.id} matches its golden SVGs and draws in every theme`, () => {
    const check = (suffix: string, options: NetPictureOptions) => {
      const path = join(root, "pictures", `${doc.id}.${suffix}.svg`);
      assert.equal(netPicture(doc, options), read(path), `${path} is stale. Run pnpm --filter @grooph/core run golden:write`);
    };
    for (const theme of ["light", "dark"] as const) {
      check(theme, { theme });
      if (doc.blocks.some((b) => b.collapsed)) check(`${theme}.open-all`, { theme, open: "all" });
      for (const look of PICTURE_THEMES) {
        const svg = look === "paper" ? netPicture(doc, { theme }) : themed(netPicture(doc), look, theme);
        assert.match(svg, /data-picture="net"/);
        assert.doesNotMatch(svg, /NaN|undefined|var\(--gp-|color-mix/);
        for (const [, size] of svg.matchAll(/font-size="([\d.]+)"/g)) assert.ok(Number(size) >= 9);
      }
    }
    for (const p of doc.paths ?? []) check(p.id, { path: p.id, theme: "light" });
  });

  test(`${doc.id} reads as a Mermaid flowchart, with every endpoint and group`, () => {
    const source = netMermaid(doc);
    const result = readMermaidSyntax(source);
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.kind, "flowchart");
    assert.equal(result.edges.length, doc.links.length);
    assert.equal(result.nodes.length + result.boxes.length, doc.blocks.length);
    assert.match(source, /classDef \w+ fill:#[a-f0-9]+,stroke:#[a-f0-9]+/);
    assert.match(source, /class n_/);
  });
}

test("leave returns, conditions, and broadcasts out of longest paths and break unmarked cycles in order", () => {
  const blocks = ["a", "b", "c", "late"].map((id) => block(id));
  const chain = [link("a", "b"), link("b", "c"), link("late", "c")];
  for (const extra of [[], [link("c", "a", { back: true })], [link("c", "a")], [link("c", "a", { role: "condition" })], [link("c", "a", { broadcast: true })]]) {
    const layout = layoutNet(net(blocks, [...chain, ...extra]));
    assert.deepEqual(blocks.map((b) => get(layout, b.id).rank), [0, 1, 2, 1]);
  }
  const a = layoutNet(net(blocks.slice(0, 2), [link("b", "a", { back: true })]));
  checkBounds(a);
  assert.equal(a.boxes[0]!.rank, a.boxes[1]!.rank);
  assert.ok(a.links[0]!.points.some((p) => p.x > Math.max(...a.boxes.map((b) => b.x + b.width))));
});

test("nested folds redirect to the outermost closed ancestor and join labels in document order", () => {
  const closed = layoutNet(projected);
  assert.equal(get(closed, "query"), undefined);
  assert.equal(closed.links.find((l) => l.to === "projections")!.label, "Q, K, V");
  const opened = layoutNet(projected, { open: ["projections"] });
  assert.equal(opened.frames.length, 1);
  assert.equal(opened.links.filter((l) => l.from === "sum").length, 3);
  const wrapped = { ...projected, blocks: [block("outer"), ...projected.blocks.map((b) => b.id === "projections" ? { ...b, parent: "outer" } : b)] };
  const folded = layoutNet(wrapped, { open: "all", close: ["outer"] });
  assert.equal(get(folded, "projections"), undefined);
  assert.equal(folded.links.find((l) => l.from === "sum")!.to, "outer");
  assert.equal(layoutNet(wrapped, { close: "all", open: ["outer"] }).frames.length, 1);
  const shut = layoutNet(pipeline, { close: "all" });
  assert.ok(!shut.links.some((l) => l.to === l.from));
  const open = layoutNet(pipeline);
  const frame = get(open, "classifier");
  assert.equal(open.links.find((l) => l.to === frame.id)!.points.at(-1)!.x, frame.x + frame.width);
});

test("flow follows the net, the phone override, and a group's own direction", () => {
  const doc = net([block("x"), block("y")], [link("x", "y")]);
  for (const flow of ["up", "down", "right", "left"] as const) {
    const [a, b] = layoutNet({ ...doc, flow }, { layout: "wide" }).boxes;
    assert.ok(flow === "up" ? a!.y > b!.y : flow === "down" ? a!.y < b!.y : flow === "left" ? a!.x > b!.x : a!.x < b!.x);
    assert.equal(layoutNet({ ...doc, flow }).flow, flow === "up" ? "up" : "down");
    assert.ok(netMermaid({ ...doc, flow }).includes(`flowchart ${({ up: "BT", down: "TB", right: "LR", left: "RL" })[flow]}`));
  }
  const inner = layoutNet(net([block("g", { flow: "left" }), ...doc.blocks.map((b) => ({ ...b, parent: "g" }))], doc.links));
  assert.ok(get(inner, "x").x > get(inner, "y").x);
});

test("sparse hints pin columns and ranks even on an upward arrow, and same-rank arrows enter from the side", () => {
  const pin = (id: string, rank: number, lane: number) => block(id, { place: { rank, lane } });
  const doc = net([pin("a", 1, 0), pin("b", 1, 2), pin("c", 6, 2), block("free", { place: { rank: 6 } })],
    [link("a", "b", { role: "skip" }), link("c", "b")]);
  const layout = layoutNet(doc);
  assert.equal(get(layout, "b").x, get(layout, "c").x);
  assert.deepEqual(layout.boxes.map((b) => [b.rank, b.lane]), [[1, 0], [1, 2], [6, 0], [6, 2]]);
  const b = get(layout, "b");
  assert.deepEqual(layout.links[0]!.points.at(-1), { x: b.x, y: b.y + b.height / 2 });
  checkBounds(layout);
});

test("nested skips have distinct tracks, with the longer one outside, and shapes get room", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const doc = net(ids.map((id) => block(id)), ids.slice(1).map((id, i) => link(ids[i]!, id)));
  const height = layoutNet(doc).height;
  doc.links[0]!.shape = "B × n × d_model";
  doc.links.push(link("a", "e", { role: "skip" }), link("b", "d", { role: "skip" }));
  const layout = layoutNet(doc);
  assert.ok(layout.height > height);
  assert.ok(layout.links[4]!.points[1]!.x < layout.links[5]!.points[1]!.x);
  checkBounds(layout);
});

test("the outline and description include hidden contents, partial paths, formulas, notes, and both ends of each shape", () => {
  assert.match(netOutline(projected), /\n  Query \(linear\).*width = d_k.*to Attention.*B × n × d_k/);
  assert.match(netOutlineMarkdown(projected), /\n  - Query \(linear\)/);
  assert.match(netOutline(projected), /One projection for each input/);
  const outline = netOutline(pipeline);
  assert.match(outline, /Labeled examples \(dataset\) · Training/);
  assert.match(outline, /Refine state .*× 2.*tanh.*from h_t.*B × 64/);
  assert.match(netPicture(pipeline), /<desc>[^]*tanh[^]*<\/desc>/);
  assert.equal(netOutline(projected).split("\n").length, projected.blocks.length);
  for (const name of ["netPicture", "netMermaid", "layoutNet", "netOutline"]) assert.ok(!(name in base));
});

test("the path tags on links and boxes give way to a named route, and the key is optional", () => {
  const all = netPicture(pipeline);
  assert.match(all, /data-key=""/);
  assert.ok((all.match(/>Training<\/text>/g) ?? []).length >= 8);
  assert.match(all, /Shared weights “tokens”/);
  assert.match(all, /stroke-dasharray="4 3"/);
  assert.match(all, /Stop gradient/);
  const train = netPicture(pipeline, { path: "train", legend: false, formulas: true });
  assert.doesNotMatch(train, /data-key|Shared weights/);
  assert.match(train, /data-block="request"[^>]*opacity="0.2"/);
  assert.match(train, /data-link="infer-input"[^>]*opacity="0.2"/);
  assert.match(train, />Training<\/text>/);
  assert.match(train, /<text [^>]*>h_\{t\+1\} = tanh/);
});

test("concrete values replace whole symbols, and only sinusoidal encodings use the wave", () => {
  const doc = net([block("one", { kind: "positional-encoding", repeat: "N", params: { type: "learned", width: "n" } }),
    block("two", { kind: "positional-encoding", note: "A wave" })], [link("one", "two", { shape: "B × n × n_ctx" })]);
  doc.symbols = [{ name: "N", value: "6" }, { name: "n", value: "12" }];
  const svg = netPicture(doc, { concrete: true, notes: true, legend: false });
  assert.match(svg, />× 6</);
  assert.match(svg, />type = learned · width = 12</);
  assert.match(svg, />B × 12 × n_ctx</);
  assert.match(svg, />A wave</);
  assert.equal(svg.match(/data-symbol="wave"/g)?.length, 1);
  assert.equal(svg.match(/r="2.5"/g)?.length, 1);
});

test("Mermaid and SVG escape names, preserve repeats, and show all the labels", () => {
  const doc = net([block("end", { name: 'A "quote" & <tag>', repeat: 3 }), block("next", { parent: "end" }), block("other")],
    [link("next", "other", { label: "K", shape: "B × n", role: "skip" })]);
  const source = netMermaid(doc);
  assert.match(source, /subgraph n_end\["A #quot;quote#quot; #38; #lt;tag#gt; × 3"\]/);
  assert.match(source, /n_next ==>\|"K · B × n"\| n_other/);
  assert.match(netMermaid(pipeline), /n_optimizer -\.->\|"Weights"\| n_classifier/);
  assert.match(netPicture(doc), /A &quot;quote&quot; &amp; &lt;tag&gt;/);
  assert.match(netPicture(doc), />3 ×</);
});

test("the two inputs to a join turn separately, and a folded condition keeps a parallel data dependency", () => {
  const layout = layoutNet(projected);
  const inputs = layout.links.filter((l) => l.to === "scaled");
  assert.ok(inputs[0]!.points[1]!.y + 5 < inputs[1]!.points[1]!.y);
  const folded = layoutNet(net(
    [block("in"), block("group", { collapsed: true }), block("a", { parent: "group" }), block("b", { parent: "group" })],
    [link("in", "a", { role: "condition", label: "Mask" }), link("in", "b", { label: "Values" })],
  ));
  assert.equal(get(folded, "group").rank, 1);
  assert.equal(folded.links[0]!.label, "Mask, Values");
  checkBounds(folded);
});

test("a broadcast between rising stacks reaches the side of each cross-attention block at its height", () => {
  const stacks = net([
    block("encoder"), block("out", { parent: "encoder" }),
    block("decoder"), block("first", { parent: "decoder" }), block("second", { parent: "decoder" }),
  ], [link("first", "second"), link("out", "first", { broadcast: true }), link("out", "second", { broadcast: true })]);
  const layout = layoutNet(stacks, { flow: "up" });
  assert.equal(get(layout, "encoder").rank, get(layout, "decoder").rank);
  assert.ok(get(layout, "first").y > get(layout, "second").y);
  for (const route of layout.links.filter((l) => l.broadcast)) {
    const box = get(layout, route.to);
    assert.deepEqual(route.points.at(-1), { x: box.x, y: box.y + box.height / 2 });
  }
  checkBounds(layout);
});
