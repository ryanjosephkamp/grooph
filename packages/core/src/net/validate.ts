/** Net checks run in the order of the table in docs/nets.md §3. */
import type { Severity } from "../issues.js";
import { nearestIds } from "../parse.js";
import type { SchemaIssue, UnknownKey } from "../schema/dsl.js";
import { closest } from "../suggest.js";
import type { Id } from "../types.js";
import { canonicalizeNet } from "./canonical.js";
import { overNetLimit } from "./limits.js";
import { siblingDepth } from "./nesting.js";
import { netSchema } from "./schema.js";
import { incompatibleInputs, normalizeShape } from "./shapes.js";
import { PARAM_VALUES, type Block, type Link, type Net } from "./types.js";

export const NET_DOC_SIZE_LIMIT = 48_000;

export const NET_CODES = [
  "E_SCHEMA",
  "E_DUPLICATE_ID",
  "E_DUPLICATE_SYMBOL",
  "E_DANGLING_REF",
  "E_NEST_CYCLE",
  "E_LINK_TO_OWN_INSIDE",
  "W_CYCLE_NOT_MARKED",
  "W_BACK_NOT_CYCLE",
  "W_JOIN_ONE_INPUT",
  "W_ADD_SHAPES_DIFFER",
  "W_KEEPS_SHAPE_CHANGED",
  "W_ISOLATED_BLOCK",
  "W_REPEAT_UNDEFINED",
  "W_PATH_EMPTY",
  "W_PATH_MISMATCH",
  "W_UNKNOWN_PARAM_VALUE",
  "W_PLACE_COLLISION",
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
  const over = overNetLimit(json);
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

/**
 * Both nesting and data flow can have cycles. Walk the reversed edges in decreasing finish order
 * to find strongly connected components, then collect their members in block order.
 */
function components(blocks: Map<Id, Block>, edges: { from: Id; to: Id }[]) {
  const component = new Map<Id, Id>();
  if (edges.length === 0) return { cycles: [], component };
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
  const cycles = [...groups.values()].filter((ids) => ids.length > 1 || forward.get(ids[0]!)!.includes(ids[0]!));
  return { cycles, component };
}

/** Retain the reachable parents for diagnostics even when a chain has no root. */
function ancestry(blocks: Map<Id, Block>, block: Block): Block[] {
  const chain: Block[] = [];
  const seen = new Set<Id>();
  let current: Block | undefined = block;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.parent === undefined ? undefined : blocks.get(current.parent);
  }
  return chain.reverse();
}

function keepsShape(block: Block): boolean {
  if (block.kind !== "activation") return block.kind === "norm" || block.kind === "dropout" || block.kind === "softmax";
  const fn = block.params?.fn;
  return typeof fn !== "string" || !/^(glu|swiglu|geglu|maxout)$/i.test(fn.trim());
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

  const symbols = new Set<string>();
  for (const symbol of net.symbols ?? []) {
    if (symbols.has(symbol.name)) {
      issues.push(issue("E_DUPLICATE_SYMBOL", `The symbol "${symbol.name}" is defined more than once. Give each symbol a different name.`, [net.id]));
    }
    symbols.add(symbol.name);
  }

  const parents: { from: Id; to: Id }[] = [];
  const namedPaths = new Set<Id>();
  const membership = new Map<Block | Link, Set<Id>>();
  const onPath = (item: Block | Link, path: Id | undefined) =>
    path === undefined || (membership.get(item)?.has(path) ?? true);
  function checkPaths(item: Block | Link, label: string): void {
    if (item.paths) membership.set(item, new Set(item.paths));
    for (const path of item.paths ?? []) {
      namedPaths.add(path);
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
  for (const ids of components(blocks, parents).cycles) {
    issues.push(issue("E_NEST_CYCLE", `The parent chain through ${names(ids)} forms a cycle. Remove or change one parent.`, ids));
  }
  const chains = new Map<Id, Block[]>();
  for (const [id, block] of blocks) chains.set(id, ancestry(blocks, block));
  const lifted: { from: Id; to: Id; link: Link }[] = [];
  const parallelInputs = new Set<Link>();
  for (const link of net.links) {
    const { id, from, to } = link;
    const a = chains.get(from), b = chains.get(to);
    if (!a || !b) continue;
    if (from === to) {
      lifted.push({ from, to, link });
      continue;
    }
    if (a.includes(b.at(-1)!) || b.includes(a.at(-1)!)) {
      issues.push(issue("E_LINK_TO_OWN_INSIDE",
        `Link "${id}" joins ${names([from, to])}, one inside the other. Connect the inner block to a block outside its container.`,
        [id, from, to],
      ));
      continue;
    }
    if (a[0]!.parent !== undefined || b[0]!.parent !== undefined) continue;
    const depth = siblingDepth(a, b);
    lifted.push({ from: a[depth]!.id, to: b[depth]!.id, link });
    // A join inside the same repeat still receives only one input from each copy.
    if (a.slice(depth).some((block) => block.parallel && block.repeat !== undefined)) parallelInputs.add(link);
  }

  const forward = lifted.filter(({ link }) => !link.back);
  for (const ids of components(blocks, forward).cycles) {
    issues.push(issue("W_CYCLE_NOT_MARKED", `The links through ${names(ids)} form a cycle. Set "back" to true on the return link.`, ids));
  }

  // A marked link closes a cycle exactly when its lifted ends can reach one another.
  if (forward.length !== lifted.length) {
    const { component } = components(blocks, lifted);
    for (const { from, to, link } of lifted) {
      if (!link.back || component.get(from) === component.get(to)) continue;
      issues.push(issue("W_BACK_NOT_CYCLE",
        `Link "${link.id}" is marked "back", but no links lead from "${to}" to "${from}". Check the endpoints or remove "back".`,
        [link.id, link.from, link.to],
      ));
    }
  }

  // With no named routes, check the whole net once. Otherwise compare only simultaneous inputs.
  const routes = paths.size ? [...paths] : [undefined];
  function* inputsByPath(block: Block, dataOnly = false) {
    const links = incoming.get(block.id)!.filter(({ role }) =>
      dataOnly ? (role ?? "data") === "data" : role !== "gradient" && role !== "update");
    for (const path of routes) {
      if (onPath(block, path)) yield { path, inputs: links.filter((link) => onPath(link, path)) };
    }
  }

  for (const block of net.blocks) {
    if (block.kind !== "add" && block.kind !== "concat" && block.kind !== "multiply") continue;
    for (const { inputs } of inputsByPath(block)) {
      if (inputs.length >= 2 || (inputs.length === 1 && parallelInputs.has(inputs[0]!))) continue;
      issues.push(issue("W_JOIN_ONE_INPUT", `Block ${name(block)} needs at least two inputs. Connect another input or change its kind.`, [block.id]));
      break;
    }
  }
  for (const block of net.blocks) {
    if (block.kind !== "add" && block.kind !== "multiply") continue;
    const reported = new Set<string>();
    for (const { inputs } of inputsByPath(block)) {
      const mismatch = incompatibleInputs(inputs);
      if (!mismatch) continue;
      const [first, other] = mismatch;
      const pair = `${first.id}:${other.id}`;
      if (reported.has(pair)) continue;
      reported.add(pair);
      issues.push(issue("W_ADD_SHAPES_DIFFER",
        `Block ${name(block)} receives "${first.shape}" and "${other.shape}". These shapes cannot broadcast together.`,
        [block.id, first.id, other.id],
      ));
    }
  }
  for (const block of net.blocks) {
    if (!keepsShape(block)) continue;
    const reported = new Set<string>();
    for (const { inputs, path } of inputsByPath(block, true)) {
      const [input] = inputs;
      if (inputs.length !== 1 || input?.shape === undefined) continue;
      const shape = normalizeShape(input.shape);
      for (const output of outgoing.get(block.id)!) {
        if (!onPath(output, path) || (output.role !== undefined && output.role !== "data" && output.role !== "skip")) continue;
        if (output.shape === undefined || shape === normalizeShape(output.shape)) continue;
        const pair = `${input.id}:${output.id}`;
        if (reported.has(pair)) continue;
        reported.add(pair);
        issues.push(issue("W_KEEPS_SHAPE_CHANGED",
          `Block ${name(block)} keeps its input shape. Check the input "${input.shape}" and output "${output.shape}".`,
          [block.id, input.id, output.id],
        ));
      }
    }
  }

  const containers = new Set(parents.map(({ to }) => to));
  for (const block of net.blocks) {
    if (!containers.has(block.id) && !incoming.get(block.id)!.length && !outgoing.get(block.id)!.length) {
      issues.push(issue("W_ISOLATED_BLOCK", `Block ${name(block)} has no links. Connect it or remove it.`, [block.id]));
    }
  }
  for (const block of net.blocks) {
    if (typeof block.repeat === "string" && !symbols.has(block.repeat)) {
      issues.push(issue("W_REPEAT_UNDEFINED", `Block ${name(block)} repeats an unknown number of times. Define "${block.repeat}" in symbols or give a count.`, [block.id]));
    }
  }
  for (const path of net.paths ?? []) {
    if (!namedPaths.has(path.id)) {
      issues.push(issue("W_PATH_EMPTY", `No block or link lists the path "${path.name}". Add "${path.id}" to a block or link's paths or remove the path.`, [path.id]));
    }
  }

  // Omitted paths cover every declared path. An explicit empty list covers none.
  function checkMembership(item: Block | Link, label: string, other: Block | undefined): void {
    if (!other?.paths) return;
    const missing = [...paths].filter((id) => onPath(item, id) && !onPath(other, id));
    if (missing.length === 0) return;
    issues.push(issue("W_PATH_MISMATCH",
      `${label} is on ${list(missing.map((id) => `"${id}"`))}, but block ${name(other)} is not. Check their paths.`,
      [item.id, other.id, ...missing],
    ));
  }
  for (const block of net.blocks) {
    if (block.parent !== undefined) checkMembership(block, `Block ${name(block)}`, blocks.get(block.parent));
  }
  for (const link of net.links) {
    const label = `Link "${link.id}"`;
    const from = blocks.get(link.from), to = blocks.get(link.to);
    if (link.paths?.length === 0 && paths.size && from && to &&
        ![...paths].some((id) => onPath(from, id) && onPath(to, id))) {
      issues.push(issue("W_PATH_MISMATCH", `${label} is on no path. Its ends share no path. Check their paths.`, [link.id, link.from, link.to]));
    }
    checkMembership(link, label, from);
    if (link.from !== link.to) checkMembership(link, label, to);
  }

  for (const block of net.blocks) {
    if (typeof block.kind !== "string" || !block.params) continue;
    for (const [key, choices] of Object.entries(PARAM_VALUES[block.kind] ?? {})) {
      const value = block.params[key];
      if (value === undefined || (typeof value === "string" && choices.includes(value))) continue;
      issues.push(issue("W_UNKNOWN_PARAM_VALUE",
        `Block ${name(block)} has ${key} = ${JSON.stringify(value)}. The listed values for ${block.kind} are ${list(choices.map((v) => `"${v}"`))}.`,
        [block.id],
      ));
    }
  }

  const placed = new Map<string, Block>();
  for (const block of net.blocks) {
    const { rank, lane } = block.place ?? {};
    if (rank === undefined || lane === undefined) continue;
    const key = `${block.parent ?? ""}:${rank}:${lane}`;
    const first = placed.get(key);
    if (!first) placed.set(key, block);
    else issues.push(issue("W_PLACE_COLLISION",
      `Blocks ${name(first)} and ${name(block)} both pin rank ${rank} and lane ${lane}. Move one or remove a pin.`,
      [first.id, block.id],
    ));
  }

  const unknown: UnknownKey[] = [];
  netSchema.unknownKeys(net, "", unknown);
  for (const { path, key, known } of unknown) {
    const hit = closest(key, known);
    const advice = hit ? `Did you mean "${hit}"?` : "Check the spelling or remove the key.";
    issues.push(issue("W_UNKNOWN_KEY", `${path}: unknown key "${key}". ${advice}`, nearestIds(net, path)));
  }
  const size = canonicalizeNet(net).length;
  if (size > NET_DOC_SIZE_LIMIT) {
    issues.push(issue("W_DOC_TOO_LARGE",
      `The net has ${size.toLocaleString("en")} characters in canonical form, over the limit of ${NET_DOC_SIZE_LIMIT.toLocaleString("en")}. Use "repeat" for a stack or split the net.`,
      [net.id],
    ));
  }
  return issues;
}
