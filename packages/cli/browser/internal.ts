import type { PictureTheme, ThemeStyle } from "@grooph/core";
import type { GroophError, RenderOptions } from "./index.js";

/**
 * Internal to the two browser builds. The main script recognizes the document kind and handles the
 * page, layout, and theme. The optional drawer checks the document and its options and returns SVG.
 * Both use the same error constructor so callers can always test instanceof GroophError.
 */
export type NetDrawer = {
  style: ThemeStyle;
  checkSize(json: unknown): void;
  draw(json: unknown, options: RenderOptions, theme: PictureTheme): string;
  attributes(data: DOMStringMap): RenderOptions;
};

export type CreateDrawer = (error: typeof GroophError) => NetDrawer;
export let netDrawer: NetDrawer | undefined;
export let missingNet = 'This is a net. Import "grooph/browser/net" to draw nets.';

export function __registerNet(drawer: NetDrawer): void {
  netDrawer ??= drawer;
}

// The first script leaves its half here for the other. A symbol keeps grooph the only named global.
const slot = Symbol.for("grooph.internal.net");
type Slot = { register?: (create: CreateDrawer) => void; pending?: CreateDrawer };
export function globalSlot(): Slot {
  const page = globalThis as typeof globalThis & { [slot]?: Slot };
  return page[slot] ??= {};
}

export function registerGlobal(error: typeof GroophError): void {
  missingNet = "This is a net. Load grooph-net.global.js after grooph.global.js to draw nets.";
  const shared = globalSlot();
  shared.register = (create) => __registerNet(create(error));
  if (shared.pending) {
    shared.register(shared.pending);
    delete shared.pending;
  }
}
