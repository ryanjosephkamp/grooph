/**
 * The short overview (`grooph --help`), the help of the commands that had none, and the
 * "did you mean" for a mistyped command. The longer pages live beside their commands.
 */

export const overview = (version: string): string => `grooph ${version}: draw workflow diagrams, check them, and share them. It never runs an agent.

Usage: grooph <command> [options]      grooph help <command> for one command in full

Start
  new          make an empty graph document
  template     list, show, and use patterns, plans, and net architectures
  sub          place a template inside a graph as one box, and keep it current
  apply        change a graph or net with a list of JSON ops
  pick         write one candidate of a proposal set out as a graph
  import       read Mermaid text into a graph document

Check
  validate     check a graph, operation map, or net and say what to fix
  explain      what a graph's brakes are: rounds, budgets, gates, worst case
  shape        counts and brakes at a glance
  canonicalize print or rewrite a document in canonical form

See
  plan         a plan for people to follow: PLAN.md, the picture and the document
  image        a picture of a graph, map, or net as SVG or PNG
  outline      the whole document as Markdown to read
  page         one offline HTML file with a viewer
  glyph        the small wordless picture of a graph's shape
  mermaid      Mermaid text: a flowchart, or an agentflow (beta)

Share
  share        put a graph, set, run, map, or net in a link
  embed        one line of HTML that shows a graph on any page

Experimental
  watch        serve the app and the live sessions to this machine's browser
  hooks        install the event hook (it records and never steers)
  sessions     what the hook has seen
  events       push or inspect recorded events
  mcp          an MCP server for an agent to call

First time? https://ryanjosephkamp.github.io/grooph/docs/quickstart/   grooph --version prints the version.`;

/** Commands the overview lists, for the "did you mean" and the unknown-command check. */
export const COMMANDS = [
  "new", "template", "sub", "apply", "pick", "import", "validate", "explain", "shape", "canonicalize",
  "plan", "image", "outline", "page", "glyph", "mermaid", "share", "embed", "watch", "hooks", "sessions", "events", "mcp",
] as const;

/**
 * What grooph had through 0.4.1 and has no longer (it draws workflows and watches them, and does not
 * direct a session). Each answers with one line and exit code 1, has no help page, and is never a "did you mean".
 */
export const GONE: readonly string[] = ["export", "adopt", "runs"];
export const gone = (command: string): string =>
  `grooph: ${command} is no longer part of grooph, which draws workflows and no longer directs a session. Versions through 0.4.1 on npm have it, and the repository keeps it as a lab (lab/README.md: grooph-lab ${command}).`;
/** `grooph watch <folder>`: the one part of a command that stays which left. A folder was a run's, a graph's, or a project's whose newest run was followed. */
export const WATCH_GONE =
  "grooph: watch no longer takes a folder: a folder named a run to follow, and grooph no longer directs a session, so it has no run to follow. Versions through 0.4.1 on npm do, and the repository keeps that as a lab (lab/README.md: grooph-lab watch <run dir>). With no folder, grooph watch serves the sessions the event hook has seen in the project it is started in; --events <folder> adds another project's.";

/** Edit distance with transposition counted as one edit. */
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j += 1) d[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/** The nearest command to what was typed, when one is close enough to be a typo. */
export function nearestCommand(typed: string, commands: readonly string[] = COMMANDS): string | undefined {
  const lower = typed.toLowerCase();
  let best: { name: string; score: number } | undefined;
  for (const name of commands) {
    // A prefix of a command ("valid") is as good as a one-edit typo.
    const score = name.startsWith(lower) && lower.length >= 3 ? 1 : distance(lower, name);
    if (best === undefined || score < best.score) best = { name, score };
  }
  const limit = Math.max(1, Math.floor(typed.length / 3));
  return best !== undefined && best.score <= limit ? best.name : undefined;
}

export const NEW_HELP = `grooph new --name <name> [--goal <goal>] [--target <harness>] [--out <file>] [--force]

Make a minimal graph document: the id is the name's slug, no nodes yet.
At a terminal it writes <id>.grooph.json here; piped, or with --out, it prints or writes
where you say. It never overwrites a file without --force.

Example
  grooph new --name "Fix the flaky test" --target claude-code`;

export const APPLY_HELP = `grooph apply <file> --ops <ops.json | -> [--write] [--complete] [--loops] [--json]

grooph apply <net> <ops.json> [--write] [--json]

For a net, give the file of operations directly or with --ops. See docs/nets.md §5.
An error leaves the net unchanged. Use --write to save the result.

Apply a JSON list of document operations ({"op": "addNode", ...}; the list is in
packages/core/README.md), read from a file or from stdin with --ops -. All or nothing: an op
that cannot apply is named and nothing is written. Prints the resulting issues; --write saves
the result in canonical form (never one that fails the schema). Exits 1 while errors remain.
--complete and --loops check the result as grooph validate does with them.

The graph a package keeps (.grooph/<id>/graph.grooph.json) is not written by apply, or by any
command of grooph's: what placed the package compares the next graph with it. Work on a copy of
your own, .grooph/graphs/<id>.grooph.json by habit.

Example
  echo '[{"op":"addNode","kind":"agent","name":"Builder"}]' | grooph apply g.grooph.json --ops - --write`;

export const VALIDATE_HELP = `grooph validate <file> [--complete] [--loops] [--json]

Check a document against the schema and the rules in docs/graph-ir.md §3; docs/rules.md lists
every code with an example. Exits 1 when there are errors. --complete also checks that the
document is finished: every {{slot}} filled (E_UNFILLED_SLOT), a goal (E_NO_GOAL), and a graph
rather than a template (E_IS_TEMPLATE); and, for a package for a harness, which is experimental,
a harness grooph has a compiler for (E_NO_TARGET) and no person's step (E_PERSON_STEP_NOT_COMPILED),
which a plan may keep. --for-export is its old name, and still works. --loops adds the advice
about loops and stops: six rules on whether each loop can end and is judged against something
that can be read, given as warnings and never as errors. --json prints the issue list as JSON. A proposal set is not a graph (grooph share checks one). An operation map
(*.grooph-map.json) has its own rules in docs/operation-map.md §3. A net (*.grooph-net.json)
has its own checks in docs/nets.md §3.

Example
  grooph validate --complete flaky.grooph.json`;

export const CANONICALIZE_HELP = `grooph canonicalize <file> [--write]

Print the graph, map, or net in canonical form, or rewrite the file with --write.
See docs/graph-ir.md §7 and docs/nets.md §4.

Example
  grooph canonicalize g.grooph.json --write`;

export const EXPLAIN_HELP = `grooph explain <file> [--json]

Say in plain words what a graph's brakes are: for each loop, how many rounds at most, its budget and
what happens at each stop; every human gate and what it guards; and the worst case in one line.
It adds no rule: it reads what the validator reads. --json gives the same as data.

Example
  grooph explain flaky.grooph.json`;
