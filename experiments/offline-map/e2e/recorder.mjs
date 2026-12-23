// Simulates a walk with a refusal, a wrong permission status, a closed app and a gap. All positions are invented.
import { readFileSync } from "node:fs";
import { check, profile, run, serve, shots } from "./common.mjs";

const server = await serve(8794);
await run(server, async (now) => {
const context = await profile("chromium", { viewport: { width: 390, height: 844 }, hasTouch: true })();
await context.addInitScript(() => {
  // A stand-in for the device's location, driven from the test through window.gps.
  const watches = new Map();
  let next = 1;
  const position = (p) => ({ coords: { latitude: p.lat, longitude: p.lng, accuracy: 6, altitude: 100 }, timestamp: Date.now() });
  window.gps = {
    refuse: false, at: { lat: 51.25, lng: -0.31 },
    step() { this.at.lat += 1e-5; for (const w of watches.values()) w.ok(position(this.at)); },
    fail(code) { for (const w of [...watches.values()]) w.bad({ code, message: "" }); },
    count: () => watches.size,
  };
  const api = {
    getCurrentPosition: (ok, bad) => setTimeout(() => (window.gps.refuse ? bad({ code: 1, message: "" }) : ok(position(window.gps.at))), 20),
    watchPosition: (ok, bad) => { watches.set(next, { ok, bad }); return next++; },
    clearWatch: (id) => watches.delete(id),
  };
  Object.defineProperty(navigator, "geolocation", { value: api });
  // The status claims "denied" all the time, as was seen on iOS 27.
  navigator.permissions.query = async () => ({ state: "denied" });
});
const watchErrors = (page) => page.on("pageerror", (e) => check("no error in the page", false, e.message));
let page = now.page = context.pages()[0] ?? await context.newPage();
watchErrors(page);
const walk = async (steps) => { for (let i = 0; i < steps; i++) { await page.evaluate(() => window.gps.step()); await page.waitForTimeout(60); } };
const text = () => page.locator("#state").textContent();

await page.goto(server.url);
await page.waitForFunction(() => window.test);
await page.evaluate(() => { window.gps.refuse = true; });
await page.locator("#panel").evaluate((p) => p.hidden || document.querySelector("nav .on").click());
await page.getByRole("button", { name: "Locate me" }).click();
await page.getByText("The device refused to give this app the location.").waitFor();
check("a refusal is explained", true);
await page.waitForTimeout(500);
check("a refusal is not retried by itself", await page.evaluate(() => window.gps.count()) === 0);
await page.evaluate(() => { window.gps.refuse = false; });
await page.getByRole("button", { name: "Try again" }).click();
await page.waitForFunction(() => window.gps.count() === 1);
check("a status of \"denied\" doesn't stop it when positions arrive", true);

await page.getByRole("button", { name: "Record" }).click();
await page.getByRole("button", { name: "Start recording" }).click();
await page.getByRole("button", { name: "Stop" }).waitFor();
await walk(5);
await page.evaluate(() => window.gps.fail(1));
await page.getByText("The points so far are safe.").waitFor();
check("a refusal during a walk is shown at the top too", (await text()).includes("NOT recording"), await text());
await page.screenshot({ path: `${shots}/recorder-refused.png` });
await page.getByRole("button", { name: "Try again" }).click();
await page.waitForFunction(() => window.gps.count() === 1);
await walk(5);

await page.close({ runBeforeUnload: false }); // the app is killed without stopping the recording
await new Promise((r) => setTimeout(r, 16_500));
page = now.page = await context.newPage();
watchErrors(page);
await page.goto(server.url);
await page.waitForFunction(() => window.test);
if (await page.locator("#panel").isHidden() || !(await page.getByRole("button", { name: "Continue it" }).count())) await page.getByRole("button", { name: "Record" }).click();
await page.getByRole("button", { name: "Continue it" }).click();
await page.getByRole("button", { name: "Stop" }).waitFor();
await walk(5);
await page.screenshot({ path: `${shots}/recorder-running.png` });
await page.getByRole("button", { name: "Stop" }).click();
await page.getByText(/covered \d+%/).waitFor();
await page.screenshot({ path: `${shots}/recorder-done.png` });

const report = await page.evaluate(() => window.test.buildReport());
const part = report.slice(report.indexOf("LOCATION"));
console.log(part);
const points = Number(part.match(/, (\d+) points/)?.[1]);
check("points from before the crash are kept", points >= 14 && points <= 17, points);
check("the gap is found and explained", /gap of 0:1\d: .*closed and opened again/.test(part));
check("the report holds no coordinates", !/51\.2\d|-0\.3\d/.test(report));
const downloading = page.waitForEvent("download", { timeout: 5000 });
await page.evaluate(() => { navigator.canShare = undefined; });
await page.getByRole("button", { name: "GPX" }).click();
const file = readFileSync(await (await downloading).path(), "utf8");
check("the GPX has two stretches and all points", file.match(/<trkseg>/g)?.length === 2 && file.match(/<trkpt /g)?.length === points);
await context.close();
});
