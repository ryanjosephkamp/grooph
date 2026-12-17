import { useEffect, useState } from "react";

import { openPayload } from "../../doc/share.js";
import { piece } from "../../piece.js";
import { Keep } from "../Keep.js";
import { Compare } from "./Compare.js";
import { RunView } from "../run/RunView.js";
import { GraphViewer } from "./GraphViewer.js";
import { door, NetScreen } from "../net/doors.js";

const MapView = door(async () => ({ default: (await piece("MapView", () => import("../map/MapView.js"))).MapView }));

/**
 * `#/open?d=…` (docs/executive.md §2–3). A link is untrusted input: core checks
 * it as an import would, and nothing here stores anything until the person
 * chooses to keep a copy.
 */
export function OpenScreen({ payload, candidate }: { payload: string; candidate?: string }) {
  const [opened, setOpened] = useState(() => openPayload(payload));
  useEffect(() => {
    if (!(opened instanceof Promise)) return;
    let live = true;
    opened.then((result) => live && setOpened(result));
    return () => { live = false; };
  }, [opened]);
  if (opened instanceof Promise) return <main className="loading" role="status">Opening…</main>;
  if (!opened.ok) return <LinkProblem message={opened.message} details={opened.details} retry={() => setOpened(openPayload(payload))} />;

  const { envelope } = opened;
  if (envelope.kind === "net") return <NetScreen net={envelope.doc} issues={opened.issues} />;
  if (envelope.kind === "graph") return <GraphViewer doc={envelope.doc} back={{ href: "#/build", label: "All graphs" }} />;
  if (envelope.kind === "run") return <RunView bundle={envelope.doc} origin={{ kind: "link" }} />;
  // Keep belongs to the canvas screens. A map must also work when those loaded at a retry URL.
  if (envelope.kind === "map") return <MapView map={envelope.doc} issues={opened.issues} keep={<Keep doc={envelope.doc} />} />;

  const set = envelope.doc;
  if (candidate !== undefined) {
    const chosen = set.candidates.find((c) => c.id === candidate);
    if (chosen && "grooph" in chosen.graph) {
      return (
        <GraphViewer
          key={chosen.id}
          doc={chosen.graph}
          back={{ href: `#/open?d=${payload}`, label: "Back to the comparison" }}
          context={`${chosen.label} · from ${set.title}`}
        />
      );
    }
  }
  return <Compare set={set} setIssues={opened.issues} payload={payload} />;
}

function LinkProblem({ message, details, retry }: { message: string; details: string[]; retry: () => void }) {
  return (
    <main className="link-problem" role="alert">
      <h1>This link could not be opened</h1>
      <p>{message}</p>
      {details.length > 0 ? (
        <details className="more">
          <summary>What is wrong with it</summary>
          <pre className="issue-lines">{details.join("\n")}</pre>
        </details>
      ) : null}
      <p className="muted">Nothing from it was stored on this device.</p>
      <button type="button" className="btn" onClick={retry}>Retry</button>
      <a className="btn btn-primary btn-large" href="#/build">
        Back to your graphs
      </a>
    </main>
  );
}
