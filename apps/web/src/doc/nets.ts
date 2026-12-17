import { shareLink, type Net } from "@grooph/core";
import { buildShareEnvelope, encodeSharePayload, netMermaid } from "@grooph/core/net";

import { deflateRaw } from "./share.js";

export function netLink(net: Net, base: string) {
  return shareLink(encodeSharePayload(buildShareEnvelope(net), deflateRaw), base);
}

export const netFile = (net: Net, extension: "svg" | "png" | "grooph-net.json" | "md" | "mmd") => `${net.id}.${extension}`;

/** Some Mermaid readers look for the diagram type on the first line. Keep the credit just below it. */
export const mermaidFile = (net: Net) => netMermaid(net).replace(/^((?:%%[^\n]*\n)+)(flowchart \w+\n)/, "$2$1");
