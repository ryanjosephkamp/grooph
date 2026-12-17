import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deflateRawSync, inflateRawSync } from "node:zlib";

import { decodeSharePayloadWith as decodeWithLoader, toBase64Url } from "../src/share-viewer.js";
import { Ajv2020 } from "ajv/dist/2020.js";

import {
  BLOCK_FAMILY, BLOCK_KINDS, BLOCK_LABEL, FAMILY_HUE, FAMILY_LABEL, NET_CODES, NET_DOC_SIZE_LIMIT, NET_LIMITS, NET_SCHEMA_ID, PARAM_VALUES, ShareError,
  buildShareEnvelope, canonicalizeNet, decodeSharePayload, decodeSharePayloadWith, encodeSharePayload, envelopeText, hasWeights, isMapLike, isNetLike, layoutNet, netJsonSchema,
  normalizeShape, overLimit, parseGraph, parseMap, parseNet, parseNetText, parseShareEnvelope, shapeDimensions, validateNet,
  type Block, type Link, type Net,
} from "../src/index.js";
import { fixturesDir, listDirs, read, repoRoot } from "./helpers.js";

const root = join(fixturesDir, "nets");
const invalid = join(root, "invalid");
const files = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".grooph-net.json")).sort();
const valid = files(join(root, "valid"));
const folders = listDirs(invalid);
const empty: Net = { groophNet: 0, id: "demo", name: "Demo", version: 1, blocks: [], links: [] };
const block = (id: string, kind: Block["kind"] = "linear"): Block => ({ id, kind });
const link = (from: string, to: string, shape?: string): Link => ({ id: `${from}-${to}`, from, to, shape });
const parseFixture = (name: string) => parseNetText(read(join(root, "valid", `${name}.grooph-net.json`))).net!;

test("the net codes follow the checks table in order", () => {
  const guide = read(join(repoRoot, "docs", "nets.md"));
  const rows = [...guide.matchAll(/^\| `([EW]_[A-Z_]+)` \|/gm)];
  assert.deepEqual(NET_CODES, rows.map((row) => row[1]));
});

test("the design and guide name the net schema and agree on x separators", () => {
  const design = read(join(repoRoot, "DESIGN.md"));
  const guide = read(join(repoRoot, "docs", "nets.md"));
  assert.ok(design.includes("`net/schema.ts`"));
  for (const doc of [design, guide]) assert.ok(doc.includes("an `x` standing alone between spaces or digits"));
});

test("every net code has a folder of failing fixtures and every folder names a code", () => {
  assert.deepEqual(folders, [...NET_CODES].sort());
  for (const code of NET_CODES) assert.ok(files(join(invalid, code)).length >= (code === "W_ADD_SHAPES_DIFFER" ? 2 : 1), code);
  assert.ok(valid.length >= 3);
});

for (const code of folders) {
  for (const file of files(join(invalid, code))) {
    test(`nets/invalid/${code}/${file} reports only ${code}`, () => {
      const parsed = parseNetText(read(join(invalid, code, file)));
      const issues = parsed.net ? validateNet(parsed.net) : parsed.issues;
      assert.deepEqual([...new Set(issues.map((i) => i.code))], [code]);
      for (const issue of issues) {
        assert.equal(issue.severity, code.startsWith("E_") ? "error" : "warning");
        assert.ok(issue.message.length > 0);
        assert.ok(issue.at.length > 0);
      }
    });
  }
}

for (const file of valid) {
  test(`nets/valid/${file} is clean and canonical`, () => {
    const text = read(join(root, "valid", file));
    const { net, issues } = parseNetText(text);
    assert.deepEqual(issues, []);
    assert.ok(net);
    assert.equal(isNetLike(net), true);
    assert.equal(isMapLike(net), false);
    assert.equal(parseMap(net).map, undefined);
    assert.equal(parseGraph(net).doc, undefined);
    assert.deepEqual(validateNet(net), []);
    assert.equal(canonicalizeNet(net), text);
    assert.equal(canonicalizeNet(parseNetText(canonicalizeNet(net)).net!), text);
  });
}

test("the published net schema agrees with the parser on every fixture", () => {
  const schema = JSON.parse(netJsonSchema());
  assert.equal(schema.$id, NET_SCHEMA_ID);
  const check = new Ajv2020({ strict: false, allErrors: true }).compile(schema);
  for (const dir of [join(root, "valid"), ...folders.map((code) => join(invalid, code))]) {
    for (const file of files(dir)) {
      const json = JSON.parse(read(join(dir, file)));
      assert.equal(check(json), parseNet(json).net !== undefined, file);
    }
  }
});

test("the marker identifies a net even when its version is wrong or another key comes first", () => {
  for (const json of [null, [], false, 0, { grooph: 0 }, { groophMap: 0 }]) assert.equal(isNetLike(json), false);
  assert.equal(isNetLike({ id: "demo", groophNet: 1 }), true);
  assert.match(parseNet({ ...empty, groophNet: 1 }).issues[0]!.message, /^\/groophNet:/);
  assert.match(parseNetText("{").issues[0]!.message, /^\/: not valid JSON/);
  assert.deepEqual(validateNet({ ...empty, blocks: null } as unknown as Net).map((i) => i.code), ["E_SCHEMA"]);
});

test("all built-in kinds have labels and families, and a custom kind takes one line", () => {
  assert.equal(BLOCK_KINDS.length, 36);
  for (const kind of BLOCK_KINDS) {
    assert.ok(BLOCK_LABEL[kind]);
    assert.ok(BLOCK_FAMILY[kind]);
    assert.ok(parseNet({ ...empty, blocks: [block("b", kind)] }).net);
  }
  assert.equal(BLOCK_LABEL["feed-forward"], "Feed forward");
  assert.equal(BLOCK_LABEL["positional-encoding"], "Positional encoding");
  assert.equal(BLOCK_LABEL.norm, "Norm");
  assert.equal(BLOCK_LABEL.add, "Add");
  assert.equal(BLOCK_FAMILY.concat, "join");
  assert.equal(BLOCK_FAMILY.block, "plain");
  const custom = block("b", { custom: "Rotate pairs" });
  assert.ok(parseNet({ ...empty, blocks: [custom] }).net);
  for (const kind of ["rotate", { custom: "" }, { custom: "two\nlines" }, { custom: "two\u2028lines" }]) {
    const { issues } = parseNet({ ...empty, blocks: [{ ...custom, kind }] });
    assert.equal(issues[0]?.code, "E_SCHEMA");
    assert.match(issues[0]!.message, /^\/blocks\/0\/kind/);
    assert.deepEqual(issues[0]!.at, ["b"]);
  }
  const bad = parseNet({ ...empty, blocks: [{ ...custom, params: { "a~/b": [] } }] });
  assert.match(bad.issues[0]!.message, /^\/blocks\/0\/params\/a~0~1b:/);
});

test("the seven colored families precede the five neutral families in the kinds table", () => {
  assert.deepEqual([...new Set(BLOCK_KINDS.map((kind) => BLOCK_FAMILY[kind]))], Object.keys(FAMILY_LABEL));
  assert.deepEqual(Object.values(FAMILY_LABEL), [
    "Embedding", "Attention and routing", "Layers", "Normalization and regularization", "Activation", "Sampling",
    "Pipeline", "Ends", "Join", "Shape", "Math", "Plain",
  ]);
  assert.deepEqual(FAMILY_HUE, {
    embedding: "pink", attention: "orange", layers: "blue", normalization: "amber",
    activation: "green", sampling: "violet", pipeline: "teal",
  });
  assert.equal(BLOCK_FAMILY.route, "attention");
  assert.equal(BLOCK_FAMILY.dropout, "normalization");
  assert.equal(BLOCK_FAMILY.state, "ends");
  for (const kind of ["feed-forward", "linear", "conv", "recurrent"] as const) assert.equal(BLOCK_FAMILY[kind], "layers");
  for (const kind of ["reshape", "split", "crop", "pool", "upsample"] as const) assert.equal(BLOCK_FAMILY[kind], "shape");
});

test("trained weights depend on the kind and the positional encoding type, even when frozen", () => {
  assert.deepEqual(BLOCK_KINDS.filter((kind) => hasWeights(block("b", kind))), [
    "embedding", "attention", "route", "feed-forward", "linear", "conv", "recurrent", "norm",
  ]);
  for (const type of ["learned", "sinusoidal", "rotary", "alibi", "other"]) {
    assert.equal(hasWeights({ ...block("p", "positional-encoding"), params: { type }, frozen: true }), type === "learned");
  }
  assert.equal(hasWeights({ ...block("b", "linear"), frozen: true }), true);
  assert.equal(hasWeights({ ...block("b", { custom: "Gate" }), weights: "shared" }), false);
});

test("the canonical order includes sorted params and preserves unknown keys at every depth", () => {
  const value = {
    z: { z: false, a: [{ y: 1, b: 2 }, true] },
    links: [{
      future: 1, note: "Return", paths: ["train", "infer"], stopGradient: false, broadcast: true, back: true,
      role: "update", label: "Weights", shape: "B × n", to: "b", from: "b", id: "loop",
    }, link("b", "a", "B × n")],
    blocks: [{
      z: 1, place: { future: true, lane: 2, rank: 3 }, params: { stride: 1, masked: false, kernel: "3 × 3" },
      note: "Projection", paths: ["train", "infer"], frozen: false, weights: "shared", formula: "y = Wx", flow: "left",
      collapsed: true, parallel: false, repeat: 2, parent: "group",
      name: "Layer", kind: { future: true, custom: "Rotate" }, id: "b", a: 2,
    }, block("a"), block("group", "block")],
    paths: [{ future: true, description: "Fit", name: "Train", id: "train" }, { id: "infer", name: "Infer" }],
    symbols: [{ future: true, meaning: "Length", value: "8", name: "n" }, { name: "B" }],
    sources: [{ future: true, figure: "1", url: "paper.pdf", year: 2017, authors: "Z", title: "Z" }, { title: "A" }],
    a: 1, flow: "up", description: "A net", version: 1, name: "Demo", id: "demo", groophNet: 0,
  };
  const net = parseNet(value).net!;
  const text = canonicalizeNet(net);
  assert.ok(text.endsWith("}\n") && !text.includes("\r"));
  const json = JSON.parse(text);
  assert.deepEqual(json, value);
  assert.deepEqual(Object.keys(json), ["groophNet", "id", "name", "version", "description", "sources", "flow", "symbols", "paths", "blocks", "links", "a", "z"]);
  assert.deepEqual(Object.keys(json.sources[0]), ["title", "authors", "year", "url", "figure", "future"]);
  assert.deepEqual(Object.keys(json.symbols[0]), ["name", "value", "meaning", "future"]);
  assert.deepEqual(Object.keys(json.paths[0]), ["id", "name", "description", "future"]);
  assert.deepEqual(Object.keys(json.blocks[0]), [
    "id", "kind", "name", "parent", "repeat", "parallel", "collapsed", "flow", "params", "formula", "weights", "frozen", "paths", "note", "place", "a", "z",
  ]);
  assert.deepEqual(Object.keys(json.blocks[0].kind), ["custom", "future"]);
  assert.deepEqual(Object.keys(json.blocks[0].params!), ["kernel", "masked", "stride"]);
  assert.deepEqual(Object.keys(json.blocks[0].place!), ["rank", "lane", "future"]);
  assert.deepEqual(Object.keys(json.links[0]), ["id", "from", "to", "shape", "label", "role", "back", "broadcast", "stopGradient", "paths", "note", "future"]);
  assert.deepEqual(Object.keys(json.z), ["a", "z"]);
  assert.equal(canonicalizeNet(parseNetText(text).net!), text);
  assert.deepEqual(Object.keys(json.z.a[0]), ["b", "y"]);
  const issues = validateNet(net);
  assert.equal(issues.length, 10);
  assert.ok(issues.every((i) => i.code === "W_UNKNOWN_KEY"));
  assert.deepEqual(issues.find((i) => i.message.includes("/kind/future"))!.at, ["b"]);
});

test("net files and share text keep index keys after known fields and sort them alphabetically", () => {
  const params = { 2: 2, 10: 10, ["__proto__"]: true, "-x": 1 };
  const net = { ...empty, 0: { ...params }, blocks: [{ 0: "extra", ...block("b"), params }] };
  const text = canonicalizeNet(net);
  const compact = '{"groophNet":0,"id":"demo","name":"Demo","version":1,"blocks":[{"id":"b","kind":"linear",'
    + '"params":{"-x":1,"10":10,"2":2,"__proto__":true},"0":"extra"}],"links":[],"0":{"-x":1,"10":10,"2":2,"__proto__":true}}';
  assert.equal(text.replace(/\s/g, ""), compact);
  assert.deepEqual(JSON.parse(text), net);
  assert.equal(canonicalizeNet(parseNetText(text).net!), text);
  const envelope = buildShareEnvelope(net);
  const expected = '{"v":1,"kind":"net","doc":' + compact + '}';
  assert.equal(envelopeText(envelope), expected);
  const payload = encodeSharePayload(envelope, deflateRawSync);
  assert.equal(inflateRawSync(Buffer.from(payload, "base64url")).toString(), expected);
});

test("net fields use the same constraints in the runtime check and the published schema", () => {
  const check = new Ajv2020({ strict: false }).compile(JSON.parse(netJsonSchema()));
  const layer = { id: "layer", kind: "attention", params: { masked: false, heads: 8 }, repeat: 2 };
  const value = { ...empty, blocks: [layer], sources: [{ title: "Attention", authors: "Authors", year: 2017, url: "paper.pdf", figure: "1" }] };
  for (const flow of ["down", "up", "right", "left"]) {
    const doc = { ...value, flow, blocks: [{ ...layer, flow }] };
    assert.ok(check(doc) && parseNet(doc).net);
  }
  for (const change of [
    { sources: [{ title: "A", year: 2017.5 }] },
    ...[{ rank: 0.5 }, { lane: -1.25 }].map((place) => ({ blocks: [{ ...layer, place }] })),
    ...["", "   "].flatMap((blank) => [
      { name: blank }, { sources: [{ title: blank }] }, { symbols: [{ name: blank }] }, { paths: [{ id: "p", name: blank }] },
      { links: [{ ...link("a", "b"), shape: blank }] },
      ...[{ repeat: blank }, { weights: blank }, { kind: { custom: blank } }, { params: { [blank]: true } }]
        .map((patch) => ({ blocks: [{ ...layer, ...patch }] })),
    ]),
    { version: -1 }, { version: 1.1 }, { id: "Not an id" }, { flow: "sideways" },
    { sources: [{ year: 2017 }] }, { symbols: [{ name: "N", value: 4 }] }, { paths: [{ id: "train" }] },
    ...[0, 1, 2.5, -1].map((repeat) => ({ blocks: [{ ...layer, repeat }] })),
    ...[{ parallel: "true" }, { flow: "sideways" }, { formula: 1 }, { weights: false }, { frozen: 1 }]
      .map((patch) => ({ blocks: [{ ...layer, ...patch }] })),
    ...[{ broadcast: "true" }, { stopGradient: 1 }].map((patch) => ({ links: [{ ...link("a", "b"), ...patch }] })),
    { blocks: [{ ...layer, kind: { custom: "line\nbreak" } }] }, { blocks: [{ ...layer, params: { heads: null } }] },
    { links: [{ ...link("a", "b"), role: "shortcut" }] }, { links: [{ ...link("a", "b"), back: 1 }] },
  ]) {
    const doc = { ...value, ...change };
    assert.equal(check(doc), false, JSON.stringify(change));
    assert.equal(parseNet(doc).net, undefined, JSON.stringify(change));
  }
});

test("array caps are inclusive and checked before any entries or schema fields", () => {
  const check = new Ajv2020({ strict: false }).compile(JSON.parse(netJsonSchema()));
  assert.deepEqual(NET_LIMITS, { blocks: 1_000, links: 4_000, paths: 50, symbols: 200, sources: 200, pathEntries: 10_000 });
  const items = { blocks: block("b"), links: link("a", "b"), paths: { id: "p", name: "Path" }, symbols: { name: "N" }, sources: { title: "A" } };
  for (const [key, item] of Object.entries(items)) {
    const limit = NET_LIMITS[key as keyof typeof NET_LIMITS];
    const net = { ...empty, [key]: Array(limit).fill(item) };
    assert.ok(check(net) && parseNet(net).net, key);
    const tooMany = { ...empty, [key]: Array(limit + 1).fill(item) };
    assert.equal(check(tooMany), false, key);
    assert.equal(parseNet(tooMany).net, undefined);
    const over = { ...empty, groophNet: 99, id: "BAD", version: -1, [key]: Array(limit + 1).fill(null) } as unknown as Net;
    const refusal = overLimit(over, "net")!;
    assert.equal(refusal.path, `/${key}`);
    assert.deepEqual(parseNet(over).issues, [
      { code: "E_SCHEMA", severity: "error", at: [], message: `/${key}: ${refusal.message}` },
    ]);
    assert.throws(() => buildShareEnvelope(over), ShareError);
    const opened = parseShareEnvelope({ v: 1, kind: "net", doc: over });
    assert.ok(!opened.ok);
    assert.match(opened.message, /net too large/);
  }
});

test("the path entry cap counts blocks and links together before checking the fields", () => {
  const count = NET_LIMITS.pathEntries;
  const half = Array<string>(count / 2).fill("train");
  const net = { ...empty, blocks: [{ ...block("a"), paths: half }], links: [{ ...link("a", "b"), paths: half }] };
  assert.ok(parseNet(net).net);
  const over = { ...net, version: -1, blocks: [...net.blocks, { paths: [null] }] };
  const check = new Ajv2020({ strict: false }).compile(JSON.parse(netJsonSchema()));
  for (const key of ["blocks", "links"] as const) {
    const tooMany = { ...net, [key]: [{ ...net[key][0], paths: Array(count + 1).fill("train") }] };
    assert.equal(check(tooMany), false);
    assert.equal(parseNet(tooMany).net, undefined);
  }
  assert.match(overLimit(over, "net")?.message ?? "", /10,001 path entries/);
  assert.deepEqual(parseNet(over).issues.map((i) => i.code), ["E_SCHEMA"]);
  assert.match(parseNet(over).issues[0]!.message, /10,001 path entries/);
});

test("the document size warning counts the canonical text including the last newline", () => {
  const net = { ...empty, description: "" };
  assert.equal(NET_DOC_SIZE_LIMIT, 48_000);
  net.description = "a".repeat(NET_DOC_SIZE_LIMIT - canonicalizeNet(net).length);
  assert.deepEqual(validateNet(net), []);
  net.description += "b";
  assert.deepEqual(validateNet(net).map((i) => i.code), ["W_DOC_TOO_LARGE"]);
});

test("a share link round-trips a net, reports its rule issues, and refuses schema errors", () => {
  const net = parseFixture("training-pipeline");
  for (const doc of [net, { ...net, links: [link("classifier", "missing")] }]) {
    const envelope = buildShareEnvelope(doc);
    assert.equal(envelope.kind, "net");
    const payload = encodeSharePayload(envelope, deflateRawSync);
    const opened = decodeSharePayload(payload, (bytes, maxOutputLength) => inflateRawSync(bytes, { maxOutputLength }));
    assert.ok(opened.ok && opened.envelope.kind === "net");
    assert.equal(canonicalizeNet(opened.envelope.doc), canonicalizeNet(doc));
    assert.deepEqual(opened.issues, validateNet(doc));
  }
  const invalid = { ...net, links: [{}] } as Net;
  assert.throws(() => buildShareEnvelope(invalid), ShareError);
  const bad = parseShareEnvelope({ v: 1, kind: "net", doc: invalid });
  assert.ok(!bad.ok);
  assert.match(bad.details[0]!, /E_SCHEMA.*\/links\/0\/id/);
});

test("a viewer without net support refuses net links and still opens maps", () => {
  const net = parseFixture("tiny-mlp");
  const payload = encodeSharePayload(buildShareEnvelope(net), deflateRawSync);
  const inflate = (bytes: Uint8Array, maxOutputLength: number) => inflateRawSync(bytes, { maxOutputLength });
  const refused = decodeSharePayloadWith(payload, inflate, undefined);
  assert.ok(!refused.ok);
  assert.match(refused.message, /cannot display nets/);
  assert.deepEqual(decodeSharePayloadWith(payload, inflate, validateNet), decodeSharePayload(payload, inflate));
  const map = parseMap(JSON.parse(read(join(fixturesDir, "maps/valid/two-sessions.grooph-map.json")))).map!;
  const shared = encodeSharePayload(buildShareEnvelope(map), deflateRawSync);
  assert.deepEqual(decodeSharePayloadWith(shared, inflate, undefined), decodeSharePayload(shared, inflate));
});

test("shape comparisons ignore case, whitespace, outer delimiters, and four dimension separators", () => {
  for (const text of ["B × n × d_model", "[B x N X d_model]", "(b, n, d_model)", "B*n*D_MODEL", " \tB × n, d_model\n"]) {
    assert.equal(normalizeShape(text), "b×n×d_model", text);
  }
  for (const text of ["64x56x56", "64X56 X 56", "64 x 56 x 56", "[64,56,56]"]) {
    assert.equal(normalizeShape(text), "64×56×56", text);
  }
});

test("an x inside a name or at either end is part of the shape", () => {
  for (const text of ["max", "x_t", "axis", "x", "x64", "64x", "nxd", "max2", "2x_t"]) {
    assert.equal(normalizeShape(text), text);
  }
  assert.equal(normalizeShape("max x x_t"), "max×x_t");
  assert.equal(normalizeShape("B × x × d"), normalizeShape("(B, x, d)"));
  assert.equal(normalizeShape("x × x_t × max"), "x×x_t×max");
  assert.notEqual(normalizeShape("max"), normalizeShape("ma×"));
  assert.notEqual(normalizeShape("x_t"), normalizeShape("×_t"));
});

test("a dimension name keeps its x, even when the name contains digits", () => {
  for (const name of ["max_len", "n_ctx", "x_t", "conv2x2", "x"]) {
    assert.deepEqual(shapeDimensions(name), [name]);
    assert.deepEqual(shapeDimensions(`B × ${name} × 64`), ["b", name, "64"]);
  }
  assert.deepEqual(shapeDimensions("(B, 512)"), shapeDimensions("B x 512"));
  assert.deepEqual(shapeDimensions("B x 64x56x56"), ["b", "64", "56", "56"]);
});

test("an x separator stands alone between spaces or between digits in a numeric token", () => {
  assert.deepEqual(shapeDimensions("B x x x d"), ["b", "x", "d"]);
  assert.deepEqual(shapeDimensions("64x x 56"), ["64x", "56"]);
  assert.deepEqual(shapeDimensions("B x x0"), ["b", "x0"]);
  assert.deepEqual(shapeDimensions("2x x B"), ["2x", "b"]);
  assert.deepEqual(shapeDimensions("B x0"), ["bx0"]);
  assert.deepEqual(shapeDimensions("64 x56x 56"), ["64x56x56"]);
});

test("only delimiters around the whole shape are removed, and a tuple can end in a comma", () => {
  assert.deepEqual(shapeDimensions("(H - 1) × (W - 1)"), ["(h-1)", "(w-1)"]);
  assert.deepEqual(shapeDimensions("[(H - 1), (W - 1)]"), ["(h-1)", "(w-1)"]);
  assert.deepEqual(shapeDimensions("[a] × [b]"), ["[a]", "[b]"]);
  assert.deepEqual(shapeDimensions("(64,)"), ["64"]);
  assert.deepEqual(shapeDimensions("(B, 64, )"), ["b", "64"]);
  const blocks = [block("a"), block("b"), block("sum", "add"), block("norm", "norm"), block("out")];
  const links = [link("a", "sum", "(H - 1) × (W - 1)"), link("b", "sum", "1 × (W - 1)"),
    link("sum", "norm", "B × x0"), link("norm", "out", "B x x0")];
  assert.deepEqual(validateNet({ ...empty, blocks, links }), []);
});

test("addition and multiplication align dimensions from the right and broadcast unit dimensions and scalars", () => {
  for (const [a, b, compatible] of [
    ["B × n × d_model", "n × d_model", true],
    ["B × h × n × n", "n × n", true],
    ["B × C × 1 × 1", "B × C × H × W", true],
    ["B × 64 × 56 × 56", "B × 128 × 28 × 28", false],
    ["(B, 512)", "B x 512", true],
    ["x_t", "B × C × H × W", true],
    ["512", "B × 64", true],
    ["B × C × H", "B × C", false],
    ["B × 1 × n", "1 × h × 1", true],
  ] as const) {
    for (const kind of ["add", "multiply"] as const) {
      const blocks = [block("a"), block("b"), block("out", kind)];
      const links = [link("a", "out", a), link("b", "out", b)];
      for (const order of [links, [...links].reverse()]) {
        const codes = validateNet({ ...empty, blocks, links: order }).map((i) => i.code);
        assert.deepEqual(codes, compatible ? [] : ["W_ADD_SHAPES_DIFFER"], `${a} and ${b}`);
      }
    }
  }
});

test("a broadcastable first input cannot hide a conflict between later inputs", () => {
  const blocks = [block("gate"), block("a"), block("b"), block("out", "multiply")];
  for (const first of ["B × 1", "x_t", undefined]) {
    const links = [link("gate", "out", first), link("a", "out", "B × 4"), link("b", "out", "B × 8")];
    assert.deepEqual(validateNet({ ...empty, blocks, links }).map((i) => [i.code, ...i.at]), [
      ["W_ADD_SHAPES_DIFFER", "out", "a-out", "b-out"],
    ]);
  }
  const links = [link("gate", "out", "2 × 1"), link("a", "out", "1 × 4"), link("b", "out", "3 × 8")];
  assert.deepEqual(validateNet({ ...empty, blocks, links })[0]!.at, ["out", "gate-out", "b-out"]);
});

test("the net, paths, blocks, and links share an id space, and references check the target kind", () => {
  const net: Net = {
    ...empty, paths: [{ id: "route", name: "Route" }],
    blocks: [{ ...block("a"), name: "Encoder", parent: "route", paths: ["route", "a"] }, block("b")],
    links: [{ ...link("route", "b"), paths: ["demo"] }, link("a", "demo")],
  };
  const issues = validateNet(net);
  assert.deepEqual(issues.map((i) => i.code), Array(5).fill("E_DANGLING_REF"));
  assert.deepEqual(issues.map((i) => i.at), [["a"], ["a"], ["route-b"], ["route-b"], ["a-demo"]]);
  assert.match(issues[0]!.message, /Encoder/);
  const duplicates = validateNet({
    ...empty, paths: [{ id: "demo", name: "Route" }], blocks: [{ ...block("demo"), paths: ["demo"] }],
    links: [{ id: "demo", from: "demo", to: "demo", back: true }],
  });
  assert.deepEqual(duplicates.map(({ code, at }) => [code, at]), [["E_DUPLICATE_ID", ["demo"]]]);
});

test("symbol names are case-sensitive and have their own namespace", () => {
  const symbols = [{ name: "demo" }, { name: "n" }, { name: "N" }];
  assert.deepEqual(validateNet({ ...empty, symbols }), []);
  const issues = validateNet({ ...empty, symbols: [...symbols, { name: "N", value: "2" }] });
  assert.deepEqual(issues.map((i) => [i.code, ...i.at]), [["E_DUPLICATE_SYMBOL", "demo"]]);
  assert.match(issues[0]!.message, /"N"/);
});

test("nesting reports each cycle once and leaves out a child that leads into it", () => {
  const blocks = ["child", "a", "self", "b"].map((id, i) => ({ ...block(id), parent: ["b", "b", "self", "a"][i] }));
  const issues = validateNet({ ...empty, blocks, links: [link("child", "a"), link("child", "self")] });
  assert.deepEqual(issues.map(({ code, at }) => [code, at]), [
    ["E_NEST_CYCLE", ["a", "b"]], ["E_NEST_CYCLE", ["self"]], ["E_LINK_TO_OWN_INSIDE", ["child-a", "child", "a"]],
  ]);
});

test("only strict ancestors are forbidden as endpoints, in either direction and at any depth", () => {
  const blocks = [
    block("group", "block"), { ...block("inner", "block"), parent: "group" },
    { ...block("leaf"), parent: "inner" }, { ...block("peer"), parent: "group" }, block("outside"),
  ];
  const links = [link("leaf", "peer"), link("peer", "outside"), link("group", "outside")];
  assert.deepEqual(validateNet({ ...empty, blocks, links }), []);
  for (const bad of [link("inner", "leaf"), link("leaf", "inner"), link("group", "leaf"), link("leaf", "group")]) {
    const issues = validateNet({ ...empty, blocks, links: [...links, bad] });
    assert.deepEqual(issues.map((i) => [i.code, ...i.at]), [["E_LINK_TO_OWN_INSIDE", bad.id, bad.from, bad.to]]);
  }
});

test("a back link needs a return path through links, which can include other back links", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d")];
  const links = [
    link("a", "b"), { ...link("b", "c"), back: true }, { ...link("c", "a"), back: true },
    { ...link("a", "d"), back: true }, { ...link("d", "d"), back: true },
  ];
  assert.deepEqual(validateNet({ ...empty, blocks, links }).map((i) => [i.code, ...i.at]), [
    ["W_BACK_NOT_CYCLE", "a-d", "a", "d"],
  ]);
});

test("overlapping loops count once per component in block order, even with a marked link in the same component", () => {
  const net = {
    ...empty,
    blocks: ["b", "d", "a", "c", "e"].map((id) => block(id)),
    links: [link("d", "d"), link("a", "b"), link("b", "a"), link("b", "c"), link("c", "b"), link("c", "e"), { ...link("e", "a"), back: true }],
  };
  const issues = validateNet(net);
  assert.deepEqual(issues.map(({ code, at }) => [code, at]), [["W_CYCLE_NOT_MARKED", ["b", "a", "c"]], ["W_CYCLE_NOT_MARKED", ["d"]]]);
  for (const i of [0, 2, 4]) net.links[i]!.back = true;
  assert.deepEqual(validateNet(net), []);
});

test("a full chain at the block cap is checked in document order", () => {
  const blocks = Array.from({ length: NET_LIMITS.blocks }, (_, i) => block(`b-${i}`));
  const links = blocks.map(({ id }, i) => link(id, blocks[(i + 1) % blocks.length]!.id));
  const issues = validateNet({ ...empty, blocks, links });
  assert.deepEqual(issues.map(({ code }) => code), ["W_CYCLE_NOT_MARKED", "W_DOC_TOO_LARGE"]);
  assert.deepEqual(issues[0]!.at, blocks.map(({ id }) => id));
});

test("all joins need two inputs, and only add and multiply compare the supplied shapes", () => {
  for (const kind of ["add", "multiply", "concat"] as const) {
    const join = { ...block("join", kind), name: "Mixer" };
    const net = { ...empty, blocks: [block("a"), join], links: [link("a", "join")] };
    assert.deepEqual(validateNet(net).map((i) => i.code), ["W_JOIN_ONE_INPUT"]);
    net.blocks.push(block("b"), block("c"));
    net.links.push(link("b", "join", "(B, 4)"), link("c", "join", "B x 4"));
    assert.deepEqual(validateNet(net), []);
    net.links[2]!.shape = "B × 8";
    const issues = validateNet(net);
    assert.deepEqual(issues.map((i) => i.code), kind === "concat" ? [] : ["W_ADD_SHAPES_DIFFER"]);
    if (kind !== "concat") {
      assert.deepEqual(issues[0]!.at, ["join", "b-join", "c-join"]);
      assert.match(issues[0]!.message, /Mixer/);
    }
    net.links[1]!.shape = undefined;
    assert.deepEqual(validateNet(net), []);
  }
});

test("only a parallel repeat supplies several inputs on one link", () => {
  for (const kind of ["add", "concat", "multiply"] as const) {
    for (const repeat of [2, "h", undefined]) {
      for (const parallel of [true, false]) {
        const blocks = [{ ...block("head"), repeat, parallel }, block("out", kind)];
        const net = { ...empty, symbols: [{ name: "h" }], blocks, links: [link("head", "out")] };
        assert.deepEqual(validateNet(net).map((i) => i.code), parallel && repeat !== undefined ? [] : ["W_JOIN_ONE_INPUT"]);
      }
    }
  }
});

test("a single data input fixes the shape of each data and skip output", () => {
  for (const kind of ["norm", "activation", "dropout", "softmax"] as const) {
    const net = { ...empty, blocks: [block("a"), block("b", kind), block("c")], links: [link("a", "b", "[B, 4]"), link("b", "c", "b x 4")] };
    assert.deepEqual(validateNet(net), []);
    net.links[1]!.shape = "b × 8";
    assert.deepEqual(validateNet(net).map((i) => i.code), ["W_KEEPS_SHAPE_CHANGED"]);
    const blocks = [...net.blocks, block("d")];
    assert.deepEqual(validateNet({ ...net, blocks, links: [...net.links, link("d", "b")] }), []);
    const links: Link[] = [
      ...net.links, { id: "context", from: "a", to: "b", shape: "other", role: "condition" },
      { ...link("b", "d", "B × 1"), role: "skip" },
      { id: "same", from: "b", to: "c", role: "data", shape: "B × 4" },
      { id: "missing", from: "b", to: "c" },
      { id: "other", from: "b", to: "c", role: "gradient", shape: "B × 9" },
    ];
    assert.deepEqual(validateNet({ ...net, blocks, links }).map((i) => [i.code, ...i.at]), [
      ["W_KEEPS_SHAPE_CHANGED", "b", "a-b", "b-c"], ["W_KEEPS_SHAPE_CHANGED", "b", "a-b", "b-d"],
    ]);
    net.links[0]!.role = "skip";
    assert.deepEqual(validateNet(net), []);
    net.links[0]!.role = "data";
    delete net.links[0]!.shape;
    assert.deepEqual(validateNet(net), []);
  }
});

test("only shape-changing activation functions are exempt, in any letter case", () => {
  const links = [{ ...link("a", "b", "B × 8"), role: "data" as const }, link("b", "c", "B × 4")];
  for (const fn of ["GLU", "SwiGLU", " SwiGLU ", "GeGLu", "maxout", "GELU"]) {
    for (const kind of ["activation", "norm"] as const) {
      const blocks = [block("a"), { ...block("b", kind), params: { fn } }, block("c")];
      const exempt = kind === "activation" && fn !== "GELU";
      assert.deepEqual(validateNet({ ...empty, blocks, links }).map((i) => i.code), exempt ? [] : ["W_KEEPS_SHAPE_CHANGED"]);
    }
  }
});

test("a link can be the only explicit use of a path, and omitted paths cover every route", () => {
  const paths = [{ id: "train", name: "Training" }, { id: "infer", name: "Inference" }];
  const blocks = [block("a"), block("b")];
  const links = [{ ...link("a", "b"), paths: ["train"] }];
  const net = { ...empty, paths, blocks, links };
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_PATH_EMPTY", "infer"]]);
  blocks[0]!.paths = ["train"];
  blocks[1]!.paths = ["infer"];
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_PATH_MISMATCH", "a-b", "b", "train"]]);
  assert.deepEqual(validateNet({ ...net, links: [link("a", "b")] }).map((i) => [i.code, ...i.at]), [
    ["W_PATH_MISMATCH", "a-b", "a", "infer"], ["W_PATH_MISMATCH", "a-b", "b", "train"],
  ]);
  links[0]!.paths = [];
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_PATH_MISMATCH", "a-b", "a", "b"]]);
  blocks[1]!.paths = ["train", "infer"];
  assert.deepEqual(validateNet(net), []);
  blocks.push({ ...block("group", "block"), paths: [] });
  blocks[0]!.parent = "group";
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_PATH_MISMATCH", "a", "group", "train"]]);
  blocks[2]!.paths = ["infer", "train"];
  assert.deepEqual(validateNet(net), []);
});

test("only listed parameters have value checks, and values must match exactly", () => {
  const expected: typeof PARAM_VALUES = {
    norm: { type: ["layer", "batch", "group", "rms"] },
    pool: { op: ["max", "avg", "global-avg"] },
    "positional-encoding": { type: ["sinusoidal", "learned", "rotary", "alibi"] },
    recurrent: { type: ["rnn", "lstm", "gru", "ssm"] },
    upsample: { mode: ["nearest", "bilinear"] },
  };
  assert.deepEqual(PARAM_VALUES, expected);
  for (const kind of BLOCK_KINDS) {
    const b = block("b", kind);
    const net = { ...empty, blocks: [block("a"), b, block("c")], links: [link("a", "b"), link("c", "b")] };
    b.params = { width: true, arbitrary: "free" };
    assert.deepEqual(validateNet(net), []);
    for (const [key, choices] of Object.entries(expected[kind] ?? {})) {
      for (const value of [...choices, choices[0]!.toUpperCase(), true, 1]) {
        b.params[key] = value;
        const valid = typeof value === "string" && choices.includes(value);
        assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), valid ? [] : [["W_UNKNOWN_PARAM_VALUE", "b"]]);
      }
    }
  }
});

test("a place collision requires both pins and the same parent, including at the top level", () => {
  const place = { rank: 0, lane: 0 };
  const blocks: Block[] = [
    { ...block("a"), place }, { ...block("b"), place }, { ...block("c"), place: { rank: 0 } },
    { ...block("d"), place: { rank: 0 } }, { ...block("e"), place, parent: "a" }, { ...block("f"), place, parent: "b" },
  ];
  const links = [link("a", "b"), link("c", "d"), link("e", "f")];
  const collisions = () => validateNet({ ...empty, blocks, links }).map((i) => [i.code, ...i.at]);
  assert.deepEqual(collisions(), [["W_PLACE_COLLISION", "a", "b"]]);
  blocks[1]!.place = { rank: 0, lane: 1 };
  blocks[5]!.parent = "a";
  assert.deepEqual(collisions(), [["W_PLACE_COLLISION", "e", "f"]]);
});

test("issues follow rule order, then document order, and repeats match symbol names exactly", () => {
  const net = {
    ...empty, extra: 1, paths: [{ id: "train", name: "Training" }], symbols: [{ name: "N" }],
    blocks: [{ ...block("first", "concat"), repeat: "n" }, { ...block("last", "add"), repeat: "N" }],
  };
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [
    ["W_JOIN_ONE_INPUT", "first"], ["W_JOIN_ONE_INPUT", "last"],
    ["W_ISOLATED_BLOCK", "first"], ["W_ISOLATED_BLOCK", "last"],
    ["W_REPEAT_UNDEFINED", "first"], ["W_PATH_EMPTY", "train"], ["W_UNKNOWN_KEY"],
  ]);
});

test("cycles across container boundaries use the siblings ranked together, in either direction", () => {
  for (const [exit, entry] of [["logits", "model"], ["model", "logits"]] as const) {
    const blocks = [
      block("model", "model"), { ...block("logits"), parent: "model" }, block("loss", "loss"), block("opt", "optimizer"),
    ];
    for (const back of [true, false]) {
      const links: Link[] = [
        link(exit, "loss"), { ...link("loss", "opt"), role: "gradient" }, { ...link("opt", entry), role: "update", back },
      ];
      for (const parent of [undefined, "pipeline"]) {
        const net = { ...empty, blocks: parent ? [block(parent), ...blocks.map((b) => ({ ...b, parent: b.parent ?? parent }))] : blocks, links };
        assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), back ? [] : [["W_CYCLE_NOT_MARKED", "model", "loss", "opt"]]);
        const { boxes, frames } = layoutNet(net);
        const ranks = new Map([...boxes, ...frames].map((b) => [b.id, b.rank]));
        assert.deepEqual(["model", "loss", "opt"].map((id) => ranks.get(id)), [0, 1, 2]);
      }
    }
  }
});

test("a parallel repeat supplies copies only to a join outside it, and an empty join still warns", () => {
  const blocks = [
    block("mha", "attention"), { ...block("head", "block"), parent: "mha", parallel: true, repeat: "h" },
    { ...block("sdpa", "attention"), parent: "head" }, { ...block("concat", "concat"), parent: "mha" },
  ];
  const net = { ...empty, symbols: [{ name: "h" }], blocks, links: [link("sdpa", "concat")] };
  assert.deepEqual(validateNet(net), []);
  blocks[3]!.parent = "head";
  assert.deepEqual(validateNet(net).map((i) => i.code), ["W_JOIN_ONE_INPUT"]);
  assert.deepEqual(validateNet({ ...net, links: [] }).filter((i) => i.code === "W_JOIN_ONE_INPUT").map((i) => i.at), [["concat"]]);
});

const routes = [{ id: "train", name: "Training" }, { id: "infer", name: "Inference" }];

test("joins count and compare inputs per path, reporting each shortfall or conflict once", () => {
  const blocks = [block("a"), block("b"), block("c"), block("d"), block("sum", "add")];
  const links = ["a", "b", "c", "d"].map((id, i) => ({
    ...link(id, "sum", i < 2 ? "B × n" : "B × t"), paths: [i < 2 ? "train" : "infer"],
  }));
  const net = { ...empty, paths: routes, blocks, links };
  const warnings = () => validateNet(net).map((i) => [i.code, ...i.at]);
  assert.deepEqual(warnings(), []);
  links[1]!.shape = "B × k";
  links[3]!.shape = "B × s";
  assert.deepEqual(warnings(), [
    ["W_ADD_SHAPES_DIFFER", "sum", "a-sum", "b-sum"], ["W_ADD_SHAPES_DIFFER", "sum", "c-sum", "d-sum"],
  ]);
  links.forEach((l) => l.paths = ["train", "infer"]);
  assert.deepEqual(warnings(), [["W_ADD_SHAPES_DIFFER", "sum", "a-sum", "b-sum"]]);
  links.splice(1, 2);
  blocks.splice(1, 2);
  links[0]!.paths = ["train"];
  links[1]!.paths = ["infer"];
  assert.deepEqual(warnings(), [["W_JOIN_ONE_INPUT", "sum"]]);
  links[1]!.shape = "B × n";
  links[1]!.paths = ["train"];
  blocks[0]!.paths = ["train", "infer"];
  assert.deepEqual(warnings(), [["W_JOIN_ONE_INPUT", "sum"]]);
  blocks[2]!.paths = ["train"];
  assert.deepEqual(warnings(), []);
});

test("gradients and updates neither supply a join input nor constrain its shape", () => {
  for (const role of ["gradient", "update"] as const) {
    const blocks = [block("a"), block("b"), block("join", "multiply")];
    const links = [link("a", "join", "B × 4"), { ...link("b", "join", "B × 8"), role }];
    assert.deepEqual(validateNet({ ...empty, blocks, links }).map((i) => [i.code, ...i.at]), [["W_JOIN_ONE_INPUT", "join"]]);
  }
});

test("shape-preserving blocks pair inputs and outputs on the same path only", () => {
  const blocks = [block("a"), block("b"), block("n", "norm"), block("out")];
  const links: Link[] = [
    { ...link("a", "n", "B × t"), paths: ["train"] }, { ...link("b", "n", "B × n"), paths: ["infer"] },
    { ...link("n", "out", "B × t"), paths: ["train"] },
    { ...link("n", "out", "B × n"), id: "skip", paths: ["infer"], role: "skip" },
  ];
  const net = { ...empty, paths: routes, blocks, links };
  assert.deepEqual(validateNet(net), []);
  links[3]!.shape = "B × k";
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_KEEPS_SHAPE_CHANGED", "n", "b-n", "skip"]]);
  links.splice(0, 1);
  blocks.splice(0, 1);
  links[0]!.paths = links[2]!.paths = ["train", "infer"];
  links[1]!.shape = "B × n";
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_KEEPS_SHAPE_CHANGED", "n", "b-n", "skip"]]);
});

test("an unrestricted child needs every parent path, and a self-link reports a missing path once", () => {
  const blocks = [{ ...block("group"), paths: ["train"] }, { ...block("a"), parent: "group" }];
  const links = [{ ...link("a", "a"), paths: ["train", "infer"], back: true }];
  const net = { ...empty, paths: routes, blocks, links };
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_PATH_MISMATCH", "a", "group", "infer"]]);
  blocks[1]!.paths = ["train"];
  assert.deepEqual(validateNet(net).map((i) => [i.code, ...i.at]), [["W_PATH_MISMATCH", "a-a", "a", "infer"]]);
});

test("reject unsupported share versions before requesting net checks", async () => {
  for (const v of [undefined, 0, 99, "1"]) {
    const payload = toBase64Url(deflateRawSync(new TextEncoder().encode(JSON.stringify({ v, kind: "net", doc: empty }))));
    const result = await decodeWithLoader(payload, (bytes) => inflateRawSync(bytes), async () => assert.fail("reader requested"));
    assert.ok(!result.ok);
    assert.match(result.message, v === 99 ? /newer grooph/ : /not to a grooph share/);
  }
});
