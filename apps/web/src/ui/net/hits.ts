import { blockAnnotation, type NetLayout } from "@grooph/core/net";

export type Hit = { kind: "block" | "link"; id: string };

export function hitFrom(group: Pick<SVGGElement, "dataset"> | null): Hit | undefined {
  const { block, link } = group?.dataset ?? {};
  if (block) return { kind: "block", id: block };
  if (link) return { kind: "link", id: link };
}

type Bounds = { x: number; y: number; width: number; height: number };
const NS = "http://www.w3.org/2000/svg";
const marks = new WeakMap<Element, Bounds[]>();

/** Distance to the original mark, before the target grew to fit a finger. A shaft is a series of horizontal or vertical segments. */
export function distanceTo(box: Bounds, x: number, y: number) {
  return Math.hypot(Math.max(0, box.x - x, x - box.x - box.width), Math.max(0, box.y - y, y - box.y - box.height));
}

/** Enlarged targets can overlap. Prefer the nearest mark, with ties going to the one drawn on top. */
export function hitAt(target: Element, x: number, y: number): Hit | undefined {
  const group = (element: Element) => element.closest<SVGGElement>("[data-block], [data-link]");
  let hit = hitFrom(group(target));
  let best = Infinity;
  for (const element of document.elementsFromPoint(x, y)) {
    const shapes = marks.get(element);
    if (!shapes || !(element instanceof SVGGraphicsElement)) continue;
    const matrix = element.getScreenCTM();
    if (!matrix) continue;
    const local = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    for (const shape of shapes) {
      const distance = distanceTo(shape, local.x, local.y);
      if (distance < best) {
        best = distance;
        hit = hitFrom(group(element));
        if (distance === 0) return hit;
      }
    }
  }
  return hit;
}

export function targetBounds(box: Bounds, scale: number): Bounds {
  const size = 44 / scale;
  const width = Math.max(size, box.width), height = Math.max(size, box.height);
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

/** Open frames are painted before links and shut boxes after them. Keep the ink in place
 * and put each link's transparent targets behind both kinds of block. */
export function linkTargets(line: SVGGElement) {
  const layer = line.ownerDocument.createElementNS(NS, "g");
  layer.dataset.link = line.dataset.link;
  delete line.dataset.link;
  line.parentElement!.prepend(layer);
  return layer;
}

/** Text is painted above the shapes. Include ends drawn as text alone. */
export function prepareTargets(svg: SVGSVGElement, layout: NetLayout) {
  const boxes = new Map([...layout.frames, ...layout.boxes].map((b) => [b.id, b]));
  const links = new Map(layout.links.map((l) => [l.id, l]));
  const targets = new Map<SVGRectElement, Bounds>();
  function rect(group: SVGGElement, bounds: Bounds) {
    const area = document.createElementNS(NS, "rect");
    area.classList.add("net-target");
    marks.set(area, [bounds]);
    group.append(area);
    targets.set(area, bounds);
  }
  for (const group of svg.querySelectorAll<SVGGElement>("[data-block], [data-link]")) {
    const hit = hitFrom(group)!;
    if (hit.kind === "link") {
      const line = group.querySelector("path")!;
      const layer = linkTargets(group);
      const stroke = document.createElementNS(NS, "path");
      stroke.setAttribute("d", line.getAttribute("d")!);
      stroke.setAttribute("stroke-width", "44");
      stroke.setAttribute("stroke", "transparent");
      stroke.setAttribute("stroke-linecap", "round");
      stroke.setAttribute("stroke-linejoin", "round");
      stroke.setAttribute("vector-effect", "non-scaling-stroke");
      stroke.setAttribute("fill", "none");
      const { points, captions } = links.get(hit.id)!;
      const segments = points.slice(1).map((b, i) => {
        const a = points[i]!;
        return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
      });
      marks.set(stroke, segments);
      layer.append(stroke);
      for (const caption of captions) rect(layer, caption);
      // SVG bounding boxes omit strokes. Give an unlabeled line a measurable target on its longest run.
      if (!captions.length && segments.length) {
        const run = segments.reduce((a, b) => a.width + a.height >= b.width + b.height ? a : b);
        rect(layer, { x: run.x + run.width / 2, y: run.y + run.height / 2, width: 0, height: 0 });
      }
    } else {
      const box = boxes.get(hit.id)!;
      rect(group, { x: 0, y: 0, width: box.width, height: box.open ? box.header : box.height });
      const aside = blockAnnotation(box);
      if (aside) rect(group, { ...aside, x: aside.x - box.x, y: aside.y - box.y });
    }
  }
  const resize = () => {
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    if (!scale) return;
    for (const [area, bounds] of targets) {
      const target = targetBounds(bounds, scale);
      for (const [key, value] of Object.entries(target)) area.setAttribute(key, String(value));
    }
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(svg);
  return () => observer.disconnect();
}
