import type { IssueLike, Net } from "@grooph/core";
import { layoutNet, netPicture, validateNet } from "@grooph/core/net";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { netHref, saveNet } from "../../store/nets.js";
import { Sheet } from "../Sheet.js";
import { AS_THE_SCREEN, Check, useMenu } from "../landing/Chrome.js";
import { IssueList } from "../open/Details.js";
import { details, Outline } from "./Details.js";
import { Exports } from "./Exports.js";
import type { Hit } from "./hits.js";
import { useLook, useMedia } from "./look.js";
import { defaults, pictureOptions, revealBlock, toggles, wideAt, type Folds, type Toggles } from "./options.js";
import { Viewport, type ViewportHandle } from "./Viewport.js";
import "./net.css";

export type ViewPanel = "issues" | "export" | "share";
type Panel = ViewPanel | Hit;
export type Inspector = { title: string; subtitle?: string; body: ReactNode };
type Props = {
  net: Net;
  origin: "architecture" | "link" | "device";
  issues?: readonly IssueLike[];
  edit?: {
    selected?: Hit;
    drawing: Net;
    inspectNet: () => void;
    pick: (hit?: Hit, twice?: boolean) => void;
    folds: Folds;
    setFolds: (folds: Folds) => void;
    status: string;
    notice: ReactNode;
    toolbar: (issues: ReactNode, more?: ReactNode) => ReactNode;
    inspector: (concrete: boolean) => Inspector | undefined;
    panel?: ViewPanel;
    open: (panel?: ViewPanel) => void;
    issue: (issue: IssueLike) => void;
  };
};

function ShowMenu({ show, onChange, foldAll, zoom }: {
  zoom?: ReactNode;
  show: Toggles;
  onChange: (next: Toggles) => void;
  foldAll?: (open: boolean) => void;
}) {
  const { root, trigger, open, close, onListKey } = useMenu("net-show");
  return (
    <div className="site-theme" ref={root} style={AS_THE_SCREEN}>
      <button type="button" className="btn" {...trigger}>{zoom ? "More" : "Show"}</button>
      {open && (
        <div id="net-show" className="site-theme-list" role="menu" aria-label={zoom ? "More" : "Show"} onKeyDown={onListKey}>
          {(Object.keys(toggles) as (keyof Toggles)[]).map((key) => (
            <button key={key} type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={show[key]}
              onClick={() => onChange({ ...show, [key]: !show[key] })}>{toggles[key]}<Check /></button>
          ))}
          {zoom}
          {foldAll && <>
            <div role="separator" />
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => { close(); foldAll(true); }}>Open all</button>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => { close(); foldAll(false); }}>Shut all</button>
          </>}
        </div>
      )}
    </div>
  );
}

export function NetView({ net, origin, issues: checked, edit }: Props) {
  const beside = useMedia("(min-width: 900px)");
  const form = useMedia("(prefers-color-scheme: dark)") ? "dark" : "light";
  const stage = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(() => wideAt(innerWidth, true));
  useLayoutEffect(() => {
    const column = stage.current!;
    const measure = () => setWide((current) => wideAt(column.clientWidth, current));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
  }, []);
  const view = useRef<ViewportHandle>(null);
  const look = useLook(stage);
  const [localFolds, setLocalFolds] = useState<Folds>(new Map());
  const folds = edit?.folds ?? localFolds;
  const setFolds = edit?.setFolds ?? setLocalFolds;
  const [filter, setPath] = useState<string>();
  const path = net.paths?.find((p) => p.id === filter)?.id;
  const [show, setShow] = useState(defaults);
  const [localSelection, setSelected] = useState<Hit>();
  const selected = edit?.selected ?? localSelection;
  const [localPanel, setPanel] = useState<Panel>();
  const panel = edit?.panel ?? localPanel;
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const issues = useMemo(() => checked ?? validateNet(net), [net, checked]);
  const options = useMemo(() => pictureOptions(show, folds, wide, path), [show, folds, wide, path]);
  const drawing = edit?.drawing ?? net;
  const layout = useMemo(() => layoutNet(drawing, options), [drawing, options]);
  function picture(doc: Net, inApp: boolean) {
    const summary = inApp ? `${doc.blocks.length} blocks, ${doc.links.length} links. Use the outline for details.` : undefined;
    const raw = netPicture(doc, { ...options, title: !inApp, summary, theme: look ? "auto" : form }, doc === drawing ? layout : undefined);
    return look ? look.picture(raw, form) : raw;
  }
  const svg = useMemo(() => picture(drawing, true), [drawing, options, layout, form, look]);
  const parents = useMemo(() => new Set(net.blocks.flatMap((b) => b.parent ? [b.parent] : [])), [net]);
  const builtIn = origin === "architecture";
  const status = issues.some((i) => i.severity === "error") ? "error" : issues.length ? "warning" : "ok";
  const count = `${issues.length} issue${issues.length === 1 ? "" : "s"}`;

  function open(next?: Panel) {
    if (edit && typeof next !== "object") edit.open(next);
    else setPanel(next);
    setExpanded(false);
  }
  function pick(hit: Hit | undefined, twice: boolean) {
    opener.current = stage.current?.querySelector(".net-scroll") ?? null;
    if (edit) return edit.pick(hit, twice);
    if (!hit) return;
    setSelected(hit);
    if (hit.kind === "block" && parents.has(hit.id)) {
      const shut = layout.frames.some((frame) => frame.id === hit.id);
      setFolds(new Map(folds).set(hit.id, !shut));
      open();
    } else open(hit);
  }
  function foldAll(visible: boolean) {
    if (!edit) {
      open();
      setSelected(undefined);
    }
    setFolds(new Map([...parents].map((id) => [id, visible])));
    requestAnimationFrame(() => view.current?.fit());
  }
  async function keep() {
    setSaving(true);
    try {
      const record = await saveNet(net);
      location.hash = netHref(record.key);
    } catch {
      setSaving(false);
      setProblem("Could not save the net on this device.");
    }
  }
  function inspect(hit: Hit) {
    if (edit) return edit.pick(hit);
    const edge = hit.kind === "link" && net.links.find((l) => l.id === hit.id);
    setFolds(edge ? revealBlock(net, revealBlock(net, folds, edge.from), edge.to) : revealBlock(net, folds, hit.id));
    setSelected(hit);
    open(hit);
  }
  // Keep thousands of buttons off the typing path, but handle a tap with the latest selection and mode.
  function toggle(id: string, visible: boolean) {
    setFolds(new Map(revealBlock(net, folds, id)).set(id, visible));
  }
  const actions = useRef({ inspect, toggle });
  useLayoutEffect(() => { actions.current = { inspect, toggle }; });
  const editing = !!edit;
  const outline = useMemo(() => (
    <Outline net={drawing} concrete={show.concrete} selected={selected?.id} folds={folds}
      toggle={(id, visible) => actions.current.toggle(id, visible)}
      onLink={editing ? (id) => actions.current.inspect({ kind: "link", id }) : undefined}
      onSelect={(id) => actions.current.inspect({ kind: "block", id })} />
  ), [drawing, show.concrete, selected?.id, folds, editing]);
  const compact = !!edit && !beside;
  const [limit, setLimit] = useState(0);
  const zoomProps = compact ? { role: "menuitem", tabIndex: -1 } : { className: "btn" };
  const zoom = <>
    <button type="button" {...zoomProps} aria-label="Zoom out" disabled={limit < 0} onClick={() => view.current?.zoom(0.8)}>{compact ? "Zoom out" : "−"}</button>
    <button type="button" {...zoomProps} aria-label="Zoom in" disabled={limit > 0} onClick={() => view.current?.zoom(1.25)}>{compact ? "Zoom in" : "+"}</button>
    <button type="button" {...zoomProps} onClick={() => view.current?.fit()}>Fit</button>
  </>;
  const menu = <ShowMenu show={show} onChange={setShow} foldAll={parents.size ? foldAll : undefined} zoom={compact && zoom} />;
  const validation = (
    <button type="button" className={`status status-${status}`} aria-label={`Validation: ${count}`} onClick={() => open("issues")}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={issues.length ? "M12 3 2 21h20ZM12 9v5m0 3v.3" : "m4 12 5 5L20 6"} /></svg>
      {issues.length}<span>{count.slice(String(issues.length).length)}</span>
    </button>
  );
  const paths = (
    !!net.paths?.length && (
      <div className="chips net-paths" role="group" aria-label="Paths">
        {[{ id: undefined, name: "All paths" }, ...net.paths].map((p, i) => (
          <button key={i} type="button" className={path === p.id ? "chip chip-on" : "chip"} aria-pressed={path === p.id}
            onClick={() => setPath(p.id)}>{p.name}</button>
        ))}
      </div>
    )
  );
  const controls = (
    <div className="net-controls">
      {edit && edit.toolbar(validation, compact && menu)}
      {!edit && paths}
      {!compact && <div className="chips net-tools" role="group" aria-label="View">
        {menu}
        {zoom}
        {(wide || beside) && <button type="button" className="btn" onClick={() => view.current?.fit(true)}>Whole</button>}
        {!edit && validation}
      </div>}
      {edit && paths}
    </div>
  );
  const sheet = !panel ? edit?.inspector(show.concrete) : typeof panel === "object" ? details(net, panel, layout, show.concrete, (id) => inspect({ kind: "link", id })) :
    panel === "issues" ? {
      title: "Validation", subtitle: count,
      body: issues.length ? <IssueList issues={issues} onChoose={edit?.issue} /> : <p className="inspector all-clear">No issues. The net validates.</p>,
    } : {
      title: panel === "export" ? "Export" : "Share", subtitle: net.id,
      body: <Exports net={net} picture={() => picture(net, false)} concrete={show.concrete} shareOnly={panel === "share"} />,
    };

  const sheetKey = sheet && (sheet.title === "Add block" || panel === "issues" ? sheet.title : sheet.title + (sheet.subtitle ?? ""));
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    setExpanded(false);
    const root = stage.current?.parentElement;
    if (sheetKey) {
      const panel = root?.querySelector(".sheet");
      if (!panel?.contains(document.activeElement)) panel?.querySelector<HTMLButtonElement>('[aria-label="Close panel"]')?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      const button = opener.current;
      opener.current = null;
      if (button?.isConnected && !button.matches(":disabled")) button.focus();
      else root?.querySelector<HTMLElement>(".net-scroll")?.focus();
    }
    wasOpen.current = !!sheetKey;
  }, [sheetKey]);
  return (
    <div onClickCapture={(e) => {
      const button = (e.target as Element).closest("button");
      if (button && !button.closest(".sheet, .site-theme, .net-paths") && !button.hasAttribute("aria-expanded")) opener.current = button;
    }} className={`editor viewer net-view${edit ? " net-editor" : ""}${sheet ? " has-sheet" : ""}${expanded ? " sheet-expanded" : ""}`}>
      <header className="topbar">
        <a className="icon-btn" href={builtIn ? "#/templates" : "#/build"} aria-label={builtIn ? "All templates" : "Back to the library"}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg>
        </a>
        <div className="net-title">
          <h1 aria-label={net.name}>
            {edit ? (
              <button type="button" className="title-btn" aria-label={`Edit net ${net.name}`} onClick={edit.inspectNet}>
                <span className="title-name">{net.name}</span>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 15-1 6 6-1L21 8l-5-5ZM13 6l5 5" /></svg>
              </button>
            ) : <span className="title-btn">
              <span className="title-name">{net.name}</span>
              <span className="title-sub">{builtIn ? "Architecture · read-only" : "Net · read-only"}</span>
            </span>}
          </h1>
          {edit && <span className="title-sub" role="status" aria-live="off">Net · {edit.status}</span>}
        </div>
        <button type="button" className="btn" onClick={() => open("export")}>Export</button>
        {builtIn ? <a className="btn btn-primary" href={`#/templates/architecture/${net.id}/use`}>Use</a> :
          origin === "link" ? <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void keep()}>Keep</button> :
          <button type="button" className="btn btn-primary" onClick={() => open("share")}>Share</button>}
      </header>
      {edit && beside && controls}
      <main className="stage net-stage" ref={stage}>
        {compact && controls}
        {problem && <p className="refusal" role="alert">{problem}</p>}
        {edit?.notice}
        {!beside && <a className="net-jump" href="#net-outline" onClick={(e) => {
          e.preventDefault();
          const target = document.getElementById("net-outline");
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: "start" });
        }}>Outline and sources</a>}
        <div className="net-stack">
          <Viewport ref={view} svg={svg} layout={layout} wide={wide || beside} name={drawing.name} onTap={pick} selected={selected} onLimit={setLimit} />
          {!beside && outline}
        </div>
        {!edit && controls}
      </main>
      {sheet && (
        <Sheet key={sheetKey} title={sheet.title} subtitle={sheet.subtitle} expanded={expanded}
          onToggle={() => setExpanded(!expanded)} onClose={() => open()}>
          {sheet.body}
        </Sheet>
      )}
      {beside && outline}
    </div>
  );
}
