/** Share links for every document kind. The app loads net checks when it encounters a net. */
import { overNetLimit } from "./net/limits.js";
import { stringifyNet } from "./net/canonical.js";
import { netSchema } from "./net/schema.js";
import { isNetLike, parseNet, validateNet } from "./net/validate.js";
import * as viewer from "./share-viewer.js";
import { SHARE_VERSION, ShareError, type DeflateRaw, type InflateRaw, type OpenedShare, type ShareEnvelope } from "./share-viewer.js";
import type { Net } from "./types.js";

export * from "./share-viewer.js";

export function buildShareEnvelope(doc: ShareEnvelope["doc"]): ShareEnvelope {
  if (!isNetLike(doc)) return viewer.buildShareEnvelope(doc as Exclude<typeof doc, Net>);
  const parsed = parseNet(doc);
  if (!parsed.net) throw new ShareError("this net does not match the net schema", parsed.issues);
  return { v: SHARE_VERSION, kind: "net", doc: netSchema.canon(parsed.net) as Net };
}

/** Keep numeric property names in canonical order in the compressed document, too. */
export function envelopeText(envelope: ShareEnvelope): string {
  return envelope.kind === "net"
    ? `{"v":${envelope.v},"kind":"net","doc":${stringifyNet(envelope.doc)}}`
    : viewer.envelopeText(envelope);
}

export function encodeSharePayload(envelope: ShareEnvelope, deflate: DeflateRaw): string {
  return viewer.toBase64Url(deflate(new TextEncoder().encode(envelopeText(envelope))));
}

export function decodeSharePayload(payload: string, inflate: InflateRaw): OpenedShare {
  return viewer.decodeSharePayloadWith(payload, inflate, { overNetLimit, parseNet, validateNet });
}

export function decodeSharePayloadWith(payload: string, inflate: InflateRaw, checkNet: undefined): OpenedShare<Exclude<ShareEnvelope, { kind: "net" }>>;
export function decodeSharePayloadWith(payload: string, inflate: InflateRaw, checkNet: typeof validateNet): OpenedShare;
export function decodeSharePayloadWith(payload: string, inflate: InflateRaw, checkNet: typeof validateNet | undefined): OpenedShare {
  return checkNet
    ? viewer.decodeSharePayloadWith(payload, inflate, { overNetLimit, parseNet, validateNet: checkNet })
    : viewer.decodeSharePayloadWith(payload, inflate, undefined);
}

export function parseShareEnvelope(json: unknown): OpenedShare {
  return viewer.parseShareEnvelope(json, { overNetLimit, parseNet, validateNet });
}
