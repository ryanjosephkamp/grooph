/** A net describes a machine-learning architecture or pipeline (docs/nets.md §1). */
import type { Id } from "../types.js";

/** The keys follow the block kinds table in the document guide. Custom kinds belong to the plain family. */
export const BLOCK_FAMILY = {
  embedding: "embedding",
  "positional-encoding": "embedding",
  attention: "attention",
  route: "attention",
  "feed-forward": "layers",
  linear: "layers",
  conv: "layers",
  recurrent: "layers",
  norm: "normalization",
  dropout: "normalization",
  activation: "activation",
  softmax: "activation",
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
  input: "ends",
  output: "ends",
  state: "ends",
  add: "join",
  concat: "join",
  multiply: "join",
  reshape: "shape",
  split: "shape",
  crop: "shape",
  pool: "shape",
  upsample: "shape",
  op: "math",
  block: "plain",
} as const;

export type BlockKind = keyof typeof BLOCK_FAMILY;
export type Family = (typeof BLOCK_FAMILY)[BlockKind];
export const BLOCK_KINDS = Object.keys(BLOCK_FAMILY) as readonly BlockKind[];

export const FAMILY_LABEL = {
  embedding: "Embedding",
  attention: "Attention and routing",
  layers: "Layers",
  normalization: "Normalization and regularization",
  activation: "Activation",
  sampling: "Sampling",
  pipeline: "Pipeline",
  ends: "Ends",
  join: "Join",
  shape: "Shape",
  math: "Math",
  plain: "Plain",
} as const satisfies Record<Family, string>;

/** Families without a hue use neutral ink. */
export const FAMILY_HUE: Readonly<Partial<Record<Family, string>>> = {
  embedding: "pink",
  attention: "orange",
  layers: "blue",
  normalization: "amber",
  activation: "green",
  sampling: "violet",
  pipeline: "teal",
};

type ParamChoices = Readonly<Record<string, readonly string[]>>;

/** The editor offers these choices. Other values stay in the net with a warning. */
export const PARAM_VALUES: Readonly<Partial<Record<BlockKind, ParamChoices>>> = {
  "positional-encoding": { type: ["sinusoidal", "learned", "rotary", "alibi"] },
  recurrent: { type: ["rnn", "lstm", "gru", "ssm"] },
  norm: { type: ["layer", "batch", "group", "rms"] },
  pool: { op: ["max", "avg", "global-avg"] },
  upsample: { mode: ["nearest", "bilinear"] },
};

const weighted: ReadonlySet<BlockKind> = new Set([
  "embedding", "attention", "route", "feed-forward", "linear", "conv", "recurrent", "norm",
]);

/** Freezing a block leaves its trained weights in place. */
export function hasWeights(block: Block): boolean {
  if (block.kind === "positional-encoding") return block.params?.type === "learned";
  return typeof block.kind === "string" && weighted.has(block.kind);
}

/** A block without a name uses its kind in sentence case. */
export const BLOCK_LABEL = Object.fromEntries(
  BLOCK_KINDS.map((kind) => [kind, kind[0]!.toUpperCase() + kind.slice(1).replaceAll("-", " ")]),
) as Record<BlockKind, string>;

export type NetFlow = "down" | "up" | "right" | "left";

export type Net = {
  groophNet: 0;
  id: Id;
  name: string;
  version: number;
  description?: string;
  sources?: Source[];
  flow?: NetFlow;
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
  parallel?: boolean;
  collapsed?: boolean;
  flow?: NetFlow;
  params?: Record<string, string | number | boolean>;
  formula?: string;
  weights?: string;
  frozen?: boolean;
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
  broadcast?: boolean;
  stopGradient?: boolean;
  paths?: Id[];
  note?: string;
};
