import { formatIssue, glyph, mermaid, mermaidAgentflow, netMermaid, parseGraphText } from "@grooph/core";

import { asNet, refuseNet } from "./net.js";
import { readText, writeText } from "../io.js";
import type { Output } from "../print.js";

export const GLYPH_HELP = `grooph glyph <graph file> [--out <svg file>] [--scale <n>]

The glyph of a graph: a small SVG of its shape with no words, the same picture the
app's template list, the compare cards and the pattern write-ups show. Node kinds
and role families are shapes (writer square, critic diamond, check hexagon, human
gate octagon, merge circle, stop dot; an irreversible step carries a bar), edges are
lines styled by their condition (pass solid, fail dashed, a verdict dotted, approval
doubled), a loop is a dashed hull with its back edges drawn returning. Deterministic:
the same document gives the same bytes. Colors are CSS variables with fallbacks, so
the file reads on its own and inline in either theme.

Prints the SVG, or writes it with --out. --scale multiplies the width and height
attributes (the viewBox is unchanged). Uses the document's own layout when it has
one, otherwise a layered layout, left to right.`;

export const MERMAID_HELP = `grooph mermaid <graph | net> [--agentflow] [--out <file>]

A Mermaid projection of a graph: a flowchart LR with one subgraph per loop
(nested when loops nest), node labels shaped by kind and role family, edge labels
from the edge's condition and approval, a loop's back edges dotted, and one note
per loop that lists its stops. grooph import reads it back: its nodes, edges, loops
and stops. Briefs, bars, brakes and the rest live only in the graph document.

For a net, a flowchart follows its flow, with a subgraph for each group of blocks,
colors by family, and labels and shapes on the links. Keep the JSON for edits.

--agentflow (beta) writes Mermaid's agentflow-beta syntax instead, the diagram type
Mermaid 12 added for agent workflows: an agent is a flow holding its task, with its
role, model tier and brief as metadata; a person's step and a human gate are actions;
a check is a decision; the goal is an input; and a loop's way back carries its stops.
Mermaid labels agentflow beta, so its syntax may still change; the flowchart stays
the default.

Prints the text, or writes it with --out.`;

type Flags = { out?: string; scale?: number; agentflow?: boolean };

function load(io: Output, file: string, input: string) {
  const parsed = parseGraphText(input);
  if (!parsed.doc) {
    io.err(`grooph: ${file} is not a graph document`);
    for (const issue of parsed.issues) io.err(formatIssue(issue));
  }
  return parsed.doc;
}

/** `grooph glyph <file> [--out <svg>] [--scale <n>]`. Exit 1 when the file is not a graph document. */
export function glyphCommand(io: Output, file: string, flags: Flags = {}): number {
  const input = readText(file);
  if (asNet(input)) return refuseNet(io, "glyph");
  const doc = load(io, file, input);
  if (!doc) return 1;
  const svg = glyph(doc, flags.scale !== undefined ? { scale: flags.scale } : {});
  if (flags.out !== undefined) {
    writeText(flags.out, `${svg}\n`);
    io.out(`wrote ${flags.out}`);
    return 0;
  }
  io.out(svg);
  return 0;
}

/** Write a graph or net as a flowchart. Only graphs have the agentflow form. */
export function mermaidCommand(io: Output, file: string, flags: Flags = {}): number {
  const input = readText(file);
  const parsed = asNet(input);
  let text: string;
  if (parsed) {
    if (flags.agentflow) return refuseNet(io, "mermaid --agentflow");
    if (!parsed.net) {
      for (const issue of parsed.issues) io.err(formatIssue(issue));
      return 1;
    }
    text = netMermaid(parsed.net);
  } else {
    const doc = load(io, file, input);
    if (!doc) return 1;
    text = flags.agentflow ? mermaidAgentflow(doc) : mermaid(doc);
  }
  if (flags.out !== undefined) {
    writeText(flags.out, text);
    io.out(`wrote ${flags.out}`);
    return 0;
  }
  io.out(text.replace(/\n$/, ""));
  return 0;
}
