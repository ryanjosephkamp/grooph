import { applyNetOps, canonicalizeNet, validateNet, type Net, type NetIssue, type NetOp } from "@grooph/core/net";

import { NetConflict, type NetRecord } from "../store/nets.js";
import { MERGE_WINDOW_MS, UNDO_LIMIT } from "./store.js";

type Snapshot = {
  net: Net;
  drawing: Net;
  issues: NetIssue[];
  refusal?: string;
  saving: "saving" | "saved" | "failed";
  conflict?: NetConflict["reason"];
  canUndo: boolean;
  canRedo: boolean;
};

type Step = { net: Net; bytes: number };
const historyBytes = 20_000_000;
const initial = (net: Net): Snapshot => ({
  net, drawing: net, issues: validateNet(net), saving: "saved", canUndo: false, canRedo: false,
});

/** The editor owns immutable snapshots. Only the current one needs a validation result. */
export class NetStore {
  private state: Snapshot;
  private readonly listeners = new Set<() => void>();
  private readonly past: Step[] = [];
  private readonly future: Step[] = [];
  private typing?: { field: string; at: number };
  private timer?: ReturnType<typeof setTimeout>;
  private redraw?: ReturnType<typeof setTimeout>;
  private writing?: Promise<void>;

  constructor(net: Net, private readonly save: (net: Net, updatedAt: number) => Promise<NetRecord | void>, private updatedAt = 0) {
    this.state = initial(net);
  }

  get = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(change: Partial<Snapshot>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  dismiss = () => {
    if (this.state.refusal) this.update({ refusal: undefined });
  };

  /** A focus check can read our own pending transaction. Wait for its timestamp before comparing. */
  async receive(record: NetRecord | undefined, reload = false) {
    if (this.writing) await this.writing;
    if (record && record.updatedAt <= this.updatedAt) return;
    if (!record || (!reload && this.state.saving !== "saved")) {
      this.conflict(record ? "changed" : "deleted");
      return;
    }
    clearTimeout(this.timer);
    clearTimeout(this.redraw);
    this.redraw = undefined;
    this.past.length = this.future.length = 0;
    this.typing = undefined;
    this.updatedAt = record.updatedAt;
    this.update({ ...initial(record.net), conflict: undefined, refusal: undefined });
  }

  private conflict(reason: NetConflict["reason"]) {
    clearTimeout(this.timer);
    this.update({ conflict: reason, saving: "failed" });
  }

  private remember(stack: Step[], net: Net) {
    stack.push({ net, bytes: new TextEncoder().encode(JSON.stringify(net)).length });
    let bytes = [...this.past, ...this.future].reduce((sum, step) => sum + step.bytes, 0);
    while (this.past.length + this.future.length > UNDO_LIMIT || bytes > historyBytes) {
      bytes -= (this.past.shift() ?? this.future.shift()!).bytes;
    }
  }

  /** Only typing supplies a field key. A tap or a history step always ends the run. */
  apply = (ops: readonly NetOp[], field?: string): boolean => {
    const before = this.state.net;
    const { net, issues } = applyNetOps(before, ops);
    if (net === before) {
      this.update({ refusal: issues.find((i) => i.severity === "error")?.message });
      return false;
    }
    if (canonicalizeNet(net) === canonicalizeNet(before)) {
      this.dismiss();
      return true;
    }
    this.future.length = 0;
    const at = Date.now();
    if (!this.typing || this.typing.field !== field || at - this.typing.at >= MERGE_WINDOW_MS) {
      this.remember(this.past, before);
    }
    this.typing = field ? { field, at } : undefined;
    this.replace(net, issues);
    return true;
  };

  undo = () => this.move(this.past, this.future);
  redo = () => this.move(this.future, this.past);

  private move(from: Step[], to: Step[]) {
    const step = from.pop();
    if (!step) return;
    this.remember(to, this.state.net);
    this.typing = undefined;
    this.replace(step.net, validateNet(step.net));
  }

  private replace(net: Net, issues: NetIssue[]) {
    clearTimeout(this.timer);
    if (!this.state.conflict) this.timer = setTimeout(this.flush, 250);
    // Fields and exports always see the latest edit. Coalesce picture and outline work while typing.
    if (this.typing) {
      this.redraw ??= setTimeout(() => {
        this.redraw = undefined;
        this.update({ drawing: this.state.net });
      }, 150);
    } else {
      clearTimeout(this.redraw);
      this.redraw = undefined;
    }
    this.update({
      net, drawing: this.typing ? this.state.drawing : net, issues,
      saving: this.state.conflict ? "failed" : "saving", refusal: undefined,
      canUndo: !!this.past.length, canRedo: !!this.future.length,
    });
  }

  flush = async () => {
    if (this.state.saving === "saved" || this.state.conflict) return;
    return this.writing ??= this.write().finally(() => { this.writing = undefined; });
  };

  private async write() {
    for (;;) {
      clearTimeout(this.timer);
      const { net } = this.state;
      try {
        const saved = await this.save(net, this.updatedAt);
        if (saved) this.updatedAt = saved.updatedAt;
        if (net !== this.state.net) continue;
        this.update({ saving: "saved" });
      } catch (error) {
        if (error instanceof NetConflict) this.conflict(error.reason);
        else if (net !== this.state.net) continue;
        else this.update({ saving: "failed" });
      }
      return;
    }
  }
}
