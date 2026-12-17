/** A net describes a machine-learning architecture or pipeline (docs/nets.md §1). */
import type { Id } from "../types.js";

/** The keys follow the block kinds table in the document guide. Custom kinds belong to the plain family. */
export const BLOCK_FAMILY = {
  input: "ends",
  output: "ends",
  embedding: "embedding",
  "positional-encoding": "embedding",
  attention: "attention",
  "feed-forward": "dense",
  linear: "dense",
  norm: "normalization",
  activation: "activation",
  softmax: "activation",
  dropout: "activation",
  conv: "convolution",
  pool: "convolution",
  upsample: "convolution",
  add: "join",
  concat: "join",
  multiply: "join",
  reshape: "shape",
  op: "math",
  sample: "sampling",
  scheduler: "sampling",
  dataset: "pipeline",
  preprocess: "pipeline",
  model: "pipeline",
  loss: "pipeline",
  optimizer: "pipeline",
  metric: "pipeline",
  store: "pipeline",
  retriever: "pipeline",
  prompt: "pipeline",
  block: "plain",
} as const;

export type BlockKind = keyof typeof BLOCK_FAMILY;
export type Family = (typeof BLOCK_FAMILY)[BlockKind];
export const BLOCK_KINDS = Object.keys(BLOCK_FAMILY) as readonly BlockKind[];

/** A block without a name uses its kind in sentence case. */
export const BLOCK_LABEL = Object.fromEntries(
  BLOCK_KINDS.map((kind) => [kind, kind[0]!.toUpperCase() + kind.slice(1).replaceAll("-", " ")]),
) as Record<BlockKind, string>;

export type Net = {
  groophNet: 0;
  id: Id;
  name: string;
  version: number;
  description?: string;
  sources?: Source[];
  flow?: "down" | "up" | "right";
  symbols?: NetSymbol[];
  paths?: NetPath[];
  blocks: Block[];
  links: Link[];
};

export type Source = { title: string; authors?: string; year?: number; url?: string; figure?: string };
export type NetSymbol = { name: string; value?: string; meaning?: string };
export type NetPath = { id: Id; name: string; description?: string };

export type Block = {
  id: Id;
  kind: BlockKind | { custom: string };
  name?: string;
  parent?: Id;
  repeat?: number | string;
  collapsed?: boolean;
  params?: Record<string, string | number | boolean>;
  paths?: Id[];
  note?: string;
  place?: { rank?: number; lane?: number };
};

export type Link = {
  id: Id;
  from: Id;
  to: Id;
  shape?: string;
  label?: string;
  role?: "data" | "skip" | "condition" | "gradient" | "update";
  back?: boolean;
  paths?: Id[];
  note?: string;
};
