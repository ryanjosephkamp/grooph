import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import {
  formatIssue,
  isMapLike,
  isNetLike,
  netPicture,
  netOutlineMarkdown,
  parseNet,
  type Net,
  type NetPictureOptions,
  mapLive,
  mapOutline,
  mapPicture,
  mapSequence,
  mapStill,
  mapWide,
  offlinePage,
  outline,
  outlineMarkdown,
  parseGraphText,
  parseMapText,
  picture,
  readTheme,
  still,
  themed,
  themedPage,
  PICTURE_THEMES,
  STILL_VIEWS,
  type Graph,
  type OperationMap,
  type PictureTheme,
  type StillView,
} from "@grooph/core";
import { groundOf, isLook, LOOK_CHOICES, LOOKS, lookWithFonts, STANDARD } from "@grooph/core/looks";

import { refuseNet } from "./net.js";
import { readLive, sourceExists, type EventSource } from "../events-io.js";
import { readText, writeBytes, writeText } from "../io.js";
import type { Output } from "../print.js";

export const IMAGE_HELP = `grooph image <graph | operation map> [--out <file.svg | file.png>] [--theme <name>] [--scale <n>] [--open <group> | all]... [--layout phone | wide] [--view <view>] [--events <id>=<source>]...

grooph image <net> [--out <file.svg | file.png>] [--theme <name>] [--scale <n>] [--layout phone | wide]
                   [--open <id> | all]... [--close <id> | all]... [--path <id>]
                   [--concrete] [--formulas] [--notes] [--no-legend]

grooph image <graph | net> --look ${LOOKS.join(" | ")} [--layout phone | wide] [--theme light | dark | auto]
                   [--out <file.svg | file.png>] [--scale <n>]

The picture of a document with its words on it. The phone layout starts at 400 units wide.

A net (*.grooph-net.json, docs/nets.md §6) shows blocks and the tensors they pass.
A wide net grows to fit. The phone layout draws a left or right net down the page.
Use --layout wide to keep its direction.

  --open, --close        show or fold a block's contents by id, or all blocks with all
  --path <id>            fade blocks and links outside this path
  --concrete             substitute symbol values in shapes, repeats, and parameters
  --formulas, --notes    add equations or notes below block names
  --no-legend            omit the key, keeping the symbols and source credit

A graph is drawn as one column in the order work reaches each node: a card per node
(kind, name, role and tier), an arrow to the next card, every other edge in the left
margin, every loop's back edge in the right, and below the cards each loop with its
bar and its stops in order.

A subgrooph (a template placed as a unit, grooph sub) is one box: its name, the template
and version it came from, how many nodes it holds, which brakes are among them, and the
glyph of what is inside. What crosses its edge starts or ends at the box.

  --open <group>         draw that subgrooph open: its nodes as cards of their own, kept
                         together inside a frame under its name. As often as wanted.
  --open all             every subgrooph open. One inside a closed one stays out of sight.

An operation map (*.grooph-map.json, docs/operation-map.md) is drawn as its lanes top to
bottom, each session a card in its lane, each handoff a numbered arc in the margin, and
the handoffs listed below with what carries each.

An operation map has two more views, for a screen with room or a map with many handoffs
(docs/operation-map.md §4c and §4d). Both are wider than a phone:

  --layout wide          its lanes side by side: the people in a band across the top, each lane
                         a column, each handoff an arc in the gutters between the lanes, and
                         the list below in columns. As wide as its lanes need, about 900 units
                         for three lanes. --layout phone is the picture above, and the default.
  --view sequence        a column for each person and session, and a row for each handoff in the
                         order the map lists them: a numbered arrow from sender to receiver, with
                         what carries it and what is handed. An order, not a clock: a map records
                         no times. --view picture is the default.

A still in three dimensions: the view the app opens, drawn once from where the app's view
starts, with the document's name over it and what the view is in a sentence (docs/exports.md,
"A still from the command line"). For a window, 800 units wide; --layout phone draws it for a
phone, 400 wide, things standing one under another as the app has them there.

  --view stairs          each loop a floor with its own nodes standing on it, each edge an arc,
                         numbered in the order of a first pass. An operation map's stairs: each
                         lane a sheet, the people's on top, each handoff an arc (--events marks
                         the cards, as on the picture).
  --view panes           the picture as it is, each loop and each subgrooph lifted on a pane.
  --view spiral          each loop a spiral, a round one turn up, the lid where max iterations
                         stops it; each loop's brakes in words under it.
  --view rings           each loop a ring, its nodes standing round it.
  --view columns         every node where the picture has it, an agent a column as tall as its
                         tier: an order, not a model.

A look draws a graph or a net a new way, with its own lettering in the file (docs/exports.md, "Looks").
The document does not change, so one made at any time can be drawn in any look:

  --look standard        the picture as it has always been, and what is drawn without --look.
  --look glass           each step a plate of colored glass, and the work a beam of light through them.
  --look ribbon          the work is one wide band, and what goes back runs beside it as a stripe.
                         No ground of its own: it sits on the page it is put on.
  --look arc             the steps a list in large type, and each loop a half-disc of color beside it.
  --layout phone | wide  400 units wide and read down, the default; or 1,000 and for a page.

  --theme <name>         one of six themes for the same picture: ${PICTURE_THEMES.join(", ")}
                         (docs/exports.md). Without it, paper: the picture as it has always been.
                         A theme changes colors, line weights, lettering and the ground, never
                         the words or where anything is.
  --theme light | dark   light or dark only, the colors written into the file: it looks the
                         same anywhere. With a name: --theme chalk-dark
  --theme auto           (SVG only, the SVG default) light and dark both; follows the viewer
  --out <file.svg>       write the SVG; without --out it is printed
  --out <file.png>       write a PNG, 3 pixels to the unit (1,200 px wide for the phone's
                         picture); --scale changes that. A PNG is light unless told dark
                         (Phosphor has one form, and is dark either way). Its renderer knows
                         a theme's colors, line weights, lettering, ground, and Chalk's wobble.
                         For corners and capitals, use SVG or Keep a copy in the app. In Transit,
                         nets keep their line colors and larger tips in PNGs. Graphs and maps
                         need SVG or the app for the route color and larger tips.

  --events <id>=<src>    for an operation map: draw what the event hook has seen on the
                         session with that id (working, waiting or ended; subagents running
                         and done). <src> is an events file, a folder, a project, or
                         git:<ref>. As often as wanted. A snapshot of now: run it again
                         for a newer one. docs/operation-map.md §4b.

Deterministic: the same document and theme give the same SVG bytes. The PNG is drawn
with this machine's fonts, so it can differ by machine. For the wordless shape, grooph glyph.`;

export const OUTLINE_HELP = `grooph outline <graph | operation map> [--out <file.md>]

grooph outline <net> [--out <file.md>]

A net's outline includes every block, even inside a fold, with its parameters, repeat,
paths, formulas, notes, and the shapes of its inputs and outputs.

The whole document to read from top to bottom, as Markdown: a graph's every node with
its full brief, each edge as a sentence, each loop with its bar and stops; a map's lanes,
sessions and handoffs. One way only: edit the document, never the outline.`;

export const PAGE_HELP = `grooph page <graph | operation map> --out <file.html> [--theme <name>] [--events <id>=<source>]...

One HTML file that holds the document and a viewer for it: the picture, the outline, the
validator's list and the document itself. It asks the network for nothing (its content
security policy forbids every request), so it opens on a phone with no connection, from
a message, a drive or a folder. Light and dark; tap a card to read about it; Save
document writes the .grooph.json (or .grooph-map.json) back out for the app to import.

For an operation map, --events <session id>=<source> (as often as wanted) marks each
session with what the event hook has seen of it, as grooph image does: a snapshot, taken
when the page is made.

--theme <name> draws the page's picture in one of six themes (${PICTURE_THEMES.join(", ")};
docs/exports.md). The page follows the device's light or dark and has its own button for
it, so neither is named here. Without --theme the picture is paper, as always.

A document with rule errors still makes a page, with the errors listed. One that does
not match its schema cannot be drawn.`;

type Loaded = { kind: "graph"; doc: Graph } | { kind: "map"; doc: OperationMap } | { kind: "net"; doc: Net };

/** Read a diagram, printing the schema issues if it fails. */
function load(io: Output, file: string): Loaded | undefined {
  const text = readText(file);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    io.err(`grooph: ${file} is not JSON: ${(err as Error).message}`);
    return undefined;
  }
  if (isNetLike(json)) {
    const parsed = parseNet(json);
    if (parsed.net) return { kind: "net", doc: parsed.net };
    for (const issue of parsed.issues) io.err(formatIssue(issue));
    return undefined;
  }
  if (isMapLike(json)) {
    const parsed = parseMapText(text);
    if (parsed.map) return { kind: "map", doc: parsed.map };
    io.err(`grooph: ${file} is not an operation map grooph can read`);
    for (const issue of parsed.issues) io.err(formatIssue(issue));
    return undefined;
  }
  const parsed = parseGraphText(text);
  if (parsed.doc) return { kind: "graph", doc: parsed.doc };
  io.err(`grooph: ${file} is neither a graph document nor an operation map and has no groophNet key`);
  for (const issue of parsed.issues) io.err(formatIssue(issue));
  return undefined;
}

type ImageFlags = Pick<NetPictureOptions, "path" | "concrete" | "formulas" | "notes" | "legend"> & {
  out?: string;
  theme?: string;
  look?: string;
  scale?: number;
  events?: EventSource[];
  layout?: string;
  view?: string;
  open?: string[];
  close?: string[];
};
type View = { wide: boolean; sequence: boolean; three?: StillView };

/**
 * What the hooks saw of a map's sessions, read now from the sources given.
 * A source named for a map session (`operator=<source>`) lights that session.
 * Undefined, with the reason printed, when a source is not there or names no session.
 */
function liveFor(io: Output, loaded: Loaded, events: EventSource[] | undefined): { live: NonNullable<ReturnType<typeof mapLive>>; at: string } | undefined | "refused" {
  if (!events || events.length === 0) return undefined;
  if (loaded.kind !== "map") {
    io.err("grooph: --events lights the sessions of an operation map; this file is a graph. For a run of a graph, grooph watch.");
    return "refused";
  }
  const ids = new Set(loaded.doc.sessions.map((s) => s.id));
  for (const source of events) {
    if (!sourceExists(source)) {
      io.err(source.ref !== undefined ? `grooph: --events: no such git ref here: ${source.ref}` : `grooph: --events: no such file or folder: ${source.path}`);
      return "refused";
    }
    if (source.name === undefined || !ids.has(source.name)) {
      io.err(`grooph: --events ${source.name ?? source.path ?? `git:${source.ref}`}: name each source for the map session it belongs to, as <session id>=<source>. This map's sessions: ${[...ids].join(", ")}`);
      return "refused";
    }
  }
  const view = readLive(events);
  return { live: mapLive(view.sessions, loaded.doc, view.at), at: view.at };
}

/** What `--theme` asked for: light, dark or both, and the theme's name when it is not Paper. Undefined, with the reason printed, when it names neither. */
function themeFor(io: Output, value: string | undefined, fallback: PictureTheme): { form: PictureTheme; name?: string; said: string } | undefined {
  const read = value === undefined ? { name: "paper" as const } : readTheme(value);
  if (!read) {
    io.err(`grooph: --theme is one of ${PICTURE_THEMES.join(", ")}; or light, dark or auto; or both, as chalk-dark. Got "${value}"`);
    return undefined;
  }
  return { form: read.form ?? fallback, ...(read.name === "paper" ? {} : { name: read.name }), said: value ?? fallback };
}

/**
 * Which view was asked for, or undefined with the reason printed. A graph has its picture and five views in three
 * dimensions; a map has its picture, the sequence and the stairs. The sequence has one layout, and no cards for the
 * event hook's marks. A view in three dimensions is drawn for a window unless a phone is asked for.
 */
function viewFor(io: Output, loaded: Loaded, flags: ImageFlags): View | undefined {
  const refuse = (message: string): undefined => void io.err(`grooph: ${message}`);
  const view = flags.view ?? "picture";
  const three = STILL_VIEWS.find((id) => id === view);
  const layout = flags.layout ?? (three ? "wide" : "phone");
  if (layout !== "phone" && layout !== "wide") return refuse(`--layout is phone or wide, got "${layout}"`);
  if (loaded.kind === "net") {
    if (flags.view !== undefined) return refuse("a net has no --view option. Use --layout phone or wide.");
    if (flags.events?.length) return refuse("--events needs an operation map. Use grooph image without --events for a net.");
    if (flags.path !== undefined && !loaded.doc.paths?.some((p) => p.id === flags.path)) return refuse(`no path "${flags.path}" in this net`);
    const ids = new Set(loaded.doc.blocks.map((b) => b.id));
    for (const id of [...(flags.open ?? []), ...(flags.close ?? [])]) {
      if (id !== "all" && !ids.has(id)) return refuse(`no block "${id}" in this net`);
    }
    return { wide: layout === "wide", sequence: false };
  }
  if (flags.close || flags.path !== undefined || flags.notes || flags.formulas || flags.concrete || flags.legend === false) {
    return refuse("--close, --path, --notes, --formulas, --concrete, and --no-legend are for nets");
  }
  if (view !== "picture" && view !== "sequence" && !three) return refuse(`--view is picture, sequence (an operation map's), or a view in three dimensions: ${STILL_VIEWS.join(", ")}; got "${view}"`);
  if (loaded.kind !== "map" && view === "sequence") return refuse("--view sequence is a view of an operation map; this file is a graph");
  if (loaded.kind !== "map" && !three && layout === "wide") return refuse("--layout wide is for an operation map's picture and for the views in three dimensions; this file is a graph, which has one picture");
  if (loaded.kind === "map" && three && three !== "stairs") return refuse(`--view ${three} is a view of a graph; an operation map in three dimensions is --view stairs`);
  if (view === "sequence" && layout === "wide") return refuse("the sequence has one layout; --layout wide is for the picture. Leave one of them out");
  if (view === "sequence" && flags.events?.length) return refuse("--events marks the sessions' cards on the picture; the sequence has no cards. Leave out --view sequence, or --events");
  return { wide: layout === "wide", sequence: view === "sequence", ...(three ? { three } : {}) };
}

/** A graph or a net in a look, or undefined with the reason printed. A look draws the whole document its own way, so it takes a layout, light or dark, and nothing else. */
function lookFor(io: Output, loaded: Loaded, flags: ImageFlags & { look: string }, asked: { form: PictureTheme; name?: string }): ReturnType<typeof lookWithFonts> | undefined {
  const refuse = (message: string): undefined => void io.err(`grooph: ${message}`);
  if (!isLook(flags.look)) return refuse(`--look is one of ${LOOK_CHOICES.join(", ")}; got "${flags.look}"`);
  if (loaded.kind === "map") return refuse("--look draws a graph or a net; this file is an operation map. Leave --look out for its picture");
  if (asked.name) return refuse(`--look has its own colors and lettering, so --theme is light, dark, or auto with it; got "${flags.theme}"`);
  const other = (["view", "path"] as const).find((name) => flags[name] !== undefined) ?? (["open", "close", "events"] as const).find((name) => flags[name]?.length) ?? (["concrete", "formulas", "notes"] as const).find((name) => flags[name]) ?? (flags.legend === false ? "no-legend" : undefined);
  if (other) return refuse(`--${other} is for the picture; a look draws the whole document its own way. Leave out --${other}, or --look`);
  const layout = flags.layout ?? "phone";
  if (layout !== "phone" && layout !== "wide") return refuse(`--layout is phone or wide, got "${layout}"`);
  return lookWithFonts(loaded.doc, flags.look, { layout, theme: asked.form });
}

/** `grooph image <file> [--out <svg | png>] [--theme <theme>] [--look <look>] [--scale <n>] [--layout phone | wide] [--view <view>]`. Exit 1 when the file cannot be drawn. */
export async function imageCommand(io: Output, file: string, flags: ImageFlags = {}): Promise<number> {
  const ext = flags.out === undefined ? ".svg" : extname(flags.out).toLowerCase();
  if (ext !== ".svg" && ext !== ".png") {
    io.err(`grooph: --out ${flags.out}: image writes an SVG or a PNG; name it <something>.svg or <something>.png`);
    return 1;
  }
  const asked = themeFor(io, flags.theme, ext === ".png" ? "light" : "auto");
  if (!asked) return 1;
  const theme = asked.form;
  if (ext === ".png" && theme === "auto") {
    io.err("grooph: a PNG is light or dark, not both: use --theme light or --theme dark, or after a name, as chalk-dark (auto is for SVG, which can follow the viewer)");
    return 1;
  }
  // A theme is added to the picture core draws to follow the viewer; without one the picture is drawn as it always was.
  const drawn = { theme: asked.name ? ("auto" as const) : theme };
  const loaded = load(io, file);
  if (!loaded) return 1;
  if (flags.look !== undefined && flags.look !== STANDARD) {
    const drawing = lookFor(io, loaded, { ...flags, look: flags.look }, asked);
    if (!drawing) return 1;
    return writePicture(io, flags, ext, drawing.svg, (scale) => renderPng(drawing.svg, scale, false, drawing.fonts, isLook(flags.look!) ? groundOf(flags.look, asked.form === "dark" ? "dark" : "light") : undefined), `grooph image ${file} --look ${flags.look}${flags.layout ? ` --layout ${flags.layout}` : ""} --theme ${asked.said}`);
  }
  const view = viewFor(io, loaded, flags);
  if (!view) return 1;
  const now = liveFor(io, loaded, flags.events);
  if (now === "refused") return 1;
  const open = loaded.kind === "net" ? [] : flags.open ?? [];
  if (open.length > 0 && view.three && loaded.kind !== "map") {
    io.err(`grooph: --open opens a subgrooph on the picture; --view ${view.three} draws a subgrooph as the app does there. Leave out one of them`);
    return 1;
  }
  if (open.length > 0) {
    const boxes = loaded.kind !== "graph" ? [] : (loaded.doc.groups ?? []).filter((group) => group.from !== undefined).map((group) => group.id);
    const unknown = open.filter((id) => id !== "all" && !boxes.includes(id));
    if (loaded.kind === "map" || unknown.length > 0) {
      io.err(loaded.kind === "map" ? "grooph: --open opens a subgrooph of a graph; this file is an operation map" : `grooph: --open ${unknown[0]}: no such subgrooph; ${boxes.length > 0 ? `this graph's are ${boxes.join(", ")}` : "this graph has none"}`);
      return 1;
    }
  }
  const layout = view.wide ? ("wide" as const) : ("phone" as const);
  let paper: string;
  if (loaded.kind === "net") {
    paper = netPicture(loaded.doc, {
      ...drawn, layout, path: flags.path, concrete: flags.concrete, formulas: flags.formulas, notes: flags.notes, legend: flags.legend,
      open: flags.open?.includes("all") ? "all" : flags.open,
      close: flags.close?.includes("all") ? "all" : flags.close,
    });
  } else if (loaded.kind === "map") {
    const options = { ...drawn, layout, ...now };
    paper = view.three ? mapStill(loaded.doc, options) : view.sequence ? mapSequence(loaded.doc, drawn)
      : (view.wide ? mapWide : mapPicture)(loaded.doc, options);
  } else {
    paper = view.three ? still(loaded.doc, { ...drawn, layout, view: view.three })
      : picture(loaded.doc, { ...drawn, open: open.includes("all") ? "all" : open });
  }
  const svg = asked.name ? themed(paper, asked.name, theme) : paper;

  const again = `grooph image ${file} --theme ${asked.said}${view.three ? ` --view ${view.three}${view.wide ? "" : " --layout phone"}` : `${view.wide ? " --layout wide" : ""}${view.sequence ? " --view sequence" : ""}`}`;
  return writePicture(io, flags, ext, svg, (scale) => renderPng(svg, scale, asked.name !== undefined), again);
}

/** Prints an SVG, or writes it, or its PNG. `again` is the command that drew it, for when only the SVG can be had. */
async function writePicture(io: Output, flags: ImageFlags, ext: string, svg: string, render: (scale: number) => Promise<Uint8Array>, again: string): Promise<number> {
  if (flags.out === undefined) {
    io.out(svg.replace(/\n$/, ""));
    return 0;
  }
  if (ext === ".svg") {
    writeText(flags.out, svg);
    io.out(`wrote ${flags.out}`);
    return 0;
  }
  let png: Uint8Array;
  try {
    png = await render(flags.scale ?? 3);
  } catch (err) {
    io.err(`grooph: could not make a PNG: ${(err as Error).message}`);
    io.err(`The SVG is the same drawing: ${again} --out ${flags.out.replace(/\.png$/i, ".svg")}`);
    return 1;
  }
  writeBytes(flags.out, png);
  io.out(`wrote ${flags.out}`);
  return 0;
}

/**
 * SVG to PNG through resvg, an optional dependency (a prebuilt binary per
 * platform): when it is not installed the SVG is still there, and the error
 * says so. Text is drawn with the machine's own fonts, or with the picture's when it carries some: the renderer
 * reads fonts from files, so they are put in a folder for as long as that takes. `ground` goes behind a picture that
 * has none of its own.
 */
export async function renderPng(svg: string, scale: number, themed = false, fonts: readonly { family: string; bytes: Uint8Array }[] = [], ground?: string): Promise<Uint8Array> {
  type ResvgModule = { Resvg: new (svg: string, options: unknown) => { render(): { asPng(): Uint8Array } } };
  let mod: ResvgModule;
  try {
    const name = "@resvg/resvg-js";
    mod = (await import(name)) as ResvgModule;
  } catch {
    throw new Error("the PNG renderer (@resvg/resvg-js, an optional dependency) is not installed here; install it beside grooph (npm install @resvg/resvg-js), or run pnpm install in a grooph clone");
  }
  const sans = process.platform === "darwin" ? "Helvetica Neue" : process.platform === "win32" ? "Segoe UI" : "DejaVu Sans";
  // A theme may ask for a serif or a fixed-width face by its kind. Paper never does, and is drawn as it was.
  const kinds = !themed
    ? {}
    : process.platform === "darwin"
      ? { serifFamily: "Georgia", monospaceFamily: "Menlo" }
      : process.platform === "win32"
        ? { serifFamily: "Georgia", monospaceFamily: "Consolas" }
        : { serifFamily: "DejaVu Serif", monospaceFamily: "DejaVu Sans Mono" };
  const folder = fonts.length > 0 ? mkdtempSync(join(tmpdir(), "grooph-fonts-")) : undefined;
  try {
    const fontFiles = fonts.map(({ family, bytes }) => {
      const file = join(folder!, `${family}.ttf`);
      writeFileSync(file, bytes);
      return file;
    });
    const resvg = new mod.Resvg(svg, { fitTo: { mode: "zoom", value: scale }, font: { loadSystemFonts: true, defaultFontFamily: sans, sansSerifFamily: sans, ...kinds, ...(folder ? { fontFiles } : {}) }, ...(ground ? { background: ground } : {}) });
    return resvg.render().asPng();
  } finally {
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
}

/** `grooph outline <file> [--out <file.md>]`. */
export function outlineCommand(io: Output, file: string, flags: { out?: string } = {}): number {
  const loaded = load(io, file);
  if (!loaded) return 1;
  const text = loaded.kind === "net" ? netOutlineMarkdown(loaded.doc) : outlineMarkdown(loaded.kind === "map" ? mapOutline(loaded.doc) : outline(loaded.doc));
  if (flags.out !== undefined) {
    writeText(flags.out, text);
    io.out(`wrote ${flags.out}`);
    return 0;
  }
  io.out(text.replace(/\n$/, ""));
  return 0;
}

/** `grooph page <file> --out <file.html> [--theme <name>]`. */
export function pageCommand(io: Output, file: string, flags: { out: string; version: string; link?: string; events?: EventSource[]; theme?: string }): number {
  if (!/\.html?$/i.test(flags.out)) {
    io.err(`grooph: --out ${flags.out}: page writes an HTML file; name it <something>.html`);
    return 1;
  }
  const asked = themeFor(io, flags.theme, "auto");
  if (!asked) return 1;
  if (asked.form !== "auto") {
    io.err(`grooph: --theme ${flags.theme}: a page follows the device's light or dark and has its own button for it, so it takes a theme's name alone (${PICTURE_THEMES.join(", ")})`);
    return 1;
  }
  const loaded = load(io, file);
  if (!loaded) return 1;
  if (loaded.kind === "net") return refuseNet(io, "page");
  const now = liveFor(io, loaded, flags.events);
  if (now === "refused") return 1;
  // The page's picture is the one `grooph image` draws: a subgrooph is a box. A theme is added to it there.
  const html = themedPage(offlinePage(loaded.doc, { version: flags.version, ...(flags.link ? { link: flags.link } : {}), ...(now ? now : {}), ...(loaded.kind !== "map" ? { picture: picture(loaded.doc) } : {}) }), asked.name);
  writeText(flags.out, html);
  io.out(`wrote ${flags.out} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB, one file, no network needed)`);
  return 0;
}
