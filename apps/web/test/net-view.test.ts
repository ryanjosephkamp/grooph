import { readFileSync } from "node:fs";

import { SHARE_JSON_MAX, sharePayloadFrom, type Net } from "@grooph/core";
import { blockAnnotation, layoutNet, NET_LIMITS, netOutlineMarkdown, netOutline, netPicture, parseNetText, validateNet } from "@grooph/core/net";
import { themed } from "@grooph/core/themes";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { mermaidFile, netFile, netLink } from "../src/doc/nets.js";
import { openPayload } from "../src/doc/share.js";
import { importText, openPasted, readPasted, type ImportHost } from "../src/ui/Import.js";
import { details, Outline } from "../src/ui/net/Details.js";
import { distanceTo, hitFrom, targetBounds } from "../src/ui/net/hits.js";
import { defaults, outlineTree, pictureOptions, revealBlock, wideAt, type Branch } from "../src/ui/net/options.js";
import { gestures, zoomOffset } from "../src/ui/net/Viewport.js";

const read = (id: string) => readFileSync(new URL(`../../../architectures/${id}.grooph-net.json`, import.meta.url), "utf8");
const net = parseNetText(read("vae")).net!;

it("recognizes a net in pasted JSON and opens a whole net link under the app's base path", async () => {
  expect(readPasted(read(net.id))).toMatchObject({ kind: "document" });
  const url = netLink(net, "https://example.org/grooph/");
  expect(url).toMatch(/^https:\/\/example\.org\/grooph\/#\/open\?d=/);
  const opened = await openPayload(sharePayloadFrom(url)!);
  expect(opened.ok && opened.envelope.doc).toEqual(net);
});

it("uses the document id for every format and puts the flowchart before Mermaid comments", () => {
  for (const ext of ["svg", "png", "mmd", "grooph-net.json", "md"] as const) expect(netFile(net, ext)).toBe("vae." + ext);
  expect(mermaidFile(net)).toMatch(/^flowchart /);
});

it("turns folds, paths, and switches into core picture options without changing the document", () => {
  const folds = new Map([["encoder", true], ["decoder", false]]);
  const show = { concrete: true, formulas: true, notes: true, legend: false };
  const options = pictureOptions(show, folds, true, "train");
  expect(options).toEqual({ ...show, layout: "wide", open: ["encoder"], close: ["decoder"], path: "train" });
  const svg = netPicture(net, options);
  expect(svg).toContain('data-block="enc-linear"');
  expect(svg).toContain('opacity="0.2"');
  expect(svg).not.toContain('data-key=""');
  expect(netPicture(net, pictureOptions(defaults, new Map(), false))).not.toContain('data-block="enc-linear"');
});

it("keeps the layout through intermediate column widths and while hidden", () => {
  let wide = true;
  const widths = [680, 640, 639, 640, 679, 0, 680, 679, 0, 639];
  expect(widths.map((width) => wide = wideAt(width, wide))).toEqual([true, true, false, false, false, false, true, true, true, false]);
});

it("names both targets of the image even though the two shapes match", () => {
  const html = renderToStaticMarkup(details(net, { kind: "block", id: "x" }, layoutNet(net), false, () => {})!.body);
  expect(html).toContain("to Linear: B × 784");
  expect(html).toContain("to Reconstruction: B × 784");
});

it("lists every link in each direction and substitutes concrete shapes", () => {
  const links = Array.from({ length: 8 }, (_, i) => [
    { id: "in-" + i, from: "enc-linear", to: "x", shape: "B × d_z" },
    { id: "out-" + i, from: "x", to: "recon-loss", shape: i ? "B × d_z" : undefined },
  ]).flat();
  const html = renderToStaticMarkup(details({ ...net, links }, { kind: "block", id: "x" }, layoutNet(net), true, () => {})!.body);
  expect(html.match(/from Linear: B × 20/g)).toHaveLength(8);
  expect(html).toContain("to Reconstruction: No shape given");
  expect(html.match(/to Reconstruction: B × 20/g)).toHaveLength(7);
  expect(html.match(/<button /g)).toHaveLength(16);
});

it("matches core's reading order and opens only the ancestors of a selected block", () => {
  const doc = parseNetText(read("transformer")).net!;
  const tree = outlineTree(doc, false);
  const lines = (list: Branch[], level = 0): string[] =>
    list.flatMap((b) => ["  ".repeat(level) + b.line, ...lines(b.children, level + 1)]);
  expect(lines(tree).join("\n")).toBe(netOutline(doc));
  const folds = new Map([["enc-layer", false], ["dec-layer", false]]);
  const next = revealBlock(doc, folds, "dec-cross-attn");
  expect(next.get("dec-layer")).toBe(true);
  expect(next.get("enc-layer")).toBe(false);
  expect(folds.get("dec-layer")).toBe(false);
  expect(layoutNet(doc, pictureOptions(defaults, next, false)).boxes.some((b) => b.id === "dec-cross-attn")).toBe(true);
});

it("identifies the groups and leaves the picture's background alone", () => {
  expect(hitFrom({ dataset: { block: "encoder" } })).toEqual({ kind: "block", id: "encoder" });
  expect(hitFrom({ dataset: { link: "x-to-enc-linear" } })).toEqual({ kind: "link", id: "x-to-enc-linear" });
  expect(hitFrom(null)).toBeUndefined();
  expect(hitFrom({ dataset: { edge: "edge" } })).toBeUndefined();
});

it("dispatches one tap on click so the same touch cannot activate the new sheet", ({ onTestFinished }) => {
  vi.stubGlobal("document", { elementsFromPoint: () => [] });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const picture = Object.assign(new EventTarget(), {
    closest: () => ({ dataset: { block: "enc-act" } }),
    classList: { remove() {} },
  }) as unknown as HTMLElement;
  const tap = vi.fn();
  const controls = gestures(picture, picture, false, "down", tap, () => {});
  onTestFinished(controls.stop);
  const pointer = (type: string) => picture.dispatchEvent(Object.assign(new Event(type), {
    pointerType: "touch", pointerId: 2, isPrimary: true, button: 0, clientX: 80, clientY: 220,
  }));
  pointer("pointerdown");
  pointer("pointerup");
  pointer("lostpointercapture");
  picture.dispatchEvent(Object.assign(new Event("touchend"), { touches: [] }));
  expect(tap).not.toHaveBeenCalled();
  picture.dispatchEvent(new Event("click"));
  picture.dispatchEvent(new Event("click"));
  expect(tap.mock.calls).toEqual([[{ kind: "block", id: "enc-act" }, false]]);
});

it("distinguishes a thin link from a nearby block even when their enlarged targets overlap", () => {
  const link = { x: 10, y: 10, width: 0, height: 60 };
  const block = { x: 24, y: 20, width: 50, height: 50 };
  expect(distanceTo(link, 12, 30)).toBeLessThan(distanceTo(block, 12, 30));
  expect(distanceTo(link, 22, 30)).toBeGreaterThan(distanceTo(block, 22, 30));
  expect(distanceTo(block, 30, 50)).toBe(0);
  expect(distanceTo(link, 13, 74)).toBe(5);
});

it("keeps block, annotation, and caption targets centered and at least 44 pixels on phones and computers", () => {
  for (const id of ["transformer", "cnn-classifier", "gpt-decoder", "resnet-block", "unet", "vae", "diffusion-loop", "rag-pipeline"]) {
    const doc = parseNetText(read(id)).net!;
    expect(validateNet(doc).filter((i) => i.severity === "error")).toEqual([]);
    for (const open of [undefined, "all"] as const) for (const mode of ["phone", "wide"] as const) {
      const layout = layoutNet(doc, { open, layout: mode, notes: true, formulas: true });
      const scale = mode === "phone" ? (400 - 16) / layout.width : 0.75;
      const targets = layout.links.flatMap((l) => l.captions.map(({ x, y, width, height }) => ({ x, y, width, height })));
      for (const box of [...layout.boxes, ...layout.frames]) {
        targets.push({ ...box, height: box.open ? box.header : box.height });
        const aside = blockAnnotation(box);
        if (aside) targets.push(aside);
      }
      for (const box of targets) {
        const { height } = box;
        const area = targetBounds({ ...box, height }, scale);
        expect(area.width * scale).toBeGreaterThanOrEqual(43.999);
        expect(area.height * scale).toBeGreaterThanOrEqual(43.999);
        expect(area.y + area.height / 2).toBeCloseTo(box.y + height / 2);
      }
    }
  }
});

it("keeps the same point under moving fingers and accounts for the centered margins", () => {
  expect(zoomOffset(-90, -90, 20, 35, 2)).toBe(95);
  expect(zoomOffset(-90, -90, 20, 35, 1)).toBe(-15);
  expect(zoomOffset(200, 100, 300, 300, 2)).toBe(0);
});

it("refuses oversized lists before schema errors on both import paths and checks UTF-8 bytes", async () => {
  const problems: string[] = [];
  const host = { problem: (p: { what: string }) => problems.push(p.what) } as unknown as ImportHost;
  for (const key of ["blocks", "links"] as const) {
    const text = JSON.stringify({ ...net, [key]: Array(NET_LIMITS[key] + 1).fill(null) });
    expect(await importText(text, { name: "net.json" }, host)).toBe(false);
    expect(await openPasted(text, host)).toBe(false);
    const message = problems.pop();
    expect(message).toContain("too large to draw");
    expect(message).toContain(key);
    expect(problems.pop()).toEqual(message);
  }
  const large = { ...net, description: "é".repeat(SHARE_JSON_MAX / 2) };
  expect(await importText(JSON.stringify(large), { name: "net.json" }, host)).toBe(false);
  expect(problems.pop()).toContain("over 4 MB");
  expect(await openPasted('{"groophNet":0}', host)).toBe(false);
  expect(problems.pop()).toContain("cannot read");
});

it("reads single and folded links and omits missing selections", () => {
  const read = (id: string) => details(net, { kind: "link", id }, layoutNet(net), false, () => {});
  expect(read("x-to-enc-linear")?.title).toBe("Link");
  const folded = read("mu-to-reparameterize")!;
  expect(folded.title).toBe("2 links");
  expect(renderToStaticMarkup(folded.body)).toContain("Log variance");
  expect(read("missing")).toBeUndefined();
  expect(details(net, { kind: "block", id: "missing" }, layoutNet(net), false, () => {})).toBeUndefined();
  const doc: Net = { ...net, blocks: [{ id: "test", kind: { custom: "Layer" }, repeat: 4,
    parallel: true, frozen: true, weights: "Shared", formula: "x + y" }], links: [] };
  const body = renderToStaticMarkup(details(doc, { kind: "block", id: "test" }, layoutNet(doc), false, () => {})!.body);
  for (const text of ["Layer", "4 in parallel", "Frozen", "Shared", "x + y"]) expect(body).toContain(text);
  expect(netOutlineMarkdown(net, { concrete: true })).toContain("B × 20");
});

it("gives parents separate actions and only links parsed web sources without credentials", () => {
  const sources = ["https://paper.example/a", "http://good.org", "https://", "https://ok@evil.example",
    "javascript:alert(1)", "data:,x", "http://a b", "http://example.org/a b"].map((url) => ({ title: "Paper", url }));
  const html = renderToStaticMarkup(createElement(Outline, {
    net: { ...net, sources }, concrete: false, folds: new Map(), toggle: () => {}, onSelect: () => {},
  }));
  expect(html.match(/<a /g)).toHaveLength(2);
  expect(html).toContain("paper.example ");
  expect(html).toContain("noopener noreferrer");
  expect(html).toContain("opens in a new tab");
  expect(html).toContain('aria-label="Open Encoder MLP"');
  expect(html).toContain('aria-label="Encoder MLP (feed-forward)"');
});

it("keeps net filenames portable, including reserved device names and long ids", () => {
  const file = (id: string) => netFile({ ...net, id }, "grooph-net.json");
  for (const id of ["CON", "nul", "prn", "aux", "com1", "com9", "lpt1", "lpt9"]) {
    expect(file(id)).toBe(id.toLowerCase() + "-net.grooph-net.json");
  }
  expect(file("COM10")).toBe("com10.grooph-net.json");
  expect(file("..A/B_C")).toBe("a-b-c.grooph-net.json");
  expect(file("x".repeat(200))).toBe("x".repeat(80) + ".grooph-net.json");
  expect(file("...")).toBe("net.grooph-net.json");
});

it("distinguishes all paths from no path in read-only details and names missing endpoints", () => {
  const doc = { ...net, links: [{ id: "broken", from: "x", to: "absent", paths: [] }] };
  const read = (source: Net) => renderToStaticMarkup(details(source, { kind: "link", id: "broken" }, layoutNet(source), false, () => {})!.body);
  expect(read(doc)).toContain("No path");
  expect(read({ ...doc, links: [{ ...doc.links[0], paths: undefined }] })).toContain("All paths");
  const html = renderToStaticMarkup(createElement(Outline, {
    net: doc, concrete: false, folds: new Map(), toggle() {}, onSelect() {}, onLink() {},
  }));
  expect(html).toContain("Image x → absent");
  expect(html).toContain('aria-describedby="net-summary-0"');
  expect(html).toContain('id="net-summary-0"');
});

it("escapes hostile labels in a themed picture, Mermaid, and Markdown while keeping unknown data", () => {
  const label = '</style><script>run()</script>\nclick n_x "javascript:run()"\n%%{init: {}}%%';
  const hostile = { ...net, name: label, payload: label,
    blocks: net.blocks.map((block) => ({ ...block, name: label, formula: label, note: label })),
    links: net.links.map((link) => ({ ...link, label, shape: label, note: label })) };
  const read = parseNetText(JSON.stringify(hostile));
  expect(read.net).toEqual(hostile);
  expect(validateNet(read.net!).some((i) => i.code === "W_UNKNOWN_KEY")).toBe(true);
  const svg = themed(netPicture(hostile, { formulas: true, notes: true }), "chalk");
  expect(svg).toContain('data-look="chalk"');
  expect(svg).not.toMatch(/<script|\bhref="javascript:/i);
  expect(mermaidFile(hostile)).not.toMatch(/^\s*click\b|%%\{|<script/im);
  expect(netOutlineMarkdown(hostile)).not.toMatch(/(?<!\\)<script|^\s*click\b/im);
});
