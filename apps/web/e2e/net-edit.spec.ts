import { expect, test, type Locator, type Page } from "@playwright/test";

import { downloadText, sheet } from "./support.js";

const status = (page: Page) => page.locator(".net-bar .status");
const errors = new WeakMap<Page, string[]>();
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
const field = (page: Page, label: string) => sheet(page).getByLabel(label, { exact: true });
const picture = (page: Page) => page.locator(".net-picture svg");
const block = (page: Page, id: string) => picture(page).locator(`[data-block="${id}"]`);
const target = (page: Page, id: string) => block(page, id).locator(".net-target").first();
const label = (page: Page, text: string) => picture(page).getByText(text, { exact: true }).and(picture(page).locator("text"));
const saved = (page: Page) => expect(page.locator(".title-sub")).toHaveText("Net · saved");

async function exported(page: Page) {
  await button(page, "Export").click();
  const [file] = await Promise.all([page.waitForEvent("download"), button(page, "Document (.grooph-net.json)").click()]);
  return JSON.parse(await downloadText(file)) as import("@grooph/core/net").Net;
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
  const press = (item: Locator) => touch ? item.tap() : item.click();
  const tool = (page: Page, name: string) => press(button(page.getByRole("group", { name: "Edit net", exact: true }), name));
  const use = async (page: Page) => {
    await page.goto("./#/templates/architecture/vae");
    await press(page.getByRole("link", { name: "Use", exact: true }));
    await page.getByLabel("Net name").fill("My autoencoder");
    await press(button(page, "Create net"));
    await expect(page).toHaveURL(/#\/n\//);
    await expect(picture(page)).toHaveAccessibleName("My autoencoder");
  };
  const add = async (page: Page, kind: string, inside = false) => {
    await tool(page, "Add");
    await expect(sheet(page)).toHaveAccessibleName("Add block");
    if (inside) {
      await expect(page.locator(".sheet-sub")).toHaveText("After Encoder MLP");
      await press(sheet(page).getByRole("radio", { name: "Inside it" }));
      await expect(page.locator(".sheet-sub")).toHaveText("Inside Encoder MLP");
    }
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
    await expect(picture(page).locator("[data-link]")).toHaveCount(1);
    await expect(status(page)).toHaveAccessibleName("Validation: 0 issues");
    await expect(status(page).locator("svg")).toBeVisible();
    await expect(page.locator(".net-paths")).toHaveCount(0);
    await press(target(page, "input"));
    await add(page, "Linear");
    await field(page, "Name").fill("Project");
    await expect(picture(page).locator('[data-link="input-to-linear"]')).toHaveCount(1);
    await expect(picture(page).locator("[data-link]")).toHaveCount(2);
    await press(sheet(page).getByRole("button", { name: /to Output:/ }));
    await expect(sheet(page)).toHaveAccessibleName("Link");
    await expect(status(page)).toHaveText("0 issues");
  };

  test("the inspector has a full column and the phone tools stay in one row", async ({ page }) => {
    await use(page);
    const outline = page.locator(".net-outline");
    await expect(outline).toBeVisible();
    await button(page, "Share").press("Tab");
    await expect(button(page, "Add")).toBeFocused();
    await expect(button(page, "Image x (input)")).toHaveAccessibleDescription(/Training/);
    await expect(status(page)).toHaveAccessibleName("Validation: 0 issues");
    await expect(page.locator(".net-stage [role=status]")).toBeEmpty();
    await expect(page.locator(".net-bar")).toMatchAriaSnapshot(`
      - group "Edit net":
        - button "Add"
        - button "Connect" [disabled]
        - button "Undo" [disabled]
        - button "Redo" [disabled]
        - button "Delete" [disabled]
        - 'button "Validation: 0 issues"'
    `);
    await expect(page.locator(".net-title button svg")).toBeVisible();
    await expect(page.locator(".net-title button [role=status]")).toHaveCount(0);
    if (touch) {
      const tools = page.getByRole("group", { name: "Edit net", exact: true });
      await expect(tools.getByRole("button")).toHaveCount(7);
      const rows = await page.locator(".net-controls button").evaluateAll((buttons) =>
        new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size);
      expect(rows).toBe(2);
      const width = (await picture(page).boundingBox())!.width;
      await tool(page, "More");
      const menu = page.getByRole("menu", { name: "More" });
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
      const rows = await page.locator(".net-controls button").evaluateAll((buttons) =>
        new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size);
      expect(rows).toBe(1);
      await expect(page.locator(".net-stage .net-controls")).toHaveCount(0);
      await expect(button(page, "Show")).toBeVisible();
      await expect(button(page, "More")).toHaveCount(0);
    }
    const parent = button(page, "Encoder MLP (feed-forward)");
    await parent.press("Enter");
    await expect(sheet(page)).toHaveAccessibleName("Block");
    await expect(sheet(page).getByRole("group", { name: "Encoder MLP", exact: true })).toBeVisible();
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
    await expect(page.getByRole("group", { name: "Edit net", exact: true })).toHaveCount(0);
  });

  test("add inside a shut box, choose a parameter, connect, and label the new link", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await use(page);
    await press(target(page, "encoder"));
    await expect(block(page, "enc-linear")).toHaveCount(0);
    await press(button(sheet(page), "Open"));
    await expect(block(page, "enc-linear")).toHaveCount(1);
    await press(button(sheet(page), "Shut"));
    await add(page, "Norm", true);
    await expect(block(page, "norm")).toHaveClass(/is-on/);
    await expect(field(page, "Inside")).toHaveValue("encoder");
    await press(button(sheet(page), "Add parameter"));
    await expect(field(page, "Parameter name")).toHaveValue("type");
    await field(page, "Value").selectOption("rms");
    await expect(label(page, "type = rms")).toBeVisible();
    await tool(page, "Connect");
    await expect(page.locator(".net-banner")).toContainText("Choose the block");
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
    expect(doc.blocks.find((b: { id: string }) => b.id === "x").paths).toEqual([]);
    expect(doc.links.find((l: { id: string }) => l.id === "x-to-enc-linear").paths).toEqual([]);
    for (const item of [...doc.blocks, ...doc.links]) {
      expect(item.paths ?? []).not.toContain("train");
      expect(item.paths ?? []).not.toContain("x-route");
    }
    await press(button(page, "Edit net My autoencoder"));
    await press(button(sheet(page), "Remove path"));
    await press(button(sheet(page), "Remove everywhere"));
    await expect(button(sheet(page), "Add path")).toBeFocused();
    const cleared = await exported(page);
    for (const item of [cleared, ...cleared.blocks, ...cleared.links]) expect(item).not.toHaveProperty("paths");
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
    await press(picture(page).locator('[data-link="input-to-output"] .net-target').first());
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

async function vae(page: Page) {
  await page.goto("./#/templates/architecture/vae/use");
  await button(page, "Create net").click();
  await expect(page.locator(".net-bar")).toBeVisible();
}

for (const width of [360, 375, 390]) {
  test(`phone controls and fields fit ${width} by 740`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await vae(page);
    const check = async () => {
      const sizes = await page.locator(".net-bar button, .net-jump, .sheet :is(.btn, .icon-btn, .input, .toggle, .chip, .seg)").evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.width, r.height, r.left, r.right]));
      for (const [w, h, left, right] of sizes) {
        expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(width);
      }
      expect(await page.locator(".net-view").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    };
    await expect(page.locator(".net-jump")).toBeVisible();
    await check();
    await target(page, "x").tap();
    await expect(page.locator(".net-paths")).toBeHidden();
    await expect(field(page, "Shut by default")).toHaveCount(0);
    for (const name of ["Undo", "Redo", "Connect", "Delete"]) await expect(button(page, name).locator("svg")).toBeVisible();
    const remove = (await button(page, "Delete").boundingBox())!;
    const connect = (await button(page, "Connect").boundingBox())!;
    expect(remove.x - connect.x - connect.width).toBeGreaterThanOrEqual(8);
    await button(sheet(page), "Add parameter").tap();
    await check();
    await button(page, "Add").tap();
    await expect(page.locator(".sheet-sub")).toHaveText("After Image x");
    await expect(field(page, "Filter kinds")).not.toBeFocused();
    await expect(page.locator(".net-paths")).toBeHidden();
  });
}

test("the keyboard leaves the whole field visible and More stays attached to its button", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await vae(page);
  await target(page, "x").tap();
  const resize = (height: number, scale: number) => page.evaluate(({ height, scale }) => {
    const viewport = window.visualViewport!;
    for (const [key, value] of Object.entries({ height, scale, offsetTop: 23 })) {
      Object.defineProperty(viewport, key, { configurable: true, value });
    }
    viewport.dispatchEvent(new Event("resize"));
  }, { height, scale });
  await resize(384, 1);
  await expect(page.locator(".net-editor")).toHaveAttribute("data-short", "");
  expect((await sheet(page).boundingBox())!.height).toBeGreaterThan(260);
  await field(page, "Repeat").fill("bad");
  await expect(sheet(page).getByRole("alert")).toBeInViewport({ ratio: 1 });
  await expect(sheet(page).locator("label").filter({ hasText: /^Repeat$/ })).toBeInViewport({ ratio: 1 });
  await button(page, "More").tap();
  const popup = (await page.getByRole("menu", { name: "More" }).boundingBox())!;
  const more = (await button(page, "More").boundingBox())!;
  expect(Math.abs(popup.y - more.y - more.height)).toBeLessThan(16);
  expect(popup.y + popup.height).toBeLessThanOrEqual(407);
  await page.keyboard.press("Escape");
  await resize(400, 1.5);
  await expect(page.locator(".net-editor")).not.toHaveAttribute("data-short");
  expect(await page.locator(".net-editor").evaluate((el) => ["--net-height", "--net-top"].map((k) =>
    (el as HTMLElement).style.getPropertyValue(k)))).toEqual(["", ""]);
});

test("blank canvas, folds, and folded links keep the right selection", async ({ page }) => {
  await vae(page);
  const blank = () => page.locator(".net-scroll").tap({ position: { x: 2, y: 2 } });
  await target(page, "x").tap();
  await blank();
  await expect(sheet(page)).toHaveCount(0);
  await expect(button(page, "Connect")).toBeDisabled();
  await page.locator('[data-link="mu-to-reparameterize"] .net-target').first().tap();
  await expect(sheet(page)).toHaveAccessibleName("Link");
  await expect(page.locator(".sheet-sub")).toHaveText("mu-to-reparameterize");
  await expect(picture(page).locator('[data-edge="mu-to-reparameterize"]')).toHaveClass(/is-on/);
  await target(page, "x").tap();
  await button(page, "Connect").tap();
  await blank();
  await expect(button(page, "Connect")).toHaveAttribute("aria-pressed", "true");
  await button(page, "More").tap();
  await page.getByRole("menuitem", { name: "Open all" }).tap();
  await expect(block(page, "x")).toHaveClass(/is-on/);
  await button(page, "Shut Encoder MLP").tap();
  await button(page, "Open Encoder MLP").tap();
  await expect(page.locator(".net-stage [role=status]")).toContainText("Escape cancels");
  await button(page, "Tanh (activation)").first().tap();
  await expect(sheet(page)).toHaveAccessibleName("Link");
  await expect(button(sheet(page), "From Image x")).toBeVisible();
});

test.describe("keyboard and inspector", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("build and connect from the keyboard, filter kinds, and restore focus", async ({ page }) => {
    await page.goto("./#/build");
    const create = button(page, "New net");
    await create.press("Enter");
    await expect(page.getByLabel("Net name")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(create).toBeFocused();
    await create.press("Space");
    await button(page, "Cancel").press("Enter");
    await expect(create).toBeFocused();
    await create.press("Enter");
    await page.getByLabel("Net name").pressSequentially("Keyboard");
    await page.keyboard.press("Enter");
    await button(page, "Input (input)").press("Enter");
    await button(page, "Add").press("Enter");
    const filter = field(page, "Filter kinds");
    await expect(filter).toBeFocused();
    await filter.pressSequentially("weight matrix");
    await expect(sheet(page).locator(".net-kind")).toHaveCount(1);
    await expect(button(sheet(page), "Linear")).not.toHaveAttribute("aria-pressed");
    await filter.fill("");
    await page.keyboard.press("Tab");
    await expect(button(sheet(page), "Embedding")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(button(sheet(page), "Positional encoding")).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("Tab");
    await expect(field(page, "Custom kind")).toBeFocused();
    await filter.fill("linear");
    await filter.press("Tab");
    await button(sheet(page), "Linear").press("Enter");
    await field(page, "Name").pressSequentially("Encoder layer");
    await expect(field(page, "Name")).toHaveValue("Encoder layer");
    await button(page, "Connect").press("Space");
    await page.keyboard.press("Escape");
    await expect(button(page, "Close panel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".net-scroll")).toBeFocused();
    await button(page, "Connect").press("Enter");
    await button(page, "Output (output)").press("Space");
    await expect(sheet(page)).toHaveAccessibleName("Link");
    await expect(button(sheet(page), "From Encoder layer")).toBeVisible();
    await button(page, "Undo").press("Enter");
    await expect(picture(page).locator("[data-link]")).toHaveCount(2);
  });

  test("native field undo preserves earlier edits and panels ignore history shortcuts", async ({ page }) => {
    await vae(page);
    await target(page, "x").click();
    const name = field(page, "Name");
    await name.fill("");
    await name.pressSequentially("Encoder layer");
    await expect(name).toHaveValue("Encoder layer");
    await button(page, "Edit net Variational autoencoder").click();
    const id = field(page, "Path id").first();
    await id.selectText();
    await id.pressSequentially("x");
    await expect(id).toHaveAttribute("aria-invalid", "true");
    await id.press("ControlOrMeta+z");
    await expect(id).toHaveValue("train");
    await expect(label(page, "Encoder layer")).toBeVisible();
    for (const action of ["Export", "Share", "Validation"]) {
      await (action === "Validation" ? status(page) : button(page, action)).click();
      await page.keyboard.press("Control+z");
      await page.keyboard.press("Control+y");
      await expect(sheet(page)).toHaveAccessibleName(action);
      await expect(label(page, "Encoder layer")).toBeVisible();
    }
    await button(page, "Close panel").click();
    await page.keyboard.press("Control+z");
    await expect(label(page, "Image x")).toBeVisible();
    await page.evaluate(() => Object.defineProperty(navigator, "platform", { value: "Linux", configurable: true }));
    await page.keyboard.press("Control+y");
    await expect(label(page, "Encoder layer")).toBeVisible();
    await page.evaluate(() => Object.defineProperty(navigator, "platform", { value: "MacIntel" }));
    await page.keyboard.press("Meta+z");
    await page.keyboard.press("Control+y");
    await expect(label(page, "Image x")).toBeVisible();
    await page.keyboard.press("Meta+Shift+z");
    await expect(label(page, "Encoder layer")).toBeVisible();
  });

  test("parameter keys keep their rows through edits, additions, and removals", async ({ page }) => {
    await vae(page);
    await button(page, "Mean μ (linear)").click();
    const keys = field(page, "Parameter name");
    const values = field(page, "Value");
    await keys.nth(1).fill("0");
    await values.nth(1).fill("");
    await values.nth(1).pressSequentially("1.");
    await expect(values.nth(1)).toHaveValue("1.");
    await values.nth(1).pressSequentially("05");
    expect(await values.nth(1).evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(4);
    await button(sheet(page), "Add parameter").click();
    await expect(keys.first()).toHaveValue("in");
    await expect(keys.nth(1)).toHaveValue("0");
    await keys.nth(2).fill("2d");
    await values.nth(2).fill("true");
    await button(sheet(page), "Add parameter").click();
    await values.last().fill("batch size");
    await button(sheet(page), "Remove parameter in").click();
    await expect(button(sheet(page), "Add parameter")).toBeFocused();
    await expect(keys.first()).toHaveValue("0");
    await expect(sheet(page).getByRole("group", { name: "Parameter 0" })).toBeVisible();
    const doc = await exported(page);
    expect(doc.blocks.find((b) => b.id === "mu")!.params).toEqual({ "0": 1.05, "2d": true, param: "batch size" });
  });

  test("repeat retains parallel through a draft, custom kinds, and a symbol rename", async ({ page }) => {
    await vae(page);
    await target(page, "x").click();
    await field(page, "Kind").click();
    await field(page, "Custom kind").pressSequentially("Stack");
    await button(sheet(page), "Use custom kind").click();
    await field(page, "Kind").click();
    await expect(field(page, "Custom kind")).toBeFocused();
    await button(sheet(page), "Use custom kind").press("Enter");
    const repeat = field(page, "Repeat");
    await repeat.pressSequentially("8");
    const parallel = sheet(page).getByRole("radio", { name: "Parallel" });
    await parallel.click();
    await repeat.selectText();
    await repeat.press("Backspace");
    await expect(parallel).toBeChecked();
    await repeat.pressSequentially("02.");
    await expect(repeat).toHaveValue("02.");
    await expect(parallel).toBeChecked();
    await repeat.selectText();
    await repeat.pressSequentially("B");
    await button(page, "Edit net Variational autoencoder").click();
    await field(page, "Symbol name").first().fill("Batch");
    await field(page, "Description").fill("Two stages");
    await field(page, "Flow").selectOption("up");
    await field(page, "Name").fill("Test network");
    await field(page, "Authors").fill("Author");
    await field(page, "Year").fill("-1");
    await field(page, "Link").fill("arxiv.org");
    await expect(sheet(page).getByText(/Use an http:/)).toBeVisible();
    await field(page, "Link").fill("https://arxiv.org/");
    await expect(sheet(page).getByText(/Use an http:/)).toHaveCount(0);
    await field(page, "Figure").fill("Fig. 1");
    const doc = await exported(page);
    expect(doc.blocks[0]).toMatchObject({ kind: { custom: "Stack" }, repeat: "Batch", parallel: true });
    expect(doc).toMatchObject({ name: "Test network", description: "Two stages", flow: "up" });
    expect(doc.sources![0]).toMatchObject({ authors: "Author", year: -1, figure: "Fig. 1", url: "https://arxiv.org/" });
    await button(page, "Edit net Test network").click();
    for (const item of ["source", "symbol"]) {
      await button(sheet(page), "Remove " + item).last().click();
      await expect(button(sheet(page), "Add " + item)).toBeFocused();
    }
    await target(page, "x").click();
    await repeat.fill("");
    await repeat.blur();
    await expect(parallel).toHaveCount(0);
    expect((await exported(page)).blocks[0]).not.toHaveProperty("parallel");
  });
});

test("add a box and a chain inside it, then nest, unnest, and refuse an invalid move", async ({ page }) => {
  await vae(page);
  const add = async (where: string, kind: string) => {
    await button(page, "Add").tap();
    await expect(page.locator(".sheet-sub")).toHaveText(where);
    await button(sheet(page), kind).tap();
  };
  await add("At the top level", "Block");
  await field(page, "Name").pressSequentially("Stages");
  await add("Inside Stages", "Norm");
  await add("After Norm", "Activation");
  await expect(field(page, "Inside")).toHaveValue("block");
  await field(page, "Inside").selectOption("");
  await expect(field(page, "Inside")).toHaveValue("");
  await field(page, "Inside").selectOption("norm");
  await expect(page.getByRole("alert")).toContainText("one inside the other");
  await expect(field(page, "Inside")).toHaveValue("");
  await field(page, "Inside").selectOption("block");
  await button(page, "Close panel").tap();
  await button(page, "Stages (block)").tap();
  await expect(field(page, "Inside").locator('[value="norm"]')).toHaveCount(0);
  await sheet(page).locator(".toggle").filter({ hasText: "Shut by default" }).tap();
  await field(page, "Flow").selectOption("right");
  await field(page, "Formula").pressSequentially("x + y");
  await field(page, "Note").pressSequentially("First stage");
  await field(page, "Shared weights").pressSequentially("Encoder layer");
  await sheet(page).locator(".toggle").filter({ hasText: "Frozen" }).tap();
  await sheet(page).getByRole("group", { name: "Membership" }).getByText("Training").tap();
  await sheet(page).locator("summary").tap();
  await field(page, "Rank").fill("-1");
  await field(page, "Lane").fill("2");
  const doc = await exported(page);
  expect(doc.blocks.find((b) => b.id === "block")).toMatchObject({
    name: "Stages", collapsed: true, flow: "right", formula: "x + y", note: "First stage",
    weights: "Encoder layer", frozen: true, paths: ["train"], place: { rank: -1, lane: 2 },
  });
  expect(doc.blocks.filter((b) => b.parent === "block").map((b) => b.id)).toEqual(["norm", "activation"]);
  expect(doc.links).toContainEqual(expect.objectContaining({ from: "norm", to: "activation" }));
});

test("edit a link's marks, paths, text, and endpoints from the inspector", async ({ page }) => {
  await vae(page);
  await page.locator(".net-outline button").filter({ hasText: "x-to-enc-linear" }).tap();
  await field(page, "Label").pressSequentially("New link");
  await field(page, "Note").pressSequentially("Link note");
  await field(page, "Role").selectOption("gradient");
  for (const label of ["Back", "Broadcast", "Stop gradient"]) {
    await sheet(page).locator(".toggle").filter({ hasText: label }).tap();
  }
  await sheet(page).getByRole("group", { name: "Membership" }).getByText("Training").tap();
  await expect(sheet(page)).toContainText("On no path.");
  await button(sheet(page), "All paths").tap();
  const link = (await exported(page)).links.find((l) => l.id === "x-to-enc-linear")!;
  expect(link).toMatchObject({ label: "New link", note: "Link note", role: "gradient", back: true, broadcast: true, stopGradient: true });
  expect(link).not.toHaveProperty("paths");
});

for (const selectLink of [false, true]) {
  test("undo reveals a moved ancestor of a selected " + (selectLink ? "link" : "block"), async ({ page }) => {
    await page.goto("./#/build");
    const doc = {
      groophNet: 0, version: 1, id: "layers", name: "Layers",
      blocks: [{ id: "outer", kind: "block", collapsed: true, name: "Outer" },
        { id: "inner", kind: "block", parent: "outer", name: "Inner" },
        { id: "x", kind: "input", parent: "inner" }, { id: "y", kind: "output" }],
      links: [{ id: "xy", from: "x", to: "y" }],
    };
    await page.locator('input[type="file"]').setInputFiles({
      name: "layers.grooph-net.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)),
    });
    await button(page, "Inner (block)").tap();
    await field(page, "Inside").selectOption("");
    await button(page, "Close panel").tap();
    await button(page, "More").tap();
    await page.getByRole("menuitem", { name: "Shut all" }).tap();
    await button(page, "Open Inner").tap();
    if (selectLink) await page.locator(".net-outline button").filter({ hasText: "· xy" }).tap();
    else await button(page, "Input (input)").tap();
    await button(page, "Undo").tap();
    await expect(block(page, "x")).toHaveCount(1);
    await expect(picture(page).locator(selectLink ? '[data-edge="xy"]' : '[data-block="x"]')).toHaveClass(/is-on/);
  });
}

test("Connect warns when the ends have no path in common", async ({ page }) => {
  await vae(page);
  await button(page, "Noise ε (sample)").tap();
  await button(page, "Connect").tap();
  await button(page, "Prior sample z (sample)").tap();
  await expect(sheet(page)).toHaveAccessibleName("Link");
  await expect(sheet(page)).toContainText("Its ends share no path.");
  await expect(sheet(page)).toContainText("On no path.");
  await expect(status(page)).toHaveAccessibleName("Validation: 1 issue");
  await expect(status(page).locator("svg")).toBeVisible();
  await status(page).tap();
  await expect(sheet(page)).toContainText("W_PATH_MISMATCH");
});
