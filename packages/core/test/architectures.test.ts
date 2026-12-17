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
    if (link.role === "update" || link.role === "gradient" || (id === "rag-pipeline" && !link.shape)) continue;
    const dims = link.shape!.split(" × ");
    assert.equal(dims[0], link.id === "doc-embedding-to-store" ? "M" : "B");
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
  for (const prefix of ["enc", "dec"]) assert.equal(block(prefix + "-position").name, "Positional encoding");
  const wrappers = net.blocks.filter((b) => b.name === "Add & norm");
  assert.equal(wrappers.length, 5);
  for (const b of wrappers) {
    assert.equal(b.kind, "norm");
    assert.equal(b.params?.type, "layer");
  }
  assert.match(block("dec-cross-q").formula!, /X_dec/);
  for (const p of ["k", "v"]) assert.match(block("dec-cross-" + p).formula!, /H_enc/);
  assert.match(block("loss").note!, /label smoothing.*0\.1/i);
  for (const from of ["linear", "targets"]) assert.deepEqual(edge(from, "loss").paths, ["train"]);
  assert.deepEqual(edge("bos", "shifted-outputs").paths, ["infer"]);
  assert.equal(edge("next-token", "append").shape, "B × 1");
  assert.equal(edge("shifted-outputs", "append").shape, "B × m");
  assert.equal(edge("append", "shifted-outputs").shape, "B × m_next");
  assert.equal(edge("append", "shifted-outputs").back, true);
  assert.equal(block("generated").kind, "output");
  assert.match(block("append").note!, /<eos>/);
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
  assert.equal(block("tokens").kind, "state");
  edge("prompt", "tokens");
  assert.equal(block("generated").kind, "output");
  assert.match(block("masked-attn").formula!, /Concat.*Wᴼ/);
  assert.equal(block("masked-attn").params?.d_k, "d_k");
  assert.deepEqual(block("token-embedding").params, { vocab: "V", dim: "d_model" });
  assert.equal(block("position").params?.max, "n_ctx");
});

for (const id of ids) test(`${id} has consistent dimensions through spatial operations, projections, joins, and reshapes`, () => {
  const { net, incoming, block } = architecture(id);
  const values = settings(net);
  const dim = (s: string | number) => values[s] ?? (Number(s) || s);
  const product = (s: string | number) => {
    const parts = String(s).split(" × ").map(dim);
    return parts.length === 1 ? parts[0] : parts.reduce<number>((n, x) => n * Number(x), 1);
  };
  for (const b of net.blocks) {
    if (!["conv", "pool", "crop", "linear", "concat", "reshape"].includes(String(b.kind))) continue;
    const inputs = incoming(b.id).map((l) => l.shape!.split(" × ").map(dim));
    const expected = [...inputs[0]!];
    const p = b.params!;
    if (b.kind === "linear") {
      assert.equal(expected.pop(), product(p.in as string), b.id);
      expected.push(product(p.out as string)!);
    } else if (b.kind === "reshape") {
      expected.splice(1, expected.length, expected.slice(1).reduce<number>((a, n) => a * Number(n), 1));
    } else if (b.kind === "concat") {
      const axis = expected.length === 4 ? 1 : expected.length - 1;
      const rest = (dims: (string | number)[]) => dims.filter((_, i) => i !== axis);
      expected[axis] = incoming(b.id).reduce((sum, l, i) => {
        assert.deepEqual(rest(inputs[i]!), rest(expected));
        let source = block(l.from), copies = 1;
        while (source.parent && source.parent !== b.parent) {
          source = block(source.parent);
          if (source.parallel) copies *= Number(dim(source.repeat!));
        }
        return sum + copies * Number(inputs[i]![axis]);
      }, 0);
    } else {
      if (p.channels) expected[1] = Number(p.channels);
      const kernels = String(p.kernel).split(" × ").map(Number);
      for (const axis of [2, 3]) {
        const n = Number(expected[axis]), k = kernels[axis - 2] ?? kernels[0]!, stride = Number(p.stride), pad = Number(p.padding);
        const out = b.kind === "crop" ? n - 2 * Number(p.border) : p.transposed ?
          (n - 1) * stride - 2 * pad + k : Math.floor((n + 2 * pad - k) / stride) + 1;
        assert.ok(Number.isInteger(out) && out > 0);
        expected[axis] = out;
      }
    }
    const outputs = net.links.filter((l) => l.from === b.id);
    assert.ok(outputs.length);
    for (const l of outputs) assert.deepEqual(l.shape!.split(" × ").map(dim), expected, l.id);
  }
});

for (const [id, targets] of Object.entries({
  "cnn-classifier": ["classifier"], "diffusion-loop": ["unet"], "gpt-decoder": ["decoder"],
  transformer: ["enc-layer", "dec-layer"], vae: ["encoder", "decoder"],
})) test(`${id} sends batch-mean gradients to its optimizer and returns parameter updates`, () => {
  const { net, incoming, block, edge } = architecture(id);
  const [gradient] = incoming("optimizer");
  assert.ok(gradient);
  assert.deepEqual(net.links.filter((l) => l.role === "gradient"), [gradient]);
  assert.equal(incoming("optimizer").length, 1);
  assert.equal(gradient.label, "∇θ L");
  assert.equal(gradient.shape, undefined);
  assert.deepEqual(gradient.paths, ["train"]);
  assert.match(block(gradient.from).note!, /averag.*batch/i);
  for (const id of targets) {
    const update = edge("optimizer", id);
    assert.equal(update.role, "update");
    assert.equal(update.back, true);
    assert.deepEqual(update.paths, ["train"]);
  }
});

test("both branches downsample in the middle ResNet block", () => {
  const { block, incoming, edge } = architecture("resnet-block");
  for (const branch of ["conv-1", "projection"]) assert.equal(block("downsample-" + branch).params?.stride, 2);
  assert.deepEqual(incoming("downsample-add").map((l) => l.shape), Array(2).fill("B × 128 × 28 × 28"));
  assert.equal(edge("downsample-projection-bn", "downsample-add").role, undefined);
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
    assert.equal(copy.role, undefined);
    assert.match(block(up + "-crop").note!, /pixels per side/);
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
  assert.match(architecture("cnn-classifier").net.description!, /modern.*LeNet-5/i);
  assert.equal(edge("optimizer", "classifier").role, "update");
  assert.doesNotMatch(netPicture(architecture("cnn-classifier").net, { open: "all" }), /…<\/text>/);
});

test("the VAE computes KL from both heads and samples the prior independently", () => {
  const { block, incoming, edge } = architecture("vae");
  assert.match(block("reparameterize").formula!, /exp\(½ log σ²\) ⊙ ε/);
  assert.match(block("loss").formula!, /−ELBO/);
  assert.match(block("reparameterize").note!, /differentiable/);
  assert.deepEqual(incoming("kl").map((l) => l.from), ["mu", "log-var"]);
  assert.deepEqual(incoming("recon-loss").map((l) => l.from), ["x", "reconstruction"]);
  assert.deepEqual(edge("prior", "dec-linear").paths, ["generate"]);
  for (const id of ["encoder", "decoder"]) assert.equal(edge("optimizer", id).role, "update");
});

test("diffusion uses the actual training noise and closes the reverse cycle through the state", () => {
  const { block, edge, incoming } = architecture("diffusion-loop");
  assert.match(block("reverse").note!, /σ_t² = β_t/);
  assert.match(block("unet").note!, /padded.*time-conditioned/i);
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
  assert.equal(edge("doc-embedding", "store").shape, "M × d");
  assert.equal(edge("retrieve", "prompt").shape, "B × k");
  for (const id of ["doc-embedding", "query-embedding"]) assert.match(block(id).note!, /text encoder/);
  assert.deepEqual(edge("question", "prompt").paths, ["query"]);
  assert.equal(edge("retrieve", "prompt").role, "condition");
});
