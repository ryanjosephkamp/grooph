import { useEffect, useState } from "react";

import { createNet, deleteNet, duplicateNet, listNets, netHref, type NetRecord } from "../../store/nets.js";

export function NewNet({ cancel }: { cancel: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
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
    <form className="offer" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) void create(); }}>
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

export default function NetLibrary({ when }: { when: (ms: number) => string }) {
  const [records, setRecords] = useState<NetRecord[]>([]);
  const [menu, setMenu] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    listNets().then(setRecords, () => setProblem("Could not read the nets on this device."));
  }, []);

  async function change(key: string, remove: boolean) {
    try {
      if (remove) await deleteNet(key);
      else await duplicateNet(key);
      setMenu(undefined);
      setRecords(await listNets());
      setProblem("");
    } catch {
      setProblem(remove ? "Could not delete this net." : "Could not duplicate this net.");
    }
  }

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
            <button type="button" className="icon-btn" aria-label={`Actions for ${net.name}`} aria-expanded={menu === key}
              onClick={() => { setMenu(menu === key ? undefined : key); setConfirm(false); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" />
              </svg>
            </button>
            {menu === key && (
              <div className="row-actions">
                <button type="button" className="btn" onClick={() => void change(key, false)}>Duplicate</button>
                {confirm ? (
                  <button type="button" className="btn btn-danger" onClick={() => void change(key, true)}>Delete for good</button>
                ) : (
                  <button type="button" className="btn btn-danger-text" onClick={() => setConfirm(true)}>Delete</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
