/**
 * Share links in the app (docs/executive.md §2): raw DEFLATE through fflate,
 * the library the app already ships for zips. Core owns the envelope.
 * A net link asks for its reader only once the envelope names the kind.
 */
import {
  buildShareEnvelope,
  decodeSharePayloadWith,
  encodeSharePayload,
  type DeflateRaw,
  type Graph,
  type OperationMap,
  type OpenedShare,
  type ProposalSet,
} from "@grooph/core";
import { deflateSync } from "fflate";
import { piece } from "../piece.js";
import { inflateRaw } from "./inflate.js";

export { inflateRaw };

export const deflateRaw: DeflateRaw = (bytes) => deflateSync(bytes, { level: 9 });

let last: { payload: string; opened: OpenedShare } | undefined;

/** Keep a successful decode when moving between the comparison and a full graph. */
export function openPayload(payload: string) {
  if (last?.payload === payload) return last.opened;
  const remember = (opened: OpenedShare) => {
    if (opened.ok) last = { payload, opened };
    return opened;
  };
  const offline = new Error("The net reader could not be fetched. Check the connection and try again.");
  const result = decodeSharePayloadWith(payload, inflateRaw, () =>
    piece("netReader", () => import("./netReader.js")).catch(() => { throw offline; }));
  if (!(result instanceof Promise)) return remember(result);
  return result.then(remember, (error): OpenedShare => ({
    ok: false, message: error === offline ? offline.message : "The net could not be read.", details: [],
  }));
}

/** The in-app route for a document: what `grooph share` would link to, without leaving the device. */
export function openRouteFor(doc: Graph | ProposalSet | OperationMap): string {
  return `#/open?d=${encodeSharePayload(buildShareEnvelope(doc), deflateRaw)}`;
}
