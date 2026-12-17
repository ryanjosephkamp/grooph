/** One declaration sets the runtime checks, JSON Schema, and canonical key order (docs/nets.md §1). */
import { NET_LIMITS } from "../limits.js";
import { ONE_LINE_PATTERN, anyOf, arr, bool, either, enumOf, id, lit, num, obj, opt, rec, str, toJsonSchema, type TypeOf } from "../schema/dsl.js";
import { BLOCK_KINDS, type Net } from "./types.js";

const nonblank = str({ minLength: 1, pattern: /\S/, patternName: "nonblank string" });
const singleLine = new RegExp("^(?=.*\\S)" + ONE_LINE_PATTERN.source.slice(1));
const flow = opt(enumOf("down", "up", "right", "left"));
const paths = opt(arr(id(), { maxItems: NET_LIMITS.pathEntries }));
const integer = num({ integer: true });

const sourceFields = { title: nonblank, authors: opt(str()), year: opt(integer), url: opt(str()), figure: opt(str()) };
const symbolFields = { name: nonblank, value: opt(str()), meaning: opt(str()) };
const pathFields = { id: id(), name: nonblank, description: opt(str()) };
const customFields = { custom: str({ minLength: 1, pattern: singleLine, patternName: "one line of text" }) };
const placeFields = { rank: opt(integer), lane: opt(integer) };

export const blockFields = {
  id: id(),
  kind: either((value) => typeof value === "string", enumOf(...BLOCK_KINDS), obj(customFields)),
  name: opt(str()),
  parent: opt(id()),
  repeat: opt(anyOf([num({ integer: true, minimum: 2 }), nonblank], { describe: "a whole number of at least 2 or a symbol name" })),
  parallel: opt(bool()),
  collapsed: opt(bool()),
  flow,
  params: opt(rec(anyOf([str(), num(), bool()]), { keyPattern: /\S/, keyName: "parameter name" })),
  formula: opt(str()),
  weights: opt(nonblank),
  frozen: opt(bool()),
  paths,
  note: opt(str()),
  place: opt(obj(placeFields)),
};

export const linkFields = {
  id: id(),
  from: id(),
  to: id(),
  shape: opt(nonblank),
  label: opt(str()),
  role: opt(enumOf("data", "skip", "condition", "gradient", "update")),
  back: opt(bool()),
  broadcast: opt(bool()),
  stopGradient: opt(bool()),
  paths,
  note: opt(str()),
};

export const blockSchema = obj(blockFields, { name: "Block" });
export const linkSchema = obj(linkFields, { name: "Link" });
export const symbolSchema = obj(symbolFields, { name: "NetSymbol" });
export const pathSchema = obj(pathFields, { name: "NetPath" });

export const netFields = {
  groophNet: lit(0),
  id: id(),
  name: nonblank,
  version: num({ integer: true, minimum: 0 }),
  description: opt(str()),
  sources: opt(arr(obj(sourceFields, { name: "Source" }), { maxItems: NET_LIMITS.sources })),
  flow,
  symbols: opt(arr(symbolSchema, { maxItems: NET_LIMITS.symbols })),
  paths: opt(arr(pathSchema, { maxItems: NET_LIMITS.paths })),
  blocks: arr(blockSchema, { maxItems: NET_LIMITS.blocks }),
  links: arr(linkSchema, { maxItems: NET_LIMITS.links }),
};

export const netSchema = obj(netFields, { describe: "net" });

/** The writer needs each object's field order before JavaScript moves integer keys to the front. */
export const netOrder = {
  keys: Object.keys(netFields),
  children: {
    sources: { keys: Object.keys(sourceFields) },
    symbols: { keys: Object.keys(symbolFields) },
    paths: { keys: Object.keys(pathFields) },
    blocks: {
      keys: Object.keys(blockFields),
      children: { kind: { keys: Object.keys(customFields) }, place: { keys: Object.keys(placeFields) } },
    },
    links: { keys: Object.keys(linkFields) },
  },
};

export const NET_SCHEMA_ID = "https://grooph.dev/schema/grooph-net-0.schema.json";

/** The published schema for *.grooph-net.json. */
export function netJsonSchema(): string {
  return toJsonSchema(netSchema, {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: NET_SCHEMA_ID,
    title: "grooph net v0",
    description: "A machine-learning architecture or pipeline, with blocks and the links between them. See docs/nets.md §1. Generated from packages/core/src/net/schema.ts.",
  });
}

type Assert<T extends true> = T;
type Schemad = TypeOf<typeof netSchema>;
export type _NetSchemaMatchesTypes = [Assert<Schemad extends Net ? true : false>, Assert<Net extends Schemad ? true : false>];
