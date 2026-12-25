//   npm run e2e    (it builds the app and the "new version" first)
// The app as a device uses it: without a server, with one that never answers, with a second device, after an update and after a restore.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TestServer } from "../test/python.ts";
import { check, deadline, device, next } from "./common.mjs";

const browser = process.argv[2] ?? "chromium", dist = mkdtempSync(join(tmpdir(), "mirador-dist-"));
cpSync("dist", dist, { recursive: true });
const server = new TestServer(); server.env.MIRADOR_WEB = dist; await server.start();
const url = server.url.replace("127.0.0.1", "localhost"), port = Number(new URL(server.url).port);
const pad = device(browser, url, { width: 1180, height: 820 }), phone = device(browser, url, { width: 390, height: 844 });
let step = "", hole;
deadline(100, () => step);
process.on("exit", () => rmSync(dist, { recursive: true, force: true }));
try {
  step = "sign in";
  await pad.open(`/pair?code=${server.code("iPad")}`);
  await pad.click("Sign in"); await pad.page.getByText("No places yet.").waitFor();
  await phone.open(); await phone.page.getByLabel("Code").fill("wrong1"); await phone.click("Sign in"); await phone.page.getByText("unknown or has expired").waitFor();
  await phone.page.getByLabel("Code").fill(server.code("Phone").toLowerCase()); await phone.click("Sign in"); await phone.page.getByText("No places yet.").waitFor();
  check("both devices are signed in, by link and by typing", true);

  step = "add places";
  const write = async (d, open, note) => { await d.click(open); await d.page.locator(".cm-content").fill(note); await d.page.getByRole("button", { name: "Save", exact: true }).click(); await d.page.locator(".cm-content").waitFor({ state: "detached" }); await d.page.locator(".my-note", { hasText: note }).waitFor(); };
  const add = async (d, name, note, within) => { await d.click("Add a place"); await d.page.getByLabel("Find a place to add").fill(name); await d.click(`Add “${name}” as it is`); if (within) await d.click(`Put it inside ${within}`); await d.page.locator(".form").getByRole("button", { name: "Add", exact: true }).click(); await d.page.getByRole("heading", { name, exact: true }).waitFor(); if (note) await write(d, "Add a note", note); };
  await add(pad, "Norland"); await add(pad, "Harbour Castle", "Go for the garden, not the rooms.", "Norland");
  await pad.page.evaluate(() => navigator.serviceWorker.ready); await phone.page.evaluate(() => navigator.serviceWorker.ready);
  await pad.sync(); await phone.sync();
  const visit = async (d, name) => { await d.page.evaluate(() => (location.hash = "#/")); await d.page.locator("[data-id]", { hasText: "Norland" }).click(); await d.page.locator("[data-id]", { hasText: "Harbour Castle" }).click(); await d.page.getByRole("heading", { name }).waitFor(); };
  await visit(phone, "Harbour Castle"); check("a place added on one is on the other", (await phone.text()).includes("Go for the garden"));

  step = "no server";
  await pad.close(); await server.stop();
  let t = performance.now(); await pad.open(); await pad.page.locator("[data-id]", { hasText: "Norland" }).waitFor();
  check("the closed app opens with the server stopped", true, `${Math.round(performance.now() - t)} ms with the browser's start`);
  const edit = (d, note) => write(d, "Edit my note", note);
  await visit(pad, "Harbour Castle"); await edit(pad, "Go for the tower, not the rooms.");
  await phone.page.reload(); await phone.page.getByRole("heading", { name: "Harbour Castle" }).waitFor(); await edit(phone, "Go for the garden, and stay for lunch.");
  await pad.page.getByRole("button", { name: /1 waiting to be sent/ }).waitFor();
  check("no error is shown, only what waits", !/error|fail/i.test(await pad.text()) && !(await pad.page.getByRole("button", { name: /to decide/ }).count()));

  step = "a server that never answers";
  const held = new Set(); hole = createServer((s) => { held.add(s); s.on("error", () => {}); }); hole.end = () => { hole.close(); held.forEach((s) => s.destroy()); }; await new Promise((r) => hole.listen(port, "127.0.0.1", r));
  t = performance.now(); await pad.page.reload(); await pad.page.getByText("Go for the tower").waitFor(); const took = performance.now() - t;
  t = performance.now(); await pad.click("Mark as visited"); await pad.page.getByRole("button", { name: "Visited", exact: true }).first().waitFor();
  check("nothing waits for a server that never answers", took < 2000 && performance.now() - t < 1000, `opened in ${Math.round(took)} ms, edited in ${Math.round(performance.now() - t)} ms`);
  hole.end(); await pad.page.goto("about:blank"); await phone.page.goto("about:blank"); await new Promise((r) => setTimeout(r, 300));

  step = "the question";
  await server.start(); await pad.page.goto(url); await phone.page.goto(url); await pad.sync(); await phone.sync(); await pad.sync();
  await pad.page.getByRole("button", { name: /Settings and sync, something to decide/ }).waitFor();
  await phone.click("two versions of the note"); await phone.page.getByRole("heading", { name: "Two versions" }).waitFor(); await phone.shot(`${browser}-question-phone`);
  await pad.click("two versions of the note"); const versions = await pad.page.locator(".version").allInnerTexts(), marks = await pad.page.locator("mark").allInnerTexts();
  check("both versions are shown, with what differs", versions.length === 2 && marks.join(" ").includes("tower"), marks.join(" | ")); await pad.shot(`${browser}-question-pad`);
  await pad.page.locator("article", { hasText: "stay for lunch" }).getByRole("button", { name: "Keep this one" }).click();
  await pad.sync(); await phone.sync();
  check("answered on one, gone on both", !(await pad.text()).includes("two versions") && !(await phone.text()).includes("two versions"));
  step = "Google's switch and count"; // with a key that isn't one, and nothing here looks anything up
  const google = (d) => d.page.getByRole("group", { name: "Google" }), calls = (d, text) => d.page.getByText(text).waitFor(), month = new Intl.DateTimeFormat("sv", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(new Date());
  await calls(pad, "Google needs a key on the server."); const locked = await google(pad).getByRole("button", { name: "Off" }).isDisabled();
  await server.stop(); server.env.GOOGLE_MAPS_API_KEY = "not-a-key-of-anybody"; writeFileSync(join(server.root, "data/google-calls.json"), JSON.stringify({ [month]: 24, "2020-01": 900 })); await server.start(); await pad.page.reload(); await phone.page.reload();
  await pad.sync(); await phone.sync(); await calls(pad, "24 of 900 calls used this month, 876 left."); await pad.shot(`${browser}-google-pad`); await phone.shot(`${browser}-google-phone`);
  await google(pad).getByRole("button", { name: "Off" }).click(); await pad.sync(); await phone.sync(); await google(phone).locator('[aria-pressed="true"]', { hasText: "Off" }).waitFor();
  const cli = (await (await fetch(`${server.url}/api/pair`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: server.code("laptop", "cli") }) })).json()).token, about = await (await fetch(`${server.url}/api/lookup`, { headers: { Authorization: `Bearer ${cli}` } })).json();
  check("Google is switched off on every device and on the server", locked && about.google.on === false && about.google.used === 24, JSON.stringify(about.google));
  await google(phone).getByRole("button", { name: "On" }).click(); await phone.sync(); await pad.sync(); await google(pad).locator('[aria-pressed="true"]', { hasText: "On" }).waitFor();
  await visit(phone, "Harbour Castle"); const kept = await phone.text(); check("and the chosen version is on both", kept.includes("stay for lunch") && kept.includes("Visited"));

  step = "an update";
  const version = async (d) => { await d.page.evaluate(() => (location.hash = "#/settings")); return (await d.page.getByText(/Version /).innerText()).match(/Version (.*)\.$/)[1]; };
  const old = await version(pad); rmSync(dist, { recursive: true }); cpSync(next, dist, { recursive: true });
  await pad.page.reload(); await pad.page.getByText("A new version is ready").waitFor({ timeout: 20_000 });
  check("a new version waits for a tap", (await version(pad)) === old, `still ${old}`);
  await pad.click("Update now"); await pad.page.getByText("Version two").waitFor({ timeout: 15_000 }); check("and is there after it", true);

  step = "a restored server";
  const token = JSON.stringify({ code: server.code("laptop", "cli") }), laptop = await (await fetch(`${server.url}/api/pair`, { method: "POST", body: token, headers: { "Content-Type": "application/json" } })).json();
  await fetch(`${server.url}/api/snapshots`, { method: "POST", headers: { Authorization: `Bearer ${laptop.token}` } });
  await visit(pad, "Harbour Castle"); await edit(pad, "Written after the backup."); await pad.sync();
  await server.stop(); server.admin("restore", server.snapshots().find((s) => s.includes("manual"))); await server.start();
  await pad.page.reload(); await pad.page.getByText("The server went back to an older copy").waitFor(); await pad.page.getByText("Newer on this device (1): Harbour Castle").waitFor(); await pad.shot(`${browser}-restored`);
  await pad.click("Put back what the server is missing"); await pad.page.getByText("In step with the server").waitFor();
  const now = await (await fetch(`${server.url}/api/records?collection=places`, { headers: { Authorization: `Bearer ${laptop.token}` } })).json();
  check("the server has the newer note again", now.records.places.some((p) => p.note === "Written after the backup."));
  check("no errors in the pages", !pad.errors.length && !phone.errors.length, [...pad.errors, ...phone.errors].join(" | "));
} catch (e) {
  check(`${step} stopped`, false, e.message.split("\n").slice(0, 4).join(" "));
  for (const [n, d] of Object.entries({ pad, phone })) if (d.page && !d.page.isClosed()) { console.log(`--- ${n}: ${d.page.url()}\n${(await d.text().catch(() => "")).slice(0, 600)}\nerrors: ${d.errors.join(" | ")}`); await d.shot(`${browser}-stopped-${n}`).catch(() => {}); }
} finally { hole?.end(); await Promise.allSettled([pad.context?.close(), phone.context?.close()]); await server.remove(); process.exit(); }
