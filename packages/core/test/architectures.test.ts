import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  canonicalizeNet, layoutNet, netMermaid, netOutline, netPicture, parseNetText, readMermaidSyntax, validateNet,
  type Net,
} from "../src/index.js";
import { read, repoRoot } from "./helpers.js";

const root = join(repoRoot, "architectures");
const ids = ["cnn-classifier", "diffusion-loop", "gpt-decoder", "rag-pipeline", "resnet-block", "transformer", "unet", "vae"];
const file = (id: string) => `${id}.grooph-net.json`;
const source = (id: string) => read(join(root, file(id)));

function architecture(id: string) {
  const net = parseNetText(source(id)).net!;
  const block = (id: string) => net.blocks.find((b) => b.id === id)!;
  const incoming = (id: string) => net.links.filter((l) => l.to === id);
  const edge = (from: string, to: string) => {
    const link = incoming(to).find((l) => l.from === from);
    assert.ok(link, `${from} → ${to}`);
    return link;
  };
  return { net, block, incoming, edge };
}

test("the catalog covers all eight documents and credits their sources", () => {
  assert.deepEqual(readdirSync(root).filter((name) => name.endsWith(".grooph-net.json")).sort(), ids.map(file).sort());
  const expected = ids.map((id) => {
    const { name, description, sources, blocks, links } = architecture(id).net;
    assert.ok(description && sources?.length);
    for (const s of sources) assert.ok(s.authors && s.year && s.url?.startsWith("https://"));
    return { id, name, description, sources, blocks: blocks.length, links: links.length, file: file(id) };
  });
  assert.deepEqual(JSON.parse(read(join(root, "index.json"))), { architectures: expected });
});

for (const id of ids) test(`${id} is canonical, has no issues, fits a phone, and matches its SVG and Mermaid files`, () => {
  const { net, issues } = parseNetText(source(id));
  assert.deepEqual(issues, []);
  assert.ok(net);
  assert.equal(net.id, id);
  assert.deepEqual(validateNet(net), []);
  assert.equal(canonicalizeNet(net), source(id));
  const symbols = new Map(net.symbols!.map((s) => [s.name, s.meaning]));
  assert.equal(symbols.get("B"), "batch size");
  for (const meaning of symbols.values()) assert.match(meaning!, /^[a-z]/);
  for (const link of net.links) {
    if (link.role === "update" || (id === "rag-pipeline" && !link.shape)) continue;
    const dims = link.shape!.split(" × ");
    assert.equal(dims[0], "B");
    for (const dim of dims) assert.ok(/^\d+$/.test(dim) || symbols.has(dim), link.id + " " + dim);
  }
  assert.equal(layoutNet(net).width, 400);
  assert.equal(netOutline(net).split("\n").length, net.blocks.length);
  for (const theme of ["light", "dark"] as const) {
    const path = join(root, "pictures", id + (theme === "dark" ? ".dark.svg" : ".svg"));
    assert.equal(netPicture(net, { theme }), read(path), path);
  }
  const code = netMermaid(net);
  assert.equal(code, read(join(root, "mermaid", id + ".mmd")));
  const flow = readMermaidSyntax(code);
  assert.ok(flow.ok, JSON.stringify(flow));
  assert.equal(flow.edges.length, net.links.length);
});

const settings = (net: Net) => Object.fromEntries(net.symbols!.filter((s) => s.value).map((s) => [s.name, Number(s.value)]));
test("the Transformer broadcasts encoder keys and values and masks only decoder self-attention", () => {
  const { net, block, edge } = architecture("transformer");
  assert.deepEqual(settings(net), { N: 6, h: 8, d_model: 512, d_k: 64, d_v: 64, d_ff: 2048 });
  for (const id of ["enc-layer", "dec-layer"]) {
    assert.equal(block(id).repeat, "N");
    assert.ok(!block(id).parallel);
  }
  const layout = layoutNet(net, { open: ["enc-layer", "dec-layer"] });
  const [encoder, decoder] = layout.frames;
  assert.equal(encoder!.rank, decoder!.rank);
  assert.ok(encoder!.x + encoder!.width < decoder!.x);
  assert.deepEqual(layout.links.filter((l) => l.broadcast).map((l) => [l.from, l.to, l.label]),
    [["enc-ff-add-norm", "dec-cross-attn", "K, V"]]);
  for (const projection of ["k", "v"]) assert.equal(edge("enc-ff-norm", "dec-cross-" + projection).broadcast, true);
  assert.equal(edge("dec-cross-sdpa-scale", "dec-cross-sdpa-softmax").shape, "B × m × n");
  assert.equal(block("dec-mha").params?.masked, true);
  assert.equal(block("dec-cross-attn").params?.cross, true);
  assert.equal(net.blocks.filter((b) => b.name === "Mask").length, 1);
  edge("dec-self-sdpa-scale", "dec-self-sdpa-mask");
  edge("dec-self-sdpa-mask", "dec-self-sdpa-softmax");
  for (const p of ["enc-self", "dec-self", "dec-cross"]) {
    assert.equal(block(p + "-head").repeat, "h");
    assert.equal(block(p + "-head").parallel, true);
    for (const q of ["q", "k", "v"]) assert.equal(block(p + "-" + q).parent, p + "-head");
    edge(p + "-sdpa-sum", p + "-concat");
  }
  assert.equal(net.links.filter((l) => l.role === "skip").length, 5);
  assert.deepEqual(["enc-embedding", "dec-embedding", "linear"].map((id) => block(id).weights), ["tokens", "tokens", "tokens"]);
  assert.deepEqual(edge("targets", "shifted-outputs").paths, ["train"]);
  assert.equal(edge("next-token", "shifted-outputs").back, true);
});

test("GPT-2 normalizes inside the shortcuts and ties its head to the input", () => {
  const { net, block, edge } = architecture("gpt-decoder");
  assert.deepEqual(settings(net), { N: 12, h: 12, d_model: 768, d_k: 64, d_ff: 3072, n_ctx: 1024, V: 50257 });
  assert.equal(block("decoder").repeat, "N");
  assert.equal(block("position").params?.type, "learned");
  for (const [start, part] of [["block-input", "attn"], ["attn-add", "mlp"]] as const) {
    edge(start, part + "-norm");
    assert.equal(edge(start, part + "-add").role, "skip");
  }
  assert.equal(block("masked-attn").params?.masked, true);
  assert.equal(block("gelu").params?.fn, "GELU");
  edge("mlp-add", "final-norm");
  edge("final-norm", "lm-head");
  assert.ok(block("lm-head").weights);
  assert.equal(block("lm-head").weights, block("token-embedding").weights);
  assert.deepEqual(edge("lm-head", "loss").paths, ["train"]);
  assert.equal(edge("append", "tokens").back, true);
});

for (const id of ["resnet-block", "unet", "cnn-classifier"]) test(`${id} computes every spatial size from its settings`, () => {
  const { net, incoming } = architecture(id);
  for (const b of net.blocks) {
    if (b.kind !== "conv" && b.kind !== "pool" && b.kind !== "crop") continue;
    const [, channels, height, width] = incoming(b.id)[0]!.shape!.split(" × ");
    assert.equal(height, width);
    const p = b.params!;
    const k = Number(String(p.kernel).split(" × ")[0]), s = Number(p.stride), pad = Number(p.padding);
    const n = Number(width);
    const out = b.kind === "crop" ? n - 2 * Number(p.border) : p.transposed ? (n - 1) * s - 2 * pad + k : Math.floor((n + 2 * pad - k) / s) + 1;
    assert.ok(Number.isInteger(out) && out > 0);
    const outputs = net.links.filter((l) => l.from === b.id);
    assert.ok(outputs.length);
    for (const link of outputs) assert.equal(link.shape, `B × ${p.channels ?? channels} × ${out} × ${out}`, b.id);
  }
});

test("both branches downsample in the middle ResNet block", () => {
  const { block, incoming, edge } = architecture("resnet-block");
  for (const branch of ["conv-1", "projection"]) assert.equal(block("downsample-" + branch).params?.stride, 2);
  assert.deepEqual(incoming("downsample-add").map((l) => l.shape), Array(2).fill("B × 128 × 28 × 28"));
  assert.equal(edge("downsample-projection-bn", "downsample-add").role, "skip");
  assert.deepEqual([1, 2, 3].map((i) => block("bottleneck-conv-" + i).params?.channels), [64, 64, 256]);
});

test("U-Net crops four copies to the matching up-convolutions", () => {
  const { net, block, edge, incoming } = architecture("unet");
  for (const b of net.blocks) if (b.kind === "conv") assert.equal(b.params?.padding, 0);
  const layout = layoutNet(net);
  const box = (id: string) => layout.boxes.find((b) => b.id === id)!;
  for (const i of [1, 2, 3, 4]) {
    const down = "down-" + i, up = "up-" + i;
    assert.equal(box(down).y, box(up).y);
    assert.ok(box(down).x < box("bottom").x && box("bottom").x < box(up).x && box("bottom").y > box(up).y);
    assert.equal(block(up + "-crop").kind, "crop");
    assert.equal(edge(down + "-relu-2", up + "-crop").role, "skip");
    const copy = edge(up + "-crop", up + "-concat");
    assert.equal(copy.role, "skip");
    assert.equal(copy.shape, edge(up + "-upconv", up + "-concat").shape);
    assert.equal(Number(incoming(up + "-conv-1")[0]!.shape!.split(" × ")[1]), 2 * Number(block(up + "-upconv").params?.channels));
  }
  assert.equal(incoming("bottom-relu-1")[0]!.shape, "B × 1024 × 30 × 30");
  assert.equal(incoming("bottom-relu-2")[0]!.shape, "B × 1024 × 28 × 28");
  assert.equal(edge("class-map", "output").shape, "B × 2 × 388 × 388");
});

test("the classifier flattens 256 features, separates the linear layers, and trains on logits", () => {
  const { edge, block } = architecture("cnn-classifier");
  assert.equal(edge("pool-2", "flatten").shape, "B × 16 × 4 × 4");
  assert.equal(edge("flatten", "hidden").shape, "B × 256");
  assert.equal(block("hidden").params?.in, 16 * 4 * 4);
  assert.equal(edge("hidden", "relu").shape, edge("relu", "logits").shape);
  assert.equal(block("relu").params?.fn, "ReLU");
  assert.deepEqual(edge("logits", "cross-entropy").paths, ["train"]);
  assert.deepEqual(edge("logits", "softmax").paths, ["infer"]);
  assert.equal(edge("cross-entropy", "classifier").role, "gradient");
  assert.equal(edge("optimizer", "classifier").role, "update");
  assert.doesNotMatch(netPicture(architecture("cnn-classifier").net, { open: "all" }), /…<\/text>/);
});

test("the VAE computes KL from both heads and samples the prior independently", () => {
  const { block, incoming, edge } = architecture("vae");
  assert.match(block("reparameterize").formula!, /exp\(½ log σ²\) ⊙ ε/);
  assert.deepEqual(incoming("kl").map((l) => l.from), ["mu", "log-var"]);
  assert.deepEqual(incoming("recon-loss").map((l) => l.from), ["x", "reconstruction"]);
  assert.deepEqual(edge("prior", "dec-linear").paths, ["generate"]);
  for (const id of ["encoder", "decoder"]) assert.equal(edge("optimizer", id).role, "update");
});

test("diffusion uses the actual training noise and closes the reverse cycle through the state", () => {
  const { block, edge, incoming } = architecture("diffusion-loop");
  edge("epsilon", "loss");
  assert.equal(edge("train-t", "unet").role, "condition");
  assert.deepEqual(incoming("reverse").map((l) => l.from).sort(), ["state", "t", "unet", "z"]);
  assert.match(block("z").formula!, /z = 0 at t = 1/);
  const loop = edge("reverse", "state");
  assert.equal(loop.back, true);
  assert.equal(loop.label, "t = T … 2");
  assert.deepEqual(loop.paths, ["sample"]);
  edge("state", "unet");
  assert.equal(edge("reverse", "output").label, "t = 1");
});

test("retrieval keeps the chunk text, ties the embeddings, and passes the original question to the prompt", () => {
  const { block, edge } = architecture("rag-pipeline");
  assert.equal(block("doc-embedding").weights, "retrieval");
  assert.equal(block("query-embedding").weights, "retrieval");
  assert.deepEqual(edge("chunk", "store").paths, ["index"]);
  assert.equal(edge("doc-embedding", "store").shape, "B × d");
  assert.deepEqual(edge("question", "prompt").paths, ["query"]);
  assert.equal(edge("retrieve", "prompt").role, "condition");
});
