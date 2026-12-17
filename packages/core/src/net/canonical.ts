import { netOrder } from "./schema.js";
import type { Net } from "./types.js";

type Order = { keys: string[]; children?: Record<string, Order> };

/** Emit keys directly. Stringifying an intermediate object would put "0" before "groophNet". */
export function stringifyNet(net: Net, pretty = false): string {
  function write(value: unknown, indent: string, order?: Order): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    const next = pretty ? indent + "  " : "";
    const line = pretty ? "\n" : "";
    const group = (open: string, entries: string[], close: string) => entries.length
      ? open + line + next + entries.join("," + line + next) + line + indent + close
      : open + close;
    if (Array.isArray(value)) return group("[", value.map((item) => write(item ?? null, next, order)), "]");
    const object = value as Record<string, unknown>;
    const known = order?.keys ?? [];
    const extra = Object.keys(object).filter((key) => !known.includes(key)).sort();
    const entries: string[] = [];
    for (const key of [...known, ...extra]) {
      if (object[key] === undefined) continue;
      const children = order?.children;
      const child = children && Object.hasOwn(children, key) ? children[key] : undefined;
      entries.push(JSON.stringify(key) + (pretty ? ": " : ":") + write(object[key], next, child));
    }
    return group("{", entries, "}");
  }
  return write(net, "", netOrder);
}

/** Canonical form keeps array order and sorts parameter names and unknown keys. */
export function canonicalizeNet(net: Net): string {
  return stringifyNet(net, true) + "\n";
}
