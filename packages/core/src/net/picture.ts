import { esc, fmt, frame, inkFor, pill, rect, text, textWidth, truncate, wrap, type Ink, type PictureTheme } from "../picture/svg.js";
import { FAMILY_LABEL, hasWeights, type BlockKind, type Net } from "./types.js";
import {
  DETAIL_SIZE, FAMILY_COLOR, NAME_SIZE, footer, isJoin, isWave, layoutNet, nameInset, stack, ties,
  type NetBox, type NetLayoutOptions, type NetRoute,
} from "./layout.js";
import { netOutline } from "./outline.js";

export type NetPictureOptions = NetLayoutOptions & { theme?: PictureTheme; legend?: boolean };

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
  return `<g data-symbol="${kind}" transform="${move(x, y)} scale(${scale})">` +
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

function blockSvg(box: NetBox, ink: Ink, path?: string): string {
  const { block, width: w, height: h, family, open, name, params, extra, badge, tag, repeat, inside } = box;
  const token = FAMILY_COLOR[family];
  const color = ink(token);
  const state = block.kind === "state" && !inside;
  const end = family === "ends" && !inside && !state;
  const join = isJoin(box);
  const wave = isWave(box);
  const mark = typeof block.kind === "string" && marks[block.kind];
  const dot = hasWeights(block);
  const title = [name, params, ...extra].filter(Boolean).join(" · ");
  const parts = [`<g data-block="${esc(box.id)}" data-family="${family}" transform="${move(box.x, box.y)}"${faded(block.paths, path)}><title>${esc(title)}</title>`];
  const radius = state ? h / 2 : open ? 13 : 8;
  const draw = (x: number, y: number) => {
    const base = token === "ink-3" && !open ? "surface-2" : "surface";
    parts.push(rect(x, y, w, h, { rx: radius, fill: ink(base) }));
    if (token !== "ink-3") parts.push(`<g fill-opacity="${open ? 0.035 : 0.1}">${rect(x, y, w, h, { rx: radius, fill: color })}</g>`);
    parts.push(rect(x, y, w, h, { rx: radius, stroke: color, width: open ? 1.1 : 1.3, dash: block.frozen ? "4 3" : "", mark: "card" }));
  };
  if (stack(box)) {
    if (block.parallel) {
      for (const d of [8, 4]) {
        parts.push(`<g transform="rotate(${fmt(Math.min(d / 2, 220 / Math.max(w, h)))} ${fmt(w / 2)} ${fmt(h / 2)})">`);
        draw(d, d / 2);
        parts.push("</g>");
      }
    } else draw(5, 4);
  }
  if ((!end && !wave && !join) || block.frozen || repeat && !open) draw(0, 0);
  if (repeat && open) parts.push(text(-8, h / 2 + 4, `${repeat} ×`, { size: NAME_SIZE, weight: "bold", anchor: "end", fill: ink("ink") }));
  if (dot) parts.push(circle(w - 7, 7, 2.5, color));

  const row = box.header - (params ? 15 : 0) - (footer(box) ? 19 : 0) - extra.length * 14;
  const center = row / 2;
  if (join) parts.push(operator(block.kind as Operator, w / 2, center, color, ink));
  else {
    if (wave) parts.push(operator("wave", 13, center, color, ink));
    if (mark) parts.push(`<g transform="${move(8, center - 6)}">${stroke(mark, color, 1.35)}</g>`);
    const inset = nameInset(box);
    const room = w - inset - 12 - (dot ? 4 : 0);
    parts.push(text(open ? 10 + inset : (w + inset - (dot ? 3 : 0)) / 2, center + 4, truncate(name, room, NAME_SIZE, "bold"),
      { size: NAME_SIZE, weight: "bold", fill: ink("ink"), anchor: open ? "start" : "middle" }));
  }
  let y = center + 4;
  for (const line of [params, ...extra].filter(Boolean)) {
    y += 14;
    parts.push(text(open ? 10 : w / 2, y, truncate(line, w - 16, DETAIL_SIZE, "mono"),
      { size: DETAIL_SIZE, weight: "mono", fill: ink("ink-2"), anchor: open ? "start" : "middle" }));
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
      const p = pill(x, y, s, { size: 9.6, ink: s === badge ? ink("surface") : ink("accent"), fill: s === badge ? ink("ink-2") : ink("accent-soft") });
      parts.push(p.svg);
      x += p.width + 5;
    }
    if (inside && !open) {
      parts.push(`<g transform="${move(x, y - 9)}">${stroke(fold, color)}</g>`);
      parts.push(text(x + 12, y, `${inside} inside`, { size: DETAIL_SIZE, fill: ink("ink-2") }));
    }
    if (repeat && !open) parts.push(text(w - 9, y, `× ${repeat}`, { size: NAME_SIZE, weight: "bold", anchor: "end", fill: color }));
  }
  return parts.join("") + "</g>";
}

const dash = (role: NetRoute["role"]) => role === "condition" ? "1 4" : role === "gradient" || role === "update" ? "5 3" : "";
const slash = (x: number, y: number, angle: number, ink: Ink) =>
  `<g transform="${move(x, y)} rotate(${angle})">${stroke("M-5 5L1 -5M-1 5L5 -5", ink("ink"), 1.8)}</g>`;

function linkSvg(link: NetRoute, ink: Ink, path?: string): string {
  const { points, role } = link;
  const first = points[0]!;
  let d = `M${fmt(first.x)} ${fmt(first.y)}`;
  let longest = 0, stop = "", arrow = "";
  const color = ink(role === "skip" ? "ink" : "ink-2");
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, c = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (link.stopGradient && len > longest) {
      longest = len;
      stop = slash((a.x + b.x) / 2, (a.y + b.y) / 2, angle, ink);
    }
    if (c) {
      const r = Math.min(6, len / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
      d += `L${fmt(b.x + Math.sign(a.x - b.x) * r)} ${fmt(b.y + Math.sign(a.y - b.y) * r)}` +
        `Q${fmt(b.x)} ${fmt(b.y)} ${fmt(b.x + Math.sign(c.x - b.x) * r)} ${fmt(b.y + Math.sign(c.y - b.y) * r)}`;
    } else {
      d += `L${fmt(b.x)} ${fmt(b.y)}`;
      arrow = `<path transform="${move(b.x, b.y)} rotate(${angle})" d="M0 0L-7 -3.6V3.6Z" style="fill:${color}"/>`;
    }
  }
  return `<g data-link="${esc(link.id)}" data-edge="${esc(link.id)}"${faded(link.paths, path)}>` +
    stroke(d, color, role === "skip" ? 1.8 : 1.4, dash(role)) + arrow + stop + "</g>";
}

function captions(link: NetRoute, ink: Ink, path?: string): string {
  if (!link.captions.length) return "";
  return `<g${faded(link.paths, path)}>` + link.captions.map(({ x, y, width, height, text: value, kind }) =>
    kind === "tag" ? pill(x, y + 10.5, value, { size: 9.6, fill: ink("accent-soft"), ink: ink("accent") }).svg :
      text(x + width / 2, y + height - 3, value, { size: DETAIL_SIZE, fill: ink(kind === "shape" ? "ink-3" : "ink"), weight: kind === "shape" ? "mono" : "bold", anchor: "middle" }),
  ).join("") + "</g>";
}

export function netPicture(net: Net, options: NetPictureOptions = {}): string {
  const theme = options.theme ?? "auto";
  const ink = inkFor(theme);
  const layout = layoutNet(net, options);
  const { boxes, frames, links, width } = layout;
  const blocks = [...frames, ...boxes];
  const title = net.name || net.id;
  const body = [`<desc>${esc(netOutline(net))}</desc>`];
  const margin = 17;
  const room = width - margin * 2;
  let y = 12;
  for (const line of wrap(title, room, 17, 3, "bold")) {
    body.push(text(margin, y += 21, line, { size: 17, weight: "bold", fill: ink("ink") }));
  }
  const path = net.paths?.find((p) => p.id === options.path);
  if (path) body.push(text(margin, y += 19, truncate(path.name, room, NAME_SIZE, "bold"), { size: NAME_SIZE, weight: "bold", fill: ink("accent") }));
  y += 9;
  body.push(`<g transform="${move(0, y)}">`);
  for (const box of frames) body.push(blockSvg(box, ink, options.path));
  for (const link of links) body.push(linkSvg(link, ink, options.path));
  for (const box of boxes) body.push(blockSvg(box, ink, options.path));
  for (const link of links) body.push(captions(link, ink, options.path));
  body.push("</g>");
  y += layout.height;

  function paragraph(value: string, mono = false): void {
    const weight = mono ? "mono" : "regular";
    y += 4;
    for (const line of wrap(value, room, 11, Infinity, weight)) {
      body.push(text(margin, y += 15, line, { size: 11, weight, fill: ink("ink-2") }));
    }
  }
  if (options.legend !== false && blocks.length) {
    body.push(`<g data-key="">`, rect(margin, y += 6, room, 1, { fill: ink("line-strong") }));
    let x = margin;
    y += 19;
    function key(label: string, icon: (x: number, y: number) => string, space = 18): void {
      const value = truncate(label, room - space, 11);
      const w = textWidth(value, 11) + space;
      if (x > margin && x + w > width - margin) {
        x = margin;
        y += 21;
      }
      body.push(icon(x, y - 4), text(x + space, y, value, { size: 11, fill: ink("ink-2") }));
      x += w + 13;
    }
    for (const family of new Set(blocks.map((b) => b.family))) {
      const color = ink(FAMILY_COLOR[family]);
      key(FAMILY_LABEL[family], (x, y) => rect(x, y - 5, 11, 10, { fill: color, rx: 3 }));
    }
    for (const [kind, name] of [["add", "Add"], ["concat", "Concatenate"], ["multiply", "Multiply element by element"], ["wave", "Sinusoidal encoding"]] as const) {
      if (boxes.some((b) => kind === "wave" ? isWave(b) : isJoin(b) && b.block.kind === kind)) {
        key(name, (x, y) => operator(kind, x + 7, y, ink("ink-2"), ink, 0.63), 19);
      }
    }
    if (blocks.some((b) => hasWeights(b.block))) key("Trained weights", (x, y) => circle(x + 5, y, 2.8, ink("ink-2")), 13);
    if (blocks.some((b) => b.block.frozen)) key("Frozen", (x, y) => `<g transform="${move(x, y - 6)}">${stroke(lock, ink("ink-2"))}</g>`);
    for (const role of new Set(links.map((l) => l.role ?? "data"))) {
      const label = role[0]!.toUpperCase() + role.slice(1);
      key(label, (x, y) => stroke(`M${fmt(x)} ${fmt(y)}h20`, ink("ink-2"), role === "skip" ? 1.8 : 1.4, dash(role)), 26);
    }
    if (links.some((l) => l.back)) key("Return", (x, y) => stroke(`M${fmt(x)} ${fmt(y + 4)}h11v-8h-11m3 -3l-3 3 3 3`, ink("ink-2")));
    if (links.some((l) => l.stopGradient)) key("Stop gradient", (x, y) => slash(x + 6, y, 0, ink));
    if (net.paths?.length) {
      x = margin;
      y += 22;
      for (const p of net.paths) {
        key(p.description ? `${p.name} · ${p.description}` : p.name,
          (x, y) => rect(x, y - 6, 14, 12, { fill: ink("accent-soft"), stroke: ink("accent"), rx: 6 }), 19);
      }
    }
    for (const [name, badge] of ties(net)) {
      if (!blocks.some((b) => b.badge === badge)) continue;
      const names = blocks.filter((b) => b.badge === badge).map((b) => b.name);
      paragraph(`${badge} · Shared weights “${name}” · ${names.join(", ")}`);
    }
    body.push("</g>");
  }
  if (net.symbols?.length) paragraph(net.symbols.map((s) =>
    s.name + (s.value !== undefined ? ` = ${s.value}` : "") + (s.meaning ? ` (${s.meaning})` : ""),
  ).join(" · "), true);
  const source = net.sources?.[0];
  if (source) {
    const credit = [source.authors || source.title, source.year, source.figure].filter(Boolean).join(", ");
    paragraph(`After ${credit.replace(/\.$/, "")}.`);
  }
  return frame(width, y + margin, title, theme, ink, body.join(""), "net");
}
