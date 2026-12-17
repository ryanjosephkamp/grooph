import type { Net } from "@grooph/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NetStore } from "../src/doc/netStore.js";
import { copyNet, createNet, deleteNet, duplicateNet, getNet, listNets, netHref, saveNet, type NetRecord } from "../src/store/nets.js";

const net: Net = {
  groophNet: 0, version: 3, id: "encoder", name: "Encoder",
  blocks: [{ id: "image", kind: "input" }], links: [],
};

// A request gets a result before its transaction commits. Keep the snapshots separate, as IndexedDB does.
function fakeDatabase() {
  let rows = new Map<string, NetRecord>();
  const db = {
    createObjectStore: vi.fn(),
    close: vi.fn(),
    onversionchange: () => {},
    abort: false,
    transaction(store: string, mode: IDBTransactionMode) {
      expect(store).toBe("nets");
      const snapshot = structuredClone(rows);
      const tx = {
        error: new Error("Storage full"),
        onabort: () => {},
        oncomplete: () => {},
        objectStore(name: string) {
          expect(name).toBe(store);
          return {
            get: (key: string) => ({ result: snapshot.get(key) }),
            getAll: () => ({ result: [...snapshot.values()] }),
            put: (record: NetRecord) => ({ result: snapshot.set(record.key, structuredClone(record)) }),
            delete: (key: string) => ({ result: snapshot.delete(key) }),
          };
        },
      };
      queueMicrotask(() => {
        if (db.abort) return tx.onabort();
        if (mode === "readwrite") rows = snapshot;
        tx.oncomplete();
      });
      return tx;
    },
  };
  const open = vi.fn(() => {
    const request = { result: db, onupgradeneeded: () => {}, onsuccess: () => {} };
    queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  });
  vi.stubGlobal("indexedDB", { open });
  return { db, open };
}

let fake: ReturnType<typeof fakeDatabase>;
beforeEach(() => { fake = fakeDatabase(); });
afterEach(() => {
  fake.db.onversionchange();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("uses a separate database and lists snapshots by most recent change", async () => {
  expect(await listNets()).toEqual([]);
  expect(fake.open).toHaveBeenCalledWith("grooph-nets", 1);
  expect(fake.db.createObjectStore).toHaveBeenCalledWith("nets", { keyPath: "key" });
  const time = vi.spyOn(Date, "now").mockReturnValue(101);
  const first = await saveNet(structuredClone(net));
  first.net.name = "Not saved";
  expect((await getNet(first.key))?.net).toEqual(net);
  time.mockReturnValue(102);
  const second = await saveNet(net);
  expect((await listNets()).map((r) => r.key)).toEqual([second.key, first.key]);
  time.mockReturnValue(103);
  const changed = await saveNet({ ...net, name: "Updated" }, first.key);
  expect(await listNets()).toEqual([changed, second]);
  expect(changed.updatedAt).toBe(103);
  expect(netHref("a/b")).toBe("#/n/a%2Fb");
  await deleteNet(first.key);
  expect(await getNet(first.key)).toBeUndefined();
  expect(await duplicateNet(first.key)).toBeUndefined();
  expect(await listNets()).toEqual([second]);
});

it("gives duplicates and architecture copies independent keys and fresh document ids", async () => {
  const saved = await saveNet(net);
  const copy = (await duplicateNet(saved.key))!;
  expect(copy.key).not.toBe(saved.key);
  expect(copy.net).toEqual({ ...net, name: "Encoder (copy)", id: "encoder-copy", version: 1 });
  expect((await duplicateNet(saved.key))?.net.id).toBe("encoder-copy-2");
  expect((await copyNet(net, "Encoder")).net.id).toBe("encoder-2");
  expect((await copyNet(net, "Image")).net.id).toBe("image-2");
  expect(await getNet(saved.key)).toEqual(saved);
});

it("reports a transaction that aborts after the write request", async () => {
  fake.db.abort = true;
  await expect(saveNet(net)).rejects.toThrow("Storage full");
  fake.db.abort = false;
  expect(await listNets()).toEqual([]);
});

it("starts with two unconnected ends and avoids id collisions with them and other nets", async () => {
  const first = await createNet("Input");
  expect((await getNet(first.key))?.net).toEqual({
    groophNet: 0, id: "input-2", name: "Input", version: 1, links: [],
    blocks: [{ id: "input", kind: "input" }, { id: "output", kind: "output" }],
  });
  expect((await createNet("Input")).net.id).toBe("input-3");
});

it("flushes edits and undo to the same library record", async () => {
  const record = await createNet("Stages");
  const store = new NetStore(record.net, (net) => saveNet(net, record.key));
  store.apply([{ op: "setBlock", id: "input", patch: { name: "Image" } }], "input/name");
  await store.flush();
  expect((await getNet(record.key))?.net.blocks[0].name).toBe("Image");
  store.undo();
  await store.flush();
  expect((await listNets()).map((r) => r.net)).toEqual([record.net]);
});
