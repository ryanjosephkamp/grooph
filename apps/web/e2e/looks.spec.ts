import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseGraphText, picture, type Net } from "@grooph/core";
import { LOOKS, look } from "@grooph/core/looks";
import { expect, test, type Page } from "@playwright/test";

import { downloadBytes, downloadText, fixturePath, importDocument, linkFor, repoRoot, reviewLoop, sheet } from "./support.js";

/**
 * The looks in Keep a copy (docs/exports.md, "Looks"). Standard is the picture as it has always been, and what there
 * is until somebody chooses; the others are core's own drawings, shown before they are kept, and remembered.
 */
const keepIn = (page: Page) => sheet(page).getByRole("group", { name: "Keep a copy" });
const openKeep = async (page: Page): Promise<void> => {
  await importDocument(page, "review-loop.grooph.json", readFileSync(fixturePath, "utf8"));
  await page.getByRole("button", { name: "Export", exact: true }).tap();
  await expect(keepIn(page)).toBeVisible();
};
const kept = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem("groophLook"));

test("until a look is chosen the picture is Standard, as it always was, and nothing of the looks is fetched", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await openKeep(page);
  const keep = keepIn(page);
  await expect(keep.getByRole("radiogroup", { name: "Look" }).getByRole("radio")).toHaveText(["Standard", "Glass", "Ribbon", "Arc"]);
  await expect(keep.getByRole("radio", { name: "Standard" })).toBeChecked();
  await expect(keep.getByRole("button", { name: "Picture theme" })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), keep.getByRole("button", { name: "Picture (SVG)" }).tap()]);
  expect(file.suggestedFilename()).toBe("review-loop.light.svg");
  expect(await downloadText(file)).toBe(readFileSync(join(repoRoot, "fixtures/pictures/review-loop.light.svg"), "utf8"));
  expect(asked.filter((url) => /LookPicture/.test(url))).toEqual([]);
  expect(await kept(page)).toBeNull();
});

test("a look is shown, then kept as core draws it: both sizes, light and dark; Standard comes back as it was", async ({ page }) => {
  await openKeep(page);
  const keep = keepIn(page);
  const doc = reviewLoop();
  for (const name of LOOKS) {
    const title = name[0]!.toUpperCase() + name.slice(1);
    await keep.getByRole("radio", { name: title }).tap();
    for (const layout of ["phone", "wide"] as const) {
      await keep.getByRole("radio", { name: layout === "wide" ? "Wide page" : "Phone" }).tap();
      for (const theme of ["dark", "light"] as const) {
        await keep.getByRole("radio", { name: theme === "dark" ? "Dark" : "Light" }).tap();
        const shown = keep.getByRole("img", { name: `${doc.name} in ${title}` });
        await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(layout === "wide" ? 1000 : 400);
        const [file] = await Promise.all([page.waitForEvent("download"), keep.getByRole("button", { name: "Picture (SVG)" }).tap()]);
        expect(file.suggestedFilename()).toBe(`review-loop.${name}${layout === "wide" ? "-wide" : ""}-${theme}.svg`);
        expect(await downloadText(file)).toBe(look(doc, name, { layout, theme }));
      }
    }
    const [png] = await Promise.all([page.waitForEvent("download"), keep.getByRole("button", { name: "Picture (PNG)" }).tap()]);
    expect(png.suggestedFilename()).toBe(`review-loop.${name}-wide-light.png`);
    expect(Buffer.from(await downloadBytes(png)).readUInt32BE(16)).toBe(2000);
    await keep.getByRole("radio", { name: "Phone" }).tap();
  }
  await expect(keep.getByRole("button", { name: "Picture theme" })).toHaveCount(0);
  await keep.getByRole("radio", { name: "Standard" }).tap();
  const [file] = await Promise.all([page.waitForEvent("download"), keep.getByRole("button", { name: "Picture (SVG)" }).tap()]);
  expect(await downloadText(file)).toBe(picture(doc, { theme: "light" }));
  expect(await kept(page)).toBeNull();
});

test("the choice is remembered, for the next graph and for a net; a value that is no look is Standard", async ({ page }) => {
  await openKeep(page);
  await keepIn(page).getByRole("radio", { name: "Glass" }).tap();
  await keepIn(page).getByRole("radio", { name: "Wide page" }).tap();
  expect(await kept(page)).toBe("glass-wide");
  // A link somebody sent opens as it always did: the look is for keeping a copy and nowhere else.
  await page.goto("about:blank");
  await page.goto(linkFor(parseGraphText(readFileSync(join(repoRoot, "patterns/review-gate.grooph.json"), "utf8")).doc!));
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  expect(new URL(page.url()).hash).not.toContain("glass");
  await page.locator(".title-btn, .title-name").first().tap();
  await expect(keepIn(page).getByRole("radio", { name: "Glass" })).toBeChecked();
  await expect(keepIn(page).getByRole("radio", { name: "Wide page" })).toBeChecked();
  await expect(keepIn(page).getByRole("img", { name: /in Glass$/ })).toBeVisible();

  await page.goto("about:blank");
  await page.goto("./#/templates/architecture/rag-pipeline");
  await page.getByRole("button", { name: "Export", exact: true }).first().tap();
  const panel = sheet(page);
  await expect(panel.getByRole("radio", { name: "Glass" })).toBeChecked();
  const net = JSON.parse(readFileSync(join(repoRoot, "architectures/rag-pipeline.grooph-net.json"), "utf8")) as Net;
  await panel.getByRole("radio", { name: "Dark" }).tap();
  const [file] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: "Picture (SVG)" }).tap()]);
  expect(await downloadText(file)).toBe(look(net, "glass", { layout: "wide", theme: "dark" }));

  for (const odd of ["paper", "glass-tall", "constructor", "", "{}"]) {
    await page.evaluate((value) => localStorage.setItem("groophLook", value), odd);
    await page.reload();
    await page.getByRole("button", { name: "Export", exact: true }).first().tap();
    await expect(sheet(page).getByRole("radio", { name: "Standard" }), odd).toBeChecked();
  }
});

test("a look that cannot be fetched says so and can be tried again; Standard needs nothing", async ({ page }) => {
  await openKeep(page);
  await page.route("**/assets/LookPicture-*.js*", (route) => route.abort());
  const keep = keepIn(page);
  await keep.getByRole("radio", { name: "Arc" }).tap();
  await expect(keep.getByRole("alert")).toContainText("needs a connection the first time");
  await keep.getByRole("radio", { name: "Standard" }).tap();
  await expect(keep.getByRole("alert")).toHaveCount(0);
  await expect(keep.getByRole("button", { name: "Picture (SVG)" })).toBeVisible();
  await keep.getByRole("radio", { name: "Arc" }).tap();
  await expect(keep.getByRole("alert")).toBeVisible();
  await page.unroute("**/assets/LookPicture-*.js*");
  await keep.getByRole("button", { name: "Try again" }).tap();
  await expect(keep.getByRole("img", { name: /in Arc$/ })).toBeVisible();
});

test("a graph too tall for a sharp PNG says so, and only then", async ({ page }) => {
  await openKeep(page);
  await keepIn(page).getByRole("radio", { name: "Ribbon" }).tap();
  await expect(keepIn(page).getByRole("img", { name: /in Ribbon$/ })).toBeVisible();
  await expect(keepIn(page).getByText("too tall for a sharp PNG")).toHaveCount(0);
  const doc = reviewLoop();
  const step = doc.nodes.find((node) => node.kind === "agent")!;
  const nodes = Array.from({ length: 400 }, (_, i) => ({ ...step, id: `n${i}`, name: `Step ${i + 1}` }));
  const edges = nodes.slice(1).map((node, i) => ({ id: `e${i}`, from: `n${i}`, to: node.id, when: "always" }));
  await importDocument(page, "tall.grooph.json", JSON.stringify({ ...doc, id: "tall", name: "Tall", nodes, edges, loops: [], positions: undefined }));
  await page.getByRole("button", { name: "Export", exact: true }).tap();
  await expect(keepIn(page).getByText("too tall for a sharp PNG")).toBeVisible();
});
