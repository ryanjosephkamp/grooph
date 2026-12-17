import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { arrow, isJoin, isWave, markBounds, solids, stack, repeatLabel } from "../src/net/layout.js";
import { netColors } from "../src/net/colors.js";
import { THEME_VALUES } from "../src/picture/themes.js";
import * as base from "../src/base.js";
import {
  PICTURE_THEMES, NET_LIMITS, layoutNet, netMermaid, netOutline, netOutlineMarkdown, netPicture, parseNetText, readMermaidSyntax, themed,
  type Block, type Link, type Net, type NetLayout, type NetPictureOptions,
} from "../src/index.js";
import { fixturesDir, read, repoRoot } from "./helpers.js";

const root = join(fixturesDir, "nets");
const fixture = (id: string) => parseNetText(read(join(root, "valid", `${id}.grooph-net.json`))).net!;
const pipeline = fixture("training-pipeline");
const projected = fixture("projections-example");
const block = (id: string, extra: Partial<Block> = {}): Block => ({ id, kind: "linear", ...extra });
const link = (from: string, to: string, extra: Partial<Link> = {}): Link => ({ id: `${from}-${to}`, from, to, ...extra });
const net = (blocks: Block[], links: Link[]): Net => ({ groophNet: 0, id: "net", name: "Example", version: 1, blocks, links });
const get = (l: NetLayout, id: string) => [...l.boxes, ...l.frames].find((box) => box.id === id)!;

type Bounds = { x: number; y: number; width: number; height: number };
const overlaps = (a: Bounds, b: Bounds) => {
  const axis = (x: number, w: number, y: number, h: number) =>
    !w && !h ? Math.abs(x - y) < 1e-6 : x < y + h - 1e-6 && y < x + w - 1e-6;
  return axis(a.x, a.width, b.x, b.width) && axis(a.y, a.height, b.y, b.height);
};

function checkBounds(layout: NetLayout): void {
  const { boxes, frames, links, width, height } = layout;
  const captions = links.flatMap((l) => l.captions);
  for (const rect of [...boxes, ...frames, ...captions]) {
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height, JSON.stringify(rect));
  }
  const obstacles = [...boxes, ...frames].flatMap((box) => solids(box).map((rect, i) => ({
    ...rect, circle: !i && (isJoin(box) || isWave(box)) ? box.id : undefined,
  })));
  const marks = links.flatMap((link) => [arrow(link), markBounds(link)].flatMap((rect, index) =>
    rect ? [{ ...rect, owner: link.id, target: index === 0 ? link.to : undefined }] : []));
  const all = [...obstacles, ...captions, ...marks];
  for (const [i, a] of all.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height, JSON.stringify(a));
    for (const b of all.slice(i + 1)) {
      if ("circle" in a && a.circle && "target" in b && b.target === a.circle) continue;
      assert.ok(!overlaps(a, b), JSON.stringify([a, b]));
    }
  }
  const lines: (Bounds & { id: string; bus: boolean; to: string })[] = [];
  const parent = new Map([...boxes, ...frames].map((b) => [b.id, b.block.parent]));
  function inside(id: string, frame: string): boolean {
    return id === frame || (!!parent.get(id) && inside(parent.get(id)!, frame));
  }
  for (const { id, from, to, points, bus } of links) {
    assert.ok(points.length >= 2, id);
    for (const [i, p] of points.entries()) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height, id);
      if (!i) continue;
      const a = points[i - 1]!;
      assert.ok(a.x === p.x || a.y === p.y, id);
      const line = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), width: Math.abs(a.x - p.x), height: Math.abs(a.y - p.y) };
      const parallel = (b: Bounds) => !!line.width === !!b.width && overlaps(line, b);
      for (const f of frames) {
        if (!inside(from, f.id) && !inside(to, f.id)) assert.ok(!overlaps(line, f), id + " enters " + f.id);
        for (const border of [{ ...f, width: 0 }, { ...f, width: 0, x: f.x + f.width },
          { ...f, height: 0 }, { ...f, height: 0, y: f.y + f.height }]) {
          assert.ok(!parallel(border), id + " follows " + f.id + " border");
        }
      }
      for (const other of lines) {
        if ((bus || other.bus) && to === other.to) continue;
        assert.ok(!parallel(other), id + " overlaps " + other.id);
      }
      lines.push({ ...line, id, to, bus: !!bus });
      for (const b of all) {
        if ("owner" in b && b.owner === id) continue;
        if ("circle" in b && b.circle) {
          const dx = Math.max(0, Math.abs(b.x + 11 - line.x - line.width / 2) - line.width / 2);
          const dy = Math.max(0, Math.abs(b.y + 11 - line.y - line.height / 2) - line.height / 2);
          assert.ok(Math.hypot(dx, dy) >= 11 - 1e-6, id + " crosses " + b.circle);
        } else assert.ok(!overlaps(line, b), `${id} crosses ${JSON.stringify(b)}`);
      }
    }
  }
}

for (const file of readdirSync(join(root, "valid")).filter((f) => f.endsWith(".grooph-net.json")).sort()) {
  const doc = fixture(file.split(".")[0]!);
  test(`${doc.id} fits, repeats its geometry, and keeps lines clear of words and boxes`, () => {
    const bounds: Record<string, number> = { "encoder-decoder": 760, "training-pipeline": 510, "u-shape": 750 };
    assert.ok(layoutNet(doc).width <= (bounds[doc.id] ?? 400));
    for (const layoutName of ["phone", "wide"] as const) for (const opt of [{}, { open: "all" }, { close: "all" }, { formulas: true, notes: true, open: "all" }] as const) {
      const options = { ...opt, layout: layoutName };
      const layout = layoutNet(doc, options);
      assert.deepEqual(layoutNet(doc, options), layout);
      checkBounds(layout);
      checkCaptionDistances(layout);
    }
  });

  test(`${doc.id} matches its golden SVGs and draws in every theme`, () => {
    const check = (suffix: string, options: NetPictureOptions) => {
      const path = join(root, "pictures", `${doc.id}.${suffix}.svg`);
      assert.equal(netPicture(doc, options), read(path), `${path} is stale. Run pnpm --filter @grooph/core run golden:write`);
    };
    for (const theme of ["light", "dark"] as const) {
      check(theme, { theme });
      check(`${theme}.wide`, { theme, layout: "wide" });
      if (doc.blocks.some((b) => b.collapsed)) check(`${theme}.open-all`, { theme, open: "all" });
      for (const look of PICTURE_THEMES) {
        const svg = look === "paper" ? netPicture(doc, { theme }) : themed(netPicture(doc), look, theme);
        assert.match(svg, /data-picture="net"/);
        assert.doesNotMatch(svg, /NaN|undefined|var\(--gp-|color-mix/);
        for (const [, size] of svg.matchAll(/<text [^>]*font-size="([\d.]+)"/g)) assert.ok([17, 11, 10.5, 10, 9.5, 9].includes(Number(size)), size);
        assert.doesNotMatch(svg, /<path [^>]*transform=/);
        if (["ink", "blueprint", "transit"].includes(look)) assert.match(svg, /\[data-block\][^{]*rect\[data-card\][^{]*\{rx:/);
        if (look === "chalk") assert.match(svg, /filterUnits="userSpaceOnUse"/);
      }
    }
    for (const p of doc.paths ?? []) check(p.id, { path: p.id, theme: "light" });
  });

  test(`${doc.id} reads as a Mermaid flowchart, with every endpoint and group`, () => {
    const source = netMermaid(doc);
    const result = readMermaidSyntax(source);
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.kind, "flowchart");
    const id = (s: string) => "n_" + s.replaceAll("-", "_");
    assert.deepEqual(result.edges.map((e) => e.from + ":" + e.to).sort(), doc.links.map((l) => id(l.from) + ":" + id(l.to)).sort());
    const stack: string[] = [];
    const parents = new Map(doc.blocks.map((b) => [id(b.id), b.parent && id(b.parent)]));
    function ancestors(s: string): string[] {
      const path: string[] = [];
      for (let p = parents.get(s); p; p = parents.get(p)) path.unshift(p);
      return path;
    }
    for (const line of source.split("\n").map((s) => s.trim())) {
      if (line === "end") stack.pop();
      const group = /^subgraph (\w+)/.exec(line);
      const node = /^(n_\w+)\(/.exec(line);
      if (node || group) assert.deepEqual(stack, ancestors((node ?? group)![1]!));
      if (group) stack.push(group[1]!);
      const edge = /^(n_\w+) .* (n_\w+)$/.exec(line);
      if (edge) assert.deepEqual(stack, ancestors(edge[1]!).filter((p) => ancestors(edge[2]!).includes(p)), line);
    }
    for (const group of result.boxes) {
      const block = doc.blocks.find((b) => id(b.id) === group)!;
      if (block.flow) {
        const lines = source.split("\n").map((s) => s.trim());
        const start = lines.findIndex((line) => line.startsWith("subgraph " + group + "["));
        assert.equal(lines[start + 1], "direction " + ({ up: "BT", down: "TB", right: "LR", left: "RL" })[block.flow]);
      }
      for (const line of source.split("\n")) {
        const classes = /^class (\S+) /.exec(line.trim());
        if (classes) assert.ok(!classes[1]!.split(",").includes(group));
      }
    }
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
  const permuted = net([blocks[2]!, blocks[0]!, blocks[1]!], [chain[0]!, chain[1]!, link("c", "a")]);
  const cycle = layoutNet(permuted);
  assert.deepEqual(cycle, layoutNet(permuted));
  assert.deepEqual(cycle.boxes.map((b) => [b.id, b.rank]), [["c", 0], ["a", 1], ["b", 2]]);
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
  assert.ok(all.includes(">Training</text>"));
  const tagged = { ...net([block("a"), block("b"), block("c", { paths: ["train"] })],
    [link("a", "b", { paths: ["train"] }), link("b", "c", { paths: ["train"] })]), paths: pipeline.paths };
  const body = (path?: string) => netPicture(tagged, { path }).split("data-key")[0]!.split("data-net-shapes")[1]!;
  assert.deepEqual(layoutNet(tagged).links.map((l) => l.tag), ["Training", ""]);
  assert.equal(body().match(/>Training</g)?.length, 2);
  assert.doesNotMatch(body("train"), />Training</);
  assert.ok(layoutNet(tagged, { path: "train" }).links.every((l) => !l.tag));
  const key = netPicture(pipeline, { path: "train" }).split('data-key=""')[1]!;
  assert.doesNotMatch(key, />Training<|>Inference<|data-path=/);
  assert.match(all, />Class scores</);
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
  assert.deepEqual(folded.links.map((l) => l.label), ["Mask", "Values"]);
  checkBounds(folded);
});

test("a broadcast between rising stacks reaches the side of each cross-attention block at its height", () => {
  const stacks = fixture("encoder-decoder");
  const layout = layoutNet(stacks);
  assert.equal(get(layout, "encoder").rank, get(layout, "decoder").rank);
  assert.ok(get(layout, "decoder").x > get(layout, "encoder").x);
  const linear = get(layout, "linear");
  const exit = get(layout, "target-norm-2");
  assert.ok(Math.abs(exit.x + exit.width / 2 - linear.x - linear.width / 2) < 10);
  assert.equal(layout.links.filter((l) => l.broadcast).length, 1);
  for (const route of layout.links.filter((l) => l.broadcast)) {
    const box = get(layout, route.to);
    assert.deepEqual(route.points.at(-1), { x: box.x, y: box.y + box.height / 2 });
  }
  checkBounds(layout);
});

test("self-links, distinct pairs, and late feeder chains survive layout", () => {
  const layout = layoutNet(fixture("loops-and-pairs"));
  const loop = layout.links.find((l) => l.from === l.to)!;
  assert.ok(loop.points.length >= 4 && loop.captions[0]!.text === "t = T … 1");
  assert.equal(layout.links.filter((l) => l.to === "draw").length, 2);
  assert.deepEqual(["u", "v", "target"].map((id) => get(layout, id).rank), [2, 3, 4]);
  for (const extra of [{ role: "condition" }, { broadcast: true }] as const) {
    const doc = net([block("a"), block("b", { place: { rank: 5 } }), block("c", { place: { rank: 2 } })], [link("a", "b"), link("a", "c", extra)]);
    assert.equal(get(layoutNet(doc), "a").rank, 1);
  }
});

test("folds preserve link semantics and deduplicate substituted shapes", () => {
  const doc = net([block("g", { collapsed: true }), block("a", { parent: "g" }), block("b", { parent: "g" }), block("y")],
    [{ role: "skip" }, { shape: "d_k" }, { shape: "64", role: "data" }, { back: true }, { broadcast: true }, { stopGradient: true },
      { paths: ["x", "z"] }, { paths: ["z", "x"] }, { paths: ["x"] }].map((extra, i) =>
      link(i % 2 ? "a" : "b", "y", { ...extra, id: "l" + i } as Link)));
  doc.symbols = [{ name: "d_k", value: "64" }];
  doc.paths = ["x", "y-path", "z"].map((id) => ({ id, name: id }));
  const { links } = layoutNet(doc, { concrete: true });
  assert.deepEqual(links.map((l) => l.ids.length), [1, 2, 1, 1, 1, 2, 1]);
  assert.equal(links[1]!.shape, "64");
  assert.equal(links.at(-1)!.tag, "x");
  assert.equal(layoutNet(doc, { open: "all" }).links.length, doc.links.length);
});

test("circle ports meet the rim, including an annotated join and a short wave", () => {
  for (const count of [2, 3, 8]) {
    const nodes = Array.from({ length: count }, (_, i) => block("input-" + i));
    const doc = net([...nodes, block("j", { kind: "concat", name: "Combined", params: { axis: 1 }, note: "Join", formula: "x", paths: ["a"] }),
      block("w", { kind: "positional-encoding", name: "Pos" })], [...nodes.map((b) => link(b.id, "j")), link("j", "w")]);
    const layout = layoutNet(doc, { formulas: true, notes: true });
    for (const id of ["j", "w"]) {
      const box = get(layout, id);
      assert.equal(box.width, 22);
      const tips = layout.links.filter((l) => l.to === id && !l.bus).map((l) => l.points.at(-1)!);
      assert.ok(tips.length > 0);
      for (const tip of tips) assert.ok(Math.abs(Math.hypot(tip.x - box.x - 11, tip.y - box.y - 11) - 11) < 1e-6);
    }
    if (count > 3) {
      const trunk = layout.links.find((l) => l.to === "j" && !l.bus)!;
      const last = trunk.points.at(-1)!, start = trunk.points.at(-2)!;
      assert.equal(layout.links.filter((l) => l.bus).length, count - 1);
      for (const l of layout.links.filter((l) => l.bus)) {
        const p = l.points.at(-1)!;
        assert.equal(p.x, last.x);
        assert.ok(start.y <= p.y && p.y <= last.y - 8, "The bus must meet the shaft behind the arrowhead.");
      }
    }
    assert.match(netPicture(doc), />Combined</);
    checkBounds(layout);
  }
});

test("themed lines keep their tips, slashes, and distinct dashes", () => {
  const doc = fixture("loops-and-pairs");
  for (const theme of PICTURE_THEMES) for (const form of ["auto", "light", "dark"] as const) {
    const svg = theme === "paper" ? netPicture(doc, { theme: form }) : themed(netPicture(doc), theme, form);
    assert.match(svg, /data-stop-gradient/);
    const css = /<style>([^]*?)<\/style>/.exec(svg)?.[1] ?? "";
    const line = Number(/path\[fill="none"\]\{stroke-width:([\d.]+)/.exec(css)?.[1] ?? 1.4);
    const tips = [...svg.matchAll(/<path d="M0 0L-([\d.]+) ([\d.]+)L-[\d.]+ -[\d.]+Z"/g)];
    assert.equal(tips.length, doc.links.length);
    for (const [, length, half] of tips) assert.ok(Math.min(Number(length), 2 * Number(half)) >= line * 2.5);
    const patterns = new Map([...css.matchAll(/path\[stroke-dasharray="([^"]+)"\]\{stroke-dasharray:([^;}]+)/g)].map((m) => [m[1], m[2]]));
    const effective = ["1.5 3", "5 3", "9 3 2 3"].map((d) => {
      assert.ok(svg.includes('stroke-dasharray="' + d + '"'));
      return patterns.get(d) ?? d;
    });
    assert.deepEqual(effective, theme === "transit" ? [".1 8", "10 5", "15 5 3 5"] :
      ["1.5 3", theme === "ink" ? "3.5 2.5" : "5 3", "9 3 2 3"]);
    if (theme === "transit") {
      assert.equal(line, 4.5);
      assert.doesNotMatch(css, /!important|transform:scale/);
      assert.match(svg, /data-stop-gradient=""[^>]*><path [^>]*stroke-width="([6-9])/);
      assert.match(svg.split("data-key")[1]!, /data-edge=/);
    }
    if (theme === "transit" || theme === "blueprint") assert.match(css, /\[data-block\] rect\[data-card\]\[rx="8"\]/);
  }
});

test("family swatches keep a clear separation in both forms and the key omits neutral families", () => {
  const kinds = ["embedding", "attention", "linear", "norm", "activation", "sample", "model", "block"] as const;
  const doc = net(kinds.map((kind) => block(kind, { kind })), [link("embedding", "attention")]);
  for (const theme of PICTURE_THEMES) for (const form of ["light", "dark"] as const) {
    const key = (theme === "paper" ? netPicture(doc, { theme: form }) : themed(netPicture(doc), theme, form)).split('data-key=""')[1]!;
    assert.doesNotMatch(key, />Plain<|>Data</);
    const colors = [...key.matchAll(/<rect [^>]*width="11"[^>]+fill:#([a-f0-9]{6})/gi)].map((m) => m[1]!.match(/../g)!.map((c) => parseInt(c, 16)));
    if (theme === "ink") {
      assert.equal(colors.length, 0);
      const p = netColors(THEME_VALUES.ink, form);
      for (const token of ["ink-3", "check", "warning", "ok", "loop-0", "loop-1", "loop-2", "loop-3"] as const) assert.equal(p[token], p.ink);
      assert.ok(Math.abs(parseInt(p.bg.slice(1, 3), 16) - parseInt(p.ink.slice(1, 3), 16)) >= 230);
      continue;
    }
    assert.equal(colors.length, 7);
    if (theme !== "paper") {
      const p = netColors(THEME_VALUES[theme], form);
      for (const value of [p.accent, p["ink-3"], p.route].filter(Boolean)) {
        const rgb = value!.slice(1).match(/../g)!.map((c) => parseInt(c, 16));
        for (const a of colors) assert.ok(Math.hypot(...a.map((n, j) => n - rgb[j]!)) >=
          (theme === "blueprint" && form === "dark" && value === p["ink-3"] ? 60 : 40), [theme, form, value, a].join(" "));
      }
    }
    for (const [i, a] of colors.entries()) for (const b of colors.slice(i + 1)) {
      assert.ok(Math.hypot(...a.map((n, j) => n - b[j]!)) >= 40, [theme, form, a, b].join(" "));
    }
  }
});

test("the key explains visible marks, hidden weight ties, and symbols", () => {
  const key = (doc: Net) => netPicture(doc).split('data-key=""')[1]!;
  assert.match(key(fixture("loops-and-pairs")).replace(/<[^>]+>/g, " "), /Projection, Context\s+projection/);
  assert.match(key(fixture("tiny-mlp")), /B: examples in a batch/);
  assert.match(key(projected), /d_k = 64: width of each key/);
  assert.match(key(pipeline), />Broadcast</);
  assert.match(netPicture(pipeline).split("data-key")[0]!, /data-broadcast/);
  assert.doesNotMatch(key(pipeline), />Return</);
  assert.match(key(pipeline), /data-path="train".*data-path="infer"/);
});

test("Mermaid keeps pipes in labels, styles updates and gradients, and names omissions", () => {
  const doc = net([block("x", { name: "p(z|x)" }), block("y"), block("z")], [link("x", "y", { label: "p(z|x)", role: "gradient" }), link("y", "z", { role: "update" })]);
  const source = netMermaid({ ...doc, flow: "left" });
  assert.match(source, /broadcast.*stopGradient.*parallel/);
  assert.match(source, /flowchart RL/);
  assert.match(source, /n_x -\.->\|"p\(z#124;x\)"\| n_y/);
  assert.match(source, /n_y -\.-> n_z/);
  const parsed = readMermaidSyntax(source);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.edges[0], { from: "n_x", to: "n_y", label: "p(z|x)" });
});

test("params and the default data role have one spelling, and descriptions follow concrete values", () => {
  const doc = net([block("x", { name: "x_0~", params: { z: 1, a: "n" } }), block("y")], [link("x", "y", { shape: "n" })]);
  doc.symbols = [{ name: "n", value: "42" }];
  const before = netPicture(doc);
  doc.blocks[0]!.params = { a: "n", z: 1 };
  doc.links[0]!.role = "data";
  assert.equal(netPicture(doc), before);
  assert.match(netOutlineMarkdown(doc), /x\\_0\\~/);
  assert.match(netPicture(doc, { concrete: true }), /<desc>[^<]*a = 42[^<]*to Linear \(42\)/);
});

test("a recessed port can get around a full row of obstacles on either side of its column", () => {
  const doc = net([block("group"), block("start", { parent: "group", place: { rank: 0, lane: 1 } }),
    ...[0, 1, 2].map((lane) => block("wall-" + lane, { parent: "group", place: { rank: 1, lane } })),
    block("end")], [link("start", "end")]);
  const layout = layoutNet(doc);
  checkBounds(layout);
  const wall = get(layout, "wall-1");
  assert.ok(layout.links[0]!.points.some((p) => p.x < wall.x || p.x > wall.x + wall.width));
});

test("sequential skips share the middle lane's gutter, and a return stays beside its lane", () => {
  const blocks = Array.from({ length: 5 }, (_, rank) => [0, 1, 2].map((lane) =>
    block("b" + lane + rank, { place: { rank, lane } }))).flat();
  const layout = layoutNet(net(blocks, [link("b10", "b12", { role: "skip" }), link("b12", "b14", { role: "skip" }),
    link("b14", "b10", { back: true })]));
  checkBounds(layout);
  const [a, b] = layout.links;
  assert.equal(a.points[1]!.x, b.points[1]!.x);
  for (const route of layout.links) for (const p of route.points) {
    assert.ok(p.x > get(layout, "b01").x + get(layout, "b01").width && p.x < get(layout, "b21").x);
  }
});

test("stacks keep arrows outside the copies, and repeated frames put their labels on the outside", () => {
  for (const flow of ["up", "left"] as const) for (const parallel of [false, true]) {
    const doc = net([block("a"), block("b", { parallel, repeat: 3 })], [link("a", "b")]);
    const layout = layoutNet(doc, { flow, layout: "wide" });
    const b = get(layout, "b"), tip = layout.links[0]!.points.at(-1)!;
    assert.equal(flow === "up" ? tip.y - b.y - b.height : tip.x - b.x - b.width, stack(b));
  }
  const layout = layoutNet(fixture("encoder-decoder"));
  const right = get(layout, "decoder"), left = get(layout, "encoder");
  assert.ok(repeatLabel(right)!.x > right.x + right.width);
  assert.ok(repeatLabel(left)!.x < left.x);
  const rotations = [...netPicture(fixture("heads")).matchAll(/rotate\(([\d.]+) /g)];
  assert.ok(Number(rotations[0]![1]) > Number(rotations[1]![1]));
});

test("fan bends separate, the middle port stays centered, and horizontal labels get room", () => {
  const nodes = ["a", "b", "c"].map((id) => block(id));
  const doc = net([block("from"), ...nodes], nodes.map((b) => link("from", b.id, { label: "Input" })));
  const layout = layoutNet(doc);
  const start = get(layout, "from");
  assert.equal(layout.links[1]!.points[0]!.x, start.x + start.width / 2);
  assert.notEqual(layout.links[0]!.points[1]!.y, layout.links[2]!.points[1]!.y);
  const horizontal = (count: number) => {
    const layout = layoutNet(net([block("to"), ...nodes.slice(0, count)], nodes.slice(0, count).map((b) => link(b.id, "to", { label: "Features" }))), { flow: "right", layout: "wide" });
    return get(layout, "to").x - get(layout, "a").x;
  };
  assert.ok(horizontal(3) > horizontal(1));
});

test("pinned gaps account for empty lanes, and captions stay near the receiving end", () => {
  const pin = (id: string, rank: number, lane: number) => block(id, { place: { rank, lane } });
  const doc = net([pin("a", 0, 0), pin("b", 0, 2), pin("c", 1, 1)], [link("a", "b", { role: "skip", shape: "B × 64 × 568 × 568" })]);
  assert.ok(layoutNet(doc).width <= 410);
  const layout = layoutNet(pipeline);
  const ret = layout.links.find((l) => l.label === "Weights")!;
  const p = ret.points.at(-1)!, r = ret.captions[0]!;
  assert.ok(Math.hypot(p.x - r.x, p.y - r.y) < 60);
  const residual = layoutNet(fixture("residual-block"));
  assert.ok(!overlaps(residual.frames[0]!, residual.links.find((l) => l.role === "skip")!.captions[0]!));
  const wide = layoutNet(pipeline, { layout: "wide" });
  assert.ok(get(wide, "inference-features").x < get(wide, "state").x);
});

test("a folded frame fits the lock, badge, tag, count, and repeat on a single line", () => {
  const doc = net([block("fold", { weights: "tie", frozen: true, paths: ["one"], repeat: 6, collapsed: true }),
    ...Array.from({ length: 6 }, (_, i) => block("c-" + i, { parent: "fold", weights: "tie" }))], []);
  doc.paths = [{ id: "one", name: "Training" }, { id: "two", name: "Test" }];
  const svg = netPicture(doc);
  const [count, repeat] = [...svg.matchAll(/<text x="([\d.]+)"[^>]*>(?:6 inside|× 6)<\/text>/g)];
  assert.ok(Number(repeat![1]) - Number(count![1]) > 70);
});

test("a chain of conditions follows the consumer even when its blocks are listed upstream first", () => {
  const doc = net([block("u"), block("v"), block("target", { place: { rank: 4 } })],
    [link("u", "v", { role: "condition" }), link("v", "target", { role: "condition" })]);
  assert.deepEqual(layoutNet(doc).boxes.map((b) => [b.id, b.rank]), [["u", 2], ["v", 3], ["target", 4]]);
});

test("Phosphor allows for narrow letters in its monospace face and scopes its colors to nets", () => {
  const name = "i".repeat(30);
  const doc = net([block("narrow", { name })], []);
  const box = get(layoutNet(doc), "narrow");
  assert.ok(box.width >= name.length * 10.5 * 0.58 + 12);
  const svg = themed(netPicture({ ...doc, name: name.repeat(2) }), "phosphor");
  assert.ok(svg.includes('[data-look="phosphor"][data-picture="net"]'));
  assert.ok(!svg.includes(">" + name.repeat(2) + "</text>"));
});

test("the key keeps family order across folds, and the wave and skip match their marks", () => {
  const doc = fixture("encoder-decoder");
  const key = (close?: "all") => netPicture(doc, { close }).split('data-key=""')[1]!;
  const names = (svg: string) => [...svg.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map((m) => m[1]!);
  const open = names(key()), shut = names(key("all"));
  assert.deepEqual(open.filter((n) => shut.includes(n)), shut.filter((n) => open.includes(n)));
  assert.match(key(), /data-symbol="wave"[^]*?<circle [^>]*stroke:var\(--gp-loop-3\)/);
  assert.match(key(), /stroke:var\(--gp-ink\)"\/><\/g><text [^>]*>Skip</);
  assert.match(key(), /data-symbol="add"/);
  assert.match(netPicture(doc), /<title>Add<\/title>/);
});

test("the three projection inputs do not cross each other as they skirt the frame note", () => {
  const layout = layoutNet(projected, { open: ["projections"], notes: true });
  const inputs = layout.links.filter((l) => l.from === "sum").map(({ points }) =>
    points.slice(1).map((p, i) => {
      const a = points[i]!;
      return { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), width: Math.abs(a.x - p.x), height: Math.abs(a.y - p.y) };
    }));
  assert.equal(inputs.length, 3);
  assert.ok(inputs[1]![1]!.y - inputs[2]![1]!.y > 8, "Transit needs space between the turns.");
  for (const [i, segments] of inputs.entries()) for (const a of segments) {
    for (const b of inputs.slice(i + 1).flat()) assert.ok(!overlaps(a, b));
  }
});

test("a parallel head's output crosses the frame and its copies in one stroke", () => {
  const layout = layoutNet(fixture("heads"));
  const link = layout.links.find((l) => l.from === "product" && l.to === "concat")!;
  assert.equal(link.points.length, 2);
  assert.equal(link.points[0]!.x, link.points[1]!.x);
});

test("path entries in the key use the names on the tags, including when a path has a description", () => {
  const doc = structuredClone(pipeline);
  doc.paths![0]!.description = "Compare the scores with the labels.";
  const key = netPicture(doc).split('data-key=""')[1]!;
  assert.match(key, /data-path="train"[^]*?>Training<\/text><\/g>[^]*?>Compare the scores with the labels\.<\/text>/);
  assert.match(key, /data-path="infer"[^]*?>Inference<\/text><\/g>/);
  assert.doesNotMatch(key, />[12]<\/text>/);
});

function checkCaptionDistances(layout: NetLayout) {
  for (const l of layout.links) {
    for (const kind of ["label", "shape", "tag"] as const) {
      if (l[kind]) assert.ok(l.captions.some((c) => c.kind === kind), l.id + " missing " + kind);
    }
  }
  for (const l of layout.links) for (const c of l.captions) {
    const distance = ({ points }: NetLayout["links"][number]) => Math.min(...points.slice(1).map((b, i) => {
      const a = points[i]!;
      const gap = (lo: number, hi: number, x: number, y: number) => Math.max(0, Math.min(x, y) - hi, lo - Math.max(x, y));
      return Math.hypot(gap(c.x, c.x + c.width, a.x, b.x), gap(c.y, c.y + c.height, a.y, b.y));
    }));
    assert.ok(distance(l) <= 14, l.id + " detached " + c.text);
    if (c.kind === "label") {
      const tip = l.points.at(-1)!;
      const d = Math.hypot(Math.max(0, c.x - tip.x, tip.x - c.x - c.width), Math.max(0, c.y - tip.y, tip.y - c.y - c.height));
      assert.ok(d <= 45, l.id + " label is " + d + " from the tip");
    }
    for (const other of layout.links) if (other !== l) {
      assert.ok(distance(l) < distance(other), `"${c.text}" on ${l.id} looks like it belongs to ${other.id}`);
    }
  }
}

test("each Tokens caption is nearer its own line than the neighboring shafts", () => {
  const layout = layoutNet(pipeline, { layout: "wide" });
  assert.equal(layout.links.flatMap((l) => l.captions).filter((c) => c.text === "Tokens").length, 2);
  checkCaptionDistances(layout);
});

const architectures = join(fixturesDir, "..", "architectures");
for (const file of readdirSync(architectures).filter((f) => f.endsWith(".grooph-net.json"))) {
  const doc = parseNetText(read(join(architectures, file))).net!;
  test(`${doc.id} keeps the blocks, words, and arrows clear across folds`, () => {
    for (const opts of [{}, { open: "all" }, { layout: "wide", open: "all" }, { open: "all", formulas: true, notes: true }] as const) {
      const layout = layoutNet(doc, opts);
      checkBounds(layout);
      const shapes = layout.links.flatMap((l) => l.captions.filter((c) => c.kind === "shape"));
      assert.ok(!shapes.some((c) => c.text.includes(" × ")) || !shapes.some((c) => /\S×\S/.test(c.text)));
      checkCaptionDistances(layout);
    }
  });
}

test("fans enter the first circle of an open frame behind one tip, clear of its title", () => {
  const inputs = ["a", "b", "c", "d"].map((id) => block(id, { kind: "input" }));
  for (const kind of ["add", "concat", "multiply", "positional-encoding"] as const) {
    const layout = layoutNet(net([...inputs, block("group"), block("j", { kind, parent: "group" })],
      inputs.map((b) => link(b.id, "j"))));
    assert.equal(layout.links.filter((l) => l.bus).length, 3);
    checkBounds(layout);
  }
});

test("a link goes around a frame even when it could pass between its children", () => {
  const pinned = ["left", "middle", "right"].map((id, lane) => block(id, { place: { lane, rank: 0 } }));
  checkBounds(layoutNet(net([...pinned, ...["a", "b"].map((id) => block(id, { parent: "middle" }))],
    [link("a", "b"), link("left", "right")])));
});

test("repeat labels, long hops, narrow operations, and mixed circle fans leave room for tips", () => {
  const fan = Array.from({ length: 7 }, (_, i) => block("f-" + i, { place: { rank: i + 2 } }));
  const check = (doc: Net) => {
    const layout = layoutNet(doc);
    const tips = layout.links.flatMap((l) => arrow(l) ?? []);
    assert.ok(tips.length);
    for (const [i, a] of tips.entries()) for (const b of tips.slice(i + 1)) assert.ok(!overlaps(a, b));
    return layout;
  };
  const side = fan.map((b) => link(b.id, "g", { back: true }));
  const frame = check(net([block("left", { place: { rank: 0 } }), block("g", { repeat: 6, place: { rank: 0 } }),
    block("child", { parent: "g" }), ...fan], side));
  const label = repeatLabel(get(frame, "g"))!;
  for (const l of frame.links) assert.ok(!overlaps(arrow(l)!, label));
  check(net([block("g", { kind: "op", name: "f", place: { rank: 0 } }), block("gap", { place: { rank: 1 } }), ...fan],
    fan.map((b) => link(b.id, "g"))));
  const sources = fan.slice(0, 4).map(({ id }) => block(id, { place: { rank: 0 } }));
  for (const kind of ["op", "add"] as const) {
    const links = sources.map((b, i) => i === 3 && kind === "add" ? link("j", b.id) : link(b.id, "j"));
    check(net([...sources, block("j", { name: "f", kind, place: { rank: 1 } })], links));
  }
});

test("a branch stays at its earliest rank and an unpinned input precedes a negative rank", () => {
  const doc = net(["a", "short", "b", "c", "d"].map((id) => block(id)), [
    link("a", "short"), link("short", "d"), link("a", "b"), link("b", "c"), link("c", "d"),
  ]);
  assert.equal(get(layoutNet(doc), "short").rank, 1);
  const negative = net([block("a"), block("b", { place: { rank: -4 } })], [link("a", "b")]);
  assert.equal(get(layoutNet(negative), "a").rank, -5);
});

test("Mermaid keeps leaf loops and protects subgraphs and single-line labels", () => {
  const doc = net([block("g", { name: "A%%\r\nB" }), block("a", { name: "   ", parent: "g" })],
    [link("g", "g", { back: true }), link("a", "a", { back: true, label: "%%\nnext", shape: "x\ry" }),
      link("a", "g"), link("g", "a")]);
  const out = netMermaid(doc);
  assert.match(out, /subgraph n_g\["A#37;#37; B"\]/);
  assert.match(out, /n_a\("Linear"\)/);
  assert.match(out, /n_a -\.->\|"#37;#37; next · x y"\| n_a/);
  assert.doesNotMatch(out, /^\s*n_g |^\s*n_a .* n_g$/m);
});

test("concrete values preserve empty symbols and decomposed letters", () => {
  const doc = net([block("a", { repeat: "N" }), block("b")], [link("a", "b", { shape: "α × α\u0304" })]);
  doc.symbols = [{ name: "N", value: "" }, { name: "α", value: "2" }];
  const layout = layoutNet(doc, { concrete: true });
  assert.equal(get(layout, "a").repeat, "N");
  assert.equal(layout.links[0]!.shape, "2 × α\u0304");
});

test("a fold reports trained weights through arbitrary nesting", () => {
  const doc = net([block("g", { kind: "block", collapsed: true }), block("h", { kind: "op", parent: "g" }),
    block("leaf", { parent: "h" })], []);
  assert.match(netPicture(doc), /r="2.5".*Trained weights/);
  doc.blocks[2]!.kind = "input";
  assert.doesNotMatch(netPicture(doc), /r="2.5"|Trained weights/);
});

test("inactive circle copies and key items follow the selected path", () => {
  const doc = net([block("a", { kind: "add", repeat: 3, paths: ["train"] }), block("b", { kind: "loss", paths: ["train"] }),
    block("c", { kind: "linear" })], [link("b", "a", { paths: ["train"], role: "update" })]);
  const svg = netPicture(doc, { path: "infer" });
  assert.match(svg, /<g opacity="0.2"><circle/);
  assert.doesNotMatch(svg.split("data-key")[1]!, /Pipeline|Add|Update/);
});

test("the key separates paths, orders lines, explains marked data, and skips empty rows", () => {
  const doc = net([block("a", { kind: "input" }), block("b", { kind: "output" })], [link("a", "b")]);
  const key = () => netPicture(doc).split('data-key=""')[1]!;
  assert.doesNotMatch(netPicture(doc), /data-key/);
  doc.paths = [{ id: "p", name: "Path", description: "A long description ".repeat(10) }];
  const rule = Number(/<rect [^>]*y="([\d.]+)"/.exec(key())![1]);
  assert.equal(Number(/data-path="p" transform="translate\(17 ([\d.]+)/.exec(key())![1]) - rule, 19);
  for (const mark of ["broadcast", "stopGradient"] as const) {
    doc.links = [link("a", "b", { [mark]: true })];
    assert.match(key(), />Data</);
    doc.links.unshift(link("b", "a", { role: "update", back: true }));
    assert.match(key(), />Data<.*>Update</);
  }
});

test("Ink moves the key, symbols, and credit together and removes a swatch-only key", () => {
  const doc = net([block("a", { kind: "activation" })], []);
  doc.symbols = [{ name: "N", meaning: "copies" }];
  const svg = () => themed(netPicture(doc), "ink", "light");
  assert.doesNotMatch(svg(), /data-key/);
  doc.blocks[0]!.kind = "linear";
  assert.match(svg(), /translate\(0 -21\).*data-key.*Trained weights.*N: copies<\/text><\/g><\/svg>/);
});

const drawing = (id: string, options: NetPictureOptions = {}) =>
  layoutNet(parseNetText(read(join(architectures, id + ".grooph-net.json"))).net!, options);
const route = (layout: NetLayout, id: string) => layout.links.find((l) => l.ids.includes(id))!;
const expanded = { open: "all", layout: "wide" } as const;

test("single columns stay straight across frame boundaries and concrete dimensions", () => {
  const straight = (l: NetLayout, ...ids: string[]) => {
    for (const id of ids) assert.equal(route(l, id).points.length, 2, id);
  };
  for (const options of [{}, { concrete: true }, expanded]) {
    straight(drawing("transformer", options), "enc-add-to-enc-input", "dec-add-to-dec-input", "softmax-to-probabilities");
    straight(drawing("cnn-classifier", options), "image-to-conv-1");
    straight(drawing("gpt-decoder", options), "mlp-add-to-final-norm", "final-norm-to-lm-head");
  }
  straight(drawing("rag-pipeline"), "doc-embedding-to-store");
  const resnet = drawing("resnet-block", expanded);
  for (const l of resnet.links.filter((l) => l.from.endsWith("-input") || l.to.endsWith("-output"))) assert.equal(l.points.length, 2);
  assert.equal(get(resnet, "downsample-projection").rank, get(resnet, "downsample-conv-1").rank);
});

test("broadcast forks sit between stacks and the bottom of the U spans the two arms", () => {
  const t = drawing("transformer", expanded);
  const encoder = get(t, "enc-layer"), decoder = get(t, "dec-layer");
  assert.equal(encoder.y + encoder.height, decoder.y + decoder.height);
  for (const l of t.links.filter((l) => l.broadcast)) {
    assert.ok(l.mark && l.mark.x > encoder.x + encoder.width && l.mark.x < decoder.x);
  }
  const u = drawing("unet", expanded);
  const left = get(u, "down-1"), right = get(u, "up-1"), base = get(u, "bottom");
  assert.ok(base.x < left.x + left.width && base.x + base.width > right.x);
  for (const l of u.links.filter((l) => l.from.endsWith("-crop"))) assert.ok(l.points.length <= 4);
});

test("loop shapes follow their long shaft and optimizer returns leave in track order", () => {
  for (const options of [{}, expanded]) {
    for (const [id, edge] of [["gpt-decoder", "append-to-tokens"], ["transformer", "append-to-shifted-outputs"]] as const) {
      const l = route(drawing(id, options), edge);
      const c = l.captions.find((c) => c.kind === "shape")!;
      const ys = l.points.map((p) => p.y);
      const portion = (c.y - Math.min(...ys)) / (Math.max(...ys) - Math.min(...ys));
      assert.ok(portion > 0.15 && portion < 0.85);
    }
    const [inner, outer] = drawing("vae", options).links.filter((l) => l.role === "update")
      .map((l) => ({ x: Math.max(...l.points.map((p) => p.x)), y: l.points[0]!.y })).sort((a, b) => a.x - b.x);
    assert.ok(inner!.x < outer!.x && inner!.y < outer!.y);
    const d = drawing("diffusion-loop", options);
    const state = get(d, "state");
    assert.ok(get(d, "optimizer").x < get(d, "unet").x && get(d, "unet").x < state.x);
    assert.ok(route(d, "reverse-to-state").captions.find((c) => c.kind === "label")!.x > state.x + state.width / 2);
  }
});

test("an explicit data role follows the same projection branch as the default", () => {
  const doc = parseNetText(read(join(architectures, "resnet-block.grooph-net.json"))).net!;
  const paths = () => layoutNet(doc, expanded).links.map((l) => l.points);
  const implicit = paths();
  for (const link of doc.links) link.role ??= "data";
  assert.deepEqual(paths(), implicit);
});

test("paired waves only reorder their own joins and respect pinned lanes", () => {
  const blocks = ["a", "b", "c", "d"].map((id, lane) =>
    block(id, { kind: lane < 2 ? "positional-encoding" : "add", place: { rank: 0 } }));
  const doc = net(blocks, [link("a", "b"), link("b", "c"), link("c", "d")]);
  const ids = blocks.map((b) => b.id);
  assert.deepEqual(layoutNet(doc).boxes.map((b) => b.id).sort(), ids);
  blocks.forEach((b, lane) => { b.place!.lane = lane; });
  doc.links = [link("a", "c"), link("b", "d")];
  assert.deepEqual(layoutNet(doc).boxes.map((b) => b.id), ids);
});

test("a horizontal fan leaves space for the label and shape on every input", () => {
  for (const flow of ["right", "left"] as const) for (const count of [3, 4, 6]) {
    const inputs = Array.from({ length: count }, (_, i) => block("input-" + i));
    const links = inputs.map((b) => link(b.id, "out", { label: "Long name for encoder features", shape: "B × 512 × 20 × 20" }));
    const l = layoutNet(net([...inputs, block("out", { kind: "output" })], links), { flow, layout: "wide" });
    checkBounds(l);
    checkCaptionDistances(l);
  }
});

test("the outline follows the data through pinned rows and starts with the primary input", () => {
  const architecture = (id: string) => parseNetText(read(join(repoRoot, "architectures", id + ".grooph-net.json"))).net!;
  const unet = netOutline(architecture("unet")).split("\n");
  assert.match(unet[0]!, /^Input image /);
  assert.match(unet.at(-1)!, /^Segmentation /);
  const transformer = architecture("transformer");
  assert.match(netOutline(transformer), /^Inputs \(input\)/);
  assert.match(netOutlineMarkdown(architecture("vae"), { concrete: true }), /B × 20/);
  const layout = layoutNet(transformer, { layout: "phone" });
  const scores = layout.boxes.find((b) => b.id === "probabilities")!;
  const update = layout.links.find((l) => l.role === "update" && l.points[1]!.x > l.points[0]!.x)!;
  assert.ok(scores.x - update.points[1]!.x >= 6);
});

test("a screen can omit the printed heading and use a short description without affecting exports", () => {
  const doc = net([block("a")], []);
  const options = { title: false, legend: false, summary: "Use <Outline>" };
  const svg = themed(netPicture(doc, options), "blueprint", "dark");
  assert.match(svg, /<title>Example<\/title><desc>Use &lt;Outline&gt;<\/desc>/);
  assert.doesNotMatch(svg, /<text [^>]*>Example<|data-key=/);
  assert.match(netPicture(doc), /<text [^>]*>Example</);
});

test("draw and export a folded net at both list limits", () => {
  const blocks = [block("left", { collapsed: true }), block("right", { collapsed: true })];
  const half = (NET_LIMITS.blocks - 2) / 2;
  for (let i = 0; i < half; i++) blocks.push(block("a" + i, { parent: "left" }), block("b" + i, { parent: "right" }));
  const links = Array.from({ length: NET_LIMITS.links }, (_, i) =>
    link("a" + (i % half), "b" + ((i + Math.floor(i / half)) % half), { id: "l" + i }));
  const doc = net(blocks, links);
  assert.equal(layoutNet(doc).links[0]!.ids.length, NET_LIMITS.links);
  const svg = netPicture(doc);
  assert.match(svg, /data-link="l0"/);
  assert.equal(netOutlineMarkdown(doc).trim().split("\n").length, NET_LIMITS.blocks + 2);
});
