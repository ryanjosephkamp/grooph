import { expect, test, type Locator, type Page } from "@playwright/test";

import { downloadText, sheet, status } from "./support.js";

const errors = new WeakMap<Page, string[]>();
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
const field = (page: Page, label: string) => sheet(page).getByLabel(label, { exact: true });
const picture = (page: Page) => page.locator(".net-picture svg");
const block = (page: Page, id: string) => picture(page).locator(`[data-block="${id}"]`);
const target = (page: Page, id: string) => block(page, id).locator(".net-target").first();
const label = (page: Page, text: string) => picture(page).getByText(text, { exact: true }).and(picture(page).locator("text"));
const saved = (page: Page) => expect(page.locator(".title-sub")).toHaveText("Net · saved");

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
  const press = (item: Locator) => touch ? item.tap() : item.click();
  const tool = (page: Page, name: string) => press(button(page.getByRole("toolbar", { name: "Edit net" }), name));
  const use = async (page: Page) => {
    await page.goto("./#/templates/architecture/vae");
    await press(page.getByRole("link", { name: "Use", exact: true }));
    await page.getByLabel("Net name").fill("My autoencoder");
    await press(button(page, "Create net"));
    await expect(page).toHaveURL(/#\/n\//);
    await expect(picture(page)).toHaveAccessibleName("My autoencoder");
  };
  const add = async (page: Page, kind: string) => {
    await tool(page, "Add");
    await expect(sheet(page)).toHaveAccessibleName("Add block");
    await press(button(sheet(page), kind));
    await expect(field(page, "Name")).toBeFocused();
  };
  const row = async (page: Page) => {
    await page.goto("./#/build");
    await press(button(page, "New net"));
    await page.getByLabel("Net name", { exact: true }).fill("Three stages");
    await press(button(page, "Create net"));
    await expect(page).toHaveURL(/#\/n\//);
    await expect(picture(page).locator("[data-block]")).toHaveCount(2);
    await expect(picture(page).locator("[data-link]")).toHaveCount(0);
    await expect(page.locator(".net-paths")).toHaveCount(0);
    await press(target(page, "input"));
    await add(page, "Linear");
    await field(page, "Name").fill("Project");
    await expect(picture(page).locator('[data-link="input-to-linear"]')).toHaveCount(1);
    await tool(page, "Connect");
    await press(target(page, "output"));
    await expect(sheet(page)).toHaveAccessibleName("Link");
    await expect(status(page)).toHaveText("0 issues");
  };

  test("the inspector has a full column and the phone tools stay in one row", async ({ page }) => {
    await use(page);
    const outline = page.locator(".net-outline");
    await expect(outline).toBeVisible();
    if (touch) {
      const tools = page.getByRole("toolbar", { name: "Edit net" });
      await expect(tools.getByRole("button")).toHaveCount(7);
      const rows = await page.locator(".net-controls button").evaluateAll((buttons) =>
        new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size);
      expect(rows).toBe(2);
      const width = (await picture(page).boundingBox())!.width;
      await tool(page, "More");
      const menu = page.getByRole("menu", { name: "Show" });
      await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(4);
      await expect(menu.getByRole("menuitem", { name: "Zoom out" })).toBeDisabled();
      await press(menu.getByRole("menuitem", { name: "Zoom in" }));
      expect((await picture(page).boundingBox())!.width).toBeGreaterThan(width);
      await press(menu.getByRole("menuitem", { name: "Fit" }));
      await press(menu.getByRole("menuitem", { name: "Open all" }));
      await expect(block(page, "enc-linear")).toHaveCount(1);
      await tool(page, "More");
      await press(menu.getByRole("menuitem", { name: "Shut all" }));
    } else {
      await expect(button(page, "Show")).toBeVisible();
      await expect(button(page, "More")).toHaveCount(0);
    }
    const parent = button(page, "Encoder MLP (feed-forward)");
    await parent.press("Enter");
    await expect(sheet(page)).toHaveAccessibleName("Block");
    if (!touch) {
      await expect(outline).toBeHidden();
      const panel = (await sheet(page).boundingBox())!;
      const stage = (await page.locator(".net-stage").boundingBox())!;
      expect(panel.height).toBeCloseTo(stage.height, 0);
      expect(panel.x + panel.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    await sheet(page).getByRole("button", { name: /from Optimizer/ }).press("Enter");
    await expect(sheet(page)).toHaveAccessibleName("Link");
    await press(button(page, "Close panel"));
    await expect(outline).toBeVisible();
    await expect(parent).toBeFocused();
  });

  test("a name changes on the drawing, in history, in the document, and in a read-only link", async ({ page }) => {
    await use(page);
    await press(target(page, "x"));
    await expect(block(page, "x")).toHaveClass(/is-on/);
    const name = field(page, "Name");
    await name.fill("Camera");
    await expect(label(page, "Camera")).toBeVisible();
    await tool(page, "Undo");
    await expect(label(page, "Image x")).toBeVisible();
    await expect(name).toHaveValue("Image x");
    await tool(page, "Redo");
    await expect(label(page, "Camera")).toBeVisible();
    if (!touch) {
      await name.focus();
      await page.keyboard.press("Control+z");
      await expect(name).toHaveValue("Image x");
      await page.keyboard.press("Control+Shift+z");
      await expect(name).toHaveValue("Camera");
    }
    await press(button(page, "Export"));
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      press(button(page, "Document (.grooph-net.json)")),
    ]);
    expect(JSON.parse(await downloadText(file)).blocks).toContainEqual(expect.objectContaining({ id: "x", name: "Camera" }));
    await press(button(page, "Share"));
    await press(button(page, "Copy link"));
    await page.goto(await field(page, "The link").inputValue());
    await expect(page.locator(".title-sub")).toContainText("read-only");
    await expect(label(page, "Camera")).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Edit net" })).toHaveCount(0);
  });

  test("add inside a shut box, choose a parameter, connect, and label the new link", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await use(page);
    await press(target(page, "encoder"));
    await expect(block(page, "enc-linear")).toHaveCount(0);
    await press(button(sheet(page), "Open"));
    await expect(block(page, "enc-linear")).toHaveCount(1);
    await press(button(sheet(page), "Shut"));
    await add(page, "Norm");
    await expect(block(page, "norm")).toHaveClass(/is-on/);
    await expect(field(page, "Inside")).toHaveValue("encoder");
    await press(button(sheet(page), "Add parameter"));
    await expect(field(page, "Parameter name")).toHaveValue("type");
    await field(page, "Value").selectOption("rms");
    await expect(label(page, "type = rms")).toBeVisible();
    await tool(page, "Connect");
    await expect(page.locator(".net-banner")).toContainText("Tap the block");
    await press(target(page, "enc-act"));
    await expect(picture(page).locator('[data-edge="norm-to-enc-act"]')).toHaveClass(/is-on/);
    await field(page, "Shape").fill("B × 37");
    await expect(picture(page).locator("text").filter({ hasText: /B\s*×\s*37/ })).toBeVisible();
    await press(button(sheet(page), "From Norm"));
    await expect(field(page, "Value")).toHaveValue("rms");
    await press(sheet(page).getByRole("button", { name: /norm-to-enc-act/ }));
    await expect(field(page, "Shape")).toHaveValue("B × 37");
  });

  test("cancel Connect, refuse a link to an inside block, and confirm the size of a deletion", async ({ page }) => {
    await use(page);
    await press(page.locator(".net-outline button").filter({ hasText: /^Encoder MLP/ }).first());
    await press(button(sheet(page), "Open"));
    await tool(page, "Connect");
    if (touch) await press(button(page, "Cancel"));
    else await page.keyboard.press("Escape");
    await expect(page.locator(".net-banner")).toHaveCount(0);
    await tool(page, "Connect");
    await press(target(page, "enc-linear"));
    await expect(page.getByRole("alert")).toContainText("one inside the other");
    await press(button(page, "Cancel"));
    await tool(page, "Delete");
    await expect(sheet(page)).toContainText("4 blocks inside it, and 9 links");
    await press(button(sheet(page), "Cancel"));
    await expect(block(page, "enc-linear")).toHaveCount(1);
    await tool(page, "Delete");
    await press(button(sheet(page), "Delete block"));
    await expect(block(page, "encoder")).toHaveCount(0);
    await expect(page.locator(".net-outline")).not.toContainText("x-to-enc-linear");
    await tool(page, "Undo");
    await expect(block(page, "enc-linear")).toHaveCount(1);
  });

  test("double-tap a box, follow a link, and remove a path only after confirmation", async ({ page }) => {
    await use(page);
    await press(page.locator(".net-outline button").filter({ hasText: /^Encoder MLP/ }).first());
    const encoder = target(page, "encoder");
    await encoder.scrollIntoViewIfNeeded();
    if (touch) {
      const box = (await encoder.boundingBox())!;
      const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await tap();
      await tap();
    } else await encoder.dblclick();
    await expect(block(page, "enc-linear")).toHaveCount(1);
    await press(button(page, "Close panel"));
    await press(page.locator(".net-outline button").filter({ hasText: "x-to-enc-linear" }));
    await expect(field(page, "Shape")).toHaveValue("B × 784");
    await tool(page, "Delete");
    await expect(picture(page).locator('[data-link="x-to-enc-linear"]')).toHaveCount(0);
    await tool(page, "Undo");
    await expect(picture(page).locator('[data-link="x-to-enc-linear"]')).toHaveCount(1);
    await press(button(page, "Edit net My autoencoder"));
    const training = sheet(page).getByRole("group", { name: "Path 1", exact: true });
    const id = training.getByLabel("Path id");
    await id.fill("x");
    await expect(training.getByRole("alert")).toContainText("This id is in use.");
    await id.pressSequentially("-route");
    await expect(id).toHaveValue("x-route");
    await expect(training.getByRole("alert")).toHaveCount(0);
    await press(button(training, "Remove path"));
    await expect(training.getByRole("alert")).toContainText("every block and link");
    await press(button(training, "Remove everywhere"));
    await press(button(page, "Export"));
    const [file] = await Promise.all([page.waitForEvent("download"), press(button(page, "Document (.grooph-net.json)"))]);
    const doc = JSON.parse(await downloadText(file));
    expect(doc.paths).toEqual([{ id: "generate", name: "Generation" }]);
    for (const item of [...doc.blocks, ...doc.links]) {
      expect(item.paths ?? []).not.toContain("train");
      expect(item.paths ?? []).not.toContain("x-route");
    }
  });

  test("start in the library, make a row of three blocks, and reload the saved net", async ({ page }) => {
    await row(page);
    await field(page, "Shape").fill("24");
    await saved(page);
    await page.reload();
    await expect(picture(page)).toHaveAccessibleName("Three stages");
    await expect(picture(page).locator("[data-block]")).toHaveCount(3);
    await expect(picture(page).locator("[data-link]")).toHaveCount(2);
    await expect(label(page, "Project")).toBeVisible();
    await press(picture(page).locator('[data-link="linear-to-output"] .net-target').first());
    await expect(field(page, "Shape")).toHaveValue("24");
    await expect(button(sheet(page), "To Output")).toBeVisible();
    expect(await page.locator(".net-view").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test("a join needs a second input, and its issue selects the block", async ({ page }) => {
    await row(page);
    await press(target(page, "linear"));
    await press(field(page, "Kind"));
    await press(button(sheet(page), "Add"));
    await expect(status(page)).toHaveText("1 issue");
    await press(status(page));
    await press(sheet(page).getByRole("button", { name: /W_JOIN_ONE_INPUT/ }));
    await expect(block(page, "linear")).toHaveClass(/is-on/);
    await expect(sheet(page)).toContainText("needs at least two inputs");
    await press(button(page, "Edit net Three stages"));
    await add(page, "Input");
    await tool(page, "Connect");
    await press(target(page, "linear"));
    await expect(status(page)).toHaveText("0 issues");
    await expect(picture(page).locator('[data-link="input-2-to-linear"]')).toHaveCount(1);
  });
}

test.describe("edit a net on a phone", () => checks(true));
test.describe("edit a net on a computer", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  checks(false);
});
