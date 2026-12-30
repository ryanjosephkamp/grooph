/**
 * Ribbon: the work is one wide band, and everything that goes anywhere else runs beside it as a stripe.
 *
 * No boxes and no arrows between them. The band is the main line; where steps run at once it opens into strands. Every
 * place that work goes back to has one stripe, in its own color, and each step that sends work there joins it, as
 * ramps join a road. The words stay in one column and never sit on a line: a step's exits are written under its name
 * in their stripe's color. It has no ground of its own, so it sits on the page it is put on.
 */
import { esc } from "../../xml.js";
import type { Id } from "../../types.js";
import type { Exit, Scene, Step } from "./scene.js";
import { Sheet, f1, type Colors, type LookOptions } from "./sheet.js";
import { shelve, waysAcross, waysDown, type Way } from "./ways.js";
import { fitted, limits, measure, write, type Type } from "./words.js";

type Stripe = "r0" | "r1" | "r2" | "r3" | "r4" | "aside";
/** A stripe's color, and the deeper one its words are set in, which reads at any size. */
type Hue = "band" | "on" | "person" | "ink" | "soft" | "warn" | Stripe | `${Stripe}-say`;
// prettier-ignore
const LIGHT: Colors<Hue> = {
  band: "#1b2bd6", on: "#ffffff", person: "#ff5a1f", ink: "#10132e", soft: "#4b5072", warn: "#c43900",
  r0: "#f0338a", r1: "#00a37a", r2: "#f29a00", r3: "#8a3ffc", r4: "#0aa5d8", aside: "#9aa0c4",
  "r0-say": "#cf1269", "r1-say": "#00795a", "r2-say": "#a35c00", "r3-say": "#7c2ff0", "r4-say": "#00719a", "aside-say": "#4b5072",
};
// prettier-ignore
const DARK: Colors<Hue> = {
  band: "#5d74ff", on: "#0d1117", person: "#ff7a45", ink: "#f2f4ff", soft: "#a9b0d6", warn: "#ff9468",
  r0: "#ff5fa8", r1: "#2bd4a4", r2: "#ffb938", r3: "#b387ff", r4: "#43c8f5", aside: "#6d749c",
  "r0-say": "#ff74b4", "r1-say": "#2bd4a4", "r2-say": "#ffb938", "r3-say": "#c09bff", "r4-say": "#43c8f5", "aside-say": "#a9b0d6",
};
const HUES: Stripe[] = ["r0", "r1", "r2", "r3", "r4"];

const NAME = "ribbon-name";
const TEXT = "ribbon-text";
const BOLD = "ribbon-bold";

type S = Sheet<Hue>;

/** The color of each route: a way back has a hue of its own, a way ahead or aside is quiet. */
function huesOf(scene: Scene): Stripe[] {
  let n = 0;
  return scene.routes.map((r) => (r.back ? HUES[n++ % HUES.length]! : "aside"));
}

const TYPE: Type<Hue> = { name: NAME, text: TEXT, bold: BOLD, size: 18, lead: 20.5, small: 13, step: 17, ink: "ink", soft: "soft", warn: "warn" };
/** An exit's color in words. */
const said = (hues: Stripe[]) => (e: Exit): Hue => (e.way === "next" ? "band" : `${hues[e.route]!}-say`);

/** A step's sign on the band: its number in a disc, a person's decision in a square stood on its corner, the end as a target. */
function station(s: S, step: Step, x: number, y: number, r: number, last = false, strand = false): string {
  const person = step.who === "gate" || step.who === "person";
  const num = (size: number, color: string): string => s.text(NAME, x, y + s.cap(NAME, size) / 2, step.mark, size, color, { anchor: "middle" });
  if (step.who === "stop") return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r + 5)}" style="fill:${s.c("band")}"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" style="fill:${s.c("on")}"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * 0.5)}" style="fill:${s.c("band")}"/>`;
  if (step.who === "gate") {
    const k = r * 1.25;
    return `<rect x="${f1(x - k)}" y="${f1(y - k)}" width="${f1(k * 2)}" height="${f1(k * 2)}" rx="${f1(r * 0.34)}" transform="rotate(45 ${f1(x)} ${f1(y)})" style="fill:${s.c("person")}"/>${num(r * 1.12, s.c("on"))}`;
  }
  if (last) return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r + 5)}" style="fill:${s.c("band")}"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" style="fill:${s.c("on")}"/>${num(r * 1.12, s.c("band"))}`;
  const ring = step.side ? ` fill="none" stroke-width="3" style="stroke:${s.c(person ? "person" : "aside")}"` : ` style="fill:${s.c("on")}"`;
  // On a strand the disc keeps some of the band round it, like a bead.
  const bead = strand ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r + 4.5)}" style="fill:${s.c("band")}"/>` : "";
  return `${bead}<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(step.side ? r - 1.5 : r)}"${ring}/>${num(step.side ? r * 0.98 : r * 1.12, s.c(step.side ? "soft" : "band"))}`;
}

const atOnce = (scene: Scene, step: Step): boolean => !step.side && scene.steps.some((x) => x !== step && x.rank === step.rank);

export function ribbon(scene: Scene, options: LookOptions = {}): Sheet<string> & { svg: string } {
  const s: S = new Sheet("ribbon", LIGHT, DARK, options.theme ?? "auto", `${options.layout}${scene.title}`);
  const [w, h] = options.layout === "wide" ? across(s, scene) : down(s, scene);
  return Object.assign(s as unknown as Sheet<string>, { svg: s.finish(w, h, scene.title, scene.full) });
}

/** One route as a stripe, with a point where it arrives. */
function stripe(s: S, { i, route, d, tip: [x, y] }: Way, hues: Stripe[], [dx, dy]: [number, number]): string {
  const color = s.c(hues[i]!);
  const point = `M${f1(x)},${f1(y)}L${f1(x - 10 * dx - 7.5 * dy)},${f1(y - 10 * dy - 7.5 * dx)}L${f1(x - 10 * dx + 7.5 * dy)},${f1(y - 10 * dy + 7.5 * dx)}z`;
  return `<g data-route="${esc(route.to)}"><path d="${d}" fill="none" stroke-width="${hues[i] === "aside" ? 3.5 : STRIPE}" stroke-linejoin="round" style="stroke:${color}"/><path d="${point}" stroke-width="1.5" stroke-linejoin="round" style="fill:${color};stroke:${color}"/></g>`;
}

const STRIPE = 7;
const PITCH = 11.5;
const GUTTER = 20;

/** The loops in words: a stripe's color, its name, and what stops it. */
function rounds(s: S, scene: Scene, list: ReturnType<typeof limits>, hues: Stripe[], x: number, y: number, width: number): [string, number] {
  const out: string[] = [];
  let at = y;
  for (const r of list) {
    const route = scene.routes.findIndex((q) => q.to === r.to && q.back);
    out.push(`<path d="M${f1(x + 3.5)},${f1(at + 5)}v12" stroke-width="${STRIPE}" stroke-linecap="round" style="stroke:${s.c(route < 0 ? "aside" : hues[route]!)}"/>`);
    const names = s.lines(BOLD, r.name, width - 18, 13, 2);
    names.forEach((line, i) => out.push(s.text(BOLD, x + 18, at + 15 + i * 17, line, 13, s.c("ink"))));
    const nameW = s.width(BOLD, names[0]!, 13) + 7;
    const one = names.length === 1 && s.width(TEXT, r.words, 13) + nameW <= width - 18;
    const lines = one ? [r.words] : s.lines(TEXT, r.words, width - 18, 13, 3);
    lines.forEach((line, i) => out.push(s.text(TEXT, x + 18 + (one ? nameW : 0), at + 15 + (one ? 0 : 17 * (i + names.length)), line, 13, s.c("soft"))));
    at += one ? 24 : 7 + (names.length + lines.length) * 17;
  }
  return [out.join(""), at - y];
}

// ─── down the page ────────────────────────────────────────────────────────

function down(s: S, scene: Scene): [number, number] {
  const W = 400;
  const BAND = 30;
  const hues = huesOf(scene);
  const sides = scene.steps.some((x) => x.side);
  const left = 8 + STRIPE / 2;
  const pitch = Math.min(PITCH, 90 / Math.max(1, scene.tracks - 1));
  const bandL = left + (scene.tracks ? (scene.tracks - 1) * pitch + STRIPE / 2 + GUTTER : -STRIPE / 2);
  const bandX = bandL + BAND / 2;
  const sideX = bandL + BAND + 29;
  const textX = bandL + BAND + 17;
  const sideText = sides ? sideX + 20 : textX;
  const right = W - 6;

  let y = 6;
  const big = fitted(s, NAME, scene.title, right - textX, 29, -8);
  s.lines(NAME, scene.title, right - textX, big, 3, -8).forEach((line) => s.put(s.text(NAME, textX, (y += big * 1.1) - 7, line, big, s.c("ink"), { track: -8 })));
  y += 4;
  if (scene.goal) s.lines(TEXT, scene.goal, right - textX, 14.5, 4).forEach((line) => s.put(s.text(TEXT, textX, (y += 19.5) - 5, line, 14.5, s.c("soft"))));
  y += 26;

  // Set the steps down the page; the band's sign stands level with the first line of the name.
  const rows = scene.steps.map((step) => {
    const x = step.side ? sideText : textX;
    const block = measure(s, scene, step, right - x, TYPE);
    const row = { block, x, y, at: y + 10.5 };
    y += Math.max(block.height + 24, step.side ? 46 : 58);
    return row;
  });
  const rowOf = new Map(rows.map((r) => [r.block.step.id, r]));
  const end = rows[rows.length - 1]!;

  // Stripes first: each runs in its track from the steps that send work to the place it goes.
  const ways = waysDown(scene, (id) => {
    const { at, block } = rowOf.get(id)!;
    const side = block.step.side;
    return { x: 0, y: at, out: side ? sideX - 10 : bandX, into: side ? sideX - 14 : bandL - 1, side };
  }, (track) => bandL - GUTTER - STRIPE / 2 - track * pitch, 8);
  const stripes = ways.map((w) => stripe(s, w, hues, [1, 0]));

  // The band, over the stripes that cross under it, with a hair of the page either side so they read as under.
  const mains = rows.filter((r) => !r.block.step.side);
  const top = 0;
  const bottom = mains[mains.length - 1]!.at;
  const signs = mains.filter((r) => r.block.step.who === "gate").map((r) => ({ x: bandX, y: r.at }));
  const line = `M${f1(bandX)},${f1(top)}V${f1(bottom)}`;
  const slits = strands(mains.map((r) => ({ rank: r.block.step.rank, at: r.at })), (from, to, off) => `M${f1(bandX + off)},${f1(from)}V${f1(to)}`, BAND);
  s.put(under(s, [line], stripes.join(""), BAND, signs), band(s, [line], slits, BAND, signs));

  const last = mains[mains.length - 1];
  for (const r of rows) s.put(`<g data-node="${esc(r.block.step.id)}">${station(s, r.block.step, r.block.step.side ? sideX : bandX, r.at, 12, r === last, atOnce(scene, r.block.step))}${write(s, r.block, r.x, r.y, TYPE, said(hues))}</g>`);

  y = Math.max(y, end.y + end.block.height + 20);
  const [words, tall] = rounds(s, scene, limits(scene), hues, textX, y, right - textX);
  if (tall) {
    s.put(words);
    y += tall + 6;
  }
  return [W, y + 4];
}

type Spot = { x: number; y: number };
const diamond = (p: Spot, k: number, rx: number): string => `<rect x="${f1(p.x - k)}" y="${f1(p.y - k)}" width="${f1(k * 2)}" height="${f1(k * 2)}" rx="${f1(rx)}" transform="rotate(45 ${f1(p.x)} ${f1(p.y)})"/>`;
/** The gaps are cut, not painted in the page's color, so the picture sits on any page. */
const cut = (s: S, id: string, black: string): string => (s.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-20" y="-20" width="4000" height="20000"><rect x="-20" y="-20" width="4000" height="20000" fill="#fff"/>${black}</mask>`), `mask="url(#${id})"`);
/** The stripes, with a gap either side of the band they cross under. */
const under = (s: S, lines: string[], stripes: string, width: number, signs: Spot[]): string =>
  `<g ${cut(s, s.id("under"), `<path d="${lines.join("")}" fill="none" stroke="#000" stroke-width="${width + 6}"/>${signs.map((p) => diamond(p, 18.3, 6)).join("")}`)}>${stripes}</g>`;
const band = (s: S, lines: string[], slits: string, width: number, signs: Spot[]): string =>
  `<g ${cut(s, s.id("band"), `${slits}${signs.map((p) => diamond(p, 18.3, 6)).join("")}`)}><path d="${lines.join("")}" fill="none" stroke-width="${width}" style="stroke:${s.c("band")}"/></g>`;

/** Where steps run at once, the band opens: slits along it for as long as they last. */
function strands(stops: { rank: number; at: number }[], path: (from: number, to: number, off: number) => string, band: number, reach = 24): string {
  const out: string[] = [];
  for (let i = 0; i < stops.length; ) {
    let j = i;
    while (j + 1 < stops.length && stops[j + 1]!.rank === stops[i]!.rank) j++;
    if (j > i) {
      const n = Math.min(4, j - i + 1);
      const from = i > 0 ? (stops[i - 1]!.at + stops[i]!.at) / 2 : stops[i]!.at - reach;
      const to = j + 1 < stops.length ? (stops[j]!.at + stops[j + 1]!.at) / 2 : stops[j]!.at + reach;
      for (let k = 1; k < n; k++) out.push(`<path d="${path(from, to, -band / 2 + (band * k) / n)}" stroke-width="3" stroke-linecap="round" stroke="#000"/>`);
    }
    i = j + 1;
  }
  return out.join("");
}

// ─── across it ────────────────────────────────────────────────────────────

const WIDE = 1000;

function across(s: S, scene: Scene): [number, number] {
  const BAND = 30;
  const hues = huesOf(scene);
  const shelves = shelve(scene, 5);
  const cols = shelves.cols;
  const L = 22;
  const slot = (WIDE - L) / cols;

  // The title on the left, what the work is for on the right.
  const headW = scene.goal ? 540 : WIDE - 2 * L;
  const big = fitted(s, NAME, scene.title, headW, 38, -10);
  const titles = s.lines(NAME, scene.title, headW, big, 2, -10);
  titles.forEach((line, i) => s.put(s.text(NAME, L, 6 + (i + 1) * big * 1.08 - 6, line, big, s.c("ink"), { track: -10 })));
  const goalX = L + (WIDE - L) * (cols === 5 ? 0.6 : cols === 3 ? 2 / 3 : 0.5) + 0;
  const goal = scene.goal ? s.lines(TEXT, scene.goal, WIDE - goalX - 20, 15, 4) : [];
  const headRight = titles.every((l) => s.width(NAME, l, big, -10) + L < goalX - 30);
  goal.forEach((line, i) => s.put(headRight ? s.text(TEXT, goalX, 25 + i * 20.5, line, 15, s.c("soft")) : ""));
  let y = Math.max(6 + titles.length * big * 1.08, headRight ? 14 + goal.length * 20.5 : 0) + 20;
  if (!headRight) {
    s.lines(TEXT, scene.goal, WIDE - 2 * L, 15, 3).forEach((line) => s.put(s.text(TEXT, L, (y += 20.5) - 14, line, 15, s.c("soft"))));
    y += 8;
  }

  // Rows read left to right, like lines of text: the band runs off one edge and comes in at the other.
  const at = new Map(scene.steps.map((step, i) => [step.id, { row: shelves.at.get(step.id)!.row, x: L + shelves.at.get(step.id)!.col * slot + 14, i }]));
  const rows = shelves.rows.map((shelf) => {
    const steps = shelf.steps;
    return { steps, blocks: steps.map((step) => measure(s, scene, step, slot - (step.side ? 40 : 22), TYPE)), used: shelf.tracks, top: 0, band: 0 };
  });
  for (const row of rows) {
    row.top = y;
    row.band = y + (row.used.length ? (row.used.length - 1) * PITCH + STRIPE + GUTTER : 6) + BAND / 2;
    y = row.band + BAND / 2 + 12 + Math.max(...row.blocks.map((b) => b.height + (b.step.side ? 9 : 0))) + 30;
  }
  const trackY = (r: number, track: number): number => rows[r]!.band - BAND / 2 - GUTTER - STRIPE / 2 - rows[r]!.used.indexOf(track) * PITCH;
  const spot = (id: Id): { row: number; x: number; y: number; side: boolean } => {
    const a = at.get(id)!;
    const side = scene.steps[a.i]!.side;
    return { row: a.row, x: a.x, side, y: rows[a.row]!.band + (side ? BAND / 2 + 31 : 0) };
  };

  // A stripe leaves its step upward, runs over the band, and drops into the step it leads to; one that leads to
  // another row runs off the edge there, as the band does.
  const stripes = waysAcross(scene, (id) => {
    const p = spot(id);
    return { ...p, out: p.side ? p.y - 10 : p.y, into: p.side ? p.y - 14 : rows[p.row]!.band - BAND / 2 - 1 };
  }, trackY, WIDE, 8).map((w) => stripe(s, w, hues, [0, 1]));

  const lastMain = scene.steps.filter((x) => !x.side).pop()!;
  const runs: string[] = [];
  const slits: string[] = [];
  const lastHere = at.get(lastMain.id)!;
  rows.slice(0, lastHere.row + 1).forEach((row, r) => {
    runs.push(`M0,${f1(row.band)}H${f1(r === lastHere.row ? lastHere.x : WIDE)}`);
    const stops = row.steps.filter((x) => !x.side).map((x) => ({ rank: x.rank, at: at.get(x.id)!.x }));
    slits.push(strands(stops, (a, b, off) => `M${f1(Math.max(a, 20))},${f1(row.band + off)}H${f1(b)}`, BAND, slot / 2));
  });
  const signs = scene.steps.filter((x) => x.who === "gate" && !x.side).map((x) => spot(x.id));
  s.put(under(s, runs, stripes.join(""), BAND, signs), band(s, runs, slits.join(""), BAND, signs));
  rows.forEach((row) =>
    row.blocks.forEach((b) => {
      const p = spot(b.step.id);
      const x = p.x - 12 + (b.step.side ? 32 : 0);
      s.put(`<g data-node="${esc(b.step.id)}">${station(s, b.step, p.x, p.y, 12, b.step === lastMain, atOnce(scene, b.step))}${write(s, b, x, row.band + BAND / 2 + 12 + (b.step.side ? 9 : 0), TYPE, said(hues), "across")}</g>`);
    }),
  );

  const withLimits = limits(scene);
  if (withLimits.length) {
    const each = (WIDE - L) / Math.min(2, withLimits.length);
    let tall = 0;
    withLimits.forEach((q, i) => {
      const [words, h] = rounds(s, scene, [q], hues, L + 2 + (i % 2) * each, y + Math.floor(i / 2) * 26, each - 24);
      s.put(words);
      tall = Math.max(tall, Math.floor(i / 2) * 26 + h);
    });
    y += tall + 6;
  }
  return [WIDE, y];
}
