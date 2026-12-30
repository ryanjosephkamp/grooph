/**
 * What a look draws: a graph or a net, sorted into a main line, the steps beside it, and the ways back.
 *
 * The other pictures draw a document as cards and arrows, one arrow for each edge. A look starts from what a reader asks
 * instead. What happens, in order? That is the main line, the longest way from a start to the end. What else can
 * happen? Those are side steps, set in the order beside the step that leads to them. Where does work go back to? Every
 * edge that is not the next one is kept as an exit of its step, in words, and exits to one place share one route.
 * No look needs a position from the document, so any graph that opens can be drawn in any of them.
 */
import type { Block, Link, Net } from "../../net/types.js";
import { BLOCK_FAMILY, BLOCK_LABEL } from "../../net/types.js";
import { isPersonStep } from "../../semantics.js";
import type { Graph, Id, Loop, Node, Stop } from "../../types.js";

export type Who = "agent" | "person" | "gate" | "check" | "merge" | "stop" | "end";
/** `next` goes on along the main line, `on` jumps ahead or aside, `back` returns to an earlier step. */
export type Exit = { edge: Id; to: Id; said: string; way: "next" | "on" | "back"; route: number };
export type Step = {
  id: Id;
  who: Who;
  /** what its kind is called, for a reader who asks */
  kind: string;
  name: string;
  line: string;
  /** an action that cannot be undone */
  warn: string;
  /** its place, as a reader would say it: 4 on the main line, 4a beside 4b, A off to the side */
  mark: string;
  side: boolean;
  /** which rows run at once: steps with one `rank` are side by side */
  rank: number;
  exits: Exit[];
};
/** A way that is not the next step. Every edge that leads to one place in one direction shares it. */
export type Route = { to: Id; from: Id[]; back: boolean; loop: number; track: number; lo: number; hi: number };
export type Round = { id: Id; name: string; members: Id[]; to: Id; limits: string; bar: string };
export type Scene = { title: string; goal: string; steps: Step[]; routes: Route[]; tracks: number; rounds: Round[]; note: string; full: string };

type Raw = { id: Id; who: Who; kind: string; name: string; line: string; warn?: string; good?: boolean };
type Line = { id: Id; from: Id; to: Id; said: string; back: boolean };

const plural = (n: number, one: string): string => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
/** Words as a reader should meet them: a template's `{{slot}}` is its name in brackets, and code marks are dropped. */
export const plain = (words: string): string => words.replace(/\{\{([a-z0-9-]+)\}\}/gi, (_, key: string) => `[${key.replaceAll("-", " ")}]`).replaceAll("`", "").replace(/\s+/g, " ").trim();

const KIND: Record<Who, string> = { agent: "Agent", person: "Person", gate: "Person decides", check: "Check", merge: "Merge", stop: "End", end: "Data" };

function rawNode(node: Node): Raw {
  const at = { id: node.id, name: plain(node.name || node.id) };
  switch (node.kind) {
    case "agent": {
      const person = isPersonStep(node);
      const custom = typeof node.role !== "string" ? node.role.custom : "";
      const role = typeof node.role === "string" ? node.role : "";
      const line = custom || [role.toLowerCase() === at.name.toLowerCase() ? "" : role, person ? "" : [node.model?.tier, node.model?.tier ? "model" : ""].filter(Boolean).join(" "), person || !node.effort ? "" : `${node.effort} effort`].filter(Boolean).join(", ");
      const who = person ? "person" : "agent";
      return { ...at, who, kind: KIND[who], line: plain(line), warn: (node.irreversible ?? []).length ? `Can’t be undone: ${node.irreversible!.join(", ")}` : "" };
    }
    case "human-gate":
      return { ...at, who: "gate", kind: KIND.gate, line: plain(node.options?.length ? listed(node.options, "or") : node.prompt) };
    case "check":
      return { ...at, who: "check", kind: KIND.check, line: plain(node.description ?? (node.check.run ? `Runs ${node.check.run}` : node.check.pass)) };
    case "merge":
      return { ...at, who: "merge", kind: KIND.merge, line: plain(node.strategy ?? (node.merges.length ? `Brings together ${listed(node.merges, "and")}` : "")) };
    case "stop":
      return { ...at, who: "stop", kind: KIND.stop, line: node.outcome === "halt" ? "Stops here" : "", good: node.outcome !== "halt" };
  }
}

const listed = (words: readonly string[], join: "and" | "or"): string => (words.length < 2 ? words.join("") : words.length === 2 ? words.join(` ${join} `) : `${words.slice(0, -1).join(", ")}, ${join} ${words[words.length - 1]!}`);

/** A loop's stops as a reader would say them: "up to 4 rounds, or 10 dispatches". */
function limitsOf(stops: readonly Stop[]): string {
  const said = stops.flatMap((stop): string[] => {
    switch (stop.kind) {
      case "max-iterations": return [plural(stop.n, "round")];
      case "budget": return [stop.measure === "usd" ? `$${stop.limit}` : plural(stop.limit, stop.measure.replace(/s$/, ""))];
      case "diminishing-returns": return [`${plural(stop.rounds, "round")} with no gain`];
      case "evidence-invalid": return [`${plural(stop.rounds, "round")} of bad evidence`];
      default: return [];
    }
  });
  if (said.length) return `up to ${listed(said, "or")}`;
  return stops.some((s) => s.kind === "human") ? "until a person says stop" : "";
}

/** A graph as a scene. */
export function sceneOf(doc: Graph): Scene {
  const back = new Map<Id, number>();
  doc.loops.forEach((loop, i) => loop.back.forEach((id) => back.has(id) || back.set(id, i)));
  const rounds = doc.loops.map((loop: Loop): Round => {
    const to = doc.edges.find((e) => loop.back.includes(e.id))?.to ?? loop.members[0]!;
    return { id: loop.id, name: plain(loop.name || loop.id), members: loop.members, to, limits: limitsOf(loop.stops), bar: loop.bar ? plain(loop.bar.name) : "" };
  });
  const lines = doc.edges.map((e): Line => {
    const when = e.when ?? "always";
    const said = typeof when === "object" ? when.verdict : when === "always" ? (e.label ?? "") : when;
    return { id: e.id, from: e.from, to: e.to, said: plain([said, e.approval ? "once a person approves" : ""].filter(Boolean).join(", ")), back: back.has(e.id) };
  });
  const count = (kind: string, n: number): string[] => (n ? [plural(n, kind)] : []);
  const people = doc.nodes.filter((n) => isPersonStep(n)).length;
  const note = [...count("agent", doc.nodes.filter((n) => n.kind === "agent").length - people), ...count("check", doc.nodes.filter((n) => n.kind === "check").length), ...count("decision", doc.nodes.filter((n) => n.kind === "human-gate").length).map((s) => `${s} by a person`), ...count("loop", doc.loops.length)].join(", ");
  return arrange(plain(doc.name || doc.id), plain(doc.goal ?? doc.description ?? ""), doc.nodes.map(rawNode), lines, rounds, note, (id) => back.get(id));
}

/** A net as a scene: its outermost blocks, with what is inside one said in a line. */
export function sceneOfNet(net: Net): Scene {
  const byId = new Map(net.blocks.map((b) => [b.id, b]));
  const top = (id: Id): Id => {
    let block: Block | undefined = byId.get(id);
    while (block?.parent && byId.has(block.parent)) block = byId.get(block.parent);
    return block?.id ?? id;
  };
  const who = (block: Block): Who => {
    const family = typeof block.kind === "string" ? BLOCK_FAMILY[block.kind] : "plain";
    if (family === "ends" || block.kind === "dataset" || block.kind === "store") return "end";
    if (family === "join" || family === "shape" || family === "math") return "merge";
    if (family === "sampling" || block.kind === "loss" || block.kind === "metric" || block.kind === "retriever") return "check";
    return "agent";
  };
  const blocks = net.blocks.filter((b) => !b.parent);
  const nodes = blocks.map((b): Raw => {
    const inside = net.blocks.filter((o) => o.parent && o.id !== b.id && top(o.id) === b.id).length;
    const label = typeof b.kind === "string" ? BLOCK_LABEL[b.kind] : b.kind.custom;
    const name = plain(b.name ?? label);
    const params = Object.entries(b.params ?? {}).map(([k, v]) => `${k} = ${v}`);
    const line = [...params, inside ? `${plural(inside, "block")} inside` : "", b.repeat ? `repeated ${b.repeat} times` : "", b.weights ? `shared weights: ${b.weights}` : "", b.frozen ? "frozen" : ""].filter(Boolean).join(", ");
    return { id: b.id, who: who(b), kind: label, name, line: line || (b.note ? plain(b.note) : "") };
  });
  const seen = new Set<string>();
  const lines = net.links.flatMap((l: Link): Line[] => {
    const [from, to] = [top(l.from), top(l.to)];
    const key = `${from}>${to}>${l.label ?? ""}`;
    if (from === to || seen.has(key)) return [];
    seen.add(key);
    return [{ id: l.id, from, to, said: plain([l.label, l.shape].filter(Boolean).join(", ")), back: l.back === true }];
  });
  const note = [plural(blocks.length, "block"), net.sources?.[0] ? `after ${[net.sources[0].authors ?? net.sources[0].title, net.sources[0].year].filter(Boolean).join(", ")}` : ""].filter(Boolean).join(", ");
  return arrange(plain(net.name || net.id), plain(net.description ?? "").split(/(?<=\.)\s/)[0] ?? "", nodes, lines, [], note, () => undefined);
}

function arrange(title: string, goal: string, written: Raw[], given: Line[], rounds: Round[], note: string, loopOf: (edge: Id) => number | undefined): Scene {
  // A document with no steps yet still has a picture, and it says so.
  const nodes: Raw[] = written.length ? written : [{ id: "none", who: "stop", kind: KIND.stop, name: "No steps yet", line: "" }];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lines = given.filter((l) => byId.has(l.from) && byId.has(l.to)).map((l) => ({ ...l, back: l.back || l.from === l.to }));

  // Whatever still goes round with the loops' own back edges out is turned at the edge that closes it.
  const out = new Map<Id, Line[]>(nodes.map((n) => [n.id, []]));
  for (const l of lines) out.get(l.from)!.push(l);
  const state = new Map<Id, 1 | 2>();
  const visit = (id: Id): void => {
    const stack: { id: Id; i: number }[] = [{ id, i: 0 }];
    state.set(id, 1);
    while (stack.length) {
      const here = stack[stack.length - 1]!;
      const line = out.get(here.id)![here.i++];
      if (!line) {
        state.set(here.id, 2);
        stack.pop();
      } else if (!line.back) {
        if (state.get(line.to) === 1) line.back = true;
        else if (!state.has(line.to)) {
          state.set(line.to, 1);
          stack.push({ id: line.to, i: 0 });
        }
      }
    }
  };
  const led = new Set(lines.filter((l) => !l.back).map((l) => l.to));
  for (const n of [...nodes.filter((m) => !led.has(m.id)), ...nodes]) if (!state.has(n.id)) visit(n.id);

  const ahead = lines.filter((l) => !l.back);
  const after = (id: Id): Id[] => ahead.filter((l) => l.from === id).map((l) => l.to);
  const before = (id: Id): Id[] => ahead.filter((l) => l.to === id).map((l) => l.from);

  // Steps with the same steps before them and the same after are one moment: they run side by side.
  const key = (id: Id): string => `${[...new Set(before(id))].sort().join(",")}>${[...new Set(after(id))].sort().join(",")}`;
  const same = new Map<string, Id[]>();
  for (const n of nodes) if (n.who !== "stop" && after(n.id).length) (same.get(key(n.id)) ?? same.set(key(n.id), []).get(key(n.id))!).push(n.id);
  const team = new Map<Id, Id[]>();
  for (const ids of same.values()) if (ids.length > 1) for (const id of ids) team.set(id, ids);
  const lead = (id: Id): Id => team.get(id)?.[0] ?? id;

  // The main line: the longest way through, and of two as long, the one that ends well, then the one written first.
  const best = new Map<Id, { score: number; next?: Id }>();
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const reach = (id: Id): { score: number; next?: Id } => {
    const known = best.get(id);
    if (known) return known;
    best.set(id, { score: 0 }); // a guard: there is no cycle left to meet
    let found: { score: number; next?: Id } = { score: byId.get(id)!.good ? 1.5 : byId.get(id)!.who === "stop" ? 0.5 : 1 };
    for (const l of ahead.filter((x) => x.from === id)) {
      const next = lead(l.to);
      const score = reach(next).score + 1 - (/^(fail|no|stop|reject)/i.test(l.said) ? 0.4 : 0);
      if (score > found.score + 1e-9) found = { score, next };
    }
    best.set(id, found);
    return found;
  };
  const starts = nodes.filter((n) => before(n.id).length === 0 && lead(n.id) === n.id);
  const first = (starts.length ? starts : nodes).map((n) => n.id).sort((a, b) => reach(b).score - reach(a).score || order.get(a)! - order.get(b)!)[0];
  const main: Id[] = [];
  for (let id: Id | undefined = first; id !== undefined && !main.includes(id); id = reach(id).next) main.push(id);

  // The rest, each beside the step it follows; one that nothing leads to, before the first step it feeds.
  const rows: { ids: Id[]; side: boolean }[] = main.map((id) => ({ ids: team.get(id) ?? [id], side: false }));
  const placed = new Set(rows.flatMap((r) => r.ids));
  const rowOf = (id: Id): number => rows.findIndex((r) => r.ids.includes(id));
  const waiting = nodes.filter((n) => !placed.has(n.id) && lead(n.id) === n.id).map((n) => n.id);
  const feeds = (id: Id): number => {
    const seen = new Set<Id>([id]);
    let least = Infinity;
    for (const x of seen) for (const y of after(x)) {
      if (placed.has(y)) least = Math.min(least, rowOf(y));
      else seen.add(y);
    }
    return least;
  };
  while (waiting.length) {
    const ready = waiting.findIndex((id) => before(id).every((p) => placed.has(p) || !waiting.includes(lead(p))));
    const id = waiting.splice(Math.max(0, ready), 1)[0]!;
    const from = before(id).filter((p) => placed.has(p)).map(rowOf);
    const to = feeds(id);
    const at = from.length ? Math.max(...from) + 1 : to < Infinity ? to : rows.length;
    // After what is already beside that step, so two asides stay in the order they were written.
    let spot = at;
    if (from.length) while (rows[spot]?.side && spot < to && !rows[spot]!.ids.some((o) => ahead.some((l) => l.from === id && l.to === o))) spot++;
    rows.splice(spot, 0, { ids: team.get(id) ?? [id], side: true });
    for (const one of team.get(id) ?? [id]) placed.add(one);
  }

  // Marks: the main line is counted, steps side by side share a number, and side steps are lettered.
  let n = 0;
  let s = 0;
  const steps: Step[] = rows.flatMap((row, rank) => {
    const base = row.side ? letter(s++) : `${++n}`;
    return row.ids.map((id, i): Step => {
      const raw = byId.get(id)!;
      return { id, who: raw.who, kind: raw.kind, name: raw.name, line: raw.line, warn: raw.warn ?? "", mark: row.ids.length > 1 ? `${base}${row.side ? i + 1 : letter(i).toLowerCase()}` : base, side: row.side, rank, exits: [] };
    });
  });
  const at = new Map(steps.map((step, i) => [step.id, i]));

  // The next step's edges run on the main line; every other edge takes a route, one for each place it leads to.
  const mains = rows.filter((r) => !r.side);
  const onward = new Set(mains.flatMap((r, i) => r.ids.flatMap((a) => (mains[i + 1]?.ids ?? []).map((b) => `${a}>${b}`))));
  const routes: Route[] = [];
  for (const l of lines) {
    const from = steps[at.get(l.from)!]!;
    const up = at.get(l.to)! <= at.get(l.from)!;
    if (!l.back && onward.has(`${l.from}>${l.to}`)) {
      if (!from.exits.some((e) => e.way === "next" && e.said === l.said)) from.exits.push({ edge: l.id, to: l.to, said: l.said, way: "next", route: -1 });
      continue;
    }
    const loop = loopOf(l.id) ?? -1;
    let route = routes.findIndex((r) => r.to === l.to && r.back === up);
    if (route < 0) route = routes.push({ to: l.to, from: [], back: up, loop, track: 0, lo: 0, hi: 0 }) - 1;
    const it = routes[route]!;
    if (it.loop < 0) it.loop = loop;
    if (!it.from.includes(l.from)) it.from.push(l.from);
    from.exits.push({ edge: l.id, to: l.to, said: l.said, way: up ? "back" : "on", route });
  }
  for (const step of steps) if (step.who === "gate" && step.exits.length > 1 && step.exits.every((e) => e.said && !/^(pass|fail)$/.test(e.said))) step.line = "";
  for (const step of steps) step.exits.sort((a, b) => ["next", "on", "back"].indexOf(a.way) - ["next", "on", "back"].indexOf(b.way));

  // Tracks: a short route runs inside a long one, and two that overlap never share.
  for (const r of routes) {
    const all = [r.to, ...r.from].map((id) => at.get(id)!);
    r.lo = Math.min(...all);
    r.hi = Math.max(...all);
  }
  const taken: Route[][] = [];
  for (const r of [...routes].sort((a, b) => a.hi - a.lo - (b.hi - b.lo) || a.lo - b.lo)) {
    let t = 0;
    while (taken[t]?.some((o) => r.lo <= o.hi && o.lo <= r.hi)) t++;
    (taken[t] ??= []).push(r);
    r.track = t;
  }

  const name = (id: Id): string => byId.get(id)?.name ?? id;
  const full = [
    goal,
    ...steps.map((x) => `${x.mark}. ${x.name} (${x.kind})${x.line ? `: ${x.line}` : ""}.${x.warn ? ` ${x.warn}.` : ""}${x.exits.filter((e) => e.said || e.way !== "next").map((e) => ` ${e.said ? `${e.said}: ` : ""}${e.way === "back" ? "back to" : "to"} ${name(e.to)}.`).join("")}`),
    ...rounds.map((r) => `Loop, ${r.name}: ${[r.members.map(name).join(", "), r.bar ? `passes on ${r.bar}` : "", r.limits].filter(Boolean).join("; ")}.`),
  ].filter(Boolean).join(" ");
  return { title, goal, steps, routes, tracks: taken.length, rounds, note, full };
}

const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26));
