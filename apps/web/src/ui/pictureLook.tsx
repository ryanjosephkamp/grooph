import type { Graph, Net } from "@grooph/core";
import { useEffect, useState } from "react";

import { piece } from "../piece.js";
import { Segmented } from "./fields.js";

/**
 * The look a picture is kept in (docs/exports.md, "Looks"): Standard, which is the picture as it has always been, or
 * one of three other drawings of the same document. Standard is what there is until somebody chooses, and needs
 * nothing of this but the choice itself. The others are a piece of the app (`LookPicture.tsx`) with a quarter of a
 * megabyte of lettering in it, fetched when one is chosen or was chosen on an earlier visit.
 *
 * A look is for a picture that leaves the app. It changes no document, no link, and nothing on the canvas.
 */
const KEY = "groophLook";
type Piece = typeof import("./LookPicture.js");
let here: Piece | undefined;

/** What was chosen on this device: a look's name, with `-wide` after it for its wide size. Anything else kept there is Standard. */
function kept(): string {
  try {
    return /^(?:glass|ribbon|arc)(?:-wide)?$/.exec(localStorage.getItem(KEY) ?? "")?.[0] ?? "";
  } catch {
    return "";
  }
}

export function useLook(): [look: string, choose: (look: string) => void] {
  const [look, setLook] = useState(kept);
  return [look, (next) => {
    setLook(next);
    try {
      if (next) localStorage.setItem(KEY, next);
      else localStorage.removeItem(KEY);
    } catch {
      /* chosen, not kept */
    }
  }];
}

const LOOKS = ["Standard", "Glass", "Ribbon", "Arc"].map((label) => ({ value: label === "Standard" ? "" : label.toLowerCase(), label }));

export function LookChoice({ look, choose }: { look: string; choose: (look: string) => void }) {
  const [name, size] = look.split("-") as [string, string?];
  return <Segmented label="Look" value={name} options={LOOKS} onChange={(next) => choose(next && size ? `${next}-${size}` : next)} />;
}

/** The document in the look chosen, to see and to keep: once its piece has come. */
export function InLook(props: { doc: Graph | Net; look: string; choose: (look: string) => void; file: string; theme?: "light" | "dark"; setTheme?: (theme: "light" | "dark") => void }) {
  const [state, setState] = useState<"here" | "coming" | "failed">(here ? "here" : "coming");
  useEffect(() => {
    if (state !== "coming") return;
    let gone = false;
    piece("LookPicture", () => import("./LookPicture.js")).then(
      (came) => ((here = came), !gone && setState("here")),
      () => !gone && setState("failed"),
    );
    return () => void (gone = true);
  }, [state]);
  if (state === "here" && here) return <here.LookPicture {...props} Segmented={Segmented} />;
  if (state === "coming") return <p className="field-hint" role="status">Drawing…</p>;
  return (
    <div className="refusal" role="alert">
      <p>This look needs a connection the first time.</p>
      <button type="button" className="btn" onClick={() => setState("coming")}>Try again</button>
    </div>
  );
}
