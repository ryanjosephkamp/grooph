import { applyNetOps, validateNet, type Net, type NetIssue, type NetOp } from "@grooph/core/net";

import { MERGE_WINDOW_MS, UNDO_LIMIT } from "./store.js";

type Snapshot = {
  net: Net;
  issues: NetIssue[];
  refusal?: string;
  saving: "saving" | "saved" | "failed";
  canUndo: boolean;
  canRedo: boolean;
};

/** The core copies the whole net for an edit. Each accepted copy can be kept as a history step. */
export class NetStore {
  private state: Snapshot;
  private readonly listeners = new Set<() => void>();
  private readonly past: Net[] = [];
  private readonly future: Net[] = [];
  private typing?: { field: string; at: number };
  private timer?: ReturnType<typeof setTimeout>;
  private revision = 0;

  constructor(net: Net, private readonly save: (net: Net) => Promise<unknown>) {
    this.state = { net, issues: validateNet(net), saving: "saved", canUndo: false, canRedo: false };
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

  /** Only typing supplies a field key. A tap or a history step always ends the run. */
  apply = (ops: readonly NetOp[], field?: string): boolean => {
    const before = this.state.net;
    const { net, issues } = applyNetOps(before, ops);
    if (net === before) {
      this.update({ refusal: issues.find((i) => i.severity === "error")?.message });
      return false;
    }
    const at = Date.now();
    if (!this.typing || this.typing.field !== field || at - this.typing.at >= MERGE_WINDOW_MS) {
      this.past.push(before);
      if (this.past.length > UNDO_LIMIT) this.past.shift();
    }
    this.typing = field ? { field, at } : undefined;
    this.future.length = 0;
    this.replace(net, issues);
    return true;
  };

  undo = () => this.move(this.past, this.future);
  redo = () => this.move(this.future, this.past);

  private move(from: Net[], to: Net[]) {
    const net = from.pop();
    if (!net) return;
    to.push(this.state.net);
    this.typing = undefined;
    this.replace(net, validateNet(net));
  }

  private replace(net: Net, issues: NetIssue[]) {
    this.revision++;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.flush, 250);
    this.update({
      net, issues, saving: "saving", refusal: undefined,
      canUndo: !!this.past.length, canRedo: !!this.future.length,
    });
  }

  /** IndexedDB orders writes. Only the latest edit's transaction can mark the screen saved. */
  flush = async () => {
    if (this.timer === undefined && this.state.saving !== "failed") return;
    clearTimeout(this.timer);
    this.timer = undefined;
    const revision = this.revision;
    try {
      await this.save(this.state.net);
      if (revision === this.revision) this.update({ saving: "saved" });
    } catch {
      if (revision === this.revision) this.update({ saving: "failed" });
    }
  };
}
