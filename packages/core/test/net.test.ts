import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deflateRawSync, inflateRawSync } from "node:zlib";

import { Ajv2020 } from "ajv/dist/2020.js";

import {
  BLOCK_FAMILY, BLOCK_KINDS, BLOCK_LABEL, DOC_SIZE_LIMIT, NET_CODES, NET_LIMITS, NET_SCHEMA_ID, ShareError,
  buildShareEnvelope, canonicalizeNet, decodeSharePayload, decodeSharePayloadWith, encodeSharePayload, isMapLike, isNetLike, netJsonSchema,
  normalizeShape, overLimit, parseGraph, parseMap, parseNet, parseNetText, parseShareEnvelope, validateNet,
  type Block, type Link, type Net,
} from "../src/index.js";
import { fixturesDir, listDirs, read } from "./helpers.js";

const root = join(fixturesDir, "nets");
const invalid = join(root, "invalid");
const files = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".grooph-net.json")).sort();
const valid = files(join(root, "valid"));
const folders = listDirs(invalid);
const empty: Net = { groophNet: 0, id: "demo", name: "Demo", version: 1, blocks: [], links: [] };
const block = (id: string, kind: Block["kind"] = "linear"): Block => ({ id, kind });
const link = (from: string, to: string, shape?: string): Link => ({ id: `${from}-${to}`, from, to, shape });
const parseFixture = (name: string) => parseNetText(read(join(root, "valid", `${name}.grooph-net.json`))).net!;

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
  assert.equal(BLOCK_KINDS.length, 31);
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

test("the canonical order includes sorted params and preserves unknown keys at every depth", () => {
  const value = {
    z: { z: false, a: true }, links: [{ back: true, to: "b", from: "b", id: "loop" }],
    blocks: [{
      z: 1, place: { lane: 2, rank: 3 }, params: { stride: 1, masked: false, kernel: "3 × 3" },
      name: "Layer", kind: { future: true, custom: "Rotate" }, id: "b", a: 2,
    }],
    a: 1, flow: "up", version: 1, name: "Demo", id: "demo", groophNet: 0,
  };
  const net = parseNet(value).net!;
  const text = canonicalizeNet(net);
  assert.ok(text.endsWith("}\n") && !text.includes("\r"));
  const json = JSON.parse(text);
  assert.deepEqual(json, value);
  assert.deepEqual(Object.keys(json), ["groophNet", "id", "name", "version", "flow", "blocks", "links", "a", "z"]);
  assert.deepEqual(Object.keys(json.blocks[0]), ["id", "kind", "name", "params", "place", "a", "z"]);
  assert.deepEqual(Object.keys(json.blocks[0].kind), ["custom", "future"]);
  assert.deepEqual(Object.keys(json.blocks[0].params), ["kernel", "masked", "stride"]);
  assert.deepEqual(Object.keys(json.blocks[0].place), ["rank", "lane"]);
  assert.deepEqual(Object.keys(json.links[0]), ["id", "from", "to", "back"]);
  assert.deepEqual(Object.keys(json.z), ["a", "z"]);
  assert.equal(canonicalizeNet(parseNetText(text).net!), text);
  const issues = validateNet(net);
  assert.equal(issues.length, 5);
  assert.ok(issues.every((i) => i.code === "W_UNKNOWN_KEY"));
  assert.deepEqual(issues.find((i) => i.message.includes("/kind/future"))!.at, ["b"]);
});

test("net fields use the same constraints in the runtime check and the published schema", () => {
  const check = new Ajv2020({ strict: false }).compile(JSON.parse(netJsonSchema()));
  const layer = { id: "layer", kind: "attention", params: { masked: false, heads: 8 }, repeat: 2 };
  const value = { ...empty, blocks: [layer], sources: [{ title: "Attention", authors: "Authors", year: 2017, url: "paper.pdf", figure: "1" }] };
  assert.ok(check(value) && parseNet(value).net);
  for (const change of [
    { version: -1 }, { version: 1.1 }, { id: "Not an id" }, { flow: "left" },
    { sources: [{ year: 2017 }] }, { symbols: [{ name: "N", value: 4 }] }, { paths: [{ id: "train" }] },
    { blocks: [{ ...layer, repeat: 0 }] }, { blocks: [{ ...layer, repeat: 1.5 }] },
    { blocks: [{ ...layer, kind: { custom: "line\nbreak" } }] }, { blocks: [{ ...layer, params: { heads: null } }] },
    { links: [{ ...link("a", "b"), role: "shortcut" }] }, { links: [{ ...link("a", "b"), back: 1 }] },
  ]) {
    const doc = { ...value, ...change };
    assert.equal(check(doc), false, JSON.stringify(change));
    assert.equal(parseNet(doc).net, undefined, JSON.stringify(change));
  }
});

test("array caps are inclusive and checked before any entries or schema fields", () => {
  assert.deepEqual(NET_LIMITS, { blocks: 1_000, links: 4_000, paths: 50, symbols: 200 });
  for (const [key, limit] of Object.entries(NET_LIMITS)) {
    const item = { blocks: block("b"), links: link("a", "b"), paths: { id: "p", name: "Path" }, symbols: { name: "N" } };
    const net = { ...empty, [key]: Array(limit).fill(item[key as keyof typeof item]) };
    assert.ok(parseNet(net).net);
    const over = { ...empty, [key]: Array(limit + 1).fill(null) };
    assert.equal(overLimit(over, "net")?.path, `/${key}`);
    const { issues } = parseNet(over);
    assert.equal(issues.length, 1);
    assert.equal(issues[0]!.code, "E_SCHEMA");
    assert.ok(issues[0]!.message.startsWith(`/${key}:`));
    assert.throws(() => buildShareEnvelope(over), ShareError);
    const opened = parseShareEnvelope({ v: 1, kind: "net", doc: over });
    assert.ok(!opened.ok);
    assert.match(opened.message, /net too large/);
  }
});

test("the document size warning counts the canonical text including the last newline", () => {
  const net = { ...empty, description: "" };
  net.description = "a".repeat(DOC_SIZE_LIMIT - canonicalizeNet(net).length);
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
  for (const text of ["64x56x56", "64X56 X 56", "64 x56x 56", "[64,56,56]"]) {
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

test("nesting reports each cycle once and leaves out a child that leads into it", () => {
  const blocks = ["child", "a", "self", "b"].map((id, i) => ({ ...block(id), parent: ["b", "b", "self", "a"][i] }));
  const issues = validateNet({ ...empty, blocks, links: [link("child", "a")] });
  assert.deepEqual(issues.map(({ code, at }) => [code, at]), [["E_NEST_CYCLE", ["a", "b"]], ["E_NEST_CYCLE", ["self"]]]);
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

test("shape-preserving blocks compare only a single labeled input and a single labeled output", () => {
  for (const kind of ["norm", "activation", "dropout", "softmax"] as const) {
    const net = { ...empty, blocks: [block("a"), block("b", kind), block("c")], links: [link("a", "b", "[B, 4]"), link("b", "c", "b x 4")] };
    assert.deepEqual(validateNet(net), []);
    net.links[1]!.shape = "b × 8";
    assert.deepEqual(validateNet(net).map((i) => i.code), ["W_KEEPS_SHAPE_CHANGED"]);
    for (const extra of [link("d", "b"), link("b", "d")]) {
      assert.deepEqual(validateNet({ ...net, blocks: [...net.blocks, block("d")], links: [...net.links, extra] }), []);
    }
    delete net.links[0]!.shape;
    assert.deepEqual(validateNet(net), []);
  }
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
