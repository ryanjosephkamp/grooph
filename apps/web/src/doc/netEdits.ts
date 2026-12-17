import { newBlockId, newLinkId, type Block, type Net, type NetOp, type NetPath, type NetSymbol } from "@grooph/core/net";

export function subtree(net: Net, id: string) {
  const children = new Map<string, string[]>();
  for (const block of net.blocks) {
    if (!block.parent) continue;
    if (!children.has(block.parent)) children.set(block.parent, []);
    children.get(block.parent)!.push(block.id);
  }
  const ids = new Set([id]);
  for (const parent of ids) for (const child of children.get(parent) ?? []) ids.add(child);
  return ids;
}

export function parentChoices(net: Net, id: string) {
  const excluded = subtree(net, id);
  return net.blocks.filter((b) => !excluded.has(b.id));
}

/** A link can only travel on a path shared by both ends. An omitted list includes future paths. */
export function connection(net: Net, a: Block, b: Block) {
  const from = a.id, to = b.id;
  const paths = a.paths?.filter((id) => !b.paths || b.paths.includes(id)) ?? b.paths;
  return { id: newLinkId(net, from, to), from, to, ...(paths && { paths }) };
}

export function canContain(net: Net, block: Block) {
  return typeof block.kind === "object" || ["block", "attention", "feed-forward", "model"].includes(block.kind) ||
    block.repeat !== undefined || net.blocks.some((b) => b.parent === block.id);
}

export function addBlock(net: Net, kind: Block["kind"], selected?: Block, inside = selected?.kind === "block") {
  const block: Block = { id: newBlockId(net, kind), kind };
  const parent = inside ? selected?.id : selected?.parent;
  if (parent) block.parent = parent;
  if (selected?.paths) block.paths = selected.paths;
  const ops: NetOp[] = [{ op: "addBlock", block }];
  if (selected && !inside) {
    const outgoing = net.links.filter((l) => l.from === selected.id);
    const link = connection(net, selected, block);
    if (outgoing.length === 1) {
      const edge = outgoing[0];
      // Keep the downstream link's id, shape, and annotations when splitting a route.
      ops.push({ op: "setLink", id: edge.id, patch: { from: block.id } });
      if (edge.paths) link.paths = edge.paths.filter((id) => !selected.paths || selected.paths.includes(id));
    }
    ops.push({ op: "connect", link });
  }
  return { block, ops };
}

export function paramValue(text: string) {
  const trimmed = text.trim();
  if (trimmed === "true" || trimmed === "false") return trimmed === "true";
  if (trimmed && Number.isFinite(Number(trimmed))) return Number(trimmed);
  return text;
}

export type Param = [string, string | number | boolean];

export function setParams(id: string, rows: Param[]): NetOp {
  return { op: "setBlock", id, patch: { params: rows.length ? Object.fromEntries(rows) : null } };
}

/** While a count or symbol is incomplete the field holds the draft and the net keeps its last value. */
export function repeatValue(net: Net, text: string) {
  if (!text.trim()) return null;
  const count = Number(text);
  if (Number.isInteger(count) && count >= 2) return count;
  return net.symbols?.find((s) => s.name === text)?.name;
}

export function setRepeat(id: string, repeat: Block["repeat"] | null): NetOp {
  return { op: "setBlock", id, patch: repeat == null ? { repeat: null, parallel: null } : { repeat } };
}

/** Symbols and paths are keyed by their editable names and ids. Replace the tail in order,
 * so the row being typed in stays in place. Restore references in the same atomic edit. */
export function editSymbol(net: Net, index: number, symbol: NetSymbol): NetOp[] {
  const old = net.symbols![index].name;
  if (old === symbol.name) return [{ op: "setSymbol", symbol }];
  const tail = net.symbols!.slice(index);
  const ops: NetOp[] = [];
  for (const item of tail) ops.push({ op: "removeSymbol", name: item.name });
  for (const item of [symbol, ...tail.slice(1)]) ops.push({ op: "setSymbol", symbol: item });
  for (const block of net.blocks) {
    if (block.repeat === old) ops.push(setRepeat(block.id, symbol.name));
  }
  return ops;
}

export const removePath = (id: string): NetOp => ({ op: "removePath", id });

export function editPath(net: Net, index: number, path: NetPath): NetOp[] {
  const tail = net.paths!.slice(index);
  const removed = new Set(tail.map((p) => p.id));
  const ops = tail.map((p) => removePath(p.id));
  for (const item of [path, ...tail.slice(1)]) ops.push({ op: "addPath", path: item });
  for (const op of ["setBlock", "setLink"] as const) {
    for (const item of op === "setBlock" ? net.blocks : net.links) {
      if (!item.paths || (index !== 0 && !item.paths.some((id) => removed.has(id)))) continue;
      const paths = item.paths.map((id) => id === tail[0].id ? path.id : id);
      ops.push({ op, id: item.id, patch: { paths } });
    }
  }
  return ops;
}
