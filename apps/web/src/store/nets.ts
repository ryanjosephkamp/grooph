import { slugify, uniqueId, type Net } from "@grooph/core";

import { newKey } from "./db.js";
import { requestPersistence } from "./persist.js";

export type NetRecord = { key: string; net: Net; updatedAt: number };

let opening: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  if (opening) return opening;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("grooph-nets", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("nets")) db.createObjectStore("nets", { keyPath: "key" });
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB"));
    request.onblocked = () => reject(new Error("IndexedDB upgrade blocked by another tab"));
    request.onsuccess = () => {
      const db = request.result;
      // A blocked request may still succeed after the caller has tried again.
      if (opening !== pending) return db.close();
      db.onclose = forget;
      db.onversionchange = () => { forget(); db.close(); };
      resolve(db);
    };
  });
  function forget() {
    if (opening === pending) opening = undefined;
  }
  opening = pending;
  pending.catch(forget);
  return pending;
}

/** A successful request can still be rolled back. Wait for the whole transaction before opening a saved net. */
async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>, retry = true): Promise<T> {
  const pending = database();
  const db = await pending;
  let tx: IDBTransaction;
  try {
    tx = db.transaction("nets", mode);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "InvalidStateError")) throw error;
    if (opening === pending) opening = undefined;
    if (retry) return run(mode, action, false);
    throw error;
  }
  return new Promise((resolve, reject) => {
    const request = action(tx.objectStore("nets"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error ?? new Error("Transaction aborted"));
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

/** Read the source and reserve the new document id in the same transaction as the write. */
async function insert(make: (rows: NetRecord[], taken: Set<string>) => Net | undefined) {
  let record: NetRecord | undefined;
  await run("readwrite", (store) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const rows: NetRecord[] = request.result;
      const net = make(rows, new Set(rows.map((r) => r.net.id)));
      if (!net) return;
      record = { key: newKey(), net, updatedAt: Date.now() };
      store.add(record);
    };
    return request;
  });
  if (record) void requestPersistence();
  return record;
}

export async function createNet(name: string) {
  return (await insert((_, taken) => {
    taken.add("input").add("output");
    return {
      groophNet: 0, version: 1, name, id: uniqueId(slugify(name, "net"), taken),
      blocks: [{ id: "input", kind: "input" }, { id: "output", kind: "output" }], links: [],
    };
  }))!;
}

function copy(net: Net, name: string, base: string, taken: Set<string>): Net {
  taken.add(net.id);
  for (const item of [...net.blocks, ...net.links, ...(net.paths ?? [])]) taken.add(item.id);
  return { ...structuredClone(net), id: uniqueId(base, taken), name, version: 1 };
}

export async function copyNet(net: Net, name: string) {
  return (await insert((_, taken) => copy(net, name, slugify(name, "net"), taken)))!;
}

export function duplicateNet(key: string) {
  return insert((rows, taken) => {
    const net = rows.find((r) => r.key === key)?.net;
    if (net) return copy(net, `${net.name} (copy)`, `${net.id}-copy`, taken);
  });
}

export const netHref = (key: string) => `#/n/${encodeURIComponent(key)}`;
