import { validateNet } from "@grooph/core/net";
import type { Net } from "@grooph/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NetStore } from "../src/doc/netStore.js";
import { copyNet, countNets, createNet, deleteNet, duplicateNet, getNet, listNets, netHref, saveNet, watchNets, type NetRecord } from "../src/store/nets.js";

const net: Net = {
  groophNet: 0, version: 3, id: "encoder", name: "Encoder",
  blocks: [{ id: "image", kind: "input" }], links: [],
};

// A request gets a result before its transaction commits. Keep the snapshots separate, as IndexedDB does.
function fakeDatabase() {
  let rows = new Map<string, NetRecord>();
  let created = false;
  let closed = false;
  const db = {
    objectStoreNames: { contains: (name: string) => created && name === "nets" },
    createObjectStore: vi.fn(() => {
      if (created) throw new DOMException("Already exists", "ConstraintError");
      created = true;
    }),
    close() { closed = true; },
    onclose: () => {},
    onversionchange: () => {},
    fail: "",
    abort: false,
    error: new Error("Storage full") as Error | null,
    transaction(store: string, mode: IDBTransactionMode) {
      expect(store).toBe("nets");
      if (closed || db.fail === "closed") throw new DOMException("Closed", "InvalidStateError");
      let snapshot: typeof rows;
      const work: (() => void)[] = [];
      function request<T>(read: () => T) {
        const req = { result: undefined as T, error: null, onsuccess: () => {} };
        work.push(() => { req.result = read(); req.onsuccess(); });
        return req;
      }
      const tx = {
        error: db.error,
        onabort: () => {},
        oncomplete: () => {},
        objectStore(name: string) {
          expect(name).toBe(store);
          return {
            get: (key: string) => request(() => snapshot.get(key)),
            count: () => request(() => snapshot.size),
            getAll: () => request(() => [...snapshot.values()]),
            put: (record: NetRecord) => request(() => snapshot.set(record.key, structuredClone(record))),
            add: (record: NetRecord) => request(() => {
              expect(snapshot.has(record.key)).toBe(false);
              snapshot.set(record.key, structuredClone(record));
            }),
            delete: (key: string) => request(() => snapshot.delete(key)),
          };
        },
      };
      queueMicrotask(() => {
        snapshot = structuredClone(rows);
        for (const run of work) run();
        if (db.abort) return tx.onabort();
        if (mode === "readwrite") rows = snapshot;
        tx.oncomplete();
      });
      return tx;
    },
  };
  const open = vi.fn(() => {
    const request = {
      result: db, error: new Error("Open failed"), onerror: () => {}, onblocked: () => {},
      onupgradeneeded: () => {}, onsuccess: () => {},
    };
    queueMicrotask(() => {
      if (db.fail === "error") return request.onerror();
      if (db.fail === "blocked") return request.onblocked();
      closed = false;
      request.onupgradeneeded();
      request.onsuccess();
    });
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
  const changed = await saveNet({ ...net, name: "Updated" }, first);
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

it("starts with two connected ends and avoids id collisions with them and other nets", async () => {
  const first = await createNet("Input");
  expect((await getNet(first.key))?.net).toEqual({
    groophNet: 0, id: "input-2", name: "Input", version: 1, links: [{ id: "input-to-output", from: "input", to: "output" }],
    blocks: [{ id: "input", kind: "input" }, { id: "output", kind: "output" }],
  });
  expect(validateNet(first.net)).toEqual([]);
  expect((await createNet("Input")).net.id).toBe("input-3");
  expect(validateNet((await createNet("Input to output")).net)).toEqual([]);
  expect(await countNets()).toBe(3);
});

it("flushes edits and undo to the same library record", async () => {
  const record = await createNet("Stages");
  const store = new NetStore(record.net, (net, updatedAt) => saveNet(net, { key: record.key, updatedAt }), record.updatedAt);
  store.apply([{ op: "setBlock", id: "input", patch: { name: "Image" } }], "input/name");
  await store.flush();
  expect((await getNet(record.key))?.net.blocks[0].name).toBe("Image");
  store.undo();
  await store.flush();
  expect((await listNets()).map((r) => r.net)).toEqual([record.net]);
});

it("drops failed and blocked opens, closes on upgrade, and reconnects after eviction", async () => {
  fake.db.fail = "error";
  await expect(listNets()).rejects.toThrow("Open failed");
  fake.db.fail = "blocked";
  await expect(listNets()).rejects.toThrow("blocked");
  fake.db.fail = "";
  await listNets();
  fake.db.onversionchange();
  await listNets();
  fake.db.close();
  fake.db.onclose();
  await listNets();
  expect(fake.open).toHaveBeenCalledTimes(5);
  expect(fake.db.createObjectStore).toHaveBeenCalledTimes(1);
});

it("retries a closed connection once and always gives an abort a reason", async () => {
  await listNets();
  fake.db.close();
  expect(await listNets()).toEqual([]);
  expect(fake.open).toHaveBeenCalledTimes(2);
  fake.db.fail = "closed";
  await expect(listNets()).rejects.toMatchObject({ name: "InvalidStateError" });
  expect(fake.open).toHaveBeenCalledTimes(3);
  fake.db.fail = "";
  fake.db.abort = true;
  fake.db.error = null;
  await expect(createNet("Draft")).rejects.toThrow("Transaction aborted");
  fake.db.abort = false;
  expect(await listNets()).toEqual([]);
});

it("serializes concurrent copies, including the source lookup and id choice", async () => {
  const saved = await saveNet(net);
  const tx = vi.spyOn(fake.db, "transaction");
  await Promise.all([duplicateNet(saved.key), duplicateNet(saved.key), copyNet(net, "A"), copyNet(net, "A")]);
  expect(tx.mock.calls).toEqual(Array(4).fill(["nets", "readwrite"]));
  expect((await listNets()).map((r) => r.net.id).sort()).toEqual(["a", "a-2", "encoder", "encoder-copy", "encoder-copy-2"]);
});

it("compares the timestamp in the write transaction even for simultaneous saves and clock rollback", async () => {
  vi.spyOn(Date, "now").mockReturnValue(100);
  const original = await saveNet(net);
  const tx = vi.spyOn(fake.db, "transaction");
  const [first, second] = await Promise.allSettled([
    saveNet({ ...net, name: "First" }, original),
    saveNet({ ...net, name: "Second" }, original),
  ]);
  expect(tx.mock.calls).toEqual([["nets", "readwrite"], ["nets", "readwrite"]]);
  expect(first).toMatchObject({ status: "fulfilled", value: { updatedAt: 101 } });
  expect(second).toMatchObject({ status: "rejected", reason: { reason: "changed" } });
  expect((await getNet(original.key))?.net.name).toBe("First");
  await deleteNet(original.key);
  await expect(saveNet(net, original)).rejects.toMatchObject({ reason: "deleted" });
  expect(await listNets()).toEqual([]);
});

it("refreshes a clean editor, protects a dirty one, and never resurrects a deleted record", async () => {
  const original = await saveNet(net);
  const { key } = original;
  const store = new NetStore(net, (doc, updatedAt) => saveNet(doc, { key, updatedAt }), original.updatedAt);
  const remote = await saveNet({ ...net, name: "Remote" }, original);
  await store.receive(remote);
  await store.receive(original);
  expect(store.get()).toMatchObject({ net: remote.net, canUndo: false, saving: "saved" });
  store.apply([{ op: "setNet", patch: { name: "Draft" } }]);
  const newest = await saveNet({ ...net, name: "Other" }, remote);
  await store.flush();
  expect(store.get()).toMatchObject({ conflict: "changed", net: { name: "Draft" } });
  expect(await getNet(key)).toEqual(newest);
  await store.receive(newest, true);
  expect(store.get()).toMatchObject({ net: newest.net, canUndo: false, saving: "saved", conflict: undefined });
  await deleteNet(key);
  await store.receive(undefined);
  store.apply([{ op: "setNet", patch: { name: "Still here" } }]);
  await store.flush();
  expect(store.get().conflict).toBe("deleted");
  expect(await getNet(key)).toBeUndefined();
});

it("keeps a dirty draft when notified before its timer fires and allows saving a separate copy", async () => {
  const original = await saveNet(net);
  const save = vi.fn(async () => {});
  const store = new NetStore(net, save, original.updatedAt);
  store.apply([{ op: "setNet", patch: { name: "Local" } }]);
  const remote = await saveNet({ ...net, name: "Remote" }, original);
  await store.receive(remote);
  await store.flush();
  expect(save).not.toHaveBeenCalled();
  expect(store.get().conflict).toBe("changed");
  const copy = await copyNet(store.get().net, store.get().net.name + " (copy)");
  expect(copy.net.name).toBe("Local (copy)");
  expect(await getNet(original.key)).toEqual(remote);
});

it("broadcasts committed keys and continues to save when channels are unavailable", async () => {
  const keys: string[] = [];
  const stop = watchNets((key) => keys.push(key));
  try {
    const record = await saveNet(net);
    await deleteNet(record.key);
    await vi.waitFor(() => expect(keys).toEqual([record.key, record.key]));
  } finally {
    stop?.();
  }
  vi.stubGlobal("BroadcastChannel", undefined);
  expect(watchNets(() => {})).toBeUndefined();
  expect(await saveNet(net)).toMatchObject({ net });
});
