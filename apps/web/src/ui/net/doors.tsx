import { useEffect, useState, type ComponentType } from "react";

import { piece } from "../../piece.js";

/** A section can arrive after the rest of its screen. Keep the other sections usable if the fetch fails. */
export function door<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return function Part(props: P) {
    const [part, setPart] = useState<{ default: ComponentType<P> } | null>();
    useEffect(() => {
      if (part !== undefined) return;
      let live = true;
      load().then((m) => live && setPart(m), () => live && setPart(null));
      return () => { live = false; };
    }, [part]);
    if (part === undefined) return <p role="status">Opening…</p>;
    if (!part) return (
      <div className="notice" role="alert">
        Could not fetch this part of grooph.
        <button type="button" className="btn" onClick={() => setPart(undefined)}>Retry</button>
        <a className="btn" href="#/build">Back to the library</a>
      </div>
    );
    return <part.default {...props} />;
  };
}

const library = () => piece("NetLibrary", () => import("./NetLibrary.js"));
export const NetLibrary = door(library);
export const NewNet = door(async () => ({ default: (await library()).NewNet }));
export const NetEditor = door(() => piece("NetEditor", () => import("./NetEditor.js")));
export const architectures = () => piece("Architectures", () => import("./Architectures.js"));
export const Architectures = door(architectures);
export const NetScreen = door(() => piece("NetScreen", () => import("./NetScreen.js")));
