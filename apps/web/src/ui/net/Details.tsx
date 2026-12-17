import { blockName, blockParams, netPathNames, netSubstitution, type Net, type NetLayout } from "@grooph/core/net";
import { useMemo, type ReactNode } from "react";

import type { Hit } from "./hits.js";
import { outlineTree, type Branch, type Folds } from "./options.js";

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="readonly">
      {rows.map(([label, value]) => value ? (
        <div className="readonly-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ) : null)}
    </dl>
  );
}

export function BlockLinks({ net, id, concrete, select }: {
  net: Net; id: string; concrete: boolean; select: (id: string) => void;
}) {
  const names = new Map(net.blocks.map((b) => [b.id, blockName(b)]));
  const show = netSubstitution(net, concrete);
  function shapes(end: "from" | "to") {
    const other = end === "from" ? "to" : "from";
    const links = net.links.filter((link) => link[end] === id);
    if (!links.length) return;
    return links.map((link, i) => (
      <button type="button" className="btn net-link" key={i} onClick={() => select(link.id)}>
        {other} {names.get(link[other]) ?? link[other]}: {link.shape ? show(link.shape) : "No shape given"}
        {" · "}{link.label || link.id}
      </button>
    ));
  }
  return <Rows rows={[["Shapes in", shapes("to")], ["Shapes out", shapes("from")]]} />;
}

export function details(net: Net, hit: Hit, layout: NetLayout, concrete: boolean, select: (id: string) => void) {
  const show = netSubstitution(net, concrete);
  const paths = (ids?: string[]) => net.paths?.length ? ids?.length === 0 ? "No path" : netPathNames(net, ids) || "All paths" : undefined;
  const names = new Map(net.blocks.map((b) => [b.id, blockName(b)]));
  if (hit.kind === "link") {
    const ids = layout.links.find((l) => l.id === hit.id)?.ids ?? [hit.id];
    const links = net.links.filter((l) => ids.includes(l.id));
    if (!links.length) return;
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
  const block = net.blocks.find((b) => b.id === hit.id);
  if (!block) return;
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
          ["Paths", paths(block.paths)],
        ]} />
        <BlockLinks net={net} id={block.id} concrete={concrete} select={select} />
      </div>
    ),
  };
}

export function sourceUrl(value?: string) {
  if (!value || !/^https?:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url;
  } catch {
    return;
  }
}

export function Outline({ net, concrete, selected, folds, toggle, onSelect, onLink }: {
  net: Net;
  concrete: boolean;
  selected?: string;
  folds: Folds;
  toggle: (id: string, open: boolean) => void;
  onSelect: (id: string) => void;
  onLink?: (id: string) => void;
}) {
  const tree = useMemo(() => outlineTree(net, concrete), [net, concrete]);
  const names = new Map(net.blocks.map((b) => [b.id, blockName(b)]));
  let row = 0;
  function list(nodes: Branch[]): ReactNode {
    if (!nodes.length) return null;
    return (
      <ul>
        {nodes.map(({ block, line, children }, i) => {
          const name = blockName(block);
          const kind = typeof block.kind === "string" ? block.kind : block.kind.custom;
          const summary = line.slice((name + " (" + kind + ") · ").replace(/[\r\n]+/g, " ").length);
          const description = summary ? "net-summary-" + row++ : undefined;
          const open = folds.get(block.id) ?? !block.collapsed;
          return (
            <li key={i}>
              <div className="outline-row">
                <button type="button" aria-label={name + " (" + kind + ")"} aria-describedby={description}
                  aria-current={selected === block.id || undefined}
                  onClick={() => onSelect(block.id)}>
                  <strong>{name}</strong> ({kind})
                  {summary && <span id={description} className="muted">{summary}</span>}
                </button>
                {!!children.length && (
                  <button type="button" aria-expanded={open} aria-label={(open ? "Shut " : "Open ") + name}
                    onClick={() => toggle(block.id, !open)}>{open ? "Shut" : "Open"}</button>
                )}
              </div>
              {list(children)}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <aside id="net-outline" className="net-outline" tabIndex={-1} aria-label="About and outline">
      {net.description && <p>{net.description}</p>}
      {net.sources?.map((s, i) => {
        const url = sourceUrl(s.url);
        return (
          <div className="net-source" key={i}>
            {url ? <a href={url.href} target="_blank" rel="noopener noreferrer">
              <bdi>{s.title}</bdi> <span>{url.hostname} <span className="sr-only">(opens in a new tab)</span>↗</span>
            </a> : s.title}
            <span className="muted">{[s.authors, s.year, s.figure].filter(Boolean).join(", ")}</span>
          </div>
        );
      })}
      <section aria-labelledby="net-outline-title">
        <h2 className="list-title" id="net-outline-title">Outline</h2>
        {list(tree) ?? <p>No blocks.</p>}
      </section>
      {onLink && !!net.links.length && (
        <section aria-label="Links">
          <h2 className="list-title">Links</h2>
          <ul>
            {net.links.map((l, i) => (
              <li key={i}>
                <button type="button" aria-current={l.id === selected || undefined} onClick={() => onLink(l.id)}>
                  <strong>{names.get(l.from) ?? l.from} → {names.get(l.to) ?? l.to}</strong> · {l.label || l.id}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
