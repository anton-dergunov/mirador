// The requests to the server. Everything else reads from the device.
import { SCHEMA_VERSION } from "../model.gen";
import type { Sent } from "./replica";
import type { Grouped, Reply, Restored } from "./types";

/** The server answered, but not with what was asked for. No answer at all is any other error. */
export class ServerError extends Error {
  constructor(readonly status: number, message: string, readonly body: Record<string, unknown> = {}) { super(message); }
}
export interface Everything { datasetId: string; revision: number; restored?: Restored | null; records: Grouped }

export class Server {
  constructor(private root = "", private get: typeof fetch = (...a) => fetch(...a)) {}

  private async ask<T>(path: string, limit: number, token?: string, body?: unknown): Promise<T> {
    const answer = await this.get(this.root + path, {
      method: body === undefined ? "GET" : "POST", signal: AbortSignal.timeout(limit), cache: "no-store",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await answer.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    if (!answer.ok) throw new ServerError(answer.status, String(json?.message ?? json?.detail ?? `the server answered ${answer.status}`), json);
    if (!json) throw new Error("the answer isn't from Mirador");
    return json as T;
  }

  pair = (code: string) => this.ask<{ token: string; device: { name: string } }>("/api/pair", 20_000, undefined, { code });
  everything = (token: string) => this.ask<Everything>("/api/records", 120_000, token);
  mapSettings = (token: string) => this.ask<{ protomapsKey: string | null }>("/api/map", 10_000, token);
  async sync(token: string, sent: Sent): Promise<Reply> {
    const changes = sent.changes.map(({ id, at, message, ops }) => ({ id, at, message, ops }));
    const reply = await this.ask<Reply>("/api/sync", sent.datasetId ? 25_000 : 120_000, token, { schemaVersion: SCHEMA_VERSION, datasetId: sent.datasetId ?? null, cursor: sent.cursor, changes });
    if (typeof reply.datasetId !== "string" || typeof reply.cursor !== "number" || !reply.records || !Array.isArray(reply.results)) throw new Error("the answer isn't from Mirador");
    return reply;
  }
}
