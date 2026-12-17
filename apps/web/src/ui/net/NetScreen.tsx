import type { IssueLike, Net } from "@grooph/core";
import { Component, useEffect, useState, type ReactNode } from "react";

import { copyNet, getNet, netHref, type NetRecord } from "../../store/nets.js";
import { TextInput } from "../fields.js";
import { architectures, NetEditor } from "./doors.js";
import { NetView } from "./NetView.js";

type Source = { netKey: string } | { id: string; use: boolean } | { net: Net; issues: readonly IssueLike[] };

class Boundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    return this.state.failed ? (
      <main className="notfound" role="alert">
        <h1>This net could not be drawn.</h1>
        <a className="btn" href="#/build">Back to the library</a>
      </main>
    ) : this.props.children;
  }
}

export default function NetScreen(source: Source) {
  return <Boundary><Content {...source} /></Boundary>;
}

function Content(source: Source) {
  if ("net" in source) return <NetView net={source.net} issues={source.issues} origin="link" />;
  return <StoredOrBuiltIn source={source} />;
}

function StoredOrBuiltIn({ source }: { source: Exclude<Source, { net: Net }> }) {
  const [loaded, setLoaded] = useState<Net | NetRecord>();
  const [problem, setProblem] = useState("");
  const [attempt, retry] = useState(0);
  const builtIn = "id" in source;
  const id = builtIn ? source.id : source.netKey;
  useEffect(() => {
    setLoaded(undefined);
    setProblem("");
    let live = true;
    const request = builtIn ? architectures().then((m) => m.architecture(id)) : getNet(id);
    request.then(
      (doc) => {
        if (!live) return;
        if (doc) setLoaded(doc);
        else setProblem(builtIn ? "This architecture could not be found." : "This net is not on this device.");
      },
      () => live && setProblem(builtIn ? "Could not fetch the architectures. Try again when connected." : "Could not read the nets on this device."),
    );
    return () => { live = false; };
  }, [builtIn, id, attempt]);
  if (problem) return (
    <main className="notfound" role="alert">
      <h1>{problem}</h1>
      <button type="button" className="btn" onClick={() => retry(attempt + 1)}>Retry</button>
      <a className="btn btn-primary" href={builtIn ? "#/templates" : "#/build"}>{builtIn ? "Back to templates" : "Back to the library"}</a>
    </main>
  );
  if (!loaded) return <main className="loading" role="status">Opening…</main>;
  if ("net" in loaded) return <NetEditor key={loaded.key} initial={loaded} />;
  return builtIn && source.use ? <Use net={loaded} /> : <NetView net={loaded} origin="architecture" />;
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
