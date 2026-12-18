const netLists = { blocks: 1_000, links: 4_000, paths: 50, symbols: 200, sources: 200 } as const;
export const NET_LIMITS = { ...netLists, pathEntries: 10_000 } as const;

const count = (n: number): string => n.toLocaleString("en");

/** Check the list lengths before counting path entries across all blocks and links. */
export function overNetLimit(json: unknown): { path: string; message: string } | undefined {
  if (json === null || typeof json !== "object" || Array.isArray(json)) return undefined;
  const doc = json as Record<string, unknown>;
  for (const [key, limit] of Object.entries(netLists)) {
    const list = doc[key];
    if (Array.isArray(list) && list.length > limit) {
      return { path: `/${key}`, message: `${count(list.length)} ${key}, more than the ${count(limit)} grooph draws in a net` };
    }
  }
  let entries = 0;
  for (const list of [doc.blocks, doc.links]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) if (Array.isArray(item?.paths)) entries += item.paths.length;
  }
  if (entries > NET_LIMITS.pathEntries) {
    return { path: "/paths", message: `${count(entries)} path entries in all, more than the ${count(NET_LIMITS.pathEntries)} grooph draws in a net` };
  }
  return undefined;
}
