import { headerName, label, mid } from "../mermaid.js";
import { siblingDepth } from "./nesting.js";
import { inkFor } from "../picture/svg.js";
import { FAMILY_COLOR, familyOf, nameOf } from "./layout.js";
import type { Family, Net } from "./types.js";

const quoted = (s: string) => label(s).replaceAll("|", "#124;");
const direction = { down: "TB", up: "BT", right: "LR", left: "RL" };

/** Mermaid has no folds. Keep the full hierarchy and the original endpoints. */
export function netMermaid(net: Net): string {
  const lines = [
    `%% grooph mermaid: ${headerName(net.name || net.id)}`,
    "%% Params, paths, symbols, broadcast, stopGradient, and parallel live only in the net document.",
    `flowchart ${direction[net.flow ?? "down"]}`,
  ];
  const parents = new Map(net.blocks.map((b) => [b.id, b.parent]));
  function ancestors(id: string): string[] {
    const chain: string[] = [];
    for (let p = parents.get(id); p && !chain.includes(p); p = parents.get(p)) chain.push(p);
    return chain.reverse();
  }
  const containers = new Set(parents.values());
  const links = new Map<string | undefined, Net["links"]>();
  for (const link of net.links) {
    const a = ancestors(link.from), b = ancestors(link.to);
    if (a.includes(link.to) || b.includes(link.from)) continue;
    if (link.from === link.to && containers.has(link.from)) {
      lines.push(`  %% Loop on ${mid(link.from)}: ${headerName(link.label || link.id)}`);
      continue;
    }
    const parent = a[siblingDepth(a, b) - 1];
    if (!links.has(parent)) links.set(parent, []);
    links.get(parent)!.push(link);
  }
  const classes = new Map<Family, string[]>();
  const seen = new Set<string>();
  function emit(parent: string | undefined, pad: string): void {
    for (const b of net.blocks) {
      if (b.parent !== parent || seen.has(b.id)) continue;
      seen.add(b.id);
      const id = mid(b.id);
      const title = quoted(nameOf(b) + (b.repeat ? ` × ${b.repeat}` : ""));
      const family = familyOf(b);
      if (containers.has(b.id)) {
        lines.push(`${pad}subgraph ${id}[${title}]`);
        if (b.flow) lines.push(`${pad}  direction ${direction[b.flow]}`);
        emit(b.id, pad + "  ");
        lines.push(`${pad}end`);
      } else {
        if (!classes.has(family)) classes.set(family, []);
        classes.get(family)!.push(id);
        const shape = family === "join" ? `((${title}))` : family === "ends" ? `([${title}])` : `(${title})`;
        lines.push(`${pad}${id}${shape}`);
      }
    }
    for (const link of links.get(parent) ?? []) {
      if (!seen.has(link.from) || !seen.has(link.to)) continue;
      const dotted = link.back || link.role === "condition" || link.role === "gradient" || link.role === "update";
      const arrow = dotted ? "-.->" : link.role === "skip" ? "==>" : "-->";
      const text = [link.label, link.shape].filter(Boolean).join(" · ");
      lines.push(`${pad}${mid(link.from)} ${arrow}${text ? `|${quoted(text)}|` : ""} ${mid(link.to)}`);
    }
  }
  emit(undefined, "  ");
  const ink = inkFor("light");
  for (const [family, ids] of classes) {
    const token = FAMILY_COLOR[family];
    const fill = ink(token === "ink-3" ? "surface-2" : "surface");
    lines.push(`  classDef ${family} fill:${fill},stroke:${ink(token)},color:${ink("ink")}`);
    lines.push(`  class ${ids.join(",")} ${family}`);
  }
  return lines.join("\n") + "\n";
}
