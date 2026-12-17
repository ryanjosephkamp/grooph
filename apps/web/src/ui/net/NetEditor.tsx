import { blockName, type Block } from "@grooph/core/net";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { addBlock, canContain, connection, subtree } from "../../doc/netEdits.js";
import { NetStore } from "../../doc/netStore.js";
import { copyNet, getNet, netHref, saveNet, watchNets, type NetRecord } from "../../store/nets.js";
import { BlockLinks } from "./Details.js";
import type { Hit } from "./hits.js";
import { BlockInspector, LinkInspector, NetInspector, ObjectIssues } from "./Inspector.js";
import { KindPicker } from "./KindPicker.js";
import { useMedia } from "./look.js";
import { NetView, type Inspector, type ViewPanel } from "./NetView.js";
import { revealBlock, type Folds } from "./options.js";
import "./edit.css";

type Mode = "inspect" | "add" | "kind" | "connect" | "delete" | ViewPanel;

function useSaving(store: NetStore, key: string) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const leaving = useRef(false);
  async function resolve(copy: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const { net } = store.get();
      if (copy) {
        const saved = await copyNet(net, net.name + " (copy)");
        if (store.get().net === net) {
          leaving.current = true;
          location.hash = netHref(saved.key);
        }
      } else await store.receive(await getNet(key), true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let live = true;
    const refresh = () => {
      void getNet(key).then((record) => {
        if (live) void store.receive(record);
      }, () => { /* A subsequent save checks the record again. */ });
    };
    const stop = watchNets((changed) => { if (changed === key) refresh(); });
    refresh();
    const flush = () => void store.flush();
    const visible = () => document.visibilityState === "hidden" ? flush() : refresh();
    const warn = (event: BeforeUnloadEvent) => {
      if (store.get().saving === "saved") return;
      event.preventDefault();
      event.returnValue = true;
      flush();
    };
    // Hash navigation stays in the page, so beforeunload won't protect a failed write. The router
    // asks with a cancelable grooph-leave event before it follows a new address.
    const hold = (event: Event) => {
      const { from, to } = (event as CustomEvent<{ from: string; to: string }>).detail;
      if (leaving.current || store.get().saving === "saved") return;
      event.preventDefault();
      history.replaceState(null, "", from);
      void store.flush().then(() => {
        if (live && (store.get().saving === "saved" || window.confirm("Leave without saving this net?"))) {
          leaving.current = true;
          location.replace(to);
        }
      });
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", refresh);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("grooph-leave", hold);
    return () => {
      live = false;
      stop?.();
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("grooph-leave", hold);
      flush();
    };
  }, [store, key]);
  return { busy, failed, resolve };
}

const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);
const typing = (el: Element | null): el is HTMLElement => el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !NOT_TYPED.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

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
        root.toggleAttribute("data-short", viewport.height < 520 && viewport.height < innerHeight * 0.78);
      } else {
        root.style.removeProperty("--net-height");
        root.style.removeProperty("--net-top");
        root.removeAttribute("data-short");
      }
      // Only a text control raises the keyboard. Scrolling for a button or a choice would move it
      // out from under the finger before the tap's click arrives.
      const active = document.activeElement;
      if (!typing(active)) return;
      const field = active.closest(".field") ?? active;
      const body = field.closest(".net-editor .sheet-body");
      if (!body) return;
      const box = field.getBoundingClientRect(), room = body.getBoundingClientRect();
      if (box.bottom > room.bottom) body.scrollTop += box.bottom - room.bottom + 8;
      else if (box.top < room.top) body.scrollTop -= room.top - box.top + 8;
    };
    const observer = new ResizeObserver(update);
    const fieldSize = () => {
      observer.disconnect();
      const field = document.activeElement?.closest(".field");
      if (field) observer.observe(field);
      update();
    };
    fieldSize();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    root.addEventListener("focusin", fieldSize);
    return () => {
      root.style.removeProperty("--net-height");
      root.style.removeProperty("--net-top");
      root.removeAttribute("data-short");
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      root.removeEventListener("focusin", fieldSize);
      observer.disconnect();
    };
  }, [phone]);
}

export default function NetEditor({ initial }: { initial: NetRecord }) {
  const [store] = useState(() => new NetStore(initial.net, (doc, updatedAt) =>
    saveNet(doc, { key: initial.key, updatedAt }), initial.updatedAt));
  const { net, drawing, issues, refusal, saving, conflict, canUndo, canRedo } = useSyncExternalStore(store.subscribe, store.get);
  const beside = useMedia("(min-width: 900px)");
  const sync = useSaving(store, initial.key);
  useKeyboard(!beside);
  const [mode, setMode] = useState<Mode>();
  const [selected, setSelected] = useState<Hit>();
  const [folds, setFolds] = useState<Folds>(new Map());
  const [inside, setInside] = useState(false);
  const [focusName, setFocusName] = useState(false);
  const block = selected?.kind === "block" ? net.blocks.find((b) => b.id === selected.id) : undefined;
  const link = selected?.kind === "link" ? net.links.find((l) => l.id === selected.id) : undefined;
  const parent = block && net.blocks.some((b) => b.parent === block.id);
  const isOpen = (b: Block) => folds.get(b.id) ?? !b.collapsed;
  const toggle = (b: Block) => setFolds(new Map(folds).set(b.id, !isOpen(b)));

  function show(next?: Mode) {
    store.dismiss();
    setFocusName(false);
    if (next === "add") setInside(block?.kind === "block");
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
    if (mode === "connect" && block) {
      if (hit?.kind !== "block") return;
      const target = net.blocks.find((b) => b.id === hit.id);
      if (!target) return;
      const link = connection(net, block, target);
      if (store.apply([{ op: "connect", link }])) select({ kind: "link", id: link.id });
      return;
    }
    if (!hit) {
      setSelected(undefined);
      show();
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
    const addition = addBlock(net, kind, block, inside);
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

  const typed = useRef<EventTarget | null>(null);
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || e.altKey) return;
    if (mode === "connect" && e.key === "Escape") {
      e.preventDefault();
      show("inspect");
      return;
    }
    if (mode === "export" || mode === "share" || mode === "issues") return;
    const y = e.ctrlKey && !e.metaKey && !/Mac/.test(navigator.platform) && e.key.toLowerCase() === "y";
    if (!y && (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z")) return;
    if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === "text")) {
      if (e.target.hasAttribute("data-draft") || typed.current === e.target) return;
    }
    e.preventDefault();
    history(y || e.shiftKey);
  });
  useEffect(() => {
    const input = (e: Event) => { typed.current = e.target; };
    const focus = () => { typed.current = null; };
    window.addEventListener("input", input);
    window.addEventListener("focusin", focus);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("input", input);
      window.removeEventListener("focusin", focus);
      window.removeEventListener("keydown", key);
    };
  }, []);

  const reveal = (folds: Folds) => block ? revealBlock(net, folds, block.id) :
    link ? revealBlock(net, revealBlock(net, folds, link.from), link.to) : folds;
  useLayoutEffect(() => {
    if (selected && !block && !link) {
      setSelected(undefined);
      show();
    } else setFolds(reveal);
  }, [net, selected]);

  function fold(next: Folds) {
    const visible = reveal(next);
    if (mode === "connect") return setFolds(visible);
    if (visible !== next) {
      setSelected(undefined);
      show();
    }
    setFolds(next);
  }

  function inspect(concrete: boolean): Inspector | undefined {
    if (mode === "add" || mode === "kind") return {
      title: mode === "add" ? "Add block" : "Change kind",
      subtitle: mode === "kind" ? undefined : block ? (inside ? "Inside " : "After ") + blockName(block) : "At the top level",
      body: <KindPicker current={mode === "kind" ? block?.kind : undefined} choose={choose} desktop={beside}
        inside={mode === "add" && block && canContain(net, block) ? inside : undefined} place={setInside} />,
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
        <div className="inspector" role="group" aria-label={block ? blockName(block) : link ? "Link" : net.name} aria-describedby="net-object-issues">
          <div id="net-object-issues"><ObjectIssues issues={issues} id={id} /></div>
          {block ? (
            <BlockInspector {...fields} block={block} focus={focusName} choose={() => show("kind")}
              opened={parent ? isOpen(block) : undefined} fold={() => toggle(block)}
              links={<BlockLinks net={net} id={id} concrete={concrete} select={(id) => select({ kind: "link", id })} />} />
          ) : link ? (
            <LinkInspector {...fields} link={link} select={(id) => select({ kind: "block", id })} />
          ) : <NetInspector {...fields} issues={issues} />}
        </div>
      ),
    };
  }

  const instruction = mode === "connect" && block
    ? `Choose the block that receives data from ${blockName(block)} in the picture or outline. Escape cancels.` : "";
  const notice = (
    <>
      {conflict && <div className="net-banner" role="alert">
        <span>This net {conflict === "changed" ? "changed" : "was deleted"} in another tab</span>
        {conflict === "changed" && <button type="button" className="btn" disabled={sync.busy} onClick={() => void sync.resolve(false)}>Reload</button>}
        <button type="button" className="btn" disabled={sync.busy} onClick={() => void sync.resolve(true)}>Keep mine as a copy</button>
        {sync.failed && <span>Could not read or save on this device. Try again.</span>}
      </div>}
      {saving === "failed" && !conflict && <div className="net-banner" role="alert">
        Could not save on this device.
        <button className="btn" type="button" onClick={() => void store.flush()}>Retry</button>
      </div>}
      {refusal && <div className="net-banner" role="alert">
        {refusal}
        <button className="btn" type="button" onClick={store.dismiss}>Dismiss</button>
      </div>}
      <div role="status" className="sr-only">{instruction}</div>
      {instruction && <div className="net-banner">
        <span>{instruction}</span>
        <button className="btn" type="button" onClick={() => show("inspect")}>Cancel</button>
      </div>}
    </>
  );

  return (
    <NetView net={net} origin="device" issues={issues} edit={{
      selected, pick, folds, drawing, notice, inspector: inspect, inspectNet: () => select(), setFolds: fold,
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
        <div role="group" aria-label="Edit net" className="net-bar">
          <button type="button" className="btn btn-primary" onClick={() => show("add")}>Add</button>
          <button type="button" className="btn" disabled={!block} aria-pressed={mode === "connect"}
            onClick={() => show(mode === "connect" ? "inspect" : "connect")} aria-label="Connect">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="7" height="7" rx="2" /><path d="M9 8h4q4 0 4 4v7m-4-4 4 4 4-4" /></svg>
            <span>Connect</span>
          </button>
          <button type="button" className="btn" disabled={!canUndo} aria-keyshortcuts="Control+Z Meta+Z" onClick={() => history(false)} aria-label="Undo">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5-6 6 6 6M3 11h10q8 0 8 8" /></svg>
            <span>Undo</span>
          </button>
          <button type="button" className="btn" disabled={!canRedo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" onClick={() => history(true)} aria-label="Redo">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 6 6-6 6m6-6h-10q-8 0-8 8" /></svg>
            <span>Redo</span>
          </button>
          <button type="button" className="btn btn-danger-text" disabled={!selected || mode === "delete"} onClick={remove} aria-label="Delete">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></svg>
            <span>Delete</span>
          </button>
          {validation}{more}
        </div>
      ),
    }} />
  );
}
