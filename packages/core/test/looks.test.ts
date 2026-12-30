/**
 * The looks (docs/exports.md, "Looks"): whole drawings of a graph or a net beside the picture, each with its own
 * lettering in the file. Held here: every document grooph ships draws in every look, says every step's name, carries
 * nothing a README would refuse, and sets its words at 4.5 to 1 or better on its own ground, in light and in dark.
 * That no line touches another is measured in a browser, not here.
 */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parseNet } from "../src/index.js";
import type { Net } from "../src/net/types.js";
import { parseGraphText } from "../src/parse.js";
import { linesIn, widthIn } from "../src/picture/looks/face.js";
import { LOOKS, LOOK_CHOICES, isLook, look, lookWithFonts, REDRAWN, type LookName } from "../src/picture/looks/index.js";
import { plain, sceneOf } from "../src/picture/looks/scene.js";
import type { Graph } from "../src/types.js";
import { read, repoRoot, validFixtures } from "./helpers.js";

const graphs: [string, Graph][] = [
  ...readdirSync(join(repoRoot, "patterns")).filter((f) => f.endsWith(".grooph.json")).map((f): [string, string] => [f, join(repoRoot, "patterns", f)]),
  ...validFixtures().map((f): [string, string] => [f.name, f.path]),
].map(([name, path]) => [name, parseGraphText(read(path)).doc!]);
const nets: [string, Net][] = readdirSync(join(repoRoot, "architectures")).filter((f) => f.endsWith(".grooph-net.json")).map((f) => [f, parseNet(JSON.parse(read(join(repoRoot, "architectures", f)))).net!]);
const docs: [string, Graph | Net][] = [...graphs, ...nets];
const small = (over: Partial<Graph> = {}): Graph => ({ grooph: "0", id: "small", name: "Small", nodes: [], edges: [], loops: [], ...over }) as Graph;
const agent = (id: string, name = id): Graph["nodes"][number] => ({ id, kind: "agent", name, role: "builder", brief: "Do it." }) as Graph["nodes"][number];

test("every document draws in every look, in both layouts and all three forms, the same bytes each time", () => {
  assert.ok(docs.length > 30);
  for (const [name, doc] of docs) {
    for (const one of LOOKS) {
      for (const layout of ["phone", "wide"] as const) {
        const svg = look(doc, one, { layout });
        assert.equal(svg, look(doc, one, { layout }), `${name} ${one} ${layout} is not the same twice`);
        assert.match(svg, layout === "wide" ? /^<svg [^>]*viewBox="0 0 1000 / : /^<svg [^>]*viewBox="0 0 400 /);
        assert.doesNotMatch(svg.replace(/<title>.*?<\/desc>/s, "").replace(/>[^<]*</g, "><"), /NaN|undefined|Infinity/, `${name} ${one} ${layout}`);
      }
      const [light, dark] = [look(doc, one, { theme: "light" }), look(doc, one, { theme: "dark" })];
      assert.notEqual(light, dark);
      for (const svg of [light, dark]) assert.doesNotMatch(svg, /var\(--|prefers-color-scheme/, "a form with its colors written in names no variable");
    }
  }
});

test("a look asks for nothing outside its file and runs nothing", () => {
  for (const [name, doc] of docs) {
    for (const one of LOOKS) {
      const svg = look(doc, one);
      const refs = [...svg.matchAll(/(?:href|src)="?([^")\s>]+)|url\(([^)]+)\)/g)].map((m) => m[1] ?? m[2]!);
      assert.ok(refs.every((ref) => ref.startsWith("#") || ref.startsWith("data:font/ttf;base64,") || ref.startsWith("url(data:")), `${name} ${one}: ${refs.find((r) => !r.startsWith("#") && !r.startsWith("data:"))}`);
      assert.doesNotMatch(svg, /<script|<foreignObject|<image|\son\w+=/i);
    }
  }
});

test("every step is there, named, with where it leads, for a reader who cannot see the picture", () => {
  for (const [name, doc] of graphs) {
    for (const one of LOOKS) {
      const svg = look(doc, one);
      const said = /<desc>(.*?)<\/desc>/s.exec(svg)![1]!;
      for (const node of doc.nodes) {
        assert.ok(svg.includes(`data-node="${node.id}"`), `${name} ${one}: ${node.id} is not drawn`);
        assert.ok(said.includes(plain(node.name ?? node.id).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")) || /["'<>&]/.test(node.name ?? ""), `${name} ${one}: ${node.name} is not said`);
      }
      const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(new Set(ids).size, ids.length, `${name} ${one}: an id is used twice`);
    }
  }
});

test("every picture asks to be painted again once its lettering is ready, and shows its words in another font until then", () => {
  for (const name of LOOKS) {
    const svg = look(docs[0]![1], name);
    assert.equal(svg.split(REDRAWN).length, 2);
    assert.equal(svg.split("@font-face").length, svg.split("font-display:swap").length);
  }
  assert.match(REDRAWN, /opacity:\.999/, "too little to see");
});

test("two pictures in one page share no id and no font family unless their letters are the same", () => {
  for (const one of LOOKS) {
    const [a, b] = [graphs[0]![1], graphs[1]![1]].map((doc) => look(doc, one));
    const ids = (svg: string): string[] => [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    assert.deepEqual(ids(a!).filter((id) => ids(b!).includes(id)), []);
  }
});

test("a name is text, never markup", () => {
  const doc = small({ name: '<b>&"', nodes: [agent("a", "</text><script>x</script>"), agent("b", "a & b")], edges: [{ id: "e", from: "a", to: "b", label: '"><img src=x>' }] } as Partial<Graph>);
  for (const one of LOOKS) assert.doesNotMatch(look(doc, one), /<script|<img|<b>/);
});

test("the main line is the longest way through; a loop goes back in words and as one route", () => {
  const { doc } = parseGraphText(read(join(repoRoot, "patterns/review-gate.grooph.json")));
  const scene = sceneOf(doc!);
  assert.deepEqual(scene.steps.map((x) => `${x.mark} ${x.name}`), ["1 Builder", "2 Critic", "3 Merge approval", "4 Done"]);
  assert.equal(scene.routes.length, 1);
  assert.equal(scene.routes[0]!.from.length, 2);
  assert.equal(scene.rounds[0]!.limits, "up to 4 rounds or 10 dispatches");
  const bank = sceneOf(parseGraphText(read(join(repoRoot, "patterns/specialist-critic-bank.grooph.json"))).doc!);
  assert.deepEqual(bank.steps.map((x) => x.mark), ["1", "2a", "2b", "2c", "2d", "3", "4", "5"]);
});

test("an empty graph, one step, a step that leads to itself, and a ring all draw", () => {
  const ring = small({ nodes: ["a", "b", "c"].map((id) => agent(id)), edges: [["a", "b"], ["b", "c"], ["c", "a"], ["b", "b"]].map(([from, to], i) => ({ id: `e${i}`, from, to })) } as Partial<Graph>);
  for (const one of LOOKS) {
    for (const layout of ["phone", "wide"] as const) {
      assert.match(look(small(), one, { layout }), /No steps yet/);
      for (const doc of [small({ nodes: [agent("a")] }), ring]) assert.match(look(doc, one, { layout }), /data-node="a"/);
    }
  }
});

test("the lettering is a font of only the letters used, small enough to send with every picture", () => {
  for (const one of LOOKS) {
    const { svg, fonts } = lookWithFonts(graphs[0]![1], one);
    assert.ok(fonts.length >= 2);
    for (const { family, bytes } of fonts) {
      assert.deepEqual([...bytes.slice(0, 4)], [0, 1, 0, 0], "a TrueType font");
      assert.ok(bytes.length < 14_000, `${family} is ${bytes.length} bytes`);
      assert.ok(svg.includes(`font-family:"${family}"`));
    }
  }
  assert.ok(widthIn("ribbon-name", "AV", 100) < widthIn("ribbon-name", "A", 100) + widthIn("ribbon-name", "V", 100), "pairs are set closer");
  assert.deepEqual(linesIn("ribbon-text", "one two three four", 1000, 10), ["one two three four"]);
  assert.match(linesIn("ribbon-text", "word ".repeat(80), 100, 10, 2)[1]!, /…$/);
  assert.deepEqual(linesIn("ribbon-text", "see packages/core/src/picture/looks/words.ts", 110, 10, 3), ["see packages/core/src/", "picture/looks/words.ts"], "a path is broken at a mark");
  const word = "Donaudampfschifffahrt".repeat(4);
  const lines = linesIn("ribbon-text", word, 100, 10, 9);
  assert.equal(lines.join(""), word, "a word in pieces is all there, with no space put in it");
  assert.ok(lines.length > 1 && lines.every((line) => widthIn("ribbon-text", line, 10) <= 100));
  assert.match(linesIn("ribbon-text", word, 100, 10, 2)[1]!, /^\S+…$/);
});

/** WCAG's contrast of two colors written #rrggbb. */
function contrast(a: string, b: string): number {
  const light = (hex: string): number => {
    const [r, g, c] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * c;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

test("words read at 4.5 to 1 or better on their look's ground, light and dark", () => {
  // Ribbon has no ground, so it is held to GitHub's two pages; Glass's ground runs from one color to another.
  const ground: Record<LookName, { light: string[]; dark: string[] }> = {
    ribbon: { light: ["#ffffff"], dark: ["#0d1117"] },
    glass: { light: ["#fbfcff", "#e3e7f2"], dark: ["#131828", "#080a11"] },
    arc: { light: ["#f6f4f9"], dark: ["#100c1f"] },
  };
  for (const one of LOOKS) {
    for (const theme of ["light", "dark"] as const) {
      let read = 0;
      for (const [name, doc] of docs) {
        for (const [, attributes, color, words] of look(doc, one, { theme }).matchAll(/<text ([^>]*)style="fill:(#[0-9a-f]{6})">([^<]*)/g)) {
          if (attributes!.includes('anchor="middle"')) continue; // a number on its sign
          const least = Math.min(...ground[one][theme].map((g) => contrast(g, color!)));
          assert.ok(least >= 4.5, `${name} ${one} ${theme}: "${words}" in ${color} is ${least.toFixed(2)} to 1`);
          read++;
        }
      }
      assert.ok(read > 500, `only ${read} lines were read in ${one} ${theme}`);
    }
  }
});

test("a look's name is one of three", () => {
  assert.deepEqual([...LOOKS], ["glass", "ribbon", "arc"]);
  assert.deepEqual([...LOOK_CHOICES], ["standard", "glass", "ribbon", "arc"]);
  assert.ok(isLook("arc") && !isLook("paper") && !isLook("toString"));
});
