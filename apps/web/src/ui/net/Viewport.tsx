import type { NetLayout } from "@grooph/core/net";
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";

import { hitAt, prepareTargets, type Hit } from "./hits.js";

export type ViewportHandle = { fit(whole?: boolean): void; zoom(factor: number): void };

type Point = { x: number; y: number };
export const zoomOffset = (before: number, after: number, from: number, to: number, ratio: number) =>
  after + (from - before) * ratio - to;

type Tap = (hit: Hit | undefined, twice: boolean) => void;

/** Native scrolling handles the wheel, trackpad, keyboard, and the phone's outline. Scale about the fingers or pointer. */
export function gestures(scroller: HTMLElement, picture: HTMLElement, wide: boolean, flow: NetLayout["flow"], tap: Tap, limit: (value: number) => void) {
  let zoom = 1;
  let last: { at: number; hit: Hit } | undefined;
  const minimum = wide ? 1 / 8 : 1;
  const report = () => limit(zoom <= minimum ? -1 : zoom >= 8 ? 1 : 0);
  const point = (e: PointerEvent | WheelEvent) => ({ x: e.clientX, y: e.clientY });
  let pressed: { id: number; start: Point; hit?: Hit; moved: boolean } | undefined;
  let pending: { hit?: Hit; at: number } | undefined;
  let pinch: (Point & { d: number }) | undefined;
  function move(from: Point, to: Point, factor: number) {
    if (factor === 1) return scroller.scrollBy(from.x - to.x, from.y - to.y);
    const before = picture.getBoundingClientRect();
    if (!before.width || !(factor > 0)) return;
    zoom = Math.min(8, Math.max(minimum, zoom * factor));
    report();
    picture.style.setProperty("--zoom", String(zoom));
    const after = picture.getBoundingClientRect();
    const ratio = after.width / before.width;
    scroller.scrollBy(
      zoomOffset(before.left, after.left, from.x, to.x, ratio),
      zoomOffset(before.top, after.top, from.y, to.y, ratio),
    );
  }
  // Pointer events can be canceled once the browser takes over a native pan.
  // Only a second finger takes scrolling away from the browser.
  function touch(e: TouchEvent) {
    const [a, b] = e.touches;
    if (!a || !b) { pinch = undefined; return; }
    if (e.cancelable) e.preventDefault();
    pressed = undefined;
    const next = {
      x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
      d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
    if (pinch?.d && next.d) move(pinch, next, next.d / pinch.d);
    pinch = next;
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary) return;
    pending = undefined;
    pressed = { id: e.pointerId, start: point(e), hit: hitAt(e.target as Element, e.clientX, e.clientY), moved: false };
    if (e.pointerType === "mouse") {
      try { picture.setPointerCapture(e.pointerId); } catch { /* The pointer is no longer active. */ }
    }
  }
  function drag(e: PointerEvent) {
    if (!pressed || e.pointerId !== pressed.id) return;
    const p = point(e);
    if (!pressed.moved && Math.hypot(p.x - pressed.start.x, p.y - pressed.start.y) < 6) return;
    pressed.moved = true;
    if (e.pointerType !== "mouse") return;
    picture.classList.add("dragging");
    move(pressed.start, p, 1);
    pressed.start = p;
  }
  function end(e: PointerEvent) {
    if (!pressed || e.pointerId !== pressed.id) return;
    if (!pressed.moved && e.type === "pointerup") pending = { hit: pressed.hit, at: e.timeStamp };
    pressed = undefined;
    picture.classList.remove("dragging");
  }
  // Opening the sheet on pointerup can put a button under the finger before the browser sends the click.
  function click() {
    if (!pending) return;
    const { hit, at } = pending;
    pending = undefined;
    const twice = !!hit && hit.id === last?.hit.id && at - last.at < 400;
    last = hit && !twice ? { hit, at } : undefined;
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
  picture.addEventListener("click", click, { signal });
  picture.addEventListener("wheel", wheel, { signal, passive: false });
  for (const event of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) {
    picture.addEventListener(event, touch, { signal, passive: false });
  }
  function center() {
    const room = scroller.getBoundingClientRect();
    const box = picture.getBoundingClientRect();
    scroller.scrollLeft += box.left - room.left + (box.width - scroller.clientWidth) / 2;
  }
  // A scrollbar can change the available width without a change of layout.
  let width = scroller.clientWidth;
  const observer = new ResizeObserver(() => {
    if (width === scroller.clientWidth) return;
    width = scroller.clientWidth;
    if (wide && zoom === 1 && (flow === "up" || flow === "down")) center();
  });
  observer.observe(scroller);
  return {
    stop() {
      controller.abort();
      observer.disconnect();
      picture.classList.remove("dragging");
    },
    fit(whole = false) {
      zoom = 1;
      report();
      picture.style.removeProperty("--zoom");
      picture.style.removeProperty("--opened");
      picture.classList.toggle("net-whole", whole);
      scroller.parentElement?.scrollTo(0, 0);
      scroller.scrollTo(flow === "left" ? scroller.scrollWidth : 0, flow === "up" ? scroller.scrollHeight : 0);
      if (wide && (flow === "up" || flow === "down")) center();
    },
    zoom(factor: number) {
      const { left, top } = scroller.getBoundingClientRect();
      const center = { x: left + scroller.clientWidth / 2, y: top + scroller.clientHeight / 2 };
      move(center, center, factor);
    },
  };
}

export function Viewport({ ref, svg, layout, wide, name, selected, onTap, onLimit }: {
  ref: Ref<ViewportHandle>;
  svg: string;
  layout: NetLayout;
  wide: boolean;
  name: string;
  selected?: Hit;
  onTap: Tap;
  onLimit: (value: number) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  const frames = useRef(0);
  const controls = useRef<ReturnType<typeof gestures> | null>(null);
  const tap = useRef(onTap);
  tap.current = onTap;

  useImperativeHandle(ref, () => ({ fit: (whole) => controls.current?.fit(whole), zoom: (factor) => controls.current?.zoom(factor) }), []);
  useLayoutEffect(() => {
    const host = drawing.current!;
    // Opening a frame adds height. Keep the current reading scale until Fit or a collapse.
    const old = host.querySelector("svg");
    if (wide && old && frames.current < layout.frames.length) {
      const zoom = Number(host.style.getPropertyValue("--zoom")) || 1;
      const scale = old.getBoundingClientRect().width / old.viewBox.baseVal.width / zoom;
      host.style.setProperty("--opened", String(Math.min(1, scale)));
    } else if (frames.current > layout.frames.length) host.style.removeProperty("--opened");
    frames.current = layout.frames.length;
    host.innerHTML = svg;
    const root = host.querySelector("svg")!;
    root.setAttribute("aria-label", name);
    // The viewBox includes any key and credits. The scroll container supplies the padded height.
    const { width, height } = root.viewBox.baseVal;
    const whole = `min(100%, ${width}px, ${100 * width / height}cqh)`;
    host.style.setProperty("--whole", whole);
    host.style.setProperty("--fit", wide ? `max(${width * 0.75}px, var(--opened, 0) * ${width}px, ${whole})` : "100%");
    return prepareTargets(root, layout);
  }, [svg, layout, name, wide]);
  useLayoutEffect(() => {
    const active = gestures(scroll.current!, drawing.current!, wide, layout.flow, (...args) => tap.current(...args), onLimit);
    controls.current = active;
    active.fit();
    return active.stop;
  }, [wide, layout.flow, onLimit]);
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
    if (target) scroll.current?.parentElement?.scrollTo(0, 0);
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [svg, layout, selected]);
  return (
    <div className="net-scroll" role="region" ref={scroll} tabIndex={0} aria-label="Net picture"
      onClick={(e) => { if (e.target === e.currentTarget || e.target === e.currentTarget.firstElementChild) onTap(undefined, false); }}>
      <div className={wide ? "net-frame" : undefined}>
        <div className="net-picture" ref={drawing} />
      </div>
    </div>
  );
}
