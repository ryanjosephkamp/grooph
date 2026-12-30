/**
 * Arc: the steps are a list in large type, and every loop is a half-disc of flat color beside it.
 *
 * A disc spans the steps its loop goes over, from the one that sends work back to the one that takes it, where its rim
 * ends in a point. The more a loop covers, the larger it is on the page; the small ones lie on the large, like cut
 * paper. Steps that send work to one place make discs inside each other, darker toward the middle. A way ahead is a
 * thin arc with no color in it. Nothing is boxed, and the list reads on its own.
 */
import { esc } from "../../xml.js";
import type { Exit, Scene, Step } from "./scene.js";
import { Sheet, f1, type Colors, type LookOptions } from "./sheet.js";
import { fitted, limits, measure, write, type Type } from "./words.js";

type Ink = "r0" | "r1" | "r2" | "r3" | "r4";
type Hue = "ground" | "ink" | "soft" | "wire" | "shade" | Ink | `${Ink}-say`;
// prettier-ignore
const LIGHT: Colors<Hue> = {
  ground: "#f6f4f9", ink: "#17122b", soft: "#544d6b", wire: "#8f88a8", shade: "#3a0050",
  r0: "#ff6a55", r1: "#4f86ff", r2: "#2fd0a0", r3: "#b06cff", r4: "#ff9f45",
  "r0-say": "#c22a16", "r1-say": "#1d50d8", "r2-say": "#00744f", "r3-say": "#7a2fd6", "r4-say": "#a24f00",
};
// prettier-ignore
const DARK: Colors<Hue> = {
  ground: "#100c1f", ink: "#f7f4ff", soft: "#b3abcb", wire: "#8780a3", shade: "#12001f",
  r0: "#f0452f", r1: "#2f62f0", r2: "#0d9f76", r3: "#8a3ee8", r4: "#e07a14",
  "r0-say": "#ff8a78", "r1-say": "#86a9ff", "r2-say": "#4fe0b4", "r3-say": "#c79bff", "r4-say": "#ffb066",
};
const INKS: Ink[] = ["r0", "r1", "r2", "r3", "r4"];
const NAME = "arc-name";
const TEXT = "arc-text";
const BOLD = "arc-bold";

type S = Sheet<Hue>;
const PHONE: Type<Hue> = { name: NAME, text: TEXT, bold: BOLD, size: 28, lead: 27, small: 13.4, step: 17, ink: "ink", soft: "soft", warn: "r0-say" };
/** On a page a short list is set larger than a long one. */
const page = (n: number): Type<Hue> => ({ ...PHONE, ...(n <= 5 ? { size: 52, lead: 49 } : n <= 9 ? { size: 44, lead: 41 } : { size: 36, lead: 34 }), small: 14.2, step: 18.5 });

function inksOf(scene: Scene): (Ink | undefined)[] {
  let n = 0;
  return scene.routes.map((r) => (r.back ? INKS[n++ % INKS.length]! : undefined));
}
const said = (inks: (Ink | undefined)[]) => (e: Exit): Hue => (e.way === "next" ? "ink" : inks[e.route] ? `${inks[e.route]!}-say` : "soft");

/** A step's sign on the line: its number in a disc; a person's decision stands on its corner; the end is a ring. */
function dot(s: S, step: Step, x: number, y: number, r: number): string {
  const [ink, ground] = [s.c("ink"), s.c("ground")];
  const num = (color: string, size = r * 1.42): string => s.text(NAME, x, y + s.cap(NAME, size) / 2, step.mark, step.mark.length > 1 ? size * 0.88 : size, color, { anchor: "middle" });
  if (step.who === "stop") return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r - 2)}" stroke-width="5" style="fill:${ground};stroke:${ink}"/>`;
  if (step.who === "gate") {
    const k = r * 1.02;
    return `<rect x="${f1(x - k)}" y="${f1(y - k)}" width="${f1(k * 2)}" height="${f1(k * 2)}" transform="rotate(45 ${f1(x)} ${f1(y)})" stroke-width="2.6" style="fill:${ground};stroke:${ink}"/>${num(ink)}`;
  }
  return step.who === "check" || step.side || step.who === "end"
    ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r - 1.3)}" stroke-width="2.6" style="fill:${ground};stroke:${ink}"/>${num(ink, r * (step.side ? 1.3 : 1.42))}`
    : `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" style="fill:${ink}"/>${num(ground)}`;
}

export function arc(scene: Scene, options: LookOptions = {}): Sheet<string> & { svg: string } {
  const s: S = new Sheet("arc", LIGHT, DARK, options.theme ?? "auto", `${options.layout}${scene.title}`);
  const [w, h] = draw(s, scene, options.layout === "wide");
  return Object.assign(s as unknown as Sheet<string>, { svg: s.finish(w, h, scene.title, scene.full, `<rect width="${f1(w)}" height="${f1(h)}" rx="${options.layout === "wide" ? 18 : 16}" style="fill:${s.c("ground")}"/>`) });
}

/** The width of a page's right column. */
const ASIDE = 330;

function draw(s: S, scene: Scene, wide: boolean): [number, number] {
  const W = wide ? 1000 : 400;
  const M = wide ? 40 : 18;
  const T = wide ? page(scene.steps.length) : PHONE;
  const R = wide ? 14 + T.size * 0.1 : 13.5; // a sign's radius
  const inks = inksOf(scene);
  const steps = scene.steps;

  // How far the discs reach. Their height is the list's, so it is guessed first, from the number of steps between.
  const most = Math.max(0, ...scene.routes.map((r) => r.hi - r.lo));
  const deepest = wide ? 330 : 112;
  const guess = Math.min(deepest, most * (wide ? T.size * 1.05 + 10 : 38) + (scene.routes.length ? 24 : 0));
  const axis = M + R + guess;
  const textX = axis + R + (wide ? 24 : 16);

  // The title and what the work is for.
  let y = wide ? 30 : 20;
  const full = W - 2 * M;
  const big = fitted(s, NAME, scene.title, wide && scene.goal ? 540 : full, wide ? 76 : 56, 0);
  const titles = s.lines(NAME, scene.title, wide && scene.goal ? 540 : full, big, 3);
  titles.forEach((line) => s.put(s.text(NAME, M - 1, (y += big * 0.92) - big * 0.08, line, big, s.c("ink"))));
  if (scene.goal) {
    const size = wide ? 16.5 : 15;
    const goal = s.lines(TEXT, scene.goal, wide ? ASIDE : full, size, 5);
    if (wide) goal.forEach((line, i) => s.put(s.text(TEXT, W - M - ASIDE, 30 + big * 0.2 + size * 0.7 + i * 22, line, size, s.c("soft"))));
    else goal.forEach((line, i) => s.put(s.text(TEXT, M, y + 24 + i * 20, line, size, s.c("soft"))));
    y = wide ? Math.max(y, 30 + big * 0.2 + goal.length * 22) : y + 13 + goal.length * 20;
  }
  y += wide ? 44 : 34;

  // The list. On a page the name is on the left and what it says on the right; on a phone one is under the other.
  const right = W - M;
  const most1 = wide ? Math.min(520, (right - textX) * 0.6) : right - textX;
  const names = steps.map((step) => measure(s, scene, step, most1, T, wide ? "name" : "all"));
  // Its left edge is the one the words over the list have, unless a name needs the room.
  const restX = Math.max(W - M - ASIDE, textX + Math.max(0, ...names.map((b) => Math.max(...b.names.map((l) => s.width(NAME, l, b.size))))) + 44);
  const rows = steps.map((step, i) => {
    const name = names[i]!;
    const rest = wide ? measure(s, scene, step, right - restX, T, "rest") : undefined;
    const row = { step, name, rest, y, at: y + name.lead * 0.5 };
    y += Math.max(name.height + (wide ? T.size * 0.72 : 22), (rest?.height ?? 0) + (wide ? 26 : 0), wide ? T.size * 1.75 : 54);
    return row;
  });
  const row = new Map(rows.map((r) => [r.step.id, r]));

  // The discs, the largest first; then the line and its signs over them.
  const tallest = Math.max(1, ...scene.routes.map((r) => Math.abs(rows[r.hi]!.at - rows[r.lo]!.at)));
  const reach = (span: number): number => Math.min(span / 2, guess * Math.pow(span / tallest, 0.62));
  const half = (from: number, to: number): string => `M${f1(axis)},${f1(from)}A${f1(reach(Math.abs(from - to)))},${f1(Math.abs(from - to) / 2)} 0 0 ${from > to ? 1 : 0} ${f1(axis)},${f1(to)}`;
  const point = (y: number, size: number, color: string): string => `<path d="M${f1(axis - R + 1.5)},${f1(y)}l${f1(-size * 1.4)},${f1(-size)}v${f1(size * 2)}z" style="fill:${color}"/>`;
  const [discs, thin, points]: string[][] = [[], [], []];
  const rim = wide ? 2.4 : 1.8;
  // Ways ahead leave a step low and arrive high, clear of the point of a loop that ends there.
  const low = R * 0.62;
  [...scene.routes.keys()].sort((a, b) => scene.routes[b]!.hi - scene.routes[b]!.lo - (scene.routes[a]!.hi - scene.routes[a]!.lo)).forEach((i) => {
    const r = scene.routes[i]!;
    const ink = inks[i];
    const ty = row.get(r.to)!.at;
    const from = r.from.map((id) => row.get(id)!.at).sort((a, b) => Math.abs(b - ty) - Math.abs(a - ty));
    if (ink) {
      const [outer, ...inner] = from;
      discs!.push(`<g data-route="${esc(r.to)}"><path d="${half(outer!, ty)}Z" stroke-width="${rim}" style="fill:${s.c(ink)};stroke:${s.c("ground")}"/>${inner.map((fy) => `<path d="${half(fy, ty)}Z" fill-opacity=".17" style="fill:${s.c("shade")}"/>`).join("")}</g>`);
      points!.push(point(ty, wide ? 8 : 6.4, s.c("ink")));
    } else {
      const lands = ty - low;
      thin!.push(`<g data-route="${esc(r.to)}"><path d="${from.map((fy) => half(fy + low, lands)).join("")}" fill="none" stroke-width="${rim}" stroke-opacity=".5" style="stroke:${s.c("ink")}"/>${point(lands, wide ? 6 : 5, s.c("wire"))}</g>`);
    }
  });
  s.put(discs!.join(""), thin!.join(""), points!.join(""));

  const mains = rows.filter((r) => !r.step.side);
  s.put(`<path d="M${f1(axis)},${f1(mains[0]!.at)}V${f1(mains[mains.length - 1]!.at)}" stroke-width="${wide ? 3.6 : 2.8}" style="stroke:${s.c("ink")}"/>`);
  // Steps that run at once share one long sign.
  for (const rank of new Set(steps.map((x) => x.rank))) {
    const team = rows.filter((r) => r.step.rank === rank);
    if (team.length > 1) s.put(`<path d="M${f1(axis)},${f1(team[0]!.at)}V${f1(team[team.length - 1]!.at)}" stroke-width="${f1(R * 2)}" stroke-linecap="round" style="stroke:${s.c("ink")}"/>`);
  }
  for (const r of rows) {
    const words = write(s, r.name, textX, r.y, T, said(inks)) + (r.rest ? write(s, r.rest, restX, r.y + r.name.lead * 0.5 - T.step * 0.62, T, said(inks)) : "");
    s.put(`<g data-node="${esc(r.step.id)}">${dot(s, r.step, axis, r.at, r.step.side ? R * 0.86 : R)}${words}</g>`);
  }

  for (const q of limits(scene)) {
    const route = scene.routes.findIndex((o) => o.to === q.to && o.back);
    const ink = inks[route];
    const lines = s.lines(TEXT, q.words, wide ? 620 : right - textX, T.small, 3);
    const names = s.lines(BOLD, q.name, wide ? 620 : right - textX, T.small, 2);
    const k = wide ? 11 : 9;
    s.put(`<path d="M${f1(axis)},${f1(y + 1)}a${k},${k} 0 0 0 0,${2 * k}z" style="fill:${s.c(ink ?? "wire")}"/>`, ...names.map((line, i) => s.text(BOLD, textX, y + T.small + 1 + i * T.step, line, T.small, s.c("ink"))));
    lines.forEach((line, i) => s.put(s.text(TEXT, textX, y + T.small + 1 + (i + names.length) * T.step, line, T.small, s.c("soft"))));
    y += (lines.length + names.length) * T.step + 14;
  }
  return [W, y + (wide ? 16 : 10)];
}
