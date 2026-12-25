import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { BUILT_INS, FRONT } from "../src/doors.js";
import { repoRoot } from "./helpers.js";

/**
 * The page's head asks for a piece beside the app, before any of the app has run, and the app waits
 * for the same piece before its first screen. Both read `src/doors.ts`. These hold those rules to the app's own
 * routes (`parse` in `App.tsx`): an address that waited for a piece the page had not asked for would get it a
 * round late, which is a slower page; one that asked for a piece it does not wait for would fetch what it does
 * not need.
 */
const front = new RegExp(FRONT);
const builtIns = new RegExp(BUILT_INS);

/** The screen each address opens on, as `parse` in App.tsx decides it, written out here by hand. */
const ADDRESSES: [string, "library" | "about" | "templates" | "built-in" | "yours" | "plan" | "architecture" | "net" | "graph" | "open" | "run" | "live-run" | "live" | "embed"][] = [
  ["", "about"],
  ["#", "about"],
  ["#/", "about"],
  ["#/about", "about"],
  ["#/build", "library"],
  ["#/templates", "templates"],
  ["#/templates/built-in/review-gate", "built-in"],
  ["#/templates/built-in/review-gate/use", "built-in"],
  ["#/templates/built-in/a%20name", "built-in"],
  ["#/templates/yours/mine", "yours"],
  ["#/templates/yours/mine/use", "yours"],
  // A plan's own address is a template's view: the canvas's, with no front page and none of the twenty.
  ["#/templates/plan/solo-project", "plan"],
  ["#/templates/plan/solo-project/use", "plan"],
  ["#/templates/architecture/transformer", "architecture"],
  ["#/templates/architecture/transformer/use", "architecture"],
  ["#/n/key", "net"],
  ["#/n/", "about"],
  ["#/g/abc", "graph"],
  ["#/g/abc?new", "graph"],
  ["#/g/abc?sketch", "graph"],
  ["#/open?d=abc", "open"],
  ["#/open?d=abc&c=lean&theme=ink", "open"],
  ["#/run/abc", "run"],
  ["#/run?live", "live-run"],
  ["#/live", "live"],
  ["#/embed", "embed"],
  ["#/embed?d=abc&theme=dark", "embed"],
  // Every address that is no other screen's is the front page's: a mistyped one, a link cut short, one with a tail.
  ["#/nope", "about"],
  ["#/about/", "about"],
  ["#/about?x", "about"],
  ["#/?utm=1", "about"],
  ["#/build/", "about"],
  ["#/build?x", "about"],
  ["#/open", "about"],
  ["#/run", "about"],
  ["#/run/", "about"],
  ["#/run/abc?x", "about"],
  ["#/live/", "about"],
  ["#/g/", "about"],
  ["#/g/abc/def", "about"],
  ["#/g/abc?old", "about"],
  ["#/templates/", "about"],
  ["#/templates/built-in", "about"],
  ["#/templates/built-in/", "about"],
  ["#/templates/built-in/x/", "about"],
  ["#/templates/built-in/x/use/", "about"],
  ["#/templates/theirs/x", "about"],
  ["#/embedded", "about"],
  ["#about", "about"],
];

describe("which address asks for which piece", () => {
  it("the front page's picture: at every address that is the front page's, and at no other screen's", () => {
    for (const [hash, screen] of ADDRESSES) expect(front.test(hash), `${hash || "(no hash)"} is ${screen}`).toBe(screen === "about");
  });

  it("the built-in templates: at the list and at a built-in template's view and Use form, and at no other", () => {
    for (const [hash, screen] of ADDRESSES) expect(builtIns.test(hash), `${hash || "(no hash)"} is ${screen}`).toBe(screen === "templates" || screen === "built-in");
  });

  it("the list above says what the app's own routes say: each address written here is checked against `parse`", () => {
    // `parse` is not exported; its rules are few and are read here as text, so that a route added or changed there
    // without this list being looked at again fails.
    const app = readFileSync(join(repoRoot, "apps/web/src/App.tsx"), "utf8");
    const routes = app.slice(app.indexOf("function parse(hash: string): Route {"), app.indexOf("\nexport function App"));
    for (const rule of [
      'if (hash === "#/run?live") return { name: "live-run" };',
      'if (hash === "#/live") return { name: "live" };',
      "const run = /^#\\/run\\/([^?]+)$/.exec(hash);",
      'if (hash === "#/build") return { name: "library" };',
      'if (hash === "#/about") return { name: "about" };',
      'if (hash === "#/templates") return { name: "templates" };',
      'if (hash === "#/embed" || hash.startsWith("#/embed?")) return { name: "embed" };',
      "const template = /^#\\/templates\\/(built-in|yours|plan|architecture)\\/([^/?]+)(\\/use)?$/.exec(hash);",
      "const net = /^#\\/n\\/([^/?]+)$/.exec(hash);",
      "const graph = /^#\\/g\\/([^/?]+)(\\?new|\\?sketch)?$/.exec(hash);",
      'if (hash.startsWith("#/open?")) {',
      'return { name: "about" };',
    ]) expect(routes, `App.tsx no longer has the rule: ${rule}`).toContain(rule);
    // Each new screen needs a line in doors.ts.
    expect(routes.match(/return \{ name: "/g)).toHaveLength(12);
  });

  it("the page and the app read the same rules, and nothing else decides", () => {
    const config = readFileSync(join(repoRoot, "apps/web/vite.config.ts"), "utf8");
    expect(config).toContain('import { BUILT_INS, FRONT } from "./src/doors.js";');
    expect(config).toContain("/${BUILT_INS}/.test(location.hash)?${list(found.templates)}:[]");
    expect(config).toContain("/${FRONT}/.test(location.hash)?${list(found.front)}:[]");
    const app = readFileSync(join(repoRoot, "apps/web/src/App.tsx"), "utf8");
    expect(app).toContain("if (new RegExp(BUILT_INS).test(hash)) wanted.push(loadBuiltIns());");
    expect(app).toContain("if (new RegExp(FRONT).test(hash)) wanted.push(Promise.race([loadFront(), ");
    // They are written into a script in the page as they are: nothing in them can end the script or the string.
    for (const rule of [FRONT, BUILT_INS]) expect(/<|`|\$\{|\n/.test(rule)).toBe(false);
    // And the script is put into the page by a function. Given as text, a replacement is read for `$&`, `$'`, `` $` ``,
    // `$$` and `$1`, and the rules are full of `$`: one of those in a rule would be rewritten on its way in.
    expect(config).toContain('return html.replace("</title>", () => `</title>\\n    ${hint}`);');
    expect(config).not.toMatch(/html\.replace\("<\/title>", `/);
    for (const rule of [FRONT, BUILT_INS]) expect("<title>x</title>".replace("</title>", () => `</title>/${rule}/`)).toBe(`<title>x</title>/${rule}/`);
  });

  it.skipIf(!existsSync(join(repoRoot, "apps/web/dist/routes.json")))("net code and documents load at their own addresses and the worker can keep them", () => {
    const dist = join(repoRoot, "apps/web/dist");
    const read = (file: string) => readFileSync(join(dist, file), "utf8");
    const routes = JSON.parse(read("routes.json")) as {
      entry: string[];
      app: { js: string[]; css: string[] };
      canvas: { js: string[] };
      embed: { js: string[] };
      later: string[];
      netLibrary: string[];
      netView: string[];
      netEdit: string[];
      architectures: string[];
      netReader: string[];
    };
    // A source map need not list the JSON built into a script, so a net's document is found in the script itself, by
    // its description.
    const described = readdirSync(join(repoRoot, "architectures")).filter((f) => f.endsWith(".grooph-net.json")).map((f) => ({
      source: `architectures/${f}`,
      description: (JSON.parse(readFileSync(join(repoRoot, "architectures", f), "utf8")) as { description: string }).description,
    }));
    const documentsIn = (file: string): string[] => {
      const script = read(file);
      return described.filter((d) => script.includes(d.description)).map((d) => d.source);
    };
    const sources = (files: string[]): string[] => files.filter((f) => f.endsWith(".js")).flatMap((f) =>
      [...(JSON.parse(read(f + ".map")) as { sources: string[] }).sources, ...documentsIn(f)]);
    const first = [...routes.entry, ...routes.app.js, ...routes.canvas.js, ...routes.embed.js];
    expect(sources(first).filter((s) => /core\/src\/net\/|architectures\/|src\/store\/nets\.ts/.test(s))).toEqual([]);
    expect(sources(routes.netReader)).toContainEqual(expect.stringMatching(/net\/validate\.ts$/));
    expect(sources(routes.netReader).some((s) => /net\/picture\.ts$/.test(s))).toBe(false);
    expect(sources(routes.architectures).filter((s) => s.endsWith(".grooph-net.json"))).toHaveLength(8);
    expect(sources(routes.netView)).toContainEqual(expect.stringMatching(/net\/picture\.ts$/));
    expect(sources(routes.netEdit)).toContainEqual(expect.stringMatching(/net\/ops\.ts$/));
    expect(sources(routes.netView).some((s) => /net\/ops\.ts$/.test(s))).toBe(false);
    const page = read("index.html");
    const script = /<script id="grooph-routes">([^]*?)<\/script>/.exec(page)![1]!;
    for (const [hash, extra] of [["#/n/key", routes.netEdit], ["#/templates/architecture/vae", routes.architectures]] as const) {
      const files: string[] = [];
      runInNewContext(script, {
        location: { hash },
        document: {
          createElement: () => ({ relList: { supports: () => true } }),
          head: { appendChild: ({ href }: { href: string }) => files.push(href.replace("/grooph/", "")) },
        },
      });
      for (const file of [...routes.netView, ...extra].filter((name) => name.endsWith(".js"))) expect(files).toContain(file);
      expect(files.some((name) => /\/screens-.*\.js$/.test(name))).toBe(false);
      expect(sources(files).some((name) => name.includes("@xyflow"))).toBe(false);
    }
    for (const file of [...routes.netLibrary, ...routes.netReader, ...routes.netView, ...routes.netEdit, ...routes.architectures]) {
      expect(routes.later).toContain(file);
      expect(routes.app.css).not.toContain(file);
      expect(page).toContain("/grooph/" + file);
    }
  });

  it.skipIf(!existsSync(join(repoRoot, "apps/web/dist/index.html")))("the built page holds the rules as they are written, character for character", () => {
    // After a build (as in CI, where `pnpm -r build` comes first): shown as skipped without one.
    const page = readFileSync(join(repoRoot, "apps/web/dist/index.html"), "utf8");
    expect(page).toContain(`/${BUILT_INS}/.test(location.hash)?`);
    expect(page).toContain(`/${FRONT}/.test(location.hash)?`);
    // The loader writes a module's preload where the browser knows it, and a script's where it does not.
    expect(page).toContain('if(m)l.rel="modulepreload";else{l.rel="preload";l.as="script";l.crossOrigin=""}');
  });
});
