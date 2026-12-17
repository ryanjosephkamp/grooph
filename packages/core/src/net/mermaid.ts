import { headerName, label, mid } from "../mermaid.js";
import { inkFor } from "../picture/svg.js";
import { FAMILY_COLOR, familyOf, nameOf } from "./layout.js";
import type { Family, Net } from "./types.js";

const direction = { down: "TB", up: "BT", right: "LR", left: "RL" };

/** Mermaid has no folds. Keep the full hierarchy and the original endpoints. */
export function netMermaid(net: Net): string {
  const lines = [
    `%% grooph mermaid: ${headerName(net.name || net.id)}`,
    "%% Params, paths, and symbols live only in the net document.",
    `flowchart ${direction[net.flow ?? "down"]}`,
  ];
  const classes = new Map<Family, string[]>();
  const seen = new Set<string>();
  function emit(parent: string | undefined, pad: string): void {
    for (const b of net.blocks) {
      if (b.parent !== parent || seen.has(b.id)) continue;
      seen.add(b.id);
      const id = mid(b.id);
      const title = label(nameOf(b) + (b.repeat ? ` × ${b.repeat}` : ""));
      const family = familyOf(b);
      if (!classes.has(family)) classes.set(family, []);
      classes.get(family)!.push(id);
      if (net.blocks.some((child) => child.parent === b.id)) {
        lines.push(`${pad}subgraph ${id}[${title}]`);
        if (b.flow) lines.push(`${pad}  direction ${direction[b.flow]}`);
        emit(b.id, pad + "  ");
        lines.push(`${pad}end`);
      } else {
        const shape = family === "join" ? `((${title}))` : family === "ends" ? `([${title}])` : `(${title})`;
        lines.push(`${pad}${id}${shape}`);
      }
    }
  }
  emit(undefined, "  ");
  for (const link of net.links) {
    if (!seen.has(link.from) || !seen.has(link.to)) continue;
    const arrow = link.back || link.role === "condition" ? "-.->" : link.role === "skip" ? "==>" : "-->";
    const text = [link.label, link.shape].filter(Boolean).join(" · ");
    lines.push(`  ${mid(link.from)} ${arrow}${text ? `|${label(text)}|` : ""} ${mid(link.to)}`);
  }
  const ink = inkFor("light");
  for (const [family, ids] of classes) {
    const token = FAMILY_COLOR[family];
    const fill = ink(token === "ink-3" ? "surface-2" : "surface");
    lines.push(`  classDef ${family} fill:${fill},stroke:${ink(token)},color:${ink("ink")}`);
    lines.push(`  class ${ids.join(",")} ${family}`);
  }
  return lines.join("\n") + "\n";
}
