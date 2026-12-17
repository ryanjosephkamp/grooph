import { lazy, Suspense, type ComponentType } from "react";

import { piece } from "../../piece.js";

/** A section can arrive after the rest of its screen. Keep the other sections usable if the fetch fails. */
function door<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  const Part = lazy(() => load().catch(() => ({
    default: () => <p className="notice" role="alert">Could not fetch this part of grooph. Reload the page to try again.</p>,
  })));
  return (props: P) => <Suspense fallback={null}><Part {...props} /></Suspense>;
}

const library = () => piece("NetLibrary", () => import("./NetLibrary.js"));
export const NetLibrary = door(library);
export const NewNet = door(async () => ({ default: (await library()).NewNet }));
export const NetEditor = door(() => piece("NetEditor", () => import("./NetEditor.js")));
export const architectures = () => piece("Architectures", () => import("./Architectures.js"));
export const Architectures = door(architectures);
export const NetScreen = door(() => piece("NetScreen", () => import("./NetScreen.js")));
