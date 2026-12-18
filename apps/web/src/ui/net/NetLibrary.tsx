import { useEffect, useLayoutEffect, useRef, useState } from "react";

import "./library.css";
import { countNets, createNet, deleteNet, duplicateNet, listNets, netHref, watchNets, type NetRecord } from "../../store/nets.js";

export function NewNet({ cancel: close }: { cancel: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  function cancel() {
    close();
    document.querySelector<HTMLButtonElement>(".new-net")?.focus();
  }
  async function create() {
    setBusy(true);
    try {
      location.hash = netHref((await createNet(name.trim())).key);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <form className="offer" onKeyDown={(e) => { if (!busy && e.key === "Escape") cancel(); }} onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) void create(); }}>
      <label className="field-label" htmlFor="net-name">Net name</label>
      <input className="input" id="net-name" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
      {failed && <p className="refusal" role="alert">Could not save the net on this device.</p>}
      <div className="offer-actions">
        <button type="submit" className="btn btn-primary" disabled={!name.trim() || busy}>Create net</button>
        <button type="button" className="btn" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function NetLibrary({ when, summary, empty }: {
  when: (ms: number) => string;
  summary?: boolean;
  empty?: boolean;
}) {
  const [count, setCount] = useState<number>();
  const [records, setRecords] = useState<NetRecord[]>([]);
  const [menu, setMenu] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");

  const [busy, setBusy] = useState<string>();
  const generation = useRef(0);
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const restore = useRef<string | null>(null);

  function refresh() {
    const version = ++generation.current;
    (summary ? countNets() : listNets()).then((rows) => {
      if (generation.current !== version) return;
      setCount(typeof rows === "number" ? rows : rows.length);
      if (typeof rows !== "number") setRecords(rows);
      setProblem("");
    }, () => {
      if (generation.current === version) setProblem("Could not read the nets on this device.");
    });
  }
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const stop = watchNets(refresh);
    refresh();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", refresh);
    return () => {
      stop?.();
      generation.current++;
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useLayoutEffect(() => {
    if (restore.current === null) return;
    (actions.current.get(restore.current) ?? actions.current.values().next().value ??
      document.querySelector<HTMLButtonElement>(".new-net"))?.focus();
    restore.current = null;
  });

  useEffect(() => {
    if (!menu) return;
    const away = (event: Event) => {
      if (!actions.current.get(menu)?.parentElement?.contains(event.target as Node)) setMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      restore.current = menu;
      setMenu(undefined);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);

  async function change(key: string, remove: boolean) {
    if (busy) return;
    setBusy(key);
    try {
      if (remove) {
        await deleteNet(key);
        const i = records.findIndex((r) => r.key === key);
        restore.current = (records[i + 1] ?? records[i - 1])?.key ?? "";
        setRecords((rows) => rows.filter((row) => row.key !== key));
      } else {
        const copy = await duplicateNet(key);
        if (copy) setRecords((rows) => [copy, ...rows.filter((row) => row.key !== copy.key)]);
        restore.current = key;
      }
      setMenu(undefined);
      refresh();
    } catch {
      setProblem(remove ? "Could not delete this net." : "Could not duplicate this net.");
      restore.current = key;
    } finally {
      setBusy(undefined);
    }
  }

  if (summary) return count === undefined ? null : count
    ? <p>Your nets are on the <a href="#/build">Build page</a>.</p> : <p>No graphs on this device yet.</p>;
  if (empty && count === 0 && !problem) return (
    <div className="library-empty">
      <p>No graphs on this device yet.</p>
      <p className="muted">
        Start a new one, or import a <span className="mono">.grooph.json</span> graph, a <span className="mono">.grooph-proposals.json</span> set, a{" "}
        <span className="mono">.grooph-run.json</span> run, a <span className="mono">.grooph-map.json</span> operation map, a <span className="mono">.grooph-net.json</span> net, or Mermaid text.
      </p>
    </div>
  );
  if (!records.length) return problem ? <p className="refusal" role="alert">{problem}</p> : null;
  return (
    <section aria-labelledby="nets-title">
      <h2 className="list-title" id="nets-title">Nets</h2>
      {problem && <p className="refusal" role="alert">{problem}</p>}
      <ul className="graph-list" aria-label="Nets on this device">
        {records.map(({ key, net, updatedAt }) => (
          <li className="graph-row" key={key}>
            <a className="graph-open" style={{ color: "inherit", textDecoration: "none" }} href={netHref(key)}>
              <span className="graph-text">
                <span className="graph-name">{net.name}</span>
                <span className="graph-meta">{net.blocks.length} block{net.blocks.length === 1 ? "" : "s"} · {when(updatedAt)}</span>
              </span>
            </a>
            <button type="button" className="icon-btn" disabled={!!busy}
              ref={(el) => { if (el) actions.current.set(key, el); else actions.current.delete(key); }}
              aria-controls={menu === key ? "net-actions" : undefined} aria-label={`Actions for ${net.name}`} aria-expanded={menu === key}
              onClick={() => { setMenu(menu === key ? undefined : key); setConfirm(false); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" />
              </svg>
            </button>
            {menu === key && (
              <div className="row-actions" id="net-actions">
                <button type="button" disabled={!!busy} className="btn" onClick={() => void change(key, false)}>Duplicate</button>
                <button type="button" disabled={!!busy} className={confirm ? "btn btn-danger" : "btn btn-danger-text"}
                  aria-live="polite" onClick={() => confirm ? void change(key, true) : setConfirm(true)}>
                  {confirm ? "Delete for good" : "Delete"}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
