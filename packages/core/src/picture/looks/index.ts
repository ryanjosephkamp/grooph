/**
 * The looks: whole new drawings of a graph or a net, beside the picture and its six themes, which are as they were.
 * A look draws the same document, so a graph made at any time can be drawn in any look; nothing in it changes.
 *
 * A door of its own, `@grooph/core/looks`: the lettering it carries is a quarter of a megabyte, and what never draws a
 * look, such as the app's first page, should not load it.
 */
import type { Net } from "../../net/types.js";
import type { Graph } from "../../types.js";
import { arc } from "./arc.js";
import { glass } from "./glass.js";
import { ribbon } from "./ribbon.js";
import { sceneOf, sceneOfNet, type Scene } from "./scene.js";
import type { LookOptions, Sheet } from "./sheet.js";

export type { LookLayout, LookOptions } from "./sheet.js";

/** In the order they are offered. */
const DRAW = { glass, ribbon, arc } satisfies Record<string, (scene: Scene, options?: LookOptions) => Sheet<string> & { svg: string }>;
export type LookName = keyof typeof DRAW;
export const LOOKS = Object.keys(DRAW) as LookName[];
export const isLook = (name: string): name is LookName => Object.hasOwn(DRAW, name);
/** What a person may ask for: the picture grooph has always drawn, by name, and then the looks. */
export const STANDARD = "standard";
export const LOOK_CHOICES: readonly string[] = [STANDARD, ...LOOKS];

export { REDRAWN } from "./sheet.js";

/**
 * The ground to put behind a look that has none of its own when it can no longer sit on a page: a PNG is light or dark
 * for good, and light words on nothing cannot be read on white. A README's two pages, as GitHub has them.
 */
export const groundOf = (name: LookName, form: "light" | "dark"): string | undefined => (name === "ribbon" ? (form === "dark" ? "#0d1117" : "#ffffff") : undefined);

/** A look's picture, and the fonts it carries: a program that makes a PNG of it needs them as files. */
export function lookWithFonts(doc: Graph | Net, name: LookName, options: LookOptions = {}): { svg: string; fonts: { family: string; bytes: Uint8Array }[] } {
  const sheet = DRAW[name]("groophNet" in doc ? sceneOfNet(doc) : sceneOf(doc), options);
  return { svg: sheet.svg, fonts: sheet.fonts() };
}
/** A graph or a net in a look, as one SVG that carries its own lettering. */
export const look = (doc: Graph | Net, name: LookName, options: LookOptions = {}): string => lookWithFonts(doc, name, options).svg;
