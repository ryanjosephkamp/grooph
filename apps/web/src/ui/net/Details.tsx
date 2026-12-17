import { blockName, blockParams, netPathNames, netSubstitution, type Net, type NetLayout } from "@grooph/core/net";
import { useMemo, type ReactNode } from "react";

import type { Hit } from "./hits.js";
import { outlineTree, type Branch } from "./options.js";

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="readonly">
      {rows.map(([label, value]) => value ? (
        <div className="readonly-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ) : null)}
    </dl>
  );
}

export function details(net: Net, hit: Hit, layout: NetLayout, concrete: boolean) {
  const show = netSubstitution(net, concrete);
  const paths = (ids?: string[]) => net.paths?.length ? netPathNames(net, ids) || "All paths" : undefined;
  const names = new Map(net.blocks.map((b) => [b.id, blockName(b)]));
  if (hit.kind === "link") {
    const ids = layout.links.find((l) => l.id === hit.id)?.ids ?? [hit.id];
    const links = net.links.filter((l) => ids.includes(l.id));
    return {
      title: links.length === 1 ? "Link" : `${links.length} links`,
      subtitle: ids.join(", "),
      body: (
        <div className="inspector">
          {links.map((link, i) => (
            <Rows key={i} rows={[
              ["Name", link.label || link.id],
              ["Kind", link.role || "data"],
              ["From", names.get(link.from) ?? link.from],
              ["To", names.get(link.to) ?? link.to],
              ["Shape", link.shape && show(link.shape)],
              ["Marks", [link.back && "Return", link.broadcast && "Broadcast", link.stopGradient && "Stop gradient"].filter(Boolean).join(", ")],
              ["Note", link.note],
              ["Paths", paths(link.paths)],
            ]} />
          ))}
        </div>
      ),
    };
  }
  const block = net.blocks.find((b) => b.id === hit.id)!;
  function shapes(end: "from" | "to") {
    const other = end === "from" ? "to" : "from";
    const links = net.links.filter((link) => link[end] === block.id);
    if (!links.length) return;
    return (
      <ul className="plain-list">
        {links.slice(0, 6).map((link) => (
          <li key={link.id}>{other} {names.get(link[other]) ?? link[other]}: {link.shape ? show(link.shape) : "No shape given"}</li>
        ))}
        {links.length > 6 && <li>{links.length - 6} more</li>}
      </ul>
    );
  }
  return {
    title: "Block",
    subtitle: hit.id,
    body: (
      <div className="inspector">
        <Rows rows={[
          ["Name", blockName(block)],
          ["Kind", typeof block.kind === "string" ? block.kind : block.kind.custom],
          ["Parameters", blockParams(block, show)],
          ["Formula", block.formula],
          ["Note", block.note],
          ["Repeat", block.repeat && show(String(block.repeat)) + (block.parallel ? " in parallel" : "")],
          ["Weights", [block.weights, block.frozen && "Frozen"].filter(Boolean).join(" · ")],
          ["Shapes in", shapes("to")],
          ["Shapes out", shapes("from")],
          ["Paths", paths(block.paths)],
        ]} />
      </div>
    ),
  };
}

export function Outline({ net, concrete, selected, onSelect, onLink }: {
  net: Net;
  concrete: boolean;
  selected?: string;
  onSelect: (id: string) => void;
  onLink?: (id: string) => void;
}) {
  const tree = useMemo(() => outlineTree(net, concrete), [net, concrete]);
  const names = new Map(net.blocks.map((b) => [b.id, blockName(b)]));
  function list(nodes: Branch[], depth = 0): ReactNode {
    if (!nodes.length) return null;
    return (
      <ul>
        {nodes.map(({ block, line, children }) => (
          <li key={block.id}>
            <button type="button" aria-current={selected === block.id || undefined} onClick={() => onSelect(block.id)}
              style={{ paddingLeft: 12 + Math.min(7, depth) * 12 }}>
              <strong>{blockName(block)}</strong>{line.slice(blockName(block).replace(/[\r\n]+/g, " ").length)}
            </button>
            {list(children, depth + 1)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <aside className="net-outline" aria-label="About and outline">
      {net.description && <p>{net.description}</p>}
      {net.sources?.map((s, i) => (
        <div className="net-source" key={i}>
          {s.url && /^https?:\/\//i.test(s.url) ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
          <span className="muted">{[s.authors, s.year, s.figure].filter(Boolean).join(", ")}</span>
        </div>
      ))}
      <section aria-labelledby="net-outline-title">
        <h2 className="list-title" id="net-outline-title">Outline</h2>
        {list(tree) ?? <p>No blocks.</p>}
      </section>
      {onLink && !!net.links.length && (
        <section aria-label="Links">
          <h2 className="list-title">Links</h2>
          <ul>
            {net.links.map((l) => (
              <li key={l.id}>
                <button type="button" aria-current={l.id === selected || undefined} onClick={() => onLink(l.id)}>
                  <strong>{names.get(l.from)} → {names.get(l.to)}</strong> · {l.label || l.id}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
