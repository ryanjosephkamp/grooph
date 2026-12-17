import type { NetLayout } from "@grooph/core/net";
import { useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";

import { hitAt, prepareTargets, type Hit } from "./hits.js";

export type ViewportHandle = { fit(whole?: boolean): void; zoom(factor: number): void };

type Point = { x: number; y: number };
export const zoomOffset = (before: number, after: number, from: number, to: number, ratio: number) =>
  after + (from - before) * ratio - to;

type Tap = (hit: Hit | undefined, twice: boolean) => void;

/** Native scrolling handles the wheel, trackpad, keyboard, and the phone's outline. Scale about the fingers or pointer. */
function gestures(scroller: HTMLElement, picture: HTMLElement, wide: boolean, flow: NetLayout["flow"], tap: Tap) {
  let zoom = 1;
  let last: { at: number; hit: Hit } | undefined;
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
    const click = pressed;
    pressed = undefined;
    if (!pointers.size) picture.classList.remove("dragging");
    if (!click || e.type !== "pointerup") return;
    const { hit } = click;
    const twice = !!hit && hit.id === last?.hit.id && e.timeStamp - last.at < 400;
    last = hit && !twice ? { hit, at: e.timeStamp } : undefined;
    tap(hit, twice);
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
    fit(whole = false) {
      zoom = 1;
      picture.style.removeProperty("--zoom");
      picture.classList.toggle("net-whole", whole);
      const x = scroller.scrollWidth - scroller.clientWidth;
      // A wide drawing can still have its outline below it on a tablet.
      const outline = picture.parentElement?.nextElementSibling;
      const y = scroller.scrollHeight - scroller.clientHeight - (outline?.getBoundingClientRect().height ?? 0);
      scroller.scrollTo(!wide || flow === "right" ? 0 : flow === "left" ? x : x / 2, wide && flow === "up" ? y : 0);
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
  onTap: Tap;
  children?: ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  const controls = useRef<ReturnType<typeof gestures> | null>(null);
  const tap = useRef(onTap);
  tap.current = onTap;

  useImperativeHandle(ref, () => ({ fit: (whole) => controls.current?.fit(whole), zoom: (factor) => controls.current?.zoom(factor) }), []);
  useLayoutEffect(() => {
    const host = drawing.current!;
    host.innerHTML = svg;
    const root = host.querySelector("svg")!;
    root.setAttribute("aria-label", name);
    // The viewBox includes the title, key, and credits. The scroll container supplies the padded height.
    const { width, height } = root.viewBox.baseVal;
    const whole = `min(100%, ${width}px, ${100 * width / height}cqh)`;
    host.style.setProperty("--whole", whole);
    host.style.setProperty("--fit", wide ? `max(${width * 0.75}px, ${whole})` : "100%");
    return prepareTargets(root, layout);
  }, [svg, layout, name, wide]);
  useLayoutEffect(() => {
    const active = gestures(scroll.current!, drawing.current!, wide, layout.flow, (...args) => tap.current(...args));
    controls.current = active;
    active.fit();
    return active.stop;
  }, [wide, layout.flow]);
  useLayoutEffect(() => {
    const host = drawing.current!;
    host.querySelector(".is-on")?.classList.remove("is-on");
    if (!selected) return;
    const link = selected.kind === "link";
    const id = link ? layout.links.find((l) => l.ids.includes(selected.id))?.id : selected.id;
    if (!id) return;
    const group = host.querySelector<SVGGElement>(`[data-${link ? "edge" : "block"}="${CSS.escape(id)}"]`);
    group?.classList.add("is-on");
    const target = link ? host.querySelector(`[data-link="${CSS.escape(id)}"] .net-target`) : group?.querySelector(".net-target");
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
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
