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
    // Nor does any use a real key, whatever the shell holds.
    GEMINI_API_KEY: "", GOOGLE_MAPS_API_KEY: "",
    // No test looks for maps or pictures on the real internet.
    MIRADOR_PICTURE_SOURCE: join(this.root, "found"),
    MIRADOR_MAP_SOURCE: join(this.root, "no-map.pmtiles"), MIRADOR_HEIGHT_SOURCE: join(this.root, "no-heights.pmtiles") };

  async start(port?: number) {
    for (const d of ["data", "found"]) mkdirSync(join(this.root, d), { recursive: true });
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
  /** Invented photos that the server finds for every place, in the order of their names: name, width, height, and a colour. */
  photos(list: [name: string, width: number, height: number, seed: number][]) {
    const make = `import sys, json, math
from PIL import Image, ImageDraw
for name, w, h, seed in json.loads(sys.argv[2]):
    im = Image.linear_gradient("L").resize((w, h)); im = Image.merge("RGB", (im.point(lambda v: 90 + v * seed % 120), im.point(lambda v: 130 + v // 3), im.point(lambda v: 230 - v // 2))); d = ImageDraw.Draw(im)
    for i in range(5):
        x = w * ((i * 37 * seed) % 100) / 100; y = h * (45 + (i * 23 * seed) % 30) / 100; d.polygon([(x - w / 3, h), (x, y), (x + w / 3, h)], fill=(40 + 30 * i, 70 + 20 * ((i + seed) % 5), 60 + 9 * i))
    im.save(sys.argv[1] + "/" + name)`;
    execFileSync(python, ["-c", make, this.env.MIRADOR_PICTURE_SOURCE!, JSON.stringify(list)]);
  }
  snapshots = () => readdirSync(join(this.root, "snapshots"));
}
