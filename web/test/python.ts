// The real server, on an empty database in a temporary directory, for tests of the real client code.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "../.."), python = join(repo, ".venv/bin/python");
const freePort = () => new Promise<number>((done) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); }); });

export class TestServer {
  readonly root = mkdtempSync(join(tmpdir(), "mirador-test-"));
  private process?: ChildProcess;
  url = "";
  env: Record<string, string | undefined> = { ...process.env, MIRADOR_ROOT: this.root, MIRADOR_JOBS: "off", PYTHONPATH: join(repo, "src"), MIRADOR_WEB: join(repo, "web/dist"), MIRADOR_BACKUP_REPO: "", MIRADOR_PROTOMAPS_KEY: "",
    // No test looks for maps on the real internet.
    MIRADOR_MAP_SOURCE: join(this.root, "no-map.pmtiles"), MIRADOR_HEIGHT_SOURCE: join(this.root, "no-heights.pmtiles") };

  async start(port?: number) {
    mkdirSync(join(this.root, "data"), { recursive: true });
    port ??= this.url ? Number(new URL(this.url).port) : await freePort();
    this.url = `http://127.0.0.1:${port}`;
    this.process = spawn(python, ["-m", "mirador.api", "--port", String(port)], { env: this.env, stdio: ["ignore", "ignore", process.env.SERVER_LOG ? "inherit" : "ignore"] });
    process.once("exit", this.end);
    for (let i = 0; i < 200; i++) { if (await fetch(`${this.url}/health`).then((r) => r.ok, () => false)) return this; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error("the server did not start");
  }
  /** If the tests end early, the server must not outlive them. */
  private end = () => void this.process?.kill("SIGKILL");
  stop() { return new Promise<void>((done) => { if (!this.process || this.process.exitCode !== null || this.process.signalCode) return done(); this.process.on("exit", () => done()); this.process.kill(); }); }
  async remove() { await this.stop(); process.off("exit", this.end); rmSync(this.root, { recursive: true, force: true }); }
  admin(...args: string[]) { return JSON.parse(execFileSync(python, ["-m", "mirador.admin", ...args], { env: this.env, encoding: "utf8" })); }
  code = (name: string, kind = "app") => this.admin("pair", name, "--kind", kind).code as string;
  snapshots = () => readdirSync(join(this.root, "snapshots"));
}
