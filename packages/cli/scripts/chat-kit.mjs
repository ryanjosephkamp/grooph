#!/usr/bin/env node
/**
 * Build the two files a person adds to a chat app (docs/agents.md, "From a chat app"), in dist/kit/:
 *
 *   grooph-chat.zip   the skill for claude.ai: plugins/grooph-chat/SKILL.md, the CLI as one
 *                     script (scripts/grooph.mjs), the templates beside it (patterns/), and the
 *                     two pages for agents as its reference
 *   grooph.mcpb       the desktop extension for Claude's desktop app: the same script as a local
 *                     MCP server started with `mcp --chat`, and the templates
 *
 * Neither is committed and neither is published by this script: they are built from the
 * sources each time, so they cannot fall behind the CLI. Publishing them is the author's.
 *
 *   node packages/cli/scripts/chat-kit.mjs          # after pnpm -r build
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { bundleCli, pkg, repo } from "./bundle.mjs";
import { zip } from "./zip.mjs";

const out = join(pkg, "dist", "kit");
const skillDir = join(repo, "plugins", "grooph-chat");
const fail = (message) => {
  console.error(`chat-kit: ${message}`);
  process.exit(1);
};

if (!existsSync(join(pkg, "dist", "patterns", "index.json"))) fail("the CLI is not built: run pnpm -r build first");
const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const script = readFileSync(await bundleCli(join(out, "grooph.mjs")));
rmSync(join(out, "grooph.mjs"));
const patterns = readdirSync(join(pkg, "dist", "patterns"))
  .filter((name) => name.endsWith(".grooph.json") || name === "index.json")
  .sort()
  .map((name) => ({ name: `patterns/${name}`, data: readFileSync(join(pkg, "dist", "patterns", name)) }));
// The plan templates go with the command wherever it goes: beside patterns/, where the script looks for them.
const plans = readdirSync(join(pkg, "dist", "plans"))
  .filter((name) => name.endsWith(".grooph.json"))
  .sort()
  .map((name) => ({ name: `plans/${name}`, data: readFileSync(join(pkg, "dist", "plans", name)) }));
const architectures = readdirSync(join(pkg, "dist", "architectures"))
  .sort()
  .map((name) => ({ name: `architectures/${name}`, data: readFileSync(join(pkg, "dist", "architectures", name)) }));
const license = { name: "LICENSE.txt", data: readFileSync(join(repo, "LICENSE")) };

// ─── the skill ────────────────────────────────────────────────────────────

const skill = readFileSync(join(skillDir, "SKILL.md"), "utf8");
const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? fail("plugins/grooph-chat/SKILL.md has no frontmatter");
const field = (key) => new RegExp(`^${key}: (.+)$`, "m").exec(front)?.[1]?.trim();
const name = field("name") ?? fail("SKILL.md has no name");
const description = field("description") ?? fail("SKILL.md has no description");
// Anthropic's two pages disagree on the description's limit (1,024 characters and 200): the smaller one is kept.
if (!/^[a-z0-9-]{1,64}$/.test(name) || /anthropic|claude/.test(name)) fail(`the skill's name must be lowercase letters, digits and hyphens, at most 64, and not a reserved word: ${name}`);
if (description.length > 200) fail(`the skill's description is ${description.length} characters; keep it within 200`);

const inFolder = (entries) => entries.map((entry) => ({ ...entry, name: `${name}/${entry.name}` }));
const skillZip = zip(
  inFolder([
    { name: "SKILL.md", data: Buffer.from(skill) },
    { name: "scripts/grooph.mjs", data: script, mode: 0o755 },
    ...patterns,
    ...plans,
    ...architectures,
    { name: "reference/agents.md", data: readFileSync(join(repo, "docs", "agents.md")) },
    { name: "reference/agents-reference.md", data: readFileSync(join(repo, "docs", "agents-reference.md")) },
    license,
  ]),
);
writeFileSync(join(out, `${name}.zip`), skillZip);

// ─── the desktop extension ────────────────────────────────────────────────

// The tools as the server itself lists them in a chat, so the manifest cannot name one it does not have.
const { handle } = await import(join(pkg, "dist", "src", "mcp.js"));
const ctx = { project: out, writes: false, chat: true, version: manifest.version, harness: "chat", session: "kit", now: () => new Date(0) };
const listed = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx)).result.tools;
const desktop = {
  manifest_version: "0.3",
  name: "grooph",
  display_name: "grooph",
  version: manifest.version,
  description: "Make, check, draw, and share workflow diagrams from a chat. It never runs agents, and reads and writes no file of yours.",
  long_description:
    "grooph draws workflow diagrams: one small document that says who does what, where the loops are, and what stops them. This extension runs grooph's MCP server on your computer, which is experimental, with the tools that make and draw a diagram (and the experimental package export, which returns files and writes none): Claude picks a template, fills it, changes it, checks it against grooph's rules, draws it and hands you a link that opens it in the grooph app on any device. Nothing is uploaded: the link carries the graph after its #, which a browser sends to no server. No model is called, no file of yours is read or written, and nothing is started.",
  author: { name: "ryanjosephkamp", url: "https://github.com/ryanjosephkamp" },
  homepage: "https://ryanjosephkamp.github.io/grooph/",
  documentation: "https://ryanjosephkamp.github.io/grooph/docs/agents/#from-a-chat-app",
  repository: { type: "git", url: "https://github.com/ryanjosephkamp/grooph" },
  license: manifest.license,
  icon: "icon.png",
  keywords: ["multi-agent", "loop-graph", "workflow", "agents", "grooph"],
  server: {
    type: "node",
    entry_point: "server/grooph.mjs",
    mcp_config: { command: "node", args: ["${__dirname}/server/grooph.mjs", "mcp", "--chat"] },
  },
  tools: listed.map((tool) => ({ name: tool.name, description: tool.title })),
  // Node 22 is what grooph asks for and what it was run on; nothing lower was tried.
  compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: ">=22.0.0" } },
};
const bundle = zip([
  { name: "manifest.json", data: Buffer.from(`${JSON.stringify(desktop, null, 2)}\n`) },
  { name: "server/grooph.mjs", data: script, mode: 0o755 },
  ...patterns,
  ...plans,
  ...architectures,
  { name: "icon.png", data: readFileSync(join(repo, "apps", "web", "public", "icon-512.png")) },
  license,
]);
writeFileSync(join(out, "grooph.mcpb"), bundle);

const kb = (bytes) => `${Math.round(bytes / 1024).toLocaleString("en")} KB`;
console.log(`chat kit for grooph ${manifest.version}, in ${relative(repo, out)}:`);
console.log(`  ${name}.zip   ${kb(skillZip.length)}   the skill to upload in claude.ai (Customize > Skills)`);
console.log(`  grooph.mcpb       ${kb(bundle.length)}   the extension for Claude's desktop app (double-click it); ${listed.length} tools`);
console.log("next: docs/agents.md, under \"From a chat app\", says how each is added and what to ask");
