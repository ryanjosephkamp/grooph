import { SHARE_JSON_MAX } from "@grooph/core";
import { overNetLimit, parseNet } from "@grooph/core/net";

import { netHref, saveNet } from "../store/nets.js";
import type { ImportHost } from "../ui/Import.js";

export { overNetLimit, parseNet, validateNet } from "@grooph/core/net";

export async function importNet(json: unknown, name: string, host: Pick<ImportHost, "problem">, text?: string) {
  const over = overNetLimit(json);
  if (over) {
    host.problem({ name, issues: [], what: `A net too large to draw: ${over.message}. It was not opened.` });
    return false;
  }
  const content = text ?? JSON.stringify(json) ?? "";
  if (content.length > SHARE_JSON_MAX || new TextEncoder().encode(content).length > SHARE_JSON_MAX) {
    host.problem({ name, issues: [], what: `This net is over ${SHARE_JSON_MAX / 1_000_000} MB. It was not opened.` });
    return false;
  }
  const parsed = parseNet(json);
  if (!parsed.net) {
    host.problem({ name, issues: parsed.issues, what: "It is a net grooph cannot read." });
    return false;
  }
  try {
    const record = await saveNet(parsed.net);
    location.hash = netHref(record.key);
    return true;
  } catch {
    host.problem({ name, issues: [], what: "Could not save the net on this device." });
    return false;
  }
}
