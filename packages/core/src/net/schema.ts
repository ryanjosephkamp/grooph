/** One declaration sets the runtime checks, JSON Schema, and canonical key order (docs/nets.md §1). */
import { ONE_LINE_PATTERN, anyOf, arr, bool, either, enumOf, id, lit, num, obj, opt, rec, str, toJsonSchema, type TypeOf } from "../schema/dsl.js";
import { BLOCK_KINDS, type Net } from "./types.js";

const source = obj(
  { title: str(), authors: opt(str()), year: opt(num()), url: opt(str()), figure: opt(str()) },
  { name: "Source" },
);

const symbol = obj({ name: str(), value: opt(str()), meaning: opt(str()) }, { name: "NetSymbol" });
const path = obj({ id: id(), name: str(), description: opt(str()) }, { name: "NetPath" });
const flow = opt(enumOf("down", "up", "right", "left"));

const block = obj(
  {
    id: id(),
    kind: either(
      (value) => typeof value === "string",
      enumOf(...BLOCK_KINDS),
      obj({ custom: str({ pattern: ONE_LINE_PATTERN, patternName: "one line of text" }) }),
    ),
    name: opt(str()),
    parent: opt(id()),
    repeat: opt(anyOf([num({ integer: true, minimum: 2 }), str()], { describe: "a whole number of at least 2 or a symbol name" })),
    parallel: opt(bool()),
    collapsed: opt(bool()),
    flow,
    params: opt(rec(anyOf([str(), num(), bool()]))),
    formula: opt(str()),
    weights: opt(str()),
    frozen: opt(bool()),
    paths: opt(arr(id())),
    note: opt(str()),
    place: opt(obj({ rank: opt(num()), lane: opt(num()) })),
  },
  { name: "Block" },
);

const link = obj(
  {
    id: id(),
    from: id(),
    to: id(),
    shape: opt(str()),
    label: opt(str()),
    role: opt(enumOf("data", "skip", "condition", "gradient", "update")),
    back: opt(bool()),
    broadcast: opt(bool()),
    stopGradient: opt(bool()),
    paths: opt(arr(id())),
    note: opt(str()),
  },
  { name: "Link" },
);

export const netSchema = obj(
  {
    groophNet: lit(0),
    id: id(),
    name: str(),
    version: num({ integer: true, minimum: 0 }),
    description: opt(str()),
    sources: opt(arr(source)),
    flow,
    symbols: opt(arr(symbol)),
    paths: opt(arr(path)),
    blocks: arr(block),
    links: arr(link),
  },
  { describe: "net" },
);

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
