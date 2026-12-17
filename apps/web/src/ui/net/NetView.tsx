import type { IssueLike, Net } from "@grooph/core";
import { layoutNet, netPicture, validateNet } from "@grooph/core/net";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { themes } from "../../doc/look.js";
import { netHref, saveNet } from "../../store/nets.js";
import { Sheet } from "../Sheet.js";
import { AS_THE_SCREEN, Check, useMenu } from "../landing/Chrome.js";
import { IssueList } from "../open/Details.js";
import { details, Outline } from "./Details.js";
import { Exports } from "./Exports.js";
import type { Hit } from "./hits.js";
import { defaults, pictureOptions, revealBlock, toggles, wideAt, type Folds, type Toggles } from "./options.js";
import { Viewport, type ViewportHandle } from "./Viewport.js";
import "./net.css";

export type ViewPanel = "issues" | "export" | "share";
type Panel = ViewPanel | Hit;
export type Inspector = { title: string; subtitle?: string; body: ReactNode };
type Look = ReturnType<typeof import("../theme/themes.js").look>;
type Props = {
  net: Net;
  origin: "architecture" | "link" | "device";
  issues?: readonly IssueLike[];
  edit?: {
    selected?: Hit;
    pick: (hit?: Hit, twice?: boolean) => void;
    folds: Folds;
    setFolds: (folds: Folds) => void;
    status: string;
    notice: ReactNode;
    toolbar: (issues: ReactNode) => ReactNode;
    inspector?: Inspector;
    panel?: ViewPanel;
    open: (panel?: ViewPanel) => void;
    issue: (issue: IssueLike) => void;
  };
};

export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setOn(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [query]);
  return on;
}

/** Follow the stage, including a theme named in a link. Paper needs no theme download. */
function useLook(stage: RefObject<HTMLElement | null>) {
  const [look, setLook] = useState<Look>();
  useLayoutEffect(() => {
    const el = stage.current!;
    const update = () => {
      if (el.dataset.look) void themes().then((m) => { if (el.isConnected) setLook(m.look()); });
      else setLook(undefined);
    };
    const observer = new MutationObserver(update);
    observer.observe(el, { attributes: true, attributeFilter: ["data-look"] });
    update();
    return () => observer.disconnect();
  }, [stage]);
  return look;
}

function ShowMenu({ show, onChange, foldAll }: {
  show: Toggles;
  onChange: (next: Toggles) => void;
  foldAll?: (open: boolean) => void;
}) {
  const { root, trigger, open, close, onListKey } = useMenu("net-show");
  return (
    <div className="site-theme" ref={root} style={AS_THE_SCREEN}>
      <button type="button" className="btn" {...trigger}>Show</button>
      {open && (
        <div id="net-show" className="site-theme-list" role="menu" aria-label="Show" onKeyDown={onListKey}>
          {(Object.keys(toggles) as (keyof Toggles)[]).map((key) => (
            <button key={key} type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={show[key]}
              onClick={() => onChange({ ...show, [key]: !show[key] })}>{toggles[key]}<Check /></button>
          ))}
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
  const layout = useMemo(() => layoutNet(net, options), [net, options]);
  const svg = useMemo(() => {
    const raw = netPicture(net, { ...options, theme: look ? "auto" : form }, layout);
    return look ? look.picture(raw, form) : raw;
  }, [net, options, layout, form, look]);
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
  const outline = (
    <Outline net={net} concrete={show.concrete} selected={selected?.id}
      onLink={edit && ((id) => edit.pick({ kind: "link", id }))}
      onSelect={(id) => {
        if (edit) return edit.pick({ kind: "block", id });
        setFolds(revealBlock(net, folds, id));
        setSelected({ kind: "block", id });
        open();
      }} />
  );
  const validation = (
    <button type="button" className={`status status-${status}`} aria-label={`Validation: ${count}`} onClick={() => open("issues")}>{count}</button>
  );
  const sheet = !panel ? edit?.inspector : typeof panel === "object" ? details(net, panel, layout, show.concrete) :
    panel === "issues" ? {
      title: "Validation", subtitle: count,
      body: issues.length ? <IssueList issues={issues} onChoose={edit?.issue} /> : <p className="inspector all-clear">No issues. The net validates.</p>,
    } : {
      title: panel === "export" ? "Export" : "Share", subtitle: net.id,
      body: <Exports net={net} svg={svg} shareOnly={panel === "share"} />,
    };

  const sheetKey = sheet && (panel === "issues" ? "issues" : sheet.title + (sheet.subtitle ?? ""));
  useLayoutEffect(() => setExpanded(false), [sheetKey]);
  return (
    <div className={`editor viewer net-view${edit ? " net-editor" : ""}${sheet ? " has-sheet" : ""}${expanded ? " sheet-expanded" : ""}`}>
      <header className="topbar">
        <a className="icon-btn" href={builtIn ? "#/templates" : "#/build"} aria-label={builtIn ? "All templates" : "Back to the library"}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg>
        </a>
        {edit ? (
          <button type="button" className="title-btn" aria-label={`Edit net ${net.name}`} onClick={() => edit.pick()}>
            <span className="title-name">{net.name}</span>
            <span className="title-sub" role="status">Net · {edit.status}</span>
          </button>
        ) : <div className="title-btn">
          <span className="title-name">{net.name}</span>
          <span className="title-sub">{builtIn ? "Architecture · read-only" : "Net · read-only"}</span>
        </div>}
        <button type="button" className="btn" onClick={() => open("export")}>Export</button>
        {builtIn ? <a className="btn btn-primary" href={`#/templates/architecture/${net.id}/use`}>Use</a> :
          origin === "link" ? <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void keep()}>Keep</button> :
          <button type="button" className="btn btn-primary" onClick={() => open("share")}>Share</button>}
      </header>
      <main className="stage net-stage" ref={stage}>
        {problem && <p className="refusal" role="alert">{problem}</p>}
        {edit?.notice}
        <Viewport ref={view} svg={svg} layout={layout} wide={wide || beside} name={net.name} onTap={pick} selected={selected}>
          {!beside && outline}
        </Viewport>
        <div className="net-controls">
          {!!net.paths?.length && (
            <div className="chips net-paths" role="group" aria-label="Paths">
              {[{ id: undefined, name: "All paths" }, ...net.paths].map((p, i) => (
                <button key={i} type="button" className={path === p.id ? "chip chip-on" : "chip"} aria-pressed={path === p.id}
                  onClick={() => setPath(p.id)}>{p.name}</button>
              ))}
            </div>
          )}
          <div className="chips net-tools" role="group" aria-label="View">
            <ShowMenu show={show} onChange={setShow} foldAll={parents.size ? foldAll : undefined} />
            <button type="button" className="btn" aria-label="Zoom out" onClick={() => view.current?.zoom(0.8)}>−</button>
            <button type="button" className="btn" aria-label="Zoom in" onClick={() => view.current?.zoom(1.25)}>+</button>
            <button type="button" className="btn" onClick={() => view.current?.fit()}>Fit</button>
            {(wide || beside) && <button type="button" className="btn" onClick={() => view.current?.fit(true)}>Whole</button>}
            {!edit && validation}
          </div>
        </div>
        {edit?.toolbar(validation)}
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
