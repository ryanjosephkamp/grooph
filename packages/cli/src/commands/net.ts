import { isNetLike, parseNet, type Net, type NetParseResult } from "@grooph/core/net";
import { plural, type Output } from "../print.js";

/** Leave invalid JSON to the command's usual reader. A net with a bad version still gets net diagnostics. */
export function asNet(text: string): NetParseResult | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  return isNetLike(json) ? parseNet(json) : undefined;
}

export function refuseNet(io: Output, command: string): number {
  io.err(`grooph: ${command} cannot use a net. Use grooph image, outline, mermaid, validate, canonicalize, apply, shape, or share (docs/nets.md).`);
  return 1;
}

export function netCounts(net: Net) {
  const blocks = net.blocks.length, links = net.links.length, paths = net.paths?.length ?? 0;
  return { counts: { blocks, links, paths }, line: [plural(blocks, "block"), plural(links, "link"), plural(paths, "path")].join(" · ") };
}
