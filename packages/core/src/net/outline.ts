import { nameOf, paramsOf, pathNames, readingOrder, substitution } from "./layout.js";
import type { Link, Net } from "./types.js";

/** Read all the contents, including those behind folds, in the order the data reaches them. */
function lines(net: Net, markdown: boolean, concrete?: boolean): string[] {
  const show = substitution(net, concrete);
  const names = new Map(net.blocks.map((b) => [b.id, nameOf(b)]));
  function linkText(link: Link, end: "from" | "to"): string {
    const details = [link.label, link.shape && show(link.shape), link.role !== "data" && link.role, link.back && "back", link.broadcast && "broadcast",
      link.stopGradient && "stop gradient", pathNames(net, link.paths), link.note].filter(Boolean);
    return `${end} ${names.get(link[end]) ?? link[end]}${details.length ? ` (${details.join(", ")})` : ""}`;
  }
  return readingOrder(net).map(({ block, depth }) => {
    const kind = typeof block.kind === "string" ? block.kind : block.kind.custom;
    const parts = [
      `${nameOf(block)} (${kind})`, paramsOf(block, show),
      block.repeat && `× ${show(String(block.repeat))}${block.parallel ? " in parallel" : ""}`,
      pathNames(net, block.paths), block.weights && `weights ${block.weights}`, block.frozen && "frozen",
      block.formula, block.note,
      ...net.links.filter((l) => l.to === block.id).map((l) => linkText(l, "from")),
      ...net.links.filter((l) => l.from === block.id).map((l) => linkText(l, "to")),
    ];
    const line = parts.filter(Boolean).join(" · ").replace(/[\r\n]+/g, " ");
    return "  ".repeat(depth) + (markdown ? "- " + escapeMarkdown(line) : line);
  });
}

const escapeMarkdown = (s: string) => s.replace(/[\\`*[\]<>_~]/g, "\\$&");

export function netOutline(net: Net, options: { concrete?: boolean } = {}): string {
  return lines(net, false, options.concrete).join("\n");
}

export function netOutlineMarkdown(net: Net): string {
  return `# ${escapeMarkdown(net.name || net.id).replace(/[\r\n]+/g, " ")}\n\n${lines(net, true).join("\n")}\n`;
}
