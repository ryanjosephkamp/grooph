import { netOutlineItems, type Block, type Net, type NetPictureOptions } from "@grooph/core/net";

export const toggles = { concrete: "Concrete values", formulas: "Formulas", notes: "Notes", legend: "Key" };
export type Toggles = Record<keyof typeof toggles, boolean>;
export const defaults: Toggles = { concrete: false, formulas: false, notes: false, legend: true };

/** Keep the current layout in the gap, including when a scrollbar appears. */
export function wideAt(width: number, wide: boolean) {
  return width > 0 ? width >= (wide ? 640 : 680) : wide;
}

/** Only parents with an override appear here. The document supplies the other folds. */
export type Folds = ReadonlyMap<string, boolean>;

export function pictureOptions(toggles: Toggles, folds: Folds, wide: boolean, path?: string): NetPictureOptions {
  const open: string[] = [], close: string[] = [];
  for (const [id, visible] of folds) (visible ? open : close).push(id);
  return { ...toggles, layout: wide ? "wide" : "phone", path, open, close };
}

export type Branch = { block: Block; line: string; children: Branch[] };

export function outlineTree(net: Net, concrete: boolean): Branch[] {
  const root: Branch[] = [];
  const levels = [root];
  for (const { block, depth, line } of netOutlineItems(net, { concrete })) {
    const children: Branch[] = [];
    levels[depth]!.push({ block, line, children });
    levels[depth + 1] = children;
  }
  return root;
}

export function revealBlock(net: Net, folds: Folds, id: string): Folds {
  const parents = new Map(net.blocks.map((b) => [b.id, b.parent]));
  let next: Map<string, boolean> | undefined;
  const seen = new Set<string>();
  for (let p = parents.get(id); p && !seen.has(p); p = parents.get(p)) {
    if (folds.get(p) !== true) (next ??= new Map(folds)).set(p, true);
    seen.add(p);
  }
  return next ?? folds;
}
