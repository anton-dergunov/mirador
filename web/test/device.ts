// One device: the app's own sync code with its own storage and a network that can fail.
import { Db } from "../src/sync/db";
import { Engine } from "../src/sync/engine";
import { Replica } from "../src/sync/replica";
import { Server } from "../src/sync/server";
import type { TestServer } from "./python";

let n = 0;
/** One device: its own storage, and a network that can be off, or lose the answer after the server has done its work. */
export class Device {
  net: "on" | "off" | "loses answers" = "on";
  readonly db = new Db(`device-${process.pid}-${n++}`);
  replica = new Replica(this.db);
  engine: Engine;
  constructor(readonly name: string, readonly server: TestServer) { this.engine = this.connect(); }
  private connect() {
    return new Engine(this.replica, new Server(this.server.url, async (...a) => {
      if (this.net === "off") throw new TypeError("no network");
      const answer = await fetch(...a);
      if (this.net === "loses answers") throw new TypeError("connection lost");
      return answer;
    }));
  }
  async signIn() { await this.engine.signIn(this.server.code(this.name)); return this; }
  /** As if the app had been closed and opened again. */
  async reopen() { this.db.close(); this.replica = new Replica(this.db); await this.replica.load(); this.engine = this.connect(); }
  sync = () => this.engine.syncNow();
  ask = (path: string) => fetch(this.server.url + path, { headers: { Authorization: `Bearer ${this.replica.meta.token}` } }).then((r) => r.json());
}
