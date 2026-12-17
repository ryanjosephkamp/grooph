import { esc, fmt, frame, inkFor, rect, text, wrap, type Ink, type PictureTheme } from "../picture/svg.js";
import { FAMILY_HUE, FAMILY_LABEL, type Family, type BlockKind, type Net } from "./types.js";
import {
  DETAIL_SIZE, FAMILY_COLOR, NAME_SIZE, annotation, fitText, netWidth, nameOf, repeatLabel, footer, isJoin, isWave, layoutNet, nameInset, stack, ties,
  type NetBox, type NetLayoutOptions, type NetRoute,
} from "./layout.js";
import { netOutline } from "./outline.js";

export type NetPictureOptions = NetLayoutOptions & { theme?: PictureTheme; legend?: boolean; title?: boolean; summary?: string };

function pill(x: number, y: number, value: string, options: { size: number; ink: string; fill: string }) {
  const { size, ink, fill } = options;
  const width = netWidth(value, size, "bold") + size * 1.1;
  const height = size * 1.55;
  return {
    width,
    svg: rect(x, y - size * 1.08, width, height, { fill, rx: height / 2 }) +
      text(x + width / 2, y, value, { size, weight: "bold", fill: ink, anchor: "middle" }),
  };
}

const move = (x: number, y: number) => `translate(${fmt(x)} ${fmt(y)})`;
const stroke = (path: string, color: string, width = 1.4, dash = "") =>
  `<path d="${path}" fill="none" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ""} style="stroke:${color}"/>`;
const circle = (x: number, y: number, radius: number, fill: string, color?: string) =>
  `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${radius}" stroke-width="1.4" style="fill:${fill}${color ? `;stroke:${color}` : ""}"/>`;

// Paths keep the operators and the wave legible even when the PNG renderer has no math face.
const operators = {
  add: "M-6 0H6M0 -6V6",
  concat: "M-2.4 -6V6M2.4 -6V6",
  multiply: "M-4.5 -4.5L4.5 4.5M4.5 -4.5L-4.5 4.5",
  wave: "M-8 0Q-4 -11 0 0T8 0",
};
type Operator = keyof typeof operators;
function operator(kind: Operator, x: number, y: number, color: string, ink: Ink, scale = 1): string {
  return `<g data-symbol="${kind}" transform="${move(x, y)} scale(${fmt(scale)})">` +
    circle(0, 0, 11, ink("surface"), color) + stroke(operators[kind], color, 1.8) + "</g>";
}

const cylinder = "M1 3a5 2 0 1 0 10 0a5 2 0 1 0 -10 0V9a5 2 0 0 0 10 0V3M1 6a5 2 0 0 0 10 0";
const marks: Partial<Record<BlockKind, string>> = {
  dataset: cylinder, store: cylinder,
  preprocess: "M1 1H11L7 6V10L5 11V6Z",
  model: "M1 3L6 1L11 3V9L6 11L1 9ZM1 3L6 5L11 3M6 5V11",
  loss: "M1 1V11H11M3 3Q7 4 7 8L11 9",
  optimizer: "M2 6a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M6 0V2M6 10V12M0 6H2M10 6H12M2 2L3 3M9 9L10 10M2 10L3 9M9 3L10 2M5 6H7",
  metric: "M1 10V7M5 10V2M9 10V5",
  retriever: "M1 5a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M8 8L11 11",
  prompt: "M1 1H11V9H5L2 11V9H1ZM3 4H9M3 6H7",
};
const lock = "M2 5H10V11H2ZM3.5 5V3a2.5 2.5 0 0 1 5 0V5";
const fold = "M1 2L7 6L1 10Z";
const faded = (paths: string[] | undefined, path?: string) => path && paths && !paths.includes(path) ? ' opacity="0.2"' : "";

function blockSvg(box: NetBox, ink: Ink, path?: string): { shape: string; label: string } {
  const { block, width: w, height: h, family, open, name, params, extra, badge, tag, repeat, inside } = box;
  const token = FAMILY_COLOR[family];
  const color = ink(token);
  const state = block.kind === "state" && !inside;
  const end = family === "ends" && !inside && !state;
  const join = isJoin(box);
  const wave = isWave(box);
  const mark = typeof block.kind === "string" && marks[block.kind];
  const dot = box.weighted;
  const title = [name || nameOf(block), params, ...extra].filter(Boolean).join(" · ");
  let parts = [`<g data-block="${esc(box.id)}" data-family="${family}" transform="${move(box.x, box.y)}"${faded(block.paths, path)}><title>${esc(title)}</title>`];
  const radius = state ? h / 2 : open ? 13 : 8;
  const draw = (x: number, y: number) => {
    const base = token === "ink-3" && !open ? "surface-2" : "surface";
    parts.push(rect(x, y, w, h, { rx: radius, fill: ink(base), mark: "card" }));
    parts.push(`<g fill-opacity="${open ? 0.035 : 0.1}">` + rect(x, y, w, h, {
      rx: radius, fill: token === "ink-3" ? "none" : color, stroke: color, width: open ? 1.1 : 1.3,
      dash: block.frozen ? "4 3" : "", mark: "card",
    }) + "</g>");
  };
  if (!join && !wave && stack(box)) {
    if (block.parallel) {
      for (const d of [8, 4]) {
        parts.push(`<g transform="rotate(${fmt(d * Math.min(0.5, 27.5 / Math.max(w, h)))} ${fmt(w / 2)} ${fmt(h / 2)})">`);
        draw(d, d);
        parts.push("</g>");
      }
    } else draw(5, 5);
  }
  if (!join && !wave && (!end || block.frozen || repeat && !open)) draw(0, 0);
  if (wave || join) parts.push(operator(wave ? "wave" : block.kind as Operator, 11, 11, color, ink));
  const shape = parts.join("") + "</g>";
  parts = [`<g transform="${move(box.x, box.y)}"${faded(block.paths, path)}>`];
  const label = repeatLabel(box);
  if (label) parts.push(text(label.x - box.x, h / 2 + 4, `${repeat} ×`, { size: NAME_SIZE, weight: "bold", fill: ink("ink") }));
  if (dot) parts.push(circle(w - 7, 7, 2.5, color));

  const row = box.header - box.paramLines.length * 15 - (footer(box) ? 19 : 0) - extra.length * 14;
  const center = row / 2;
  const aside = annotation(box);
  let y = center + 4;
  if (wave || join) {
    if (!aside) return { shape, label: "" };
    parts.push(`<g transform="${move(aside.x - box.x, aside.y - box.y)}">`);
    y = name ? 11 : -3;
    if (name) for (const [i, line] of (box.aside?.lines ?? [name]).entries()) {
      if (i) y += 14;
      parts.push(text(aside.width / 2, y, fitText(line, aside.width, NAME_SIZE, "bold"), { size: NAME_SIZE, weight: "bold", anchor: "middle", fill: ink("ink") }));
    }
  } else {
    if (mark) parts.push(`<g transform="${move(8, center - 6)}">${stroke(mark, color, 1.35)}</g>`);
    const inset = nameInset(box);
    const room = w - inset - 12 - (dot ? 4 : 0);
    parts.push(text(open ? 10 + inset + (box.titleRight ? w - box.titleWidth : 0) : (w + inset - (dot ? 3 : 0)) / 2, center + 4, fitText(name, room, NAME_SIZE, "bold"),
      { size: NAME_SIZE, weight: "bold", fill: ink("ink"), anchor: open ? "start" : "middle" }));
  }
  for (const line of [...box.paramLines, ...extra]) {
    y += 14;
    parts.push(text(aside ? 0 : open ? 10 : w / 2, y, fitText(line, aside?.width ?? w - 16, DETAIL_SIZE, "mono"),
      { size: DETAIL_SIZE, weight: "mono", fill: ink("ink-2"), anchor: open || aside ? "start" : "middle" }));
  }
  if (footer(box)) {
    y = box.header - 10;
    let x = 8;
    if (block.frozen) {
      parts.push(`<g transform="${move(x, y - 9)}">${stroke(lock, color)}</g>`);
      x += 15;
    }
    for (const s of [badge, tag]) {
      if (!s) continue;
      const p = pill(x, y, s, { size: 9.5, ink: s === badge ? ink("surface") : ink("accent"), fill: s === badge ? ink("ink-2") : ink("accent-soft") });
      parts.push(p.svg);
      x += p.width + 5;
    }
    if (inside && !open) {
      parts.push(`<g transform="${move(x, y - 9)}">${stroke(fold, color)}</g>`);
      parts.push(text(x + 12, y, `${inside} inside`, { size: DETAIL_SIZE, fill: ink("ink-2") }));
    }
    if (repeat && !open) parts.push(text((aside?.width ?? w) - 9, y, `× ${repeat}`, { size: NAME_SIZE, weight: "bold", anchor: "end", fill: color }));
  }
  if (aside) parts.push("</g>");
  return { shape, label: parts.join("") + "</g>" };
}

const dash = (role: NetRoute["role"]) => role === "condition" ? "1.5 3" : role === "gradient" ? "5 3" : role === "update" ? "9 3 2 3" : "";
function shaftMark(ink: Ink, fork: boolean, offset = 0): string {
  const d = fork ? "M-5 0L0 -5H5M-5 0L0 5H5" : "M-5 5L1 -5M-1 5L5 -5";
  const mark = fork ? "broadcast" : "stop-gradient";
  return `<g data-${mark}="" transform="${move(offset, 0)}" fill="none" stroke-linecap="round">` +
    `<path d="${d}" stroke-width="3.8" style="stroke:${ink("surface")}"/>` +
    `<g><path d="${d}" stroke-width="1.8" style="stroke:${ink("ink")}"/></g></g>`;
}

function linkSvg(link: NetRoute, ink: Ink, path?: string): string {
  const { points, role } = link;
  const first = points[0]!;
  let d = `M${fmt(first.x)} ${fmt(first.y)}`;
  let arrow = "";
  const color = ink(role === "skip" ? "ink" : "ink-2");
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, c = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (c) {
      const r = Math.min(6, len / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
      d += `L${fmt(b.x + Math.sign(a.x - b.x) * r)} ${fmt(b.y + Math.sign(a.y - b.y) * r)}` +
        `Q${fmt(b.x)} ${fmt(b.y)} ${fmt(b.x + Math.sign(c.x - b.x) * r)} ${fmt(b.y + Math.sign(c.y - b.y) * r)}`;
    } else {
      const x = Math.sign(a.x - b.x), y = Math.sign(a.y - b.y);
      const inset = link.bus ? 0 : Math.min(3, len / 2);
      d += `L${fmt(b.x + inset * x)} ${fmt(b.y + inset * y)}`;
      if (!link.bus) {
        const angle = Math.atan2(-y, -x) * 180 / Math.PI;
        arrow = `<g transform="${move(b.x, b.y)} rotate(${angle})"><path d="M0 0L-8 4L-8 -4Z" style="fill:${color}"/></g>`;
      }
    }
  }
  const mark = link.mark;
  const offset = link.broadcast && link.stopGradient ? 8 : 0;
  const symbols = mark ? `<g transform="${move(mark.x, mark.y)} rotate(${fmt(mark.angle)})">` +
    (link.stopGradient ? shaftMark(ink, false, -offset) : "") + (link.broadcast ? shaftMark(ink, true, offset) : "") + "</g>" : "";
  return `<g data-link="${esc(link.id)}" data-edge="${esc(link.id)}"${faded(link.paths, path)}>` +
    stroke(d, color, role === "skip" ? 1.8 : 1.4, dash(role)) + arrow + symbols + "</g>";
}

function captions(link: NetRoute, ink: Ink, path?: string): string {
  if (!link.captions.length) return "";
  return `<g${faded(link.paths, path)}>` + link.captions.map(({ x, y, width, height, text: value, kind, rotate }) =>
    rotate ? `<g transform="${move(x + width / 2, y + height / 2)} rotate(-90)">${text(0, 3, value, { size: DETAIL_SIZE, fill: ink("ink-3"), weight: "mono", anchor: "middle" })}</g>` :
    kind === "tag" ? pill(x, y + 10.5, value, { size: 9.5, fill: ink("accent-soft"), ink: ink("accent") }).svg :
      text(x + width / 2, y + height - 3, value, { size: DETAIL_SIZE, fill: ink(kind === "shape" ? "ink-3" : "ink"), weight: kind === "shape" ? "mono" : "bold", anchor: "middle" }),
  ).join("") + "</g>";
}

/** An interactive view can reuse the layout it needs for hit targets and folded links. */
export function netPicture(net: Net, options: NetPictureOptions = {}, layout = layoutNet(net, options)): string {
  const theme = options.theme ?? "auto";
  const ink = inkFor(theme);
  const { boxes, frames, links, width } = layout;
  const blocks = [...frames, ...boxes];
  const title = net.name || net.id;
  const body: string[] = [];
  const margin = 17;
  const room = width - margin * 2;
  let y = 12;
  if (options.title !== false) for (const line of wrap(title, room, 17, 3, "bold")) {
    body.push(text(margin, y += 21, fitText(line, room, 17, "bold"), { size: 17, weight: "bold", fill: ink("ink") }));
  }
  const path = net.paths?.find((p) => p.id === options.path);
  if (path) body.push(text(margin, y += 19, fitText(path.name, room, NAME_SIZE, "bold"), { size: NAME_SIZE, weight: "bold", fill: ink("accent") }));
  y += 9;
  body.push(`<g transform="${move(0, y)}">`);
  const drawings = blocks.map((box) => blockSvg(box, ink, options.path));
  body.push('<g data-net-shapes="">');
  for (const drawing of drawings.slice(0, frames.length)) body.push(drawing.shape);
  for (const box of boxes) if (stack(box) && (isJoin(box) || isWave(box))) {
    body.push(`<g${faded(box.block.paths, options.path)}>`);
    for (const d of box.block.parallel ? [8, 4] : [5]) {
      body.push(circle(box.x + 11 + d, box.y + 11 + d, 11, ink("surface"), ink(FAMILY_COLOR[box.family])));
    }
    body.push("</g>");
  }
  for (const link of links) body.push(linkSvg(link, ink, options.path));
  for (const drawing of drawings.slice(frames.length)) body.push(drawing.shape);
  body.push("</g>");
  for (const drawing of drawings) body.push(drawing.label);
  for (const link of links) body.push(captions(link, ink, options.path));
  body.push("</g>");
  y += layout.height;

  function paragraph(value: string, mono = false): void {
    const weight = mono ? "mono" : "regular";
    y += 4;
    for (const line of wrap(value, room, 11, Infinity, weight)) {
      body.push(text(margin, y += 15, fitText(line, room, 11, weight), { size: 11, weight, fill: ink("ink-2") }));
    }
  }
  if (options.legend !== false && blocks.length) {
    const start = body.length, top = y;
    const active = blocks.filter((b) => !faded(b.block.paths, options.path));
    const visible = links.filter((l) => !faded(l.paths, options.path));
    body.push(`<g data-key="">`, rect(margin, y += 6, room, 1, { fill: ink("line-strong") }));
    let x = margin;
    y += 19;
    function row() {
      if (x > margin) y += 21;
      x = margin;
    }
    function key(label: string, icon: (x: number, y: number) => string, space = 18): void {
      const value = fitText(label, room - space, 11);
      const w = netWidth(value, 11) + space;
      if (x > margin && x + w > width - margin) {
        x = margin;
        y += 21;
      }
      body.push(icon(x, y - 4), text(x + space, y, value, { size: 11, fill: ink("ink-2") }));
      x += w + 13;
    }
    for (const family of Object.keys(FAMILY_HUE) as Family[]) {
      if (!active.some((b) => b.family === family)) continue;
      const color = ink(FAMILY_COLOR[family]);
      key(FAMILY_LABEL[family], (x, y) => rect(x, y - 5, 11, 10, { fill: color, rx: 3 }));
    }
    if (x > margin) {
      row();
      body.splice(start + 2, 0, `<g data-families="${y - top - 25}">`);
      body.push("</g>");
    }
    for (const [kind, name] of [["add", "Add"], ["concat", "Concatenate"], ["multiply", "Multiply element by element"], ["wave", "Sinusoidal encoding"]] as const) {
      if (active.some((b) => kind === "wave" ? isWave(b) : isJoin(b) && b.block.kind === kind)) {
        key(name, (x, y) => operator(kind, x + 7, y, ink(kind === "wave" ? FAMILY_COLOR.embedding : "ink-2"), ink, 0.63), 19);
      }
    }
    if (active.some((b) => b.weighted)) key("Trained weights", (x, y) => circle(x + 5, y, 2.8, ink("ink-2")), 13);
    if (active.some((b) => b.block.frozen)) key("Frozen", (x, y) => `<g transform="${move(x, y - 6)}">${stroke(lock, ink("ink-2"))}</g>`);
    row();
    const roles = new Set(visible.map((l) => l.role ?? "data"));
    if (roles.size === 1 && !visible.some((l) => l.broadcast || l.stopGradient)) roles.delete("data");
    for (const role of ["data", "skip", "condition", "gradient", "update"] as const) {
      if (!roles.has(role)) continue;
      const label = role[0]!.toUpperCase() + role.slice(1);
      key(label, (x, y) => '<g data-edge="">' +
        stroke(`M${fmt(x)} ${fmt(y)}h24`, ink(role === "skip" ? "ink" : "ink-2"), role === "skip" ? 1.8 : 1.4, dash(role)) + "</g>", 30);
    }
    for (const [field, name] of [["broadcast", "Broadcast"], ["stopGradient", "Stop gradient"]] as const) {
      if (visible.some((l) => l[field])) key(name, (x, y) =>
        `<g data-edge="" transform="${move(x + 7, y)}">${stroke("M-7 0H7", ink("ink-2"))}${shaftMark(ink, field === "broadcast")}</g>`, 20);
    }
    if (net.paths?.length && !options.path) {
      row();
      for (const p of net.paths) {
        const name = fitText(p.name, 145, 9.5, "bold");
        const tag = pill(0, 0, name, { size: 9.5, ink: ink("accent"), fill: ink("accent-soft") });
        const w = tag.width + (p.description ? 7 + netWidth(p.description, 11) : 0);
        if (x > margin && x + w > width - margin) {
          x = margin;
          y += 21;
        }
        body.push(`<g data-path="${esc(p.id)}" transform="${move(x, y)}">${tag.svg}</g>`);
        if (p.description) body.push(text(x + tag.width + 7, y, fitText(p.description, room - tag.width - 7, 11),
          { size: 11, fill: ink("ink-2") }));
        x += w + 13;
      }
    }
    if (x === margin && y > top + 25) y -= 21;
    for (const [name, badge] of ties(net)) {
      const names = net.blocks.filter((b) => b.weights === name && !faded(b.paths, options.path)).map(nameOf);
      if (!names.length) continue;
      paragraph(`${badge} · Shared weights “${name}” · ${names.join(", ")}`);
    }
    if (body.length === start + 2) {
      body.length = start;
      y = top;
    } else body.push("</g>");
  }
  if (net.symbols?.length) paragraph(net.symbols.map((s) =>
    s.name + (s.value?.trim() ? ` = ${s.value}` : "") + (s.meaning ? `: ${s.meaning.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : ""),
  ).join(" · "), true);
  const source = net.sources?.[0];
  if (source) {
    const credit = [source.authors || source.title, source.year, source.figure].filter(Boolean).join(", ");
    paragraph(`After ${credit.replace(/\.$/, "")}.`);
  }
  return frame(width, y + margin, title, theme, ink, body.join(""), "net", options.summary ?? netOutline(net, options));
}
