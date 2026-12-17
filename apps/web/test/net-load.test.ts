import { deflateRawSync } from "node:zlib";
import * as checks from "@grooph/core/net";
import { expect, it, vi } from "vitest";

import { openPayload } from "../src/doc/share.js";
import { piece } from "../src/piece.js";

vi.mock("../src/piece.js", () => ({ piece: vi.fn() }));

it("retries the same link after a fetch failure or a parser error, and keeps a successful decode", async () => {
  const doc = { groophNet: 0, id: "test", name: "Test", version: 1, blocks: [], links: [] };
  const payload = deflateRawSync(JSON.stringify({ v: 1, kind: "net", doc })).toString("base64url");
  vi.mocked(piece).mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ ...checks, parseNet: () => { throw new Error("Parser"); } })
    .mockResolvedValueOnce(checks);
  expect(await openPayload(payload)).toMatchObject({ ok: false, message: expect.stringContaining("connection") });
  expect(await openPayload(payload)).toMatchObject({ ok: false, message: "The net could not be read." });
  const opened = await openPayload(payload);
  expect(opened.ok).toBe(true);
  expect(openPayload(payload)).toBe(opened);
  expect(piece).toHaveBeenCalledTimes(3);
});
