import { registerSW } from "virtual:pwa-register";
import "./style.css";
import { isInstalled, lastPosition, onLocation, PROBLEM_TEXT, startLocation, type LocationProblem } from "./location";
import { metresBetween, writeGpx } from "./map/gpx";
import { defaultSettings, type MapSettings } from "./map/style";
import { addMapFile, removeMapFile } from "./map/tiles";
import { MapView, type PlaceTap } from "./map/view";
import { segments, summary } from "./recorder/log";
import * as recorder from "./recorder/recorder";
import { deleteRecording, listRecordings, loadRecording } from "./recorder/store";
import { buildReport, measured, minutes, settingsText, shareFiles, shareText } from "./report";
import { catalog } from "./storage/catalog";
import { checkFiles, deleteFile, fileStates, loadFileStates, onFilesChange, pauseDownload, resumeWanted, startDownload } from "./storage/files";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = $("#panel");
const card = $("#card");

function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  Object.assign(element, props);
  element.append(...children);
  return element;
}
const button = (text: string, onclick: () => unknown, className = ""): HTMLElement => make("button", { textContent: text, className, onclick: () => void onclick() });
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;

const settings: MapSettings = { ...defaultSettings, ...JSON.parse(localStorage.getItem("settings") ?? "{}") };
let tab = "";
let recordMessage = "";

registerSW({ immediate: true });
await loadFileStates();
for (const { file, status } of fileStates()) if (status === "ready") await addMapFile(file);

const view = new MapView($("#map"), settings, showCard);
void view.map.once("idle").then(() => { measured.opened = Math.round(performance.now()); });
void view.loadRoutes();
Object.assign(window, { test: { view, buildReport, checkFiles } }); // for the browser test

// ---- The line at the top

function showState() {
  $("#state").textContent = [
    navigator.onLine ? "Online" : "Offline", isInstalled() ? "installed" : "in the browser",
    ...(recorder.current ? [recorder.trouble ? "NOT recording: location refused" : `recording, ${recorder.points.length} points`] : []),
  ].join(" · ");
}
addEventListener("online", showState);
addEventListener("offline", showState);

// ---- A place

function showCard(place?: PlaceTap) {
  card.hidden = !place;
  if (!place) return;
  openTab("");
  const { name, lat, lng } = place;
  const target = `${lat.toFixed(6)}%2C${lng.toFixed(6)}`;
  const away = lastPosition && metresBetween([lastPosition.coords.longitude, lastPosition.coords.latitude], [lng, lat]);
  const link = (text: string, href: string) => make("a", { className: "button", textContent: text, href, target: "_blank", rel: "noopener" });
  card.replaceChildren(
    make("h2", { textContent: name }),
    make("p", { className: "quiet", textContent: `An invented place${away ? `, ${(away / 1000).toFixed(1)} km from you` : ""}` }),
    make("div", { className: "actions" },
      link("Open in Google Maps", `https://www.google.com/maps/search/?api=1&query=${target}`),
      link("Walk there", `https://www.google.com/maps/dir/?api=1&destination=${target}&travelmode=walking`),
      button("Close", () => showCard())),
  );
}

// ---- Maps

async function showMaps(): Promise<void> {
  const { quota = 0 } = await navigator.storage.estimate();
  const persisted = await navigator.storage.persisted();
  const states = fileStates();
  if (tab !== "maps") return;
  panel.replaceChildren(
    make("h2", { textContent: "Maps on this device" }),
    make("p", { className: "quiet", textContent: `${mb(states.reduce((n, s) => n + s.stored, 0))} of maps; the browser allows ${(quota / 1e9).toFixed(1)} GB. ${persisted ? "The browser promises to keep them." : "The browser may delete them when space runs low."}` }),
    make("div", { className: "actions" },
      ...(states.some((s) => s.status === "none" || s.status === "partial") ? [button("Download all", async () => { await navigator.storage.persist(); states.forEach((s) => startDownload(s.file.id)); }, "main")] : []),
      ...(persisted ? [] : [button("Ask to keep them", async () => {
        const kept = await navigator.storage.persist();
        await showMaps();
        if (!kept) panel.append(make("p", { className: "problem", textContent: "The browser said no. Installing the app often changes that." }));
      })])),
    ...states.map(({ file, status, stored, problem }) => make("div", { className: "row" },
      make("div", {}, file.name, make("br"),
        make("small", { textContent: status === "ready" ? `${mb(file.bytes)}, ready` : status === "none" ? mb(file.bytes) : `${mb(stored)} of ${mb(file.bytes)}` }),
        ...(status === "loading" ? [make("progress", { max: file.bytes, value: stored })] : []),
        ...(problem ? [make("div", { className: "problem", textContent: `Stopped: ${problem}` })] : [])),
      status === "ready" ? button("Delete", () => { removeMapFile(file); view.apply(settings); return deleteFile(file.id); })
        : status === "loading" ? button("Pause", () => pauseDownload(file.id))
          : button(status === "partial" ? "Continue" : "Download", () => startDownload(file.id)))),
    make("div", { className: "actions" }, ...catalog.filter((f) => f.kind === "detail").map((f) =>
      button(`Go to ${f.name}`, () => { openTab(""); view.map.fitBounds(f.bbox!, { padding: 20 }); }))),
  );
}
onFilesChange((ready) => {
  if (ready) void addMapFile(ready).then(() => view.apply(settings));
  if (tab === "maps") void showMaps();
});

// ---- Layers

function showLayers() {
  const change = () => { localStorage.setItem("settings", JSON.stringify(settings)); view.apply(settings); };
  const toggle = (key: "globe" | "shading" | "lines" | "places" | "routes" | "deviceFonts", text: string, note = "") =>
    make("label", { className: "row" }, make("span", {}, text, ...(note ? [make("br"), make("small", { textContent: note })] : [])),
      make("input", { type: "checkbox", checked: settings[key], name: key, onchange: (e) => { settings[key] = (e.target as HTMLInputElement).checked; change(); } }));
  const detail = make("select", { name: "detail", onchange: () => { settings.detail = Number(detail.value) as MapSettings["detail"]; change(); } },
    ...([15, 14, 13] as const).map((z) => make("option", { value: String(z), textContent: { 15: "Full (15)", 14: "Half the size (14)", 13: "A quarter (13)" }[z], selected: settings.detail === z })));
  panel.replaceChildren(
    make("h2", { textContent: "Layers" }),
    toggle("globe", "Globe when zoomed out"), toggle("shading", "Hill shading"), toggle("lines", "Height lines", "From zoom 11, in the two hilly areas"),
    toggle("places", "Places", "500 invented ones"), toggle("routes", "Routes", "Mole Gap Trail and Tour du Mont Blanc"),
    toggle("deviceFonts", "This device's own fonts", "Compare names in other scripts"),
    make("label", { className: "row" }, make("span", {}, "Map detail", make("br"), make("small", { textContent: "What a smaller download would look like" })), detail),
  );
}

// ---- Record

const canReadBattery = "getBattery" in navigator;
const batteryField = () => make("input", { type: "number", min: "1", max: "100", placeholder: "%", name: "battery" });
const readBattery = (field: HTMLInputElement) => (field.value ? Number(field.value) : undefined);

async function showRecord() {
  const [recordings, unfinished] = [await listRecordings(), await recorder.unfinishedRecording()];
  if (tab !== "record") return;
  const parts: (Node | string)[] = [make("h2", { textContent: "Record a walk" })];
  const battery = batteryField();
  const batteryRow = canReadBattery ? [] : [make("label", { className: "row" }, "Battery now, in %", battery)];

  if (recorder.current) {
    const s = summary(recorder.points, recorder.events);
    parts.push(make("p", { textContent: `${recorder.current.label}: ${minutes(Math.round((Date.now() - recorder.current.started) / 1000))}, ${s.points} points, ${s.metres} m, ${s.gaps.length} gaps` }));
    if (recorder.trouble) parts.push(make("p", { className: "problem", textContent: `${PROBLEM_TEXT.refused} The points so far are safe.` }), make("div", { className: "actions" }, button("Try again", recorder.tryAgain, "main")));
    parts.push(...batteryRow, make("div", { className: "actions" }, button("Stop", () => recorder.stopRecording(readBattery(battery)), "main")));
  } else {
    if (unfinished) parts.push(
      make("p", { textContent: `"${unfinished.label}" from ${new Date(unfinished.started).toLocaleString()} was never stopped.` }),
      make("div", { className: "actions" },
        button("Continue it", async () => { if (!(await recorder.continueRecording(unfinished, screenOn.checked))) return failed(); }, "main"),
        button("Finish it", async () => { await recorder.finishUnfinished(unfinished); await showRecord(); })));
    const label = make("select", { name: "label" }, ...["Screen on", "Screen locked", "Another app in front", "Something else"].map((t) => make("option", { textContent: t })));
    const screenOn = make("input", { type: "checkbox", checked: true, name: "screen" });
    label.onchange = () => { screenOn.checked = label.value === "Screen on"; };
    const failed = () => { recordMessage = "No position, so nothing is being recorded. Try again, or use \"Locate me\" first."; void showRecord(); };
    parts.push(
      make("label", { className: "row" }, "What I'm testing", label),
      make("label", { className: "row" }, "Keep the screen on", screenOn), ...batteryRow,
      ...(recordMessage ? [make("p", { className: "problem", textContent: recordMessage })] : []),
      make("div", { className: "actions" }, button("Start recording", async () => {
        recordMessage = "";
        if (!(await recorder.startRecording(label.value, screenOn.checked, readBattery(battery)))) failed();
      }, "main")));
  }
  for (const recording of recordings.filter((r) => r.finished)) {
    const { points, events } = await loadRecording(recording.id);
    const s = summary(points, events);
    const file = `${new Date(recording.started).toISOString().slice(0, 16).replace(/[:T]/g, "-")}-${recording.label.toLowerCase().replaceAll(" ", "-")}`;
    parts.push(make("div", { className: "row" },
      make("div", {}, recording.label, make("br"), make("small", { textContent: `${minutes(s.seconds)}, ${s.points} points, ${s.metres} m, covered ${s.covered}%, ${s.gaps.length} gaps` })),
      button("Show", () => { view.showTrack(segments(points)); openTab(""); if (points[0]) view.map.easeTo({ center: [points[0].lng, points[0].lat], zoom: 15 }); }),
      button("GPX", () => shareFiles([new File([writeGpx(recording.label, segments(points))], `${file}.gpx`, { type: "application/gpx+xml" })])),
      button("Delete", async () => { if (confirm("Delete this recording?")) { await deleteRecording(recording.id); await showRecord(); } })));
  }
  if (tab === "record") panel.replaceChildren(...parts);
}
recorder.onRecorderChange(() => {
  showState();
  if (recorder.current) view.showTrack(segments(recorder.points));
  // Don't redraw while a number is being typed.
  if (tab === "record" && document.activeElement?.getAttribute("name") !== "battery") void showRecord();
});

// ---- Report

async function showReport() {
  const text = await buildReport();
  if (tab !== "report") return;
  const message = make("p", { className: "quiet" });
  const busy = async (note: string, work: () => Promise<unknown>) => { message.textContent = note; await work(); await showReport(); };
  panel.replaceChildren(
    make("h2", { textContent: "Report" }),
    make("div", { className: "actions" },
      button("Measure smoothness", () => busy("Flying around for about half a minute…", async () => {
        const result = await view.measureSmoothness();
        (measured.smoothness ??= []).push({ settings: settingsText(settings), result });
      })),
      button("Check the files", () => busy("Reading every file…", async () => { measured.files = await checkFiles(); })),
      button("Share the report", async () => { message.textContent = await shareText("Offline map test", await buildReport()); }, "main")),
    message, make("p", { className: "quiet", textContent: "The report holds no coordinates." }), make("pre", { textContent: text }),
  );
}

// ---- Tabs and location

const tabs: Record<string, () => unknown> = { maps: showMaps, layers: showLayers, record: showRecord, report: showReport };
function openTab(name: string) {
  tab = name;
  if (name) card.hidden = true;
  panel.hidden = !name;
  panel.replaceChildren();
  for (const b of document.querySelectorAll<HTMLElement>("nav button")) b.classList.toggle("on", b.dataset.tab === name);
  if (name) void tabs[name]();
}
for (const b of document.querySelectorAll<HTMLElement>("nav button")) b.onclick = () => openTab(tab === b.dataset.tab ? "" : b.dataset.tab!);

function showProblem(problem: LocationProblem) {
  openTab("");
  card.hidden = false;
  card.replaceChildren(make("h2", { textContent: "No position" }), make("p", { textContent: PROBLEM_TEXT[problem] }),
    make("div", { className: "actions" }, button("Try again", locate, "main"), button("Close", () => showCard())));
}
async function locate() {
  const b = $<HTMLButtonElement>("#locate");
  b.disabled = true;
  b.textContent = "Looking…";
  const result = await startLocation();
  b.disabled = false;
  b.textContent = "Locate me";
  if (result !== "position") return showProblem(result);
  showCard();
  const { longitude, latitude } = lastPosition!.coords;
  view.map.easeTo({ center: [longitude, latitude], zoom: Math.max(view.map.getZoom(), 15) });
}
$("#locate").onclick = locate;
onLocation({ position: ({ coords }) => view.showPosition(coords), problem: () => {} });

showState();
resumeWanted();
if (!fileStates().some((s) => s.status === "ready")) openTab("maps");
else if (await recorder.unfinishedRecording()) openTab("record");
