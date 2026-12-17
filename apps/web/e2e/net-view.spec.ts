import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { downloadBytes, downloadText, importDocument, repoRoot, sheet, status } from "./support.js";

const source = readFileSync(join(repoRoot, "architectures/vae.grooph-net.json"), "utf8");
const architecture = "./#/templates/architecture/vae";
const transformer = "./#/templates/architecture/transformer";
const title = "Variational autoencoder";
const drawing = (page: Page) => page.locator(".net-picture svg");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const nets = (page: Page) => page.getByRole("list", { name: "Nets on this device" });
const block = (page: Page, id: string) => drawing(page).locator(`[data-block="${id}"]`);
const option = (page: Page, name: string) => page.getByRole("menuitemcheckbox", { name, exact: true });
const errors = new WeakMap<Page, string[]>();

async function fittedPicture(page: Page, phone: boolean, whole = false) {
  const bounds = await drawing(page).evaluate((el) => {
    const svg = el as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    const column = svg.closest(".net-scroll")!;
    const room = column.getBoundingClientRect();
    const style = getComputedStyle(column);
    const left = room.left + parseFloat(style.paddingLeft);
    const top = room.top + parseFloat(style.paddingTop);
    const right = room.left + column.clientWidth - parseFloat(style.paddingRight);
    const bottom = room.top + column.clientHeight - parseFloat(style.paddingBottom);
    return {
      left: box.left - left, top: box.top - top, right: right - box.right, bottom: bottom - box.bottom,
      ideal: Math.min(1, (right - left) / svg.viewBox.baseVal.width, (bottom - top) / svg.viewBox.baseVal.height),
      width: box.width, scale: box.width / svg.viewBox.baseVal.width,
      padding: Math.min(parseFloat(style.paddingLeft), parseFloat(style.paddingRight)),
    };
  });
  if (phone) {
    expect(Math.min(bounds.left, bounds.right)).toBeGreaterThanOrEqual(-0.5);
    expect(bounds.padding).toBeGreaterThan(0);
    expect(bounds.width).toBeGreaterThan(380);
    expect(bounds.width).toBeLessThanOrEqual(400);
    expect(Math.max(bounds.left, bounds.right)).toBeLessThan(0.5);
  } else {
    expect(bounds.scale).toBeCloseTo(whole ? bounds.ideal : Math.max(0.75, bounds.ideal), 3);
    expect(Math.abs(bounds.left - bounds.right)).toBeLessThan(1.1);
    if (whole || bounds.ideal >= 0.75) {
      expect(Math.min(bounds.top, bounds.bottom, bounds.left, bounds.right)).toBeGreaterThanOrEqual(-0.5);
      expect(bounds.top).toBeCloseTo(bounds.bottom, 0);
    }
  }
  return bounds.width;
}

test.beforeEach(({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on("pageerror", (error) => messages.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") messages.push(message.text());
  });
});

test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

function checks(touch: boolean) {
  const press = (target: Locator) => touch ? target.tap() : target.click();
  const back = (page: Page) => press(page.getByRole("link", { name: "Back to the library" }));
  const close = (page: Page) => press(button(page, "Close panel"));
  const encoder = (page: Page) => block(page, "encoder").locator(".net-target").first();

  test("browse all eight architectures, open and shut a block, and follow a path", async ({ page }) => {
    await page.goto("./#/templates");
    const cards = page.getByRole("list", { name: "Architectures" });
    await expect(cards.locator("a[data-architecture]")).toHaveCount(8);
    await expect(cards.locator("img")).toHaveCount(8);
    await expect(cards.locator('[data-architecture="transformer"]')).toContainText("After Vaswani et al., 2017");
    await press(cards.locator('[data-architecture="vae"]'));
    await expect(page).toHaveURL(/#\/templates\/architecture\/vae$/);
    const svg = drawing(page);
    await expect(svg).toHaveAccessibleName(title);
    await expect(svg).toHaveAttribute("role", "img");
    await expect(page.locator(".net-source a").first()).toHaveAttribute("href", /^https:\/\//);
    await fittedPicture(page, touch);
    await expect(block(page, "enc-linear")).toHaveCount(0);
    await press(encoder(page));
    await expect(block(page, "enc-linear")).toHaveCount(1);
    await press(encoder(page));
    await expect(block(page, "enc-linear")).toHaveCount(0);
    await press(button(page, "Training"));
    await expect(block(page, "prior")).toHaveAttribute("opacity", "0.2");
    await press(button(page, "All paths"));
    await expect(block(page, "prior")).not.toHaveAttribute("opacity", "0.2");
    await expect(svg.locator("text").filter({ hasText: "B × d_z" }).first()).toBeVisible();
    await press(button(page, "Show"));
    await press(option(page, "Concrete values"));
    await expect(svg.locator("text").filter({ hasText: "B × 20" }).first()).toBeVisible();
    await press(option(page, "Formulas"));
    await expect(svg.locator("text").filter({ hasText: "ε ∼ N(0, I)" }).first()).toBeVisible();
    await press(option(page, "Notes"));
    await expect(svg.locator("text").filter({ hasText: "Draw ε" }).first()).toBeVisible();
    await press(option(page, "Key"));
    await expect(svg.locator("[data-key]")).toHaveCount(0);
    await press(button(page, "Show"));
    const fitted = await fittedPicture(page, touch);
    await press(button(page, "Zoom in"));
    expect((await svg.boundingBox())!.width).toBeGreaterThan(fitted);
    await press(button(page, "Zoom out"));
    expect((await svg.boundingBox())!.width).toBeCloseTo(fitted, 0);
    await press(button(page, touch ? "Zoom in" : "Zoom out"));
    if (!touch) expect((await svg.boundingBox())!.width).toBeLessThan(fitted);
    await press(button(page, "Fit"));
    expect(await fittedPicture(page, touch)).toBeCloseTo(fitted, 0);
    await press(button(page, "Show"));
    await press(page.getByRole("menuitem", { name: "Open all" }));
    await expect(block(page, "enc-linear")).toHaveCount(1);
    await press(button(page, "Show"));
    await press(page.getByRole("menuitem", { name: "Shut all" }));
    await expect(block(page, "enc-linear")).toHaveCount(0);
    await press(page.locator(".net-outline button").filter({ hasText: /^Linear \(linear\)/ }).first());
    await expect(block(page, "enc-linear")).toHaveClass(/is-on/);
  });

  test("the Show menu reads out its choices and returns keyboard focus", async ({ page }) => {
    await page.goto(architecture);
    const show = button(page, "Show");
    await expect(show).toBeVisible();
    const rows = await page.locator(".net-controls button").evaluateAll((buttons) =>
      new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size);
    expect(rows).toBe(touch ? 2 : 1);
    await show.press("ArrowDown");
    const menu = page.getByRole("menu", { name: "Show" });
    await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(4);
    await expect(menu.getByRole("separator")).toHaveCount(1);
    await expect(option(page, "Concrete values")).toBeFocused();
    await expect(option(page, "Key")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowDown");
    const formulas = option(page, "Formulas");
    await expect(formulas).toBeFocused();
    await expect(formulas).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Space");
    await expect(formulas).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowUp");
    await expect(option(page, "Concrete values")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByRole("menuitem", { name: "Shut all" })).toBeFocused();
    if (touch) {
      const smallest = await page.locator(".net-controls button").evaluateAll((buttons) =>
        Math.min(...buttons.map((b) => {
          const { width, height } = b.getBoundingClientRect();
          return Math.min(width, height);
        })));
      expect(smallest).toBeGreaterThanOrEqual(44);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(show).toBeFocused();
    await expect(show).toHaveAttribute("aria-expanded", "false");
  });

  test("inspect a block, a link, and the checks on a fitted picture", async ({ page }) => {
    await page.goto(architecture);
    const svg = drawing(page);
    await expect(svg).toBeVisible();
    const smallest = await svg.locator(".net-target").evaluateAll((areas) => Math.min(...areas.map((area) => {
      const { width, height } = area.getBoundingClientRect();
      return Math.min(width, height);
    })));
    expect(smallest).toBeGreaterThanOrEqual(43.99);
    await press(block(page, "x").locator(".net-target").first());
    await expect(sheet(page)).toContainText("Image x");
    await expect(sheet(page)).toContainText("Shapes out");
    await expect(sheet(page)).toContainText("to Linear: B × 784");
    await expect(sheet(page)).toContainText("to Reconstruction: B × 784");
    if (!touch) {
      expect((await sheet(page).boundingBox())!.x).toBeGreaterThanOrEqual((await svg.boundingBox())!.width - 1);
    }
    await close(page);
    const link = svg.locator('[data-link="x-to-enc-linear"]');
    await expect(link.locator("path[vector-effect='non-scaling-stroke'][stroke='transparent']")).toHaveAttribute("stroke-width", "44");
    await press(link.locator(".net-target").first());
    await expect(sheet(page)).toContainText("B × 784");
    await expect(sheet(page)).toContainText("Training");
    await close(page);
    await press(status(page));
    await expect(sheet(page)).toContainText("No issues");
    await close(page);
    expect(await page.locator(".net-view").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test("export the current drawing, Mermaid, the full document, and the outline", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => localStorage.setItem("groophPicture", "blueprint"));
    await page.goto(architecture);
    await expect(drawing(page)).toHaveAttribute("data-look", "blueprint");
    await press(encoder(page));
    await press(button(page, "Training"));
    await press(button(page, "Show"));
    await press(option(page, "Concrete values"));
    await press(option(page, "Key"));
    await press(button(page, "Show"));
    await press(button(page, "Export"));
    const save = async (label: string, suffix: string) => {
      const [file] = await Promise.all([page.waitForEvent("download"), press(button(page, label))]);
      expect(file.suggestedFilename()).toBe("vae." + suffix);
      return file;
    };
    const svg = await downloadText(await save("Picture (SVG)", "svg"));
    expect(svg).toContain(title);
    expect(svg).toContain('data-look="blueprint"');
    expect(svg).toContain('data-block="enc-linear"');
    expect(svg).toContain('opacity="0.2"');
    expect(svg).toContain("B × 20");
    expect(svg).not.toContain("data-key=");
    expect(svg).not.toContain("net-target");
    const [, width, height] = /<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(svg)!;
    const png = Buffer.from(await downloadBytes(await save("Picture (PNG)", "png")));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(Math.round(2 * Number(width)));
    expect(png.readUInt32BE(20)).toBe(Math.round(2 * Number(height)));
    expect(await downloadText(await save("Mermaid (.mmd)", "mmd"))).toMatch(/^flowchart /);
    const json = await downloadText(await save("Document (.grooph-net.json)", "grooph-net.json"));
    expect(JSON.parse(json)).toEqual(JSON.parse(source));
    const md = await downloadText(await save("Outline (.md)", "md"));
    expect(md).toContain("# " + title);
    expect(md).toContain("Encoder MLP");
  });

  test("use a named copy, reload, duplicate it, and confirm deletion", async ({ page }) => {
    await page.goto(architecture);
    await press(page.getByRole("link", { name: "Use", exact: true }));
    await expect(page.getByLabel("Net name")).toHaveValue(title);
    await page.getByLabel("Net name").fill("My encoder");
    await press(button(page, "Create net"));
    await expect(page).toHaveURL(/#\/n\/[^/]+$/);
    const url = page.url();
    await expect(page.locator(".title-name")).toHaveText("My encoder");
    await expect(button(page, "Share")).toBeVisible();
    await press(button(page, "Export"));
    const [file] = await Promise.all([page.waitForEvent("download"), press(button(page, "Document (.grooph-net.json)"))]);
    expect(file.suggestedFilename()).toBe("my-encoder.grooph-net.json");
    expect(JSON.parse(await downloadText(file))).toMatchObject({ id: "my-encoder", version: 1 });
    await close(page);
    await back(page);
    await expect(nets(page)).toContainText("My encoder");
    await page.reload();
    await expect(nets(page)).toContainText("blocks");
    await press(nets(page).getByRole("link", { name: /My encoder/ }));
    await expect(page).toHaveURL(url);
    await expect(drawing(page)).toHaveAccessibleName("My encoder");
    await back(page);
    await press(button(page, "Actions for My encoder"));
    await press(button(page, "Duplicate"));
    await expect(nets(page).locator("li")).toHaveCount(2);
    await press(button(page, "Actions for My encoder (copy)"));
    await press(button(page, "Delete"));
    await expect(nets(page).locator("li")).toHaveCount(2);
    await press(button(page, "Delete for good"));
    await expect(nets(page).locator("li")).toHaveCount(1);
  });

  test("open a file, paste the same JSON, and handle a missing local key", async ({ page }) => {
    await importDocument(page, "vae.grooph-net.json", source);
    await expect(page).toHaveURL(/#\/n\//);
    await expect(drawing(page)).toHaveAccessibleName(title);
    await back(page);
    await press(button(page, "Paste a document"));
    await page.getByLabel(/A graph's JSON/).fill(source);
    await press(button(page, "Open it"));
    await expect(drawing(page)).toHaveAccessibleName(title);
    await back(page);
    await expect(nets(page).locator("li")).toHaveCount(2);
    await page.goto("./#/n/no-such-key");
    await expect(page.locator(".notfound")).toContainText("This net is not on this device.");
  });

  test("a copied link opens read-only, and only Keep adds it to the library", async ({ page }) => {
    await page.goto(architecture);
    await press(button(page, "Export"));
    await press(button(page, "Copy link"));
    const link = await page.getByLabel("The link", { exact: true }).inputValue();
    expect(link).toContain("/grooph/#/open?d=");
    await page.goto(link);
    await expect(page.locator(".title-sub")).toContainText("Net · read-only");
    await expect(drawing(page)).toHaveAccessibleName(title);
    await back(page);
    await expect(button(page, "Paste a document")).toBeVisible();
    await expect(nets(page)).toHaveCount(0);
    await page.goto(link);
    await press(button(page, "Keep"));
    await expect(page).toHaveURL(/#\/n\//);
    await expect(button(page, "Share")).toBeVisible();
    await back(page);
    await expect(nets(page).locator("li")).toHaveCount(1);
    await expect(nets(page)).toContainText(title);
  });
}

test.describe("net on a phone", () => {
  checks(true);
  test("Fit keeps the Transformer and its rotated label inside both padded edges", async ({ page }) => {
    await page.goto(transformer);
    await button(page, "Zoom in").tap();
    await button(page, "Fit").tap();
    await fittedPicture(page, true);
    const label = drawing(page).locator("text").filter({ hasText: /^B×m_next$/ }).first();
    await expect(label).toBeVisible();
    const clear = await label.evaluate((text) => {
      const column = text.closest(".net-scroll")!;
      const room = column.getBoundingClientRect();
      const style = getComputedStyle(column);
      const box = text.getBoundingClientRect();
      return box.left >= room.left + parseFloat(style.paddingLeft) &&
        box.right <= room.left + column.clientWidth - parseFloat(style.paddingRight) &&
        column.scrollWidth <= column.clientWidth;
    });
    expect(clear).toBe(true);
  });
});
test.describe("net on a computer", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  checks(false);
  test("Fit starts at the entrance, Whole fits all of the Transformer, and either can zoom", async ({ page }) => {
    await page.goto(transformer);
    await expect(drawing(page)).toBeVisible();
    const bottom = () => page.locator(".net-scroll").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    await expect.poll(bottom).toBeLessThan(1);
    const fit = await fittedPicture(page, false);
    expect(await drawing(page).evaluate((el) => el.getBoundingClientRect().width / (el as SVGSVGElement).viewBox.baseVal.width)).toBeCloseTo(0.75, 3);
    await button(page, "Whole").click();
    const whole = await fittedPicture(page, false, true);
    expect(whole).toBeLessThan(fit);
    await button(page, "Zoom in").click();
    expect((await drawing(page).boundingBox())!.width).toBeCloseTo(whole * 1.25, 0);
    await button(page, "Fit").click();
    expect(await fittedPicture(page, false)).toBeCloseTo(fit, 0);
    expect(await bottom()).toBeLessThan(1);
    await button(page, "Zoom out").click();
    expect((await drawing(page).boundingBox())!.width).toBeCloseTo(fit * 0.8, 0);

    await page.goto("./#/templates/architecture/gpt-decoder");
    await expect(drawing(page)).toHaveAccessibleName("GPT-2 small");
    await button(page, "Fit").click();
    expect(await page.locator(".net-scroll").evaluate((el) => el.scrollTop)).toBe(0);
    expect(await bottom()).toBeGreaterThan(0);
  });

  test("the U-Net controls keep their natural widths at the right", async ({ page }) => {
    await page.goto("./#/templates/architecture/unet");
    await expect(button(page, "Whole")).toBeVisible();
    const row = await page.locator(".net-controls").boundingBox();
    const group = await page.getByRole("group", { name: "View", exact: true }).boundingBox();
    expect(group!.width).toBeLessThan(row!.width * 0.65);
    expect(row!.x + row!.width - group!.x - group!.width).toBeLessThan(12);
    await fittedPicture(page, false);
  });

  test("the Transformer follows the picture column through both layout thresholds", async ({ page }) => {
    await page.goto(transformer);
    const units = () => drawing(page).evaluate((svg) => (svg as SVGSVGElement).viewBox.baseVal.width);
    await expect.poll(units).toBeGreaterThan(400);
    await fittedPicture(page, false);
    // At 900 the outline is beside the picture, so the column itself is narrower than 640.
    for (const [width, wide] of [[900, false], [679, false], [680, true], [640, true], [639, false]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => (await units()) > 400).toBe(wide);
      if (wide) await fittedPicture(page, false);
    }
  });
});
