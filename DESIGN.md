# Nets: machine-learning architectures and pipelines in grooph

grooph draws two kinds of document today. A **graph** (`.grooph.json`, [graph-ir.md](docs/graph-ir.md)) is one session: agents, people's steps, checks, gates, loops, and the stops on those loops. An **operation map** (`.grooph-map.json`, [operation-map.md](docs/operation-map.md)) is one level up: sessions in lanes and the handoffs between them.

Neither fits a neural network. A Transformer layer has no agents, no gates, and no stops; what it has is blocks of known kinds (attention, normalization, a feed-forward network), tensors of known shapes flowing between them, residual connections that jump over a block, a stack repeated N times, and blocks that are themselves small networks. A training pipeline adds a dataset, a loss, and an optimizer whose update goes back into the model. The figures in papers such as "Attention Is All You Need" are graphs of exactly this kind.

This document adds a third kind, the **net**: a model or a pipeline drawn as blocks and the data that flows between them. It follows the operation map's pattern: its own schema, its own checks, its own picture and Mermaid text, and the same canonical form, share links, themes, and commands. Nothing in a graph or a map changes.

## What exists, and what a net reuses

| Part | Today | For a net |
|---|---|---|
| Schema | A small DSL (`packages/core/src/schema/dsl.ts`) gives each document a runtime check, a published JSON Schema, and a canonical key order. | `net/schema.ts` declares the net once with the same DSL; `schema/grooph-net-0.schema.json` is generated from it. |
| Parsing and checks | `parse.ts` and `validate.ts` for graphs; `map.ts` for maps, with its own codes, one fixture per code, and the same `{ code, severity, message, at }` issue shape. | `net/validate.ts`, with its own codes and a passing and a failing fixture for each under `fixtures/nets/`. |
| Canonical form | Two-space JSON, keys in type order, deterministic and idempotent. | The same, from the net schema. |
| Edits | Typed operations (`addNode`, `connect`, and the rest) shared by the canvas, `grooph apply`, and the MCP server. | `net/ops.ts`: typed net operations, used by the app's editor and by `grooph apply`. |
| Layout | `layout.ts`: top to bottom, back edges left out of the ranking, ties broken by document order. | `net/layout.ts`: the same idea, with nesting, repeat frames, a choice of direction, and hints for hand-shaped figures such as the U-Net's U. |
| Pictures | `picture/` draws deterministic SVG (same document and theme, same bytes) in six themes, light and dark; `grooph image` writes PNG through resvg. | `net/picture.ts` draws a net in the same themes; PNG comes the same way. |
| Mermaid | `mermaid.ts` writes a flowchart; `mermaid-read.ts` reads one back. | `net/mermaid.ts` writes a flowchart with a subgraph per nested block and a class per block family. |
| Sharing | `share.ts` wraps a document in an envelope, `{ v, kind: "graph" | "map" | …, doc }`, compressed into a link. | A new envelope kind, `"net"`. |
| On a page | `grooph/browser` (`render`, `mount`, and `drawAll`) draws graphs and maps. | It recognizes `groophNet` and hands the document to the optional net script. |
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
  flow?: "down" | "up" | "right" | "left";   // which way data moves in the picture; default "down"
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
  repeat?: number | string;       // drawn "× N": a whole number of at least 2, or a symbol's name
  parallel?: boolean;             // the repeated copies run side by side, not one after another
  collapsed?: boolean;            // a block with insides drawn shut, as one box; default false
  flow?: "down" | "up" | "right" | "left";               // the direction of its insides, when not the net's
  params?: Record<string, string | number | boolean>;   // heads: 8, kernel: "3 × 3", stride: 2, masked: true
  formula?: string;               // the defining equation, as text: "z = μ + exp(½ log σ²) ⊙ ε"
  weights?: string;               // a name shared by blocks that share their weights (tying)
  frozen?: boolean;               // its weights are not trained here
  paths?: Id[];                   // the paths it is on; absent means every path
  note?: string;                  // one line for a reader
  place?: { rank?: number; lane?: number };              // a layout hint (see "Layout")
};
```

**Nesting.** A block with other blocks naming it as `parent` has insides. "Multi-head attention" holds h parallel heads (each its own Q, K, and V projections and scaled dot-product attention), a concatenation, and an output projection; "scaled dot-product attention" in turn holds a matrix product, a scale, an optional mask, a softmax, and a second product. `parent` makes nesting a tree by construction: a block sits inside at most one other. A block with insides can still have a `kind` (`attention`), which says what it is when drawn shut, and a `flow` of its own, so the U-Net's levels can run across while the net runs down.

**Drawn open or shut.** A block with insides is drawn open, its insides in a frame under its name, unless `collapsed` is true. Shut, it is one box that says how many blocks it holds. A link that crosses its edge ends at the box while it is shut, and at the block inside while it is open, the way a subgrooph's entries and exits are drawn. Several links that land on the same two boxes once a box is shut are drawn as one arrow carrying all their labels ("Q, K, V"). A link may also name a block with insides as an end (an optimizer's update into the whole model); while it is open, the link meets its frame. `grooph image --open <id> | all` and `--close <id> | all` override the document for one picture, and in the app a tap opens or shuts a box in place.

**Repeats.** `repeat` on a block draws it as a stack: an open block's frame gets the "N ×" label on its outer side, as in the Transformer figure, and a shut or leaf block is drawn with a stacked edge and "× N". A string names a symbol, so the legend can say N = 6. A repeat is a drawing of N copies, not N copies in the document, and the links say how data meets them:

- **In series** (the default): the copies run one after another, as an encoder's six layers do. A link in enters the first copy, and a link out leaves the last.
- **In parallel** (`parallel: true`): the copies run side by side, as attention's h heads or a mixture's experts do. A link in reaches every copy, and a link out gathers from every copy, so a concatenation after the heads has h inputs.
- **Broadcast** (`broadcast: true` on a link into a repeat in series): the link reaches every copy, as the encoder's output reaches the cross-attention of each of the decoder's N layers.

**Shared and frozen weights.** Blocks with the same `weights` name share one set of weights, as the Transformer's two embeddings and its final linear layer do and as GPT-2's token embedding and output head do. The picture gives them a matching badge and lists the tie under the drawing. `frozen` marks a block whose weights are not trained in this net (a pretrained encoder, a reference model), drawn with a dashed border and a lock.

**Formulas and notes.** `formula` holds a block's defining equation as plain text with Unicode math. The outline always includes formulas and notes; the picture includes them when asked (`--formulas`, `--notes`), and the app shows them on a tap.

**Block kinds.** Each kind belongs to a family. Seven families have a hue of their own in every theme, few enough to tell apart and to learn; the rest are drawn in neutral ink, since their shapes (plain text, a circle, a low box) already tell them apart. Kinds that hold trained weights carry a small dot in one corner, so a learner can see where the parameters are. The default name is what the picture says when `name` is absent.

| Family | Hue | Kinds | Drawn as |
|---|---|---|---|
| Embedding | pink | `embedding`, `positional-encoding` (param `type`: `sinusoidal`, `learned`, `rotary`, `alibi`) | Box; a sinusoidal encoding as a small circle with a wave, joined by an `add` drawn as its own block |
| Attention and routing | orange | `attention` (params: `heads`, `masked`, `cross`), `route` (a mixture's gate; param `top-k`) | Box |
| Layers | blue | `feed-forward`, `linear`, `conv` (params: `kernel`, `stride`, `padding`, `channels`, `transposed`), `recurrent` (param `type`: `rnn`, `lstm`, `gru`, `ssm`) | Box |
| Normalization and regularization | amber | `norm` (param `type`: `layer`, `batch`, `group`, `rms`), `dropout` | Box |
| Activation | green | `activation` (param `fn`), `softmax` | Box, lower than the rest |
| Sampling | violet | `sample` (reparameterization, noise), `scheduler` (one step of a diffusion sampler) | Box |
| Pipeline | teal | `dataset`, `preprocess`, `model`, `loss`, `optimizer`, `metric`, `store` (an index or a checkpoint), `retriever`, `prompt` | Box with a corner mark per kind |
| Ends | neutral | `input`, `output`, `state` (a named tensor where a loop meets itself: x_t, h_t) | Plain text; a state as a small pill |
| Join | neutral | `add`, `concat`, `multiply` | A circle: ⊕, ‖, ⊗ |
| Shape | neutral | `reshape` (flatten, merge heads), `split`, `crop`, `pool` (param `op`: `max`, `avg`, `global-avg`), `upsample` (params `mode`: `nearest`, `bilinear`; `scale`) | Box, lower than the rest |
| Math | neutral | `op` (a named step: MatMul, Scale, Mask) | Box, lower than the rest |
| Plain | neutral | `block` (a group with no kind of its own, such as "Encoder layer"), `{ custom }` | Box |

A custom kind is one line of text and draws in the plain family. Params are free: the picture prints them in a short line under the name (`h = 8 · d_model = 512`), in document order. The checks read the params named in the table, and a value outside a listed set is a warning, so a typo such as `type: "LayerNorm"` is caught. The app's kind picker groups the kinds as model layers and pipeline blocks.

### Links

```ts
type Link = {
  id: Id;
  from: Id; to: Id;               // block ids
  shape?: string;                 // the tensor's shape as text: "B × n × d_model", "64 × 56 × 56"
  label?: string;                 // what it carries, near the arrowhead: "Q", "K, V", "ε"
  role?: "data" | "skip" | "condition" | "gradient" | "update";   // default "data"
  back?: boolean;                 // returns to an earlier block: a sampling loop, an optimizer's step
  broadcast?: boolean;            // into a repeat in series: reaches every copy
  stopGradient?: boolean;         // no gradient flows back along it
  paths?: Id[];
  note?: string;
};
```

A link's ends are any two blocks except a block and one of its own insides or outsides: a link from a block into its own insides says nothing a picture can draw.

- **`skip`** is a residual or skip connection. It is routed beside the blocks it jumps over and joins at its `add` or `concat`, as papers draw it. The U-Net's "copy and crop" is a `skip` into a `concat`.
- **`condition`** carries what a block is conditioned on but does not transform: the timestep into a denoiser, a class label, retrieved passages into a prompt.
- **`gradient`** and **`update`** belong to training pipelines: the loss's gradient flowing back, and the optimizer's change to the weights. Both are drawn dashed.
- **`back`** marks the link that closes a loop. The layout leaves it out of the ranking and draws it in the margin with its label, such as "t = T … 1".
- **`stopGradient`** marks a link no gradient flows back along (a target network, a stop-gradient in a self-supervised method), drawn with a double slash across it.

### Paths

A path names one route through the net. A block or link with `paths` is on only those; one without is on every path. The training path of a VAE runs the encoder, the sample, the decoder, and the loss; its generation path starts at a sample from the prior and runs only the decoder. A RAG pipeline has an indexing path and a query path. The picture draws every path at once and tags each block and link that is on only some of them with those paths' names, so a block that takes its input from one link while training and another while generating shows which is which. `grooph image --path <id>` and the app's path chips fade what is not on the chosen path, so the route stands out and its context stays in view.

### Symbols and sources

`symbols` lists the names that shapes and repeats use, with a value and a meaning, and the picture prints them as a legend under the drawing (N = 6 layers · d_model = 512 · h = 8 heads). With `--concrete` (a toggle in the app), the picture puts each symbol's value in its place, so `B × n × d_model` reads `B × n × 512` and `N ×` reads `6 ×`: one file shows both the general form and the paper's numbers. Shapes in the built-in architectures include the batch dimension, `B`, first.

`sources` names the papers a net is drawn from, and the picture's last line credits the first: "After Vaswani et al., 2017, Figure 1." A net drawn from a paper is a new drawing of the architecture the paper describes, not a copy of its figure.

## Checks

The same issue shape as graphs and maps, so the app's issue list and the command line's printer serve all three. Codes are stable; each has a failing fixture under `fixtures/nets/invalid/<CODE>/` and is tested.

| Code | Rule |
|---|---|
| `E_SCHEMA` | The document fails the net schema. A numeric `repeat` below 2 or not whole fails here. |
| `E_DUPLICATE_ID` | An id appears twice. |
| `E_DUPLICATE_SYMBOL` | Two symbols have the same name. |
| `E_DANGLING_REF` | A link's `from` or `to`, a block's `parent`, or a `paths` entry names nothing. |
| `E_NEST_CYCLE` | A block is inside itself, directly or through others. |
| `E_LINK_TO_OWN_INSIDE` | A link joins a block and one of its own insides, at any depth. |
| `W_CYCLE_NOT_MARKED` | A cycle of links, a link from a block to itself included, has no link marked `back`. The layout breaks it anyway; the warning names the cycle's blocks. |
| `W_BACK_NOT_CYCLE` | A link marked `back` closes no cycle: nothing leads from its `to` back to its `from`. |
| `W_JOIN_ONE_INPUT` | An `add`, `concat`, or `multiply` has fewer than two inputs. A link from a parallel repeat counts as one input per copy. |
| `W_ADD_SHAPES_DIFFER` | Two inputs of an `add` or `multiply` give shapes that cannot broadcast together. Shapes are split into dimensions on `×`, `*`, `,`, and an `x` standing alone between spaces or digits (never an `x` inside a name such as `x_t` or `max_len`); aligned from the right, each pair of dimensions must be equal or one of them `1`, and a shape with fewer dimensions is padded on the left. A single dimension (a scalar) broadcasts with anything. |
| `W_KEEPS_SHAPE_CHANGED` | A `norm`, `activation`, `dropout`, or `softmax` has one `data` link in with a `shape`, and a `data` or `skip` link out with a different shape. These kinds keep their input's shape; an `activation` whose `fn` is `glu`, `swiglu`, `geglu`, or `maxout` changes it and is not flagged. |
| `W_ISOLATED_BLOCK` | A block with no insides has no links. |
| `W_REPEAT_UNDEFINED` | A `repeat` names a symbol the net does not list. |
| `W_PATH_EMPTY` | A path that no block or link names in its `paths`. |
| `W_PATH_MISMATCH` | A link is on a path one of its ends is not on, a block is on a path its parent is not on, or a link on no path connects blocks with no shared path. |
| `W_UNKNOWN_PARAM_VALUE` | A param with a listed set of values (in the kinds table) has a value outside it. |
| `W_PLACE_COLLISION` | Two blocks with the same parent pin the same `place.rank` and `place.lane`. |
| `W_UNKNOWN_KEY` | A key the schema does not know: kept, not read. |
| `W_DOC_TOO_LARGE` | The canonical form is over 48,000 characters. Nets hold more small objects than graphs, so their limit is twice a graph's. |

Shape checks read shapes as text and never compute them. Inferring shapes through a net (a convolution's output size from its kernel, stride, and padding) is a later step, and it would raise its own codes.

## Layout

`net/layout.ts` places blocks in ranks along the net's `flow`, the way `layout.ts` places a graph's nodes:

1. **Ranks.** Leave out `back` links, and also `condition` and `broadcast` links, which carry something in from the side rather than move the data along. Take a longest path from the blocks with no way in, and break any cycle left by depth-first order. Then pull each block with no way in down to just before the first block it feeds, so a label, a noise sample, or a positional encoding sits beside what it joins rather than at the top. Document order breaks every tie, so the app, the command line, and a written page agree.
2. **Nesting.** Lay out each open block's insides first, as a net of their own in the block's own `flow` (or its parent's), and place the result as one box in its parent's ranks. A shut block is one box. When placing a box, take account of where the links that cross its edge come from, so they do not cross inside it.
3. **Lanes.** Order each rank to keep links short (a barycenter pass, two sweeps, ties by document order). Branches that do not feed each other along ranked links, such as the encoder and decoder stacks or a parallel repeat's copies, sit side by side.
4. **Hints.** `place.rank` and `place.lane` pin a block to a rank or a lane among its siblings, and the links between pinned blocks may run in any direction. The U-Net uses them to draw its levels down the left, the bottom in the middle, and back up the right, with its copy-and-crop links running straight across, so it looks like the figure readers know.
5. **Links.** Ordinary links run between ranks, and a link between blocks in one rank runs across, entering its target at the target's own height (the encoder's output into the decoder's cross-attention). `skip` links run beside the blocks they jump, each on a track of its own, nested when skips nest. `back` links run in the margin. Space between ranks grows to fit the shape labels the links carry.

`flow` is `down` (the default, and what reads best on a phone), `up` (as the Transformer and ResNet figures draw data rising), `right` (as pipelines are often drawn), or `left`. In the phone layout, a `right` or `left` net is drawn `down`, so its picture fits 400 units across. A net too wide for 400 units even so (two open stacks of open attention blocks) is drawn wider, never with smaller text, and the built-in architectures shut their deepest boxes by default so that their first picture fits a phone; a reader opens them one at a time. Everything in the layout is deterministic, and pictures are golden-tested.

## Picture

`netPicture(net, { theme, open, close, path, layout, concrete, formulas, notes, legend })` returns SVG, deterministic, in every picture theme, light and dark:

- Blocks are rounded boxes in their family's hue with the name and, under it, the params line in the mono face; joins are circles; ends are plain text; a state is a small pill. Kinds with trained weights carry a corner dot; tied blocks a matching badge; frozen blocks a dashed border and a lock.
- An open block is a frame with its name at its top left and "N ×" on its outer side when it repeats; a parallel repeat shows its copies fanned behind the frame; a shut block is a box with a fold mark and "6 inside".
- A link's `label` sits near its arrowhead, and its `shape` beside its middle in the mono face; `skip` links are solid and routed beside, `condition` links dotted, `gradient` and `update` links dashed, a `stopGradient` link crossed by a double slash, and `back` links in the margin with their label.
- With `formulas` or `notes`, each block's formula or note is printed under it in the mono face.
- Under the drawing, a key of what the picture uses (on unless `legend` is false): the families present with their hues, the join symbols (⊕ add, ‖ concatenate, ⊗ multiply element by element), the line styles present, the path tags, and the weight ties; then the symbols legend and the source credit.
- The SVG carries a title and a description (the outline in words), for screen readers and for search on a page.

`netOutline(net)` gives the same net as indented text: each block with its kind, params, repeat, formula, and note, and the shapes of its links in and out. It is the picture's description, a plain-text export, and what a reader with a screen reader hears.

## Mermaid

`netMermaid(net)` writes a Mermaid flowchart: `TB`, `BT`, `LR`, or `RL` from `flow`; a subgraph for each open block with insides, titled with its repeat ("Encoder layer × N"); node shapes by family (circles for joins, stadiums for ends); a `classDef` for each family, so the colors carry over; link labels from `label` and `shape`; `skip` links thick (`==>`), `condition` links dotted, and `back` links dotted with their label. A header comment names the net and says that params, paths, and symbols live only in the document. Reading a net back from Mermaid is a later step (see "Seams").

## Commands

The net is a document like the others, so the commands that take a graph or a map take a net, and tell them apart by the first key:

- `grooph validate x.grooph-net.json`, `grooph canonicalize`, `grooph outline`, and `grooph share` work as for a map.
- `grooph image x.grooph-net.json --out x.svg | x.png [--theme] [--scale] [--open <id> | all] [--close <id> | all] [--path <id>] [--concrete] [--formulas] [--notes] [--no-legend]`.
- `grooph mermaid x.grooph-net.json`.
- `grooph apply x.grooph-net.json ops.json` takes net operations.
- `grooph template list` shows the architectures in a section of their own, and `grooph template use transformer --out t.grooph-net.json` writes one with a fresh id. Architectures have no slots: they are finished nets to start from.

## Operations

`net/ops.ts` gives the editor and `grooph apply` one vocabulary, as graphs have: `addBlock`, `removeBlock` (with its insides and its links), `setBlock` (a patch of its fields), `nest` and `unnest` (set or clear `parent`), `connect`, `removeLink`, `setLink`, `addPath`, `removePath`, `setSymbol`, `removeSymbol`, and `setNet` (name, description, flow, sources). Each takes ids, never positions, so a list of them can be replayed, and each result is checked. A failed operation or a new error rolls back the batch. The checks compare each error code and its location (the ids in `at`) with the original net so an edit can repair one error while others remain.

## The app

- **Templates.** The templates screen gets an Architectures section beside the patterns and plans: each architecture's picture, its source, View, and Use.
- **Library.** Nets sit in the library with graphs, in the same store on the device, each marked "net". Import takes a `.grooph-net.json`.
- **Editor (`#/n/<key>`).** The picture fills the screen, drawn by the same core code as the exports, so what is edited is what is saved. Tap a block or a link to select it; an inspector (a sheet from the bottom on a phone, a column at the right on a computer) edits its fields: name, kind, params as rows of name and value, repeat, the block it sits in, paths, note, and shut; and for a link, shape, label, role, back, and paths. A toolbar adds a block by kind (after the selection, inside a box, or at the top level), connects two blocks (select one, press Connect, tap the other), deletes, opens and shuts boxes, picks a path, and undoes and redoes. The issue list shows the net's checks as they change.
- **Exports.** SVG, PNG, Mermaid text, the document, the outline, and a share link, from the editor and from a link's read-only view, drawn with the toggles in effect (concrete values, formulas, notes, the open boxes, and the path).
- **From a link.** `#/open?d=…` with a net shows it read-only, with its path chips, open-and-shut taps, the toggles, the exports, and Keep, which saves it to the library.

Positions are not stored: the layout draws every net, and hints (`place`) are the way to shape a figure. Dragging blocks to place them is a later step if hints prove too coarse.

## On any page

Nets have a separate script so a page that never draws a net never loads the code for one. Load both scripts before drawing a net.

```html
<script src="./grooph.global.js"></script>
<script src="./grooph-net.global.js"></script>
```

With ES modules, add `import "grooph/browser/net"` to enable nets in `grooph/browser`. A study page can use `mount` to show a figure with a block open or a path selected.

## The first architectures

Each is a finished net in `architectures/`, credited to its source, checked with no errors, and golden-tested as a picture and as Mermaid. They are drawn from the papers' text and figures; values are the paper's base settings, kept in `symbols`; shapes include the batch dimension first; and each block that a learner must know the math of carries its `formula`.

| Id | Draws | Source |
|---|---|---|
| `transformer` | The encoder-decoder Transformer of Figure 1. Encoder: "Inputs", the input embedding (scaled by √d_model) added to the sinusoidal positional encoding, then the encoder layer × N in series (multi-head attention, add and norm, feed-forward with ReLU, add and norm; the residuals as `skip` links). Decoder: "Outputs (shifted right)", the output embedding and positional encoding, then the decoder layer × N in series (masked multi-head attention, add and norm, multi-head cross-attention whose K and V come from the encoder's output by a `broadcast` link, add and norm, feed-forward, add and norm). Then linear and softmax to "Output probabilities". The two embeddings and the final linear layer share `weights`. Multi-head attention opens into h parallel heads, each with its own Q, K, and V projections (d_model to d_k) and scaled dot-product attention, then a concatenation and the output projection; scaled dot-product attention opens into MatMul, Scale (1/√d_k), Mask (optional, set in the decoder's masked attention), softmax, and MatMul. A `train` path feeds the whole shifted target at once (teacher forcing); an `infer` path feeds back each generated token by a `back` link. N = 6, d_model = 512, h = 8, d_k = d_v = 64, d_ff = 2048. Dropout is left out, as Figure 1 leaves it out; a note says where the paper applies it. | Vaswani et al., "Attention Is All You Need," 2017 |
| `gpt-decoder` | GPT-2's decoder-only model: token embedding and learned position embedding (an `embedding` and a `positional-encoding` of type `learned`, with no wave), added; the block × N in series, pre-norm (layer norm, masked multi-head attention, residual add from before the norm; layer norm, MLP of linear to 4 × d_model, GELU, and linear back, residual add from before the norm); a final layer norm; the language-model head (linear, tied by `weights` to the token embedding); softmax over the vocabulary. A `train` path (next-token cross-entropy) and an `infer` path (sample a token, append it, feed it back by a `back` link). GPT-2 small: N = 12, d_model = 768, h = 12, d_k = 64, d_ff = 3072, n_ctx = 1024, V = 50,257. The second source credits GPT-1 for the decoder-only design; the pre-norm placement and final layer norm are GPT-2's. | Radford et al., 2019; Radford et al., 2018 |
| `resnet-block` | Three blocks side by side, from He et al.'s Figure 5 and §3.3: the basic block with an identity shortcut (3 × 3 conv, BN, ReLU, 3 × 3 conv, BN, add the shortcut, ReLU; 64 channels at B × 64 × 56 × 56); the basic block that downsamples, with stride 2 on its first 3 × 3 conv and a projection shortcut of 1 × 1 conv with stride 2 and BN, so both branches reach B × 128 × 28 × 28 at the add; and the bottleneck block (1 × 1 conv, BN, ReLU, 3 × 3 conv, BN, ReLU, 1 × 1 conv, BN, add, ReLU; 256 → 64 → 64 → 256 channels). A note says a projection is also used at stride 1 when only the channels change. | He et al., "Deep Residual Learning for Image Recognition," 2015 |
| `unet` | The U-Net of Figure 1, drawn as a U with `place` hints: each level is a block with insides that runs across (`flow: right`) and is shut by default. Down the left, four levels of two unpadded 3 × 3 convolutions with ReLU (`padding: 0`), each followed by a 2 × 2 max pool with stride 2; the bottom, two 3 × 3 convolutions with ReLU at 1024 channels (B × 1024 × 30 × 30, then 28 × 28); up the right, four levels of a 2 × 2 up-convolution with stride 2 that halves the channels, a concatenation with the matching level's features after a `crop` on the `skip` link (copy and crop), and two 3 × 3 convolutions with ReLU; and a 1 × 1 convolution to two classes. Channels 1 → 64 → 128 → 256 → 512 → 1024 → 512 → 256 → 128 → 64 → 2; B × 1 × 572 × 572 in, B × 2 × 388 × 388 out. The unpadded convolutions are why the map shrinks and why the skips need cropping, and a note says so. | Ronneberger et al., "U-Net," 2015 |
| `cnn-classifier` | A small image classifier inside a `model` block: two stages of 5 × 5 convolution, ReLU, and 2 × 2 max pool (B × 1 × 28 × 28 in; 6 and then 16 channels); flatten; a linear layer, ReLU, and a linear layer to 10 classes (the logits); softmax. A `train` path: the labels and the logits into cross-entropy (which applies the softmax itself), the loss's gradient back into the model, and the optimizer's update into the model. An `infer` path: the logits through softmax to class probabilities. | A standard textbook design, after LeCun et al., 1998 |
| `vae` | A variational autoencoder: the input x (B × 784) into the encoder (an MLP), which gives μ and log σ² (each B × d_z) by two linear heads; the reparameterized sample z = μ + exp(½ log σ²) ⊙ ε with ε drawn from N(0, I) by its own `sample` block; the decoder (an MLP) to x̂. The loss adds the reconstruction term (from x and x̂) and the KL term −½ Σ (1 + log σ² − μ² − σ²) (from μ and log σ²); the optimizer updates the encoder and decoder. A `train` path through all of it, and a `generate` path from z drawn from N(0, I) through the decoder alone. | Kingma and Welling, "Auto-Encoding Variational Bayes," 2013 |
| `diffusion-loop` | A denoising diffusion model. The `train` path: x₀ from the data, t drawn uniformly from {1, …, T}, and ε from N(0, I) make x_t = √ᾱ_t x₀ + √(1 − ᾱ_t) ε; the U-Net, given x_t and t (a `condition` link), predicts ε_θ; the loss is ‖ε − ε_θ(x_t, t)‖², with ε linked to it directly; the optimizer updates the U-Net. The `sample` path: x_T from N(0, I) into a `state` block x_t; the U-Net predicts ε_θ(x_t, t); the reverse step x_{t−1} = (1/√α_t)(x_t − ((1 − α_t)/√(1 − ᾱ_t)) ε_θ) + σ_t z, with z from N(0, I) when t > 1 and z = 0 at t = 1, takes x_t, ε_θ, t, and z; a `back` link labeled "t = T … 2" returns x_{t−1} to x_t; at t = 1 the step's output is x₀. T = 1000, β from 10⁻⁴ to 0.02 (linear). A note says "scheduler" is the name libraries use for the reverse step. | Ho et al., "Denoising Diffusion Probabilistic Models," 2020 |
| `rag-pipeline` | A retrieval-augmented generation pipeline as systems build it today. An `index` path: documents, chunking, an embedding model, and a vector store that keeps each chunk's text beside its vector. A `query` path: the question, the same embedding model (tied by `weights`, or one block on both paths), top-k retrieval from the store, a prompt built from the question and the retrieved passages (the question linked to the prompt directly), the language model, and the answer. Its description says the paper's own model differs: separate query and document encoders (the document encoder frozen), a BART generator, and marginalizing over the retrieved passages. | After Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks," 2020 |

## Seams, so other work can join

All of a net's code sits in files of its own: `packages/core/src/net/` (types, schema, checks, canonical form, operations, layout, picture, Mermaid, outline), `packages/core/test/net-*.test.ts`, `fixtures/nets/`, `architectures/`, `apps/web/src/ui/net/`, and `docs/nets.md`. Shared files change only where a document kind is registered, and each of those changes is a few lines:

- `packages/core/src/types.ts` and the index files re-export the net's types and functions.
- `share.ts` handles the `"net"` envelope kind. `net/limits.ts` sets the net's size caps.
- `packages/cli/browser/index.ts` recognizes the `groophNet` key. `net-drawer.ts` supplies the net checks, options, and picture.
- The web app's router adds `#/n/<key>`, the open screen sends a net envelope to the net view, the library lists nets, and the templates screen adds its section.

Sketching work developed on another branch can merge with few conflicts and has two places to plug in:

- **Strokes to a net.** The sketch view already turns a drawing into Mermaid text. A net's Mermaid carries each block's family as a class, so a reader that maps those classes back to kinds (`readNetMermaid`, not built yet) turns a sketch into a net, and recognizing a sketched shape as a kind (a circle with a plus as an `add`) can be added there without touching the rest.
- **Edits.** Anything that changes a net, a canvas with drag and drop included, goes through `net/ops.ts`, so a sketch-driven editor and the inspector editor share one vocabulary and one set of checks.

Nothing in the net's model depends on React Flow, the graph canvas, or the 3D scenes.

## Later

- **Shape inference.** Compute shapes through a net from params, and check what the text says against it.
- **Reading back.** `readNetMermaid`, and importing from a framework's own summary (a PyTorch module's printed tree) as a starting point.
- **A net by reference.** A `model` block in a pipeline that names another net file, opened in place.
- **Local definitions.** A block defined once and used several times (the Transformer's three attention blocks, the U-Net's nine double convolutions), so a large net need not repeat the same insides.
- **Stepping through.** A slider that lights a path's blocks one at a time, as the graph's 3D views step through edges, for tracing data through a model.
- **3D.** A net's layers as panes in depth, in the scenes the graph's 3D views use.
- **Graded drawing exercises** (below).

### A note for later: graded drawing exercises

Not built now. An exercise gives a learner a prompt ("draw the encoder layer of the Transformer") and holds the answer as a net. The learner draws, by hand in the sketch view in the spirit of [mermaidify](https://ryanjosephkamp.github.io/mermaidify/), or with the net editor, and the tool compares the drawing with the answer and says where they differ, in words:

- **Matching.** Networks repeat the same kinds over and over (a U-Net has twenty-odd convolutions), so matching block by block in order goes wrong: one missing norm shifts every match after it and turns one mistake into many. Instead, match the two nets as small graphs: an assignment of the attempt's blocks to the answer's that costs least, where a pair costs less when the kinds agree (and a little when only the family does, so a batch norm drawn for a layer norm is one wrong kind, not one missing block and one extra), when their places along the flow agree, and when their neighbors are matched to each other. Nets of five to fifty blocks are small enough for an exact or beam search in pure TypeScript. Ids, names, and positions are ignored.
- **Equivalent drawings.** Before comparing, both nets are brought to one form: a repeat of 2 equals two blocks in series; a feed-forward block equals its insides drawn flat (linear, activation, linear); one "Add & Norm" box equals an add and a norm; Q, K, and V projections drawn fused and then split equal three projections; and the inputs of an add or a multiply are unordered. An exercise can list more accepted variants, and aliases for symbols and shapes (T for n, d for d_model, NHWC for NCHW).
- **What it reports.** Blocks missing or extra ("the answer has a second add and norm after the feed-forward"), links missing or extra ("the residual around the attention block is missing"), wrong kinds ("this is a batch norm; the paper uses layer norm"), a wrong repeat ("the decoder layer repeats N times"), and shape labels that disagree.
- **Grading.** Each exercise lists what counts: the structure only, or params and shapes too, so a first exercise can ask for the shape of the network and a later one for its dimensions. The score is an F1 over blocks, links, and (when asked) params and shapes, so extra blocks cost as missing ones do and drawing everything twice earns nothing. The feedback lists the first few differences in the order the flow meets them.
- **Sketches.** A hand sketch reaches the comparison as Mermaid text, which carries kinds and links but not params, so a sketch is graded on structure only, unless its labels are read for params ("LayerNorm", "3 × 3, 64").
- **The file.** An exercise is a small document beside a net: `{ prompt, answer: <net id or file>, given?: <a partial net to start from>, checks: ["structure", "params", "shapes"], accept?: [<variant nets>], aliases?: {…} }`. The comparison is a pure function in core, `compareNets(answer, attempt, checks)`, so the app, the command line, and a study page all grade the same way.
