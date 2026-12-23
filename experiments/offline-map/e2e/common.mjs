import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as playwright from "playwright";

export const shots = process.env.SHOTS ?? join(tmpdir(), "offline-map-shots");
mkdirSync(shots, { recursive: true });

export async function serve(port) {
  const server = spawn("caddy", ["run", "--config", "Caddyfile"], { env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://localhost:${port}/`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { url: `http://localhost:${port}/`, stop: () => new Promise((r) => { server.on("exit", r); server.kill(); }), kill: () => server.kill() };
}

/** Sits in front of the server, slows down one file and notes which parts of it were asked for. */
export async function slowDown(server, port, path, delay) {
  const ranges = [];
  const proxy = createServer(async (incoming, answer) => {
    if (incoming.url.startsWith(path)) {
      ranges.push(incoming.headers.range);
      await new Promise((r) => setTimeout(r, delay));
    }
    const target = new URL(server.url);
    request({ host: "127.0.0.1", port: target.port, path: incoming.url, headers: { ...incoming.headers, host: target.host } }, (upstream) => {
      answer.writeHead(upstream.statusCode, upstream.headers);
      upstream.pipe(answer);
    }).on("error", () => answer.destroy()).end();
  });
  await new Promise((r) => proxy.listen(port, "127.0.0.1", r));
  return { url: `http://localhost:${port}/`, ranges, stop: async () => { proxy.closeAllConnections(); await new Promise((r) => proxy.close(r)); await server.stop(); }, kill: server.kill };
}

/** A browser profile on disk, so that the app can be closed and opened again like on a device. */
export function profile(browser, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), "offline-map-"));
  process.on("exit", () => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }));
  const open = () => playwright[browser].launchPersistentContext(directory, {
    viewport: { width: 1180, height: 820 }, ...(browser === "chromium" ? { channel: "chrome", args: ["--enable-unsafe-swiftshader"] } : {}), ...options,
  });
  return open;
}

const began = performance.now();
export function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${((performance.now() - began) / 1000).toFixed(1).padStart(5)} s  ${name}${detail === "" ? "" : `: ${detail}`}`);
  if (!ok) process.exitCode = 1;
}
export const settle = (page) => page.evaluate(() => new Promise((done) => {
  const { map } = window.test.view;
  if (map.loaded() && !map.isMoving()) return setTimeout(done, 300);
  map.once("idle", done); setTimeout(done, 8000);
}));

/** Runs a test. If it stalls or breaks, says what the page looked like, and never leaves a server behind. */
export async function run(server, test) {
  const now = { step: "start", page: undefined, context: undefined };
  const limit = new Promise((_, fail) => setTimeout(() => fail(new Error("took longer than 55 seconds")), 55_000).unref());
  try {
    await Promise.race([test(now), limit]);
  } catch (error) {
    check(`stopped at: ${now.step}`, false, error.message.split("\n")[0]);
    const look = now.page?.evaluate(() => ({
      test: !!window.test, state: document.querySelector("#state")?.textContent, panel: document.querySelector("#panel")?.textContent.slice(0, 200),
      hidden: document.querySelector("#panel")?.hidden, controlled: !!navigator.serviceWorker.controller, visible: document.visibilityState,
      loaded: performance.getEntriesByType("resource").map((r) => r.name.split("/").pop()).join(" "),
    })).catch((e) => `no answer: ${e.message.split("\n")[0]}`);
    console.log("  page:", JSON.stringify(await Promise.race([look, new Promise((r) => setTimeout(r, 3000, "the page doesn't answer"))])));
  }
  server.kill();
  process.exit();
}
