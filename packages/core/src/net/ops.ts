/** Edits name objects by id and run in order against a private copy of the net. */
import { hasErrors } from "../issues.js";
import { slugify, uniqueId } from "../ops/ids.js";
import { id, type Fields } from "../schema/dsl.js";
import type { Id } from "../types.js";
import { blockFields, blockSchema, linkFields, linkSchema, netFields, pathSchema, symbolSchema } from "./schema.js";
import type { Block, Link, Net, NetPath, NetSymbol } from "./types.js";
import { issue, validateNet, type NetIssue } from "./validate.js";

const NET_FIELDS = ["name", "description", "flow", "sources"] as const;

type Patch<T> = { [K in keyof T]?: T[K] | null };

export type NetOp =
  | { op: "addBlock"; block: Block }
  | { op: "removeBlock"; id: Id }
  | { op: "setBlock"; id: Id; patch: Patch<Omit<Block, "id">> }
  | { op: "nest"; id: Id; parent: Id }
  | { op: "unnest"; id: Id }
  | { op: "connect"; link: Link }
  | { op: "removeLink"; id: Id }
  | { op: "setLink"; id: Id; patch: Patch<Omit<Link, "id">> }
  | { op: "addPath"; path: NetPath }
  | { op: "removePath"; id: Id }
  | { op: "setSymbol"; symbol: NetSymbol }
  | { op: "removeSymbol"; name: string }
  | { op: "setNet"; patch: Patch<Pick<Net, (typeof NET_FIELDS)[number]>> };

const target = id();
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/** Null deletes a field. The final schema check still requires every mandatory field. */
function validPatch(value: unknown, fields: Fields): boolean {
  return isObject(value) && Object.entries(value).every(([key, entry]) =>
    entry == null || !Object.hasOwn(fields, key) || fields[key]!.accepts(entry));
}

/** JSON operations must be safe to use before looking up references or changing any lists. */
function validOp(value: unknown): value is NetOp {
  if (!isObject(value)) return false;
  switch (value.op) {
    case "addBlock": return blockSchema.accepts(value.block);
    case "connect": return linkSchema.accepts(value.link);
    case "addPath": return pathSchema.accepts(value.path);
    case "setSymbol": return symbolSchema.accepts(value.symbol);
    case "removeSymbol": return typeof value.name === "string" && value.name.trim() !== "";
    case "removeBlock":
    case "removeLink":
    case "removePath":
    case "unnest": return target.accepts(value.id);
    case "nest": return target.accepts(value.id) && target.accepts(value.parent);
    case "setBlock": return target.accepts(value.id) && validPatch(value.patch, blockFields);
    case "setLink": return target.accepts(value.id) && validPatch(value.patch, linkFields);
    case "setNet": return validPatch(value.patch, netFields);
    default: return false;
  }
}

function copyOp(value: unknown): NetOp | undefined {
  // An editor can also pass values that cannot be copied, such as a function in a patch.
  try {
    const op: unknown = structuredClone(value);
    return validOp(op) ? op : undefined;
  } catch {
    return undefined;
  }
}

function allIds(net: Net): Set<Id> {
  return new Set([net.id, ...net.blocks.map((b) => b.id), ...net.links.map((l) => l.id), ...(net.paths ?? []).map((p) => p.id)]);
}

export function newBlockId(net: Net, kind: Block["kind"]): Id {
  return uniqueId(typeof kind === "string" ? kind : slugify(kind.custom, "block"), allIds(net));
}

export function newLinkId(net: Net, from: Id, to: Id): Id {
  return uniqueId(`${from}-to-${to}`, allIds(net));
}

/** A patch replaces whole fields. Null or undefined removes a field, and an omitted field stays as it was. */
function patch<T extends object>(item: T, fields: Patch<T>): T {
  const next = { ...item, ...fields };
  for (const key of Object.keys(fields) as (keyof T)[]) {
    if (fields[key] == null) delete next[key];
  }
  return next;
}

/** Walk each child once, even when the starting document has a nesting cycle. */
function removeBlock(net: Net, id: Id): void {
  // Like setBlock, address the first owner. A second owner still has its links and children.
  const first = net.blocks.findIndex((b) => b.id === id);
  if (net.blocks.some((b, i) => i > first && b.id === id)) {
    net.blocks.splice(first, 1);
    return;
  }
  const children = new Map<Id, Id[]>();
  for (const block of net.blocks) {
    if (block.parent === undefined) continue;
    if (!children.has(block.parent)) children.set(block.parent, []);
    children.get(block.parent)!.push(block.id);
  }
  const removed = new Set([id]);
  for (const parent of removed) {
    for (const child of children.get(parent) ?? []) removed.add(child);
  }
  net.blocks = net.blocks.filter((block) => !removed.has(block.id));
  net.links = net.links.filter((link) => !removed.has(link.from) && !removed.has(link.to));
}

/** A missing reference fails at the operation that names it, even if a later operation would supply it. */
function applyOne(net: Net, op: NetOp): NetIssue | undefined {
  const missing = (what: string, id: Id) => issue("E_DANGLING_REF", `No ${what} named "${id}" exists. Add it first or use an existing ${what}.`, [id]);
  const hasBlock = (id: Id) => net.blocks.some((block) => block.id === id);
  const checkPaths = (paths?: Id[] | null) => {
    const unknown = paths?.find((id) => !net.paths?.some((path) => path.id === id));
    return unknown === undefined ? undefined : missing("path", unknown);
  };
  const checkBlock = (id: Id, fields: Patch<Block>) => {
    if (fields.parent === id) return issue("E_NEST_CYCLE", `Block "${id}" cannot be its own parent.`, [id]);
    if (fields.parent != null && !hasBlock(fields.parent)) return missing("block", fields.parent);
    return checkPaths(fields.paths);
  };
  const checkLink = (fields: Patch<Link>) => {
    for (const id of [fields.from, fields.to]) {
      if (id != null && !hasBlock(id)) return missing("block", id);
    }
    return checkPaths(fields.paths);
  };

  switch (op.op) {
    case "addBlock": {
      const problem = checkBlock(op.block.id, op.block);
      if (problem) return problem;
      net.blocks.push(op.block);
      break;
    }
    case "removeBlock":
      if (!hasBlock(op.id)) return missing("block", op.id);
      removeBlock(net, op.id);
      break;
    case "setBlock":
    case "nest":
    case "unnest": {
      const fields = op.op === "setBlock" ? op.patch : { parent: op.op === "nest" ? op.parent : null };
      if ("id" in fields) return issue("E_SCHEMA", "A block patch cannot change its id.", [op.id]);
      const i = net.blocks.findIndex((block) => block.id === op.id);
      if (i < 0) return missing("block", op.id);
      const problem = checkBlock(op.id, fields);
      if (problem) return problem;
      net.blocks[i] = patch<Block>(net.blocks[i]!, fields);
      break;
    }
    case "connect": {
      const problem = checkLink(op.link);
      if (problem) return problem;
      net.links.push(op.link);
      break;
    }
    case "removeLink":
    case "setLink": {
      if (op.op === "setLink" && "id" in op.patch) return issue("E_SCHEMA", "A link patch cannot change its id.", [op.id]);
      const i = net.links.findIndex((link) => link.id === op.id);
      if (i < 0) return missing("link", op.id);
      if (op.op === "removeLink") net.links.splice(i, 1);
      else {
        const problem = checkLink(op.patch);
        if (problem) return problem;
        net.links[i] = patch<Link>(net.links[i]!, op.patch);
      }
      break;
    }
    case "addPath":
      (net.paths ??= []).push(op.path);
      break;
    case "removePath": {
      if (!net.paths?.some((path) => path.id === op.id)) return missing("path", op.id);
      net.paths = net.paths.filter((path) => path.id !== op.id);
      if (!net.paths.length) delete net.paths;
      // Keep an empty membership distinct from all paths until the last path is gone.
      for (const item of [...net.blocks, ...net.links]) {
        if (!net.paths) delete item.paths;
        else if (item.paths) item.paths = item.paths.filter((id) => id !== op.id);
      }
      break;
    }
    case "setSymbol": {
      const symbols = (net.symbols ??= []);
      const i = symbols.findIndex((symbol) => symbol.name === op.symbol.name);
      if (i < 0) symbols.push(op.symbol);
      else symbols[i] = op.symbol;
      break;
    }
    case "removeSymbol":
      if (!net.symbols?.some((symbol) => symbol.name === op.name)) return missing("symbol", op.name);
      net.symbols = net.symbols.filter((symbol) => symbol.name !== op.name);
      if (!net.symbols.length) delete net.symbols;
      break;
    case "setNet":
      for (const [key, value] of Object.entries(op.patch)) {
        if (!NET_FIELDS.some((field) => field === key)) return issue("E_SCHEMA", `setNet cannot change "${key}".`, [net.id]);
        if (value == null) delete net[key as keyof Net];
        else Object.assign(net, { [key]: value });
      }
      break;
  }
}

/** Apply a list atomically. Existing errors can be repaired in separate edits. */
export function applyNetOps(net: Net, ops: readonly NetOp[]): { net: Net; issues: NetIssue[] } {
  if (!Array.isArray(ops)) return { net, issues: [issue("E_SCHEMA", "Expected a list of net operations.")] };
  const next = structuredClone(net);
  let taken = allIds(next);
  for (const [index, raw] of ops.entries()) {
    const op = copyOp(raw);
    if (!op) {
      const name = isObject(raw) && typeof raw.op === "string" ? " " + raw.op : "";
      return { net, issues: [issue("E_SCHEMA", `ops[${index}]${name}: Invalid net operation or arguments.`)] };
    }
    const added = op.op === "addBlock" ? op.block : op.op === "connect" ? op.link : op.op === "addPath" ? op.path : undefined;
    const problem = added && taken.has(added.id)
      ? issue("E_DUPLICATE_ID", `The id "${added.id}" is already in use. Choose a different id.`, [added.id])
      : applyOne(next, op);
    if (problem) return { net, issues: [{ ...problem, message: `ops[${index}] ${op.op}: ${problem.message}` }] };
    if (added) taken.add(added.id);
    // A removed id may still have another owner, and a subtree can free several ids.
    if (op.op === "removeBlock" || op.op === "removeLink" || op.op === "removePath") taken = allIds(next);
  }
  const issues = validateNet(next);
  if (hasErrors(issues)) {
    const location = ({ code, at }: NetIssue) => JSON.stringify([code, at]);
    const existing = new Set(validateNet(net).map(location));
    const added = issues.filter((i) => i.severity === "error" && !existing.has(location(i)));
    if (added.length) return { net, issues: added };
  }
  return { net: next, issues };
}
