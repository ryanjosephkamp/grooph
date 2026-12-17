import { BLOCK_FAMILY, BLOCK_KINDS, BLOCK_LABEL, type Block, type BlockKind, type Family } from "@grooph/core/net";
import { useState } from "react";

import { Section, TextInput } from "../fields.js";

const descriptions: Record<BlockKind, string> = {
  embedding: "Look up a vector for each item.",
  "positional-encoding": "Encode each item’s position.",
  attention: "Mix values using queries and keys.",
  route: "Choose which experts receive an input.",
  "feed-forward": "Apply a stack of layers to each position.",
  linear: "Project features with a weight matrix.",
  conv: "Slide a filter over the input.",
  recurrent: "Carry a state from one step to the next.",
  norm: "Normalize a group of values.",
  dropout: "Mask random values during training.",
  activation: "Apply a nonlinear function.",
  softmax: "Turn scores into probabilities.",
  sample: "Draw a value from a distribution.",
  scheduler: "Set the next step in a schedule.",
  input: "Data entering the net.",
  output: "A result leaving the net.",
  state: "Keep a value between steps.",
  add: "Sum the inputs element by element.",
  concat: "Join inputs along one dimension.",
  multiply: "Multiply inputs element by element.",
  reshape: "Change the dimensions of a tensor.",
  split: "Divide a tensor into parts.",
  crop: "Keep a region of the input.",
  pool: "Combine nearby values.",
  upsample: "Increase the resolution.",
  op: "Name a mathematical operation.",
  block: "Group blocks inside a box.",
  dataset: "Supply examples.",
  preprocess: "Prepare the input data.",
  model: "Run a trained network.",
  loss: "Measure the prediction error.",
  optimizer: "Use gradients to update weights.",
  metric: "Measure performance.",
  store: "Keep an index or checkpoint.",
  retriever: "Find relevant items in a collection.",
  prompt: "Assemble instructions and context.",
};

const colors: Partial<Record<Family, string>> = {
  embedding: "loop-3", attention: "loop-2", layers: "kind-check", normalization: "warning",
  activation: "ok", sampling: "loop-0", pipeline: "loop-1",
};

export function KindDot({ kind }: { kind: Block["kind"] }) {
  const family = typeof kind === "string" ? BLOCK_FAMILY[kind] : "plain";
  return <span className="net-kind-dot" style={{ background: `var(--${colors[family] ?? "ink-3"})` }} />;
}

export function KindPicker({ current, choose }: { current?: Block["kind"]; choose: (kind: Block["kind"]) => void }) {
  const [custom, setCustom] = useState(typeof current === "object" ? current.custom : "");
  return (
    <div className="inspector net-kinds" onKeyDown={(e) => {
      if (!(e.target instanceof HTMLButtonElement) || !e.target.matches(".net-kind")) return;
      const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".net-kind")];
      const index = buttons.indexOf(e.target);
      const next = e.key === "ArrowDown" ? index + 1 : e.key === "ArrowUp" ? index - 1 :
        e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : undefined;
      if (next === undefined) return;
      e.preventDefault();
      buttons[(next + buttons.length) % buttons.length].focus();
    }}>
      {[false, true].map((pipeline) => (
        <Section key={String(pipeline)} title={pipeline ? "Pipeline blocks" : "Model layers"}>
          {BLOCK_KINDS.filter((kind) => (BLOCK_FAMILY[kind] === "pipeline") === pipeline).map((kind) => (
            <button key={kind} type="button" className="net-kind" aria-label={BLOCK_LABEL[kind]}
              aria-describedby={`kind-${kind}`} autoFocus={kind === (current ?? BLOCK_KINDS[0])}
              aria-pressed={current === kind} onClick={() => choose(kind)}>
              <KindDot kind={kind} />
              <span><strong>{BLOCK_LABEL[kind]}</strong><span id={`kind-${kind}`} className="muted">{descriptions[kind]}</span></span>
            </button>
          ))}
        </Section>
      ))}
      <form data-own-undo="" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) choose({ custom: custom.trim() }); }}>
        <TextInput label="Custom kind" value={custom} onChange={setCustom} />
        <button type="submit" className="btn" disabled={!custom.trim()}>Use custom kind</button>
      </form>
    </div>
  );
}
