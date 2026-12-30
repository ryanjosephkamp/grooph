# Nets

A **net** describes a machine-learning architecture or pipeline. Its blocks are the parts, and its links say what passes between them. In a [small classifier](../fixtures/nets/valid/tiny-mlp.grooph-net.json), for example, four features go into a hidden layer, and three class probabilities come out of a softmax.

A net is JSON in canonical form (§4), in a file named `<name>.grooph-net.json`. The [JSON Schema](../packages/core/schema/grooph-net-0.schema.json) and the checks use the same field declarations.

## 1. Shape

In the types below, `?` marks an optional field. An `Id` is a kebab-case string. The net, its paths, its blocks, and its links all share one set of ids. If a path is called `train`, a block needs a different id.

```ts
type Net = {
  groophNet: 0;
  id: Id;
  name: string;
  version: number;
  description?: string;
  sources?: Source[];
  flow?: "down" | "up" | "right" | "left";
  symbols?: NetSymbol[];
  paths?: NetPath[];
  blocks: Block[];
  links: Link[];
};

type Source = { title: string; authors?: string; year?: number; url?: string; figure?: string };
type NetSymbol = { name: string; value?: string; meaning?: string };
type NetPath = { id: Id; name: string; description?: string };
```

`groophNet` identifies the document and gives the schema version. The net's own `version` is a nonnegative integer. A source's `year` must be an integer. `flow` gives the direction data moves in the picture. It defaults to `down`.

### Blocks

```ts
type Block = {
  id: Id;
  kind: BlockKind | { custom: string };
  name?: string;
  parent?: Id;
  repeat?: number | string;
  parallel?: boolean;
  collapsed?: boolean;
  flow?: "down" | "up" | "right" | "left";
  params?: Record<string, string | number | boolean>;
  formula?: string;
  weights?: string;
  frozen?: boolean;
  paths?: Id[];
  note?: string;
  place?: { rank?: number; lane?: number };
};
```

A block can hold other blocks. Set the inner block's `parent` to the outer block's id. For example, an attention block can hold several heads, a concatenation, and an output projection. Set `collapsed` to `true` to show the outer block as one box. Its contents and their links stay in the document.

A block's `flow` sets the direction of its contents. By default, it inherits its parent's direction or the net's direction at the top level. For example, each level of a U-Net can run to the right while the net runs down. Use `place.rank` and `place.lane` to pin the block to a rank, a lane, or both among its siblings. Both pins must be integers.

Use `params` for settings such as `{ "heads": 8, "masked": true }`. Each value is a string, a number, or a boolean. A `formula` gives an equation as plain text, such as `z = μ + exp(½ log σ²) ⊙ ε`. A `note` gives a reader one line of explanation.

Blocks with the same `weights` name share one set of weights. For example, an embedding and the final linear layer can both use `"weights": "tokens"`. Set `frozen` to `true` to keep a block's weights fixed during training.

### Repeats

Write a repeated block once. Give `repeat` a whole number of at least 2 or the name of a symbol in `symbols`. The links describe how data reaches the copies.

- **In series**, the default, each copy feeds the next. With `"repeat": 6`, a link in reaches the first layer, and a link out leaves the sixth.
- **In parallel**, with `"parallel": true`, every copy receives the input, and a link out gathers the copies' outputs. A single link from eight parallel heads gives a `concat` eight inputs.
- **Broadcast** a link into a series with `"broadcast": true` on that link. It reaches every copy. For example, each decoder layer can receive the encoder's output.

In the [training pipeline](../fixtures/nets/valid/training-pipeline.grooph-net.json), a frozen embedding feeds both refinement steps. Three parallel projections then give one class score each.

### Block kinds

Each built-in `BlockKind` belongs to one family. When a block has no `name`, its kind supplies one. For example, `positional-encoding` gives “Positional encoding,” `feed-forward` gives “Feed forward,” and `norm` gives “Norm.” For a kind outside the table, use one line of text, such as `{ "custom": "Rotate pairs" }`.

| Family | Hue | Kinds | What they describe |
|---|---|---|---|
| Embedding | Pink | `embedding`, `positional-encoding` | A vector for each item and its position information. The encoding's `type` can be `sinusoidal`, `learned`, `rotary`, or `alibi`. |
| Attention and routing | Orange | `attention`, `route` | Attention can give `heads`, `masked`, and `cross`. A gate can use `top-k` to choose experts. |
| Layers | Blue | `feed-forward`, `linear`, `conv`, `recurrent` | A convolution can give `kernel`, `stride`, `padding`, `channels`, and `transposed`. A recurrent layer's `type` can be `rnn`, `lstm`, `gru`, or `ssm`. |
| Normalization and regularization | Amber | `norm`, `dropout` | The normalization `type` can be `layer`, `batch`, `group`, or `rms`. Dropout masks some inputs during training. |
| Activation | Green | `activation`, `softmax` | Use `fn` to name an activation such as ReLU. |
| Sampling | Violet | `sample`, `scheduler` | A sample or an update at one diffusion step. |
| Pipeline | Teal | `dataset`, `preprocess`, `model`, `loss`, `optimizer`, `metric`, `store`, `retriever`, `prompt` | Steps in training, inference, or retrieval. A store can hold an index or a checkpoint. |
| Ends | Neutral | `input`, `output`, `state` | What enters and leaves the net. A state names a tensor such as `h_t` where a loop begins again. |
| Join | Neutral | `add`, `concat`, `multiply` | Add, concatenate, or multiply two or more inputs. |
| Shape | Neutral | `reshape`, `split`, `crop`, `pool`, `upsample` | A pool's `op` can be `max`, `avg`, or `global-avg`. Upsampling can give a `scale` and a `mode` of `nearest` or `bilinear`. |
| Math | Neutral | `op` | A named operation such as a matrix product, a scale, or a mask. |
| Plain | Neutral | `block`, `{ custom: string }` | A group such as an encoder layer, or a kind you name. |

The kinds with trained weights are `embedding`, `attention`, `route`, `feed-forward`, `linear`, `conv`, `recurrent`, and `norm`. A `positional-encoding` has trained weights only when its `type` is `learned`. Frozen blocks still hold their weights.

### Links

```ts
type Link = {
  id: Id;
  from: Id;
  to: Id;
  shape?: string;
  label?: string;
  role?: "data" | "skip" | "condition" | "gradient" | "update";
  back?: boolean;
  broadcast?: boolean;
  stopGradient?: boolean;
  paths?: Id[];
  note?: string;
};
```

A link's `from` and `to` name blocks. A link can meet a whole block or one of its contents. It cannot connect a block to its own ancestor or descendant. A self-link is a loop.

The `shape` is text such as `B × n × d_model`, and its `label` names what it carries, such as `Q` or `K, V`.

| Role | What the link carries |
|---|---|
| `data` | The ordinary input to the next block. This is the default. |
| `skip` | An earlier result past one or more blocks. In the [residual block](../fixtures/nets/valid/residual-block.grooph-net.json), the input goes straight to the sum as well as through a convolution and a normalization. |
| `condition` | Information that guides the step, such as a timestep for a denoiser. |
| `gradient` | A gradient from the loss. |
| `update` | A change to the weights from the optimizer. |

In the built-in training loops, the loss block averages the batch loss and sends its parameter gradients (`∇θ L`) to the optimizer. The optimizer sends an `update` back to the blocks with trained weights.

Set `broadcast` to `true` to reach every copy in a series. Set `stopGradient` to `true` to prevent a gradient from flowing back along the link.

Set `back` to `true` on the link that closes a loop, including a self-link. In the training pipeline, the link from the optimizer back to the classifier has both `"role": "update"` and `"back": true`.

## 2. Paths, symbols, and sources

A path names a route through the net. In the training pipeline, training and inference both use the classifier. The classifier leaves out `paths`, so it belongs to every path. The loss lists only `["train"]`, and the prediction lists only `["infer"]`. The same rule applies to links. An empty list puts a block or link on no path.

A link can use only paths shared by both ends. A child can use only its parent's paths. For example, a link from the classifier to the loss needs `"paths": ["train"]` too. Each path needs at least one block or link that names it explicitly.

Each symbol has a unique, case-sensitive name and can give its value and meaning. With `{ "name": "N", "value": "6", "meaning": "Encoder layers" }` in `symbols`, an encoder block can say `"repeat": "N"`. A symbol can also stand for a dimension in a shape. The `concrete` drawing option substitutes known values in repeats, shapes, and parameter values, so `N` becomes `6` and `B × n × d_model` becomes `B × n × 512` when `d_model` is `512`.

List the papers or pages the net comes from in `sources`. Give each a title. The authors, year, URL, and figure number help a reader find the original.

## 3. Checks

Each issue has `{ code, severity, message, at }`. The `at` list names the ids involved. A code starting with `E_` is an error and one starting with `W_` is a warning. Only a net that passes the schema gets the remaining checks.

| Code | Rule |
|---|---|
| `E_SCHEMA` | The text is invalid JSON, a field fails the schema, or a list exceeds its limit. A numeric `repeat` must be a whole number of at least 2. The message gives the JSON pointer. |
| `E_DUPLICATE_ID` | An id occurs more than once across the net, its paths, its blocks, and its links. |
| `E_DUPLICATE_SYMBOL` | Two symbols have the same name. |
| `E_DANGLING_REF` | A link endpoint or parent names no block, or a block or link lists an unknown path. |
| `E_NEST_CYCLE` | Following a block's parents leads back to that block. |
| `E_LINK_TO_OWN_INSIDE` | A link connects a block and one of its contents, in either direction and at any depth. |
| `W_CYCLE_NOT_MARKED` | After removing the links marked `back`, a cycle remains. Each group of blocks that can all reach one another gets one warning, as does a block linked to itself. |
| `W_BACK_NOT_CYCLE` | A link marked `back` closes no cycle. No route leads from its `to` block to its `from` block. |
| `W_JOIN_ONE_INPUT` | An `add`, `concat`, or `multiply` has fewer than two inputs. A parallel repeat supplies one per copy. |
| `W_ADD_SHAPES_DIFFER` | Two inputs to an `add` or `multiply` give shapes that cannot broadcast together. |
| `W_KEEPS_SHAPE_CHANGED` | A `norm`, `activation`, `dropout`, or `softmax` has a single `data` input with a shape, and a `data` or `skip` output gives a different shape. Activations with `fn` of `glu`, `swiglu`, `geglu`, or `maxout` are exempt in any letter case. |
| `W_ISOLATED_BLOCK` | A block contains no other block and has no links in or out. |
| `W_REPEAT_UNDEFINED` | A string in `repeat` matches no symbol's name. |
| `W_PATH_EMPTY` | No block or link explicitly lists the path. |
| `W_PATH_MISMATCH` | A link is on a path missing from one of its ends, a block is on a path missing from its parent, or a link on no path connects blocks with no shared path. |
| `W_UNKNOWN_PARAM_VALUE` | A parameter with a list of choices in the kinds table has a value outside that list. The document keeps the value. |
| `W_PLACE_COLLISION` | Two siblings pin both the same rank and the same lane. This includes blocks at the top level. |
| `W_UNKNOWN_KEY` | The schema does not recognize a key. The document keeps it. |
| `W_DOC_TOO_LARGE` | The canonical form exceeds 48,000 characters. Use `repeat` for identical layers or split the net. |

Net, path, and symbol names and source titles must contain a nonspace character. The same rule applies to custom kinds, repeat symbols, weight names, parameter names, and link shapes.

Before checking the fields, grooph refuses more than 1,000 blocks, 4,000 links, 50 paths, 200 symbols, or 200 sources. The `paths` lists on blocks and links can hold up to 10,000 entries in all.

Cycle checks use the same nesting levels as the layout. For example, if a layer inside a model feeds a loss and an optimizer updates the model, the cycle runs through the model, the loss, and the optimizer.

Joins and shape checks consider each path the block is on separately. Gradients and updates do not count as join inputs. A link leaving a parallel repeat supplies one input per copy, even when it starts inside the repeat.

The shape checks compare the text you give. They split dimensions on `×`, `*`, `,`, and an `x` standing alone between spaces or digits. So `64x56x56` and `(64, 56, 56)` agree, and names such as `x0`, `2x`, and `max_len` stay intact. The checks ignore case, remaining whitespace, parentheses or brackets around the whole shape, and a trailing comma. They never infer a missing shape.

For `add` and `multiply`, line up dimensions from the right. Fill in missing dimensions on the left with `1`. Each pair must be equal or include a `1`. For example, `B × h × n × n` and `n × n` broadcast together. A single dimension such as `x_t` broadcasts with any shape. A block that keeps its input shape needs an exact match after the text cleanup, even when the two shapes could broadcast.

## 4. Canonical form

As in a [graph](graph-ir.md#7-canonical-form), the file uses two spaces per indent, LF line endings, and one trailing newline. Keys follow the types in §1. Arrays keep their order. Parameter names are sorted alphabetically. Unknown keys follow the known keys in alphabetical order. Writing the canonical form again gives the same bytes.

## 5. Operations

`applyNetOps(net, ops)` returns `{ net, issues }`. Operations run in order, so a link can use a block added earlier in the same list. A missing id or a duplicate id stops the list. If an operation fails or the result has a new error, the original net comes back unchanged. An error is new if its code and location (the ids in `at`) did not occur together before the edit. You can repair errors one at a time. The edited net comes back with its remaining errors and warnings.

Each operation has an `op` field and the arguments below. A patch replaces the fields it names. Set a field to `null` to remove it. In TypeScript, `undefined` works too. Removing a required field fails the schema check. An id stays fixed.

| Operation | Arguments | Change |
|---|---|---|
| `addBlock` | `block` | Append a block. |
| `removeBlock` | `id` | Remove the block, everything nested inside it, and all links touching any of them. |
| `setBlock` | `id`, `patch` | Change a block's fields. |
| `nest` | `id`, `parent` | Put a block inside another block. |
| `unnest` | `id` | Move a block to the top level. |
| `connect` | `link` | Append a link between existing blocks. |
| `removeLink` | `id` | Remove a link. |
| `setLink` | `id`, `patch` | Change a link's fields, including its endpoints. |
| `addPath` | `path` | Append a path. |
| `removePath` | `id` | Remove a path and its id from every block and link that lists it. Removing the last path clears all memberships. |
| `setSymbol` | `symbol` | Add a symbol or replace the one with the same name in place. |
| `removeSymbol` | `name` | Remove a symbol. A block still repeating it gets a warning. |
| `setNet` | `patch` | Change the name, description, flow, or sources. |

`newBlockId(net, kind)` and `newLinkId(net, from, to)` suggest unused ids. If `linear` is taken, the next block gets `linear-2`, then `linear-3`, and so on.

## 6. Pictures and commands

In [Inputs to attention](../fixtures/nets/valid/projections-example.grooph-net.json), the [folded picture](../fixtures/nets/pictures/projections-example.light.svg) has one arrow labeled “Q, K, V.” In the [open picture](../fixtures/nets/pictures/projections-example.light.open-all.svg), you can follow each of those inputs through its own projection. Both pictures come from the same file.

### Reading the picture

- A box gives the block's name and parameters. The color tells you the family (see section 1). The Ink theme uses one ink and omits the family swatches. A true setting such as `masked` appears by name. The SVG keeps the full name and parameters in the box's title if the text runs long.
- A corner dot marks a block with trained weights, including a folded box that contains such a block. A dashed border and a lock mean the weights stay fixed here. Matching badges such as **W1** identify blocks that share weights. The key names the tie.
- Inputs and outputs are plain text. A pill holds a state. A wave in a circle means sinusoidal position information. Other position encodings use the embedding color in a box. A pipeline block has a small mark for its kind, such as a cylinder for a dataset or store.
- A circled plus adds, a pair of bars concatenates, and a circled cross multiplies element by element.
- A frame shows a block's contents. A folded box has a triangle and a count of the blocks directly inside. An arrow to the whole block ends at its frame when open. An arrow to a hidden block ends at the outermost fold.
- **N ×** beside a frame or **× N** on a stack means N copies. A fan of copies means they run in parallel.
- Each arrow points to the block that receives the data. The label near the arrowhead names it, and the text beside the line gives its shape. A skip runs beside the blocks it passes. A dotted line carries a condition. Short dashes carry a gradient, and alternating dashes and dots carry an update. A fork marks a broadcast to every copy. A return runs in the margin. Two slashes across a line stop the gradient.
- Tags name the paths that use a block. A link has a tag when it belongs to fewer paths than both ends. Compare [all paths](../fixtures/nets/pictures/training-pipeline.light.svg), [training](../fixtures/nets/pictures/training-pipeline.train.svg), and [inference](../fixtures/nets/pictures/training-pipeline.infer.svg). With one path selected, the rest fades.
- The key below the drawing covers the families, marks, lines, path tags, and weight ties in use. The symbols and the first source's credit follow it.

### Drawing options

The phone layout starts at 400 units across. It draws a `right` or `left` net down the page. When space is tight, the drawing removes the spaces around × in shapes and narrows boxes to fit their contents. A wider diagram gets more room without reducing the type size. Each block can still set its own direction inside its frame.

| On `grooph image` | In `render` | Effect |
|---|---|---|
| `--layout wide` | `layout: "wide"` | Keep the net's direction. The other choice is `phone`. |
| `--open projections` | `open: ["projections"]` | Show the contents of a block. |
| `--close classifier` | `close: ["classifier"]` | Fold a block. Repeat either flag for more ids, or use `all` (the string `"all"` in code). A named block takes priority over `all`. For the same request in both lists, `close` wins. |
| `--path train` | `path: "train"` | Name the selected path at the top and fade what it leaves out. |
| `--concrete` | `concrete: true` | Put known symbol values in shapes, repeats, and parameters. |
| `--formulas` | `formulas: true` | Print each block's equation. |
| `--notes` | `notes: true` | Print each block's note. |
| `--no-legend` | `legend: false` | Omit the key. Keep the symbols and credit. |
| `--theme blueprint-dark` | `theme: "blueprint-dark"` | Choose a [theme and form](exports.md#themes). An SVG follows the viewer's light or dark setting by default. |

For a PNG, use `--out picture.png`. The default is light at three pixels per unit. Use `--scale 2` for two.

### On a page

Nets have a separate script so a page that never draws a net never loads the code for one. Serve both files from `dist/browser/` alongside the page and call `drawAll` after both load.

```html
<script src="./grooph.global.js"></script>
<script src="./grooph-net.global.js"></script>
<script>grooph.drawAll();</script>
```

With ES modules, add `import "grooph/browser/net"` alongside `import { render, mount, drawAll } from "grooph/browser"`. All three [drawing functions](exports.md#on-any-page-without-an-iframe) accept the options above. A net has no `view` option. For `drawAll`, set options on the document's element, such as `data-open="classifier"` and `data-path="infer"` for the training pipeline.

### The outline and Mermaid

`netOutline(net)` gives one line per block in layout order. Indentation shows nesting, even inside folds. Each line includes the kind, parameters, repeat, paths, equation, note, and the shapes coming in and going out. The SVG uses it as its description. `netOutlineMarkdown(net)` and `grooph outline` give the same information as a nested list.

`netMermaid(net)` and `grooph mermaid` write a flowchart in the net's direction. A subgraph shows each block with contents and gives its repeat in the title. Ends use stadiums, joins use circles, and the other blocks use rounded boxes. Classes carry the family colors. A link can say both its label and its shape. Skips are thick. Conditions, gradients, updates, and returns are dotted. Each link sits in the innermost subgraph containing both ends. A self-link on a whole subgraph appears as a comment because Mermaid cannot lay out that loop. Mermaid can ignore a subgraph's direction when one of its nodes connects outside it. The flowchart omits broadcast marks, gradient stops, and the distinction between parallel and serial copies. Keep the JSON for editing. The flowchart leaves out parameters, paths, and symbol definitions, and `grooph import` reads Mermaid as a graph.

### Commands

From the repository root, use the [training pipeline](../fixtures/nets/valid/training-pipeline.grooph-net.json) to try each command.

```sh
net=fixtures/nets/valid/training-pipeline.grooph-net.json
grooph validate "$net"
grooph shape "$net"
grooph canonicalize "$net"
grooph image "$net" --path train --formulas --theme blueprint-dark --out training.svg
grooph outline "$net" --out training.md
grooph mermaid "$net" --out training.mmd
grooph share "$net" --out copy.grooph-net.json
echo '[{"op":"setBlock","id":"classifier","patch":{"collapsed":true}}]' > ops.json
grooph apply copy.grooph-net.json ops.json --write
```

`validate` exits with code 1 on an error. See the [rule reference](rules.md#nets) for examples. `shape` counts the blocks, links, and paths. `canonicalize` prints the JSON by default. With `--write`, it rewrites the file. `apply` tries the [operations](#5-operations) without saving unless you give `--write`. An error leaves the file alone.

`share` puts the whole net in the link. For a long link, send the JSON from `--out` instead. Nets can open in the app, but `grooph embed` does not take them.

## In the app

In [Templates](https://ryanjosephkamp.github.io/grooph/#/templates), pick an architecture below the plans. **Use** asks for a name and makes a copy with a new id. In the [library](https://ryanjosephkamp.github.io/grooph/#/build), import a `.grooph-net.json` file or paste its JSON. The **Nets** list shows the copies in this browser on this device. Open the menu beside a net to duplicate or delete it.

Choose **New net** in the library and give it a name. It starts with an input and an output. To put a layer between them, select the input, choose **Add**, and pick **Linear**. The new layer is already connected to the input. Choose **Connect**, then tap the output.

Tap a block or link in the picture or outline to edit it. Tap the net’s title to edit its name, description, flow, sources, symbols, and paths. Changes save on this device. **Undo** and **Redo** work in text fields too. Choose an issue in the checks to see the object it names.

**Add** puts a new block inside a group or a block with contents. To open or shut a box, select it and choose **Open** or **Shut**, or double-tap it. **Shut by default** sets how it opens next time. Under **More**, set a rank or lane to guide the layout.

Architecture previews and shared links open read-only. Tap a box to open or shut it. **Keep** saves an editable copy of a shared net on this device. Anyone with the link can read the whole net, including the insides of shut blocks.

Choose a path to fade the rest of the picture. Under **Show**, switch concrete values, formulas, notes, or the key on or off, or open or shut all blocks. On a phone, **Fit** fits the width. On a computer, **Fit** keeps the scale between 75% and 100% and starts at the input end. **Whole** shows the entire picture.

**Export** saves the current picture as SVG or PNG (twice the width and height), or the net in another [look](exports.md#looks). The Mermaid flowchart, Markdown outline, JSON document, and **Copy link** carry the whole net. Changing the view leaves the saved document alone.

## The built-in architectures

`grooph template list` lists eight architectures after the plans. Each is a complete net with no slots. `grooph template show` prints the full outline, and `grooph template use` saves a version 1 copy. With `--name`, the new name supplies the id. Without it, the copy keeps the original name and id.

```sh
grooph template show transformer
grooph template use transformer --name "Translation" --out translation.grooph-net.json
grooph image translation.grooph-net.json --open dec-layer --open dec-cross-attn --out cross.svg
```

The pictures below show which boxes start folded. The [catalog](../architectures/README.md) links to the JSON, both forms of each picture, and the Mermaid flowcharts.

### Transformer

Every decoder layer takes keys and values from the encoder. Open `dec-layer`, `dec-mha`, and `dec-self-sdpa` to see how the mask keeps later tokens out of the first attention step. [Vaswani et al., 2017, Figure 1](https://arxiv.org/abs/1706.03762).

[![Encoder and decoder with shared embeddings and a return for the next token](../architectures/pictures/transformer.svg)](../architectures/transformer.grooph-net.json)

### GPT-2 small

Both shortcuts start before layer normalization, and one more normalization follows the stack. Compare the [GPT-2 design](https://cdn.openai.com/better-language-models/language_models_are_unsupervised_multitask_learners.pdf) (Radford et al., 2019) with the [decoder-only design in GPT-1](https://cdn.openai.com/research-covers/language-unsupervised/language_understanding_paper.pdf) (Radford et al., 2018).

[![GPT-2 decoder with two residual connections and a tied output head](../architectures/pictures/gpt-decoder.svg)](../architectures/gpt-decoder.grooph-net.json)

### ResNet blocks

The outer blocks keep their input shape. In the middle block, a projection brings the shortcut to the same size as the main branch. [He et al., 2015, Figures 2 and 5](https://arxiv.org/abs/1512.03385).

[![Basic, downsampling, and bottleneck blocks side by side](../architectures/pictures/resnet-block.svg)](../architectures/resnet-block.grooph-net.json)

### U-Net

Each unpadded 3 × 3 convolution removes a pixel from every edge. Open an upward level to see how much of the copied feature map gets cropped before concatenation. [Ronneberger et al., 2015, Figure 1](https://arxiv.org/abs/1505.04597).

[![Four skips connect the two sides of U-Net above the 1024-channel bottom](../architectures/pictures/unet.svg)](../architectures/unet.grooph-net.json)

### Image classifier

The last pool leaves 16 maps of 4 × 4 pixels each, so the first linear layer takes 256 numbers. Training sends the logits directly to cross-entropy, which applies softmax itself. Adapted from [LeCun et al., 1998](https://doi.org/10.1109/5.726791).

[![Two convolution stages and separate paths for loss and class probabilities](../architectures/pictures/cnn-classifier.svg)](../architectures/cnn-classifier.grooph-net.json)

### Variational autoencoder

The encoder's mean and log variance go to both the sample and the KL term. Generation starts with a draw from the prior and skips the encoder. [Kingma and Welling, 2013](https://arxiv.org/abs/1312.6114).

[![Training and generation share a decoder](../architectures/pictures/vae.svg)](../architectures/vae.grooph-net.json)

### Denoising diffusion

Training compares the predicted noise with the noise that went into the image. Sampling runs the reverse step repeatedly and adds no new noise at the final step. [Ho et al., 2020, Algorithms 1 and 2](https://arxiv.org/abs/2006.11239).

[![Noise prediction during training and a reverse loop during sampling](../architectures/pictures/diffusion-loop.svg)](../architectures/diffusion-loop.grooph-net.json)

### Retrieval-augmented generation

The question goes to both the retriever and the prompt, and one embedding function serves both documents and questions. [Lewis et al., 2020](https://arxiv.org/abs/2005.11401) used separate encoders, froze the document encoder, and marginalized the BART generator's predictions over passages.

[![Indexing stores text beside vectors, and the query retrieves passages for the answer](../architectures/pictures/rag-pipeline.svg)](../architectures/rag-pipeline.grooph-net.json)
