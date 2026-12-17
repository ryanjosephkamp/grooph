import { blockName, type Block, type Net } from "@grooph/core/net";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

import { addBlock, connection, subtree } from "../../doc/netEdits.js";
import { NetStore } from "../../doc/netStore.js";
import { saveNet } from "../../store/nets.js";
import { BlockLinks } from "./Details.js";
import type { Hit } from "./hits.js";
import { BlockInspector, LinkInspector, NetInspector, ObjectIssues } from "./Inspector.js";
import { KindPicker } from "./KindPicker.js";
import { useMedia } from "./look.js";
import { NetView, type Inspector, type ViewPanel } from "./NetView.js";
import { revealBlock, type Folds } from "./options.js";
import "./edit.css";

type Mode = "inspect" | "add" | "kind" | "connect" | "delete" | ViewPanel;

function useSaving(store: NetStore) {
  useEffect(() => {
    const flush = () => void store.flush();
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [store]);
}

/** A phone keyboard can cover part of the layout viewport. Size the editor to the visible
 * area, then scroll just the sheet body as the keyboard rises or focus moves. */
function useKeyboard(phone: boolean) {
  useLayoutEffect(() => {
    if (!phone) return;
    const root = document.querySelector<HTMLElement>(".net-editor")!;
    const viewport = window.visualViewport;
    const update = () => {
      if (viewport && viewport.scale === 1) {
        root.style.setProperty("--net-height", viewport.height + "px");
        root.style.setProperty("--net-top", viewport.offsetTop + "px");
        root.toggleAttribute("data-short", viewport.height < 320 && viewport.height < innerHeight);
      }
      const field = document.activeElement;
      const body = field?.closest(".net-editor .sheet-body");
      if (!body || !field) return;
      const box = field.getBoundingClientRect(), room = body.getBoundingClientRect();
      if (box.bottom > room.bottom) body.scrollTop += box.bottom - room.bottom + 8;
      else if (box.top < room.top) body.scrollTop -= room.top - box.top + 8;
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    root.addEventListener("focusin", update);
    return () => {
      root.style.removeProperty("--net-height");
      root.style.removeProperty("--net-top");
      root.removeAttribute("data-short");
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      root.removeEventListener("focusin", update);
    };
  }, [phone]);
}

export default function NetEditor({ initial, netKey }: { initial: Net; netKey: string }) {
  const [store] = useState(() => new NetStore(initial, (doc) => saveNet(doc, netKey)));
  const { net, issues, refusal, saving, canUndo, canRedo } = useSyncExternalStore(store.subscribe, store.get);
  const beside = useMedia("(min-width: 900px)");
  useSaving(store);
  useKeyboard(!beside);
  const [mode, setMode] = useState<Mode>();
  const [selected, setSelected] = useState<Hit>();
  const [folds, setFolds] = useState<Folds>(new Map());
  const [focusName, setFocusName] = useState(false);
  const block = selected?.kind === "block" ? net.blocks.find((b) => b.id === selected.id) : undefined;
  const link = selected?.kind === "link" ? net.links.find((l) => l.id === selected.id) : undefined;
  const parent = block && net.blocks.some((b) => b.parent === block.id);
  const isOpen = (b: Block) => folds.get(b.id) ?? !b.collapsed;
  const toggle = (b: Block) => setFolds(new Map(folds).set(b.id, !isOpen(b)));

  function show(next?: Mode) {
    store.dismiss();
    setFocusName(false);
    setMode(next);
  }

  function select(hit?: Hit, focus = false) {
    const doc = store.get().net;
    const edge = hit?.kind === "link" ? doc.links.find((l) => l.id === hit.id) : undefined;
    let next = folds;
    if (hit?.kind === "block") next = revealBlock(doc, next, hit.id);
    if (edge) next = revealBlock(doc, revealBlock(doc, next, edge.from), edge.to);
    setFolds(next);
    setSelected(hit);
    show("inspect");
    setFocusName(focus);
  }

  function pick(hit?: Hit, twice = false) {
    if (mode === "connect" && block && hit) {
      if (hit.kind !== "block") return;
      const target = net.blocks.find((b) => b.id === hit.id);
      if (!target) return;
      const link = connection(net, block, target);
      if (store.apply([{ op: "connect", link }])) select({ kind: "link", id: link.id });
      return;
    }
    select(hit);
    if (twice && block && hit?.id === block.id && parent) toggle(block);
  }

  function choose(kind: Block["kind"]) {
    if (mode === "kind" && block) {
      if (block.kind === kind || store.apply([{ op: "setBlock", id: block.id, patch: { kind } }])) show("inspect");
      return;
    }
    const addition = addBlock(net, kind, block);
    if (store.apply(addition.ops)) select({ kind: "block", id: addition.block.id }, true);
  }

  function remove() {
    if (!selected) return;
    if (parent && mode !== "delete") return show("delete");
    if (store.apply([{ op: block ? "removeBlock" : "removeLink", id: selected.id }])) {
      setSelected(undefined);
      show(beside ? "inspect" : undefined);
    }
  }

  function history(redo: boolean) {
    if (redo ? !canRedo : !canUndo) return;
    if (redo) store.redo();
    else store.undo();
    const doc = store.get().net;
    if (selected && !(block ? doc.blocks : doc.links).some((item) => item.id === selected.id)) {
      setSelected(undefined);
      show(beside ? "inspect" : undefined);
    } else if (mode && mode !== "inspect") show("inspect");
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey) return;
      if (mode === "connect" && e.key === "Escape") {
        e.preventDefault();
        show("inspect");
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof Element && e.target.closest("[data-own-undo]")) return;
      e.preventDefault();
      history(e.shiftKey);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  // A move or an undo can put the selected block under a shut ancestor.
  useLayoutEffect(() => {
    if (block?.parent) setFolds((current) => revealBlock(net, current, block.id));
  }, [block?.id, block?.parent]);

  function inspect(concrete: boolean): Inspector | undefined {
    if (mode === "add" || mode === "kind") return {
      title: mode === "add" ? "Add block" : "Change kind",
      body: <KindPicker current={mode === "kind" ? block?.kind : undefined} choose={choose} />,
    };
    if (mode === "delete" && block) {
      const ids = subtree(net, block.id);
      const links = net.links.filter((l) => ids.has(l.from) || ids.has(l.to)).length;
      return {
        title: "Delete block?",
        body: (
          <div className="inspector">
            <p>Delete {blockName(block)}, the {ids.size - 1} block{ids.size === 2 ? "" : "s"} inside it, and {links} link{links === 1 ? "" : "s"}?</p>
            <div className="inspector-actions">
              <button type="button" className="btn btn-danger" onClick={remove}>Delete block</button>
              <button type="button" className="btn" onClick={() => show("inspect")}>Cancel</button>
            </div>
          </div>
        ),
      };
    }
    if (mode !== "inspect") return;
    const id = block?.id ?? link?.id ?? net.id;
    const fields = { net, apply: store.apply };
    return {
      title: block ? "Block" : link ? "Link" : "Net", subtitle: id,
      body: (
        <div className="inspector" role="group" aria-label={id} aria-describedby="net-object-issues">
          <div id="net-object-issues"><ObjectIssues issues={issues} id={id} /></div>
          {block ? (
            <>
              <BlockInspector {...fields} block={block} focus={focusName} choose={() => show("kind")}
                opened={parent ? isOpen(block) : undefined} fold={() => toggle(block)} />
              <BlockLinks net={net} id={id} concrete={concrete} select={(id) => select({ kind: "link", id })} />
            </>
          ) : link ? (
            <LinkInspector {...fields} link={link} select={(id) => select({ kind: "block", id })} />
          ) : <NetInspector {...fields} issues={issues} />}
        </div>
      ),
    };
  }

  const notice = (
    <>
      {saving === "failed" && <div className="net-banner" role="alert">
        Could not save on this device.
        <button className="btn" type="button" onClick={() => void store.flush()}>Retry</button>
      </div>}
      {refusal && <div className="net-banner" role="alert">
        {refusal}
        <button className="btn" type="button" onClick={store.dismiss}>Dismiss</button>
      </div>}
      {mode === "connect" && block && <div className="net-banner" role="status">
        <span>Tap the block that receives data from {blockName(block)}.</span>
        <button className="btn" type="button" onClick={() => show("inspect")}>Cancel</button>
      </div>}
    </>
  );

  return (
    <NetView net={net} origin="device" issues={issues} edit={{
      selected, pick, folds, notice, inspector: inspect,
      setFolds: (next) => {
        setFolds(next);
        setSelected(undefined);
        show();
      },
      status: saving === "saving" ? "saving…" : saving === "failed" ? "not saved" : "saved",
      panel: mode === "export" || mode === "share" || mode === "issues" ? mode : undefined,
      open: (panel) => show(panel),
      issue: ({ at }) => {
        const id = at[0];
        if (net.blocks.some((b) => b.id === id)) select({ kind: "block", id });
        else if (net.links.some((l) => l.id === id)) select({ kind: "link", id });
        else {
          select();
          if (id) requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-path-id="${CSS.escape(id)}"] input`)?.focus());
        }
      },
      toolbar: (validation, more) => (
        <div role="toolbar" aria-label="Edit net" className="net-bar">
          <button type="button" className="btn btn-primary" onClick={() => show("add")}>Add</button>
          <button type="button" className="btn" disabled={!block} aria-pressed={mode === "connect"}
            onClick={() => show(mode === "connect" ? "inspect" : "connect")} aria-label="Connect"><span className="narrow-action" data-icon="⇢">Connect</span></button>
          <button type="button" className="btn btn-danger-text" disabled={!selected || mode === "delete"} onClick={remove} aria-label="Delete"><span className="narrow-action" data-icon="×">Delete</span></button>
          <button type="button" className="btn" disabled={!canUndo} aria-keyshortcuts="Control+Z Meta+Z" onClick={() => history(false)} aria-label="Undo"><span className="short-action" data-icon="↶">Undo</span></button>
          <button type="button" className="btn" disabled={!canRedo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" onClick={() => history(true)} aria-label="Redo"><span className="short-action" data-icon="↷">Redo</span></button>
          {validation}{more}
        </div>
      ),
    }} />
  );
}
