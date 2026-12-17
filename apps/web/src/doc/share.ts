/**
 * Share links in the app (docs/executive.md §2): raw DEFLATE through fflate,
 * the library the app already ships for zips. Core owns the envelope and
 * every message; this file only supplies the codec.
 */
import {
  buildShareEnvelope,
  decodeSharePayloadWith,
  encodeSharePayload,
  type DeflateRaw,
  type Graph,
  type InflateRaw,
  type OperationMap,
  type ProposalSet,
} from "@grooph/core";
import { deflateSync, inflateSync } from "fflate";

export const deflateRaw: DeflateRaw = (bytes) => deflateSync(bytes, { level: 9 });

/**
 * fflate truncates to the `out` buffer it is given, so a buffer one byte past
 * the cap tells "too large" apart from "fits exactly" without unpacking more.
 */
export const inflateRaw: InflateRaw = (bytes, maxOutput) => {
  const out = inflateSync(bytes, { out: new Uint8Array(maxOutput + 1) });
  if (out.length > maxOutput) throw new RangeError(`unpacks to more than ${maxOutput} bytes`);
  return out;
};

// The app has no net view. Core refuses that kind without loading its validator on every page.
const decode = (payload: string) => decodeSharePayloadWith(payload, inflateRaw, undefined);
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
