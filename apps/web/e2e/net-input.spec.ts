import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";

import { NET_LIMITS } from "@grooph/core/net";
import { expect, test, type Page } from "@playwright/test";

import { repoRoot, sheet, status } from "./support.js";

const link = (doc: unknown, v = 1) =>
  "./#/open?d=" + deflateRawSync(JSON.stringify({ v, kind: "net", doc })).toString("base64url");
const doc = {
  groophNet: 0, version: 1, id: "sample", name: "Two blocks",
  blocks: [{ id: "x", kind: "input" }, { id: "y", kind: "output" }],
  links: [{ id: "xy", from: "x", to: "y" }],
};
const send = async (page: Page, source: string, body: unknown) => {
  if (source === "link") return page.goto(link(body));
  await page.goto("./#/build");
  const text = JSON.stringify(body);
  if (source === "file") return page.locator('input[type="file"]').setInputFiles({
    name: "sample.grooph-net.json", mimeType: "application/json", buffer: Buffer.from(text),
  });
  await page.getByRole("button", { name: "Paste a document" }).click();
  await page.getByLabel(/A graph's JSON/).fill(text);
  await page.getByRole("button", { name: "Open it" }).click();
};

for (const source of ["file", "paste", "link"]) {
  test(source + " refuses an oversized net before parsing and never stores it", async ({ page }) => {
    await send(page, source, { ...doc, blocks: Array(NET_LIMITS.blocks + 1).fill(null) });
    await expect(page.getByText(/a net too large to draw/i)).toBeVisible();
    await page.goto("./#/build");
    await page.reload();
    await expect(page.getByRole("button", { name: "New net" })).toBeVisible();
    await expect(page.locator("#nets-title")).toHaveCount(0);
  });
  test(source + " refuses a net with an unknown kind", async ({ page }) => {
    await send(page, source, { ...doc, blocks: [{ id: "x", kind: "not-a-kind" }] });
    await expect(page.getByText(/a net (grooph cannot read|that does not match its schema)/)).toBeVisible();
  });
}

for (const source of ["file", "link"]) {
  for (const file of ["E_DUPLICATE_ID/reused-id", "E_NEST_CYCLE/parents", "E_DANGLING_REF/missing-output", "W_JOIN_ONE_INPUT/missing-branch"]) {
    test(source + " still draws and explains " + file, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const net = JSON.parse(readFileSync(join(repoRoot, "fixtures/nets/invalid/" + file + ".grooph-net.json"), "utf8"));
      await send(page, source, net);
      await expect(page.locator(".net-picture svg")).toHaveAccessibleName(net.name);
      await expect(status(page)).toHaveClass(file.startsWith("E_") ? /status-error/ : /status-warning/);
      await status(page).click();
      await expect(sheet(page)).toContainText(file.split("/")[0]!);
      expect(errors).toEqual([]);
    });
  }
}

test("link text stays inert and each usable source identifies the destination", async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { fired: false }));
  const hostile = '"><img src=x onerror="window.fired=true"></style><svg onload="window.fired=true">&';
  await page.goto(link({
    ...doc, name: hostile, description: hostile,
    blocks: [{ ...doc.blocks[0], kind: { custom: hostile }, name: hostile, params: { [hostile]: hostile }, note: hostile }, doc.blocks[1]],
    links: [{ ...doc.links[0], label: hostile }],
    sources: ["javascript:window.fired=true", "data:text/html,test", "https://arxiv.org@evil.example", "http://",
      "https://bad host", "https://papers.example/one", "http://two.example/"].map((url) => ({ title: hostile, url })),
  }));
  await expect(page.locator(".net-picture svg > title")).toContainText(hostile);
  await expect(page.locator(".net-view img, .net-view script, .net-view [onload], .net-view [onerror]")).toHaveCount(0);
  await expect(page.locator('.net-view [href^="javascript:" i], .net-view [href^="data:" i]')).toHaveCount(0);
  await expect(page.locator(".net-source")).toHaveCount(7);
  const links = page.locator(".net-source a");
  await expect(links).toHaveCount(2);
  for (const row of await links.all()) {
    await expect(row).toHaveAttribute("rel", "noopener noreferrer");
    await expect(row).toContainText(new URL((await row.getAttribute("href"))!).hostname);
    await expect(row).toHaveAccessibleName(/opens in a new tab/);
  }
  expect(await page.evaluate(() => Reflect.get(window, "fired"))).toBe(false);
});

test("the library refreshes on return from another tab after creation and deletion", async ({ page, context }) => {
  await page.goto("./#/build");
  await expect(page.getByRole("button", { name: "New net" })).toBeVisible();
  const other = await context.newPage();
  await other.goto("./#/templates/architecture/vae/use");
  await other.getByLabel("Net name").fill("   ");
  await other.getByRole("button", { name: "Create net" }).click();
  await expect(other.locator(".title-name")).toHaveText("Variational autoencoder");
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const nets = page.getByRole("list", { name: "Nets on this device" });
  await expect(nets).toContainText("Variational autoencoder");
  await other.bringToFront();
  await other.getByRole("link", { name: "Back to the library" }).click();
  await other.getByRole("button", { name: "Actions for Variational autoencoder" }).click();
  await other.getByRole("button", { name: "Delete", exact: true }).click();
  await other.getByRole("button", { name: "Delete for good" }).click();
  await expect(other.getByRole("button", { name: "New net" })).toBeFocused();
  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(nets).toHaveCount(0);
});

test.describe("net pieces without the offline cache", () => {
  test.use({ serviceWorkers: "block" });

  for (const piece of ["NetScreen", "Architectures", "netReader"]) {
    test(piece + " can be retried in the same page", async ({ page }) => {
      let offline = true;
      await page.route("**/assets/" + piece + "-*.js*", (route) => offline ? route.abort() : route.continue());
      await page.goto(piece === "netReader" ? link(doc) : "./#/templates/architecture/vae");
      const retry = page.getByRole("button", { name: "Retry" });
      await expect(retry).toBeVisible();
      await page.evaluate(() => document.body.dataset.visit = "first");
      offline = false;
      await retry.click();
      await expect(page.locator(".net-picture svg")).toHaveAccessibleName(piece === "netReader" ? doc.name : "Variational autoencoder");
      await expect(page.locator("body")).toHaveAttribute("data-visit", "first");
    });
  }

  test("a failed library section is usable again without leaving the library", async ({ page }) => {
    await page.route("**/assets/NetLibrary-*.js*", (route) => route.abort());
    await page.goto("./#/build");
    const retry = page.getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    await page.unroute("**/assets/NetLibrary-*.js*");
    await retry.click();
    await expect(retry).toBeHidden();
    await page.getByRole("button", { name: "New net" }).click();
    await expect(page.getByLabel("Net name", { exact: true })).toBeVisible();
  });

  test("a theme fetch can fail without breaking the drawing, and a later choice still works", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let failed = false;
    await page.route("**/assets/themes-*.js*", (route) => {
      if (route.request().resourceType() === "fetch") failed = true;
      return route.abort();
    });
    await page.goto("./#/templates/architecture/vae");
    const svg = page.locator(".net-picture svg");
    await expect(svg).toBeVisible();
    await page.locator(".net-stage").evaluate((el) => el.setAttribute("data-look", "blueprint"));
    await expect.poll(() => failed).toBe(true);
    await page.locator(".net-stage").evaluate((el) => el.removeAttribute("data-look"));
    await page.unroute("**/assets/themes-*.js*");
    await expect(svg).not.toHaveAttribute("data-look", /.+/);
    await page.getByRole("button", { name: "Export" }).click();
    await sheet(page).locator("[data-pictures]").click();
    await page.getByRole("menuitemradio", { name: "Chalk" }).click();
    await expect(svg).toHaveAttribute("data-look", "chalk");
    await page.goto("./#/templates");
    const cards = page.locator("[data-architecture] img");
    await expect(cards).toHaveCount(8);
    await expect.poll(() => cards.evaluateAll((rows) =>
      rows.every((row) => decodeURIComponent(row.getAttribute("src")!).includes('data-look="chalk"')))).toBe(true);
    expect(errors).toEqual([]);
  });

  test("a damaged or newer link needs no net reader", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/netReader-")) requests.push(r.url()); });
    await page.goto("./#/open?d=broken");
    await expect(page.locator(".link-problem")).toBeVisible();
    await page.goto(link(doc, 99));
    await expect(page.locator(".link-problem")).toContainText("newer grooph");
    expect(requests).toEqual([]);
  });
});
