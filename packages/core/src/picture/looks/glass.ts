/**
 * Glass: each step is a plate of colored glass, and the work is a beam of light that passes through them.
 *
 * Down a phone the plates lie flat in a stack and the light falls. Across a page they stand on edge and it crosses.
 * Either way it leaves each plate in that plate's color, and the room behind takes a little of it. What a plate is cut
 * like says who works there: a square for an agent, a disc for a check, an octagon, the stop sign's shape, for a person
 * who decides, a target for the end. Work that goes back climbs a glass tube to the plate it returns to.
 */
import { esc } from "../../xml.js";
import type { Exit, Scene, Step, Who } from "./scene.js";
import { Sheet, f1, f2, type Colors, type LookOptions } from "./sheet.js";
import { shelve, waysAcross, waysDown, type Way } from "./ways.js";
import { fitted, limits, measure, write, type Type } from "./words.js";

const KINDS = ["agent", "check", "person", "clear"] as const;
type Kind = (typeof KINDS)[number];
type Tube = "r0" | "r1" | "r2" | "r3" | "r4" | "wire";
/** A plate has its color, its shadowed edge, and its lit one; what is said in a color is said in a deeper one, which reads. */
type Hue = "sky" | "floor" | "ink" | "soft" | "core" | "num" | Kind | `${Kind}-deep` | `${Kind}-pale` | `${Kind}-say` | Tube | `${Tube}-say`;
// prettier-ignore
const LIGHT: Colors<Hue> = {
  sky: "#fbfcff", floor: "#e3e7f2", ink: "#14171d", soft: "#4b5160", wire: "#a9b0c0", core: "#ffffff", num: "#0b1420",
  agent: "#14c27b", "agent-deep": "#00834f", "agent-pale": "#b8f5d8", "agent-say": "#006e40",
  check: "#1ea0f5", "check-deep": "#0065b8", "check-pale": "#bfe6ff", "check-say": "#0059a3",
  person: "#ff8b1f", "person-deep": "#d95f00", "person-pale": "#ffdfb8", "person-say": "#a24200",
  clear: "#9fb0d0", "clear-deep": "#62759c", "clear-pale": "#eef3ff", "clear-say": "#46567c",
  r0: "#e8247f", r1: "#7a45f0", r2: "#c98a00", r3: "#0a9c9c", r4: "#e0402a",
  "r0-say": "#bb0f60", "r1-say": "#6630dc", "r2-say": "#7d5400", "r3-say": "#006a6b", "r4-say": "#b52813", "wire-say": "#4b5160",
};
// prettier-ignore
const DARK: Colors<Hue> = {
  sky: "#131828", floor: "#080a11", ink: "#f3f5fa", soft: "#aeb6c8", wire: "#66728f", core: "#ffffff", num: "#04100c",
  agent: "#1fd98c", "agent-deep": "#0a8f5a", "agent-pale": "#c6ffe4", "agent-say": "#2ee59a",
  check: "#3db2ff", "check-deep": "#0b6fc4", "check-pale": "#d2eeff", "check-say": "#5cbeff",
  person: "#ff9d3d", "person-deep": "#d86a0c", "person-pale": "#ffe7c8", "person-say": "#ffa550",
  clear: "#8fa2c9", "clear-deep": "#5a6c94", "clear-pale": "#eef3ff", "clear-say": "#a9b9da",
  r0: "#ff5fa6", r1: "#a583ff", r2: "#ffc845", r3: "#36d6d0", r4: "#ff7a66",
  "r0-say": "#ff74b1", "r1-say": "#b397ff", "r2-say": "#ffc845", "r3-say": "#36d6d0", "r4-say": "#ff8a78", "wire-say": "#aeb6c8",
};
const HUES: Tube[] = ["r0", "r1", "r2", "r3", "r4"];
const TYPE: Type<Hue> = { name: "glass-name", text: "glass-text", bold: "glass-bold", size: 16.5, lead: 20, small: 13.2, step: 17, ink: "ink", soft: "soft", warn: "person-say" };

type S = Sheet<Hue>;
const kindOf = (who: Who): Kind => (who === "agent" || who === "merge" ? "agent" : who === "check" ? "check" : who === "gate" || who === "person" ? "person" : "clear");

// ─── cutting a plate ──────────────────────────────────────────────────────

type P = readonly [number, number];
/** How a flat shape is seen: where its two directions point on the page, and which way its thickness shows. */
type View = { u: P; v: P; deep: P };
const LYING: View = { u: [0.866, 0.44], v: [-0.866, 0.44], deep: [0, 1] };
const STANDING: View = { u: [0.56, -0.3], v: [0, 1], deep: [1, 0.06] };
const see = (view: View, [a, b]: P): P => [a * view.u[0] + b * view.v[0], a * view.u[1] + b * view.v[1]];

/** A shape's outline with round corners, as points close enough together to be a curve. */
function outline(corners: P[], r: number): P[] {
  const out: P[] = [];
  corners.forEach((c, i) => {
    const a = corners[(i + corners.length - 1) % corners.length]!;
    const b = corners[(i + 1) % corners.length]!;
    const toward = (p: P): P => {
      const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
      return [c[0] + ((p[0] - c[0]) * r) / d, c[1] + ((p[1] - c[1]) * r) / d];
    };
    const [p, q] = [toward(a), toward(b)];
    for (let t = 0; t <= 1.0001; t += 0.25) out.push([(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * c[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * c[1] + t * t * q[1]]);
  });
  return out;
}
const ring = (n: number, r: number, turn = 0): P[] => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n + turn), r * Math.sin((2 * Math.PI * i) / n + turn)]);

function shapeOf(who: Who, k: number): P[] {
  if (who === "gate") return outline(ring(8, k * 1.08, Math.PI / 8), k * 0.16);
  if (who === "check") return ring(40, k * 1.02);
  if (who === "stop" || who === "end") return ring(40, k * 0.94);
  if (who === "merge") return outline(ring(4, k * 1.2), k * 0.2);
  return outline([[-k, -k], [k, -k], [k, k], [-k, k]].map(([a, b]) => [a! * 0.94, b! * 0.94] as const), k * 0.26);
}
const path = (points: P[], dx = 0, dy = 0): string => `M${points.map(([x, y]) => `${f1(x + dx)},${f1(y + dy)}`).join("L")}Z`;
/** The outline of a shape swept along its thickness: what shows of its edge. */
function swept(points: P[], [dx, dy]: P): string {
  const across = (p: P): number => p[0] * dy - p[1] * dx;
  let lo = 0;
  let hi = 0;
  points.forEach((p, i) => {
    if (across(p) < across(points[lo]!)) lo = i;
    if (across(p) > across(points[hi]!)) hi = i;
  });
  const walk = (a: number, b: number): P[] => {
    const out: P[] = [];
    for (let i = a; ; i = (i + 1) % points.length) {
      out.push(points[i]!);
      if (i === b) return out;
    }
  };
  const [one, two] = [walk(lo, hi), walk(hi, lo)];
  const far = (list: P[]): number => list.reduce((n, p) => n + p[0] * dx + p[1] * dy, 0) / list.length;
  const [front, back] = far(one) > far(two) ? [one, two] : [two, one];
  return path([...back, ...front.map(([x, y]): P => [x + dx, y + dy])]);
}

/** One plate, drawn about its middle: its edge, its face, the light along its rim, and a shine. Kept once for each kind and size. */
function plate(s: S, who: Who, k: number, view: View, deep: number): string {
  const kind = kindOf(who);
  const id = s.id(`p-${who}-${Math.round(k)}`);
  if (s.defs.some((d) => d.includes(`id="${id}"`))) return id;
  const face = shapeOf(who, k).map((p) => see(view, p));
  const thick: P = [view.deep[0] * deep, view.deep[1] * deep];
  const inner = shapeOf(who, k * 0.93).map((p) => see(view, p));
  const c = s.c;
  const target = who === "stop" || who === "end" ? [0.62, 0.28].map((q, i) => `<path d="${path(shapeOf(who, k * q).map((p) => see(view, p)))}" ${i ? `style="fill:${c("ink")}" fill-opacity=".85"` : `fill="none" stroke-width="2.4" style="stroke:${c("ink")}" stroke-opacity=".7"`}/>`).join("") : "";
  const shine = outline([[-k * 0.86, -k * 0.86], [-k * 0.1, -k * 0.86], [-k * 0.62, k * 0.86], [-k * 0.86, k * 0.86]], k * 0.08).filter(([a, b]) => who === "agent" || who === "person" || Math.hypot(a, b) < k * 0.9).map((p) => see(view, p));
  s.defs.push(
    `<g id="${id}"><path d="${swept(face, thick)}" fill-opacity=".9" style="fill:url(#${edge(s, kind, view)})"/>` +
      `<path d="${path(face)}" fill-opacity=".8" style="fill:url(#${body(s, kind, view)})"/>` +
      target +
      `<path d="${path(shine)}" fill="#fff" fill-opacity=".2"/>` +
      `<path d="${path(inner)}" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width=".9"/>` +
      `<path d="${path(face)}" fill="none" stroke-width="1.3" style="stroke:url(#${rim(s, kind, view)})"/></g>`,
  );
  return id;
}
const grad = (s: S, name: string, [x1, y1, x2, y2]: number[], stops: [number, string, number][]): string => {
  const id = s.id(name);
  if (!s.defs.some((d) => d.includes(`id="${id}"`))) s.defs.push(`<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([at, color, o]) => `<stop offset="${f2(at)}" style="stop-color:${color}"${o < 1 ? ` stop-opacity="${f2(o)}"` : ""}/>`).join("")}</linearGradient>`);
  return id;
};
const body = (s: S, k: Kind, v: View): string => grad(s, `b-${k}`, v === LYING ? [0, 0, 1, 1] : [0, 0, 1, 1], [[0, s.c(`${k}-pale`), 0.75], [0.45, s.c(k), 0.82], [1, s.c(k), 1]]);
const edge = (s: S, k: Kind, v: View): string => grad(s, `e-${k}`, v === LYING ? [0, 0, 1, 0] : [0, 0, 0, 1], [[0, s.c(k), 1], [0.42, s.c(`${k}-pale`), 1], [0.55, s.c(k), 1], [1, s.c(`${k}-deep`), 1]]);
const rim = (s: S, k: Kind, v: View): string => grad(s, `r-${k}`, v === LYING ? [0, 0, 0, 1] : [0, 0, 1, 0], [[0, "#fff", 0.95], [1, s.c(`${k}-deep`), 0.9]]);
/** A soft pool of a color: what a plate throws on the room, and on the next plate. */
const pool = (s: S, k: Kind): string => {
  const id = s.id(`g-${k}`);
  if (!s.defs.some((d) => d.includes(`id="${id}"`))) s.defs.push(`<radialGradient id="${id}">${[[0, 0.62], [0.35, 0.34], [0.7, 0.09], [1, 0]].map(([at, o]) => `<stop offset="${at}" style="stop-color:${s.c(k)}" stop-opacity="${o}"/>`).join("")}</radialGradient>`);
  return id;
};
const glow = (s: S, k: Kind, x: number, y: number, rx: number, ry: number, o = 1): string => `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="url(#${pool(s, k)})"${o < 1 ? ` opacity="${f2(o)}"` : ""}/>`;

/** A step's number, etched on its plate. Lying, it reads from the front, so a 6 is never a 9. */
const number = (s: S, step: Step, x: number, y: number, size: number, view: View): string => {
  if (step.who === "stop") return "";
  const m = view === LYING ? [1.12, 0, 0, 0.62] : [view.u[0] * 1.35, view.u[1] * 1.35, 0, 1];
  return `<g transform="matrix(${m.map((n) => f2(n!)).join(" ")} ${f1(x)} ${f1(y)})">${s.text("glass-name", 0, s.cap("glass-name", size) / 2, step.mark, size, s.c("num"), { anchor: "middle", extra: 'fill-opacity=".86"' })}</g>`;
};

/** A way as a glass tube: its color, a paler heart, and a point where it arrives. */
function tube(s: S, { route, d, tip }: Way, hue: Tube, dir: P): string {
  const quiet = hue === "wire";
  const w = quiet ? 2.4 : 6.5;
  const side: P = [-dir[1], dir[0]];
  const [L, W] = quiet ? [9, 4.6] : [13, 8];
  const head = [tip, [tip[0] - dir[0] * L + side[0] * W, tip[1] - dir[1] * L + side[1] * W], [tip[0] - dir[0] * L - side[0] * W, tip[1] - dir[1] * L - side[1] * W]] as P[];
  return (
    `<g data-route="${esc(route.to)}"><path d="${d}" fill="none" stroke-width="${w}" stroke-linejoin="round" style="stroke:${s.c(hue)}" stroke-opacity="${quiet ? 0.9 : 0.86}"/>` +
    (quiet ? "" : `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="${f1(w * 0.26)}" stroke-linejoin="round"/>`) +
    `<path d="${path(head)}" stroke-width="2" stroke-linejoin="round" style="fill:${s.c(hue)};stroke:${s.c(hue)}"/></g>`
  );
}

function huesOf(scene: Scene): Tube[] {
  let n = 0;
  return scene.routes.map((r) => (r.back ? HUES[n++ % HUES.length]! : "wire"));
}
const said = (hues: Tube[], step: Step) => (e: Exit): Hue => (e.way === "next" ? `${kindOf(step.who)}-say` : `${hues[e.route]!}-say`);

export function glass(scene: Scene, options: LookOptions = {}): Sheet<string> & { svg: string } {
  const s: S = new Sheet("glass", LIGHT, DARK, options.theme ?? "auto", `${options.layout}${scene.title}`);
  const [w, h] = options.layout === "wide" ? across(s, scene) : down(s, scene);
  const sky = grad(s, "sky", [0.1, 0, 0.9, 1], [[0, s.c("sky"), 1], [1, s.c("floor"), 1]]);
  return Object.assign(s as unknown as Sheet<string>, { svg: s.finish(w, h, scene.title, scene.full, `<rect width="${f1(w)}" height="${f1(h)}" rx="20" fill="url(#${sky})"/>`) });
}

const PITCH = 10.5;

function down(s: S, scene: Scene): [number, number] {
  const W = 400;
  const hues = huesOf(scene);
  const K = scene.tracks > 4 ? 45 : 54; // half a plate's side
  const half = K * 0.94 * 0.866 * 2 * 0.86;
  const pitch = Math.min(PITCH, 90 / Math.max(1, scene.tracks - 1));
  const left = 15 + (scene.tracks ? (scene.tracks - 1) * pitch + 18 : 0);
  const cx = left + half;
  const textX = cx + half + 16;
  const right = W - 14;
  const SK = K * 0.58;
  const sideDX = half * 0.62;
  const sideText = Math.max(textX, cx + sideDX + SK * 1.42 + 13);

  let y = 18;
  const big = fitted(s, "glass-name", scene.title, W - 40, 27, -10);
  s.lines("glass-name", scene.title, W - 40, big, 3, -10).forEach((line) => s.put(s.text("glass-name", 20, (y += big * 1.12) - 7, line, big, s.c("ink"), { track: -10 })));
  y += 4;
  if (scene.goal) s.lines("glass-text", scene.goal, W - 40, 15, 4).forEach((line) => s.put(s.text("glass-text", 20, (y += 20) - 5, line, 15, s.c("soft"))));
  y += 56;

  const first = y;
  const deep = 8;
  const rows = scene.steps.map((step, i) => {
    const x = step.side ? sideText : textX;
    const block = measure(s, scene, step, right - x, TYPE);
    const row = { step, block, x, y, i };
    const next = scene.steps[i + 1];
    y += Math.max(block.height + 22, step.side || next?.side ? 60 : 78);
    return row;
  });
  const team = (step: Step): Step[] => scene.steps.filter((x) => x.rank === step.rank && !x.side);
  const spread = (step: Step): number => {
    const t = team(step);
    return step.side || t.length < 2 ? 0 : (t.indexOf(step) - (t.length - 1) / 2) * Math.min(18, 50 / (t.length - 1));
  };
  const at = new Map(rows.map((r) => [r.step.id, { ...r, cx: r.step.side ? cx + sideDX : cx + spread(r.step), k: r.step.side ? SK : team(r.step).length > 1 ? K * 0.66 : K }]));
  const mains = rows.filter((r) => !r.step.side);

  // The room takes a little of every plate's color.
  for (const r of rows) s.put(glow(s, kindOf(r.step.who), at.get(r.step.id)!.cx - 6, r.y + 16, r.step.side ? 74 : 150, r.step.side ? 52 : 100, r.step.side ? 0.35 : 0.42));

  // Tubes, behind the plates they start and end at.
  const ways = waysDown(scene, (id) => {
    const p = at.get(id)!;
    return { x: 0, y: p.y + deep / 2, out: p.cx - p.k, into: p.cx - p.k * 1.5 + 5, side: p.step.side };
  }, (track) => left - 18 - track * pitch, 10);
  for (const w of ways) s.put(tube(s, w, hues[w.i]!, [1, 0]));

  // From the bottom up, so each plate stands over the light that leaves it.
  const beam = (x: number, y1: number, y2: number, r: number, from: Kind | "core", to: Kind): string => {
    const id = grad(s, `l-${from}-${to}`, [0, 0, 0, 1], [[0, s.c(from), from === "core" ? 0 : 0.72], [1, s.c(from === "core" ? "core" : from), from === "core" ? 0.85 : 0.4]]);
    return `<path d="M${f1(x - r)},${f1(y1)}V${f1(y2)}A${f1(r)},${f1(r * 0.5)} 0 0 0 ${f1(x + r)},${f1(y2)}V${f1(y1)}A${f1(r)},${f1(r * 0.5)} 0 0 1 ${f1(x - r)},${f1(y1)}Z" fill="url(#${id})"/><path d="M${f1(x - r * 0.4)},${f1(y1)}V${f1(y2 + r * 0.3)}h${f1(r * 0.8)}V${f1(y1)}z" fill="#fff" fill-opacity=".34"/>`;
  };
  const stack: string[] = [];
  const place = (r: (typeof rows)[number]): string => {
    const p = at.get(r.step.id)!;
    return `<use href="#${plate(s, r.step.who, p.k, LYING, r.step.side ? 6 : deep)}" x="${f1(p.cx)}" y="${f1(p.y)}"/>`;
  };
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!;
    const p = at.get(r.step.id)!;
    const m = mains.indexOf(r);
    let own = place(r);
    if (m >= 0) {
      // What lands here: the light of the moment before, in its color, from every plate there.
      const mates = team(r.step);
      const before = mains.filter((q) => q.step.rank === [...new Set(mains.map((z) => z.step.rank))].filter((z) => z < r.step.rank).pop());
      const lights = before.length ? (mates.length > 1 ? [before[before.length - 1]!] : before) : [];
      const small = mates.length > 1 || before.length > 1;
      const w = small ? 6 : 13;
      if (!before.length) own += glow(s, "clear", p.cx, p.y, w * 2.2, w * 1.1, 0.8) + beam(p.cx, first - 50, p.y, w, "core", kindOf(r.step.who));
      for (const l of lights) {
        const lx = before.length > 1 ? at.get(l.step.id)!.cx : p.cx;
        const from = kindOf(l.step.who);
        own += glow(s, from, lx, p.y, w * 2.6, w * 1.3) + beam(lx, at.get(l.step.id)!.y + deep, p.y, w, from, kindOf(r.step.who));
      }
    }
    own += number(s, r.step, p.cx, p.y + (r.step.side ? 0 : p.k * (kindOf(r.step.who) === "agent" ? 0.5 : 0.41)), r.step.side ? 18 : p.k < K ? 17 : 22, LYING);
    stack.push(`<g data-node="${esc(r.step.id)}">${own}${write(s, r.block, r.x, r.y - 15, TYPE, said(hues, r.step))}</g>`);
  }
  s.put(...stack);

  const last = rows[rows.length - 1]!;
  y = Math.max(last.y + last.block.height + 14, last.y + 60);
  for (const q of limits(scene)) y += loop(s, scene, q, hues, textX, y, right - textX);
  return [W, y + 14];
}

/** A loop in words: a bead of its tube's color, its name, and what stops it. */
function loop(s: S, scene: Scene, q: ReturnType<typeof limits>[number], hues: Tube[], x: number, y: number, width: number): number {
  const route = scene.routes.findIndex((o) => o.to === q.to && o.back);
  const names = s.lines("glass-bold", q.name, width, 13.2, 2);
  const lines = s.lines("glass-text", q.words, width, 13.2, 3);
  s.put(`<circle cx="${f1(x - 14)}" cy="${f1(y + 10.5)}" r="5" style="fill:${s.c(hues[route] ?? "wire")}"/>`);
  names.forEach((line, i) => s.put(s.text("glass-bold", x, y + 15 + i * 17, line, 13.2, s.c("ink"))));
  lines.forEach((line, i) => s.put(s.text("glass-text", x, y + 15 + (names.length + i) * 17, line, 13.2, s.c("soft"))));
  return 13 + (names.length + lines.length) * 17;
}

// ─── across the page ──────────────────────────────────────────────────────

const WIDE = 1000;

function across(s: S, scene: Scene): [number, number] {
  const hues = huesOf(scene);
  const { cols, rows: shelves, at: place } = shelve(scene, 5);
  const L = 30;
  const slot = (WIDE - L - 6) / cols;
  const K = 58; // half a pane's height
  const SK = 26;
  const deep = 9;

  const headW = scene.goal ? 520 : WIDE - 2 * L;
  const big = fitted(s, "glass-name", scene.title, headW, 36, -12);
  const titles = s.lines("glass-name", scene.title, headW, big, 2, -12);
  titles.forEach((line, i) => s.put(s.text("glass-name", L, 24 + (i + 1) * big * 1.1 - 8, line, big, s.c("ink"), { track: -12 })));
  const goalX = Math.max(L + slot * Math.ceil(cols / 2), L + Math.max(...titles.map((l) => s.width("glass-name", l, big, -12))) + 34);
  const goal = scene.goal ? s.lines("glass-text", scene.goal, WIDE - goalX - 30, 15, 4) : [];
  goal.forEach((line, i) => s.put(s.text("glass-text", goalX, 45 + i * 20.5, line, 15, s.c("soft"))));
  let y = 24 + Math.max(titles.length * big * 1.1, goal.length * 20.5 + 6) + 16;

  const rows = shelves.map((shelf) => {
    const blocks = shelf.steps.map((step) => measure(s, scene, step, slot - 20, TYPE));
    const top = y + (shelf.tracks.length ? (shelf.tracks.length - 1) * PITCH + 24 : 4);
    const mid = top + K + 22;
    const words = mid + K + 34;
    y = words + Math.max(...blocks.map((b) => b.height)) + 22;
    return { shelf, blocks, mid, words };
  });
  const team = (step: Step): Step[] => scene.steps.filter((x) => x.rank === step.rank && !x.side);
  const lift = (step: Step): number => {
    const t = team(step);
    return step.side || t.length < 2 ? 0 : (t.indexOf(step) - (t.length - 1) / 2) * Math.min(27, 81 / (t.length - 1));
  };
  const at = new Map(scene.steps.map((step) => {
    const { row, col } = place.get(step.id)!;
    const r = rows[row]!;
    const k = step.side ? SK : team(step).length > 1 ? K * 0.54 : K;
    return [step.id, { step, col, row, k, x: L + col * slot + (step.side ? 30 : 38), y: step.side ? r.mid + K - 4 : r.mid + lift(step) }] as const;
  }));
  const all = [...at.values()];
  for (const p of all) s.put(glow(s, kindOf(p.step.who), p.x + 10, p.y, p.step.side ? 70 : 150, p.step.side ? 60 : 130, p.step.side ? 0.35 : 0.42));
  // What each pane throws on the floor it stands on.
  for (const p of all) if (!p.step.side) s.put(glow(s, kindOf(p.step.who), p.x + 26, rows[p.row]!.mid + K + 14, 84, 15, 0.9));

  const ways = waysAcross(scene, (id) => {
    const p = at.get(id)!;
    return { row: p.row, x: p.x + 4, y: p.y, out: p.y - p.k * 0.8, into: p.y - p.k * 1.02 - 1, side: p.step.side };
  }, (row, track) => rows[row]!.mid - K - 42 - rows[row]!.shelf.tracks.indexOf(track) * PITCH, WIDE, 10);
  for (const w of ways) s.put(tube(s, w, hues[w.i]!, [0, 1]));

  // The light, in lengths: from one pane to the next, and off the edge of the page into the row below.
  const mains = all.filter((p) => !p.step.side);
  const ranks = [...new Set(mains.map((p) => p.step.rank))];
  const light = (x1: number, x2: number, cy: number, r: number, from: Kind | "core", o1: number, o2: number, lands: boolean): string => {
    const id = grad(s, `l-${from}-${f1(o1 * 100)}-${f1(o2 * 100)}`, [0, 0, 1, 0], [[0, s.c(from), o1], [1, s.c(from), o2]]);
    const end = lands ? `A${f1(r * 0.5)},${f1(r)} 0 0 1 ${f1(x2)},${f1(cy + r)}` : `V${f1(cy + r)}`;
    return `<path d="M${f1(x1)},${f1(cy - r)}H${f1(x2)}${end}H${f1(x1)}z" fill="url(#${id})"/><path d="M${f1(x1)},${f1(cy - r * 0.4)}H${f1(x2 + (lands ? r * 0.3 : 0))}v${f1(r * 0.8)}H${f1(x1)}z" fill="#fff" fill-opacity=".34"/>`;
  };
  const beams = new Map<string, string[]>();
  const shine = (under: string, svg: string): void => void (beams.get(under) ?? beams.set(under, []).get(under)!).push(svg);
  for (const p of mains) {
    const before = ranks[ranks.indexOf(p.step.rank) - 1];
    const from = mains.filter((q) => q.step.rank === before);
    const mates = team(p.step);
    const lights = mates.length > 1 ? from.slice(-1) : from;
    const r = mates.length > 1 || from.length > 1 ? 6.5 : 14;
    if (!from.length) shine(p.step.id, glow(s, "clear", p.x, p.y, r * 1.1, r * 2.2, 0.8) + light(0, p.x, p.y, r, "core", 0.15, 0.9, true));
    for (const q of lights) {
      const cy = from.length > 1 ? q.y - rows[q.row]!.mid + rows[p.row]!.mid : p.y;
      const kind = kindOf(q.step.who);
      let svg = glow(s, kind, p.x, cy, r * 1.3, r * 2.6);
      if (q.row === p.row) svg += light(q.x + deep, p.x, cy, r, kind, 0.72, 0.42, true);
      else {
        svg += light(0, p.x, cy, r, kind, 0.6, 0.42, true);
        const y1 = cy - rows[p.row]!.mid + rows[q.row]!.mid;
        shine(q.step.id, light(q.x + deep, WIDE, y1, r, kind, 0.72, 0.6, false));
        for (let k = q.row + 1; k < p.row; k++) shine(q.step.id, light(0, WIDE, y1 - rows[q.row]!.mid + rows[k]!.mid, r, kind, 0.6, 0.6, false));
      }
      shine(p.step.id, svg);
    }
  }
  // From the right, so each pane stands in front of the light that leaves it. Light that lands is on its pane;
  // light that leaves for another row is behind it.
  for (const p of [...all].reverse()) {
    const b = rows[p.row]!.blocks[p.col]!;
    const lit = beams.get(p.step.id) ?? [];
    const leaves = lit.filter((x) => x.includes(`H${WIDE}`));
    const lands = lit.filter((x) => !x.includes(`H${WIDE}`));
    s.put(
      `<g data-node="${esc(p.step.id)}">${leaves.join("")}<use href="#${plate(s, p.step.who, p.k, STANDING, p.step.side ? 6 : deep)}" x="${f1(p.x)}" y="${f1(p.y)}"/>${lands.join("")}` +
        `${p.step.side ? number(s, p.step, p.x, p.y, 15, STANDING) : p.k < K ? number(s, p.step, p.x - 5, p.y + 16.5, 12.5, STANDING) : number(s, p.step, p.x - p.k * 0.3, p.y + p.k * 0.74, 19, STANDING)}${write(s, b, L + p.col * slot, rows[p.row]!.words, TYPE, said(hues, p.step), "across")}</g>`,
    );
  }

  const list = limits(scene);
  // Room at the end of a short last row is room enough for a loop or two.
  const free = cols - shelves[shelves.length - 1]!.steps.length;
  if (list.length && list.length <= free && free * slot > 330) {
    const x = L + (cols - free) * slot;
    let at = rows[rows.length - 1]!.words;
    for (const q of list) at += loop(s, scene, q, hues, x + 16, at, WIDE - 30 - x - 16) + 4;
    return [WIDE, Math.max(y, at) + 6];
  }
  const each = (WIDE - L) / Math.max(2, Math.min(3, list.length));
  let tall = 0;
  list.forEach((q, i) => {
    if (i % 3 === 0) [y, tall] = [y + tall, 0];
    tall = Math.max(tall, loop(s, scene, q, hues, L + 16 + (i % 3) * each, y, each - 40));
  });
  return [WIDE, y + tall + 16];
}
