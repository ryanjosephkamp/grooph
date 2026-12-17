/** Rank one level at a time. A link belongs to the first level that can see both ends. */
import { PICTURE_WIDTH, assignTracks, textWidth, truncate, wrap, type Color } from "../picture/svg.js";
import { siblingDepth } from "./nesting.js";
import { BLOCK_FAMILY, BLOCK_LABEL, hasWeights, type Block, type Family, type Link, type Net, type NetFlow } from "./types.js";

export type NetLayoutOptions = {
  open?: readonly string[] | "all";
  close?: readonly string[] | "all";
  flow?: NetFlow;
  layout?: "phone" | "wide";
  path?: string;
  concrete?: boolean;
  formulas?: boolean;
  notes?: boolean;
};

type Point = { x: number; y: number };
type Bounds = Point & { width: number; height: number };
export type NetBox = Bounds & {
  id: string;
  block: Block;
  rank: number;
  lane: number;
  depth: number;
  open: boolean;
  inside: number;
  family: Family;
  weighted: boolean;
  name: string;
  params: string;
  paramLines: string[];
  repeat: string;
  badge: string;
  tag: string;
  extra: string[];
  header: number;
  inset: number;
  tail?: number;
  titleWidth: number;
  titleRight?: boolean;
  repeatRight: boolean;
  aside?: { width: number; height: number; below: boolean; lines?: string[] };
};
export type NetRoute = Link & {
  ids: string[];
  bus?: boolean;
  mark?: Point & { angle: number };
  points: Point[];
  tag: string;
  captions: (Bounds & { rotate?: boolean; kind: "shape" | "label" | "tag"; text: string })[];
  compact?: boolean;
};
export type NetLayout = {
  width: number;
  height: number;
  flow: NetFlow;
  boxes: NetBox[];
  frames: NetBox[];
  links: NetRoute[];
};

export const FAMILY_COLOR: Record<Family, Color> = {
  embedding: "loop-3", attention: "loop-2", layers: "check", normalization: "warning",
  activation: "ok", sampling: "loop-0", pipeline: "loop-1",
  ends: "ink-3", join: "ink-3", shape: "ink-3", math: "ink-3", plain: "ink-3",
};

export const familyOf = (b: Block): Family => typeof b.kind === "string" ? BLOCK_FAMILY[b.kind] : "plain";
export const nameOf = (b: Block): string => b.name?.trim() || (typeof b.kind === "string" ? BLOCK_LABEL[b.kind] : b.kind.custom);
export const wave = (b: Block): boolean => b.kind === "positional-encoding" && (b.params?.type ?? "sinusoidal") === "sinusoidal";
export const paramsOf = (b: Block, show = (s: string) => s): string =>
  Object.keys(b.params ?? {}).sort().map((key) => b.params![key] === true ? key : `${key} = ${show(String(b.params![key]))}`).join(" · ");

export function pathNames(net: Net, paths?: string[]): string {
  if (!paths || !net.paths?.length || net.paths.every((p) => paths.includes(p.id))) return "";
  return net.paths.filter((p) => paths.includes(p.id)).map((p) => p.name).join(", ") || "No path";
}

export function ties(net: Net): Map<string, string> {
  const counts = new Map<string, number>();
  for (const b of net.blocks) if (b.weights) counts.set(b.weights, (counts.get(b.weights) ?? 0) + 1);
  const badges = new Map<string, string>();
  for (const [key, n] of counts) if (n > 1) badges.set(key, `W${badges.size + 1}`);
  return badges;
}

/** Match whole symbols once, so n stays put in n_ctx and a value cannot expand a second time. */
export function substitution(net: Net, concrete?: boolean): (s: string) => string {
  const values = new Map(net.symbols?.filter((s) => s.name && s.value?.trim()).map((s) => [s.name, s.value!]));
  if (!concrete || !values.size) return (s) => s;
  const names = [...values.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])(?:${names.join("|")})(?![\\p{L}\\p{M}\\p{N}_])`, "gu");
  return (s) => values.get(s) ?? s.replace(pattern, (name) => values.get(name)!);
}

type Level = { flow: NetFlow; rows: Item[][]; edges: Edge[]; width: number; height: number; outer?: number };
type Item = { box: NetBox; inner?: Level; order: number; before: Item[]; after: Item[]; outside: (() => number)[] };
type Edge = { from: Item; to: Item; link: NetRoute; track?: number; side?: number };

const vertical = (flow: NetFlow) => flow === "down" || flow === "up";
const average = (items: Item[], fallback: number) => items.length ? items.reduce((n, i) => n + i.box.lane, 0) / items.length : fallback;

/** A pin keeps its lane even in a sparse row. Other blocks take the remaining slots. */
function lanes(row: Item[]): void {
  const used = new Set(row.map((i) => i.box.block.place?.lane));
  let next = 0;
  for (const { box } of row) {
    while (used.has(next)) next++;
    box.lane = box.block.place?.lane ?? next++;
  }
  row.sort((a, b) => a.box.lane - b.box.lane || a.order - b.order);
}

const ranked = (link: Link) => !link.back && !link.broadcast && link.role !== "condition";

function rank(items: Item[], edges: Edge[]): Item[][] {
  const out = new Map(items.map((i) => [i, [] as Item[]]));
  for (const { from, to, link } of edges) {
    if (ranked(link)) out.get(from)!.push(to);
  }
  const active = new Set<Item>();
  const done = new Set<Item>();
  const order: Item[] = [];
  function visit(item: Item): void {
    active.add(item);
    for (const to of out.get(item)!) {
      if (active.has(to)) continue;
      item.after.push(to);
      to.before.push(item);
      if (!done.has(to)) visit(to);
    }
    active.delete(item);
    done.add(item);
    order.push(item);
  }
  for (const i of items) if (!done.has(i)) visit(i);
  const floor = Math.min(0, ...items.map((i) => i.box.block.place?.rank ?? 0));
  for (const { box, before } of order.reverse()) box.rank = box.block.place?.rank ?? Math.max(floor, ...before.map((p) => p.box.rank + 1));

  // Conditions and broadcasts constrain a feeder's latest rank even though they add no depth.
  const consumers = new Map(items.map((item) => [item, [] as Item[]]));
  for (const { from, to, link } of edges) if (!link.back && from !== to) consumers.get(from)!.push(to);
  // An independent chain feeding a merge can move as a unit. A branch after a fork cannot.
  const movable = new Set<Item>();
  for (const i of order) {
    const p = i.before[0];
    if (!p || (i.before.every((b) => b === p) && movable.has(p) && consumers.get(p)!.every((b) => b === i) && !p.box.block.place)) movable.add(i);
  }
  const placed = new Set<Item>();
  function pull(item: Item): void {
    if (placed.has(item)) return;
    placed.add(item);
    const targets = consumers.get(item)!;
    for (const target of targets) pull(target);
    const { box } = item;
    if (movable.has(item) && targets.length && box.block.place?.rank === undefined) {
      box.rank = Math.max(item.before.length ? box.rank : -Infinity, Math.min(...targets.map((target) => target.box.rank)) - 1);
    }
  }
  for (const item of order) pull(item);
  const ranks = new Map<number, Item[]>();
  for (const item of items) {
    const { box } = item;
    if (!ranks.has(box.rank)) ranks.set(box.rank, []);
    ranks.get(box.rank)!.push(item);
  }
  const rows = [...ranks].sort(([a], [b]) => a - b).map(([, row]) => row);
  rows.forEach(lanes);
  // A crossing link can order the entries to a frame even if nothing inside feeds them.
  for (let sweep = 0; sweep < 2; sweep++) {
    for (const down of [true, false]) {
      for (const row of down ? rows : [...rows].reverse()) {
        const center = (i: Item) => !i.before.length && i.outside.length
          ? i.outside.reduce((sum, lane) => sum + lane(), 0) / i.outside.length
          : average(down ? i.before : i.after, i.box.lane);
        row.sort((a, b) => center(a) - center(b) || a.order - b.order);
        lanes(row);
      }
    }
  }
  // Put the two position signals in the gap between parallel stacks.
  for (const row of rows) {
    const waves = row.filter((i) => isWave(i.box));
    if (waves.length !== 2 || row.length !== 4 || row.some((i) => i.box.block.place?.lane !== undefined)) continue;
    const [a, b] = waves.map((i) => i.after.find((j) => row.includes(j) && isJoin(j.box)));
    if (a && b && a !== b) {
      row.splice(0, row.length, a, ...waves, b);
      lanes(row);
    }
  }
  return rows;
}

function isOpen(block: Block, { open, close }: NetLayoutOptions): boolean {
  if (close !== "all" && close?.includes(block.id)) return false;
  if (open !== "all" && open?.includes(block.id)) return true;
  if (close === "all") return false;
  return open === "all" || !block.collapsed;
}

function hierarchy(net: Net, options: NetLayoutOptions) {
  const flow = options.flow ?? net.flow ?? "down";
  const level = (flow: NetFlow): Level => ({ flow, rows: [], edges: [], width: 0, height: 0 });
  const root = level(options.layout === "wide" || vertical(flow) ? flow : "down");
  const children = new Map<string | undefined, Block[]>();
  for (const b of net.blocks) {
    if (!children.has(b.parent)) children.set(b.parent, []);
    children.get(b.parent)!.push(b);
  }
  const badges = ties(net);
  const show = substitution(net, options.concrete);
  const tag = (paths?: string[]) => options.path ? "" : pathNames(net, paths);
  const chains = new Map<string, Item[]>();
  const levels = new Map<Level, Item[]>();
  function build(parent: string | undefined, group: Level, chain: Item[], hidden = false): void {
    const items: Item[] = [];
    if (!hidden) levels.set(group, items);
    for (const block of children.get(parent) ?? []) {
      const id = block.id;
      if (chains.has(id)) continue;
      const inside = children.get(id)?.length ?? 0;
      const open = inside > 0 && isOpen(block, options);
      let path = chain;
      const inner = open ? level(block.flow ?? group.flow) : undefined;
      if (!hidden) {
        const box: NetBox = {
          id, block, rank: 0, lane: 0, depth: chain.length, open, inside,
          x: 0, y: 0, width: 0, height: 0, header: 0, inset: 17, titleWidth: 0, repeatRight: false, family: familyOf(block), name: nameOf(block), weighted: hasWeights(block),
          params: paramsOf(block, show), paramLines: [], repeat: show(String(block.repeat ?? "")),
          badge: badges.get(block.weights ?? "") ?? "", tag: tag(block.paths),
          extra: [options.formulas && block.formula, options.notes && block.note].filter((s): s is string => !!s),
        };
        const item: Item = { box, inner, order: items.length, before: [], after: [], outside: [] };
        items.push(item);
        path = [...chain, item];
      }
      if (hidden && hasWeights(block)) path.at(-1)!.box.weighted = true;
      chains.set(id, path);
      if (inside) build(id, inner ?? group, path, hidden || !open);
    }
  }
  build(undefined, root, []);

  const pairs = new Map<string, Link[]>();
  for (const link of net.links) {
    const from = chains.get(link.from)?.at(-1);
    const to = chains.get(link.to)?.at(-1);
    if (!from || !to || (from === to && (link.from !== link.to || from.box.id !== link.from))) continue;
    const folded = from.box.id !== link.from || to.box.id !== link.to;
    const paths = [...new Set(link.paths ?? net.paths?.map((p) => p.id))].sort();
    const key = folded ? JSON.stringify([from.box.id, to.box.id, link.role ?? "data", !!link.back,
      !!link.broadcast, !!link.stopGradient, paths]) : link.id;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key)!.push(link);
  }
  const links: NetRoute[] = [];
  for (const list of pairs.values()) {
    const first = list[0]!;
    const a = chains.get(first.from)!;
    const b = chains.get(first.to)!;
    const k = first.from === first.to ? a.length - 1 : siblingDepth(a, b);
    const from = a[k], to = b[k];
    if (!from || !to) continue;
    const joined = (key: "label" | "shape") => [...new Set(list.map((l) => key === "shape" ? show(l.shape ?? "") : l.label).filter(Boolean))].join(", ");
    const source = a.at(-1)!.box, target = b.at(-1)!.box;
    const count = (paths?: string[]) => new Set(paths ?? net.paths?.map((p) => p.id)).size;
    const narrower = count(first.paths) < Math.min(count(source.block.paths), count(target.block.paths));
    const link: NetRoute = {
      ...first, from: source.id, to: target.id, ids: list.map((l) => l.id),
      tag: narrower ? tag(first.paths) : "", points: [], captions: [], label: joined("label"), shape: joined("shape"),
    };
    links.push(link);
    const group = k ? a[k - 1]!.inner! : root;
    group.edges.push({ from, to, link });
    function hint(chain: Item[], other: Item, entry: boolean): void {
      for (let i = k + 1; i < chain.length; i++) {
        const inner = chain[i - 1]!.inner!;
        const reversed = group.flow === "left" || group.flow === "up";
        const side = entry !== reversed ? -1 : 1;
        chain[i]!.outside.push(() => vertical(group.flow) === vertical(inner.flow)
          ? other.box.lane - 1000 : side * 1000 + other.box.lane);
      }
    }
    hint(a, to, false);
    hint(b, from, true);
    if (link.label && group.flow === "up" && b.length > k + 1) b.at(-2)!.box.tail = link.broadcast ? 60 : 34;
    if (link.label && group.flow === "down") {
      for (const item of b.slice(k, -1)) item.box.inset = 33;
    }
  }
  const fan = new Map<string, number>();
  for (const l of links) fan.set(l.to, (fan.get(l.to) ?? 0) + 1);
  for (const chain of chains.values()) {
    const child = chain.at(-1), parent = chain.at(-2);
    if (child && parent && (fan.get(child.box.id) ?? 0) >= 3) parent.box.inset = Math.max(28, parent.box.inset);
  }
  for (const [group, items] of levels) {
    group.rows = rank(items, group.edges);
    for (const row of group.rows) for (const [i, item] of row.entries()) {
      item.box.repeatRight = i >= row.length / 2;
      if (item.inner) item.inner.outer = row.length > 1 ? item.box.repeatRight ? 1 : -1 : group.outer;
    }
  }
  return { root, links, levels: [...levels.keys()] };
}

export function readingOrder(net: Net): NetBox[] {
  const result: NetBox[] = [];
  function visit(level: Level): void {
    // A pinned row describes the drawing. Follow dependencies even when a skip
    // or an output shares a row with its input. Break ties in document order.
    const items = level.rows.flat();
    const waiting = new Map(items.map((item) => [item, item.before.length]));
    const ready = items.filter((item) => !item.before.length);
    const input = (item: Item) => Number(item.box.block.kind === "input");
    while (ready.length) {
      ready.sort((a, b) => input(a) - input(b) || b.order - a.order);
      const item = ready.pop()!;
      result.push(item.box);
      if (item.inner) visit(item.inner);
      for (const next of item.after) {
        const count = waiting.get(next)! - 1;
        if (count === 0) ready.push(next);
        waiting.set(next, count);
      }
    }
  }
  visit(hierarchy(net, { open: "all" }).root);
  return result;
}

export const NAME_SIZE = 11;
export const DETAIL_SIZE = 10;
// Phosphor sets even a run of narrow letters in a fixed-width face at its smaller CSS sizes.
type Face = "bold" | "regular" | "mono";
function advance(size: number, face: Face) {
  const pixels = size === 17 ? 16 : size === 11 ? face === "bold" ? 10.5 : 9 : size === 10 ? 9.5 : 8.75;
  return pixels * (0.632 - 0.05);
}
export function netWidth(s: string, size: number, face: Face = "regular"): number {
  return Math.max(textWidth(s, size, face), Array.from(s).length * advance(size, face));
}
export function fitText(s: string, width: number, size: number, face: Face = "regular"): string {
  const cut = truncate(s, width, size, face);
  const count = Math.max(1, Math.floor(width / advance(size, face)));
  const chars = Array.from(cut);
  return chars.length > count ? chars.slice(0, count - 1).join("").trimEnd() + "…" : cut;
}
const nameWidth = (s: string) => netWidth(s, NAME_SIZE, "bold");
const monoWidth = (s: string) => textWidth(s, DETAIL_SIZE, "mono");
const pillWidth = (s: string) => s ? netWidth(s, 9.5, "bold") + 9.5 * 1.1 + 5 : 0;
export const repeatSpace = (box: NetBox) => box.open && box.repeat ? nameWidth(box.repeat + " ×") + 9 : 0;
export const stack = (box: NetBox) => box.repeat ? box.block.parallel ? 8 : box.open ? 0 : 5 : 0;
export const footer = (box: NetBox) => !!(box.tag || box.badge || box.block.frozen || (!box.open && (box.repeat || box.inside)));
export const isJoin = (box: NetBox) => box.family === "join" && !box.inside;
export const isWave = (box: NetBox) => wave(box.block) && !box.inside;
export const nameInset = (box: NetBox) => (box.family === "pipeline" ? 17 : isWave(box) ? 29 : 0);
const right = (b: Bounds) => b.x + b.width;
const bottom = (b: Bounds) => b.y + b.height;
const cx = (b: Bounds) => b.x + b.width / 2;
const cy = (b: Bounds) => b.y + b.height / 2;

function measure({ box, inner }: Item, upright: boolean, compact: boolean): void {
  const { block, family, params, inside, badge } = box;
  const short = ["shape", "math", "activation", "ends"].includes(family) && !inside;
  const plain = family === "ends" && block.kind !== "state" && !inside;
  box.repeat = fitText(box.repeat, 60, NAME_SIZE, "bold");
  box.tag = fitText(box.tag, 145, 9.5, "bold");
  const details = pillWidth(box.tag) + pillWidth(badge) + (block.frozen ? 15 : 0)
    + (!inner && inside ? nameWidth(`${inside} inside`) + 15 : 0)
    + (!inner && box.repeat ? nameWidth("× " + box.repeat) + 6 : 0);
  // Keep each setting intact when a convolution or pool needs more than one line.
  box.paramLines = !params ? [] : monoWidth(params) > (compact ? 150 : 210) ? params.split(" · ") : [params];
  if (isWave(box) || isJoin(box)) {
    if (isWave(box) && params === "type = sinusoidal") {
      box.params = "";
      box.paramLines = [];
    }
    if (isWave(box) && !block.name) box.name = "";
    if (isJoin(box) && (!block.name || block.name === BLOCK_LABEL[block.kind as keyof typeof BLOCK_LABEL])) box.name = "";
    const lines = isWave(box) && box.name && upright ? wrap(box.name, 78, NAME_SIZE, Infinity, "bold") : undefined;
    const width = Math.ceil(Math.min(298, Math.max(...(lines ?? [box.name]).map(nameWidth), ...box.paramLines.map(monoWidth), ...box.extra.map(monoWidth), details ? details + 17 : 0)));
    box.width = box.height = 22;
    if (width) {
      box.extra = box.extra.flatMap((s) => wrap(s, width, DETAIL_SIZE, Infinity, "mono"));
      box.header = ((lines?.length ?? Number(!!box.name)) + box.paramLines.length + box.extra.length) * 14 + (footer(box) ? 19 : 0);
      box.aside = { width, height: box.header, below: !upright || !!lines, lines };
    }
    return;
  }
  const title = nameWidth(box.name) + nameInset(box) + (box.weighted ? 4 : 0) + (inner ? 20 : 13);
  box.titleWidth = Math.min(298, Math.ceil(Math.max(title, ...[...box.paramLines, ...box.extra].map((s) => monoWidth(s) + 18))));
  if (inner && details) box.titleWidth = Math.max(box.titleWidth, details + 17);
  box.width = Math.ceil(Math.max(
    short ? 36 : compact ? 84 : 102, details + 17, inner ? inner.width + 24 : 0, box.titleWidth + (inner ? 25 : 0),
  ));
  box.extra = box.extra.flatMap((s) => wrap(s, box.width - (inner ? 22 : 16), DETAIL_SIZE, Infinity, "mono"));
  if (inner && box.titleWidth === 298) box.titleWidth = box.width - 12;
  const line = plain ? 24 : short ? 27 : 34;
  box.header = line + box.paramLines.length * 15 + (footer(box) ? 19 : 0) + box.extra.length * 14;
  if (block.kind === "state" && !inside) box.width += 16;
  box.height = box.header + (inner ? inner.height + box.inset + (box.tail ?? 14) : 0);
}

const shapeText = (link: NetRoute) => link.compact ? link.shape?.replaceAll(" × ", "×") : link.shape;
const captionWidth = (link: NetRoute) => Math.min(220, Math.max(
  monoWidth(shapeText(link) ?? ""), netWidth(link.label ?? "", DETAIL_SIZE, "bold"), pillWidth(link.tag),
));

const asideWidth = (b: NetBox) => b.aside ? b.aside.below ? Math.max(0, b.aside.width - b.width) : b.aside.width + 6 : 0;
const asideHeight = (b: NetBox) => b.aside ? b.aside.below ? b.aside.height + 6 : Math.max(0, b.aside.height - b.height) : 0;
export function annotation(b: NetBox): Bounds | undefined {
  const a = b.aside;
  if (!a) return;
  return { x: a.below ? cx(b) - a.width / 2 : right(b) + stack(b) + 6, y: a.below ? bottom(b) + stack(b) + 6 : cy(b) - a.height / 2, width: a.width, height: a.height };
}
export function repeatLabel(b: NetBox): Bounds | undefined {
  const width = repeatSpace(b);
  if (width) return { x: b.repeatRight ? right(b) + stack(b) + 7 : b.x - width, y: cy(b) - 7, width: width - 7, height: 14 };
}

/** Coordinates here are along and across the flow. A pinned row shares column centers with its siblings. */
function pack(group: Level, compact: boolean): void {
  const { rows, flow, edges } = group;
  const upright = vertical(flow);
  const reverse = flow === "up" || flow === "left";
  const items = rows.flat();
  const ranks = new Map(rows.map((row, index) => [row[0]!.box.rank, index]));
  const index = (item: Item) => ranks.get(item.box.rank)!;
  for (const item of items) {
    measure(item, upright, compact);
    const box = item.box;
    if (isJoin(box) || isWave(box)) continue;
    const ports = [0, 0, 0];
    for (const { from, to, link } of edges) {
      if (from !== item && to !== item) continue;
      const d = index(to) - index(from);
      const side = link.back || link.role === "skip" || Math.abs(d) !== 1;
      ports[side ? 2 : (from === item) === (d > 0) ? 0 : 1] += from === to ? 2 : 1;
    }
    // In a horizontal fan, each label needs a row between its shaft and the next one.
    const space = (n: number) => (n - 1) * (!upright && n >= 3 ? 26 : 12) + 14;
    const cross = space(Math.max(ports[0]!, ports[1]!));
    const side = space(ports[2]!);
    box.width = Math.max(box.width, upright ? cross : side);
    box.height = Math.max(box.height, (upright ? side : cross) + (box.open && box.repeat ? 32 : 0));
  }
  const w = (b: NetBox) => b.width + repeatSpace(b) + stack(b) + asideWidth(b);
  const h = (b: NetBox) => b.height + stack(b) + asideHeight(b);
  const across = upright ? w : h;
  const along = upright ? h : w;
  const pinned = items.some((i) => i.box.block.place?.lane !== undefined);
  const gap = rows.map(() => 28);
  const lanes = [...new Set(items.map((i) => i.box.lane))].sort((a, b) => a - b);
  const slot = (i: Item) => lanes.indexOf(i.box.lane);
  const tracks = new Map<string, Edge[]>();
  const padding = new Map(items.map((i) => [i, [0, 0]]));
  const sideways: Edge[] = [];
  for (const e of edges) {
    const { link, from, to } = e;
    const start = index(from), end = index(to);
    const rank = Math.min(start, end);
    const distance = Math.abs(end - start);
    const labels = [link.shape, link.label, link.tag].filter(Boolean).length;
    if (link.back || from === to || (distance && (link.role === "skip" || distance > 1))) {
      const row = rows[end]!;
      const lane = row.indexOf(to);
      const returns = !link.back && distance && edges.some((e) => e.link.back && e.to === from && e.from === to);
      const side = !distance && from !== to ? 1 : returns ? 1 :
        !link.back && rows[start]!.length > 1 && from.box.lane !== to.box.lane ? Math.sign(from.box.lane - to.box.lane) :
        row.length > 1 ? (lane < row.length / 2 ? -1 : 1) :
        group.outer ?? (link.back || from === to || from.box.lane > 0 ? 1 : -1);
      e.side = side;
      const key = (side > 0 && lane === row.length - 1 ? "outer" : to.box.lane) + ":" + side;
      if (!tracks.has(key)) tracks.set(key, []);
      tracks.get(key)!.push(e);
    } else if (!distance) sideways.push(e);
    else {
      const fan = Math.max(...["from", "to"].map((key) => edges.filter((other) =>
        !other.link.back && other.link.role !== "skip" && (key === "from" ? other.from === from : other.to === to)).length));
      const room = upright ? 25 + labels * 17 : Math.max(38, captionWidth(link) * (fan >= 3 ? 2 : 1) + 28);
      // At a frame boundary, leave room for both captions on the middle link of a fan.
      const step = upright && fan >= 3 && labels >= 2 && (from.inner || to.inner) ? 30 : 12;
      gap[rank] = Math.max(gap[rank]!, room + Math.min(6, fan - 1) * step);
    }
  }
  // Reserve only the gutter beside the lane being bypassed. Consecutive residuals can turn at the same rank.
  for (const list of tracks.values()) {
    const spans = list.map((e) => ({ from: index(e.from), to: index(e.to) }));
    const assigned = assignTracks(spans, -0.01);
    const offsets = [compact ? 10 : 14];
    if (pinned && upright && !compact && list.length > 1) offsets[0] += Math.max(...list.map((e) => captionWidth(e.link))) / 2;
    for (let i = 1; i < assigned.count; i++) {
      const space = list.filter((_, k) => assigned.tracks[k] === i);
      const extra = upright ? Math.max(0, ...space.map((e) => !compact || e.link.label && list.some((l) => l !== e && l.to === e.to && l.link.label) ? captionWidth(e.link) : 0)) : 0;
      offsets.push(offsets[i - 1]! + extra + (compact ? 10 : 12));
    }
    for (const [k, e] of list.entries()) {
      const { from, to } = spans[k]!;
      const side = e.side! < 0 ? 0 : 1;
      e.track = offsets[assigned.tracks[k]!]! + (e.from === e.to ? 8 : 0);
      if (e.link.back && e.link.label && items[0]!.box.depth) e.track += compact ? captionWidth(e.link) - 3 : captionWidth(e.link) + 8;
      for (const row of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) {
        const item = (from === to && e.from !== e.to || !pinned && side === 1 && rows[to]!.at(-1) === e.to) ? row.at(-1)! : row.find((i) => i.box.lane === e.to.box.lane) ?? (pinned ? undefined : row[0]);
        if (!item) continue;
        const space = padding.get(item)!;
        space[side] = Math.max(space[side], e.track + (pinned && !compact ? 12 : 4));
      }
    }
  }
  // Inside a narrow frame, a shape can otherwise be wider than the space on either side of a skip.
  if (upright && rows.every((row) => row.length === 1) && items[0]?.box.depth) {
    const side = group.outer === 1 ? 1 : 0;
    const skips = edges.filter((e) => e.link.role === "skip" && e.track !== undefined);
    const extra = Math.max(0, ...skips.map((e) => captionWidth(e.link)));
    if (extra) {
      const column = Math.max(...items.map((i) => across(i.box)));
      const inset = Math.max(...skips.map((e) => e.track!)) + extra + 9;
      for (const i of items) {
        const space = padding.get(i)!;
        space[side] = inset;
        space[1 - side] = Math.max(0, extra + 9 - column / 2);
      }
    }
  }
  const before = (i: Item) => padding.get(i)![0]!;
  const after = (i: Item) => padding.get(i)![1]!;
  const size = (i: Item) => before(i) + across(i.box) + after(i);
  // In a pinned grid, the lanes share a gutter. Count each track there once, on its own side.
  const columns = lanes.map((lane) => items.filter((i) => i.box.lane === lane));
  // A lone middle box can span the empty space between two columns.
  const widths = columns.map((column, j) => j && j < columns.length - 1 && column.every((i) => rows[index(i)]!.length === 1)
    ? 0 : Math.max(...column.map((i) => across(i.box))));
  const allowance = (side: (i: Item) => number) => columns.map((column, j) => !widths[j] ? 0 :
    Math.max(0, ...column.map((i) => side(i) - (widths[j]! - across(i.box)) / 2)));
  const left = allowance(before), right = allowance(after);
  const gutters: number[][] = rows.map((row) => row.map(() => compact ? 12 : 20));
  if (upright && !pinned && (!compact || items[0]?.box.depth)) for (const [r, row] of rows.entries()) {
    if (row.length < 2) continue;
    for (const [j, item] of row.entries()) {
      if (!j) continue;
      const need = (i: Item) => Math.max(0, ...edges.filter((e) => e.from === i && !e.track).map((e) => captionWidth(e.link)));
      const prev = row[j - 1]!;
      gutters[r]![j - 1] = Math.max(compact ? 12 : 20, need(prev) + need(item) + 24 - (across(prev.box) + across(item.box)) / 2);
    }
  }
  const common = lanes.map((_, j) => Math.max(compact ? 12 : 20, right[j]! + (left[j + 1] ?? 0)));
  if (pinned && upright && !compact) for (const e of edges) {
    const j = slot(e.from);
    if (j && j === slot(e.to) && !e.track) common[j - 1] = Math.max(common[j - 1]!, captionWidth(e.link) + 25 - widths[j]! / 2);
  }
  for (const { from, to, link } of sideways) {
    const row = rows[index(from)]!;
    const at = pinned ? slot : (i: Item) => row.indexOf(i);
    const lo = Math.min(at(from), at(to)), hi = Math.max(at(from), at(to));
    const gaps = pinned ? common : gutters[index(from)]!;
    const labels = [link.shape, link.label, link.tag].filter(Boolean).length;
    let needed = upright ? isWave(from.box) && from.box.aside?.below ? (compact ? 44 : 70) : captionWidth(link) + (compact ? 14 : 26) : labels * 17 + 24;
    if (link.broadcast) needed = from.inner ? needed + 26 : Math.max(70, needed - (compact ? 3 : 0));
    if (pinned) needed -= (widths[lo]! + widths[hi]! - across(from.box) - across(to.box)) / 2;
    for (let j = lo; j < hi; j++) {
      needed -= gaps[j]!;
      if (j > lo) needed -= pinned ? widths[j]! : size(row[j]!);
    }
    if (needed > 0) for (let j = lo; j < hi; j++) gaps[j] += needed / (hi - lo);
  }
  let span = left[0] ?? 0;
  const centers = widths.map((width, i) => {
    if (i) span += common[i - 1]!;
    span += width;
    return span - width / 2;
  });
  span += right.at(-1) ?? 0;
  const extent = rows.map((row, r) => row.reduce((n, i, j) => n + size(i) + (j ? gutters[r]![j - 1]! : 0), 0));
  const labelSpace = upright ? Math.max(...edges.filter((e) => e.track === undefined && e.from.box.rank !== e.to.box.rank)
    .map((e) => captionWidth(e.link) * 2 + 16), 0) : 0;
  const gridRow = (row: Item[]) => pinned && new Set(row.map(slot)).size === row.length;
  const breadth = Math.max(labelSpace, ...rows.map((row, r) => gridRow(row) ? Math.max(span, extent[r]!) : extent[r]!));
  const sizes = rows.map((row) => Math.max(...row.map((i) => along(i.box))));
  const length = sizes.reduce((n, size, i) => n + size + (i ? gap[i - 1]! : 0), 0);
  group.width = upright ? breadth : length;
  group.height = upright ? length : breadth;
  const positions = new Map<Item, number>();
  let at = 0;
  for (const [r, row] of rows.entries()) {
    const depth = sizes[r]!;
    let next = (breadth - extent[r]!) / 2;
    const grid = gridRow(row);
    for (const [j, item] of row.entries()) {
      const { box } = item;
      const x = grid && widths[slot(item)] ? (breadth - span) / 2 + centers[slot(item)]! - across(box) / 2 : next + before(item);
      const y = (reverse ? length - at - depth : at) + (depth - along(box)) / 2;
      positions.set(item, x);
      box.x = (upright ? x : y) + (box.repeatRight ? 0 : repeatSpace(box)) + (box.aside?.below ? asideWidth(box) / 2 : 0);
      box.y = (upright ? y : x) + (box.aside?.below ? 0 : asideHeight(box) / 2);
      if (upright && reverse && !pinned && box.open && row.length > 1) box.y += (depth - along(box)) / 2;
      if (upright && isJoin(box) && row.some((i) => i.box.aside?.below)) box.y = reverse ? length - at - depth : at;
      next += size(item) + gutters[r]![j]!;
    }
    at += depth + gap[r]!;
  }
  // Keep a short row over the columns it serves. Start at the widest row and work outward.
  if (!pinned) {
    const widest = extent.indexOf(Math.max(...extent));
    const center = (i: Item) => upright ? cx(i.box) : cy(i.box);
    for (const step of [1, -1]) for (let r = widest + step; rows[r]; r += step) {
      const row = rows[r]!;
      const neighbors = row.map((i) => [...new Set(edges.flatMap((e) => {
        if (e.link.back || e.link.role === "skip") return [];
        const other = e.from === i ? e.to : e.to === i ? e.from : undefined;
        return other && index(other) === r - step ? [other] : [];
      }))]);
      // Adjacent items move together when they share a consumer, and apart when they feed separate lanes.
      const limit = (breadth - extent[r]!) / 2;
      const shifts = row.map((item, j) => {
        const next = neighbors[j]!;
        if (!next.length) return 0;
        const peers = row.filter((_, k) => neighbors[k]!.some((p) => next.includes(p)));
        const mean = (items: Item[]) => items.reduce((n, i) => n + center(i), 0) / items.length;
        return Math.max(-limit, Math.min(limit, mean(next) - mean(peers)));
      });
      for (let j = 1; j < shifts.length; j++) {
        if (shifts[j]! < shifts[j - 1]!) {
          const x = neighbors[j]!.length ? shifts[j]! : shifts[j - 1]!;
          for (let k = j; k >= 0 && shifts[k]! >= x; k--) shifts[k] = x;
          shifts[j] = x;
        }
      }
      for (const [j, item] of row.entries()) {
        const shift = shifts[j]!;
        positions.set(item, positions.get(item)! + shift);
        if (upright) item.box.x += shift;
        else item.box.y += shift;
      }
    }
  }
  // Center paired signals between the two stacks, leaving the outside columns clear.
  if (upright && !pinned) for (const row of rows) {
    const signals = row.filter((i) => isWave(i.box) && i.box.aside?.below);
    if (signals.length !== 2 || row.length !== 4 || !isJoin(row[0]!.box) || !isJoin(row[3]!.box)) continue;
    const left = row[0]!.after[0], right = row[3]!.after[0];
    if (!left || !right) continue;
    let x = (cx(left.box) + cx(right.box) - size(signals[0]!) - size(signals[1]!) - 12) / 2;
    for (const signal of signals) {
      positions.set(signal, x);
      signal.box.x = x + asideWidth(signal.box) / 2;
      x += size(signal) + 12;
    }
  }
  // Center an exposed stem on the actual child it meets, including a frame with a skip gutter.
  if (upright) for (const e of edges) {
    if (e.track !== undefined || e.from.box.rank === e.to.box.rank) continue;
    for (const [item, neighbor, id] of [[e.from, e.to, e.link.to], [e.to, e.from, e.link.from]] as const) {
      const b = item.box;
      if (item.inner || b.aside || b.repeat || (pinned && b.family !== "ends") || item.after.length > 1 && item === e.from
        || item.before.length > 1 && item === e.to && !isJoin(b)) continue;
      const row = rows[index(item)]!, j = row.indexOf(item);
      const child = neighbor.inner?.rows.flat().find((i) => i.box.id === id)?.box;
      if (neighbor.inner && !child || (!child && !isJoin(b) && !isJoin(neighbor.box) && b.family !== "ends" && b.block.kind !== "softmax"
        && !(item === e.to && row.length === 1 && neighbor.after.length === 1 && neighbor.box.block.kind === "norm"))) continue;
      const center = cx(neighbor.box) + (child ? cx(child) - neighbor.inner!.width / 2 : 0);
      const x = center - b.width / 2;
      const min = j ? positions.get(row[j - 1]!)! + across(row[j - 1]!.box) + 8 : 0;
      const max = row[j + 1] ? positions.get(row[j + 1]!)! - 8 : breadth;
      if (neighbor.box.aside || (isJoin(neighbor.box) && neighbor.before.length > 1)) continue;
      // The two arms of a fork can move together to keep the next column straight.
      if (x < min && j === 1 && row.length === 2 && b.block.kind === "softmax" && item === e.from && !pinned) {
        const other = row[0]!;
        const next = other.box.x + x - b.x;
        if (other.inner || next < before(other) || other.before[0] !== item.before[0]) continue;
        other.box.x = next;
        positions.set(other, next);
      } else if (x < min || x + b.width > max) continue;
      if (pinned && neighbor.inner && x < neighbor.box.x + neighbor.box.titleWidth && item === e.to && reverse) neighbor.box.titleRight = true;
      b.x = x;
      if (pinned && neighbor.inner && b.family === "ends") {
        b.y = (item === e.to) === reverse ? neighbor.box.y - b.height - 42 : bottom(neighbor.box) + 42;
      }
      positions.set(item, x);
    }
  }
  for (const e of edges) if (e.track !== undefined) {
    const a = index(e.from), b = index(e.to);
    const outer = !pinned && e.side! > 0 && (rows[b]!.at(-1) === e.to || edges.some((l) => l.link.back && l.from === e.to && l.to === e.from));
    const band = rows.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap((row) =>
      outer ? row.at(-1)! : row.find((i) => i.box.lane === e.to.box.lane) ?? (pinned ? [] : row[0]!));
    if (a === b) band.push(e.from, e.to);
    if (e.link.role === "skip" && rows.every((row) => row.length === 1)) band.push(...items);
    const edge = e.side! < 0 ? Math.min(...band.map((i) => positions.get(i)!)) :
      Math.max(...band.map((i) => positions.get(i)! + across(i.box)));
    e.track = edge + e.side! * e.track;
  }
}

const touches = (a: Bounds, b: Bounds, pad = 0) =>
  a.x < right(b) + pad && b.x < right(a) + pad && a.y < bottom(b) + pad && b.y < bottom(a) + pad;
const segment = (a: Point, b: Point): Bounds => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
});

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
function simplify(points: Point[]): Point[] {
  const path: Point[] = [];
  for (const point of points) {
    const a = path.at(-2), b = path.at(-1);
    const p = { ...point };
    if (b) {
      if (near(b.x, p.x)) p.x = b.x;
      if (near(b.y, p.y)) p.y = b.y;
      if (b.x === p.x && b.y === p.y) continue;
      if (a && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) path.pop();
    }
    path.push(p);
  }
  return path;
}

/** Try the preferred elbows first. For recessed ports, search the clear strips along every obstacle edge. */
function connect(a: Point, b: Point, obstacles: Bounds[], upright: boolean, bend = 0, shafts: Bounds[] = [], pad = 2): Point[] {
  const turns = (at: number, verticalFirst: boolean) => verticalFirst
    ? [a, { x: a.x, y: at }, { x: b.x, y: at }, b]
    : [a, { x: at, y: a.y }, { x: at, y: b.y }, b];
  const mid = upright ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
  const room = Math.abs(upright ? b.y - a.y : b.x - a.x) / 2;
  const direct = turns(mid + Math.min(room, Math.max(-room, bend)), upright);
  const clear = (p: Point, q: Point) => {
    const line = segment(p, q);
    return !obstacles.some((r) => touches(line, r, pad)) && !shafts.some((r) =>
      (line.width && r.width || line.height && r.height) && touches(line, r, 4));
  };
  const fits = (path: Point[]) => path.slice(1).every((p, i) => clear(path[i]!, p));
  if (fits(direct)) return direct;
  const coords = (x: boolean) => {
    const start = x ? a.x : a.y, finish = x ? b.x : b.y;
    const distance = (n: number) => Math.abs(n - start) + Math.abs(n - finish);
    const space = pad ? 5 : 0.5;
    const area = segment(a, b);
    const edges = [...obstacles, ...shafts].filter((r) => !pad || touches(area, r, 45)).flatMap((r) => x ? [r.x - space, right(r) + space] : [r.y - space, bottom(r) + space]);
    return [...new Set([start, finish, ...edges])].sort((p, q) => distance(p) - distance(q));
  };
  const xs = coords(true), ys = coords(false);
  for (const verticalFirst of [upright, !upright]) {
    for (const n of verticalFirst ? ys : xs) {
      const path = turns(n, verticalFirst);
      if (fits(path)) return path;
    }
  }
  // Scan a row or column up to its first obstruction. Breadth first minimizes the number of turns.
  xs.sort((x, y) => x - y);
  ys.sort((x, y) => x - y);
  const queue = [{ p: a, prev: -1 }];
  const seen = new Set<number>();
  // Every point on one clear stretch sees the same neighbors. Scan it only once per axis.
  const scanned = [new Set<number>(), new Set<number>()] as const;
  const cell = (p: Point) => ys.indexOf(p.y) * xs.length + xs.indexOf(p.x);
  for (let i = 0; i < queue.length; i++) {
    const { p } = queue[i]!;
    for (const horizontal of [true, false]) {
      const strip = scanned[horizontal ? 0 : 1];
      if (strip.has(cell(p))) continue;
      strip.add(cell(p));
      const axis = horizontal ? xs : ys;
      for (const step of [-1, 1]) for (let j = axis.indexOf(horizontal ? p.x : p.y) + step; j >= 0 && j < axis.length; j += step) {
        const q = horizontal ? { x: xs[j]!, y: p.y } : { x: p.x, y: ys[j]! };
        if (!clear(p, q)) break;
        if (q.x === b.x && q.y === b.y) {
          const path = [b];
          for (let k = i; k >= 0; k = queue[k]!.prev) path.push(queue[k]!.p);
          return path.reverse();
        }
        const id = cell(q);
        strip.add(id);
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push({ p: q, prev: i });
      }
    }
  }
  return [];
}

type Port = {
  box: NetBox; upright: boolean; sign: number; other: number; offset: number; bend: number;
  lone: boolean; input: boolean; bus?: boolean; trunk?: boolean;
};
function end(port: Port, distance = 0): Point {
  const { box, upright, sign, offset } = port;
  const radius = box.width / 2;
  const extent = isJoin(box) || isWave(box) ? Math.sqrt(Math.max(0, radius ** 2 - offset ** 2)) :
    (upright ? box.height : box.width) / 2 + (sign > 0 ? stack(box) : 0);
  return upright
    ? { x: cx(box) + offset, y: cy(box) + sign * (extent + distance) }
    : { x: cx(box) + sign * (extent + distance), y: cy(box) + offset };
}

function route(levels: Level[], boxes: Map<string, NetBox>, obstacles: Bounds[], borders: Bounds[]): void {
  // Copies thicken a frame edge. Only parallel runs compete with that edge.
  const shafts = borders.map((r) => r.width > r.height ? { ...r, height: 0 } : { ...r, width: 0 });
  const outgoing = new Map<NetBox, Bounds[]>();
  const frames = [...boxes.values()].filter((b) => b.open);
  const inside = (b: NetBox, f: NetBox): boolean => b === f || !!b.block.parent && inside(boxes.get(b.block.parent)!, f);
  const solidsOnly = [...obstacles];
  const ports = new Map<string, Port[]>();
  function port(box: NetBox, upright: boolean, sign: number, other: NetBox, input: boolean): Port {
    if (box.aside && box.aside.below === upright && sign > 0) {
      upright = !upright;
      sign = (upright ? cy(other) - cy(box) : cx(other) - cx(box)) < 0 ? -1 : 1;
    }
    const key = `${box.id}:${upright}:${sign}`;
    const p: Port = { box, upright, sign, input, other: upright ? cx(other) : cy(other), offset: 0, bend: 0, lone: false };
    if (!ports.has(key)) ports.set(key, []);
    ports.get(key)!.push(p);
    return p;
  }
  const routes = levels.flatMap((group) => group.edges.map(({ from, to, link, track }) => {
    const a = boxes.get(link.from)!, b = boxes.get(link.to)!;
    const along = vertical(group.flow);
    const upright = track !== undefined || from.box.rank === to.box.rank ? !along : along;
    const center = upright ? cy : cx;
    const sign = Math.sign(center(to.box) - center(from.box)) || 1;
    const side = (box: NetBox) => track! < center(box) ? -1 : 1;
    const branch = track !== undefined && along && !link.back && (link.role ?? "data") === "data" && isJoin(b) && Math.abs(cx(a) - cx(b)) > 40;
    const start = branch ? port(a, true, Math.sign(cy(b) - cy(a)), b, false)
      : port(a, upright, track === undefined ? sign : side(a), b, false);
    if (link.back) start.other = 2 * (upright ? cx(a) : cy(a)) - start.other;
    const broadcast = link.broadcast && !upright && b.depth > to.box.depth + 1;
    const finish = broadcast ? port(b, true, group.flow === "up" ? 1 : -1, a, true)
      : port(b, upright, track === undefined ? -sign : side(b), a, true);
    if (broadcast) track = (right(from.box) + to.box.x) / 2;
    if (link.back) finish.other = 2 * (upright ? cx(b) : cy(b)) - finish.other;
    if (upright && from.inner && to.inner && from.inner.flow === to.inner.flow && !vertical(to.inner.flow)) {
      const top = cy(a) < cy(b) ? from.box : to.box;
      const low = top === from.box ? to.box : from.box;
      start.bend = (bottom(top) + low.y - cy(a) - cy(b)) / 2;
    }
    return { link, start, finish, track: branch ? cx(a) : track, along, broadcast };
  }));
  for (const group of ports.values()) {
    group.sort((a, b) => a.other - b.other);
    const first = group[0]!;
    const center = first.upright ? cx(first.box) : cy(first.box);
    const side = first.other > center ? 1 : -1;
    const together = group.every((p) => (p.other - center) * side > 0);
    const circular = isJoin(first.box) || isWave(first.box);
    const inputs = group.filter((p) => p.input);
    const bus = circular && group.length > 3 && inputs.length >= 2;
    const slots = bus ? group.filter((p) => !p.input || p === inputs[0]) : group;
    for (const [i, p] of group.entries()) {
      const span = (p.upright ? p.box.width : p.box.height) - 14;
      const index = slots.indexOf(bus && p.input ? inputs[0]! : p) - (slots.length - 1) / 2;
      p.lone = group.length === 1;
      p.trunk = bus && p === inputs[Math.floor(inputs.length / 2)];
      p.bus = bus && p.input && !p.trunk;
      const gaps = Math.max(1, slots.length - 1);
      p.offset = index * (circular ? Math.min(12, 18 / gaps) : Math.min(26, span / gaps));
      if (!bus && !p.lone) p.bend = (together ? -side : -1) * p.sign * index * Math.min(14, 30 / group.length);
      if (p.box.open && !p.upright && p.box.repeat && (p.sign > 0) === p.box.repeatRight) {
        const step = Math.min(26, (span - 32) / (2 * Math.max(1, Math.floor(gaps / 2))));
        p.offset = (index < 0 ? -1 : 1) * (16 + Math.floor(Math.abs(index)) * step);
      }
    }
  }
  const safe = (p: Port, n: number) => {
    const line = segment(end(p), end(p, n));
    return !obstacles.some((o) => touches(line, o, 0.01) && !touches(segment(end(p), end(p)), o, 0.01));
  };
  for (const { start, finish } of routes) {
    const displacement = start.upright ? end(start).x - end(finish).x : end(start).y - end(finish).y;
    const maySnap = (p: Port) => p.lone && !p.offset && !isJoin(p.box) && !isWave(p.box);
    if (start.upright === finish.upright) {
      const room = (p: Port) => Math.min(18, (p.upright ? p.box.width : p.box.height) / 2 - 8);
      if (maySnap(finish) && Math.abs(displacement) <= (start.lone ? room(finish) : 5)) finish.offset = displacement;
      else if (maySnap(start) && Math.abs(displacement) <= (finish.lone || start.box.depth > finish.box.depth ? room(start) : 5)) start.offset = -displacement;
    }
  }
  // A link crossing a frame must leave room for the tips of links inside it, even those drawn later.
  const tips = routes.flatMap(({ finish }) => finish.bus ? [] : [segment(end(finish), end(finish, 9))]);
  // In a dense layer, thousands of shafts can share a gutter. Prefer a direct elbow
  // through empty space over searching every pair of shaft edges for a private lane.
  const dense = routes.length > 500;
  for (const { link, start, finish, track, along, broadcast } of routes) {
    if (dense && track === undefined && !frames.length && !finish.bus && !finish.trunk && start.upright === along && finish.upright === along) {
      const a = end(start, 10), b = end(finish, 10);
      const area = segment(a, b);
      if (Math.abs(along ? a.y - b.y : a.x - b.x) >= 8 && !solidsOnly.some((r) => touches(area, r, 2))) {
        const path = connect(a, b, [], along, start.bend + finish.bend);
        link.points = simplify([end(start), ...path, end(finish)]);
        for (let i = 1; i < link.points.length; i++) shafts.push(segment(link.points[i - 1]!, link.points[i]!));
        const head = arrow(link);
        if (head) obstacles.push(head);
        continue;
      }
    }
    const reserved = tips.filter((r) => !touches(r, segment(end(finish), end(finish)), 0.01));
    const unrelated = frames.filter((f) => !inside(start.box, f) && !inside(finish.box, f));
    const walls = [...unrelated, ...obstacles];
    const clearOfTips = [...walls, ...reserved];
    const stub = (p: Port) => {
      // The middle branch of a circular fan must turn farther out than either neighbor.
      if (p === start && isJoin(p.box) && !p.lone && !p.offset && p.upright === along && safe(p, 32)) return end(p, 14);
      // Turn a return halfway across a narrow gutter, clear of the neighboring block.
      if (p === start && link.role === "update" && !p.upright && safe(p, 6) && !safe(p, 12)) return end(p, 6);
      for (const n of [8, 6, 4, 3]) if (safe(p, n) && !obstacles.some((o) => touches(segment(end(p, n), end(p, n)), o, 2))) return end(p, n);
      return end(p, 8);
    };
    // Leave six units for a rounded elbow behind the point where the bus meets its arrow.
    const a = stub(start);
    const reach = finish.bus ? 13 : finish.trunk ? 19 : 0;
    const b = reach && safe(finish, reach) ? end(finish, reach) : stub(finish);
    const onTrack = (p: Point) => along ? { x: track!, y: p.y } : { x: p.x, y: track! };
    let path: Point[] = [];
    if (track !== undefined) {
      const first = onTrack(a), last = onTrack(b);
      if (broadcast) {
        first.x = last.x = track - start.offset;
        last.y += finish.sign * (24 + start.offset / 2);
      }
      if (![first, last].some((p) => obstacles.some((o) => touches(segment(p, p), o, 2)))) {
        const parts = [connect(a, first, clearOfTips, !along, 0, shafts), connect(first, last, clearOfTips, along, 0, shafts), connect(last, b, clearOfTips, !along, 0, shafts)];
        if (parts.every((part) => part.length)) path = parts.flat();
      }
    }
    const bend = start.bend + finish.bend;
    // If a title splits a fan, keep the branches in port order around it.
    const siblings = outgoing.get(start.box) ?? [];
    if (!path.length && !finish.bus && !finish.trunk) {
      const avoid = !start.lone && siblings.length ? [...clearOfTips, ...siblings] : clearOfTips;
      path = connect(a, b, avoid, start.upright, bend, shafts);
    }
    if (!path.length) path = connect(a, b, clearOfTips, start.upright, bend, finish.bus || finish.trunk ? borders : shafts);
    if (!path.length) path = connect(a, b, walls, start.upright, bend, shafts);
    if (!path.length) path = connect(a, b, walls, start.upright, bend, borders);
    if (!path.length) path = connect(a, b, [...unrelated, ...solidsOnly], start.upright, bend, borders, 0);
    if (!path.length) throw new Error(`No clear path for link "${link.id}".`);
    if (finish.bus) link.bus = true;
    link.points = simplify([end(start), ...path, ...(link.bus ? [] : [end(finish)])]);
    const lines = link.points.slice(1).map((p, i) => segment(link.points[i]!, p));
    shafts.push(...lines);
    siblings.push(...lines);
    outgoing.set(start.box, siblings);
    const head = arrow(link);
    if (head) obstacles.push(head);
  }
}

/** The tip and the marks across the shaft take space even where the line itself has no width. */
export function arrow(link: NetRoute): Bounds | undefined {
  if (link.bus || link.points.length < 2) return;
  const a = link.points.at(-2)!, b = link.points.at(-1)!;
  return near(a.x, b.x)
    ? { x: b.x - 4, y: b.y - (b.y > a.y ? 8 : 0), width: 8, height: 8 }
    : { x: b.x - (b.x > a.x ? 8 : 0), y: b.y - 4, width: 8, height: 8 };
}

function marks(links: NetRoute[], obstacles: Bounds[], frames: NetBox[]): Bounds[] {
  const shafts = links.flatMap((link) => link.points.slice(1).map((p, i) => ({ link, rect: segment(link.points[i]!, p) })));
  const used = links.flatMap((link) => arrow(link) ?? []);
  for (const link of links) {
    if (!link.stopGradient && !link.broadcast) continue;
    const { points } = link;
    const lines = points.slice(1).map((p, i) => ({ a: points[i]!, b: p, length: Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y) }));
    let score = Infinity;
    for (const { a, b, length } of lines) {
      const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const mark = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle };
        const rect = markBounds({ ...link, mark })!;
        let cost = -Math.min(100, length) + Math.abs(f - 0.5) * 50;
        if (link.broadcast && frames.some((b) => touches(rect, b))) cost += 105;
        if (Math.min(f, 1 - f) * length < (link.broadcast && link.stopGradient ? 15 : 7)) cost += 110;
        if (shafts.some((s) => s.link !== link && touches(s.rect, rect, 1))) cost += 200;
        if ([...obstacles, ...used].some((o) => touches(o, rect, 1))) cost += 400;
        if (cost < score) {
          score = cost;
          link.mark = mark;
        }
      }
    }
    if (link.mark) used.push(markBounds(link)!);
  }
  return used;
}
export function markBounds(link: NetRoute): Bounds | undefined {
  if (!link.mark) return;
  const { x, y, angle } = link.mark;
  const both = link.broadcast && link.stopGradient;
  const w = both && angle % 180 === 0 ? 28 : 12;
  const h = both && angle % 180 !== 0 ? 28 : 12;
  return { x: x - w / 2, y: y - h / 2, width: w, height: h };
}

/** Try both sides of every segment. Prefer a label near the tip and a shape near the middle. */
function captions(links: NetRoute[], obstacles: Bounds[], frames: NetBox[], width: number): void {
  const segments = (link: NetRoute) => link.points.slice(1).map((p, i) => segment(link.points[i]!, p));
  const shafts = links.flatMap((link) => segments(link).map((line) => ({ line, link })));
  const used = [...obstacles, ...shafts.map((s) => s.line)];
  const clear = (r: Bounds) => !used.some((b) => touches(r, b, 1.5));
  for (const link of links) {
    const lines = segments(link);
    const target = link.points.at(-1)!;
    if (!lines.length) continue;
    const crossing = frames.filter((b) => touches(b, segment(target, target), 1) !== touches(b, segment(link.points[0]!, link.points[0]!), 1));
    for (const kind of ["label", "shape", "tag"] as const) {
      const value = kind === "shape" ? shapeText(link) : link[kind];
      if (!value) continue;
      const size = kind === "tag" ? 9.5 : DETAIL_SIZE;
      const face = kind === "shape" ? "mono" : "bold";
      const text = fitText(value, 220, size, face);
      const h = kind === "tag" ? 15 : 13;
      let choice: (Bounds & { rotate?: boolean }) | undefined, best = Infinity;
      const w = netWidth(text, size, face) + (kind === "tag" ? 12 : 4);
      const label = kind === "label";
      for (const line of lines) {
        const vertical = near(line.width, 0);
        const center = vertical ? cy(line) : cx(line);
        const span = (vertical ? line.height : line.width) / 2;
        const inset = vertical ? h / 2 : w / 2;
        const tip = vertical ? target.y : target.x;
        const start = label ? center + Math.sign(tip - center) * Math.max(0, span - inset - 7) : center;
        for (let d = 0; d <= span * 2 + inset; d += 4) for (const sign of d ? [-1, 1] : [1]) {
          const pos = start + sign * d;
          if (Math.abs(pos - center) > span + inset / 2) continue;
          for (const distance of [5, 9, 13, 3]) for (const side of [1, -1]) {
            const x = vertical ? line.x + (side > 0 ? distance : -distance - w) : pos - w / 2;
            const y = vertical ? pos - h / 2 : line.y + (side > 0 ? -h - distance : distance);
            const r = { x, y, width: w, height: h };
            const gap = Math.hypot(Math.max(0, x - target.x, target.x - right(r)), Math.max(0, y - target.y, target.y - bottom(r)));
            let cost = label ? gap + Math.hypot(cx(r) - target.x, cy(r) - target.y) / 4 :
              d * 25 / Math.max(span, 25) - (link.back ? span : Math.min(400, span)) / 3;
            cost += (distance === 3 ? 22 : distance * 2) + Math.max(0, inset + Math.abs(pos - center) - span) * 2;
            if (x < 8 || right(r) > width - 8) cost += link.compact ? label ? 45 : 650 : 16;
            if (link.back && vertical && span > 200 && !label && link.compact) cost -= span / 6;
            if (vertical && link.role === "skip" && side * (line.x - target.x) < 0) cost += 24;
            if (vertical && !label && span > 150 && !link.back && pos < center + span / 3) cost += 18;
            if (!label && link.back && vertical) cost -= span / 6;
            if (!label && crossing.some((b) => touches(r, b))) cost += 65;
            if (cost >= best || !clear(r)) continue;
            const leader = segment({ x: cx(r), y: cy(r) }, vertical ? { x: line.x, y: pos } : { x: pos, y: line.y });
            if (shafts.some((s) => s.link !== link && touches(leader, s.line, 0.01))) continue;
            if (shafts.some((s) => s.link !== link && touches(r, s.line, distance + 0.5))) cost += 120;
            if (cost < best) {
              best = cost;
              choice = r;
            }
          }
        }
      }
      // A narrow margin can fit a tall caption along the shaft when there is no room across it.
      if (kind === "shape" && (!choice || (link.back && link.compact))) for (const line of lines) {
        if (line.height < w + 12 || (choice && (line.height < 200 || Math.abs(line.x - choice.x) <= 14 && near(choice.width, w)))) continue;
        for (const side of [1, -1]) {
          const r = { x: line.x + (side > 0 ? 5 : -5 - h), y: cy(line) - w / 2, width: h, height: w, rotate: true };
          if (clear(r) && !shafts.some((s) => s.link !== link && touches(r, s.line, 5))) {
            choice = r;
            break;
          }
        }
      }
      if (!choice) continue;
      used.push(choice);
      link.captions.push({ ...choice, text, kind });
    }
  }
}

export function solids(box: NetBox): Bounds[] {
  const size = isWave(box) || isJoin(box) ? 0 : stack(box);
  const bounds: Bounds = box.open
    ? { x: box.titleRight ? right(box) - box.titleWidth : box.x, y: box.y + 2, height: box.header - 3, width: box.titleWidth }
    : { x: box.x, y: box.y, width: box.width + size, height: box.height + size };
  const label = repeatLabel(box), aside = annotation(box);
  const dot = box.open && box.weighted ? [{ x: right(box) - 10, y: box.y + 4, width: 6, height: 6 }] : [];
  return [bounds, ...dot, ...(label ? [label] : []), ...(aside ? [aside] : [])];
}

export function layoutNet(net: Net, options: NetLayoutOptions = {}): NetLayout {
  const layout = drawLayout(net, options, false);
  if (options.layout === "wide" || layout.width === PICTURE_WIDTH) return layout;
  // Save the spaces around dimension separators before asking for a wider phone picture.
  const compact = drawLayout(net, options, true);
  return compact.width < layout.width ? compact : layout;
}

function drawLayout(net: Net, options: NetLayoutOptions, compact: boolean): NetLayout {
  const { root, links, levels } = hierarchy(net, options);
  if (compact) for (const link of links) link.compact = true;
  for (const group of [...levels].reverse()) pack(group, compact);
  const boxes: NetBox[] = [], frames: NetBox[] = [];
  const width = Math.max(PICTURE_WIDTH, root.width + 20);
  function place(group: Level, x: number, y: number): void {
    for (const edge of group.edges) if (edge.track !== undefined) edge.track += vertical(group.flow) ? x : y;
    for (const { box, inner } of group.rows.flat()) {
      box.x += x;
      box.y += y;
      if (inner) {
        frames.push(box);
        place(inner, box.x + (box.width - inner.width) / 2, box.y + box.header + box.inset);
      } else boxes.push(box);
    }
  }
  place(root, (width - root.width) / 2, 12);
  const byId = new Map([...boxes, ...frames].map((b) => [b.id, b]));
  for (const link of links) {
    const b = byId.get(link.to)!;
    const frame = b.block.parent && byId.get(b.block.parent);
    if (frame && frame.block.flow === "right" && !link.back && byId.get(link.from)?.block.parent !== frame.id
      && cx(b) < frame.x + frame.titleWidth && !frame.weighted && !frame.params) frame.titleRight = true;
  }
  const obstacles = [...boxes, ...frames].flatMap(solids);
  const borders = frames.flatMap((b) => [
    { x: right(b), y: b.y, width: stack(b), height: b.height + stack(b) },
    { x: b.x, y: bottom(b), width: b.width + stack(b), height: stack(b) },
    segment(b, { x: right(b), y: b.y }), segment(b, { x: b.x, y: bottom(b) }),
  ]);
  route(levels, byId, [...obstacles], borders);
  const copies = boxes.filter((b) => stack(b) && (isWave(b) || isJoin(b)))
    .map((b) => ({ x: b.x, y: b.y, width: b.width + stack(b), height: b.height + stack(b) }));
  const symbols = marks(links, [...obstacles, ...borders, ...copies], frames);
  captions(links, [...obstacles, ...borders, ...copies, ...symbols], frames, width);
  const bounds = [...links.flatMap((l) => l.captions), ...symbols, ...links.flatMap((l) => l.points.map((p) => segment(p, p)))];
  let dx = Math.max(0, ...bounds.map((r) => 8 - r.x));
  const dy = Math.max(0, ...bounds.map((r) => 8 - r.y));
  let w = Math.max(width, ...bounds.map((r) => right(r) + 8)) + dx;
  if (compact && w > PICTURE_WIDTH) {
    // Use the spare margin on the opposite side before widening the page.
    const ink = [...bounds, ...boxes, ...frames, ...obstacles, ...copies];
    const min = Math.min(...ink.map((r) => r.x)), max = Math.max(...ink.map(right));
    w = Math.max(PICTURE_WIDTH, max - min + 16);
    dx = (w - min - max) / 2;
  }
  const h = Math.max(root.height + 24, ...bounds.map((r) => bottom(r) + 8)) + dy;
  if (dx || dy) {
    for (const p of [...boxes, ...frames, ...bounds, ...links.flatMap((l) => l.points), ...links.flatMap((l) => l.mark ?? [])]) {
      p.x += dx;
      p.y += dy;
    }
  }
  return { width: Math.ceil(w), height: Math.ceil(h), flow: root.flow, boxes, frames, links };
}
