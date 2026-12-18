/**
 * `grooph template list | show | use | insert | save | add` (docs/templates.md §4).
 *
 * Every command resolves names through the registries in `../registry.ts`;
 * the document work is core's (`instantiate`, `insertFragment`,
 * `extractTemplate`), so the web app and the MCP server can do the same.
 */

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import {
  canonicalize,
  canonicalizeNet,
  describeStop,
  entryNodeIds,
  extractTemplate,
  findSlots,
  hasErrors,
  isPlan,
  indexGraph,
  insertFragment,
  instantiate,
  netOutlineMarkdown,
  parseGraph,
  parseGraphText,
  parseNetText,
  slugify,
  uniqueId,
  validate,
  type Graph,
  type Issue,
  type Net,
  type Profile,
  type SlotValues,
  type TemplateKind,
} from "@grooph/core";

import { readText, writeText } from "../io.js";
import { A_PLAN_LACKS } from "./plan.js";
import { plural, printIssues, type Output } from "../print.js";
import {
  RegistryError,
  fetchIndex,
  fetchTemplate,
  isUrl,
  projectDir,
  resolveRemote,
  resolveTemplate,
  saveToRegistry,
  scanLocal,
  type Found,
  type RegistryEnv,
} from "../registry.js";

export const profileText = (p: Profile): string => `${p.cost} · ${p.speed} · ${p.rigor}`;

const where = (found: Found): string => (found.source === "remote" ? found.location : `${found.source}: ${found.location}`);

type Architecture = Pick<Net, "id" | "name" | "description"> & {
  file: string;
  sources: NonNullable<Net["sources"]>;
  blocks: number;
  links: number;
};

/** A folder with no index.json holds no architectures. */
function catalog(env: RegistryEnv): Architecture[] {
  if (!env.architecturesDir) return [];
  const index = join(env.architecturesDir, "index.json");
  return existsSync(index) ? JSON.parse(readText(index)).architectures : [];
}

/** A local graph with the same id still wins. Only the catalog supplies file names. */
function architecture(env: RegistryEnv, name: string) {
  const entry = catalog(env).find((item) => item.id === name);
  if (!entry || scanLocal(env).found.some((item) => item.doc.id === name)) return;
  const location = join(env.architecturesDir!, entry.file);
  const { net } = parseNetText(readText(location));
  if (!net) throw new RegistryError(`Cannot read the built-in architecture "${name}".`);
  return { source: "built-in", location, entry, template: net };
}

/** `--set key=value …` into slot values. */
export function parseSets(sets: readonly string[]): SlotValues {
  const values: SlotValues = {};
  for (const set of sets) {
    const eq = set.indexOf("=");
    if (eq <= 0) throw new RegistryError(`--set needs key=value, got "${set}"`);
    values[set.slice(0, eq).trim()] = set.slice(eq + 1);
  }
  return values;
}

/** The questions for slots still unfilled in `doc`, on stderr (docs/templates.md §4). */
function askForSlots(io: Output, doc: Graph, template: Graph): void {
  const slots = template.template?.slots ?? [];
  const order = (key: string): number => {
    const i = slots.findIndex((s) => s.key === key);
    return i === -1 ? slots.length : i;
  };
  const unfilled = findSlots(doc).sort((a, b) => order(a.key) - order(b.key));
  if (unfilled.length === 0) return;
  const width = Math.max(...unfilled.map((use) => use.key.length)) + 6;
  io.err(`${plural(unfilled.length, "slot")} still unfilled; the document holds ${unfilled.length === 1 ? "it" : "them"} as {{key}}:`);
  for (const use of unfilled) {
    const slot = slots.find((s) => s.key === use.key);
    io.err(`  ${`{{${use.key}}}`.padEnd(width)}${slot ? `${slot.ask}  (e.g. ${slot.example})` : "(the template gives no question for it)"}`);
  }
  io.err(`Fill ${unfilled.length === 1 ? "it" : "them"} with --set key=value, by editing the file, or with grooph apply; grooph validate --complete refuses unfilled slots (E_UNFILLED_SLOT).`);
}

/** A document as grooph would write it, or the schema issues that stop it being written. */
function checkWritable(doc: Graph): { doc: Graph; issues: Issue[] } | { schema: Issue[] } {
  const parsed = parseGraph(JSON.parse(canonicalize(doc)));
  if (!parsed.doc) return { schema: parsed.issues };
  return { doc: parsed.doc, issues: validate(parsed.doc) };
}

// ─── list ─────────────────────────────────────────────────────────────────

export type ListFlags = { json?: boolean; registries: string[] };

export async function templateList(io: Output, env: RegistryEnv, flags: ListFlags): Promise<number> {
  const { found, skipped } = scanLocal(env);
  const rows: (Found & { shadowedBy?: string })[] = [];
  const winner = new Map<string, Found>();
  for (const f of found) {
    const first = winner.get(f.doc.id);
    if (first) rows.push({ ...f, shadowedBy: first.source });
    else {
      winner.set(f.doc.id, f);
      rows.push(f);
    }
  }

  const remoteErrors: string[] = [];
  const architectures = catalog(env).map((entry) => ({
    ...entry, source: "built-in", location: join(env.architecturesDir!, entry.file), shadowedBy: winner.get(entry.id)?.source,
  }));
  const remote: { url: string; entry: Found["entry"]; shadowedBy?: string }[] = [];
  for (const registry of flags.registries) {
    try {
      const index = await fetchIndex(registry, env);
      for (const entry of index.templates) {
        const first = winner.get(entry.id) ?? architectures.find((a) => a.id === entry.id);
        remote.push({ url: index.url, entry, ...(first ? { shadowedBy: first.source } : {}) });
      }
    } catch (err) {
      if (!(err instanceof RegistryError)) throw err;
      remoteErrors.push(err.message);
    }
  }

  if (flags.json === true) {
    // `glyph`: the template's pre-drawn glyph beside its registry, when there is one (always for the
    // built-in library and the published one); otherwise `grooph glyph <location>` draws it.
    const localGlyph = (r: Found): { glyph: string } | {} => {
      const path = join(dirname(r.location), "glyphs", `${r.doc.id}.svg`);
      return existsSync(path) ? { glyph: path } : {};
    };
    io.out(
      JSON.stringify(
        {
          templates: [
            ...rows.filter((r) => r.plan !== true).map((r) => ({ ...r.entry, source: r.source, location: r.location, ...localGlyph(r), ...(r.shadowedBy ? { shadowedBy: r.shadowedBy } : {}) })),
            ...remote.map((r) => ({
              ...r.entry,
              source: "remote",
              location: new URL(r.entry.file, r.url).href,
              glyph: new URL(`glyphs/${r.entry.id}.svg`, r.url).href,
              ...(r.shadowedBy ? { shadowedBy: r.shadowedBy } : {}),
            })),
          ],
          // The plan templates, in a list of their own: what counts `templates` counts the library, as it did. A plan's
          // entry carries no profile, since nothing was measured of one.
          plans: rows.filter((r) => r.plan === true).map(({ entry: { profile: _unmeasured, ...entry }, ...r }) => ({ ...entry, source: r.source, location: r.location, ...(r.shadowedBy ? { shadowedBy: r.shadowedBy } : {}) })),
          architectures,
          skipped,
          errors: remoteErrors,
        },
        null,
        2,
      ),
    );
    return remoteErrors.length > 0 ? 1 : 0;
  }

  const width = Math.max(24, ...rows.map((r) => r.doc.id.length), ...remote.map((r) => r.entry.id.length)) + 2;
  // A plan's line has no cost, speed and rigor: nothing was measured of one, and the format's middle values say nothing.
  const line = (id: string, kind: TemplateKind, profile: Profile | undefined, shadowedBy: string | undefined, when: string): void => {
    io.out(`  ${id.padEnd(width)}${profile === undefined ? kind : `${kind.padEnd(10)}${profileText(profile)}`}${shadowedBy ? `   (shadowed by the ${shadowedBy} one)` : ""}`);
    io.out(`      ${when}`);
  };
  const plans = rows.filter((r) => r.plan === true);
  const groups: [string, (Found & { shadowedBy?: string })[]][] = (["project", "user", "built-in"] as const).map((source) => [
    source,
    rows.filter((r) => r.source === source && r.plan !== true),
  ]);
  for (const [source, list] of groups) {
    if (list.length === 0) continue;
    io.out(`${source} (${list[0]!.location.slice(0, list[0]!.location.lastIndexOf("/") + 1)})`);
    for (const r of list) line(r.doc.id, r.entry.kind, r.entry.profile, r.shadowedBy, r.entry.whenToUse);
    io.out("");
  }
  // The plan templates, under a heading of their own: graphs a person follows, apart from the library and its count.
  if (plans.length > 0) {
    io.out(`Plans (${plans[0]!.location.slice(0, plans[0]!.location.lastIndexOf("/") + 1)})`);
    io.out("  For work people do: each step is marked as a person's or an agent's, and grooph plan writes one out to follow.");
    for (const r of plans) line(r.doc.id, r.entry.kind, undefined, r.shadowedBy, r.entry.whenToUse);
    io.out("");
  }
  if (architectures.length) {
    io.out(`Architectures (${env.architecturesDir}/)`);
    for (const a of architectures) {
      const credit = a.sources.map((s) => [s.authors ?? s.title, s.year, s.figure].filter(Boolean).join(", ")).join(" · ");
      io.out(`  ${a.id.padEnd(width)}${a.name} · ${credit}${a.shadowedBy ? ` (shadowed by the ${a.shadowedBy} one)` : ""}`);
    }
    io.out("");
  }
  for (const url of [...new Set(remote.map((r) => r.url))]) {
    io.out(`remote (${url})`);
    for (const r of remote.filter((x) => x.url === url)) line(r.entry.id, r.entry.kind, r.entry.profile, r.shadowedBy, r.entry.whenToUse);
    io.out("");
  }
  for (const s of skipped) io.err(`skipped ${s.location}: it ${s.reason}`);
  for (const message of remoteErrors) io.err(`grooph: ${message}`);
  const planCount = plans.filter((r) => !r.shadowedBy).length;
  const count = winner.size - planCount + remote.filter((r) => !r.shadowedBy).length;
  const apart = [planCount > 0 ? plural(planCount, "plan") : "", architectures.length ? plural(architectures.length, "architecture") : ""].filter(Boolean);
  io.out(`${plural(count, "template")}${apart.length ? `, and ${apart.join(" and ")} apart from them` : ""}. Read one: grooph template show <name>. Start from one: grooph template use <name> --name "<name>".`);
  return remoteErrors.length > 0 ? 1 : 0;
}

// ─── show ─────────────────────────────────────────────────────────────────

export type ShowFlags = { json?: boolean; registries: string[] };

export async function templateShow(io: Output, env: RegistryEnv, name: string, flags: ShowFlags): Promise<number> {
  const net = architecture(env, name);
  if (net) {
    io.out(flags.json ? JSON.stringify(net, null, 2) : netOutlineMarkdown(net.template).trimEnd());
    return 0;
  }
  const found = await resolveTemplate(name, env, flags.registries);
  const { doc, entry } = found;
  const block = doc.template!;
  if (flags.json === true) {
    io.out(JSON.stringify({ source: found.source, location: found.location, entry, template: doc }, null, 2));
    return 0;
  }

  io.out(`${doc.id} · ${block.title} (${block.kind}, version ${doc.version})`);
  io.out(`from ${where(found)}`);
  io.out("");
  io.out(block.summary);
  io.out("");
  io.out(`When to use: ${block.whenToUse}`);
  if (block.notFor !== undefined) io.out(`Not for: ${block.notFor}`);
  if (found.plan === true) io.out("A plan: a graph a person follows, each step marked as a person's or an agent's. grooph plan writes one out; nothing was measured of it, so it has no profile.");
  else io.out(`Profile: cost ${block.profile.cost} · speed ${block.profile.speed} · rigor ${block.profile.rigor}`);
  if (block.tags !== undefined && block.tags.length > 0) io.out(`Tags: ${block.tags.join(", ")}`);
  // What was taken from whose published work, with the link; never an endorsement.
  for (const credit of block.credits ?? []) io.out(`Inspired by: ${credit.name} <${credit.url}> — ${credit.note}`);

  const slots = block.slots ?? [];
  if (slots.length > 0) {
    io.out("");
    io.out("Slots:");
    const width = Math.max(...slots.map((s) => s.key.length)) + 2;
    for (const slot of slots) io.out(`  ${slot.key.padEnd(width)}${slot.ask}\n  ${"".padEnd(width)}e.g. ${slot.example}`);
  }

  io.out("");
  io.out("Nodes:");
  for (const node of doc.nodes) {
    const detail =
      node.kind === "agent"
        ? `${typeof node.role === "string" ? node.role : node.role.custom}${node.model ? `, ${node.model.tier}` : ""}${
            (node.irreversible ?? []).length > 0 ? `, irreversible: ${node.irreversible!.join(", ")}` : ""
          }`
        : node.kind;
    io.out(`  ${node.id} (${detail})`);
  }
  io.out("Edges:");
  for (const edge of doc.edges) {
    const when = edge.when === undefined || edge.when === "always" ? "" : typeof edge.when === "string" ? ` [${edge.when}]` : ` [verdict ${edge.when.verdict}]`;
    io.out(`  ${edge.from} → ${edge.to}${when}${edge.concurrency ? ` (up to ${edge.concurrency.max} at a time)` : ""}${edge.approval ? " (needs approval)" : ""}`);
  }
  for (const loop of doc.loops) {
    io.out(`Loop ${loop.id}: ${loop.members.join(", ")}; stops: ${loop.stops.map(describeStop).join(", ")}`);
    if (loop.bar) io.out(`  bar: ${loop.bar.acceptance}`);
  }
  if (doc.adaptation !== undefined) io.out(`Adaptation: ${doc.adaptation}`);

  io.out("");
  const sets = slots.map((s) => ` --set ${s.key}="…"`).join("");
  io.out(
    block.kind === "fragment"
      ? `Insert it: grooph template insert ${doc.id} --into <graph.grooph.json>${sets} --write`
      : `Use it: grooph template use ${doc.id} --name "<graph name>"${sets} --out <file>`,
  );
  return 0;
}

// ─── use ──────────────────────────────────────────────────────────────────

export type UseFlags = { name?: string; sets: string[]; out?: string; force?: boolean; registries: string[] };

export async function templateUse(io: Output, env: RegistryEnv, name: string, flags: UseFlags): Promise<number> {
  const architectureFound = architecture(env, name);
  if (architectureFound) {
    if (flags.sets.length) throw new RegistryError(`"${name}" is a net and has no slots. Omit --set.`);
    const net = architectureFound.template;
    const taken = new Set([...net.blocks, ...net.links, ...(net.paths ?? [])].map((item) => item.id));
    const id = uniqueId(slugify(flags.name ?? net.id, net.id), taken);
    const out = flags.out ?? (io.isTTY ? `${id}.grooph-net.json` : undefined);
    const text = canonicalizeNet({ ...net, id, name: flags.name ?? net.name, version: 1 });
    if (out === undefined) io.out(text.trimEnd());
    else {
      if (existsSync(resolve(out)) && !flags.force) throw new RegistryError(`${out} already exists. Pass --force to overwrite it.`);
      writeText(out, text);
      io.out(`wrote ${out} (net "${id}" from ${name}@${net.version}, built-in)`);
    }
    return 0;
  }
  const found = await resolveTemplate(name, env, flags.registries);
  if (found.doc.template?.kind === "fragment") {
    throw new RegistryError(`"${name}" is a fragment, not a whole graph; insert it into a graph: grooph template insert ${name} --into <file>`);
  }
  if (flags.out !== undefined && existsSync(resolve(flags.out)) && flags.force !== true) {
    throw new RegistryError(`${flags.out} already exists; pass --force to overwrite it`);
  }
  const doc = instantiate(found.doc, { name: flags.name ?? found.doc.template?.title ?? found.doc.name, values: parseSets(flags.sets) });
  // A person at a terminal gets a file; a pipe gets the document.
  const out = flags.out ?? (io.isTTY === true ? `${doc.id}.grooph.json` : undefined);
  if (flags.out === undefined && out !== undefined && existsSync(resolve(out)) && flags.force !== true) {
    throw new RegistryError(`${out} already exists; pass --force to overwrite it, or --out <file> to write elsewhere`);
  }
  const checked = checkWritable(doc);
  if ("schema" in checked) {
    io.err(`grooph: the graph made from "${name}" does not match the schema, so nothing was written:`);
    printIssues(io, checked.schema, out ?? name);
    return 1;
  }

  // With no --out the document is the output, so everything else goes to stderr.
  const info: Output = out === undefined ? { out: io.err, err: io.err } : io;
  if (out === undefined) process.stdout.write(canonicalize(checked.doc));
  else writeText(out, canonicalize(checked.doc));

  askForSlots(io, checked.doc, found.doc);
  printIssues(info, checked.issues, out ?? checked.doc.id);
  if (out !== undefined) {
    info.out(`wrote ${out} (graph "${checked.doc.id}" from ${found.doc.id}@${found.doc.version}, ${found.source})`);
    // A graph with a person's step, or with no harness, is a plan: the check for a package would answer with what is no fault of one.
    // A plan's last line is the plan. With a slot still unfilled, it says to fill it first: a plan with a blank in it
    // is written out with the blank. Anything else in the way is a fault of the graph, and the check lists it.
    const inTheWay = validate(checked.doc, { forExport: true }).filter((issue) => issue.severity === "error" && !A_PLAN_LACKS.includes(issue.code));
    if (!isPlan(checked.doc) || inTheWay.some((issue) => issue.code !== "E_UNFILLED_SLOT")) info.out(`next: grooph validate --complete ${out}`);
    else info.out(inTheWay.length > 0 ? `next: fill the slots named above, then grooph plan ${out}` : `next: grooph plan ${out}`);
  }
  return hasErrors(checked.issues) ? 1 : 0;
}

// ─── insert ───────────────────────────────────────────────────────────────

export type InsertFlags = { into: string; sets: string[]; prefix?: string; write?: boolean; registries: string[] };

export async function templateInsert(io: Output, env: RegistryEnv, name: string, flags: InsertFlags): Promise<number> {
  const host = parseGraphText(readText(flags.into));
  if (!host.doc) {
    io.err(`grooph: cannot insert into ${flags.into}: it does not match the schema`);
    printIssues(io, host.issues, flags.into);
    return 1;
  }
  const found = await resolveTemplate(name, env, flags.registries);
  const result = insertFragment(host.doc, found.doc, {
    values: parseSets(flags.sets),
    ...(flags.prefix !== undefined ? { prefix: flags.prefix } : {}),
  });
  const checked = checkWritable(result.doc);
  if ("schema" in checked) {
    io.err(`grooph: inserting "${name}" leaves ${flags.into} failing the schema, so it is unchanged:`);
    printIssues(io, checked.schema, flags.into);
    return 1;
  }

  const nodes = found.doc.nodes.length;
  const edges = found.doc.edges.length;
  io.out(`inserted ${found.doc.id}@${found.doc.version} (${found.source}): ${plural(nodes, "node")}, ${plural(edges, "edge")}, ${plural(found.doc.loops.length, "loop")}`);
  io.out("ids (template → graph):");
  for (const [from, to] of Object.entries(result.ids)) io.out(`  ${from} → ${to}${from === to ? "" : "   (renamed)"}`);

  const inserted = new Set(found.doc.nodes.map((n) => result.ids[n.id]!));
  const entries = entryNodeIds(indexGraph(checked.doc)).filter((id) => inserted.has(id));
  if (entries.length > 0) {
    io.out(
      `nothing leads into ${entries.map((id) => `"${id}"`).join(", ")} yet; connect it with grooph apply, e.g. [{"op": "connect", "from": "<node>", "to": "${entries[0]}"}]`,
    );
  }

  askForSlots(io, checked.doc, found.doc);
  printIssues(io, checked.issues, flags.into);
  if (flags.write === true) {
    writeText(flags.into, canonicalize(checked.doc));
    io.out(`wrote ${flags.into}`);
  } else {
    io.out(`${flags.into} not written (dry run — pass --write to save)`);
  }
  return hasErrors(checked.issues) ? 1 : 0;
}

// ─── save ─────────────────────────────────────────────────────────────────

export type SaveFlags = {
  id: string;
  title: string;
  summary: string;
  when: string;
  fragment?: boolean;
  nodes?: string[];
  to: "project" | "user";
  force?: boolean;
};

const registryDir = (env: RegistryEnv, to: "project" | "user"): string => (to === "user" ? env.userDir : projectDir(env));

export function templateSave(io: Output, env: RegistryEnv, file: string, flags: SaveFlags): number {
  const parsed = parseGraphText(readText(file));
  if (!parsed.doc) {
    io.err(`grooph: cannot save ${file} as a template: it does not match the schema`);
    printIssues(io, parsed.issues, file);
    return 1;
  }
  const template = extractTemplate(parsed.doc, {
    kind: flags.fragment === true ? "fragment" : "graph",
    ...(flags.nodes !== undefined ? { nodeIds: flags.nodes } : {}),
    meta: { id: flags.id, title: flags.title, summary: flags.summary, whenToUse: flags.when },
  });
  // A template is a shape to start from again: it is held to the rules about loops as they are written.
  const issues = validate(template, { loops: "errors" });
  if (hasErrors(issues)) {
    io.err(`grooph: not saved: the template would carry these errors`);
    printIssues(io, issues, flags.id);
    const kept = new Set(template.nodes.map((node) => node.id));
    for (const loop of parsed.doc.loops) {
      const outside = loop.members.filter((id) => !kept.has(id));
      if (outside.length > 0 && outside.length < loop.members.length) {
        io.err(`loop "${loop.id}" stayed behind: a loop comes along only with all its members; add ${outside.join(", ")} to --nodes`);
      }
    }
    return 1;
  }

  const saved = saveToRegistry(registryDir(env, flags.to), template, { force: flags.force === true, bump: true });
  const block = saved.doc.template!;
  printIssues(io, issues, flags.id);
  io.out(
    `saved ${saved.doc.id}@${saved.doc.version} (${block.kind}: ${plural(saved.doc.nodes.length, "node")}, ${plural(
      saved.doc.edges.length,
      "edge",
    )}, ${plural(saved.doc.loops.length, "loop")}) to ${saved.path}${saved.replaced ? ", replacing the previous version" : ""}`,
  );
  io.out(`profile (estimated from the graph; edit the template block if it reads wrong): ${profileText(block.profile)}`);
  for (const slot of block.slots ?? []) io.out(`slot {{${slot.key}}} carried over; give it a real question and example in the file`);
  io.out(
    block.kind === "fragment"
      ? `insert it: grooph template insert ${saved.doc.id} --into <graph.grooph.json> --write`
      : `use it: grooph template use ${saved.doc.id} --name "<graph name>" --out <file>`,
  );
  return 0;
}

// ─── add ──────────────────────────────────────────────────────────────────

export type AddFlags = { to: "project" | "user"; force?: boolean; registries: string[] };

export async function templateAdd(io: Output, env: RegistryEnv, nameOrUrl: string, flags: AddFlags): Promise<number> {
  const found = isUrl(nameOrUrl)
    ? await fetchTemplate(nameOrUrl, env)
    : await resolveRemote(nameOrUrl, flags.registries.length > 0 ? flags.registries : [env.defaultRegistry], env);
  const issues = validate(found.doc, { loops: "errors" });
  if (hasErrors(issues)) {
    io.err(`grooph: not added: ${found.location} carries errors`);
    printIssues(io, issues, found.doc.id);
    return 1;
  }
  const saved = saveToRegistry(registryDir(env, flags.to), found.doc, { force: flags.force === true });
  io.out(`added ${saved.doc.id}@${saved.doc.version} from ${found.location} to ${saved.path}${saved.replaced ? ", replacing the copy there" : ""}`);
  io.out(`it now resolves locally (${flags.to}), ahead of the built-in library: grooph template show ${saved.doc.id}`);
  return 0;
}
