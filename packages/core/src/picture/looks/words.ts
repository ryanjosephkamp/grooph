/**
 * A step's words, set the same way in every look: its name, a line about it, and its exits, each with a small mark that
 * says where it goes. A look says which faces, sizes and colors.
 */
import type { FaceName } from "./face.js";
import type { Exit, Scene, Step } from "./scene.js";
import { f1, type Sheet } from "./sheet.js";

export type Type<K extends string> = {
  name: FaceName;
  text: FaceName;
  bold: FaceName;
  /** the name's size and its line's height; a side step's are a little less */
  size: number;
  lead: number;
  /** the small lines' size and height */
  small: number;
  step: number;
  track?: number;
  most?: number;
  ink: K;
  soft: K;
  warn: K;
};

/** What an exit says, in two parts: the condition, in color, and where it goes. One with no condition is the place alone. */
export function exitWords(scene: Scene, e: Exit): [string, string] {
  if (e.way === "next") return [e.said, ""];
  const to = scene.steps.find((x) => x.id === e.to)!;
  const place = to.side ? to.name : to.mark;
  if (!e.said) return [e.way === "back" ? `back to ${place}` : to.side ? place : `on to ${place}`, ""];
  return [e.said, `${e.way === "back" ? "back to" : "to"} ${to.side ? place.replace(/^(The|A|An) /, (m) => m.toLowerCase()) : place}`];
}

export type Block = { step: Step; names: string[]; lines: string[]; warns: string[]; exits: { e: Exit; words: [string, string][] }[]; size: number; lead: number; height: number };

const INDENT = 20;

/** Sets a step's words in a width: all of them, or its name and the rest apart, for a look that puts them in two columns. */
export function measure<K extends string>(s: Sheet<K>, scene: Scene, step: Step, width: number, t: Type<K>, part: "all" | "name" | "rest" = "all"): Block {
  const size = step.side ? t.size - 2 : t.size;
  const lead = step.side ? t.lead - 2.5 : t.lead;
  // A name whose longest word is wider than its place is set smaller, and past that the word is broken.
  const longest = Math.max(...step.name.split(/\s+/).map((w) => s.width(t.name, w, size, t.track)));
  const fit = Math.max(0.7, Math.min(1, width / longest));
  const names = part === "rest" ? [] : s.lines(t.name, step.name, width, size * fit, t.most ?? 3, t.track);
  const lines = step.line && part !== "name" ? s.lines(t.text, step.line, width, t.small, 3) : [];
  const warns = step.warn && part !== "name" ? s.lines(t.bold, step.warn, width, t.small, 2) : [];
  const exits = (part === "name" ? [] : step.exits).filter((e) => e.said || e.way !== "next").map((e) => {
    const [a, b] = exitWords(scene, e);
    const room = width - INDENT;
    const whole = s.width(t.bold, a, t.small) + (b ? s.width(t.text, ` ${b}`, t.small) + 1 : 0);
    if (whole <= room) return { e, words: [[a, b]] as [string, string][] };
    const bold = s.lines(t.bold, a, room, t.small, 2).map((l): [string, string] => [l, ""]);
    return { e, words: [...bold, ...(b ? s.lines(t.text, b, room, t.small, 2).map((l): [string, string] => ["", l]) : [])] };
  });
  const height = names.length * lead * fit + (lines.length + warns.length) * t.step + (exits.length ? 5 : 0) + exits.reduce((n, x) => n + x.words.length * (t.step + 1), 0);
  return { step, names, lines, warns, exits, size: size * fit, lead: lead * fit, height };
}

/** The words of a block from its top left corner. `hue` is the color of an exit. */
export function write<K extends string>(s: Sheet<K>, b: Block, x: number, y: number, t: Type<K>, hue: (e: Exit) => K, runs: "down" | "across" = "down"): string {
  const out: string[] = [];
  let at = y;
  const drop = (t.step - t.small) / 2 + t.small * 0.14;
  b.names.forEach((line) => out.push(s.text(t.name, x, (at += b.lead) - b.lead * 0.24, line, b.size, s.c(t.ink), t.track ? { track: t.track } : {})));
  b.lines.forEach((line) => out.push(s.text(t.text, x, (at += t.step) - drop, line, t.small, s.c(t.soft))));
  b.warns.forEach((line) => out.push(s.text(t.bold, x, (at += t.step) - drop, line, t.small, s.c(t.warn))));
  if (b.exits.length) at += 5;
  for (const { e, words } of b.exits) {
    words.forEach(([a, rest], i) => {
      const base = (at += t.step + 1) - drop - 0.5;
      if (i === 0) out.push(sign(e.way, runs, x, base - t.small * 0.35, s.c(hue(e))));
      const left = x + INDENT;
      if (a) out.push(s.text(t.bold, left, base, a, t.small, s.c(hue(e))));
      if (rest) out.push(s.text(t.text, left + (a ? s.width(t.bold, a, t.small) + s.width(t.text, " ", t.small) + 1 : 0), base, rest, t.small, s.c(t.soft)));
    });
  }
  return out.join("");
}

const RIGHT = "h10m-3.6,-3.6l3.6,3.6l-3.6,3.6";
/** The small mark before an exit: straight on, the way the picture runs, off to one side, or round and back. */
export function sign(way: Exit["way"], runs: "down" | "across", x: number, y: number, color: string): string {
  const d = way === "back" ? `M${f1(x + 1.5)},${f1(y + 4)}h6a3.6,3.6 0 0 0 0,-7.2h-5m3,-3.2l-3.2,3.2l3.2,3.2` : way === "next" ? (runs === "down" ? `M${f1(x + 6)},${f1(y - 5)}v9m-3.6,-3.4l3.6,3.6l3.6,-3.6` : `M${f1(x + 1)},${f1(y)}${RIGHT}`) : runs === "down" ? `M${f1(x + 1)},${f1(y)}${RIGHT}` : `M${f1(x + 1.5)},${f1(y + 4.5)}v-3a4,4 0 0 1 4,-4h5.5m-3.2,-3.2l3.2,3.2l-3.2,3.2`;
  return `<path d="${d}" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="stroke:${color}"/>`;
}

/** The largest a title may be set so that its longest word fits; past half its size it stays, and the word is broken. */
export const fitted = <K extends string>(s: Sheet<K>, face: FaceName, title: string, width: number, size: number, track = 0): number =>
  Math.max(size * 0.55, Math.min(size, ...title.split(/\s+/).map((word) => (size * width) / Math.max(1, s.width(face, word, size, track)))));

/** The loops that say how long they may go on, each in a line: "up to 4 rounds or 10 dispatches, to pass “Review checklist”". */
export const limits = (scene: Scene): { to: string; name: string; words: string }[] =>
  scene.rounds.filter((r) => /\d/.test(r.limits)).map((r) => ({ to: r.to, name: r.name, words: `${r.limits}${r.bar && !/^\[/.test(r.bar) ? `, to pass “${r.bar}”` : ""}` }));
