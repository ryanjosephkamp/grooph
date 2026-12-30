/**
 * scripts/perf-budget.mjs, run against a made-up build in a throwaway folder: a figure is compared with its budget
 * as it is, to the byte, not as it prints. Run with `node --test scripts/perf-budget.test.mjs`.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A build as the script expects to find one, with files of noise so each weighs what it is given, and the script beside it. */
function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "grooph-budget-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = {};
  const put = (path, body) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
    files[path] = Buffer.from(body);
  };
  mkdirSync(join(dir, "scripts"), { recursive: true });
  copyFileSync(join(root, "scripts", "perf-budget.mjs"), join(dir, "scripts", "perf-budget.mjs"));
  put("packages/cli/bin/grooph.js", "process.exit(0);\n");
  put("packages/cli/dist/browser/grooph.global.js", randomBytes(400));
  put("packages/cli/dist/browser/grooph-net.global.js", randomBytes(250));
  put("apps/web/dist/index.html", "<!doctype html><title>made up</title>");
  put("apps/web/dist/assets/index-a.js", randomBytes(3000));
  put("apps/web/dist/assets/App-a.js", randomBytes(2000));
  put("apps/web/dist/assets/styles-a.css", randomBytes(700));
  put("apps/web/dist/assets/screens-a.js", randomBytes(5000));
  put("apps/web/dist/assets/EmbedApp-a.js", randomBytes(900));
  put("apps/web/dist/assets/compile-a.js", randomBytes(300));
  put("apps/web/dist/assets/space-a.js", randomBytes(200));
  put("apps/web/dist/assets/front-a.js", randomBytes(250));
  put("apps/web/dist/assets/builtins-a.js", randomBytes(350));
  put("apps/web/dist/assets/graph-stage-a.js", randomBytes(260));
  put("apps/web/dist/assets/graph-views-a.js", randomBytes(180));
  put("apps/web/dist/assets/graph-more-a.js", randomBytes(140));
  put("apps/web/dist/assets/SketchView-a.js", randomBytes(220));
  const screens = {};
  const limits = {};
  for (const key of ["mapView", "netLibrary", "architectures", "netReader", "netView", "netEdit", "looks"]) {
    const file = `assets/${key}-a.js`;
    put("apps/web/dist/" + file, randomBytes(240));
    screens[key] = [file];
    limits[key + "KB"] = 1;
  }
  put("apps/web/dist/assets/fonts/atkinson-hyperlegible-next.v1.woff2", randomBytes(400));
  put("apps/web/dist/assets/fonts/atkinson-hyperlegible-mono.v1.woff2", randomBytes(300));
  put("apps/web/dist/assets/site-icons.v2.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>");
  put(
    "apps/web/dist/routes.json",
    JSON.stringify({ ...screens, entry: ["assets/index-a.js"], app: { js: ["assets/App-a.js"], css: ["assets/styles-a.css"] }, canvas: { js: ["assets/screens-a.js"], css: [] }, embed: { js: ["assets/EmbedApp-a.js"], css: [] }, later: ["assets/compile-a.js", "assets/space-a.js", "assets/front-a.js", "assets/builtins-a.js", "assets/graph-stage-a.js", "assets/graph-views-a.js", "assets/graph-more-a.js", "assets/SketchView-a.js"], space: ["assets/space-a.js"], front: ["assets/front-a.js"], templates: ["assets/builtins-a.js"], stage: ["assets/graph-stage-a.js"], views: ["assets/graph-views-a.js"], more: ["assets/graph-more-a.js"], sketch: ["assets/SketchView-a.js"] }),
  );
  const gz = (path) => gzipSync(files[`apps/web/dist/${path}`]).length;
  /** What an address that draws on the canvas weighs in this build, in bytes, as the script weighs it. */
  const weigh = () => gz("index.html") + gz("assets/index-a.js") + gz("assets/App-a.js") + gz("assets/styles-a.css") + gz("assets/screens-a.js");
  // The weight is made one that rounds down at one decimal place (x.x1 to x.x4 KB), so a check that rounded before
  // it compared, as this one used to, would call a figure just over its budget "ok".
  for (let more = 0; !(((weigh() / 1024) * 10) % 1 > 0.1 && ((weigh() / 1024) * 10) % 1 < 0.4); more += 10) put("apps/web/dist/assets/screens-a.js", randomBytes(5000 + more));
  const canvas = weigh();
  const run = (canvasLimitBytes) => {
    const roomy = { ...limits, firstLoadKB: 1000, entryJsKB: 1000, cssKB: 1000, fontsKB: 1000, firstVisitKB: 1000, templateLoadKB: 1000, embedLoadKB: 1000, mapSpaceKB: 1000, graphStageKB: 1000, graphViewsKB: 1000, graphMoreKB: 1000, sketchKB: 1000, browserKB: 1000, browserNetKB: 1000, cliColdMs: 60000 };
    writeFileSync(join(dir, "scripts", "perf-budget.json"), JSON.stringify({ ...roomy, canvasLoadKB: canvasLimitBytes / 1024 }));
    return spawnSync(process.execPath, ["scripts/perf-budget.mjs", "--check"], { cwd: dir, encoding: "utf8" });
  };
  return { canvas, run, dir };
}

test("each browser script has its own gzip budget and both must be built", (t) => {
  const { canvas, run, dir } = scratch(t);
  const done = run(canvas);
  assert.equal(done.status, 0, done.stderr);
  const json = join(dir, "scripts/perf-budget.json");
  const limits = JSON.parse(readFileSync(json, "utf8"));
  for (const [file, key] of [["grooph.global.js", "browserKB"], ["grooph-net.global.js", "browserNetKB"]]) {
    const path = join(dir, "packages/cli/dist/browser", file);
    const script = readFileSync(path);
    const bytes = gzipSync(script).length;
    const line = (out) => out.split("\n").find((s) => s.includes(file));
    assert.equal(/^ok\s+(\d+\.\d\d) of/.exec(line(done.stdout))[1], (bytes / 1024).toFixed(2));
    writeFileSync(json, JSON.stringify({ ...limits, [key]: (bytes - 1) / 1024 }));
    const over = spawnSync(process.execPath, ["scripts/perf-budget.mjs", "--check"], { cwd: dir, encoding: "utf8" });
    assert.equal(over.status, 1);
    assert.match(line(over.stdout), /^OVER /);
    assert.match(over.stderr, /1 over budget/);
    rmSync(path);
    const missing = spawnSync(process.execPath, ["scripts/perf-budget.mjs"], { cwd: dir, encoding: "utf8" });
    assert.equal(missing.status, 1);
    assert.ok(missing.stderr.includes(file), missing.stderr);
    writeFileSync(path, script);
  }
});

test("a figure a few bytes over its budget fails, and a few bytes under passes: nothing is rounded before it is compared", (t) => {
  const { canvas, run } = scratch(t);
  const line = (out) => out.split("\n").find((l) => l.includes("an address that draws on the canvas"));

  const over = run(canvas - 3);
  assert.equal(over.status, 1, over.stdout + over.stderr);
  assert.match(line(over.stdout), /^OVER /);
  assert.match(over.stderr, /1 over budget/);

  const under = run(canvas + 3);
  assert.equal(under.status, 0, under.stdout + under.stderr);
  assert.match(line(under.stdout), /^ok /);

  // The budget met to the byte is met.
  assert.equal(run(canvas).status, 0);
  // The line shows what was compared, to two places: three bytes are less than a hundredth of a KB, so the two
  // lines print the same figure and differ in their verdict.
  const figure = (out) => /^\S+\s+(\d+\.\d\d) of/.exec(line(out))[1];
  assert.equal(figure(over.stdout), (canvas / 1024).toFixed(2));
  assert.equal(figure(under.stdout), (canvas / 1024).toFixed(2));
});

test("the piece that draws a map in three dimensions has a line of its own, and a build that does not name it is not weighed", (t) => {
  const { canvas, run, dir } = scratch(t);
  const line = (out) => out.split("\n").find((l) => l.includes("a map in three dimensions"));
  const routesFile = join(dir, "apps/web/dist/routes.json");
  const routes = JSON.parse(readFileSync(routesFile, "utf8"));
  const withBudget = (kb) => {
    const json = join(dir, "scripts", "perf-budget.json");
    writeFileSync(json, JSON.stringify({ ...JSON.parse(readFileSync(json, "utf8")), mapSpaceKB: kb }));
    return spawnSync(process.execPath, ["scripts/perf-budget.mjs", "--check"], { cwd: dir, encoding: "utf8" });
  };
  // Two hundred bytes of noise: inside a budget of one KB, and over one of a tenth.
  assert.equal(run(canvas).status, 0);
  assert.match(line(withBudget(1).stdout), /^ok /);
  const over = withBudget(0.1);
  assert.equal(over.status, 1);
  assert.match(line(over.stdout), /^OVER /);
  // A build that lists no such piece, or an empty one, fails with or without --check: nothing weighs nothing.
  for (const space of [undefined, []]) {
    writeFileSync(routesFile, JSON.stringify({ ...routes, space }));
    const missing = spawnSync(process.execPath, ["scripts/perf-budget.mjs"], { cwd: dir, encoding: "utf8" });
    assert.equal(missing.status, 1, missing.stdout);
    assert.match(missing.stderr, /does not say which files draw a map in three dimensions/);
  }
});

test("a graph's other kinds of 3D, and the switch every canvas fetches, each have a line of their own; a build that does not name them is not weighed", (t) => {
  const { canvas, run, dir } = scratch(t);
  const routesFile = join(dir, "apps/web/dist/routes.json");
  const routes = JSON.parse(readFileSync(routesFile, "utf8"));
  const gz = (path) => gzipSync(readFileSync(join(dir, "apps/web/dist", path))).length;
  const withBudget = (limits) => {
    const json = join(dir, "scripts", "perf-budget.json");
    writeFileSync(json, JSON.stringify({ ...JSON.parse(readFileSync(json, "utf8")), ...limits }));
    return spawnSync(process.execPath, ["scripts/perf-budget.mjs", "--check"], { cwd: dir, encoding: "utf8" });
  };
  const done = run(canvas);
  assert.equal(done.status, 0, done.stdout + done.stderr);
  for (const [what, file, key, missing] of [
    ["a graph's other kinds of 3D", "assets/graph-stage-a.js", "graphStageKB", /does not say which files draw a graph's other kinds of view in three dimensions/],
    ["the switch and the graph's reading", "assets/graph-views-a.js", "graphViewsKB", /does not say which files hold the switch between a graph's views/],
    ["the kinds not in the stage", "assets/graph-more-a.js", "graphMoreKB", /does not say which files draw a graph's kinds of view that are not in the stage/],
    ["Sketch: what choosing", "assets/SketchView-a.js", "sketchKB", /does not say which files read a sketch drawn by hand/],
  ]) {
    const line = (out) => out.split("\n").find((l) => l.includes(what));
    // The line is the piece's own weight, and the piece is not listed again among what is loaded later.
    assert.equal(/^\S+\s+(\d+\.\d\d) of/.exec(line(done.stdout))[1], (gz(file) / 1024).toFixed(2));
    assert.doesNotMatch(done.stdout, new RegExp(`loaded later: ${file.slice("assets/".length).replace(".", "\\.")}`));
    // A few bytes under its limit passes, a few over fails, and only that line.
    assert.match(line(withBudget({ [key]: (gz(file) + 3) / 1024 }).stdout), /^ok /);
    const over = withBudget({ [key]: (gz(file) - 3) / 1024 });
    assert.equal(over.status, 1);
    assert.match(line(over.stdout), /^OVER /);
    assert.match(over.stderr, /1 over budget/);
    withBudget({ [key]: 1000 });
    // A build that lists no such piece, or an empty one, fails with or without --check: nothing weighs nothing.
    const name = { graphStageKB: "stage", graphViewsKB: "views", graphMoreKB: "more", sketchKB: "sketch" }[key];
    for (const none of [undefined, []]) {
      writeFileSync(routesFile, JSON.stringify({ ...routes, [name]: none }));
      const lost = spawnSync(process.execPath, ["scripts/perf-budget.mjs"], { cwd: dir, encoding: "utf8" });
      assert.equal(lost.status, 1, lost.stdout);
      assert.match(lost.stderr, missing);
    }
    writeFileSync(routesFile, JSON.stringify(routes));
  }
});

test("the front page's picture is weighed in the first load, which is the front page's, and not in a canvas's; a build that does not name it is not weighed", (t) => {
  const { canvas, run, dir } = scratch(t);
  const done = run(canvas);
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const figure = (what) => /^\S+\s+(\d+\.\d\d) of/.exec(done.stdout.split("\n").find((l) => l.includes(what)))[1];
  const gz = (path) => gzipSync(readFileSync(join(dir, "apps/web/dist", path))).length;
  const everywhere = gz("index.html") + gz("assets/index-a.js") + gz("assets/App-a.js") + gz("assets/styles-a.css");
  // The front page fetches the piece beside the app, so its first load is the app and the piece.
  assert.equal(figure("the app's first load"), ((everywhere + gz("assets/front-a.js")) / 1024).toFixed(2));
  assert.equal(figure("a first visit to the front page in all"), ((everywhere + gz("assets/front-a.js") + 700 + gz("assets/site-icons.v2.svg")) / 1024).toFixed(2));
  // A canvas does not: its line is the app and the canvas's screens, as `scratch` weighs it.
  assert.equal(figure("an address that draws on the canvas"), (canvas / 1024).toFixed(2));
  // It is in a line, so it is not listed again among what is loaded later.
  assert.doesNotMatch(done.stdout, /loaded later: front-a\.js/);
  // A build that lists no such piece, or an empty one, fails with or without --check: the first load would read light.
  const routesFile = join(dir, "apps/web/dist/routes.json");
  const routes = JSON.parse(readFileSync(routesFile, "utf8"));
  for (const front of [undefined, []]) {
    writeFileSync(routesFile, JSON.stringify({ ...routes, front }));
    const missing = spawnSync(process.execPath, ["scripts/perf-budget.mjs"], { cwd: dir, encoding: "utf8" });
    assert.equal(missing.status, 1, missing.stdout);
    assert.match(missing.stderr, /does not say which files hold the front page's picture/);
  }
});

test("a template's own address has a line: the canvas's and the built-in templates, with a limit of its own; a build that does not name the templates is not weighed", (t) => {
  const { canvas, run, dir } = scratch(t);
  const gz = (path) => gzipSync(readFileSync(join(dir, "apps/web/dist", path))).length;
  const template = canvas + gz("assets/builtins-a.js");
  const line = (out) => out.split("\n").find((l) => l.includes("a template's own address"));
  const withBudget = (bytes) => {
    assert.equal(run(canvas).status, 0);
    const json = join(dir, "scripts", "perf-budget.json");
    writeFileSync(json, JSON.stringify({ ...JSON.parse(readFileSync(json, "utf8")), templateLoadKB: bytes / 1024 }));
    return spawnSync(process.execPath, ["scripts/perf-budget.mjs", "--check"], { cwd: dir, encoding: "utf8" });
  };
  // What it weighs: what a graph's address does, and the templates; and the canvas's own line is without them.
  const met = withBudget(template);
  assert.equal(met.status, 0, met.stdout + met.stderr);
  assert.equal(/^\S+\s+(\d+\.\d\d) of/.exec(line(met.stdout))[1], (template / 1024).toFixed(2));
  assert.equal(/^\S+\s+(\d+\.\d\d) of/.exec(met.stdout.split("\n").find((l) => l.includes("an address that draws on the canvas")))[1], (canvas / 1024).toFixed(2));
  assert.doesNotMatch(met.stdout, /loaded later: builtins-a\.js/);
  // Three bytes over its own limit fails, whatever room the canvas's line has.
  const over = withBudget(template - 3);
  assert.equal(over.status, 1, over.stdout);
  assert.match(line(over.stdout), /^OVER /);
  // A build that lists no templates, or an empty list, fails with or without --check.
  const routesFile = join(dir, "apps/web/dist/routes.json");
  const routes = JSON.parse(readFileSync(routesFile, "utf8"));
  for (const templates of [undefined, []]) {
    writeFileSync(routesFile, JSON.stringify({ ...routes, templates }));
    const missing = spawnSync(process.execPath, ["scripts/perf-budget.mjs"], { cwd: dir, encoding: "utf8" });
    assert.equal(missing.status, 1, missing.stdout);
    assert.match(missing.stderr, /does not say which files hold the built-in templates/);
  }
});

test("a line with no limit is not a pass: every limit in the budget file must be there, and a number", (t) => {
  const { canvas, run, dir } = scratch(t);
  assert.equal(run(canvas).status, 0);
  const json = join(dir, "scripts", "perf-budget.json");
  const whole = JSON.parse(readFileSync(json, "utf8"));
  for (const key of Object.keys(whole)) {
    for (const lost of [undefined, null, "280", Number.NaN]) {
      // JSON has no NaN or undefined: a file that says such a thing says `null`, or leaves the line out.
      const without = { ...whole, [key]: lost };
      if (lost === undefined) delete without[key];
      writeFileSync(json, JSON.stringify(without));
      for (const args of [["scripts/perf-budget.mjs", "--check"], ["scripts/perf-budget.mjs"]]) {
        const done = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
        assert.equal(done.status, 1, `${key} as ${String(lost)}: ${done.stdout}`);
        assert.match(done.stderr, /has no limit, as a number, for: /, key);
        assert.doesNotMatch(done.stdout, /of\s+(undefined|null|NaN)/, key);
      }
    }
  }
  // And whole again, it passes.
  writeFileSync(json, JSON.stringify(whole));
  assert.equal(spawnSync(process.execPath, ["scripts/perf-budget.mjs", "--check"], { cwd: dir, encoding: "utf8" }).status, 0);
});
