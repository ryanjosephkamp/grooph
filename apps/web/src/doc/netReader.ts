import { parseNet } from "@grooph/core/net";

import { netHref, saveNet } from "../store/nets.js";
import type { ImportHost } from "../ui/Import.js";

export { overNetLimit, parseNet, validateNet } from "@grooph/core/net";

export async function importNet(json: unknown, name: string, host: Pick<ImportHost, "problem">) {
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
