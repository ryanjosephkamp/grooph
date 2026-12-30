import type { Graph, Net } from "@grooph/core";
import { groundOf, isLook, look as drawIn, REDRAWN } from "@grooph/core/looks";
import { useEffect, useMemo, useState } from "react";

import type { Segmented as SegmentedField } from "./fields.js";
import css from "./lookPicture.css?inline";

const sheet = document.createElement("style");
sheet.textContent = css;
document.head.append(sheet);

type Form = "light" | "dark";
type Props = {
  doc: Graph | Net;
  /** A look's name, with `-wide` after it for its wide size. */
  look: string;
  choose: (look: string) => void;
  /** The files' name, before the look and the ending. */
  file: string;
  /** Light or dark, where the screen keeps that already. */
  theme?: Form;
  setTheme?: (theme: Form) => void;
  /** Handed over, not imported: a file two pieces import is moved into what every address loads. */
  Segmented: typeof SegmentedField;
};

function save(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The most a canvas may hold on every phone the app runs on: iOS draws nothing past it, and does not say so. */
const MOST = { area: 16_000_000, side: 16_000 };

/** A picture's size as a PNG: three pixels to the unit for the phone's size and two for the wide one, or as many as a canvas holds. */
function pixels(svg: string, wide: boolean): { width: number; height: number; scale: number; w: number; h: number } {
  const [, w, h] = /^<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(svg)!.map(Number) as [number, number, number];
  const scale = Math.min(wide ? 2 : 3, Math.sqrt(MOST.area / (w * h)), MOST.side / Math.max(w, h));
  return { width: Math.round(w * scale), height: Math.round(h * scale), scale, w, h };
}

/** The picture with a letter of each of its fonts in a strip below it, and nothing drawn in a font's place until it is there. */
const STRIP = 20;
function withLetters(svg: string): { svg: string; letters: number } {
  const seen = new Map([...svg.matchAll(/<text class="([\w-]+)"[^>]*>[^<&]*?([A-Za-z0-9])/g)].map(([, face, letter]) => [face, letter]));
  const [, h] = /viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)!;
  const tall = String(Number(h) + STRIP);
  const letters = [...seen].map(([face, letter], i) => `<text class="${face}" x="${i * STRIP + 4}" y="${Number(h) + 15}" font-size="14">${letter}</text>`).join("");
  return {
    svg: svg.replace(REDRAWN, "").replaceAll("font-display:swap", "font-display:block").replace(`${h}" width=`, `${tall}" width=`).replace(`height="${h}"`, `height="${tall}"`).replace(/<\/svg>\s*$/, `${letters}</svg>`),
    letters: seen.size,
  };
}

/**
 * The picture as a PNG. Safari says an SVG has loaded before the lettering inside it has, and draws it without; so it
 * is drawn, small, until a letter of each font shows, and only then for good. Four seconds is the most it waits.
 */
async function toPng(picture: string, wide: boolean, ground?: string): Promise<Blob> {
  const { width, height, w, h } = pixels(picture, wide);
  const { svg, letters } = withLetters(picture);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  const sheet = (across: number, down: number): CanvasRenderingContext2D => Object.assign(document.createElement("canvas"), { width: across, height: down }).getContext("2d")!;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const strip = sheet(Math.max(1, letters) * STRIP, STRIP);
    const there = (): boolean => {
      strip.clearRect(0, 0, letters * STRIP, STRIP);
      strip.drawImage(image, 0, -h, w, h + STRIP);
      return Array.from({ length: letters }, (_, i) => strip.getImageData(i * STRIP, 0, STRIP, STRIP).data.some((v) => v > 0)).every(Boolean);
    };
    for (const until = performance.now() + 4000; !there() && performance.now() < until; ) await new Promise((next) => setTimeout(next, 40));
    const ctx = sheet(width, height);
    if (ground) {
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(image, 0, 0, width, ((h + STRIP) * height) / h);
    return await new Promise((resolve, reject) => ctx.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no PNG"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

const SIZES = [{ value: "", label: "Phone" }, { value: "wide", label: "Wide page" }];
const FORMS = [{ value: "light" as Form, label: "Light" }, { value: "dark" as Form, label: "Dark" }];

/** A graph or a net in a look: how it looks, its size, light or dark, and the two files. */
export function LookPicture({ doc, look, choose, file, theme, setTheme, Segmented }: Props) {
  const [name, size = ""] = look.split("-") as [string, string?];
  const [own, setOwn] = useState<Form>(() => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [problem, setProblem] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = theme ?? own;
  const said = name[0]!.toUpperCase() + name.slice(1);
  const svg = useMemo(() => (isLook(name) ? drawIn(doc, name, { layout: size ? "wide" : "phone", theme: form }) : ""), [doc, name, size, form]);
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    setSrc(url);
    setProblem(false);
    return () => URL.revokeObjectURL(url);
  }, [svg]);
  if (!isLook(name)) return null;
  const called = (ext: string): string => `${file}.${look}-${form}.${ext}`;
  const png = async (): Promise<void> => {
    setBusy(true);
    setProblem(false);
    try {
      save(called("png"), await toPng(svg, !!size, groundOf(name, form)));
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="look-frame" role="region" aria-label={`Preview in ${said}`} tabIndex={0} style={{ background: groundOf(name, form) }}>
        {src ? <img src={src} alt={`${doc.name} in ${said}`} /> : null}
      </div>
      <Segmented label="Size" value={size} options={SIZES} onChange={(next) => choose(next ? `${name}-${next}` : name)} />
      <Segmented label="Picture colors" value={form} options={FORMS} onChange={setTheme ?? setOwn} />
      <div className="export-actions look-actions">
        <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={() => void png()}>
          Picture (PNG)
        </button>
        <button type="button" className="btn" onClick={() => save(called("svg"), new Blob([svg], { type: "image/svg+xml" }))}>
          Picture (SVG)
        </button>
      </div>
      {problem ? <p className="refusal" role="alert">This browser could not make the PNG. The SVG is the same drawing.</p> : null}
      {pixels(svg, !!size).scale < 1 ? <p className="field-hint">This picture is too tall for a sharp PNG. The SVG stays sharp at any size.</p> : null}
    </>
  );
}
