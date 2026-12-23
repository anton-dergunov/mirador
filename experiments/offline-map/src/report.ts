import { isInstalled, locationTries } from "./location";
import { mapErrors } from "./map/view";
import type { MapSettings } from "./map/style";
import { tileTimes } from "./map/tiles";
import { summary } from "./recorder/log";
import { listRecordings, loadRecording } from "./recorder/store";
import { BUILD } from "./storage/catalog";
import { fileStates } from "./storage/files";

export const measured: { files?: Record<string, string>; smoothness?: { settings: string; result: Record<string, { fps: number; slowest: number }> }[]; opened: number } = { opened: 0 };

const mb = (bytes = 0) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${(bytes / 1e6).toFixed(0)} MB`);
export const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
export const settingsText = (s: MapSettings) =>
  `${s.globe ? "globe" : "flat"}, shading ${s.shading ? "on" : "off"}, lines ${s.lines ? "on" : "off"}, ${s.deviceFonts ? "device" : "own"} fonts, detail ${s.detail}`;

/** Everything measured, as text to share. It never contains coordinates. */
export async function buildReport(): Promise<string> {
  const { quota, usage } = await navigator.storage.estimate();
  const times = [...tileTimes].sort((a, b) => a - b);
  const out = [
    "Offline map test", `Date: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
    `Device: ${navigator.userAgent}`,
    `Screen: ${screen.width} x ${screen.height} at ${devicePixelRatio}`,
    `Running as: ${isInstalled() ? "installed app" : "page in the browser"}, ${navigator.onLine ? "online" : "offline"}`,
    "", "STORAGE",
    `Allowed ${mb(quota)}, browser counts ${mb(usage)} used, map files ${mb(fileStates().reduce((n, s) => n + s.stored, 0))}, persistent: ${(await navigator.storage.persisted()) ? "yes" : "no"}`,
    `Map build ${BUILD}`,
    ...fileStates().map((s) => `- ${s.file.name}: ${s.status}${s.status === "none" ? "" : `, ${mb(s.stored)} of ${mb(s.file.bytes)}`}${measured.files?.[s.file.id] ? `, ${measured.files[s.file.id]}` : ""}`),
    "", "MAP",
    `First picture after ${measured.opened} ms`,
    times.length ? `Tiles read: ${times.length}, typical ${times[times.length >> 1].toFixed(0)} ms, slowest ${times.at(-1)!.toFixed(0)} ms` : "No tiles read",
    ...(measured.smoothness ?? []).flatMap(({ settings, result }) => [`Smoothness (${settings}):`,
      ...Object.entries(result).map(([leg, r]) => `- ${leg}: ${r.fps} frames a second, longest pause ${r.slowest} ms`)]),
    `Errors: ${mapErrors.length ? [...new Set(mapErrors)].join(" | ") : "none"}`,
    "", "LOCATION",
    ...(locationTries.length ? locationTries.map((l) =>
      `- ${new Date(l.t).toISOString().slice(0, 16).replace("T", " ")}: ${l.result} after ${l.seconds} s${l.accuracy ? `, exact to ${l.accuracy} m` : ""}; status said "${l.status}"; ${l.installed ? "installed" : "browser"}`) : ["not tried"]),
    "", "RECORDINGS",
  ];
  const recordings = await listRecordings();
  if (!recordings.length) out.push("none");
  for (const recording of recordings) {
    const { points, events } = await loadRecording(recording.id);
    const s = summary(points, events);
    out.push(`- ${recording.label}${recording.finished ? "" : " (unfinished)"}: ${minutes(s.seconds)}, ${s.points} points, ${s.metres} m, typical accuracy ${s.accuracy ?? "?"} m, covered ${s.covered}%${s.battery ? `, battery ${s.battery.from}% to ${s.battery.to}%` : ""}`);
    for (const gap of s.gaps) out.push(`  gap of ${minutes(gap.seconds)}: ${gap.reasons.join("; ") || "no reason seen"}`);
  }
  return out.join("\n");
}

/** Opens the share sheet, or copies or downloads where there is none. Returns what happened. */
export async function shareText(title: string, text: string): Promise<string> {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return "Shared"; } catch (error) { if ((error as Error).name === "AbortError") return "Not shared"; }
  }
  await navigator.clipboard.writeText(text);
  return "Copied";
}

export async function shareFiles(files: File[]): Promise<string> {
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return "Shared"; } catch (error) { if ((error as Error).name === "AbortError") return "Not shared"; }
  }
  for (const file of files) {
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
  return "Saved to downloads";
}
