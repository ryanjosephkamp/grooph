/** Edits name objects by id and run in order against a private copy of the net's lists. */
import { hasErrors } from "../issues.js";
import { slugify, uniqueId } from "../ops/ids.js";
import type { Id } from "../types.js";
import type { Block, Link, Net, NetPath, NetSymbol } from "./types.js";
import { issue, validateNet, type NetIssue } from "./validate.js";

const NET_FIELDS = ["name", "description", "flow", "sources"] as const;

export type NetOp =
  | { op: "addBlock"; block: Block }
  | { op: "removeBlock"; id: Id }
  | { op: "setBlock"; id: Id; patch: Partial<Omit<Block, "id">> }
  | { op: "nest"; id: Id; parent: Id }
  | { op: "unnest"; id: Id }
  | { op: "connect"; link: Link }
  | { op: "removeLink"; id: Id }
  | { op: "setLink"; id: Id; patch: Partial<Omit<Link, "id">> }
  | { op: "addPath"; path: NetPath }
  | { op: "removePath"; id: Id }
  | { op: "setSymbol"; symbol: NetSymbol }
  | { op: "removeSymbol"; name: string }
  | { op: "setNet"; patch: Partial<Pick<Net, (typeof NET_FIELDS)[number]>> };

function allIds(net: Net): Set<Id> {
  return new Set([net.id, ...net.blocks.map((b) => b.id), ...net.links.map((l) => l.id), ...(net.paths ?? []).map((p) => p.id)]);
}

export function newBlockId(net: Net, kind: Block["kind"]): Id {
  return uniqueId(typeof kind === "string" ? kind : slugify(kind.custom, "block"), allIds(net));
}

export function newLinkId(net: Net, from: Id, to: Id): Id {
  return uniqueId(`${from}-to-${to}`, allIds(net));
}

/** A patch replaces whole fields. Explicit undefined removes a field, and an omitted field stays as it was. */
function patch<T extends object>(item: T, fields: Partial<T>): T {
  const next = { ...item, ...fields };
  for (const key of Object.keys(fields) as (keyof T)[]) {
    if (fields[key] === undefined) delete next[key];
  }
  return next;
}

/** Walk each child once, even when the starting document has a nesting cycle. */
function removeBlock(net: Net, id: Id): void {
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
  const checkPaths = (paths?: Id[]) => {
    const unknown = paths?.find((id) => !net.paths?.some((path) => path.id === id));
    return unknown === undefined ? undefined : missing("path", unknown);
  };
  const checkBlock = (fields: Partial<Block>) =>
    fields.parent !== undefined && !hasBlock(fields.parent) ? missing("block", fields.parent) : checkPaths(fields.paths);
  const checkLink = (fields: Partial<Link>) => {
    for (const id of [fields.from, fields.to]) {
      if (id !== undefined && !hasBlock(id)) return missing("block", id);
    }
    return checkPaths(fields.paths);
  };

  switch (op.op) {
    case "addBlock": {
      const problem = checkBlock(op.block);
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
      const i = net.blocks.findIndex((block) => block.id === op.id);
      if (i < 0) return missing("block", op.id);
      const fields = op.op === "setBlock" ? op.patch : { parent: op.op === "nest" ? op.parent : undefined };
      if ("id" in fields) return issue("E_SCHEMA", "A block patch cannot change its id.", [op.id]);
      const problem = checkBlock(fields);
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
      const i = net.links.findIndex((link) => link.id === op.id);
      if (i < 0) return missing("link", op.id);
      if (op.op === "removeLink") net.links.splice(i, 1);
      else {
        if ("id" in op.patch) return issue("E_SCHEMA", "A link patch cannot change its id.", [op.id]);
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
      // An empty list means no paths. Removing the field would put the item on every path.
      const omit = <T extends Block | Link>(item: T): T =>
        item.paths?.includes(op.id) ? { ...item, paths: item.paths.filter((id) => id !== op.id) } : item;
      net.blocks = net.blocks.map(omit);
      net.links = net.links.map(omit);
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
      break;
    case "setNet":
      for (const [key, value] of Object.entries(op.patch)) {
        if (!NET_FIELDS.some((field) => field === key)) return issue("E_SCHEMA", `setNet cannot change "${key}".`, [net.id]);
        if (value === undefined) delete net[key as keyof Net];
        else Object.assign(net, { [key]: value });
      }
      break;
    default:
      return issue("E_SCHEMA", "Unknown net operation.");
  }
}

/** Apply a list atomically. Warnings accompany the edited net, and an error leaves the original intact. */
export function applyNetOps(net: Net, ops: readonly NetOp[]): { net: Net; issues: NetIssue[] } {
  const next = { ...net, blocks: [...net.blocks], links: [...net.links] };
  if (net.paths) next.paths = [...net.paths];
  if (net.symbols) next.symbols = [...net.symbols];
  let taken = allIds(net);
  for (const [index, op] of ops.entries()) {
    const added = op.op === "addBlock" ? op.block : op.op === "connect" ? op.link : op.op === "addPath" ? op.path : undefined;
    const problem = added && taken.has(added.id)
      ? issue("E_DUPLICATE_ID", `The id "${added.id}" is already in use. Choose a different id.`, [added.id])
      : applyOne(next, op);
    if (problem) return { net, issues: [{ ...problem, message: `ops[${index}] ${op.op}: ${problem.message}` }] };
    if (added) taken.add(added.id);
    // Removing a block frees the ids of its descendants and their links, too.
    if (op.op === "removeBlock") taken = allIds(next);
    if (op.op === "removeLink" || op.op === "removePath") taken.delete(op.id);
  }
  const issues = validateNet(next);
  return { net: hasErrors(issues) ? net : next, issues };
}
