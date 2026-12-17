import { shareLink, type Net } from "@grooph/core";
import { buildShareEnvelope, encodeSharePayload, netMermaid } from "@grooph/core/net";

import { deflateRaw } from "./share.js";

export function netLink(net: Net, base: string) {
  return shareLink(encodeSharePayload(buildShareEnvelope(net), deflateRaw), base);
}

export function netFile(net: Net, extension: "svg" | "png" | "grooph-net.json" | "md" | "mmd") {
  const stem = net.id.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "") || "net";
  const device = /^(con|nul|prn|aux|com[1-9]|lpt[1-9])$/.test(stem);
  return stem + (device ? "-net" : "") + "." + extension;
}

/** Some Mermaid readers look for the diagram type on the first line. Keep the credit just below it. */
export const mermaidFile = (net: Net) => netMermaid(net).replace(/^((?:%%[^\n]*\n)+)(flowchart \w+\n)/, "$2$1");
