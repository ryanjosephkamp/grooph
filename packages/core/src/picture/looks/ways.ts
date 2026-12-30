/**
 * Where the ways run that are not the next step, for looks that draw them as lines. Every way has a track of its own
 * beside the main line, so none runs over another; those that lead to one place join before they get there.
 */
import type { Id } from "../../types.js";
import type { Route, Scene, Step } from "./scene.js";
import { f1 } from "./sheet.js";

/** A way as a path, and the point it arrives at. */
export type Way = { i: number; route: Route; d: string; tip: readonly [number, number] };
/** Where a way may touch a step: leaving it at `out`, arriving at `into`, both measured across the way's direction. */
export type Touch = { x: number; y: number; out: number; into: number; side: boolean };

const CORNER = 16;
/**
 * Four ways can meet at a step and none may share a place there: in the middle, one that goes back leaves before the
 * step's center and one that comes back arrives after it; outside them, one that goes ahead arrives first and leaves last.
 */
const leaves = (r: Route, side: boolean): number => (r.back ? -5 : 13.5) * (side ? 0.74 : 1);
const lands = (r: Route, side: boolean): number => (r.back ? 5 : -13.5) * (side ? 0.74 : 1);
/** Long ways first, so a short one is drawn over them where they cross. */
const order = (scene: Scene): number[] => [...scene.routes.keys()].sort((a, b) => scene.routes[b]!.track - scene.routes[a]!.track);

/** Beside a line that runs down: each way in its own track to the left. */
export function waysDown(scene: Scene, spot: (id: Id) => Touch, trackX: (track: number) => number, point: number): Way[] {
  return order(scene).map((i) => {
    const r = scene.routes[i]!;
    const x = trackX(r.track);
    const to = spot(r.to);
    const ty = to.y + lands(r, to.side);
    const d = r.from.map((id) => {
      const from = spot(id);
      const fy = from.y + leaves(r, from.side);
      const dir = ty > fy ? 1 : -1;
      const k = Math.min(CORNER, Math.abs(ty - fy) / 2);
      return `M${f1(from.out)},${f1(fy)}H${f1(x + k)}Q${f1(x)},${f1(fy)} ${f1(x)},${f1(fy + dir * k)}V${f1(ty - dir * k)}Q${f1(x)},${f1(ty)} ${f1(x + k)},${f1(ty)}`;
    });
    d.push(`M${f1(x + CORNER)},${f1(ty)}H${f1(to.into - point)}`);
    return { i, route: r, d: d.join(""), tip: [to.into, ty] };
  });
}

/** Over lines that run across, row under row: a way to another row leaves by the edge and comes in at the other. */
export function waysAcross(scene: Scene, spot: (id: Id) => Touch & { row: number }, trackY: (row: number, track: number) => number, wide: number, point: number): Way[] {
  const at = new Map(scene.steps.map((step, i) => [step.id, i]));
  return order(scene).map((i) => {
    const r = scene.routes[i]!;
    const to = spot(r.to);
    const tx = to.x + lands(r, to.side);
    const ty = trackY(to.row, r.track);
    const d = r.from.map((id) => {
      const from = spot(id);
      const fx = from.x + leaves(r, from.side);
      const fy = trackY(from.row, r.track);
      const dir = at.get(id)! > at.get(r.to)! ? -1 : 1;
      const k = from.row === to.row ? Math.min(CORNER, Math.abs(tx - fx) / 2) : CORNER;
      const start = `M${f1(fx)},${f1(from.out)}V${f1(fy + CORNER)}Q${f1(fx)},${f1(fy)} ${f1(fx + dir * k)},${f1(fy)}`;
      const end = `H${f1(tx - dir * k)}Q${f1(tx)},${f1(ty)} ${f1(tx)},${f1(ty + CORNER)}`;
      if (from.row === to.row) return start + end;
      const edge = dir > 0 ? wide : 0;
      let between = "";
      for (let q = from.row + dir; q !== to.row; q += dir) between += `M0,${f1(trackY(q, r.track))}H${wide}`;
      return `${start}H${edge}${between}M${wide - edge},${f1(ty)}${end}`;
    });
    d.push(`M${f1(tx)},${f1(ty + CORNER)}V${f1(to.into - point)}`);
    return { i, route: r, d: d.join(""), tip: [tx, to.into] };
  });
}

export type Shelf = { steps: Step[]; tracks: number[] };
/**
 * Steps in rows, like words in lines: as few rows as `most` to a row allows, as even as they can be, and never broken
 * between steps that run at once if a row can hold them. Each row says which tracks it needs over it.
 */
export function shelve(scene: Scene, most: number): { cols: number; rows: Shelf[]; at: Map<Id, { row: number; col: number }> } {
  const groups: Step[][] = [];
  for (const step of scene.steps) {
    const last = groups[groups.length - 1];
    if (last && last[0]!.rank === step.rank) last.push(step);
    else groups.push([step]);
  }
  const fill = (cols: number): { rows: Step[][]; broken: number } => {
    const rows: Step[][] = [[]];
    let broken = 0;
    for (const group of groups) {
      if (rows[rows.length - 1]!.length + group.length > cols && group.length <= cols && rows[rows.length - 1]!.length) rows.push([]);
      if (group.length > cols) broken++;
      for (const step of group) {
        if (rows[rows.length - 1]!.length === cols) rows.push([]);
        rows[rows.length - 1]!.push(step);
      }
    }
    return { rows, broken };
  };
  const tries = Array.from({ length: Math.max(1, most - 2) }, (_, i) => most - i).map((cols) => ({ cols, ...fill(cols) }));
  const bare = (x: (typeof tries)[number]): number => x.rows.length * 10 + x.broken * 5 + (x.cols - Math.min(...x.rows.map((r) => r.length))) + (x.cols > scene.steps.length ? 4 * (x.cols - scene.steps.length) : 0);
  const { cols, rows } = tries.sort((a, b) => bare(a) - bare(b))[0]!;
  const at = new Map(rows.flatMap((row, r) => row.map((step, col) => [step.id, { row: r, col }] as const)));
  const rowOf = (i: number): number => at.get(scene.steps[i]!.id)!.row;
  return { cols, at, rows: rows.map((steps, r) => ({ steps, tracks: [...new Set(scene.routes.filter((q) => rowOf(q.lo) <= r && r <= rowOf(q.hi)).map((q) => q.track))].sort((a, b) => a - b) })) };
}
