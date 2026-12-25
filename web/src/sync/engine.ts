// When to sync, one exchange at a time. A sync that fails is no error to act on: it will happen later.
import type { Replica } from "./replica";
import { Server, ServerError } from "./server";
import type { Restored } from "./types";

/** `offline` is any reason why the server can't be reached; the last three wait for the owner. */
export type State = "idle" | "syncing" | "offline" | "signedOut" | "outdated" | "replaced";
export interface Status { state: State; message?: string }

const EVERY = 60_000, AFTER_EDIT = 1_000, AFTER_FAILURE = 3_000, SHOW_AFTER = 700;

export class Engine {
  private status: Status;
  private listeners = new Set<() => void>();
  private running?: Promise<void>;
  private again = false;
  private soon?: ReturnType<typeof setTimeout>;
  private worked = true;
  private retry?: () => void;

  constructor(readonly replica: Replica, readonly server = new Server()) { this.status = this.resting(); }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  getStatus = () => this.status;
  private resting = (): Status => ({ state: !this.replica.meta.token ? "signedOut" : this.replica.meta.replaced ? "replaced" : "idle" });
  private say(status: Status) {
    if (status.state === this.status.state && status.message === this.status.message) return;
    this.status = status; this.listeners.forEach((f) => f());
  }

  /** In the browser: sync now, after every edit, once more soon after a failure (most are a moment's), on focus, when the network returns, and every minute while visible. */
  start() {
    this.say(this.resting());
    const now = () => { if (document.visibilityState === "visible") void this.syncNow(); };
    document.addEventListener("visibilitychange", now); addEventListener("focus", now); addEventListener("online", now); setInterval(now, EVERY);
    // Other windows of the same browser share the storage.
    const channel = "BroadcastChannel" in globalThis ? new BroadcastChannel(`mirador:${this.replica.db.name}`) : undefined;
    if (channel) channel.onmessage = () => void this.replica.load().then(() => this.running ?? this.say(this.resting()));
    this.replica.onWrite = () => channel?.postMessage("changed");
    this.retry = () => { clearTimeout(this.soon); this.soon = setTimeout(now, AFTER_FAILURE); };
    let known = this.replica.waiting().length;
    this.replica.subscribe(() => {
      const n = this.replica.waiting().length;
      if (n > known) { clearTimeout(this.soon); this.soon = setTimeout(now, AFTER_EDIT); }
      known = n;
    });
    now();
  }

  /** Resolves when an exchange that began after this call has ended, well or not. */
  syncNow(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = this.rounds().finally(() => { this.running = undefined; });
    return this.running;
  }

  private async rounds() {
    const slow = setTimeout(() => { if (this.status.state === "idle" || this.status.state === "offline") this.say({ state: "syncing" }); }, SHOW_AFTER);
    try {
      do { this.again = false; } while ((await this.alone()) && this.again);
    } finally { clearTimeout(slow); }
  }

  /** Only one window of a browser at a time. */
  private alone(): Promise<boolean> {
    const locks = globalThis.navigator?.locks;
    if (!locks) return this.exchange();
    return locks.request(`mirador:${this.replica.db.name}`, { ifAvailable: true }, (lock) => (lock ? this.exchange() : (this.say(this.resting()), false)));
  }

  private async exchange(): Promise<boolean> {
    const { replica } = this, token = replica.meta.token;
    if (!token) { this.say({ state: "signedOut" }); return false; }
    try {
      const sent = replica.toSend(), first = !replica.meta.lastSync;
      await replica.receive(sent, await this.server.sync(token, sent));
      this.say({ state: "idle" }); this.worked = true;
      if (replica.waiting().some((c) => !sent.changes.includes(c))) this.again = true; // edited in the meantime
      // Without this, a browser that runs out of room may throw the whole copy away.
      if (first) void globalThis.navigator?.storage?.persist?.().catch(() => {});
      return true;
    } catch (e) {
      const status = await this.trouble(e); this.say(status);
      if (status.state === "offline" && this.worked) { this.worked = false; this.retry?.(); }
      return false;
    }
  }

  private async trouble(e: unknown): Promise<Status> {
    const message = e instanceof Error ? e.message : String(e);
    if (!(e instanceof ServerError)) return { state: "offline", message };
    if (e.status === 401) return { state: "signedOut" };
    if (e.body.code === "schema") return { state: "outdated" };
    if (e.body.code === "dataset") {
      const replaced = { datasetId: String(e.body.datasetId), restored: e.body.restored as Restored | null };
      if (this.replica.meta.replaced?.datasetId !== replaced.datasetId) await this.replica.note({ replaced });
      return { state: "replaced" };
    }
    return { state: "offline", message };
  }

  async signIn(code: string) {
    const { token, device } = await this.server.pair(code);
    await this.replica.note({ token, device: device.name });
    this.say(this.resting());
    await this.syncNow();
  }
}
