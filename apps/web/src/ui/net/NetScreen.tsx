import type { IssueLike, Net } from "@grooph/core";
import { useEffect, useState } from "react";

import { copyNet, getNet, netHref } from "../../store/nets.js";
import { TextInput } from "../fields.js";
import { architectures } from "./doors.js";
import { NetView } from "./NetView.js";

type Source = { netKey: string } | { id: string; use: boolean } | { net: Net; issues: readonly IssueLike[] };

export default function NetScreen(source: Source) {
  if ("net" in source) return <NetView net={source.net} issues={source.issues} origin="link" />;
  return <StoredOrBuiltIn source={source} />;
}

function StoredOrBuiltIn({ source }: { source: Exclude<Source, { net: Net }> }) {
  const [net, setNet] = useState<Net>();
  const [problem, setProblem] = useState("");
  const builtIn = "id" in source;
  const id = builtIn ? source.id : source.netKey;
  useEffect(() => {
    let live = true;
    const request = builtIn ? architectures().then((m) => m.architecture(id)) : getNet(id).then((r) => r?.net);
    request.then(
      (doc) => {
        if (!live) return;
        if (doc) setNet(doc);
        else setProblem(builtIn ? "This architecture could not be found." : "This net is not on this device.");
      },
      () => live && setProblem(builtIn ? "Could not fetch the architectures. Try again when connected." : "Could not read the nets on this device."),
    );
    return () => { live = false; };
  }, [builtIn, id]);
  if (problem) return (
    <div className="notfound">
      <p>{problem}</p>
      <a className="btn btn-primary" href={builtIn ? "#/templates" : "#/build"}>{builtIn ? "Back to templates" : "Back to the library"}</a>
    </div>
  );
  if (!net) return <div className="loading">Opening…</div>;
  if (builtIn) return source.use ? <Use net={net} /> : <NetView net={net} origin="architecture" />;
  return <NetView net={net} origin="device" toolbar={null} inspector={null} />;
}

function Use({ net }: { net: Net }) {
  const [name, setName] = useState(net.name);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const copy = await copyNet(net, name.trim() || net.name);
      location.hash = netHref(copy.key);
    } catch {
      setProblem(true);
      setBusy(false);
    }
  }
  return (
    <main className="library use-template">
      <header className="screen-head">
        <a className="icon-btn" href={`#/templates/architecture/${net.id}`} aria-label={`Back to ${net.name}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg>
        </a>
        <div>
          <span className="overline">Use an architecture</span>
          <h1>{net.name}</h1>
        </div>
      </header>
      <form className="use-form" onSubmit={(e) => { e.preventDefault(); if (!busy) void create(); }}>
        <TextInput label="Net name" value={name} onChange={setName} hint="The net’s id follows its name." />
        {problem && <p className="refusal" role="alert">Could not save the net on this device.</p>}
        <div className="use-actions">
          <button type="submit" className="btn btn-primary btn-large" disabled={busy}>Create net</button>
        </div>
      </form>
    </main>
  );
}
