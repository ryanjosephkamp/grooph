import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const title = (page: Page) => page.locator(".title-name");
const saved = (page: Page) => expect(page.locator(".title-sub")).toHaveText("Net · saved");
const name = (page: Page) => page.locator(".sheet").getByLabel("Name", { exact: true });

async function start(page: Page) {
  await page.goto("./#/build");
  await button(page, "New net").click();
  await page.getByLabel("Net name").fill("Original");
  await button(page, "Create net").click();
  await expect(title(page)).toHaveText("Original");
}

// Simulate a quota failure without changing the other page's connection or the document on disk.
async function failWrites(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "nets") {
        this.transaction.abort();
        IDBObjectStore.prototype.put = put;
      }
      return request;
    };
  });
}

for (const copy of [false, true]) {
  test("two editors refresh clean work and protect a draft with " + (copy ? "Keep mine as a copy" : "Reload"), async ({ page, context }) => {
    await start(page);
    const original = page.url();
    const other = await context.newPage();
    await other.goto(original);
    await expect(title(other)).toHaveText("Original");
    await button(page, "Edit net Original").click();
    await name(page).fill("Remote");
    await saved(page);
    await expect(title(other)).toHaveText("Remote");
    await expect(button(other, "Undo")).toBeDisabled();
    await button(other, "Edit net Remote").click();
    await failWrites(other);
    await name(other).fill("Local");
    await expect(other.getByRole("alert")).toContainText("Could not save on this device.");
    await name(page).fill("Newer");
    await saved(page);
    await expect(other.getByRole("alert")).toContainText("This net changed in another tab");
    await expect(title(other)).toHaveText("Local");
    await button(other, copy ? "Keep mine as a copy" : "Reload").click();
    await expect(title(other)).toHaveText(copy ? "Local (copy)" : "Newer");
    await expect(other.getByRole("alert")).toHaveCount(0);
    if (copy) await expect(other).not.toHaveURL(original);
    else await expect(other).toHaveURL(original);
    await expect(button(other, "Undo")).toBeDisabled();
    await page.reload();
    await expect(title(page)).toHaveText("Newer");
  });
}

test("deletion in the library offers a new key and leaves the old key missing", async ({ page, context }) => {
  await start(page);
  const original = page.url();
  const library = await context.newPage();
  await library.goto("./#/build");
  await button(library, "Actions for Original").click();
  await button(library, "Delete").click();
  await button(library, "Delete for good").click();
  await expect(page.getByRole("alert")).toContainText("This net was deleted in another tab");
  await expect(button(page, "Reload")).toHaveCount(0);
  await button(page, "Edit net Original").click();
  await name(page).fill("Recovered");
  await button(page, "Keep mine as a copy").click();
  await expect(title(page)).toHaveText("Recovered (copy)");
  await expect(page).not.toHaveURL(original);
  await library.goto(original);
  await expect(library.getByRole("alert")).toContainText("This net is not on this device.");
});

test("a pending edit warns immediately on unload, flushes on hide, and survives reload", async ({ page }) => {
  await start(page);
  await button(page, "Edit net Original").click();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  await name(page).fill("Pending");
  await expect(page.locator(".title-sub")).toContainText("saving");
  const warning = page.waitForEvent("dialog");
  const reloading = page.reload({ timeout: 4000 }).catch(() => null);
  const dialog = await warning;
  await dialog.dismiss();
  expect(dialog.type()).toBe("beforeunload");
  await reloading;
  await saved(page);
  await expect(name(page)).toHaveValue("Pending");
  await name(page).fill("Hidden");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await saved(page);
  expect(await page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.clock.resume();
  await page.reload();
  await expect(title(page)).toHaveText("Hidden");
});

test("failed writes warn before leaving and Retry saves the current edit", async ({ page }) => {
  await start(page);
  await button(page, "Edit net Original").click();
  await failWrites(page);
  await name(page).fill("Recovered");
  await expect(page.getByRole("alert")).toContainText("Could not save on this device.");
  await failWrites(page);
  const dialog = page.waitForEvent("dialog");
  const back = page.getByRole("link", { name: "Back to the library" }).click();
  const warning = await dialog;
  expect(warning.message()).toContain("without saving");
  await warning.dismiss();
  await back;
  await button(page, "Retry").click();
  await saved(page);
  await page.reload();
  await expect(title(page)).toHaveText("Recovered");
});
