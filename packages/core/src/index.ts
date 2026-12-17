/**
 * Core, whole: `base.ts`, the compiler, an operation map's other views, and a graph's picture with its subgroophs
 * as boxes. See `base.ts` for why the compiler is a file of its own, and `picture/map-views.ts` for why the views
 * are. Here the views have their parts already.
 */
import { pictureWithUnits, type UnitsOptions } from "./picture/graph-units.js";
import { unitsKit } from "./picture/units-kit.js";
import { mapKit } from "./picture/map-kit.js";
import { mapSequenceWith, mapWideWith } from "./picture/map-views.js";
import type { MapPictureOptions, PictureOptions } from "./picture/svg.js";
import type { Graph, OperationMap } from "./types.js";
import { offlineKit } from "./offline-kit.js";
import { offlinePageWith, type OfflinePageOptions } from "./offline.js";
import { canonicalize } from "./canonicalize.js";
import { outline, outlineMarkdown } from "./outline.js";
import { planBundleWith, type PlanBundle } from "./plan.js";
import { validate } from "./validate.js";

export * from "./base.js";
// The web viewer has no net screen. Bind net support only at the full entry point.
export * from "./net/index.js";
export { buildShareEnvelope, decodeSharePayload, decodeSharePayloadWith, encodeSharePayload, envelopeText, parseShareEnvelope } from "./share.js";
export { compile, tryCompile, CompileError, keptFolder } from "./compile/index.js";
// A target's whole profile: the compilers' and the CLI's, not on the web app's way in (`targets/names.ts`).
export { getProfile } from "./targets/index.js";
// Placing and refreshing a subgrooph, and what a group holds: not on the web app's way in (`groups.ts` says why).
export * from "./subgrooph.js";
// Adoption held to the graph's brakes: it brings the same comparison, and is not on the web app's way in either.
export * from "./adoption.js";
// A plan: the files a person keeps of a document, whether or not a harness could run it. Not on the web app's way
// in: its maker is handed core's parts (`plan-kit.ts`), and here they are bound, with the picture that draws a
// subgrooph as one box.
export { planSteps, plainMarkdown, type PlanStep } from "./plan.js";
export { planBundleWith, type PlanBundle };
export type { PlanKit } from "./plan-kit.js";
export { mapSequenceWith, mapWideWith, pictureWithUnits, unitsKit, type UnitsOptions };
export type { UnitsKit } from "./picture/units-kit.js";
// The one-file offline page's maker: here it is simply there (`base.ts` says why it is not on the web app's way in).
export { offlinePageWith };

/** A graph or an operation map as one self-contained HTML page (`offline.ts`), with core's parts already in hand. */
export const offlinePage = (doc: Graph | OperationMap, options: OfflinePageOptions = {}): string => offlinePageWith(offlineKit, doc, options);

/** The files of a plan, for any document that reads as a graph (`plan.ts`), with core's parts already in hand. */
export const planBundle = (doc: Graph): PlanBundle => planBundleWith([canonicalize, outline, outlineMarkdown, validate, (graph) => pictureWithUnits(unitsKit, graph)], doc);

/**
 * A graph's picture (docs/exports.md). A subgrooph is one box, closed unless `open` names it; a graph with none is
 * drawn as `base.ts`'s picture draws it, byte for byte.
 */
export const picture = (doc: Graph, options: UnitsOptions = {}): string => pictureWithUnits(unitsKit, doc, options);
// The picture's themes, a door of their own (`picture/themes.ts`): here they are simply there.
export { PICTURE_THEMES, THEME_VALUES, isPictureTheme, readTheme, themeParts, themed, themedPage, type PictureThemeName, type ThemeValues } from "./picture/themes.js";

/** An operation map with its lanes side by side (docs/operation-map.md §4c). `width`, when given, is the room there is. */
export const mapWide = (map: OperationMap, options: MapPictureOptions = {}): string => mapWideWith(mapKit, map, options);
/** An operation map as a sequence (docs/operation-map.md §4d): a row for each handoff, in the map's order. */
export const mapSequence = (map: OperationMap, options: PictureOptions = {}): string => mapSequenceWith(mapKit, map, options);
export * from "./seen.js"; // a watched session as a graph (`seen.ts`); nothing in the web app reads it yet
// A still of a graph in three dimensions, and of a map's stairs (`picture/stage/still.ts`). The web app draws the
// same views live, through doors of their own; here they are drawn once, as an SVG.
export { mapStill, still, STILL_VIEWS, type MapStillOptions, type StillOptions, type StillView } from "./picture/stage/still.js";
// Mermaid's agentflow form of a graph (`mermaid-agentflow.ts`): the command line's, not on the web app's way in.
export { mermaidAgentflow } from "./mermaid-agentflow.js";
// Mermaid read back into a graph document (`mermaid-read.ts`): the command line's here, and the app's through a door.
export { MERMAID_SUBSET, isMermaidText, readMermaid, readMermaidSyntax, readStop, type MermaidRead, type MermaidReadOptions } from "./mermaid-read.js";

export { overGraphOrMapLimit } from "./limits.js";
export { overNetLimit } from "./net/limits.js";
export { netStyle } from "./net/colors.js";
export { themedWith, type ThemeStyle } from "./picture/themes.js";
export { layoutNet, type NetBox, type NetLayout, type NetLayoutOptions, type NetRoute } from "./net/layout.js";
export { netPicture, type NetPictureOptions } from "./net/picture.js";
export { netOutline, netOutlineMarkdown } from "./net/outline.js";
export { netMermaid } from "./net/mermaid.js";
