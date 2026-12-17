import { BLOCK_KINDS, applyNetOps, layoutNet, netPicture, type Net, type NetOp } from "@grooph/core/net";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addBlock, canContain, connection, editPath, editSymbol, paramValue, parentChoices, removePath, repeatValue, setParams, setRepeat, subtree } from "../src/doc/netEdits.js";
import { NetStore } from "../src/doc/netStore.js";
import { MERGE_WINDOW_MS, UNDO_LIMIT } from "../src/doc/store.js";
import { BlockInspector } from "../src/ui/net/Inspector.js";
import { KindPicker } from "../src/ui/net/KindPicker.js";

const net: Net = {
  groophNet: 0, id: "example", name: "Example", version: 1,
  symbols: [{ name: "N", value: "4" }, { name: "B" }],
  paths: [{ id: "train", name: "Training" }, { id: "infer", name: "Inference" }],
  blocks: [
    { id: "box", kind: "attention" },
    { id: "group", kind: "block", parent: "box" },
    { id: "norm", kind: "norm", parent: "group", repeat: "N", parallel: true, paths: ["train"], params: { type: "layer" } },
    { id: "output", kind: "output" },
  ],
  links: [{ id: "scores", from: "norm", to: "output", paths: ["train", "infer"] }],
};
const rename = (name: string): NetOp[] => [{ op: "setNet", patch: { name } }];

describe("the open net", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("merges typing within one field and ends the step on a pause, a different field, or a tap", () => {
    const store = new NetStore(net, async () => {});
    store.apply(rename("A"), "name");
    vi.advanceTimersByTime(MERGE_WINDOW_MS - 1);
    store.apply(rename("AB"), "name");
    vi.advanceTimersByTime(MERGE_WINDOW_MS);
    store.apply(rename("ABC"), "name");
    store.apply([{ op: "setNet", patch: { description: "Brief" } }], "description");
    store.apply([{ op: "setNet", patch: { flow: "up" } }]);
    store.undo();
    expect(store.get().net.description).toBe("Brief");
    store.undo();
    expect(store.get().net).toEqual({ ...net, name: "ABC" });
    store.undo();
    expect(store.get().net.name).toBe("AB");
    store.undo();
    expect(store.get().net).toBe(net);
    expect(store.get().canUndo).toBe(false);
    store.redo();
    expect(store.get().net.name).toBe("AB");
    store.apply(rename("C"), "name");
    expect(store.get().canRedo).toBe(false);
    store.undo();
    expect(store.get().net.name).toBe("AB");
  });

  it("bounds the stack and restores checks on undo and redo", () => {
    const store = new NetStore(net, async () => {});
    for (let i = 0; i < UNDO_LIMIT + 2; i++) store.apply(rename(String(i)));
    while (store.get().canUndo) store.undo();
    expect(store.get().net.name).toBe("1");
    const join = () => store.get().issues.some((issue) => issue.code === "W_JOIN_ONE_INPUT");
    store.apply([{ op: "setBlock", id: "output", patch: { kind: "add" } }, setRepeat("norm", null)]);
    expect(join()).toBe(true);
    store.undo();
    expect(join()).toBe(false);
    store.redo();
    expect(join()).toBe(true);
  });

  it("keeps the whole net, its issues, and redo on refusal, and never saves a failed edit", async () => {
    const save = vi.fn(async () => {});
    const store = new NetStore(net, save);
    store.apply(rename("New"));
    store.undo();
    await store.flush();
    const before = store.get();
    for (const [from, to] of [["box", "norm"], ["norm", "box"]]) {
      expect(store.apply([...rename("Wrong"), { op: "connect", link: { id: "bad", from, to } }])).toBe(false);
      expect(store.get().refusal).toContain("one inside the other");
      expect(store.get().net).toBe(net);
      expect(store.get().issues).toBe(before.issues);
      expect(store.get().canRedo).toBe(true);
    }
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenCalledTimes(1);
    store.redo();
    expect(store.get().refusal).toBeUndefined();
  });

  it("debounces device writes, flushes a pending undo, and retries a failed transaction", async () => {
    const save = vi.fn(async (_net: Net) => {});
    const store = new NetStore(net, save);
    store.apply(rename("A"), "name");
    await vi.advanceTimersByTimeAsync(200);
    store.apply(rename("B"), "name");
    await vi.advanceTimersByTimeAsync(249);
    expect(save).not.toHaveBeenCalled();
    expect(store.get().saving).toBe("saving");
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledWith({ ...net, name: "B" }, 0);
    expect(store.get().saving).toBe("saved");
    store.undo();
    save.mockRejectedValueOnce(new Error("Full"));
    await store.flush();
    expect(store.get().saving).toBe("failed");
    await store.flush();
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenLastCalledWith(net, 0);
    expect(save).toHaveBeenCalledTimes(3);
    expect(store.get().saving).toBe("saved");
  });

  it.each([true, false])("writes one snapshot at a time, even when the second promise resolves first (%s)", async (early) => {
    const pending: (() => void)[] = [];
    const writes = [0, 1].map(() => new Promise<void>((resolve) => pending.push(resolve)));
    const finished: string[] = [];
    const save = vi.fn(async ({ name }: Net) => {
      await writes.shift();
      finished.push(name);
    });
    const store = new NetStore(net, save);
    store.apply(rename("First"));
    const first = store.flush();
    store.apply(rename("Intermediate"));
    const second = store.flush();
    store.apply(rename("Latest"));
    if (early) pending[1]();
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(finished).toEqual([]);
    pending[0]();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    if (!early) {
      expect(store.get().saving).toBe("saving");
      pending[1]();
    }
    await Promise.all([first, second]);
    expect(finished).toEqual(["First", "Latest"]);
    expect(store.get().saving).toBe("saved");
  });

  it("does not write or spend an undo step on an equivalent edit", async () => {
    const save = vi.fn(async () => {});
    const store = new NetStore(net, save);
    store.apply(rename(net.name));
    store.apply([setParams("norm", [["type", "layer"]])]);
    await vi.runAllTimersAsync();
    expect(store.get().canUndo).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps every character immediately and draws the latest draft after 150 ms", () => {
    const store = new NetStore(net, async () => {});
    for (const name of ["A", "AB", "ABC"]) {
      store.apply(rename(name), "name");
      vi.advanceTimersByTime(49);
      expect(store.get().drawing).toBe(net);
      expect(store.get().net.name).toBe(name);
    }
    vi.advanceTimersByTime(3);
    expect(store.get().drawing.name).toBe("ABC");
    store.apply(rename("ABCD"), "name");
    store.undo();
    vi.advanceTimersByTime(200);
    expect(store.get().drawing).toBe(net);
  });

  it("evicts the oldest snapshots by UTF-8 size and preserves the remaining redo order", () => {
    const store = new NetStore({ ...net, description: "字".repeat(1_200_000) }, async () => {});
    for (let i = 1; i <= 8; i++) store.apply(rename(String(i)));
    while (store.get().canUndo) store.undo();
    expect(store.get().net.name).toBe("3");
    while (store.get().canRedo) store.redo();
    expect(store.get().net.name).toBe("8");
  });
});

it("reads parameter rows as strings, numbers, or booleans and offers the listed choices", () => {
  const rows = ["-2.5", "1e3", "true", "false", "", "Infinity", "B × 4"].map(paramValue);
  expect(rows).toEqual([-2.5, 1000, true, false, "", "Infinity", "B × 4"]);
  const op = setParams("norm", [["type", "rms"], ["size", rows[0]], ["masked", rows[2]]]);
  const changed = applyNetOps(net, [op]).net;
  const block = changed.blocks[2];
  expect(block.params).toEqual({ type: "rms", size: -2.5, masked: true });
  const html = renderToStaticMarkup(createElement(BlockInspector, {
    net: changed, block, focus: false, apply: () => true, choose: () => {}, fold: () => {},
  }));
  expect(html).toContain('value="rms" selected');
  expect(html).toContain('value="layer"');
  expect(applyNetOps(changed, [setParams("norm", [])]).net.blocks[2]).not.toHaveProperty("params");
});

it("only accepts whole repeats of two or more or known symbols and removes parallel with the repeat", () => {
  expect(["", "1", "2", "10", "2.5", "N", "unknown"].map((s) => repeatValue(net, s)))
    .toEqual([null, undefined, 2, 10, undefined, "N", undefined]);
  const block = applyNetOps(net, [setRepeat("norm", null)]).net.blocks[2];
  expect(block.repeat).toBeUndefined();
  expect(block.parallel).toBeUndefined();
  const edited = applyNetOps(net, editSymbol(net, 0, { name: "Layers", value: "4" })).net;
  expect(edited.symbols?.map((s) => s.name)).toEqual(["Layers", "B"]);
  expect(edited.blocks[2].repeat).toBe("Layers");
});

it("excludes the block and all its insides from parent choices in any document order", () => {
  const reversed = { ...net, blocks: net.blocks.toReversed() };
  expect(parentChoices(reversed, "box").map((b) => b.id)).toEqual(["output"]);
  expect(parentChoices(net, "group").map((b) => b.id)).toEqual(["box", "output"]);
  expect(subtree(net, "box").size).toBe(3);
});

it("keeps ordered memberships on path edits and distinguishes no paths from all paths on removal", () => {
  const changed = applyNetOps(net, editPath(net, 0, { id: "fit", name: "Fit" })).net;
  expect(changed.paths?.map((p) => p.id)).toEqual(["fit", "infer"]);
  expect(changed.links[0].paths).toEqual(["fit", "infer"]);
  expect(changed.blocks[2].paths).toEqual(["fit"]);
  const removed = applyNetOps(changed, [removePath("fit")]).net;
  expect(removed.blocks[2].paths).toEqual([]);
  expect(removed.blocks[0].paths).toBeUndefined();
  expect(removed.links[0].paths).toEqual(["infer"]);
  expect(net.blocks[2].paths).toEqual(["train"]);
});

it("adds inside a chosen box and connects after a leaf in its own box", () => {
  const [box, group, leaf] = net.blocks;
  expect(addBlock(net, "input").ops).toEqual([{ op: "addBlock", block: { id: "input", kind: "input" } }]);
  expect(addBlock(net, "norm", box, true).block).toEqual({ id: "norm-2", kind: "norm", parent: box.id });
  const empty = applyNetOps(net, [{ op: "removeBlock", id: leaf.id }]).net;
  const inside = addBlock(empty, "conv", group);
  expect(inside.block.parent).toBe(group.id);
  expect(inside.ops).toHaveLength(1);
  const { block, ops } = addBlock(net, "conv", leaf);
  expect(block.parent).toBe("group");
  const changed = applyNetOps(net, ops).net;
  expect(changed.links.at(-1)).toEqual({ from: leaf.id, to: block.id, id: "norm-to-conv", paths: ["train"] });
  expect(layoutNet(changed, { open: "all" }).links.some((l) => l.id === "norm-to-conv")).toBe(true);
});

it("draws a row of three blocks and flags a join until the second input arrives", () => {
  const input = { id: "input", kind: "input" } as const;
  const output = { id: "output", kind: "output" } as const;
  const blank = { ...net, paths: undefined, blocks: [input, output], links: [{ id: "io", from: "input", to: "output", shape: "B × 4" }] };
  const { ops, block } = addBlock(blank, "linear", input);
  const row = applyNetOps(blank, ops);
  expect(row.net.links).toEqual([{ id: "io", from: "linear", to: "output", shape: "B × 4" }, connection(blank, input, block)]);
  expect(row.issues).toEqual([]);
  expect(netPicture(row.net)).toContain("B × 4");
  const join = applyNetOps(row.net, [{ op: "setBlock", id: block.id, patch: { kind: "add" } }]);
  expect(join.issues.map((i) => i.code)).toEqual(["W_JOIN_ONE_INPUT"]);
  const fixed = applyNetOps(join.net, [{ op: "connect", link: connection(join.net, input, block) }]);
  expect(fixed.issues).toEqual([]);
});

it("offers every built-in kind with a description and keeps custom text available", () => {
  const html = renderToStaticMarkup(createElement(KindPicker, { choose: () => {} }));
  expect(html).toContain("Model layers");
  expect(html).toContain("Pipeline blocks");
  expect(html).toContain("Custom kind");
  for (const kind of BLOCK_KINDS) {
    expect(html).toContain(`aria-describedby="kind-${kind}"`);
    expect(html).toContain(`id="kind-${kind}"`);
  }
});

it("gives a connection the shared paths of the two ends, including an explicitly empty list", () => {
  const [a, b] = net.blocks;
  expect(connection(net, a, b)).not.toHaveProperty("paths");
  expect(connection(net, a, { ...b, paths: ["infer"] }).paths).toEqual(["infer"]);
  expect(connection(net, { ...a, paths: ["train"] }, { ...b, paths: ["infer"] }).paths).toEqual([]);
});

it("offers placement for empty boxes, defaults to after for specialized kinds, and stays inside on the next Add", () => {
  for (const kind of ["attention", "feed-forward", "model", { custom: "Stack" }] as const) {
    const box = { id: "layer", kind };
    const start = { ...net, blocks: [box], links: [] };
    expect(canContain(start, box)).toBe(true);
    expect(addBlock(start, "norm", box).block.parent).toBeUndefined();
    const inner = addBlock(start, "norm", box, true);
    const next = applyNetOps(start, inner.ops).net;
    const after = addBlock(next, "activation", inner.block);
    expect(after.block.parent).toBe("layer");
    expect(applyNetOps(next, after.ops).net.links[0]).toMatchObject({ from: "norm", to: "activation" });
  }
});

it("restores empty memberships after renaming the first path and clears them after the last removal", () => {
  const source = { ...net, links: [{ ...net.links[0], paths: [] }] };
  const result = applyNetOps(source, editPath(source, 0, { id: "new", name: "New" })).net;
  expect(result.links[0].paths).toEqual([]);
  const final = applyNetOps(result, [removePath("new"), removePath("infer")]).net;
  for (const item of [final, ...final.blocks, ...final.links]) expect(item).not.toHaveProperty("paths");
});
