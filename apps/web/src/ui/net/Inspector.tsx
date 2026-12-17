import { optText, uniqueId, withField } from "@grooph/core";
import {
  BLOCK_LABEL, PARAM_VALUES, blockName, newBlockId,
  type Block, type Link, type Net, type NetFlow, type NetIssue, type NetOp, type Source,
} from "@grooph/core/net";
import { useId, useRef, useState, type ReactNode } from "react";

import { editPath, editSymbol, paramValue, parentChoices, removePath, repeatValue, setParams, setRepeat, type Param } from "../../doc/netEdits.js";
import type { NetStore } from "../../doc/netStore.js";
import { Field, More, NumberInput, Section, Segmented, Select, TextArea, TextInput, Toggle } from "../fields.js";
import { sourceUrl } from "./Details.js";
import { KindDot } from "./KindPicker.js";

type Fields = { net: Net; apply: NetStore["apply"] };
type BlockFields = Fields & { block: Block };

export function ObjectIssues({ issues, id }: { issues: NetIssue[]; id: string }) {
  return (
    <div aria-live="polite">
      {issues.filter((issue) => issue.at.includes(id) || !issue.at.length).map((issue, i) => (
        <p key={i} className={issue.severity === "error" ? "refusal" : "notice"}>{issue.message}</p>
      ))}
    </div>
  );
}

/** A required field can be empty between keystrokes. Keep that text until blur or an undo.
 * The document gets every valid change, including numbers that have a trailing decimal point. */
function Entry({ label, value, change, suggestions, focus, placeholder, normalize, clear }: {
  label: string;
  value: string;
  change: (text: string) => string | void;
  suggestions?: string[];
  clear?: () => void;
  normalize?: (text: string) => string;
  focus?: boolean;
  placeholder?: string;
}) {
  const list = useId();
  const [draft, setDraft] = useState<{ text: string; value: string; error?: string }>();
  const current = draft?.value === value ? draft : undefined;
  return (
    <Field label={label}>
      {(id) => (
        <>
          <input id={id} className="input" value={current?.text ?? value} autoFocus={focus}
            list={suggestions?.length ? list : undefined} autoComplete="off" placeholder={placeholder}
            aria-invalid={!!current?.error} aria-describedby={current?.error ? id + "-error" : undefined}
            data-draft={current && current.text !== value ? "" : undefined}
            onBlur={() => {
              if (current && !current.text.trim()) clear?.();
              setDraft(undefined);
            }} onChange={(e) => {
              const text = e.target.value;
              if (clear && !text.trim()) return setDraft({ text, value });
              const error = change(text);
              setDraft(error ? { text, value, error } : { text, value: normalize?.(text) ?? text });
            }} />
          {!!suggestions?.length && <datalist id={list}>{suggestions.map((s, i) => <option key={i} value={s} />)}</datalist>}
          {current?.error && <div id={id + "-error"} className="field-hint" role="alert">{current.error}</div>}
        </>
      )}
    </Field>
  );
}

function Flow({ value, change, inherit }: { value?: NetFlow; inherit?: boolean; change: (flow?: NetFlow) => void }) {
  return (
    <Select<NetFlow | ""> label="Flow" value={value ?? (inherit ? "" : "down")} onChange={(v) => change(v || undefined)}
      options={[
        ...(inherit ? [{ value: "" as const, label: "Inherit" }] : []), { value: "down", label: "Down" }, { value: "up", label: "Up" },
        { value: "right", label: "Right" }, { value: "left", label: "Left" },
      ]} />
  );
}

function Paths({ net, value, change }: { net: Net; value?: string[]; change: (paths?: string[]) => void }) {
  if (!net.paths?.length && !value) return null;
  return (
    <Section title="Paths">
      <div className="chips" role="group" aria-label="Membership">
        <button type="button" className={value ? "chip" : "chip chip-on"} aria-pressed={!value} onClick={() => change()}>All paths</button>
        {net.paths?.map(({ id, name }, i) => {
          const on = !!value?.includes(id);
          return (
            <button type="button" className={on ? "chip chip-on" : "chip"} key={i} aria-pressed={on}
              onClick={() => change(on ? value!.filter((p) => p !== id) : [...(value ?? []), id])}>{name}</button>
          );
        })}
      </div>
      {value?.length === 0 && <p className="field-hint">On no path.</p>}
    </Section>
  );
}

function Params({ block, apply }: Pick<BlockFields, "block" | "apply">) {
  const { id, kind, params } = block;
  // Integer keys sort ahead of other object keys. Keep the input under the cursor
  // on the same row while a parameter is renamed, even for a name like "2d".
  const nextId = useRef(0);
  const [order, setOrder] = useState(() => Object.keys(params ?? {}).map((name) => ({ name, key: nextId.current++ })));
  const keys = Object.keys(params ?? {});
  if (order.length !== keys.length || order.some(({ name }) => !keys.includes(name))) {
    // Undo or another tab can replace the parameter list.
    setOrder(keys.map((name) => order.find((row) => row.name === name) ?? { name, key: nextId.current++ }));
  }
  const rows = order.map(({ name }): Param => [name, params?.[name] ?? ""]);
  const addButton = useRef<HTMLButtonElement>(null);
  const choices = typeof kind === "string" ? PARAM_VALUES[kind] : undefined;
  const names = Object.keys(choices ?? {});
  function add() {
    const name = names.find((n) => !Object.hasOwn(params ?? {}, n)) ?? uniqueId("param", new Set(Object.keys(params ?? {})));
    if (apply([setParams(id, [...rows, [name, choices?.[name]?.[0] ?? ""]])])) {
      setOrder([...order, { name, key: nextId.current++ }]);
    }
  }
  return (
    <Section title="Parameters">
      {rows.map(([name, value], i) => {
        const options = choices && Object.hasOwn(choices, name) ? choices[name] : undefined;
        const key = `${id}/params/${order[i].key}`;
        return (
          <div className="net-param" key={order[i].key} role="group" aria-label={`Parameter ${name}`}>
            <Entry label="Parameter name" value={name} suggestions={names} change={(text) => {
              if (!text.trim()) return "Give the parameter a name.";
              if (text !== name && Object.hasOwn(params!, text)) return "This name is in use.";
              const next = rows.with(i, [text, value]);
              if (apply([setParams(id, next)], key + "/name")) setOrder(order.with(i, { ...order[i], name: text }));
            }} />
            {options ? (
              <Select label="Value" value={String(value)} options={[...new Set([...options, String(value)])].map((v) => ({ label: v || "Choose…", value: v }))}
                onChange={(v) => apply([setParams(id, rows.with(i, [name, v]))])} />
            ) : (
              <Entry label="Value" value={String(value)} normalize={(v) => String(paramValue(v))} change={(v) => {
                apply([setParams(id, rows.with(i, [name, paramValue(v)]))], key + "/value");
              }} />
            )}
            <button type="button" className="icon-btn" aria-label={`Remove parameter ${name}`}
              onClick={() => {
                if (apply([setParams(id, rows.filter((_, j) => i !== j))])) {
                  setOrder(order.filter((_, j) => i !== j));
                  addButton.current?.focus();
                }
              }}>×</button>
          </div>
        );
      })}
      <button type="button" className="btn" ref={addButton} onClick={add}>Add parameter</button>
    </Section>
  );
}

export function BlockInspector({ net, block, apply, focus, choose, fold, opened, links }: BlockFields & {
  focus: boolean;
  choose: () => void;
  fold: () => void;
  opened?: boolean;
  links?: ReactNode;
}) {
  const { id, kind, place } = block;
  const patch = (patch: Extract<NetOp, { op: "setBlock" }>["patch"], field?: string) =>
    apply([{ op: "setBlock", id, patch }], field && id + "/" + field);
  const parents = parentChoices(net, id);
  const weights = [...new Set(net.blocks.flatMap((b) => b.weights ? [b.weights] : []))];
  return (
    <>
      {opened !== undefined && <div className="inspector-actions">
        <button type="button" className="btn" onClick={fold}>{opened ? "Shut" : "Open"}</button>
      </div>}
      <Entry label="Name" value={block.name ?? ""} focus={focus} placeholder={blockName({ id, kind })}
        change={(v) => { patch({ name: optText(v) ?? null }, "name"); }} />
      <Field label="Kind">
        {(field) => (
          <button id={field} type="button" className="btn" onClick={choose}>
            <KindDot kind={kind} />{typeof kind === "string" ? BLOCK_LABEL[kind] : "Custom"}
          </button>
        )}
      </Field>
      {typeof kind === "object" && (
        <Entry label="Custom kind" value={kind.custom} change={(custom) => {
          if (!custom.trim()) return "Give the kind a name.";
          patch({ kind: { ...kind, custom } }, "kind");
        }} />
      )}
      {links}
      <Params block={block} apply={apply} />
      <Entry label="Repeat" value={String(block.repeat ?? "")} placeholder="2 or more, or a symbol"
        clear={() => apply([setRepeat(id, null)], id + "/repeat")}
        normalize={(text) => String(repeatValue(net, text) ?? "")}
        suggestions={net.symbols?.map((s) => s.name)} change={(text) => {
          const repeat = repeatValue(net, text);
          if (repeat === undefined) return "Enter a whole number of at least 2 or a symbol from this net.";
          apply([setRepeat(id, repeat)], id + "/repeat");
        }} />
      {(block.repeat !== undefined || block.parallel) && (
        <Segmented label="Copies" value={block.parallel ? "parallel" : "series"}
          options={[{ value: "series", label: "In series" }, { value: "parallel", label: "Parallel" }]}
          onChange={(v) => patch({ parallel: v === "parallel" || null })} />
      )}
      <Select label="Inside" value={block.parent ?? ""} options={[
        { value: "", label: "The top level" },
        ...(block.parent && !parents.some((b) => b.id === block.parent)
          ? [{ value: block.parent, label: `Invalid parent (${block.parent})` }] : []),
        ...parents.map((b) => ({ value: b.id, label: `${blockName(b)} (${b.id})` })),
      ]} onChange={(parent) => apply([parent ? { op: "nest", id, parent } : { op: "unnest", id }])} />
      {(opened !== undefined || kind === "block" || block.collapsed) &&
        <Toggle label="Shut by default" checked={!!block.collapsed} onChange={(v) => patch({ collapsed: v || null })} />}
      {opened !== undefined && <Flow inherit value={block.flow} change={(flow) => patch({ flow: flow ?? null })} />}
      <TextInput label="Formula" value={block.formula ?? ""} onChange={(v) => patch({ formula: optText(v) ?? null }, "formula")} />
      <TextArea label="Note" rows={2} value={block.note ?? ""} onChange={(v) => patch({ note: optText(v) ?? null }, "note")} />
      <Entry label="Shared weights" value={block.weights ?? ""} suggestions={weights}
        change={(v) => { patch({ weights: optText(v) ?? null }, "weights"); }} />
      <Toggle label="Frozen" checked={!!block.frozen} onChange={(v) => patch({ frozen: v || null })} />
      <Paths net={net} value={block.paths} change={(paths) => patch({ paths: paths ?? null })} />
      <More title="More">
        {(["rank", "lane"] as const).map((key) => (
          <NumberInput key={key} integer label={key === "rank" ? "Rank" : "Lane"} value={place?.[key]}
            onChange={(value) => {
              const next = withField(place ?? {}, key, value);
              patch({ place: Object.keys(next).length ? next : null }, "place/" + key);
            }} />
        ))}
      </More>
    </>
  );
}

export function LinkInspector({ net, link, apply, select }: Fields & { link: Link; select: (id: string) => void }) {
  const patch = (patch: Extract<NetOp, { op: "setLink" }>["patch"], field?: string) =>
    apply([{ op: "setLink", id: link.id, patch }], field && link.id + "/" + field);
  return (
    <>
      <div className="inspector-actions">
        {(["from", "to"] as const).map((end) => {
          const block = net.blocks.find((b) => b.id === link[end]);
          return (
            <button type="button" key={end} className="btn" onClick={() => select(link[end])}>
              {end === "from" ? "From" : "To"} {block ? blockName(block) : link[end]}
            </button>
          );
        })}
      </div>
      <TextInput label="Shape" value={link.shape ?? ""} onChange={(v) => patch({ shape: optText(v) ?? null }, "shape")} />
      <TextInput label="Label" value={link.label ?? ""} onChange={(v) => patch({ label: optText(v) ?? null }, "label")} />
      <Select label="Role" value={link.role ?? "data"} options={[
        { value: "data", label: "Data" }, { value: "skip", label: "Skip" }, { value: "condition", label: "Condition" },
        { value: "gradient", label: "Gradient" }, { value: "update", label: "Update" },
      ]} onChange={(role) => patch({ role })} />
      <Toggle label="Back" checked={!!link.back} onChange={(v) => patch({ back: v || null })} />
      <Toggle label="Broadcast" checked={!!link.broadcast} onChange={(v) => patch({ broadcast: v || null })} />
      <Toggle label="Stop gradient" checked={!!link.stopGradient} onChange={(v) => patch({ stopGradient: v || null })} />
      <Paths net={net} value={link.paths} change={(paths) => patch({ paths: paths ?? null })} />
      <TextArea label="Note" rows={2} value={link.note ?? ""} onChange={(v) => patch({ note: optText(v) ?? null }, "note")} />
    </>
  );
}

export function NetInspector({ net, apply, issues }: Fields & { issues: NetIssue[] }) {
  const { sources = [], symbols = [], paths = [] } = net;
  const addSource = useRef<HTMLButtonElement>(null);
  const addSymbol = useRef<HTMLButtonElement>(null);
  const addPath = useRef<HTMLButtonElement>(null);
  const [removing, setRemoving] = useState<string>();
  const saveSources = (next: Source[], field?: string) =>
    apply([{ op: "setNet", patch: { sources: next.length ? next : null } }], field);
  return (
    <>
      <Entry label="Name" value={net.name} change={(name) => {
        if (!name.trim()) return "Give the net a name.";
        apply([{ op: "setNet", patch: { name } }], net.id + "/name");
      }} />
      <TextArea label="Description" value={net.description ?? ""}
        onChange={(v) => apply([{ op: "setNet", patch: { description: optText(v) ?? null } }], net.id + "/description")} />
      <Flow value={net.flow} change={(flow) => apply([{ op: "setNet", patch: { flow: flow ?? null } }])} />
      <Section title="Sources">
        {sources.map((source, i) => {
          const set = (next: Source, key: string) => saveSources(sources.with(i, next), `sources/${i}/${key}`);
          return (
            <div className="card" key={i} role="group" aria-label={`Source ${i + 1}`}>
              <Entry label="Title" value={source.title} change={(title) => {
                if (!title.trim()) return "Give the source a title.";
                set({ ...source, title }, "title");
              }} />
              <TextInput label="Authors" value={source.authors ?? ""} onChange={(v) => set(withField(source, "authors", optText(v)), "authors")} />
              <NumberInput integer label="Year" value={source.year} onChange={(v) => set(withField(source, "year", v), "year")} />
              <TextInput label="Link" value={source.url ?? ""}
                hint={source.url && !sourceUrl(source.url) ? "Use an http:// or https:// address without credentials to make this a link." : undefined}
                onChange={(v) => set(withField(source, "url", optText(v)), "url")} />
              <TextInput label="Figure" value={source.figure ?? ""} onChange={(v) => set(withField(source, "figure", optText(v)), "figure")} />
              <button type="button" className="btn btn-danger-text" onClick={() => { if (saveSources(sources.filter((_, j) => i !== j))) addSource.current?.focus(); }}>
                Remove source
              </button>
            </div>
          );
        })}
        <button type="button" className="btn" ref={addSource} onClick={() => saveSources([...sources, { title: "New source" }])}>Add source</button>
      </Section>
      <Section title="Symbols">
        {symbols.map((symbol, i) => (
          <div className="card" key={i} role="group" aria-label={`Symbol ${i + 1}`}>
            <Entry label="Symbol name" value={symbol.name} change={(name) => {
              if (!name.trim()) return "Give the symbol a name.";
              if (symbols.some((s, j) => j !== i && s.name === name)) return "This symbol is in use.";
              apply(editSymbol(net, i, { ...symbol, name }), `symbols/${i}/name`);
            }} />
            {(["value", "meaning"] as const).map((key) => (
              <TextInput key={key} label={key === "value" ? "Value" : "Meaning"} value={symbol[key] ?? ""}
                onChange={(v) => apply(editSymbol(net, i, withField(symbol, key, optText(v))), `symbols/${i}/${key}`)} />
            ))}
            <button type="button" className="btn btn-danger-text" onClick={() => { if (apply([{ op: "removeSymbol", name: symbol.name }])) addSymbol.current?.focus(); }}>
              Remove symbol
            </button>
          </div>
        ))}
        <button type="button" className="btn" ref={addSymbol} onClick={() => {
          const name = uniqueId("N", new Set(symbols.map((s) => s.name)));
          apply([{ op: "setSymbol", symbol: { name } }]);
        }}>Add symbol</button>
      </Section>
      <Section title="Paths">
        {paths.map((path, i) => (
          <div className="card" key={i} role="group" aria-label={`Path ${i + 1}`} data-path-id={path.id}>
            <ObjectIssues issues={issues} id={path.id} />
            <Entry label="Path id" value={path.id} change={(id) => {
              if (!/^[a-z][a-z0-9-]*$/.test(id)) return "Start with a lowercase letter. Use lowercase letters, digits, and hyphens.";
              if (id !== path.id && (net.id === id || [...net.blocks, ...net.links, ...paths].some((item) => item.id === id))) {
                return "This id is in use.";
              }
              apply(editPath(net, i, { ...path, id }), `paths/${i}/id`);
            }} />
            <Entry label="Path name" value={path.name} change={(name) => {
              if (!name.trim()) return "Give the path a name.";
              apply(editPath(net, i, { ...path, name }), `paths/${i}/name`);
            }} />
            <TextInput label="Path description" value={path.description ?? ""}
              onChange={(v) => apply(editPath(net, i, withField(path, "description", optText(v))), `paths/${i}/description`)} />
            {removing === path.id ? (
              <>
                <p role="alert">Remove {path.name} from the net and every block and link that lists it?</p>
                <div className="inspector-actions">
                  <button type="button" className="btn btn-danger" autoFocus onClick={() => {
                    if (apply([removePath(path.id)])) addPath.current?.focus();
                    setRemoving(undefined);
                  }}>Remove everywhere</button>
                  <button type="button" className="btn" onClick={() => { setRemoving(undefined); addPath.current?.focus(); }}>Cancel</button>
                </div>
              </>
            ) : <button type="button" className="btn btn-danger-text" onClick={() => setRemoving(path.id)}>Remove path</button>}
          </div>
        ))}
        <button type="button" className="btn" ref={addPath} onClick={() => {
          const id = newBlockId(net, { custom: "path" });
          apply([{ op: "addPath", path: { id, name: "New path" } }]);
        }}>Add path</button>
      </Section>
    </>
  );
}
