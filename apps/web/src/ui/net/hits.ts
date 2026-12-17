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
  // Preserve paint order within the link layer and keep every block above it.
  const shapes = svg.querySelector("[data-net-shapes]");
  const layers = document.createElementNS(NS, "g");
  layers.dataset.linkTargets = "";
  shapes?.prepend(layers);
  // Frame labels follow the shape layer in frame order. A repeat count precedes the name.
  let label = shapes?.nextElementSibling;
  for (const box of layout.frames) {
    const names = label?.querySelectorAll(":scope > text");
    names?.[box.repeat ? 1 : 0]?.append(" ▾");
    label = label?.nextElementSibling;
  }
  for (const group of svg.querySelectorAll<SVGGElement>("[data-block], [data-link]")) {
    const hit = hitFrom(group);
    if (!hit) continue;
    if (hit.kind === "link") {
      const path = group.querySelector("path")?.getAttribute("d");
      const route = links.get(hit.id);
      if (!path || !route) continue;
      const layer = document.createElementNS(NS, "g");
      layer.dataset.link = hit.id;
      delete group.dataset.link;
      layers.append(layer);
      const stroke = document.createElementNS(NS, "path");
      stroke.setAttribute("d", path);
      stroke.setAttribute("stroke-width", "44");
      stroke.setAttribute("stroke", "transparent");
      stroke.setAttribute("stroke-linecap", "round");
      stroke.setAttribute("stroke-linejoin", "round");
      stroke.setAttribute("vector-effect", "non-scaling-stroke");
      stroke.setAttribute("fill", "none");
      const { points, captions } = route;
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
      const box = boxes.get(hit.id);
      if (!box) continue;
      const shape = group.querySelector(":scope > g[fill-opacity]:last-of-type > rect, :scope > [data-symbol] circle");
      if (shape) shape.classList.add("net-shape");
      else {
        // Inputs and outputs drawn as text have no outline of their own.
        const ring = document.createElementNS(NS, "rect");
        ring.setAttribute("width", String(box.width));
        ring.setAttribute("height", String(box.height));
        ring.setAttribute("rx", "6");
        ring.setAttribute("fill", "none");
        ring.classList.add("net-shape");
        group.append(ring);
      }
      rect(group, { x: 0, y: 0, width: box.width, height: box.open ? box.header : box.height });
      const aside = blockAnnotation(box);
      if (aside) rect(group, { ...aside, x: aside.x - box.x, y: aside.y - box.y });
    }
  }
  const resize = () => {
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    for (const [area, bounds] of targets) {
      const target = targetBounds(bounds, scale);
      for (const [key, value] of Object.entries(target)) area.setAttribute(key, String(value));
    }
  };
  resize();
  let timer: ReturnType<typeof setTimeout>;
  const observer = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(resize, 100);
  });
  observer.observe(svg);
  return () => { clearTimeout(timer); observer.disconnect(); };
}
