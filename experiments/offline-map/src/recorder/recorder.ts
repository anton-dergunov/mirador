import type { TrackPoint } from "../map/gpx";
import { isWatching, onLocation, startLocation } from "../location";
import type { LogEvent } from "./log";
import { listRecordings, loadRecording, saveEvent, savePoint, saveRecording, type Recording } from "./store";

export let current: Recording | undefined;
export let points: TrackPoint[] = [];
export let events: LogEvent[] = [];
/** Why nothing is being recorded at the moment, if so. */
export let trouble: "refused" | undefined;
let keepScreenOn = false;
let screenLock: WakeLockSentinel | undefined;
const listeners = new Set<() => void>();
export const onRecorderChange = (listener: () => void) => void listeners.add(listener);
const changed = () => listeners.forEach((listener) => listener());

function log(type: LogEvent["type"], value?: number) {
  if (!current) return;
  const event = { t: Date.now(), type, value };
  events.push(event);
  return saveEvent(current.id, event);
}

async function lockScreen() {
  if (!current || !keepScreenOn || document.visibilityState !== "visible" || (screenLock && !screenLock.released)) return;
  try {
    screenLock = await navigator.wakeLock.request("screen");
    void log("screen-lock-on");
    screenLock.addEventListener("release", () => void log("screen-lock-off"));
  } catch {
    void log("screen-lock-off");
  }
}

async function logBattery() {
  const battery = await (navigator as { getBattery?: () => Promise<{ level: number }> }).getBattery?.();
  if (battery) await log("battery", Math.round(battery.level * 100));
}

/** Call from a tap. False when the device gives no position. */
async function begin(recording: Recording, screenOn: boolean): Promise<boolean> {
  keepScreenOn = screenOn;
  if (!isWatching() && (await startLocation()) !== "position") return false;
  current = recording;
  trouble = undefined;
  return true;
}

export async function startRecording(label: string, screenOn: boolean, battery?: number): Promise<boolean> {
  const started = Date.now();
  if (!(await begin({ id: String(started), label, started, finished: false }, screenOn))) return false;
  [points, events] = [[], []];
  await saveRecording(current!);
  await log("start");
  if (battery === undefined) await logBattery();
  else await log("battery", battery);
  await lockScreen();
  changed();
  return true;
}

/** The recording that a crash or a closed app left open. */
export const unfinishedRecording = async () => (current ? undefined : (await listRecordings()).find((r) => !r.finished));

export async function continueRecording(recording: Recording, screenOn: boolean): Promise<boolean> {
  const stored = await loadRecording(recording.id);
  if (!(await begin(recording, screenOn))) return false;
  ({ points, events } = stored);
  await log("resumed");
  await lockScreen();
  changed();
  return true;
}

/** After a refusal during a recording. Call from a tap. */
export async function tryAgain() {
  if ((await startLocation()) === "position") trouble = undefined;
  changed();
}

export async function stopRecording(battery?: number) {
  if (!current) return;
  if (battery === undefined) await logBattery();
  else await log("battery", battery);
  await log("stop");
  await saveRecording({ ...current, finished: true });
  current = undefined;
  trouble = undefined;
  await screenLock?.release().catch(() => {});
  changed();
}

export async function finishUnfinished(recording: Recording) {
  const { points: stored } = await loadRecording(recording.id);
  await saveEvent(recording.id, { t: stored.at(-1)?.t ?? recording.started, type: "stop" });
  await saveRecording({ ...recording, finished: true });
}

onLocation({
  position({ coords, timestamp }) {
    if (!current) return;
    // Some devices repeat the last position, or hand out an old one first.
    if (timestamp < current.started - 1000 || timestamp <= (points.at(-1)?.t ?? 0)) return;
    trouble = undefined;
    const point = { t: timestamp, lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, altitude: coords.altitude };
    points.push(point);
    void savePoint(current.id, point);
    changed();
  },
  problem(problem) {
    if (!current) return;
    if (problem === "refused") trouble = "refused";
    void log(problem === "refused" ? "refused" : "no-position");
    changed();
  },
});

document.addEventListener("visibilitychange", () => {
  void log(document.visibilityState === "visible" ? "visible" : "hidden");
  void lockScreen();
});

// A timer that comes late shows that the device had stopped the app in the meantime.
let lastBeat = Date.now();
setInterval(() => {
  const late = Date.now() - lastBeat - 2000;
  lastBeat = Date.now();
  if (late > 8000) void log("asleep", Math.round(late / 1000));
}, 2000);
