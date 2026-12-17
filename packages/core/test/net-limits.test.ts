import assert from "node:assert/strict";
import { test } from "node:test";

import { NET_LIMITS, layoutNet, netPicture, validateNet, type Net } from "../src/net/index.js";

function draw(count: number, edges: number) {
  const width = 25;
  const blocks: Net["blocks"] = Array.from({ length: count }, (_, i) => ({ id: "b" + i, kind: "linear" }));
  const links = Array.from({ length: edges }, (_, i) => {
    const from = i % (blocks.length - width);
    const offset = Math.floor(i / (blocks.length - width));
    const to = from - from % width + width + (from + offset) % width;
    return { id: "l" + i, from: blocks[from]!.id, to: blocks[to]!.id };
  });
  const net: Net = { groophNet: 0, version: 1, id: "layers", name: "Layers", blocks, links };
  const start = performance.now();
  const issues = validateNet(net);
  const layout = layoutNet(net);
  const svg = netPicture(net, {}, layout);
  const elapsed = performance.now() - start;
  assert.deepEqual(issues.map((i) => i.code), ["W_DOC_TOO_LARGE"]);
  assert.equal(layout.boxes.length, blocks.length);
  assert.equal(layout.links.length, links.length);
  for (const link of layout.links) {
    assert.ok(link.points.length >= 2);
    for (let i = 1; i < link.points.length; i++) {
      const a = link.points[i - 1]!, b = link.points[i]!;
      assert.ok(a.x === b.x || a.y === b.y);
      const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
      const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
      assert.ok(!layout.boxes.some((box) => box.x < right && box.x + box.width > left &&
        box.y < bottom && box.y + box.height > top), "routes stay outside block interiors");
    }
  }
  assert.match(svg, /<svg /);
  return elapsed;
}

for (const { blocks, links } of [{ blocks: 400, links: 1_000 }, NET_LIMITS]) {
  test(`validate, lay out, and draw ${blocks} blocks and ${links} links`, (t) => {
    t.diagnostic(`${blocks} blocks and ${links} links in ${draw(blocks, links).toFixed(1)} ms`);
  });
}
