# Nets: machine-learning architectures and pipelines in grooph

grooph draws two kinds of document today. A **graph** (`.grooph.json`, [graph-ir.md](docs/graph-ir.md)) is one session: agents, people's steps, checks, gates, loops, and the stops on those loops. An **operation map** (`.grooph-map.json`, [operation-map.md](docs/operation-map.md)) is one level up: sessions in lanes and the handoffs between them.

Neither fits a neural network. A Transformer layer has no agents, no gates, and no stops; what it has is blocks of known kinds (attention, normalization, a feed-forward network), tensors of known shapes flowing between them, residual connections that jump over a block, a stack repeated N times, and blocks that are themselves small networks. A training pipeline adds a dataset, a loss, and an optimizer whose update goes back into the model. The figures in papers such as "Attention Is All You Need" are graphs of exactly this kind.

This document adds a third kind, the **net**: a model or a pipeline drawn as blocks and the data that flows between them. It follows the operation map's pattern: its own schema, its own checks, its own picture and Mermaid text, and the same canonical form, share links, themes, and commands. Nothing in a graph or a map changes.

## What exists, and what a net reuses

| Part | Today | For a net |
|---|---|---|
| Schema | A small DSL (`packages/core/src/schema/dsl.ts`) gives each document a runtime check, a published JSON Schema, and a canonical key order. | `schema/net.ts` declares the net once with the same DSL; `schema/grooph-net-0.schema.json` is generated from it. |
| Parsing and checks | `parse.ts` and `validate.ts` for graphs; `map.ts` for maps, with its own codes, one fixture per code, and the same `{ code, severity, message, at }` issue shape. | `net/validate.ts`, with its own codes and a passing and a failing fixture for each under `fixtures/nets/`. |
| Canonical form | Two-space JSON, keys in type order, deterministic and idempotent. | The same, from the net schema. |
| Edits | Typed operations (`addNode`, `connect`, and the rest) shared by the canvas, `grooph apply`, and the MCP server. | `net/ops.ts`: typed net operations, used by the app's editor and by `grooph apply`. |
| Layout | `layout.ts`: top to bottom, back edges left out of the ranking, ties broken by document order. | `net/layout.ts`: the same idea, with nesting, repeat frames, a choice of direction, and hints for hand-shaped figures such as the U-Net's U. |
| Pictures | `picture/` draws deterministic SVG (same document and theme, same bytes) in six themes, light and dark; `grooph image` writes PNG through resvg. | `net/picture.ts` draws a net in the same themes; PNG comes the same way. |
| Mermaid | `mermaid.ts` writes a flowchart; `mermaid-read.ts` reads one back. | `net/mermaid.ts` writes a flowchart with a subgraph per nested block and a class per block family. |
| Sharing | `share.ts` wraps a document in an envelope, `{ v, kind: "graph" | "map" | …, doc }`, compressed into a link. | A new envelope kind, `"net"`. |
| On a page | `grooph/browser` (`render`, `mount`, `drawAll`) tells a graph from a map by its first key. | It also knows `groophNet`. |
| Obsidian | The plugin (its own repository) calls `render` from the published package on each `grooph` code block. | A code block holding a net draws once the plugin is built against a package that has nets. The plugin needs no change of its own for the default drawing. |
| Web app | Graphs open in the editor (`#/g/<key>`), a React Flow canvas; maps open read-only from a link or an import (`MapView`). | A net opens in a net editor of its own (`#/n/<key>`) and read-only from a link, with Keep to save it. |

## The document

A net is JSON in canonical form, in a file named `<name>.grooph-net.json`. TypeScript notation; `?` marks an optional field. Ids are kebab-case and unique across the net, its blocks, its links, and its paths.

```ts
type Net = {
  groophNet: 0;                   // schema version; a graph carries `grooph`, a map `groophMap`
  id: Id;
  name: string;
  version: number;
  description?: string;
  sources?: Source[];             // the papers or pages it is drawn from
  flow?: "down" | "up" | "right"; // which way data moves in the picture; default "down"
  symbols?: NetSymbol[];          // names used in shapes and repeats: N, d_model, h
  paths?: NetPath[];              // named routes through the net: training and inference, indexing and querying
  blocks: Block[];
  links: Link[];
};

type Source = { title: string; authors?: string; year?: number; url?: string; figure?: string };

type NetSymbol = { name: string; value?: string; meaning?: string };   // { name: "d_model", value: "512", meaning: "width of each token's vector" }

type NetPath = { id: Id; name: string; description?: string };        // { id: "train", name: "Training" }
```

### Blocks

```ts
type Block = {
  id: Id;
  kind: BlockKind | { custom: string };
  name?: string;                  // what the picture says; default: the kind's own name
  parent?: Id;                    // the block this one sits inside
  repeat?: number | string;       // drawn "× N": a count, or a symbol's name
  collapsed?: boolean;            // a block with insides drawn shut, as one box; default false
  params?: Record<string, string | number | boolean>;   // heads: 8, kernel: "3 × 3", stride: 2, masked: true
  paths?: Id[];                   // the paths it is on; absent means every path
  note?: string;                  // one line for a reader
  place?: { rank?: number; lane?: number };              // a layout hint (see "Layout")
};
```

**Nesting.** A block with other blocks naming it as `parent` has insides. "Multi-head attention" holds linear projections, scaled dot-product attention, a concatenation, and an output projection; "scaled dot-product attention" in turn holds a matrix product, a scale, an optional mask, a softmax, and a second product. `parent` makes nesting a tree by construction: a block sits inside at most one other. A block with insides can still have a `kind` (`attention`), which says what it is when drawn shut.

**Drawn open or shut.** A block with insides is drawn open, its insides in a frame under its name, unless `collapsed` is true. Shut, it is one box that says how many blocks it holds. A link that crosses its edge ends at the box while it is shut, and at the block inside while it is open, the way a subgrooph's entries and exits are drawn. `grooph image --open <id> | all` and `--close <id> | all` override the document for one picture, and in the app a tap opens or shuts a box in place.

**Repeats.** `repeat` on a block draws it as a stack: an open block's frame gets the "N ×" label beside it, as in the Transformer figure, and a shut or leaf block is drawn with a stacked edge and "× N". A string names a symbol, so the legend can say N = 6. A repeat is a drawing of a stack, not N copies in the document; links into and out of it mean "into each copy" the way a paper's figure does.

**Block kinds.** Each kind belongs to a family, and each family has its own hue in every theme, so a reader learns the colors once. The default name is what the picture says when `name` is absent.

| Family | Kinds | Drawn as |
|---|---|---|
| Ends | `input`, `output` | Text with no box, as papers label "Inputs" and "Output probabilities" |
| Embedding | `embedding`, `positional-encoding` | Box; the positional encoding as a small circle with a wave, joined by an add |
| Attention | `attention` (params: `heads`, `masked`, `cross`) | Box |
| Dense | `feed-forward`, `linear` | Box |
| Normalization | `norm` (param `type`: `layer`, `batch`, `group`, `rms`) | Box |
| Activation | `activation` (param `fn`), `softmax`, `dropout` | Box, lower than the rest |
| Convolution | `conv` (params: `kernel`, `stride`, `padding`, `channels`, `transposed`), `pool` (param `op`: `max`, `avg`, `global-avg`), `upsample` | Box |
| Join | `add`, `concat`, `multiply` | A circle: ⊕, ‖, ⊗ |
| Shape | `reshape` (flatten, split into heads, merge heads) | Box, lower than the rest |
| Math | `op` (a named step: MatMul, Scale, Mask) | Box, lower than the rest |
| Sampling | `sample` (reparameterization, noise), `scheduler` (a diffusion step's update) | Box |
| Pipeline | `dataset`, `preprocess`, `model`, `loss`, `optimizer`, `metric`, `store` (an index or a checkpoint), `retriever`, `prompt` | Box with a corner mark per kind |
| Plain | `block` (a group with no kind of its own, such as "Encoder layer"), `{ custom }` | Box |

A custom kind is one line of text and draws in the plain family. Params are free: the picture prints them in a short line under the name (`h = 8 · d_model = 512`), in document order, and the checks read only the ones named below.

### Links

```ts
type Link = {
  id: Id;
  from: Id; to: Id;               // block ids
  shape?: string;                 // the tensor's shape as text: "B × n × d_model", "64 × 56 × 56"
  label?: string;                 // what it carries, near the arrowhead: "Q", "K, V", "ε"
  role?: "data" | "skip" | "condition" | "gradient" | "update";   // default "data"
  back?: boolean;                 // returns to an earlier block: a sampling loop, an optimizer's step
  paths?: Id[];
  note?: string;
};
```

- **`skip`** is a residual or skip connection. It is routed beside the blocks it jumps over and joins at its `add` or `concat`, as papers draw it. The U-Net's "copy and crop" is a `skip` into a `concat`.
- **`condition`** carries what a block is conditioned on but does not transform: the timestep into a denoiser, a class label, retrieved passages into a prompt.
- **`gradient`** and **`update`** belong to training pipelines: the loss's gradient flowing back, and the optimizer's change to the weights. Both are drawn dashed.
- **`back`** marks the link that closes a loop. The layout leaves it out of the ranking and draws it in the margin with its label, such as "t = T … 1".

### Paths

A path names one route through the net. A block or link with `paths` is on only those; one without is on every path. The training path of a VAE runs the encoder, the sample, the decoder, and the loss; its generation path starts at a sample from the prior and runs only the decoder. A RAG pipeline has an indexing path and a query path. The picture draws every path at once and tags each block that is on only some of them with those paths' names; `grooph image --path <id>` and the app's path chips fade what is not on the chosen path, so the route stands out and its context stays in view.

### Symbols and sources

`symbols` lists the names that shapes and repeats use, with a value and a meaning, and the picture prints them as a legend under the drawing (N = 6 layers · d_model = 512 · h = 8 heads). `sources` names the papers a net is drawn from, and the picture's last line credits the first: "After Vaswani et al., 2017, Figure 1." A net drawn from a paper is a new drawing of the architecture the paper describes, not a copy of its figure.

## Checks

The same issue shape as graphs and maps, so the app's issue list and the command line's printer serve all three. Codes are stable; each has a failing fixture under `fixtures/nets/invalid/<CODE>/` and is tested.

| Code | Rule |
|---|---|
| `E_SCHEMA` | The document fails the net schema. |
| `E_DUPLICATE_ID` | An id appears twice. |
| `E_DANGLING_REF` | A link's `from` or `to`, a block's `parent`, or a `paths` entry names nothing. |
| `E_NEST_CYCLE` | A block is inside itself, directly or through others. |
| `W_CYCLE_NOT_MARKED` | A cycle of links has no link marked `back`. The layout breaks it anyway; the warning names the cycle's blocks. |
| `W_JOIN_ONE_INPUT` | An `add`, `concat`, or `multiply` has fewer than two links in. |
| `W_ADD_SHAPES_DIFFER` | Two links into an `add` or `multiply` both give a `shape`, and the shapes differ (compared ignoring spaces and the multiplication sign's spelling: `×`, `x`, `*`, `,`). |
| `W_KEEPS_SHAPE_CHANGED` | A `norm`, `activation`, `dropout`, or `softmax` has one link in and one out, both with a `shape`, and they differ. These kinds keep their input's shape. |
| `W_ISOLATED_BLOCK` | A block with no insides has no links. |
| `W_REPEAT_UNDEFINED` | A `repeat` names a symbol the net does not list. |
| `W_PATH_EMPTY` | A path that no block is on. |
| `W_UNKNOWN_KEY` | A key the schema does not know: kept, not read. |
| `W_DOC_TOO_LARGE` | The canonical form is over the size meant to be rewritten in one pass, as for graphs. |

Shape checks read shapes as text and never compute them. Inferring shapes through a net (a convolution's output size from its kernel, stride, and padding) is a later step, and it would raise its own codes.

## Layout

`net/layout.ts` places blocks in ranks along the net's `flow`, the way `layout.ts` places a graph's nodes:

1. **Ranks.** Leave out `back` links, take a longest path from the blocks with no way in, and break any cycle left by depth-first order. Document order breaks every tie, so the app, the command line, and a written page agree.
2. **Nesting.** Lay out each open block's insides first, as a net of their own, and place the result as one box in its parent's ranks. A shut block is one box.
3. **Lanes.** Order each rank to keep links short (a barycenter pass, two sweeps, ties by document order). Parallel branches, such as the encoder and decoder stacks or the Q, K, and V projections, sit side by side.
4. **Hints.** `place.rank` and `place.lane` pin a block to a rank or a lane among its siblings. The U-Net uses them to draw its contracting path down the left, its expanding path up the right, and its skip connections across, so it looks like the figure readers know.
5. **Links.** Ordinary links run between ranks; `skip` links run beside the blocks they jump; `back` links run in the margin.

`flow` is `down` (the default, and what reads best on a phone), `up` (as the Transformer and ResNet figures draw data rising), or `right` (as pipelines are often drawn). In the phone layout, a `right` net is drawn `down`, so its picture fits 400 units across. Everything in the layout is deterministic, and pictures are golden-tested.

## Picture

`netPicture(net, { theme, open, close, path, layout })` returns SVG, deterministic, in every picture theme, light and dark:

- Blocks are rounded boxes in their family's hue with the name and, under it, the params line in the mono face; joins are circles; ends are plain text.
- An open block is a frame with its name at the top and "N ×" beside it when it repeats; a shut block is a box with a fold mark and "6 inside".
- A link's `label` sits near its arrowhead, and its `shape` beside its middle in the mono face; `skip` links are solid and routed beside, `condition` links dotted, `gradient` and `update` links dashed, and `back` links in the margin with their label.
- Under the drawing: the path tags' key (when the net has paths), the symbols legend, and the source credit.
- The SVG carries a title and a description (the outline in words), for screen readers and for search on a page.

`netOutline(net)` gives the same net as indented text: each block with its kind, params, repeat, and the shapes of its links in and out. It is the picture's description, a plain-text export, and what a reader with a screen reader hears.

## Mermaid

`netMermaid(net)` writes a Mermaid flowchart: `TB`, `BT`, or `LR` from `flow`; a subgraph for each open block with insides, titled with its repeat ("Encoder layer × N"); node shapes by family (circles for joins, stadiums for ends); a `classDef` for each family, so the colors carry over; link labels from `label` and `shape`; `skip` links thick (`==>`), `condition` links dotted, and `back` links dotted with their label. A header comment names the net and says that params, paths, and symbols live only in the document. Reading a net back from Mermaid is a later step (see "Seams").

## Commands

The net is a document like the others, so the commands that take a graph or a map take a net, and tell them apart by the first key:

- `grooph validate x.grooph-net.json`, `grooph canonicalize`, `grooph outline`, and `grooph share` work as for a map.
- `grooph image x.grooph-net.json --out x.svg | x.png [--theme] [--scale] [--open <id> | all] [--close <id> | all] [--path <id>]`.
- `grooph mermaid x.grooph-net.json`.
- `grooph apply x.grooph-net.json ops.json` takes net operations.
- `grooph template list` shows the architectures in a section of their own, and `grooph template use transformer --out t.grooph-net.json` writes one with a fresh id. Architectures have no slots: they are finished nets to start from.

## Operations

`net/ops.ts` gives the editor and `grooph apply` one vocabulary, as graphs have: `addBlock`, `removeBlock` (with its insides and its links), `setBlock` (a patch of its fields), `nest` and `unnest` (set or clear `parent`), `connect`, `removeLink`, `setLink`, `addPath`, `removePath`, `setSymbol`, `removeSymbol`, and `setNet` (name, description, flow, sources). Each takes ids, never positions, so a list of them can be replayed, and each result is checked.

## The app

- **Templates.** The templates screen gets an Architectures section beside the patterns and plans: each architecture's picture, its source, View, and Use.
- **Library.** Nets sit in the library with graphs, in the same store on the device, each marked "net". Import takes a `.grooph-net.json`.
- **Editor (`#/n/<key>`).** The picture fills the screen, drawn by the same core code as the exports, so what is edited is what is saved. Tap a block or a link to select it; an inspector (a sheet from the bottom on a phone, a column at the right on a computer) edits its fields: name, kind, params as rows of name and value, repeat, the block it sits in, paths, note, and shut; and for a link, shape, label, role, back, and paths. A toolbar adds a block by kind (inside the selected block, when one is selected), connects two blocks (select one, press Connect, tap the other), deletes, opens and shuts boxes, picks a path, and undoes and redoes. The issue list shows the net's checks as they change.
- **Exports.** SVG, PNG, Mermaid text, the document, the outline, and a share link, from the editor and from a link's read-only view.
- **From a link.** `#/open?d=…` with a net shows it read-only, with its path chips, open-and-shut taps, the exports, and Keep, which saves it to the library.

Positions are not stored: the layout draws every net, and hints (`place`) are the way to shape a figure. Dragging blocks to place them is a later step if hints prove too coarse.

## The first architectures

Each is a finished net in `architectures/`, credited to its source, checked with no errors, and golden-tested as a picture and as Mermaid. They are drawn from the papers' text and figures; values are the paper's base settings.

| Id | Draws | Source |
|---|---|---|
| `transformer` | The encoder-decoder Transformer: embeddings and positional encoding; the encoder layer (multi-head attention, add and norm, feed-forward, add and norm) × N; the decoder layer (masked multi-head attention, cross-attention over the encoder's output, feed-forward, each with add and norm) × N; linear and softmax. Multi-head attention opens into its heads, and scaled dot-product attention into its steps. N = 6, d_model = 512, h = 8, d_ff = 2048. | Vaswani et al., "Attention Is All You Need," 2017 |
| `gpt-decoder` | A GPT-style decoder-only model: token and learned position embeddings, the block (layer norm, masked multi-head attention, residual add, layer norm, MLP with GELU, residual add) × N, a final layer norm, and the language-model head. Pre-norm, as in GPT-2. | Radford et al., 2018 and 2019 |
| `resnet-block` | The basic residual block (3 × 3 conv, batch norm, ReLU, 3 × 3 conv, batch norm, add the shortcut, ReLU), with the projection shortcut (1 × 1 conv, stride 2) for when the shape changes, and the bottleneck block (1 × 1, 3 × 3, 1 × 1) beside it. | He et al., "Deep Residual Learning for Image Recognition," 2015 |
| `unet` | The U-Net: four levels of two 3 × 3 convolutions and a 2 × 2 max pool down, the bottom at 1024 channels, four levels of a 2 × 2 up-convolution, a copy-and-crop skip into a concatenation, and two convolutions up, and a 1 × 1 convolution to the segmentation map; 572 × 572 in, 388 × 388 out. | Ronneberger et al., 2015 |
| `cnn-classifier` | A small image classifier: two stages of convolution, ReLU, and max pool; flatten; two fully connected layers; softmax over the classes. With a training path (labels, cross-entropy loss, optimizer) and an inference path. | A standard textbook design, after LeCun et al., 1998 |
| `vae` | A variational autoencoder: the encoder to μ and log σ², the reparameterized sample z = μ + σ ⊙ ε, the decoder, and the loss (reconstruction plus the KL term); a training path, and a generation path from z drawn from N(0, I) through the decoder alone. | Kingma and Welling, 2013 |
| `diffusion-loop` | A denoising diffusion model: the training path (an image, a timestep, and noise make x_t; the U-Net predicts the noise; mean squared error) and the sampling path (from x_T drawn from N(0, I), the U-Net and the scheduler step make x_{t−1}, back for t = T … 1). | Ho et al., "Denoising Diffusion Probabilistic Models," 2020 |
| `rag-pipeline` | Retrieval-augmented generation: an indexing path (documents, chunking, an embedding model, a vector store) and a query path (the question, its embedding, top-k retrieval, the prompt with the passages, the language model, the answer). | Lewis et al., 2020 |

## Seams, so other work can join

All of a net's code sits in files of its own: `packages/core/src/net/` (types, schema, checks, canonical form, operations, layout, picture, Mermaid, outline), `packages/core/test/net-*.test.ts`, `fixtures/nets/`, `architectures/`, `apps/web/src/ui/net/`, and `docs/nets.md`. Shared files change only where a document kind is registered, and each of those changes is a few lines:

- `packages/core/src/types.ts` and the index files re-export the net's types and functions.
- `share.ts` adds the `"net"` envelope kind; `limits.ts` adds the net's size caps.
- `packages/cli/browser/index.ts` and the CLI's commands tell a net by its first key.
- The web app's router adds `#/n/<key>`, the open screen sends a net envelope to the net view, the library lists nets, and the templates screen adds its section.

Sketching work developed on another branch can merge with few conflicts and has two places to plug in:

- **Strokes to a net.** The sketch view already turns a drawing into Mermaid text. A net's Mermaid carries each block's family as a class, so a reader that maps those classes back to kinds (`readNetMermaid`, not built yet) turns a sketch into a net, and recognizing a sketched shape as a kind (a circle with a plus as an `add`) can be added there without touching the rest.
- **Edits.** Anything that changes a net, a canvas with drag and drop included, goes through `net/ops.ts`, so a sketch-driven editor and the inspector editor share one vocabulary and one set of checks.

Nothing in the net's model depends on React Flow, the graph canvas, or the 3D scenes.

## Later

- **Shape inference.** Compute shapes through a net from params, and check what the text says against it.
- **Reading back.** `readNetMermaid`, and importing from a framework's own summary (a PyTorch module's printed tree) as a starting point.
- **A net by reference.** A `model` block in a pipeline that names another net file, opened in place.
- **3D.** A net's layers as panes in depth, in the scenes the graph's 3D views use.
- **Graded drawing exercises** (below).

### A note for later: graded drawing exercises

Not built now. An exercise gives a learner a prompt ("draw the encoder layer of the Transformer") and holds the answer as a net. The learner draws, by hand in the sketch view in the spirit of [mermaidify](https://ryanjosephkamp.github.io/mermaidify/), or with the net editor, and the tool compares the drawing with the answer and says where they differ, in words:

- **Matching.** Match blocks by kind first, then by order along the flow, then by name, ignoring ids and positions. A shut box matches the answer's block with insides; an open one is compared inside too.
- **What it reports.** Blocks missing or extra ("the answer has a second add and norm after the feed-forward"), links missing or extra ("the residual around the attention block is missing"), wrong kinds ("this is a batch norm; the paper uses layer norm"), a wrong repeat ("the decoder layer repeats N times"), and shape labels that disagree.
- **Grading.** Each exercise lists what counts: the structure only, or params and shapes too, so a first exercise can ask for the shape of the network and a later one for its dimensions. The score is the share of checks passed, and the feedback lists the first few differences in the order the flow meets them.
- **The file.** An exercise is a small document beside a net: `{ prompt, answer: <net id or file>, given?: <a partial net to start from>, checks: ["structure", "params", "shapes"] }`. The comparison is a pure function in core, `compareNets(answer, attempt, checks)`, so the app, the command line, and a study page all grade the same way.
