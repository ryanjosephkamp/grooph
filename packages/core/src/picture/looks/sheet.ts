/**
 * What the looks share: a sheet to draw on. It knows the look's colors in light and in dark, sets lines in the look's
 * own faces, remembers which letters were used, and writes the file.
 */
import { esc } from "../../xml.js";
import type { PictureTheme } from "../svg.js";
import { base64, fontOf, linesIn, measures, widthIn, type FaceName } from "./face.js";

export type LookLayout = "phone" | "wide";
export type LookOptions = {
  /** `auto`, the default, carries both and follows the reader; `light` and `dark` write one in. */
  theme?: PictureTheme;
  /** `phone` is 400 units wide and reads down; `wide` is 1,000 and reads across. */
  layout?: LookLayout;
};
export type Colors<K extends string> = Record<K, string>;

export const f1 = (n: number): string => {
  const r = Math.round(n * 10) / 10;
  return (Object.is(r, -0) ? 0 : r).toString();
};
export const f2 = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  return (Object.is(r, -0) ? 0 : r).toString();
};

/** A short name for a set of letters, so that two pictures in one page never take each other's font. */
function mark(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/**
 * Safari paints a picture that is an image on a page before the lettering inside it is ready, and does not paint it
 * again when it is: the words are missing for good. A change of one part in a thousand in how solid the picture is, six
 * times in its first second and a bit, has it painted again; nobody can see it, and nothing moves.
 */
export const REDRAWN = "@keyframes grooph-look{from{opacity:.999}}.grooph-look{animation:grooph-look 1.2s steps(6)}";

export class Sheet<K extends string> {
  readonly defs: string[] = [];
  readonly body: string[] = [];
  private readonly used = new Map<FaceName, Set<string>>();
  constructor(readonly look: string, readonly light: Colors<K>, readonly dark: Colors<K>, readonly theme: PictureTheme, private readonly seed: string) {}

  /** A name for a gradient or a mask, this picture's own: a page may hold many pictures. */
  id = (name: string): string => `${name}-${mark(`${this.look}${this.theme}${this.seed}`)}`;

  /** A color, as a value or as the variable that follows the reader. */
  c = (name: K): string => (this.theme === "auto" ? `var(--gl-${name})` : (this.theme === "dark" ? this.dark : this.light)[name]);

  put(...parts: string[]): void {
    this.body.push(...parts);
  }
  width = (face: FaceName, line: string, size: number, track = 0): number => widthIn(face, line, size, track);
  lines = (face: FaceName, words: string, width: number, size: number, most = 2, track = 0): string[] => linesIn(face, words, width, size, most, track);
  cap = (face: FaceName, size: number): number => (measures(face).cap / 1000) * size;

  /**
   * One line of lettering, its baseline at `y`. It says how long it is: where a reader's rules keep the file from using
   * its own font (a picture opened by itself from GitHub's raw address, for one), another font is set to the same
   * length, and every line still fits its place.
   */
  text(face: FaceName, x: number, y: number, line: string, size: number, color: string, o: { anchor?: "middle" | "end"; track?: number; extra?: string } = {}): string {
    const set = this.used.get(face) ?? this.used.set(face, new Set()).get(face)!;
    for (const ch of line) set.add(ch);
    const long = widthIn(face, line, size, o.track);
    return `<text class="${face}" x="${f1(x)}" y="${f1(y)}" font-size="${f1(size)}"${line.length > 1 ? ` textLength="${f1(long)}" lengthAdjust="spacingAndGlyphs"` : ""}${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.track ? ` letter-spacing="${f2((o.track / 1000) * size)}"` : ""}${o.extra ? ` ${o.extra}` : ""} style="fill:${color}">${esc(line)}</text>`;
  }

  /** The lettering this picture uses, one font for each face: the file's own name for it, and its bytes. */
  fonts(): { face: FaceName; family: string; bytes: Uint8Array }[] {
    return [...this.used].sort(([a], [b]) => (a < b ? -1 : 1)).map(([face, set]) => {
      const letters = [...set].sort().join("");
      const family = `${face}-${mark(letters)}`;
      return { face, family, bytes: fontOf(face, letters, family) };
    });
  }

  finish(width: number, height: number, title: string, full: string, ground = ""): string {
    const vars = (p: Colors<K>): string => (Object.keys(p) as K[]).map((k) => `--gl-${k}:${p[k]}`).join(";");
    const scope = `.grooph-look[data-look="${this.look}"]`;
    const colors = this.theme !== "auto" ? "" : `${scope}{${vars(this.light)}}@media (prefers-color-scheme:dark){${scope}{${vars(this.dark)}}}`;
    const faces = this.fonts().map(({ face, family, bytes }) => `@font-face{font-family:"${family}";font-weight:1 999;font-display:swap;src:url(data:font/ttf;base64,${base64(bytes)}) format("truetype")}${scope} .${face}{font-family:"${family}",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:${/text$/.test(face) ? 400 : 700}}`).join("");
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" class="grooph-look" data-look="${this.look}" viewBox="0 0 ${f1(width)} ${f1(height)}" width="${f1(width)}" height="${f1(height)}" role="img">` +
      `<title>${esc(title)}</title><desc>${esc(full)}</desc><style>${colors}${faces}${REDRAWN}</style>` +
      (this.defs.length ? `<defs>${this.defs.join("")}</defs>` : "") +
      ground + this.body.join("") + `</svg>\n`
    );
  }
}

/** A line through points with its corners rounded: straight runs, and an arc of `r` at each turn, less where there is no room. */
export function rounded(points: readonly (readonly [number, number])[], r: number): string {
  const p = points.filter((q, i) => i === 0 || Math.hypot(q[0] - points[i - 1]![0], q[1] - points[i - 1]![1]) > 0.01);
  let d = `M${f1(p[0]![0])},${f1(p[0]![1])}`;
  for (let i = 1; i < p.length; i++) {
    const [a, b, c] = [p[i - 1]!, p[i]!, p[i + 1]];
    if (!c) {
      d += `L${f1(b[0])},${f1(b[1])}`;
      break;
    }
    const before = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const after = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const k = Math.min(r, i === 1 ? before : before / 2, i === p.length - 2 ? after : after / 2);
    const from = [b[0] + ((a[0] - b[0]) / before) * k, b[1] + ((a[1] - b[1]) / before) * k] as const;
    const to = [b[0] + ((c[0] - b[0]) / after) * k, b[1] + ((c[1] - b[1]) / after) * k] as const;
    const sweep = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0 ? 1 : 0;
    d += `L${f1(from[0])},${f1(from[1])}A${f1(k)},${f1(k)} 0 0 ${sweep} ${f1(to[0])},${f1(to[1])}`;
  }
  return d;
}
