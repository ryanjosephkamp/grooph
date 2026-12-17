import assert from "node:assert/strict";
import { test } from "node:test";

import { applyNetOps, newBlockId, newLinkId, validateNet, type Net, type NetOp } from "../src/index.js";

const start: Net = {
  groophNet: 0, id: "demo", name: "Demo", version: 1,
  blocks: [{ id: "x", kind: "input" }, { id: "y", kind: "output" }],
  links: [{ id: "x-to-y", from: "x", to: "y" }],
};

test("a list can add and nest blocks, change their fields, and rewire links by id", () => {
  const original = structuredClone(start);
  const ops: NetOp[] = [
    { op: "setNet", patch: { name: "Two layers", description: "A stack", flow: "right", sources: [{ title: "Example" }] } },
    { op: "addBlock", block: { id: "stack", kind: "block", repeat: 2 } },
    { op: "addBlock", block: { id: "layer", kind: "linear", note: "First draft" } },
    { op: "nest", id: "layer", parent: "stack" },
    { op: "setBlock", id: "layer", patch: { params: { width: 32 }, name: "Projection", note: undefined } },
    { op: "removeLink", id: "x-to-y" },
    { op: "connect", link: { id: "in", from: "x", to: "layer", label: "Input" } },
    { op: "connect", link: { id: "out", from: "x", to: "y" } },
    { op: "setLink", id: "out", patch: { from: "layer", shape: "B × 32" } },
    { op: "setLink", id: "in", patch: { label: undefined } },
    { op: "setNet", patch: { description: undefined } },
  ];
  const before = structuredClone(ops);
  const { net, issues } = applyNetOps(original, ops);
  assert.deepEqual(issues, []);
  assert.deepEqual(net, {
    ...start, name: "Two layers", flow: "right", sources: [{ title: "Example" }],
    blocks: [
      ...start.blocks, { id: "stack", kind: "block", repeat: 2 },
      { id: "layer", kind: "linear", parent: "stack", params: { width: 32 }, name: "Projection" },
    ],
    links: [{ id: "in", from: "x", to: "layer" }, { id: "out", from: "layer", to: "y", shape: "B × 32" }],
  });
  assert.deepEqual(original, start);
  assert.deepEqual(ops, before);
  const result = applyNetOps(net, [{ op: "unnest", id: "layer" }]);
  assert.ok(!Object.hasOwn(result.net.blocks[3]!, "parent"));
  assert.deepEqual(result.issues.map((i) => [i.code, i.at]), [["W_ISOLATED_BLOCK", ["stack"]]]);
  assert.equal(net.blocks[3]!.parent, "stack");
});

test("patches set and clear repeat, flow, training, and formula fields", () => {
  const changes = {
    repeat: 3, parallel: true, flow: "left", formula: "y = Wx + b", weights: "projection", frozen: true,
  } as const;
  const { net, issues } = applyNetOps(start, [
    { op: "setNet", patch: { flow: "left" } },
    { op: "setBlock", id: "x", patch: changes },
    { op: "setBlock", id: "y", patch: { repeat: 2 } },
    { op: "setLink", id: "x-to-y", patch: { broadcast: true, stopGradient: true } },
  ]);
  assert.deepEqual(issues, []);
  assert.equal(net.flow, "left");
  assert.deepEqual(net.blocks[0], { ...start.blocks[0], ...changes });
  assert.deepEqual(net.links[0], { ...start.links[0], broadcast: true, stopGradient: true });
  const reset = applyNetOps(net, [
    { op: "setNet", patch: { flow: undefined } },
    { op: "setBlock", id: "x", patch: {
      repeat: undefined, parallel: undefined, flow: undefined, formula: undefined, weights: undefined, frozen: undefined,
    } },
    { op: "setBlock", id: "y", patch: { repeat: undefined } },
    { op: "setLink", id: "x-to-y", patch: { broadcast: undefined, stopGradient: undefined } },
  ]);
  assert.deepEqual(reset, { net: start, issues: [] });
});

test("invalid counts and links across a block's own boundary roll back earlier edits", () => {
  for (const [patch, code] of [[{ repeat: 1 }, "E_SCHEMA"], [{ parent: "x" }, "E_LINK_TO_OWN_INSIDE"]] as const) {
    const saved = structuredClone(start);
    const result = applyNetOps(start, [
      { op: "setNet", patch: { flow: "left" } },
      { op: "setBlock", id: "y", patch },
    ]);
    assert.equal(result.net, start);
    assert.deepEqual(start, saved);
    assert.deepEqual(result.issues.map((i) => i.code), [code]);
  }
});

test("removeBlock removes descendants in any order and every link touching the subtree", () => {
  const source: Net = {
    ...start,
    blocks: [
      ...start.blocks, { id: "bottom", kind: "norm", parent: "middle" }, { id: "other", kind: "linear", parent: "top" },
      { id: "top", kind: "attention" }, { id: "middle", kind: "block", parent: "top" },
    ],
    links: [
      ...start.links, { id: "enter", from: "x", to: "top" }, { id: "exit", from: "bottom", to: "y" },
      { id: "cross", from: "other", to: "bottom" }, { id: "skip", from: "x", to: "middle", role: "skip" },
    ],
  };
  const saved = structuredClone(source);
  assert.deepEqual(applyNetOps(source, [{ op: "removeBlock", id: "top" }]), { net: start, issues: [] });
  assert.deepEqual(source, saved);
});

test("removing a path clears every occurrence without adding the item to other paths", () => {
  const { net, issues } = applyNetOps(start, [
    { op: "addPath", path: { id: "train", name: "Training" } },
    { op: "addPath", path: { id: "infer", name: "Inference" } },
    { op: "setBlock", id: "x", patch: { paths: ["train", "infer", "train"] } },
    { op: "setBlock", id: "y", patch: { paths: ["train"] } },
    { op: "setLink", id: "x-to-y", patch: { paths: ["train"] } },
  ]);
  assert.deepEqual(issues, []);
  const result = applyNetOps(net, [{ op: "removePath", id: "train" }]);
  assert.deepEqual(result.issues.map((i) => [i.code, ...i.at]), [["W_PATH_MISMATCH", "x-to-y", "x", "y"]]);
  assert.deepEqual(result.net.paths, [{ id: "infer", name: "Inference" }]);
  assert.deepEqual(result.net.blocks.map((block) => block.paths), [["infer"], []]);
  assert.deepEqual(result.net.links[0]!.paths, []);
  assert.deepEqual(net.links[0]!.paths, ["train"]);
  assert.equal(net.paths!.length, 2);
});

test("symbols add and replace in place by name, and removing one checks the remaining repeats", () => {
  const { net, issues } = applyNetOps(start, [
    { op: "setSymbol", symbol: { name: "N", value: "6", meaning: "Layers" } },
    { op: "setSymbol", symbol: { name: "B" } },
    { op: "setBlock", id: "x", patch: { repeat: "N" } },
    { op: "setSymbol", symbol: { name: "N", value: "8" } },
  ]);
  assert.deepEqual(issues, []);
  assert.deepEqual(net.symbols, [{ name: "N", value: "8" }, { name: "B" }]);
  const result = applyNetOps(net, [{ op: "removeSymbol", name: "N" }]);
  assert.deepEqual(result.net.symbols, [{ name: "B" }]);
  assert.deepEqual(result.issues, validateNet(result.net));
  assert.equal(result.issues[0]!.code, "W_REPEAT_UNDEFINED");
  assert.equal(net.symbols!.length, 2);
});

test("missing targets and references refuse the entire list at the failing operation", () => {
  const bad: NetOp[] = [
    { op: "setBlock", id: "missing", patch: {} },
    { op: "removeBlock", id: "missing" },
    { op: "unnest", id: "missing" },
    { op: "nest", id: "missing", parent: "x" },
    { op: "nest", id: "x", parent: "missing" },
    { op: "addBlock", block: { id: "new", kind: "linear", parent: "missing" } },
    { op: "addBlock", block: { id: "new", kind: "linear", paths: ["missing"] } },
    { op: "setBlock", id: "x", patch: { parent: "missing" } },
    { op: "setBlock", id: "x", patch: { paths: ["missing"] } },
    { op: "connect", link: { id: "new", from: "missing", to: "x" } },
    { op: "connect", link: { id: "new", from: "y", to: "missing" } },
    { op: "connect", link: { id: "new", from: "y", to: "x", paths: ["missing"] } },
    { op: "removeLink", id: "missing" },
    { op: "setLink", id: "missing", patch: {} },
    { op: "setLink", id: "x-to-y", patch: { to: "missing" } },
    { op: "setLink", id: "x-to-y", patch: { paths: ["missing"] } },
    { op: "removePath", id: "missing" },
    { op: "removeSymbol", name: "missing" },
  ];
  for (const op of bad) {
    const result = applyNetOps(start, [
      { op: "setNet", patch: { name: "Changed" } }, op, { op: "addBlock", block: { id: "missing", kind: "block" } },
    ]);
    assert.equal(result.net, start);
    assert.equal(result.net.name, "Demo");
    assert.deepEqual(result.issues.map((i) => i.code), ["E_DANGLING_REF"]);
    assert.ok(result.issues[0]!.message.includes(`ops[1] ${op.op}`));
    assert.match(result.issues[0]!.message, /missing/);
  }
});

test("new ids must be free across the entire net, including earlier additions in the same list", () => {
  for (const id of ["demo", "x", "x-to-y", "route"]) {
    const bad: NetOp[] = [
      { op: "addBlock", block: { id, kind: "block" } },
      { op: "connect", link: { id, from: "x", to: "y" } },
      { op: "addPath", path: { id, name: "Other" } },
    ];
    for (const op of bad) {
      const result = applyNetOps(start, [{ op: "addPath", path: { id: "route", name: "Route" } }, op]);
      assert.equal(result.net, start);
      assert.equal(result.issues[0]?.code, "E_DUPLICATE_ID");
      assert.deepEqual(result.issues[0]?.at, [id]);
    }
  }
  const fresh = applyNetOps(start, [{ op: "removeLink", id: "x-to-y" }, { op: "connect", link: start.links[0]! }]);
  assert.deepEqual(fresh, { net: start, issues: [] });
});

test("a failed final check rolls back the batch, and warnings keep the edited net", () => {
  const beforeCycle = structuredClone(start);
  const cycle = applyNetOps(start, [{ op: "nest", id: "x", parent: "y" }, { op: "nest", id: "y", parent: "x" }]);
  assert.equal(cycle.net, start);
  assert.deepEqual(start, beforeCycle);
  assert.equal(cycle.issues[0]!.code, "E_NEST_CYCLE");
  const beforeInvalid = structuredClone(start);
  const invalid = applyNetOps(start, [{ op: "setBlock", id: "x", patch: { kind: undefined } }]);
  assert.equal(invalid.net, start);
  assert.deepEqual(start, beforeInvalid);
  assert.equal(invalid.issues[0]!.code, "E_SCHEMA");
  const result = applyNetOps(start, [{ op: "connect", link: { id: "return", from: "y", to: "x" } }]);
  assert.equal(result.net.links.length, 2);
  assert.equal(result.issues[0]!.code, "W_CYCLE_NOT_MARKED");
  assert.deepEqual(result.issues, validateNet(result.net));
});

test("id helpers use readable slugs and the first free suffix across all object kinds", () => {
  const net = { ...start, id: "linear", paths: [{ id: "linear-2", name: "Train" }, { id: "x-to-y-2", name: "Test" }] };
  assert.equal(newBlockId(net, "linear"), "linear-3");
  assert.equal(newBlockId(net, "positional-encoding"), "positional-encoding");
  assert.equal(newBlockId(net, { custom: "Café layer" }), "cafe-layer");
  assert.equal(newBlockId(net, { custom: "×" }), "block");
  assert.equal(newLinkId(net, "x", "y"), "x-to-y-3");
});

test("every operation checks its arguments before reading them or editing a list", () => {
  const bad: unknown[] = [
    null, 1, [], {}, { op: "other" }, { op: "addBlock" }, { op: "connect" }, { op: "addPath" },
    { op: "setSymbol" }, { op: "setNet" }, { op: "removeSymbol" }, { op: "removeSymbol", name: " " },
    { op: "setBlock", id: "x" }, { op: "setLink", id: "x-to-y" }, { op: "nest", id: "x" },
    { op: "unnest" }, { op: "removeBlock" }, { op: "removeLink", id: 42 }, { op: "removePath", id: [] },
    { op: "setBlock", id: "x", patch: null }, { op: "setLink", id: "x-to-y", patch: [] },
    { op: "setNet", patch: new Date(0) }, { op: "setBlock", id: "x", patch: { extra: () => 0 } },
    { op: "setLink", id: "missing", patch: { id: "changed" } },
    { op: "setNet", patch: "name" }, { op: "setSymbol", symbol: [] }, { op: "setSymbol", symbol: { name: 4 } },
    { op: "addBlock", block: { id: "b", kind: "linear", paths: "train" } },
    { op: "addBlock", block: { id: "b", kind: "input", parent: 4 } },
    { op: "connect", link: { id: "l", from: "x", to: false } },
    { op: "connect", link: { id: "l", from: "x", to: "y", paths: [null] } },
    { op: "addPath", path: { id: "p" } },
    { op: "setLink", id: "x-to-y", patch: { paths: 1 } },
    { op: "setBlock", id: "x", patch: { paths: ["train", false] } },
    { op: "setBlock", id: "x", patch: { id: "x" } }, { op: "setLink", id: "x-to-y", patch: { id: null } },
    ...["id", "blocks", "links", "symbols", "paths", "version", "groophNet", "unknown"].map((key) => ({ op: "setNet", patch: { [key]: null } })),
  ];
  const saved = structuredClone(start);
  for (const op of bad) {
    const result = applyNetOps(start, [{ op: "setNet", patch: { name: "Changed" } }, op as NetOp, { op: "removePath", id: "p" }]);
    assert.equal(result.net, start);
    assert.deepEqual(start, saved);
    assert.deepEqual(result.issues.map((i) => i.code), ["E_SCHEMA"], JSON.stringify(op));
    assert.match(result.issues[0]!.message, /ops\[1\]/);
  }
  for (const ops of [undefined, null, {}, "ops"]) {
    assert.equal(applyNetOps(start, ops as NetOp[]).issues[0]?.code, "E_SCHEMA");
  }
});

test("JSON patches remove optional fields with null and still require names, kinds, and endpoints", () => {
  const source: Net = {
    ...start, description: "Example", flow: "right", sources: [{ title: "Paper" }],
    blocks: [{ ...start.blocks[0]!, params: { width: 4 }, paths: [], note: "Input", place: { lane: 1 }, repeat: 2 }, start.blocks[1]!],
    links: [{ ...start.links[0]!, label: "Input", role: "data", shape: "B × 4", paths: [] }],
  };
  const ops: NetOp[] = [
    { op: "setNet", patch: { description: null, flow: null, sources: null } },
    { op: "setBlock", id: "x", patch: { params: null, paths: null, note: null, place: null, repeat: null, parent: null } },
    { op: "setLink", id: "x-to-y", patch: { shape: null, label: null, role: null, paths: null } },
  ];
  assert.deepEqual(applyNetOps(source, JSON.parse(JSON.stringify(ops))), { net: start, issues: [] });
  for (const op of [
    { op: "setNet", patch: { name: null } }, { op: "setBlock", id: "x", patch: { kind: null } },
    { op: "setLink", id: "x-to-y", patch: { from: null } },
  ]) {
    const result = applyNetOps(source, JSON.parse(JSON.stringify([op])));
    assert.equal(result.net, source);
    assert.deepEqual(result.issues.map((i) => i.code), ["E_SCHEMA"]);
  }
});

test("the edited net owns its nested objects, including unchanged fields and incoming payloads", () => {
  const source: Net = {
    ...start, sources: [{ title: "Paper" }], paths: [{ id: "p", name: "Path" }], symbols: [{ name: "N" }],
    blocks: [{ id: "x", kind: { custom: "Layer" }, params: { width: 4 }, paths: ["p"], place: { lane: 1 } }, start.blocks[1]!],
    links: [{ ...start.links[0]!, paths: ["p"] }],
  };
  const ops: NetOp[] = [
    { op: "setBlock", id: "y", patch: { params: { width: 8 }, place: { lane: 2 } } },
    { op: "addPath", path: { id: "q", name: "Query" } }, { op: "setSymbol", symbol: { name: "M" } },
    { op: "addBlock", block: { id: "z", kind: { custom: "End" }, paths: ["q"] } },
    { op: "connect", link: { id: "extra", from: "y", to: "z", paths: ["q"] } },
  ];
  const saved = structuredClone({ source, ops });
  const { net, issues } = applyNetOps(source, ops);
  assert.deepEqual(issues, []);
  for (const block of net.blocks) {
    if (typeof block.kind === "object") block.kind.custom = "Changed";
    if (block.params) block.params.width = 1;
    if (block.place) block.place.lane = 0;
    block.paths?.push("other");
  }
  for (const link of net.links) link.paths!.push("other");
  for (const item of [...net.paths!, ...net.symbols!]) item.name = "Changed";
  net.sources![0]!.title = "Changed";
  assert.deepEqual({ source, ops }, saved);
  const sources = [{ title: "New" }], paths = ["p"];
  const result = applyNetOps(source, [{ op: "setNet", patch: { sources } }, { op: "setLink", id: "x-to-y", patch: { paths } }]);
  sources[0]!.title = "Changed";
  paths.pop();
  assert.equal(result.net.sources![0]!.title, "New");
  assert.deepEqual(result.net.links[0]!.paths, ["p"]);
});

test("self-parenting is a nesting cycle on add, patch, and nest", () => {
  const ops: NetOp[] = [
    { op: "addBlock", block: { id: "b", kind: "block", parent: "b" } },
    { op: "setBlock", id: "x", patch: { parent: "x" } }, { op: "nest", id: "x", parent: "x" },
  ];
  for (const op of ops) {
    const result = applyNetOps(start, [op]);
    assert.equal(result.net, start);
    assert.equal(result.issues[0]!.code, "E_NEST_CYCLE");
  }
});

test("removal frees a cyclic subtree, its links, and a path for reuse in the same batch", () => {
  const source: Net = {
    ...start, paths: [{ id: "p", name: "Training" }], symbols: [{ name: "N" }],
    blocks: [...start.blocks, { id: "a", kind: "block", parent: "b" }, { id: "b", kind: "block", parent: "a" }],
    links: [...start.links, { id: "extra", from: "x", to: "b" }],
  };
  const result = applyNetOps(source, [
    { op: "removeBlock", id: "a" }, { op: "removePath", id: "p" }, { op: "removeSymbol", name: "N" },
    { op: "addBlock", block: { id: "b", kind: "block" } }, { op: "addBlock", block: { id: "p", kind: "linear" } },
    { op: "connect", link: { id: "extra", from: "b", to: "p" } },
  ]);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.net.blocks.map((b) => b.id), ["x", "y", "b", "p"]);
  assert.ok(!Object.hasOwn(result.net, "paths") && !Object.hasOwn(result.net, "symbols"));
});

test("removing a duplicate link or path keeps an id reserved by another owner", () => {
  for (const op of ["removeLink", "removePath"] as const) {
    const net = op === "removeLink" ? { ...start, id: "x-to-y" } : { ...start, paths: [{ id: "demo", name: "Path" }] };
    const result = applyNetOps(net, [
      { op, id: net.id }, { op: "addBlock", block: { id: net.id, kind: "input" } }, { op: "removeBlock", id: net.id },
    ]);
    assert.equal(result.net, net);
    assert.deepEqual(result.issues.map((i) => i.code), ["E_DUPLICATE_ID"]);
    assert.match(result.issues[0]!.message, /ops\[1\]/);
  }
});

test("an imported net can lose one dangling link at a time without accepting a new error", () => {
  const broken = { ...start, links: [...start.links, ...["one", "two"].map((id) => ({ id, from: "x", to: "missing" }))] };
  const first = applyNetOps(broken, [{ op: "removeLink", id: "one" }]);
  assert.deepEqual(first.net.links.map((l) => l.id), ["x-to-y", "two"]);
  assert.deepEqual(first.issues.map(({ code, at }) => [code, at]), [["E_DANGLING_REF", ["two"]]]);
  const second = applyNetOps(first.net, [{ op: "removeLink", id: "two" }]);
  assert.deepEqual(second, { net: start, issues: [] });
  const cycle = applyNetOps(broken, [{ op: "nest", id: "x", parent: "y" }, { op: "nest", id: "y", parent: "x" }]);
  assert.equal(cycle.net, broken);
  assert.equal(cycle.issues[0]?.code, "E_NEST_CYCLE");
});

test("deleting a duplicate block leaves its other owner and connections intact", () => {
  const net = { ...start, blocks: [{ id: "x", kind: "linear" as const }, ...start.blocks] };
  assert.deepEqual(applyNetOps(net, [{ op: "removeBlock", id: "x" }]), { net: start, issues: [] });
});

test("removing the last path clears both empty and explicit memberships", () => {
  const net = { ...start, paths: [{ id: "p", name: "Route" }],
    blocks: start.blocks.map((b) => ({ ...b, paths: [] })), links: start.links.map((l) => ({ ...l, paths: ["p"] })) };
  assert.deepEqual(applyNetOps(net, [{ op: "removePath", id: "p" }]), { net: start, issues: [] });
});
