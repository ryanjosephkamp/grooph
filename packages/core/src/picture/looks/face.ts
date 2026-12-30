/**
 * Lettering a picture carries with it.
 *
 * The other pictures ask for a font the reader's machine may have, so they measure for the widest one it might be and
 * every line sits loose. A look measures the face it is drawn in, exactly, kerning included, and writes that face into
 * the file: a TrueType font of only the letters the picture uses, about 10 KB, as a `data:` address in its style. An
 * image in a README may fetch nothing, and this fetches nothing. No browser, no file system: the same picture is the
 * same bytes everywhere.
 */
import { FACES, type FaceData } from "./faces.js";

export type FaceName = keyof typeof FACES & string;

/** A letter the face lacks is drawn by the reader's own font; this is about as wide as one is, in thousandths of an em:
 * nothing for an accent set over the letter before it, less for a small raised or lowered figure, and all of it for one that fills a square. */
const strange = (code: number): number => (code >= 0x300 && code < 0x370 ? 0 : code >= 0x2070 && code < 0x20a0 ? 420 : code >= 0x2e80 ? 1000 : 620);

const kerns = new Map<string, Map<string, number>>();
/** A face's pairs, read once from their packed rows. */
function pairsOf(name: FaceName): Map<string, number> {
  let map = kerns.get(name);
  if (!map) {
    kerns.set(name, (map = new Map()));
    for (const [a, rows] of Object.entries(FACES[name]!.kern)) {
      for (const row of rows.split("\n")) {
        const cut = row.indexOf(":");
        for (const b of row.slice(cut + 1)) map.set(a + b, Number(row.slice(0, cut)));
      }
    }
  }
  return map;
}

/** The width of a line in a face, in units, with `track` thousandths of an em added after each letter. */
export function widthIn(name: FaceName, line: string, size: number, track = 0): number {
  const face = FACES[name]!;
  const pairs = pairsOf(name);
  let sum = 0;
  let last = "";
  for (const ch of line) {
    sum += (face.chars[ch]?.[0] ?? strange(ch.codePointAt(0)!)) + (last ? (pairs.get(last + ch) ?? 0) + track : 0);
    last = ch;
  }
  return (sum / 1000) * size;
}

/**
 * Text broken into at most `most` lines no wider than `width`. The breaks are chosen to leave the lines even, so a
 * name in two lines does not end in one short word. A word wider than a line goes on in the next one, broken at a mark
 * where it has one, as a path has; what is left over is cut with an ellipsis.
 */
export function linesIn(name: FaceName, words: string, width: number, size: number, most = 2, track = 0): string[] {
  const w = (s: string): number => widthIn(name, s, size, track);
  const pieces = words.trim().split(/\s+/).filter(Boolean).flatMap((word) => broken(word, width, w).map((text, i) => ({ text, gap: i ? "" : " " })));
  // A line, and the space that stood before it, which a word broken in two has none of.
  const greedy = (room: number): { text: string; gap: string }[] => {
    const out: { text: string; gap: string }[] = [];
    for (const { text, gap } of pieces) {
      const last = out[out.length - 1];
      if (last && w(last.text + gap + text) <= room) last.text += gap + text;
      else out.push({ text, gap });
    }
    return out;
  };
  let lines = greedy(width);
  if (lines.length === 0) return [""];
  if (lines.length > 1 && lines.length <= most) {
    let lo = width / 2;
    let hi = width;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      const tried = greedy(mid);
      if (tried.length === lines.length && tried.every((l) => w(l.text) <= width)) hi = mid;
      else lo = mid;
    }
    lines = greedy(hi);
  }
  const kept = lines.slice(0, most).map((l) => l.text);
  for (const l of lines.slice(most)) kept[most - 1] += l.gap + l.text;
  return kept.map((line) => cut(line, width, w));
}

/** A word in pieces that each fit a line: whole, if it does; else broken after a mark near the end of the line, or where the line is full. */
function broken(word: string, width: number, w: (s: string) => number): string[] {
  const out: string[] = [];
  let rest = [...word];
  while (rest.length > 1 && w(rest.join("")) > width) {
    let lo = 1;
    let hi = rest.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (w(rest.slice(0, mid).join("")) <= width) lo = mid;
      else hi = mid - 1;
    }
    let at = lo;
    while (at > lo / 2 && !/[-/_.:,=&?]/.test(rest[at - 1]!)) at--;
    if (at <= lo / 2) at = lo;
    out.push(rest.slice(0, at).join(""));
    rest = rest.slice(at);
  }
  return [...out, rest.join("")];
}

function cut(line: string, width: number, w: (s: string) => number): string {
  if (w(line) <= width) return line;
  const chars = [...line];
  let lo = 1;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (w(`${chars.slice(0, mid).join("").trimEnd()}…`) <= width) lo = mid;
    else hi = mid - 1;
  }
  return `${chars.slice(0, lo).join("").replace(/[\s,.;:]+$/, "")}…`;
}

export const measures = (name: FaceName): Pick<FaceData, "up" | "down" | "cap" | "x"> => FACES[name]!;

// ─── a font of only the letters used ──────────────────────────────────────

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function base64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ALPHABET[n >> 18]! + ALPHABET[(n >> 12) & 63]! + (i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63]! : "=") + (i + 2 < bytes.length ? ALPHABET[n & 63]! : "=");
  }
  return out;
}
function unbase64(text: string): number[] {
  const out: number[] = [];
  let bits = 0;
  let held = 0;
  for (const ch of text) {
    if (ch === "=") break;
    held = (held << 6) | ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) out.push((held >> (bits -= 8)) & 255);
    held &= 0xffff;
  }
  return out;
}

const u16 = (n: number): number[] => [(n >> 8) & 255, n & 255];
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** A TrueType font that holds `used` and nothing else. Glyph 0 is empty; the rest follow the letters' code order. */
export function fontOf(name: FaceName, used: Iterable<string>, family = "Grooph"): Uint8Array {
  const face = FACES[name]!;
  const chars = [...new Set(used)].filter((ch) => face.chars[ch]).sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
  const id = new Map(chars.map((ch, i) => [ch, i + 1]));
  const records = [[] as number[], ...chars.map((ch) => unbase64(face.chars[ch]![1]))];
  const signed = (r: number[], at: number): number => ((r[at]! << 8) | r[at + 1]!) << 16 >> 16;

  const glyf: number[] = [];
  const loca: number[] = [];
  let [xMin, yMin, xMax, yMax, points, contours] = [0, 0, 0, 0, 0, 0];
  for (const r of records) {
    loca.push(...u32(glyf.length));
    if (r.length === 0) continue;
    xMin = Math.min(xMin, signed(r, 2));
    yMin = Math.min(yMin, signed(r, 4));
    xMax = Math.max(xMax, signed(r, 6));
    yMax = Math.max(yMax, signed(r, 8));
    const n = signed(r, 0);
    contours = Math.max(contours, n);
    points = Math.max(points, signed(r, 10 + (n - 1) * 2) + 1);
    for (const b of r) glyf.push(b);
    while (glyf.length % 4) glyf.push(0);
  }
  loca.push(...u32(glyf.length));
  const advances = [0, ...chars.map((ch) => face.chars[ch]![0])];
  const hmtx = records.flatMap((r, i) => [...u16(advances[i]!), ...u16(r.length ? signed(r, 2) & 0xffff : 0)]);
  const count = records.length;

  // Characters to glyphs: runs of neighboring codes, which take neighboring glyphs.
  const runs: [number, number, number][] = [];
  for (const ch of chars) {
    const code = ch.codePointAt(0)!;
    const last = runs[runs.length - 1];
    if (last && last[1] === code - 1) last[1] = code;
    else runs.push([code, code, id.get(ch)!]);
  }
  runs.push([0xffff, 0xffff, 0]);
  const half = 2 ** Math.floor(Math.log2(runs.length));
  const map = [
    ...runs.flatMap((r) => u16(r[1])), 0, 0,
    ...runs.flatMap((r) => u16(r[0])),
    ...runs.flatMap((r) => u16(r[0] === 0xffff ? 1 : (r[2] - r[0]) & 0xffff)),
    ...runs.flatMap(() => [0, 0]),
  ];
  const cmap = [
    ...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12),
    ...u16(4), ...u16(14 + map.length), ...u16(0), ...u16(runs.length * 2), ...u16(half * 2), ...u16(Math.log2(half)), ...u16((runs.length - half) * 2), ...map,
  ];

  const pairs: [number, number][] = [];
  const known = pairsOf(name);
  for (const a of chars) for (const b of chars) if (known.has(a + b)) pairs.push([(id.get(a)! << 16) | id.get(b)!, known.get(a + b)!]);
  pairs.sort((p, q) => p[0] - q[0]);
  const top = pairs.length ? 2 ** Math.floor(Math.log2(pairs.length)) : 0;
  const kern = [
    ...u16(0), ...u16(1), ...u16(0), ...u16((14 + pairs.length * 6) & 0xffff), ...u16(1),
    ...u16(pairs.length), ...u16(top * 6), ...u16(top ? Math.log2(top) : 0), ...u16((pairs.length - top) * 6),
    ...pairs.flatMap(([k, v]) => [...u32(k), ...u16(v & 0xffff)]),
  ];

  const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
  const label = ascii(family).flatMap((b) => [0, b]);
  const names = [1, 2, 4, 6];
  const head = [
    ...u32(0x10000), ...u32(0x10000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(3), ...u16(1000), ...u32(0), ...u32(0), ...u32(0), ...u32(0),
    ...u16(xMin & 0xffff), ...u16(yMin & 0xffff), ...u16(xMax & 0xffff), ...u16(yMax & 0xffff), ...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0),
  ];
  const tables: [string, number[]][] = [
    ["OS/2", [
      ...u16(4), ...u16(500), ...u16(400), ...u16(5), ...u16(0), ...u16(650), ...u16(600), ...u16(0), ...u16(75), ...u16(650), ...u16(600), ...u16(0), ...u16(350), ...u16(50), ...u16(300), ...u16(0),
      ...new Array<number>(10).fill(0), ...u32(1), ...u32(0), ...u32(0), ...u32(0), ...ascii("GRPH"), ...u16(0x40), ...u16(chars[0]?.codePointAt(0) ?? 32), ...u16(chars[chars.length - 1]?.codePointAt(0) ?? 32),
      ...u16(face.up), ...u16(-face.down & 0xffff), ...u16(0), ...u16(face.up), ...u16(face.down), ...u32(1), ...u32(0), ...u16(face.x), ...u16(face.cap), ...u16(0), ...u16(32), ...u16(1),
    ]],
    ["cmap", cmap],
    ["glyf", glyf],
    ["head", head],
    ["hhea", [...u32(0x10000), ...u16(face.up), ...u16(-face.down & 0xffff), ...u16(0), ...u16(Math.max(...advances)), ...u16(xMin & 0xffff), ...u16(0), ...u16(xMax & 0xffff), ...u16(1), ...new Array<number>(14).fill(0), ...u16(count)]],
    ["hmtx", hmtx],
    ...(pairs.length ? [["kern", kern] as [string, number[]]] : []),
    ["loca", loca],
    ["maxp", [...u32(0x10000), ...u16(count), ...u16(points), ...u16(contours), ...u16(0), ...u16(0), ...u16(2), ...new Array<number>(16).fill(0)]],
    ["name", [...u16(0), ...u16(names.length), ...u16(6 + names.length * 12), ...names.flatMap((n) => [...u16(3), ...u16(1), ...u16(0x409), ...u16(n), ...u16(label.length), ...u16(0)]), ...label]],
    ["post", [...u32(0x30000), ...u32(0), ...u16(-100 & 0xffff), ...u16(50), ...new Array<number>(20).fill(0)]],
  ];

  const sum = (bytes: number[]): number => {
    let n = 0;
    for (let i = 0; i < bytes.length; i += 4) n = (n + (((bytes[i]! << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0)) >>> 0;
    return n;
  };
  const near = 2 ** Math.floor(Math.log2(tables.length));
  const directory = [...u32(0x10000), ...u16(tables.length), ...u16(near * 16), ...u16(Math.log2(near)), ...u16((tables.length - near) * 16)];
  let at = 12 + tables.length * 16;
  const bodies: number[] = [];
  let headAt = 0;
  for (const [tag, bytes] of tables) {
    if (tag === "head") headAt = at;
    directory.push(...ascii(tag), ...u32(sum(bytes)), ...u32(at), ...u32(bytes.length));
    for (const b of bytes) bodies.push(b);
    at += bytes.length;
    while (at % 4) {
      bodies.push(0);
      at++;
    }
  }
  const font = [...directory, ...bodies];
  const whole = (0xb1b0afba - sum(font)) >>> 0;
  u32(whole).forEach((b, i) => (font[headAt + 8 + i] = b));
  return Uint8Array.from(font);
}
