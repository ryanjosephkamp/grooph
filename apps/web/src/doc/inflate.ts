import type { InflateRaw } from "@grooph/core";
import { inflateSync } from "fflate";

/** fflate truncates to the buffer it is given. One byte past the cap distinguishes overflow from an exact fit. */
export const inflateRaw: InflateRaw = (bytes, maxOutput) => {
  const out = inflateSync(bytes, { out: new Uint8Array(maxOutput + 1) });
  if (out.length > maxOutput) throw new RangeError(`unpacks to more than ${maxOutput} bytes`);
  return out;
};
