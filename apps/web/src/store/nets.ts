import { slugify, uniqueId, type Net } from "@grooph/core";

import { newKey } from "./db.js";
import { requestPersistence } from "./persist.js";

export type NetRecord = { key: string; net: Net; updatedAt: number };

let opening: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("grooph-nets", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("nets", { keyPath: "key" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      resolve(db);
    };
  });
  opening.catch(() => { opening = undefined; });
  return opening;
}

/** A successful request can still be rolled back. Wait for the whole transaction before opening a saved net. */
async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("nets", mode);
    const request = action(tx.objectStore("nets"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error);
  });
}

export async function listNets(): Promise<NetRecord[]> {
  const records = await run<NetRecord[]>("readonly", (store) => store.getAll());
  return records.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getNet = (key: string) => run<NetRecord | undefined>("readonly", (store) => store.get(key));

export async function saveNet(net: Net, key = newKey()): Promise<NetRecord> {
  const record = { key, net, updatedAt: Date.now() };
  await run("readwrite", (store) => store.put(record));
  void requestPersistence();
  return record;
}

export async function deleteNet(key: string): Promise<void> {
  await run("readwrite", (store) => store.delete(key));
}

export async function createNet(name: string) {
  const taken = new Set(["input", "output", ...(await listNets()).map((r) => r.net.id)]);
  return saveNet({
    groophNet: 0, version: 1, name, id: uniqueId(slugify(name, "net"), taken),
    blocks: [{ id: "input", kind: "input" }, { id: "output", kind: "output" }], links: [],
  });
}

/** A copy gets an id distinct from the original, the nets here, and everything inside it. */
export async function copyNet(net: Net, name: string, base = slugify(name, "net")) {
  const taken = new Set((await listNets()).map((record) => record.net.id));
  taken.add(net.id);
  for (const item of [...net.blocks, ...net.links, ...(net.paths ?? [])]) taken.add(item.id);
  return saveNet({ ...structuredClone(net), id: uniqueId(base, taken), name, version: 1 });
}

export async function duplicateNet(key: string) {
  const source = await getNet(key);
  if (source) return copyNet(source.net, `${source.net.name} (copy)`, `${source.net.id}-copy`);
}

export const netHref = (key: string) => `#/n/${encodeURIComponent(key)}`;
