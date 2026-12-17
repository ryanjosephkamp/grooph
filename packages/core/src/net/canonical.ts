import { netSchema } from "./schema.js";
import type { Net } from "./types.js";

/** Canonical form keeps array order and sorts parameter names and unknown keys. */
export function canonicalizeNet(net: Net): string {
  return `${JSON.stringify(netSchema.canon(net), null, 2)}\n`;
}
