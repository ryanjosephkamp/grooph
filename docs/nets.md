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
  flow?: "down" | "up" | "right";
  symbols?: NetSymbol[];
  paths?: NetPath[];
  blocks: Block[];
  links: Link[];
};

type Source = { title: string; authors?: string; year?: number; url?: string; figure?: string };
type NetSymbol = { name: string; value?: string; meaning?: string };
type NetPath = { id: Id; name: string; description?: string };
```

`groophNet` identifies the document and gives the schema version. The net's own `version` is a nonnegative integer. `flow` gives the direction data moves in the picture. It defaults to `down`.

### Blocks

```ts
type Block = {
  id: Id;
  kind: BlockKind | { custom: string };
  name?: string;
  parent?: Id;
  repeat?: number | string;
  collapsed?: boolean;
  params?: Record<string, string | number | boolean>;
  paths?: Id[];
  note?: string;
  place?: { rank?: number; lane?: number };
};
```

A block can hold other blocks. Set the inner block's `parent` to the outer block's id. For example, a block of kind `attention` can hold three projections and a smaller attention block. Set `collapsed` to `true` to show the outer block as one box. Its contents and their links stay in the document.

Use `repeat` for a stack of identical layers. Give a positive integer, or give a symbol's name and list it in `symbols`. Six encoder layers need just one block with `"repeat": 6`. The links into and out of the block describe each copy.

`params` holds the settings a reader needs. Each value is a string, a number, or a boolean. A `note` gives the reader one line of explanation. The optional `place` suggests a rank and a lane among the block's siblings.

### Block kinds

Each built-in `BlockKind` belongs to one family. When a block has no `name`, its kind supplies one. For example, `positional-encoding` gives “Positional encoding,” `feed-forward` gives “Feed forward,” and `norm` gives “Norm.” For a kind outside the table, use one line of text, such as `{ "custom": "Rotate pairs" }`.

| Family | Kinds | What they describe |
|---|---|---|
| Ends | `input`, `output` | What enters and leaves the net. |
| Embedding | `embedding`, `positional-encoding` | A vector for each item and the information about its position. |
| Attention | `attention` | The number of `heads` and whether attention is `masked` or `cross`. |
| Dense | `feed-forward`, `linear` | A feed-forward network or one linear projection. |
| Normalization | `norm` | The `type` can be `layer`, `batch`, `group`, or `rms`. |
| Activation | `activation`, `softmax`, `dropout` | Use `fn` to name an activation such as ReLU. |
| Convolution | `conv`, `pool`, `upsample` | A convolution can give `kernel`, `stride`, `padding`, `channels`, and `transposed`. A pool can give its `op`, such as `max`, `avg`, or `global-avg`. |
| Join | `add`, `concat`, `multiply` | Add, concatenate, or multiply two or more inputs. |
| Shape | `reshape` | Flatten a tensor, split it into heads, or merge the heads. |
| Math | `op` | A named operation such as a matrix product, a scale, or a mask. |
| Sampling | `sample`, `scheduler` | A sample or the update at one diffusion step. |
| Pipeline | `dataset`, `preprocess`, `model`, `loss`, `optimizer`, `metric`, `store`, `retriever`, `prompt` | Steps in training, inference, or retrieval. A store can hold an index or a checkpoint. |
| Plain | `block`, `{ custom: string }` | A group such as an encoder layer, or a kind you name. |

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
  paths?: Id[];
  note?: string;
};
```

Each link runs from one block id to another. Its `shape` is text such as `B × n × d_model`, and its `label` names what it carries, such as `Q` or `K, V`.

| Role | What the link carries |
|---|---|
| `data` | The ordinary input to the next block. This is the default. |
| `skip` | An earlier result past one or more blocks. In the [residual block](../fixtures/nets/valid/residual-block.grooph-net.json), the input goes straight to the sum as well as through a convolution and a normalization. |
| `condition` | Information that guides the step, such as a timestep for a denoiser. |
| `gradient` | A gradient from the loss. |
| `update` | A change to the weights from the optimizer. |

Set `back` to `true` on the link that closes a loop. The role alone leaves the direction unchanged. In the [training pipeline](../fixtures/nets/valid/training-pipeline.grooph-net.json), the link from the optimizer back to the classifier has both `"role": "update"` and `"back": true`.

## 2. Paths, symbols, and sources

A path names a route through the net. In the training pipeline, training and inference both use the classifier. The classifier leaves out `paths`, so it belongs to every path. The loss lists only `["train"]`, and the prediction lists only `["infer"]`. The same rule applies to links. An empty list puts a block or link on no path.

Each symbol has a name and can give its value and meaning. With `{ "name": "N", "value": "6", "meaning": "Encoder layers" }` in `symbols`, an encoder block can say `"repeat": "N"`. A symbol can also stand for a dimension in a shape.

List the papers or pages the net comes from in `sources`. Give each a title. The authors, year, URL, and figure number help a reader find the original.

## 3. Checks

Each issue has `{ code, severity, message, at }`. The `at` list names the ids involved. A code starting with `E_` is an error and one starting with `W_` is a warning. Only a net that passes the schema gets the remaining checks.

| Code | Rule |
|---|---|
| `E_SCHEMA` | The text is invalid JSON, a field fails the schema, or a list exceeds its limit. The message gives the JSON pointer. |
| `E_DUPLICATE_ID` | An id occurs more than once across the net, its paths, its blocks, and its links. |
| `E_DANGLING_REF` | A link endpoint or parent names no block, or a block or link lists an unknown path. |
| `E_NEST_CYCLE` | Following a block's parents leads back to that block. |
| `W_CYCLE_NOT_MARKED` | After removing the links marked `back`, a cycle remains. Each group of blocks that can all reach one another gets one warning, as does a block linked to itself. |
| `W_JOIN_ONE_INPUT` | An `add`, `concat`, or `multiply` has fewer than two incoming links. |
| `W_ADD_SHAPES_DIFFER` | Two links into an `add` or `multiply` give different shapes. |
| `W_KEEPS_SHAPE_CHANGED` | A `norm`, `activation`, `dropout`, or `softmax` has one link in and one out, both give shapes, and the shapes differ. |
| `W_ISOLATED_BLOCK` | A block contains no other block and has no links in or out. |
| `W_REPEAT_UNDEFINED` | A string in `repeat` matches no symbol's name. |
| `W_PATH_EMPTY` | No block explicitly lists the path, even if a link does. |
| `W_UNKNOWN_KEY` | The schema does not recognize a key. The document keeps it. |
| `W_DOC_TOO_LARGE` | The canonical form exceeds 24,000 characters. Use `repeat` for identical layers or split the net. |

Before checking the fields, grooph refuses more than 1,000 blocks, 4,000 links, 50 paths, or 200 symbols.

The shape checks compare the text you give. They ignore case, whitespace, and surrounding parentheses or brackets. They read `×`, `*`, and `,` as the same separator. An `x` between dimensions counts when it has spaces or digits on both sides. So `64x56x56` and `(64, 56, 56)` agree, and the letters in `max` and `x_t` stay put. The checks never infer a missing shape.

## 4. Canonical form

As in a [graph](graph-ir.md#7-canonical-form), the file uses two spaces per indent, LF line endings, and one trailing newline. Keys follow the types in §1. Arrays keep their order. Parameter names are sorted alphabetically. Unknown keys follow the known keys in alphabetical order. Writing the canonical form again gives the same bytes.

## 5. Operations

`applyNetOps(net, ops)` returns `{ net, issues }`. Operations run in order, so a link can use a block added earlier in the same list. A missing id or a duplicate id stops the list. If an operation fails or the final checks find an error, the original net comes back unchanged. Warnings accompany the edited net.

Each operation has an `op` field and the arguments below. A patch replaces the fields it names. In TypeScript, setting a field to `undefined` removes it. An id stays fixed.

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
| `removePath` | `id` | Remove a path and its id from every block and link that lists it. |
| `setSymbol` | `symbol` | Add a symbol or replace the one with the same name in place. |
| `removeSymbol` | `name` | Remove a symbol. A block still repeating it gets a warning. |
| `setNet` | `patch` | Change the name, description, flow, or sources. |

`newBlockId(net, kind)` and `newLinkId(net, from, to)` suggest unused ids. If `linear` is taken, the next block gets `linear-2`, then `linear-3`, and so on.

## 6. Pictures and commands

Drawing comes with the `grooph image` command.
