import { netPicture, netStyle, overNetLimit, parseNet } from "@grooph/core";
import type { RenderOptions } from "./index.js";
import type { CreateDrawer } from "./internal.js";

export const createDrawer: CreateDrawer = (GroophError) => ({
  style: netStyle,
  checkSize(json) {
    const over = overNetLimit(json);
    if (over) throw new GroophError("too-large", `This net is too large to draw: ${over.message}.`);
  },
  draw(json, options, theme) {
    if (options.view !== undefined) throw new GroophError("bad-option", "A net has no view option. Use layout to choose phone or wide.");
    const parsed = parseNet(json);
    if (!parsed.net) throw new GroophError("not-grooph", `This is not a net grooph can draw: ${parsed.issues[0]?.message ?? "it does not match the document's schema"}.`);
    const { open, close, path, layout, concrete, formulas, notes, legend } = options;
    for (const [key, ids] of Object.entries({ open, close })) {
      if (ids === undefined || ids === "all") continue;
      if (!Array.isArray(ids)) throw new GroophError("bad-option", `${key} takes "all" or a list of block ids.`);
      for (const id of ids) {
        if (typeof id !== "string") throw new GroophError("bad-option", "A block id must be a string.");
        if (!parsed.net.blocks.some((b) => b.id === id)) throw new GroophError("bad-option", `No block "${id}" in this net.`);
      }
    }
    for (const [key, value] of Object.entries({ concrete, formulas, notes, legend })) {
      if (value !== undefined && typeof value !== "boolean") throw new GroophError("bad-option", `${key} must be true or false.`);
    }
    if (path !== undefined && typeof path !== "string") throw new GroophError("bad-option", "The path must be a string.");
    if (path !== undefined && !parsed.net.paths?.some((p) => p.id === path)) throw new GroophError("bad-option", `No path "${path}" in this net.`);
    return netPicture(parsed.net, { theme, layout, open, close, path, concrete, formulas, notes, legend });
  },
  attributes(data) {
    const own: RenderOptions = {};
    for (const key of ["open", "close"] as const) {
      const value = data[key]?.trim();
      if (value !== undefined) own[key] = value === "all" ? value : value.split(/[,\s]+/).filter(Boolean);
    }
    if (data.path !== undefined) own.path = data.path;
    for (const key of ["concrete", "notes", "formulas", "legend"] as const) {
      const value = data[key];
      if (value === undefined) continue;
      if (value !== "" && value !== "true" && value !== "false") throw new GroophError("bad-option", `data-${key} takes true or false.`);
      own[key] = value !== "false";
    }
    return own;
  },
});
