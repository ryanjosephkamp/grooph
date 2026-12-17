/**
 * grooph on a page (browser/index.ts), as built (dist/browser/): `render` draws exactly what core draws, for every
 * pattern, valid graph and map, in each view, layout and theme; it throws a coded error for what it cannot draw; and
 * the script with one global sets `grooph` and draws the same. What a page does with it (mount, drawAll, a resize)
 * is apps/web/e2e/browser-build.spec.ts.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { STILL_VIEWS, mapPicture, mapSequence, mapStill, mapWide, parseGraphText, parseMapText, picture, still, themed, type Graph, type OperationMap } from "@grooph/core";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = (() => {
  let dir = here;
  for (let i = 0; i < 10; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("workspace root not found");
})();
const built = join(here, "..", "browser");
type Api = typeof import("../browser/grooph.js");
const browser = (await import(join(built, "grooph.js"))) as Api;

const graphs: [string, Graph][] = [
  ...readdirSync(join(repoRoot, "patterns")).filter((f) => f.endsWith(".grooph.json")).map((f) => join(repoRoot, "patterns", f)),
  ...readdirSync(join(repoRoot, "fixtures", "valid")).filter((f) => f.endsWith(".grooph.json")).map((f) => join(repoRoot, "fixtures", "valid", f)),
].map((path) => [path.slice(repoRoot.length + 1), parseGraphText(readFileSync(path, "utf8")).doc!]);
const maps: [string, OperationMap][] = readdirSync(join(repoRoot, "fixtures", "maps", "valid"))
  .filter((f) => f.endsWith(".grooph-map.json"))
  .map((f) => [f, parseMapText(readFileSync(join(repoRoot, "fixtures", "maps", "valid", f), "utf8")).map!]);
const review = graphs.find(([name]) => name === "patterns/review-gate.grooph.json")![1];

test("render draws every graph as core's picture, from the document or its JSON, with the size its viewBox has", () => {
  assert.ok(graphs.length >= 30);
  for (const [name, doc] of graphs) {
    const drawn = browser.render(doc);
    assert.equal(drawn.svg, picture(doc), name);
    assert.deepEqual(browser.render(JSON.stringify(doc)), drawn, `${name} as JSON text`);
    const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(drawn.svg)!;
    assert.deepEqual([drawn.width, drawn.height], [Number(w), Number(h)], name);
    // A graph's flat picture has one layout.
    assert.equal(browser.render(doc, { layout: "wide" }).svg, drawn.svg, name);
  }
});

test("render draws every map as core does: its picture, its lanes side by side, its sequence, and its stairs", () => {
  assert.ok(maps.length >= 5);
  for (const [name, map] of maps) {
    assert.equal(browser.render(map).svg, mapPicture(map), name);
    assert.equal(browser.render(map, { layout: "phone" }).svg, mapPicture(map), name);
    assert.equal(browser.render(map, { layout: "wide" }).svg, mapWide(map), name);
    assert.equal(browser.render(map, { view: "sequence" }).svg, mapSequence(map), name);
    assert.equal(browser.render(map, { view: "stairs" }).svg, mapStill(map, { layout: "wide" }), name);
    assert.equal(browser.render(map, { view: "stairs", layout: "phone" }).svg, mapStill(map, { layout: "phone" }), name);
  }
});

test("render draws each 3D still in both layouts, and each theme in each form, as core and grooph image do", () => {
  for (const view of STILL_VIEWS) {
    assert.equal(browser.render(review, { view }).svg, still(review, { view, layout: "wide" }), view);
    assert.equal(browser.render(review, { view, layout: "phone" }).svg, still(review, { view, layout: "phone" }), view);
  }
  assert.equal(browser.render(review, { theme: "light" }).svg, picture(review, { theme: "light" }));
  assert.equal(browser.render(review, { theme: "dark" }).svg, picture(review, { theme: "dark" }));
  assert.equal(browser.render(review, { theme: "paper" }).svg, picture(review));
  for (const name of ["blueprint", "ink", "phosphor", "transit", "chalk"]) {
    assert.equal(browser.render(review, { theme: name }).svg, themed(picture(review), name), name);
    assert.equal(browser.render(review, { theme: `${name}-dark` }).svg, themed(picture(review), name, "dark"), `${name}-dark`);
    assert.equal(browser.render(review, { theme: name, view: "panes" }).svg, themed(still(review, { view: "panes", layout: "wide" }), name), `${name} in 3D`);
  }
});

test("render throws a GroophError with a code for what it cannot draw, and its message is plain words", () => {
  const thrown = (doc: unknown, options?: Parameters<Api["render"]>[1]): { code: string; message: string } => {
    try {
      browser.render(doc, options);
    } catch (err) {
      assert.ok(err instanceof browser.GroophError, String(err));
      return { code: err.code, message: err.message };
    }
    throw new Error("render drew it");
  };
  assert.equal(thrown("{ not json").code, "bad-json");
  assert.match(thrown("{ not json").message, /^This is not JSON, so there is no grooph document in it: /);
  for (const doc of [{}, [], null, 3, "3", '"text"', { name: "x" }]) assert.equal(thrown(doc).code, "not-grooph", JSON.stringify(doc));
  assert.match(thrown({ ...review, nodes: [{ id: "x" }] }).message, /^This is not a graph grooph can draw: \/nodes\/0/);
  const big = { ...review, nodes: Array.from({ length: 501 }, (_, i) => ({ ...review.nodes[0]!, id: `n${i}` })) };
  assert.deepEqual(thrown(big), { code: "too-large", message: "This graph is too large to draw: 501 nodes, more than the 500 grooph draws in a graph." });
  assert.equal(thrown(review, { theme: "neon" }).code, "bad-option");
  assert.equal(thrown(review, { layout: "tall" as "wide" }).code, "bad-option");
  assert.equal(thrown(review, { view: "cube" as "panes" }).code, "bad-option");
  assert.equal(thrown(review, { view: "sequence" }).code, "bad-option");
  assert.equal(thrown(maps[0]![1], { view: "panes" }).code, "bad-option");
  // A document's words in an error stay words: the message is shown as text, and a page puts it in as text.
  const hostile = { ...review, nodes: [{ id: "<img src=x onerror=alert(1)>" }] };
  assert.equal(thrown(hostile).code, "not-grooph");
});

test("the script with one global sets grooph, and draws what the module draws", () => {
  const code = readFileSync(join(built, "grooph.global.js"), "utf8");
  const sandbox: { grooph?: Api } = {};
  runInNewContext(code, sandbox);
  assert.deepEqual(Object.keys(sandbox.grooph!).sort(), ["GroophError", "PHONE_BELOW", "WIDE_FROM", "drawAll", "mount", "render"]);
  assert.equal(sandbox.grooph!.render(review).svg, picture(review));
  assert.equal(sandbox.grooph!.PHONE_BELOW, 640);
  assert.equal(sandbox.grooph!.WIDE_FROM, 680);
});

const mainScript = readFileSync(join(built, "grooph.global.js"), "utf8");
const netScript = readFileSync(join(built, "grooph-net.global.js"), "utf8");
const pipeline = readFileSync(join(repoRoot, "fixtures/nets/valid/training-pipeline.grooph-net.json"), "utf8");

test("both main builds leave the net schema, limits, picture, themes, and options out", () => {
  for (const code of [mainScript, readFileSync(join(built, "grooph.js"), "utf8")]) {
    assert.doesNotMatch(code, /positional-encoding|path entries in all|data-net-shapes|gp-net-chalk|list of block ids|net has no view/);
  }
  const module = readFileSync(join(built, "grooph-net.js"), "utf8");
  assert.match(module, /from\s*["']\.\/grooph\.js["']/);
  assert.doesNotMatch(module, /a graph starts with|a view of an operation map/);
});

function checkMissing(api: Api, message: string) {
  const missing = (e: unknown) => e instanceof api.GroophError && e.code === "net-not-loaded" && e.message === message;
  assert.throws(() => api.render(JSON.parse(pipeline)), missing);
  assert.throws(() => api.mount({ clientWidth: 400 }, pipeline), missing);
  const root = { querySelectorAll: () => [
    { textContent: JSON.stringify(review), dataset: {}, replaceWith: () => assert.fail("a block was replaced") },
    { textContent: pipeline, dataset: {} },
  ] };
  assert.throws(() => api.drawAll({ root }), missing);
  assert.throws(() => api.render({ ...review, groophNet: 0 }), (e: unknown) => e instanceof api.GroophError && e.code === "not-grooph");
}

test("the main builds say which net script to load for render, mount, and drawAll", async () => {
  const sandbox: { grooph?: Api } = {};
  runInNewContext(mainScript, sandbox);
  checkMissing(sandbox.grooph!, "This is a net. Load grooph-net.global.js after grooph.global.js to draw nets.");
  const main = await import(join(built, "grooph.js") + "?alone") as Api;
  checkMissing(main, 'This is a net. Import "grooph/browser/net" to draw nets.');
});

test("the global scripts register nets in either order, including a second copy of the net script", async () => {
  const { netPicture, parseNetText } = await import("@grooph/core");
  const options = { layout: "phone", open: "all", path: "infer" } as const;
  const expected = themed(netPicture(parseNetText(pipeline).net!, options), "transit", "light");
  for (const order of [[mainScript, netScript], [netScript, netScript, mainScript]]) {
    const sandbox: { grooph?: Api } = {};
    for (const script of order) runInNewContext(script, sandbox);
    const api = sandbox.grooph!;
    assert.equal(api.render(pipeline, { ...options, theme: "transit-light" }).svg, expected);
    runInNewContext(netScript, sandbox);
    assert.equal(sandbox.grooph, api);
    assert.equal(api.render(pipeline, { ...options, theme: "transit-light" }).svg, expected);
    assert.throws(() => api.render(pipeline, { path: "missing" }), (e: unknown) => e instanceof api.GroophError && e.code === "bad-option");
    assert.equal(api.render(review).svg, picture(review));
    assert.equal(api.render(maps[0]![1]).svg, mapPicture(maps[0]![1]));
    assert.deepEqual(Object.keys(sandbox), ["grooph"]);
  }
});

test("importing the net module enables the existing render function with all its net options", async () => {
  const { netPicture, parseNetText } = await import("@grooph/core");
  const { render } = browser;
  await import(join(built, "grooph-net.js"));
  for (const file of readdirSync(join(repoRoot, "fixtures/nets/valid")).filter((f) => f.endsWith(".grooph-net.json"))) {
    const json = readFileSync(join(repoRoot, "fixtures/nets/valid", file), "utf8");
    const net = parseNetText(json).net!;
    assert.equal(render(json).svg, netPicture(net));
    const options = { open: "all", layout: "wide", concrete: true, formulas: true, notes: true, legend: false, path: net.paths?.[0]?.id } as const;
    for (const theme of ["blueprint", "ink", "phosphor", "transit", "chalk"]) {
      assert.equal(render(net, { ...options, theme: `${theme}-dark` }).svg, themed(netPicture(net, options), theme, "dark"));
    }
    assert.equal(browser.render(net, { close: "all" }).svg, netPicture(net, { close: "all" }));
    assert.throws(() => browser.render(net, { view: "stairs" }), /net has no view/);
  }
  assert.throws(() => browser.render({}), /"grooph".*"groophMap".*"groophNet"/);
  assert.throws(() => browser.render({ groophNet: 1 }), /not a net grooph can draw/);
});

test("render checks own kind keys and validates net options before drawing", async () => {
  await import(join(built, "grooph-net.js"));
  const net = JSON.parse(readFileSync(join(repoRoot, "fixtures/nets/valid/projections-example.grooph-net.json"), "utf8"));
  const error = (code: string) => (e: unknown) => e instanceof browser.GroophError && e.code === code;
  const graph = Object.assign(Object.create({ groophNet: 0 }), review);
  assert.equal(browser.render(graph).svg, picture(review));
  assert.equal(browser.render({ ...review, groophNet: undefined }).svg, picture(review));
  assert.throws(() => browser.render(Object.create(net)), error("not-grooph"));
  assert.throws(() => browser.render({ ...net, blocks: Array(1001).fill(null) }), error("too-large"));
  for (const doc of [{ ...review, groophNet: 0 }, { ...net, groophMap: 0 }, { ...review, groophMap: 0 }]) {
    assert.throws(() => browser.render(doc), error("not-grooph"));
  }
  for (const options of [
    { theme: 42 }, { theme: null }, { open: "projections" }, { close: "other" }, { close: null }, { open: [1] },
    { open: ["missing"] }, { close: ["missing"] }, { path: 4 }, { path: "absent" }, { formulas: "true" },
    { concrete: 1 }, { notes: [] }, { legend: "off" },
  ]) assert.throws(() => browser.render(net, options as never), error("bad-option"), JSON.stringify(options));
  assert.equal(browser.render(net, { flow: "up" } as never).svg, browser.render(net).svg);
});

test("drawAll passes a net and its options to mount, including on update", async () => {
  await import(join(built, "grooph-net.js"));
  const json = pipeline;
  const options = { path: "infer", close: "all", open: ["classifier", "head"], layout: "wide", theme: "chalk-dark", legend: false, concrete: true, formulas: true, notes: true } as const;
  const dataset = { path: "infer", close: "all", open: "classifier, head", layout: "wide", theme: "chalk-dark", legend: "false", formulas: "", notes: "true", concrete: "true" };
  // Record what the built script hands to the page's SVG parser without starting a browser.
  let drawn: string | undefined;
  const sandbox = {
    grooph: undefined as Api | undefined,
    DOMParser: class {
      parseFromString(svg: string) {
        return { documentElement: { nodeName: "svg", style: {}, svg }, getElementsByTagName: () => [] };
      }
    },
  };
  const page = {
    createElement: () => ({ ownerDocument: page, replaceChildren: (node?: { svg: string }) => { drawn = node?.svg; } }),
    importNode: (node: unknown) => node,
  };
  const root = { querySelectorAll: () => [{ ownerDocument: page, textContent: json, dataset, replaceWith() {} }] };
  runInNewContext(mainScript, sandbox);
  const existing = sandbox.grooph!.mount(page.createElement(), review, options);
  assert.throws(() => existing.update(json), (e: unknown) => e instanceof sandbox.grooph!.GroophError && e.code === "net-not-loaded");
  assert.equal(drawn, browser.render(review, options).svg);
  runInNewContext(netScript, sandbox);
  existing.update(json);
  assert.equal(drawn, browser.render(json, options).svg);
  existing.destroy();
  const [mounted] = sandbox.grooph!.drawAll({ root, path: "train", legend: true });
  assert.equal(drawn, browser.render(json, options).svg);
  const next = { ...JSON.parse(json), name: "Another pipeline", symbols: [{ name: "B", value: "8" }] };
  next.blocks[2].note = "A note on the classifier";
  mounted!.update(next);
  assert.equal(drawn, browser.render(next, options).svg);
  mounted!.destroy();
  assert.equal(drawn, undefined);
  dataset.legend = "off";
  assert.throws(() => sandbox.grooph!.drawAll({ root }), (e: unknown) => e instanceof sandbox.grooph!.GroophError && e.code === "bad-option");
});
