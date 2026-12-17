/** Rank one level at a time. A link belongs to the first level that can see both ends. */
import { PICTURE_WIDTH, textWidth, truncate, wrap, type Color } from "../picture/svg.js";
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
  name: string;
  params: string;
  repeat: string;
  badge: string;
  tag: string;
  extra: string[];
  header: number;
};
export type NetRoute = Link & {
  ids: string[];
  points: Point[];
  tag: string;
  captions: (Bounds & { kind: "shape" | "label" | "tag"; text: string })[];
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
  embedding: "loop-3", attention: "gate", layers: "check", normalization: "warning",
  activation: "ok", sampling: "loop-0", pipeline: "loop-1",
  ends: "ink-3", join: "ink-3", shape: "ink-3", math: "ink-3", plain: "ink-3",
};

export const familyOf = (b: Block): Family => typeof b.kind === "string" ? BLOCK_FAMILY[b.kind] : "plain";
export const nameOf = (b: Block): string => b.name || (typeof b.kind === "string" ? BLOCK_LABEL[b.kind] : b.kind.custom);
export const wave = (b: Block): boolean => b.kind === "positional-encoding" && (b.params?.type ?? "sinusoidal") === "sinusoidal";
export const paramsOf = (b: Block, show = (s: string) => s): string =>
  Object.entries(b.params ?? {}).map(([key, value]) => value === true ? key : `${key} = ${show(String(value))}`).join(" · ");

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
function substitution(net: Net, concrete?: boolean): (s: string) => string {
  const values = new Map(net.symbols?.filter((s) => s.name && s.value !== undefined).map((s) => [s.name, s.value!]));
  if (!concrete || !values.size) return (s) => s;
  const names = [...values.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.join("|")})(?![\\p{L}\\p{N}_])`, "gu");
  return (s) => values.get(s) ?? s.replace(pattern, (name) => values.get(name)!);
}

type Level = { flow: NetFlow; rows: Item[][]; edges: Edge[]; width: number; height: number };
type Item = { box: NetBox; inner?: Level; order: number; before: Item[]; after: Item[]; outside: Item[] };
type Edge = { from: Item; to: Item; link: NetRoute; track?: number };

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
  for (const { box, before } of order.reverse()) box.rank = box.block.place?.rank ?? Math.max(0, ...before.map((p) => p.box.rank + 1));

  const ranks = new Map<number, Item[]>();
  for (const item of items) {
    const { box, before, after } = item;
    if (!before.length && box.block.place?.rank === undefined) {
      const targets = after.length ? after : edges.filter((e) => e.from === item && !e.link.back).map((e) => e.to);
      if (targets.length) box.rank = Math.max(0, Math.min(...targets.map((t) => t.box.rank)) - 1);
    }
    if (!ranks.has(box.rank)) ranks.set(box.rank, []);
    ranks.get(box.rank)!.push(item);
  }
  const rows = [...ranks].sort(([a], [b]) => a - b).map(([, row]) => row);
  rows.forEach(lanes);
  // A crossing link can order the entries to a frame even if nothing inside feeds them.
  for (let sweep = 0; sweep < 2; sweep++) {
    for (const down of [true, false]) {
      for (const row of down ? rows : [...rows].reverse()) {
        const center = (i: Item) => average(down ? i.before : i.after, average(i.outside, i.box.lane));
        row.sort((a, b) => center(a) - center(b) || a.order - b.order);
        lanes(row);
      }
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
          x: 0, y: 0, width: 0, height: 0, header: 0, family: familyOf(block), name: nameOf(block),
          params: paramsOf(block, show), repeat: show(String(block.repeat ?? "")),
          badge: badges.get(block.weights ?? "") ?? "", tag: tag(block.paths),
          extra: [options.formulas && block.formula, options.notes && block.note].filter((s): s is string => !!s),
        };
        const item: Item = { box, inner, order: items.length, before: [], after: [], outside: [] };
        items.push(item);
        path = [...chain, item];
      }
      chains.set(id, path);
      if (inside) build(id, inner ?? group, path, hidden || !open);
    }
  }
  build(undefined, root, []);

  const pairs = new Map<string, Link[]>();
  for (const link of net.links) {
    const from = chains.get(link.from)?.at(-1);
    const to = chains.get(link.to)?.at(-1);
    if (!from || !to || from === to) continue;
    const key = `${from.box.id}:${to.box.id}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key)!.push(link);
  }
  const links: NetRoute[] = [];
  for (const list of pairs.values()) {
    const first = list[0]!;
    const a = chains.get(first.from)!;
    const b = chains.get(first.to)!;
    const k = siblingDepth(a, b);
    const from = a[k], to = b[k];
    if (!from || !to) continue;
    const paths = list.some((l) => !l.paths) ? undefined : [...new Set(list.flatMap((l) => l.paths!))];
    const joined = (key: "label" | "shape") => [...new Set(list.map((l) => l[key]).filter(Boolean))].join(", ");
    // A condition folded onto a data link must not remove that data dependency.
    const link: NetRoute = {
      ...(list.find(ranked) ?? first), id: first.id, from: a.at(-1)!.box.id, to: b.at(-1)!.box.id, ids: list.map((l) => l.id),
      paths, tag: tag(paths), points: [], captions: [], label: joined("label"), shape: show(joined("shape")),
      stopGradient: list.some((l) => l.stopGradient),
    };
    links.push(link);
    (k ? a[k - 1]!.inner! : root).edges.push({ from, to, link });
    for (const inside of a.slice(k + 1)) inside.outside.push(to);
    for (const inside of b.slice(k + 1)) inside.outside.push(from);
  }
  for (const [group, items] of levels) group.rows = rank(items, group.edges);
  return { root, links, levels: [...levels.keys()] };
}

export function readingOrder(net: Net): NetBox[] {
  const result: NetBox[] = [];
  function visit(level: Level): void {
    for (const item of level.rows.flat()) {
      result.push(item.box);
      if (item.inner) visit(item.inner);
    }
  }
  visit(hierarchy(net, { open: "all" }).root);
  return result;
}

export const NAME_SIZE = 10.8;
export const DETAIL_SIZE = 10.2;
const nameWidth = (s: string) => textWidth(s, NAME_SIZE, "bold");
const monoWidth = (s: string) => textWidth(s, DETAIL_SIZE, "mono");
const pillWidth = (s: string) => s ? textWidth(s, 9.6, "bold") + 14 : 0;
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

function measure({ box, inner }: Item): void {
  const { block, family, params, inside, badge } = box;
  const short = ["shape", "math", "activation", "ends"].includes(family) && !inside;
  const plain = family === "ends" && block.kind !== "state" && !inside;
  box.repeat = truncate(box.repeat, 60, NAME_SIZE, "bold");
  box.tag = truncate(box.tag, 145, 9.6, "bold");
  const details = pillWidth(box.tag) + pillWidth(badge) + (block.frozen ? 15 : 0)
    + (!inner && inside ? nameWidth(`${inside} inside`) + 15 : 0)
    + (!inner && box.repeat ? nameWidth("× " + box.repeat) + 6 : 0);
  const title = isJoin(box) ? 24 : nameWidth(box.name) + nameInset(box) + (hasWeights(block) ? 4 : 0) + 13;
  box.width = Math.ceil(Math.max(
    isJoin(box) ? 24 : short ? 36 : 102, details + 12, inner ? inner.width + 20 : 0,
    Math.min(298, Math.max(title, monoWidth(params) + 18, ...box.extra.map((s) => monoWidth(s) + 18))),
  ));
  box.extra = box.extra.flatMap((s) => wrap(s, box.width - 16, DETAIL_SIZE, Infinity, "mono"));
  const line = isJoin(box) || plain ? 24 : short ? 27 : 34;
  box.header = line + (params ? 15 : 0) + (footer(box) ? 19 : 0) + box.extra.length * 14;
  box.height = box.header + (inner ? inner.height + 23 : 0);
}

const captionWidth = (link: NetRoute) => Math.min(220, Math.max(
  monoWidth(link.shape ?? ""), textWidth(link.label ?? "", DETAIL_SIZE, "bold"), pillWidth(link.tag),
));

/** Coordinates here are along and across the flow. Only the outermost level has a minimum width. */
function pack(group: Level): void {
  const { rows, flow, edges } = group;
  const upright = vertical(flow);
  const reverse = flow === "up" || flow === "left";
  const items = rows.flat();
  items.forEach(measure);
  const w = (b: NetBox) => b.width + repeatSpace(b) + stack(b);
  const h = (b: NetBox) => b.height + stack(b);
  const across = upright ? w : h;
  const along = upright ? h : w;
  const pinned = items.some((i) => i.box.block.place?.lane !== undefined);
  const rowIndex = new Map(rows.map((row, index) => [row[0]!.box.rank, index]));
  const distance = (e: Edge) => Math.abs(rowIndex.get(e.from.box.rank)! - rowIndex.get(e.to.box.rank)!);
  const gap = new Map<number, number>();
  const gutter = new Map<number, number>();
  let left = 0, right = 0;
  for (const e of [...edges].sort((a, b) => distance(a) - distance(b))) {
    const { link, from, to } = e;
    const rank = Math.min(from.box.rank, to.box.rank);
    const labels = [link.shape, link.label, link.tag].filter(Boolean).length;
    if (link.back) e.track = (right += 12);
    else if (!distance(e)) {
      const between = upright ? captionWidth(link) + 25 : labels * 17 + 22;
      gutter.set(rank, Math.max(gutter.get(rank) ?? 0, between, 28));
    } else if (link.role === "skip" || distance(e) > 1) {
      if (from.box.lane > 0 && to.box.lane > 0) e.track = (right += 12);
      else e.track = -(left += 12);
    } else {
      const fan = edges.filter((e) => e.to === to && !e.link.back && e.link.role !== "skip").length;
      const room = upright ? 25 + labels * 17 + (fan > 2 ? 23 : fan === 2 ? 12 : 0) : Math.max(38, captionWidth(link) + 28);
      gap.set(rank, Math.max(gap.get(rank) ?? 0, room));
    }
  }
  // Pinned rows share column centers, including the empty side of a U-shaped figure.
  const widths = new Map<number, number>();
  for (const { box } of items) widths.set(box.lane, Math.max(widths.get(box.lane) ?? 0, across(box)));
  const centers = new Map<number, number>();
  let span = 0;
  const commonGap = Math.max(14, ...gutter.values());
  for (const lane of [...widths.keys()].sort((a, b) => a - b)) {
    const width = widths.get(lane)!;
    if (span) span += commonGap;
    centers.set(lane, span + width / 2);
    span += width;
  }
  const rowGap = (row: Item[]) => gutter.get(row[0]!.box.rank) ?? 11;
  const extent = (row: Item[]) => row.reduce((n, i) => n + across(i.box), 0) + rowGap(row) * (row.length - 1);
  const breadth = Math.max(pinned ? span : 0, ...rows.map(extent));
  const sizes = rows.map((row) => Math.max(...row.map((i) => along(i.box))));
  const length = sizes.reduce((n, size, i) => n + size + (i ? gap.get(rows[i - 1]![0]!.box.rank) ?? 28 : 0), 0);
  group.width = upright ? breadth + left + right : length;
  group.height = upright ? length : breadth + left + right;
  for (const e of edges) if (e.track) e.track += left + (e.track > 0 ? breadth : 0);

  let at = 0;
  for (const [index, row] of rows.entries()) {
    const size = sizes[index]!;
    let next = (breadth - extent(row)) / 2;
    const distinct = new Set(row.map((i) => i.box.lane)).size === row.length;
    for (const { box } of row) {
      const slot = pinned && distinct;
      const lane = slot ? centers.get(box.lane)! - across(box) / 2 : next;
      const x = lane + left;
      const y = (reverse ? length - at - size : at) + (size - along(box)) / 2;
      box.x = (upright ? x : y) + repeatSpace(box);
      box.y = upright ? y : x;
      next += across(box) + rowGap(row);
    }
    at += size + (gap.get(row[0]!.box.rank) ?? 28);
  }
}

const touches = (a: Bounds, b: Bounds, pad = 0) =>
  a.x < right(b) + pad && b.x < right(a) + pad && a.y < bottom(b) + pad && b.y < bottom(a) + pad;
const segment = (a: Point, b: Point): Bounds => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
});

function simplify(points: Point[]): Point[] {
  const path: Point[] = [];
  for (const p of points) {
    const a = path.at(-2), b = path.at(-1);
    if (b && p.x === b.x && p.y === b.y) continue;
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) path.pop();
    path.push(p);
  }
  return path;
}

/** Try the direct elbow first. If blocked, follow the clear strips just outside the intervening boxes. */
function connect(a: Point, b: Point, obstacles: Bounds[], upright: boolean, bend = 0): Point[] {
  const turns = (x: number, y: number, verticalFirst: boolean) => verticalFirst
    ? [a, { x: a.x, y }, { x: b.x, y }, b]
    : [a, { x, y: a.y }, { x, y: b.y }, b];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (upright) mid.y += bend;
  else mid.x += bend;
  const direct = turns(mid.x, mid.y, upright);
  const clear = (p: Point, q: Point) => !obstacles.some((r) => touches(segment(p, q), r, 2));
  const fits = (path: Point[]) => path.slice(1).every((p, i) => clear(path[i]!, p));
  if (fits(direct)) return direct;
  const near = obstacles.filter((r) => touches(segment(a, b), r, 10));
  const xs = near.flatMap((r) => [r.x - 6, right(r) + 6]).sort((x, y) => Math.abs(x - mid.x) - Math.abs(y - mid.x));
  const ys = near.flatMap((r) => [r.y - 6, bottom(r) + 6]).sort((x, y) => Math.abs(x - mid.y) - Math.abs(y - mid.y));
  for (const x of [a.x, b.x, ...xs]) {
    const path = turns(x, 0, false);
    if (fits(path)) return path;
  }
  for (const y of [a.y, b.y, ...ys]) {
    const path = turns(0, y, true);
    if (fits(path)) return path;
  }
  // Both ports can be recessed, for example between siblings in two different frames.
  for (const x of new Set(xs.slice(0, 16))) {
    for (const y of new Set(ys.slice(0, 16))) {
      const p = { x, y };
      const path = [a, { x, y: a.y }, p, { x: b.x, y }, b];
      if (fits(path)) return path;
      const other = [a, { x: a.x, y }, p, { x, y: b.y }, b];
      if (fits(other)) return other;
    }
  }
  return direct;
}

type Port = { box: NetBox; upright: boolean; sign: number; other: number; offset: number; bend: number };
function end(port: Port, distance = 0): Point {
  const { box, upright, sign, offset } = port;
  return upright
    ? { x: cx(box) + offset, y: cy(box) + sign * (box.height / 2 + distance) }
    : { x: cx(box) + sign * (box.width / 2 + distance), y: cy(box) + offset };
}

function route(levels: Level[], boxes: Map<string, NetBox>, obstacles: Bounds[]): void {
  const ports = new Map<string, Port[]>();
  function port(box: NetBox, upright: boolean, sign: number, other: NetBox): Port {
    const key = `${box.id}:${upright}:${sign}`;
    const p = { box, upright, sign, other: upright ? cx(other) : cy(other), offset: 0, bend: 0 };
    if (!ports.has(key)) ports.set(key, []);
    ports.get(key)!.push(p);
    return p;
  }
  const routes = levels.flatMap((group) => group.edges.map(({ from, to, link, track }) => {
    const a = boxes.get(link.from)!, b = boxes.get(link.to)!;
    const along = vertical(group.flow);
    const upright = track === undefined && from.box.rank === to.box.rank ? !along : along;
    const center = upright ? cy : cx;
    const sign = Math.sign(center(to.box) - center(from.box)) || 1;
    const side = (box: NetBox) => track! < (along ? cx(box) : cy(box)) ? -1 : 1;
    const start = track === undefined ? port(a, upright, sign, b) : port(a, !along, side(a), b);
    const finish = track === undefined ? port(b, upright, -sign, a) : port(b, !along, side(b), a);
    return { link, start, finish, track, along };
  }));
  for (const group of ports.values()) {
    group.sort((a, b) => a.other - b.other);
    const first = group[0]!;
    const center = first.upright ? cx(first.box) : cy(first.box);
    const side = first.other > center ? 1 : -1;
    const together = group.every((p) => (p.other - center) * side > 0);
    for (const [i, p] of group.entries()) {
      const span = (p.upright ? p.box.width : p.box.height) - (isJoin(p.box) ? 6 : 14);
      const index = i - (group.length - 1) / 2;
      p.offset = index * Math.min(26, span / group.length);
      // When inputs come from one side, turn the nearest one first.
      if (together) p.bend = -p.sign * side * index * Math.min(12, 20 / group.length);
    }
  }
  for (const { link, start, finish, track, along } of routes) {
    // Enter beside a frame's title when the first child's top edge has room.
    if (finish.upright && finish.sign < 0 && !finish.offset && finish.box.block.parent) {
      const parent = boxes.get(finish.box.block.parent);
      if (parent && finish.box.y === parent.y + parent.header + 10) {
        const edge = parent.x + nameWidth(parent.name) + nameInset(parent) + 22;
        if (edge < right(finish.box) - 9) finish.offset = Math.max(0, edge - cx(finish.box));
      }
    }
    const displacement = start.upright ? end(start).x - end(finish).x : end(start).y - end(finish).y;
    if (start.upright === along && Math.abs(displacement) <= 5 && !finish.offset && !isJoin(finish.box)) finish.offset = displacement;
    else if (Math.abs(displacement) <= 5 && !start.offset && !isJoin(start.box)) start.offset = -displacement;
    const a = end(start, 7), b = end(finish, 8);
    const onTrack = (p: Point) => along ? { x: track!, y: p.y } : { x: p.x, y: track! };
    const path = track === undefined ? connect(a, b, obstacles, start.upright, finish.bend) : [
      ...connect(a, onTrack(a), obstacles, !along), ...connect(onTrack(b), b, obstacles, !along),
    ];
    link.points = simplify([end(start), ...path, end(finish)]);
  }
}

/** Fit each caption beside a segment, clear of the other captions, the blocks, and the lines themselves. */
function captions(links: NetRoute[], obstacles: Bounds[], width: number): void {
  const lines = links.flatMap(({ points }) => points.slice(1).map((p, i) => segment(points[i]!, p)));
  const used = [...obstacles, ...lines];
  for (const link of links) {
    const { points } = link;
    const segments = points.slice(1).map((p, i) => segment(points[i]!, p));
    const longest = [...segments].sort((a, b) => b.width + b.height - a.width - a.height);
    for (const kind of ["shape", "label", "tag"] as const) {
      const value = link[kind];
      if (!value) continue;
      const size = kind === "tag" ? 9.6 : DETAIL_SIZE;
      const face = kind === "shape" ? "mono" : "bold";
      const text = truncate(value, 220, size, face);
      const w = textWidth(text, size, face) + (kind === "tag" ? 12 : 4);
      const h = kind === "tag" ? 15 : 13;
      const candidates: Bounds[] = [];
      const last = segments.at(-1)!;
      for (const line of kind === "label" ? [last, ...longest] : longest) {
        const vertical = line.width === 0;
        const near = line === last && kind === "label";
        const target = points.at(-1)!;
        const center = vertical ? cy(line) : cx(line);
        const tip = vertical ? target.y : target.x;
        const head = tip + Math.sign(center - tip) * (vertical ? 14 : w / 2 + 7);
        for (const offset of [0, 15, -15, 24, -24, 34, -34, 48, -48]) {
          for (const side of [1, -1]) {
            const pos = (near ? head : center) + offset;
            if (Math.abs(pos - center) > (vertical ? line.height + h : line.width + w) / 2) continue;
            const x = vertical ? line.x + (side > 0 ? 5 : -5 - w) : pos - w / 2;
            const y = vertical ? pos - h / 2 : line.y + (side > 0 ? -h - 4 : 4);
            candidates.push({ x, y, width: w, height: h });
          }
        }
      }
      const clear = (r: Bounds) => !used.some((b) => touches(r, b, 1.5));
      const choice = candidates.find((r) => r.x >= 4 && right(r) < width - 4 && clear(r)) ?? candidates.find(clear) ?? candidates[0];
      if (choice) {
        used.push(choice);
        link.captions.push({ ...choice, text, kind });
      }
    }
  }
}

export function layoutNet(net: Net, options: NetLayoutOptions = {}): NetLayout {
  const { root, links, levels } = hierarchy(net, options);
  for (const group of [...levels].reverse()) pack(group);
  const boxes: NetBox[] = [], frames: NetBox[] = [];
  const width = Math.max(PICTURE_WIDTH, root.width + 20);
  function place(group: Level, x: number, y: number): void {
    for (const edge of group.edges) if (edge.track !== undefined) edge.track += vertical(group.flow) ? x : y;
    for (const { box, inner } of group.rows.flat()) {
      box.x += x;
      box.y += y;
      if (inner) {
        frames.push(box);
        place(inner, box.x + (box.width - inner.width) / 2, box.y + box.header + 10);
      } else boxes.push(box);
    }
  }
  place(root, (width - root.width) / 2, 12);
  const obstacles: Bounds[] = [...boxes, ...frames.map((box) => ({
    x: box.x, y: box.y, height: box.header - 5,
    width: Math.min(box.width - 8, Math.max(nameWidth(box.name) + nameInset(box) + 14, monoWidth(box.params))),
  }))];
  route(levels, new Map([...boxes, ...frames].map((b) => [b.id, b])), obstacles);
  const borders = frames.flatMap((b) => [
    segment(b, { x: right(b), y: b.y }), segment(b, { x: b.x, y: bottom(b) }),
    segment({ x: b.x, y: bottom(b) }, { x: right(b), y: bottom(b) }),
    segment({ x: right(b), y: b.y }, { x: right(b), y: bottom(b) }),
  ]);
  captions(links, [...obstacles, ...borders], width);
  const bounds = links.flatMap((l) => l.captions);
  const dx = Math.max(0, ...bounds.map((r) => 8 - r.x));
  const dy = Math.max(0, ...bounds.map((r) => 8 - r.y));
  const w = Math.max(width, ...bounds.map((r) => right(r) + 8)) + dx;
  const h = Math.max(root.height + 24, ...bounds.map((r) => bottom(r) + 8)) + dy;
  if (dx || dy) {
    for (const p of [...boxes, ...frames, ...bounds, ...links.flatMap((l) => l.points)]) {
      p.x += dx;
      p.y += dy;
    }
  }
  return { width: Math.ceil(w), height: Math.ceil(h), flow: root.flow, boxes, frames, links };
}
