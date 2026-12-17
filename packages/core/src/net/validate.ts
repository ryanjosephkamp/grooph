/** Net checks run in the order of the table in docs/nets.md §3. */
import type { Severity } from "../issues.js";
import { overLimit } from "../limits.js";
import { nearestIds } from "../parse.js";
import type { SchemaIssue, UnknownKey } from "../schema/dsl.js";
import { closest } from "../suggest.js";
import type { Id } from "../types.js";
import { DOC_SIZE_LIMIT } from "../validate.js";
import { canonicalizeNet } from "./canonical.js";
import { netSchema } from "./schema.js";
import type { Block, Link, Net } from "./types.js";

export const NET_CODES = [
  "E_SCHEMA",
  "E_DUPLICATE_ID",
  "E_DANGLING_REF",
  "E_NEST_CYCLE",
  "W_CYCLE_NOT_MARKED",
  "W_JOIN_ONE_INPUT",
  "W_ADD_SHAPES_DIFFER",
  "W_KEEPS_SHAPE_CHANGED",
  "W_ISOLATED_BLOCK",
  "W_REPEAT_UNDEFINED",
  "W_PATH_EMPTY",
  "W_UNKNOWN_KEY",
  "W_DOC_TOO_LARGE",
] as const;

export type NetIssueCode = (typeof NET_CODES)[number];
export type NetIssue = { code: NetIssueCode; severity: Severity; message: string; at: Id[] };
export type NetParseResult = { net?: Net; issues: NetIssue[] };

export const issue = (code: NetIssueCode, message: string, at: Id[] = []): NetIssue => ({
  code,
  severity: code.startsWith("E_") ? "error" : "warning",
  message,
  at,
});

export const isNetLike = (json: unknown): boolean =>
  typeof json === "object" && json !== null && !Array.isArray(json) && "groophNet" in json;

/** Check the array lengths before visiting any entries, then report schema failures by JSON pointer. */
export function parseNet(json: unknown): NetParseResult {
  const over = overLimit(json, "net");
  if (over) return { issues: [issue("E_SCHEMA", `${over.path}: ${over.message}`)] };
  const found: SchemaIssue[] = [];
  netSchema.check(json, "", found);
  if (found.length > 0) {
    return { issues: found.map(({ path, message }) => issue("E_SCHEMA", `${path || "/"}: ${message}`, nearestIds(json, path))) };
  }
  return { net: json as Net, issues: [] };
}

export function parseNetText(text: string): NetParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    return { issues: [issue("E_SCHEMA", `/: not valid JSON: ${(err as Error).message}`)] };
  }
  return parseNet(json);
}

/** Recognize x before removing spaces, so "B x n" has two dimensions and "max" and "x_t" keep their letters. */
export function normalizeShape(shape: string): string {
  let text = shape.trim().toLowerCase();
  if ((text.startsWith("(") && text.endsWith(")")) || (text.startsWith("[") && text.endsWith("]"))) {
    text = text.slice(1, -1).trim();
  }
  // Between two explicit separators, x can itself be a dimension.
  return text
    .split(/[×*,]/)
    .map((part) => part.trim().replace(/(?<=[\s\d])x(?=[\s\d])/g, "×").replace(/\s/g, ""))
    .join("×");
}

/**
 * Both nesting and data flow can have cycles. Walk the reversed edges in decreasing finish order
 * to find strongly connected components, then collect their members in block order.
 */
function cycles(blocks: Map<Id, Block>, edges: { from: Id; to: Id }[]): Id[][] {
  if (edges.length === 0) return [];
  const forward = new Map<Id, Id[]>();
  const reverse = new Map<Id, Id[]>();
  for (const id of blocks.keys()) {
    forward.set(id, []);
    reverse.set(id, []);
  }
  for (const { from, to } of edges) {
    if (!blocks.has(from) || !blocks.has(to)) continue;
    forward.get(from)!.push(to);
    reverse.get(to)!.push(from);
  }

  const seen = new Set<Id>();
  const order: Id[] = [];
  function visit(id: Id): void {
    if (seen.has(id)) return;
    seen.add(id);
    for (const next of forward.get(id)!) visit(next);
    order.push(id);
  }
  for (const id of blocks.keys()) visit(id);

  const component = new Map<Id, Id>();
  function assign(id: Id, root: Id): void {
    if (component.has(id)) return;
    component.set(id, root);
    for (const next of reverse.get(id)!) assign(next, root);
  }
  for (const id of order.reverse()) assign(id, id);

  const groups = new Map<Id, Id[]>();
  for (const id of blocks.keys()) {
    const root = component.get(id)!;
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(id);
  }
  return [...groups.values()].filter((ids) => ids.length > 1 || forward.get(ids[0]!)!.includes(ids[0]!));
}

const name = (block: Block): string => `"${block.name?.trim() || block.id}"`;
const list = (names: string[]) => new Intl.ListFormat("en-US").format(names);

/** Only a document that passes the schema gets the remaining checks. */
export function validateNet(net: Net): NetIssue[] {
  const parsed = parseNet(net);
  if (!parsed.net) return parsed.issues;

  const issues: NetIssue[] = [];
  const blocks = new Map<Id, Block>();
  const paths = new Set((net.paths ?? []).map((path) => path.id));
  const incoming = new Map<Id, Link[]>();
  const outgoing = new Map<Id, Link[]>();
  for (const block of net.blocks) {
    if (!blocks.has(block.id)) blocks.set(block.id, block);
    incoming.set(block.id, []);
    outgoing.set(block.id, []);
  }
  for (const link of net.links) {
    incoming.get(link.to)?.push(link);
    outgoing.get(link.from)?.push(link);
  }

  const owners = new Map<Id, string[]>();
  function record(id: Id, owner: string): void {
    if (!owners.has(id)) owners.set(id, []);
    owners.get(id)!.push(owner);
  }
  record(net.id, "the net");
  for (const path of net.paths ?? []) record(path.id, `path "${path.name}"`);
  for (const block of net.blocks) record(block.id, `block ${name(block)}`);
  for (const link of net.links) record(link.id, `link "${link.id}"`);
  for (const [id, where] of owners) {
    if (where.length > 1) issues.push(issue("E_DUPLICATE_ID", `The id "${id}" is used by ${list(where)}. Give each a different id.`, [id]));
  }

  const parents: { from: Id; to: Id }[] = [];
  const pathsOnBlocks = new Set<Id>();
  function checkPaths(item: Block | Link, label: string): void {
    for (const path of item.paths ?? []) {
      if (!paths.has(path)) {
        issues.push(issue("E_DANGLING_REF", `${label} lists an unknown path "${path}". Add the path or remove it from this list.`, [item.id]));
      }
    }
  }
  for (const block of net.blocks) {
    if (block.parent !== undefined) {
      parents.push({ from: block.id, to: block.parent });
      if (!blocks.has(block.parent)) {
        issues.push(issue("E_DANGLING_REF", `Block ${name(block)} has an unknown parent "${block.parent}". Name an existing block or remove the "parent" field.`, [block.id]));
      }
    }
    checkPaths(block, `Block ${name(block)}`);
    for (const path of block.paths ?? []) pathsOnBlocks.add(path);
  }
  for (const link of net.links) {
    for (const end of ["from", "to"] as const) {
      if (!blocks.has(link[end])) {
        issues.push(issue("E_DANGLING_REF", `Link "${link.id}" names an unknown block "${link[end]}". Use an existing block id in "${end}".`, [link.id]));
      }
    }
    checkPaths(link, `Link "${link.id}"`);
  }

  const names = (ids: Id[]) => list(ids.map((id) => name(blocks.get(id)!)));
  for (const ids of cycles(blocks, parents)) {
    issues.push(issue("E_NEST_CYCLE", `The parent chain through ${names(ids)} forms a cycle. Remove or change one parent.`, ids));
  }
  for (const ids of cycles(blocks, net.links.filter((link) => !link.back))) {
    issues.push(issue("W_CYCLE_NOT_MARKED", `The links through ${names(ids)} form a cycle. Set "back" to true on the return link.`, ids));
  }

  for (const block of net.blocks) {
    if (block.kind !== "add" && block.kind !== "concat" && block.kind !== "multiply") continue;
    if (incoming.get(block.id)!.length < 2) {
      issues.push(issue("W_JOIN_ONE_INPUT", `Block ${name(block)} needs at least two inputs. Connect another input or change its kind.`, [block.id]));
    }
  }
  for (const block of net.blocks) {
    if (block.kind !== "add" && block.kind !== "multiply") continue;
    const shaped = incoming.get(block.id)!.filter((link) => link.shape !== undefined);
    if (shaped.length < 2) continue;
    const first = shaped[0]!;
    const shape = normalizeShape(first.shape!);
    const other = shaped.find((link) => link !== first && normalizeShape(link.shape!) !== shape);
    if (other) {
      issues.push(issue("W_ADD_SHAPES_DIFFER",
        `Block ${name(block)} receives "${first.shape}" and "${other.shape}". Make the input shapes match.`,
        [block.id, first.id, other.id],
      ));
    }
  }
  for (const block of net.blocks) {
    if (block.kind !== "norm" && block.kind !== "activation" && block.kind !== "dropout" && block.kind !== "softmax") continue;
    const inputs = incoming.get(block.id)!;
    const outputs = outgoing.get(block.id)!;
    if (inputs.length !== 1 || outputs.length !== 1) continue;
    const input = inputs[0]!;
    const output = outputs[0]!;
    if (input.shape !== undefined && output.shape !== undefined && normalizeShape(input.shape) !== normalizeShape(output.shape)) {
      issues.push(issue("W_KEEPS_SHAPE_CHANGED",
        `Block ${name(block)} keeps its input shape. Check the input "${input.shape}" and output "${output.shape}".`,
        [block.id, input.id, output.id],
      ));
    }
  }

  const containers = new Set(parents.map(({ to }) => to));
  for (const block of net.blocks) {
    if (!containers.has(block.id) && !incoming.get(block.id)!.length && !outgoing.get(block.id)!.length) {
      issues.push(issue("W_ISOLATED_BLOCK", `Block ${name(block)} has no links. Connect it or remove it.`, [block.id]));
    }
  }
  const symbols = new Set(net.symbols?.map((symbol) => symbol.name));
  for (const block of net.blocks) {
    if (typeof block.repeat === "string" && !symbols.has(block.repeat)) {
      issues.push(issue("W_REPEAT_UNDEFINED", `Block ${name(block)} repeats an unknown number of times. Define "${block.repeat}" in symbols or give a count.`, [block.id]));
    }
  }
  for (const path of net.paths ?? []) {
    if (!pathsOnBlocks.has(path.id)) {
      issues.push(issue("W_PATH_EMPTY", `No block lists the path "${path.name}". Add "${path.id}" to a block's paths or remove the path.`, [path.id]));
    }
  }

  const unknown: UnknownKey[] = [];
  netSchema.unknownKeys(net, "", unknown);
  for (const { path, key, known } of unknown) {
    const hit = closest(key, known);
    const advice = hit ? `Did you mean "${hit}"?` : "Check the spelling or remove the key.";
    issues.push(issue("W_UNKNOWN_KEY", `${path}: unknown key "${key}". ${advice}`, nearestIds(net, path)));
  }
  const size = canonicalizeNet(net).length;
  if (size > DOC_SIZE_LIMIT) {
    issues.push(issue("W_DOC_TOO_LARGE",
      `The net has ${size.toLocaleString("en")} characters in canonical form, over the limit of ${DOC_SIZE_LIMIT.toLocaleString("en")}. Use "repeat" for a stack or split the net.`,
      [net.id],
    ));
  }
  return issues;
}
