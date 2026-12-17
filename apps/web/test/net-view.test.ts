import { readFileSync } from "node:fs";

import { sharePayloadFrom } from "@grooph/core";
import { layoutNet, netOutline, netPicture, parseNetText, validateNet } from "@grooph/core/net";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { mermaidFile, netFile, netLink } from "../src/doc/nets.js";
import { openPayload } from "../src/doc/share.js";
import { readPasted } from "../src/ui/Import.js";
import { details } from "../src/ui/net/Details.js";
import { distanceTo, hitFrom, linkTargets, targetBounds } from "../src/ui/net/hits.js";
import { defaults, outlineTree, pictureOptions, revealBlock, wideAt, type Branch } from "../src/ui/net/options.js";
import { zoomOffset } from "../src/ui/net/Viewport.js";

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
  const html = renderToStaticMarkup(details(net, { kind: "block", id: "x" }, layoutNet(net), false).body);
  expect(html).toContain("to Linear: B × 784");
  expect(html).toContain("to Reconstruction: B × 784");
});

it("lists six links in each direction, substitutes concrete shapes, and counts the rest", () => {
  const links = Array.from({ length: 8 }, (_, i) => [
    { id: "in-" + i, from: "enc-linear", to: "x", shape: "B × d_z" },
    { id: "out-" + i, from: "x", to: "recon-loss", shape: i ? "B × d_z" : undefined },
  ]).flat();
  const html = renderToStaticMarkup(details({ ...net, links }, { kind: "block", id: "x" }, layoutNet(net), true).body);
  expect(html.match(/from Linear: B × 20/g)).toHaveLength(6);
  expect(html).toContain("to Reconstruction: No shape given");
  expect(html.match(/to Reconstruction: B × 20/g)).toHaveLength(5);
  expect(html.match(/2 more/g)).toHaveLength(2);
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

it("puts link targets behind the encoder both shut and open, without moving the visible links", () => {
  for (const open of [[], ["encoder"]]) {
    const svg = netPicture(net, { open });
    const shapes = [...svg.matchAll(/<g data-(block|link)="([^"]+)"/g)].map(([, kind, id]) => ({ dataset: { [kind!]: id } }));
    const layers = [...shapes];
    const parentElement = { prepend: (layer: typeof shapes[number]) => layers.unshift(layer) };
    const ownerDocument = { createElementNS: () => ({ dataset: {} }) };
    for (const shape of shapes) {
      if (shape.dataset.link) linkTargets(Object.assign(shape, { parentElement, ownerDocument }) as unknown as SVGGElement);
    }
    expect(layers.slice(-shapes.length)).toEqual(shapes);
    const firstBlock = layers.findIndex((g) => g.dataset.block);
    expect(firstBlock).toBeGreaterThan(0);
    expect(layers.slice(0, firstBlock).map((g) => g.dataset.link)).toContain("x-to-enc-linear");
    expect(layers.slice(firstBlock).some((g) => g.dataset.link)).toBe(false);
    expect(layers.some((g) => g.dataset.block === "encoder")).toBe(true);
  }
});

it("distinguishes a thin link from a nearby block even when their enlarged targets overlap", () => {
  const link = { x: 10, y: 10, width: 0, height: 60 };
  const block = { x: 24, y: 20, width: 50, height: 50 };
  expect(distanceTo(link, 12, 30)).toBeLessThan(distanceTo(block, 12, 30));
  expect(distanceTo(link, 22, 30)).toBeGreaterThan(distanceTo(block, 22, 30));
  expect(distanceTo(block, 30, 50)).toBe(0);
  expect(distanceTo(link, 13, 74)).toBe(5);
});

it("keeps every fitted block target centered and at least 44 CSS pixels at phone width", () => {
  for (const id of ["transformer", "cnn-classifier", "gpt-decoder", "resnet-block", "unet", "vae", "diffusion-loop", "rag-pipeline"]) {
    const doc = parseNetText(read(id)).net!;
    expect(validateNet(doc).filter((i) => i.severity === "error")).toEqual([]);
    for (const open of [undefined, "all"] as const) {
      const layout = layoutNet(doc, { open, layout: "phone" });
      const scale = (400 - 16) / layout.width;
      for (const box of [...layout.boxes, ...layout.frames]) {
        const height = box.open ? box.header : box.height;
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
