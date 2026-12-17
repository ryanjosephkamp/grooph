import type { NetLayout } from "@grooph/core/net";
import { useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";

import { hitAt, prepareTargets, type Hit } from "./hits.js";

export type ViewportHandle = { fit(): void; zoom(factor: number): void };

type Point = { x: number; y: number };
export const zoomOffset = (before: number, after: number, from: number, to: number, ratio: number) =>
  after + (from - before) * ratio - to;

/** Native scrolling handles the wheel, trackpad, keyboard, and the phone's outline. Scale about the fingers or pointer. */
function gestures(scroller: HTMLElement, picture: HTMLElement, wide: boolean, tap: (hit: Hit) => void) {
  let zoom = 1;
  const pointers = new Map<number, Point>();
  let pressed: { start: Point; hit?: Hit } | undefined;
  const point = (e: PointerEvent | WheelEvent) => ({ x: e.clientX, y: e.clientY });
  const spread = () => {
    const [a, b = a!] = pointers.values();
    return { x: (a!.x + b.x) / 2, y: (a!.y + b.y) / 2, d: Math.hypot(a!.x - b.x, a!.y - b.y) };
  };
  function move(from: Point, to: Point, factor: number) {
    if (factor === 1) return scroller.scrollBy(from.x - to.x, from.y - to.y);
    // The centered picture's origin moves as it grows into the margins.
    const before = picture.getBoundingClientRect();
    zoom = Math.min(8, Math.max(wide ? 1 / 8 : 1, zoom * factor));
    picture.style.setProperty("--zoom", String(zoom));
    const after = picture.getBoundingClientRect();
    const ratio = after.width / before.width;
    scroller.scrollBy(
      zoomOffset(before.left, after.left, from.x, to.x, ratio),
      zoomOffset(before.top, after.top, from.y, to.y, ratio),
    );
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || pointers.size >= 2) return;
    const start = point(e);
    pressed = pointers.size ? undefined : { start, hit: hitAt(e.target as Element, e.clientX, e.clientY) };
    pointers.set(e.pointerId, start);
    picture.setPointerCapture(e.pointerId);
  }
  function drag(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    const before = spread(), p = point(e);
    if (pressed && Math.hypot(p.x - pressed.start.x, p.y - pressed.start.y) < 6) return;
    pressed = undefined;
    picture.classList.add("dragging");
    pointers.set(e.pointerId, p);
    const after = spread();
    move(before, after, before.d ? after.d / before.d : 1);
  }
  function end(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    const hit = pressed?.hit;
    pressed = undefined;
    if (!pointers.size) picture.classList.remove("dragging");
    if (hit && e.type === "pointerup") tap(hit);
  }
  function wheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const at = point(e);
    move(at, at, Math.exp(-e.deltaY * 0.01));
  }
  const controller = new AbortController();
  const { signal } = controller;
  picture.addEventListener("pointerdown", down, { signal });
  picture.addEventListener("pointermove", drag, { signal });
  picture.addEventListener("pointerup", end, { signal });
  picture.addEventListener("pointercancel", end, { signal });
  picture.addEventListener("lostpointercapture", end, { signal });
  picture.addEventListener("wheel", wheel, { signal, passive: false });
  return {
    stop: () => controller.abort(),
    fit() {
      zoom = 1;
      picture.style.removeProperty("--zoom");
      scroller.scrollTo(0, 0);
    },
    zoom(factor: number) {
      const { left, top } = scroller.getBoundingClientRect();
      const center = { x: left + scroller.clientWidth / 2, y: top + scroller.clientHeight / 2 };
      move(center, center, factor);
    },
  };
}

export function Viewport({ ref, svg, layout, wide, name, selected, onTap, children }: {
  ref: Ref<ViewportHandle>;
  svg: string;
  layout: NetLayout;
  wide: boolean;
  name: string;
  selected?: Hit;
  onTap: (hit: Hit) => void;
  children?: ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  const controls = useRef<ReturnType<typeof gestures> | null>(null);
  const tap = useRef(onTap);
  tap.current = onTap;

  useImperativeHandle(ref, () => ({ fit: () => controls.current?.fit(), zoom: (factor) => controls.current?.zoom(factor) }), []);
  useLayoutEffect(() => {
    const active = gestures(scroll.current!, drawing.current!, wide, (hit) => tap.current(hit));
    controls.current = active;
    active.fit();
    return active.stop;
  }, [wide]);
  useLayoutEffect(() => {
    const host = drawing.current!;
    host.innerHTML = svg;
    const root = host.querySelector("svg")!;
    root.setAttribute("aria-label", name);
    // The viewBox includes the title, key, and credits. The scroll container supplies the padded height.
    const { width, height } = root.viewBox.baseVal;
    host.style.setProperty("--fit", wide ? `min(100%, ${width}px, ${100 * width / height}cqh)` : "100%");
    return prepareTargets(root, layout);
  }, [svg, layout, name, wide]);
  useLayoutEffect(() => {
    const host = drawing.current!;
    host.querySelector(".is-on")?.classList.remove("is-on");
    if (!selected) return;
    const group = host.querySelector<SVGGElement>(`[data-${selected.kind === "link" ? "edge" : "block"}="${CSS.escape(selected.id)}"]`);
    group?.classList.add("is-on");
    if (selected.kind === "block") group?.querySelector(".net-target")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [svg, layout, selected]);
  return (
    <div className="net-scroll" ref={scroll} tabIndex={0} aria-label="Net picture">
      <div className={wide ? "net-frame" : undefined}>
        <div className="net-picture" ref={drawing} />
      </div>
      {children}
    </div>
  );
}
