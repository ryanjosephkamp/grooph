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

function decode(payload: string) {
  const result = decodeSharePayloadWith(payload, inflateRaw, () => piece("netReader", () => import("./netReader.js")));
  if (!(result instanceof Promise)) return result;
  return result.catch((): OpenedShare => {
    return { ok: false, message: "The net could not be opened. Check the connection and reload the page.", details: [] };
  });
}
let last: { payload: string; opened: ReturnType<typeof decode> } | undefined;

/** Open a link's payload. The last result is kept, so moving between the compare view and a full graph does not unpack twice. */
export function openPayload(payload: string) {
  if (last?.payload !== payload) last = { payload, opened: decode(payload) };
  return last.opened;
}

/** The in-app route for a document: what `grooph share` would link to, without leaving the device. */
export function openRouteFor(doc: Graph | ProposalSet | OperationMap): string {
  return `#/open?d=${encodeSharePayload(buildShareEnvelope(doc), deflateRaw)}`;
}
